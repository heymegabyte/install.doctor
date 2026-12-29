import { hostname, homedir } from 'node:os';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const origins = new Map([
  ['legion', 'https://ollama-legion.megabyte.space'],
  ['omen', 'https://ollama-omen.megabyte.space'],
  ['macbook-pro', 'https://ollama-macbook.megabyte.space'],
]);
const host = hostname().split('.')[0].toLowerCase();
const tunnel = origins.get(host);
const args = process.argv.slice(2);
const prewarm = args.length === 1 && args[0] === '--prewarm' && host === 'legion';
if (!tunnel || process.getuid?.() === 0 || (args.length !== 0 && !prewarm)) {
  throw Error('Run as an enrolled Ollama origin user. Only Legion supports the optional --prewarm canary.');
}
const token = (await readFile(join(homedir(), '.config/megabyte/ollama-gateway.token'), 'utf8')).trim();
if (!token || /\s/.test(token)) throw Error('The enrolled origin credential is unavailable.');
const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
const controller = new AbortController();
const local = 'http://127.0.0.1:11435';
const model = 'qwen2.5:7b-instruct';
const context = 2048;

function transportReason(error) {
  const code = error?.cause?.code ?? error?.name;
  return typeof code === 'string' && /^[A-Za-z0-9_]+$/.test(code) ? code : 'unknown';
}

async function admission(base = local) {
  const path = base === local ? 'loopback' : 'tunnel';
  let response;
  try {
    response = await fetch(base + '/admissionz', {
      headers, redirect: 'error', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3_000)]),
    });
  } catch (error) {
    throw Error(`Ollama ${path} admission transport failed (${transportReason(error)}).`);
  }
  if (![200, 503].includes(response.status)) throw Error(`Unexpected ${path} admission HTTP ${response.status}.`);
  const state = await response.json();
  if (typeof state.available !== 'boolean' || typeof state.draining !== 'boolean' ||
      !Number.isInteger(state.inFlight) || state.inFlight < 0 || state.inFlight > 2) {
    throw Error('Unexpected admission state.');
  }
  return state;
}
async function waitForSlots(count) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const state = await admission();
    if (state.draining) throw Error('The origin entered maintenance during the canary.');
    if (state.inFlight === count) return state;
    await sleep(100, undefined, { signal: deadline });
  }
  throw Error('Did not observe expected origin admission count ' + count);
}
async function residentModels() {
  const response = await fetch('http://127.0.0.1:11434/api/ps', {
    redirect: 'error', signal: AbortSignal.timeout(2_500),
  });
  if (!response.ok) throw Error('Native Ollama inventory HTTP ' + response.status);
  const body = await response.json();
  if (!Array.isArray(body.models)) throw Error('Invalid native Ollama model inventory.');
  return body.models;
}
async function prewarmModel() {
  if ((await residentModels()).length !== 0) throw Error('Prewarm requires zero resident models.');
  const started = performance.now();
  const response = await fetch(local + '/api/generate', {
    method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(70_000),
    body: JSON.stringify({ model, keep_alive: '90s', stream: false, options: { num_ctx: context } }),
  });
  if (!response.ok) throw Error('Loopback prewarm HTTP ' + response.status);
  const body = await response.json();
  const loaded = await residentModels();
  if (body.done !== true || body.done_reason !== 'load' || loaded.length !== 1 ||
      loaded[0]?.name !== model || loaded[0].context_length !== context || !(loaded[0].size_vram > 0)) {
    throw Error('Prewarm did not load the approved model at the expected context on GPU.');
  }
  return { elapsedMs: Math.round(performance.now() - started), sizeVram: loaded[0].size_vram, context };
}
function inference() {
  return fetch(tunnel + '/api/generate', {
    method: 'POST', headers, redirect: 'error', signal: deadline,
    body: JSON.stringify({
      model,
      prompt: 'Write an ordered list of the first 200 positive integers, each on a separate line.',
      stream: false, keep_alive: '1m', options: { num_ctx: context, num_predict: host === 'macbook-pro' ? 48 : 192, temperature: 0 },
    }),
  });
}

const baselines = await Promise.all([admission(), admission(tunnel)]);
if (baselines.some(state => !state.available || state.draining || state.inFlight !== 0)) {
  throw Error('The origin must be ready and idle on loopback and through the tunnel before inference.');
}
const warmup = prewarm ? await prewarmModel() : undefined;
const deadline = AbortSignal.any([controller.signal, AbortSignal.timeout(48_000)]);
const started = performance.now();
const requests = Array.from({ length: 2 }, async () => {
  try {
    const response = await inference();
    if (response.status !== 200) return { failure: 'HTTP ' + response.status };
    const data = await response.json();
    if (data.done !== true || !Number.isInteger(data.eval_count) || data.eval_count < 1) {
      return { failure: 'response did not contain a completed generation' };
    }
    return { elapsedMs: Math.round(performance.now() - started), generatedTokens: data.eval_count };
  } catch (error) {
    return { failure: transportReason(error) };
  }
});
const completions = Promise.all(requests);
try {
  const saturated = await waitForSlots(2);
  if (saturated.available) throw Error('The origin advertised capacity while both slots were in use.');
  const extra = await inference();
  const denial = await extra.json();
  if (extra.status !== 503 || denial.error !== 'Ollama origin is at capacity') {
    throw Error('The third request was not rejected by the origin capacity boundary.');
  }
  const results = await completions;
  if (results.some(result => result.failure)) {
    throw Error('Canary inference outcomes: ' + results.map(result => result.failure ?? 'completed').join(', '));
  }
  const recovered = await waitForSlots(0);
  if (!recovered.available) throw Error('The origin did not become ready after both requests finished.');
  console.log(JSON.stringify({ peakInFlight: 2, excessStatus: 503, recoveredInFlight: 0,
    requests: results, warmup }));
} finally {
  controller.abort();
  await completions;
}
