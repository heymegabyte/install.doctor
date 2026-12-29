import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInstallDoctorMcp,
  INSTALL_DOCTOR_MCP_TOOLS,
  INSTALL_COMMAND,
  INSTALLER_PREFERENCE,
  POST_INSTALL_SCRIPTS,
  MCP_ENDPOINT,
} from '../src/mcp-worker.ts';

const app = createInstallDoctorMcp();

/**
 * @typedef {Object} ToolCard
 * @property {string} name
 * @property {string} description
 * @property {{ type: string }} inputSchema
 */

/**
 * Union of the result shapes these tests read: initialize, tools/list, and tools/call.
 * @typedef {Object} RpcResult
 * @property {{ name: string }} [serverInfo]
 * @property {string} [protocolVersion]
 * @property {ToolCard[]} [tools]
 * @property {boolean} [isError]
 * @property {Record<string, any>} [structuredContent]
 */

/**
 * @typedef {Object} JsonRpcReply
 * @property {string} [jsonrpc]
 * @property {unknown} [id]
 * @property {RpcResult} [result]
 * @property {{ code: number, message: string }} [error]
 */

/**
 * POST a JSON-RPC envelope to /mcp and return the parsed, typed reply.
 * @param {Record<string, unknown>} body
 * @returns {Promise<{ status: number, json: JsonRpcReply }>}
 */
async function rpc(body) {
  const res = await app.fetch(
    new Request('https://install.doctor/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  /** @type {JsonRpcReply} */
  const json = await res.json();
  return { status: res.status, json };
}

/**
 * Assert the reply carries a `result` and return it narrowed.
 * @param {JsonRpcReply} json
 * @returns {RpcResult}
 */
function expectResult(json) {
  assert.ok(json.result, 'expected a JSON-RPC result');
  return json.result;
}

/**
 * The union of structuredContent fields these tests read across the tool calls.
 * @typedef {Object} StructuredContent
 * @property {string} [command]
 * @property {string[]} [preferenceOrder]
 * @property {number} [count]
 * @property {string[]} [scripts]
 */

/**
 * Narrow a tool-call result's structuredContent to a readable, typed record.
 * @param {RpcResult} result
 * @returns {StructuredContent}
 */
function structured(result) {
  assert.ok(result.structuredContent, 'expected structuredContent');
  return result.structuredContent;
}

/**
 * Assert the reply carries an `error` and return it narrowed.
 * @param {JsonRpcReply} json
 * @returns {{ code: number, message: string }}
 */
function expectError(json) {
  assert.ok(json.error, 'expected a JSON-RPC error');
  return json.error;
}

void test('initialize returns protocol + install.doctor serverInfo', async () => {
  const { status, json } = await rpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {},
  });
  assert.equal(status, 200);
  assert.equal(json.jsonrpc, '2.0');
  assert.equal(json.id, 1);
  const result = expectResult(json);
  assert.equal(result.serverInfo?.name, 'install.doctor');
  assert.ok(
    typeof result.protocolVersion === 'string' &&
      result.protocolVersion.length > 0,
  );
});

void test('tools/list advertises exactly the 4 read-only tools', async () => {
  const { status, json } = await rpc({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
    params: {},
  });
  assert.equal(status, 200);
  const result = expectResult(json);
  assert.ok(result.tools, 'expected tools array');
  const tools = result.tools;
  const names = tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    'how_to_install',
    'install_doctor_info',
    'list_post_install_scripts',
    'list_software_groups',
  ]);
  // Every advertised tool carries an inputSchema (MCP contract).
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(typeof tool.description, 'string');
  }
});

void test('tools/call how_to_install returns the site-published command, read-only', async () => {
  const { status, json } = await rpc({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'how_to_install', arguments: {} },
  });
  assert.equal(status, 200);
  const result = expectResult(json);
  assert.notEqual(result.isError, true);
  const data = structured(result);
  assert.equal(data.command, INSTALL_COMMAND);
  assert.equal(
    data.command,
    'curl -fsSL https://app.install.doctor/start | bash',
  );
});

void test('tools/call list_software_groups filters to one real platform ladder', async () => {
  const { status, json } = await rpc({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'list_software_groups', arguments: { platform: 'darwin' } },
  });
  assert.equal(status, 200);
  const result = expectResult(json);
  assert.notEqual(result.isError, true);
  const data = structured(result);
  assert.ok(data.preferenceOrder, 'expected preferenceOrder');
  assert.deepEqual(data.preferenceOrder, INSTALLER_PREFERENCE.darwin);
  assert.equal(data.preferenceOrder[0], 'cask');
});

void test('tools/call list_software_groups rejects an unknown platform (JSON-RPC -32602)', async () => {
  const { status, json } = await rpc({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: {
      name: 'list_software_groups',
      arguments: { platform: 'solaris' },
    },
  });
  // The scaffold maps a handler {ok:false, code} to a JSON-RPC error envelope.
  assert.equal(status, 200);
  assert.equal(expectError(json).code, -32602);
});

void test('tools/call list_post_install_scripts returns the real post-installx inventory', async () => {
  const { status, json } = await rpc({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'list_post_install_scripts', arguments: {} },
  });
  assert.equal(status, 200);
  const data = structured(expectResult(json));
  assert.equal(data.count, POST_INSTALL_SCRIPTS.length);
  assert.ok(data.scripts, 'expected scripts array');
  assert.ok(data.scripts.includes('cloudflared'));
  assert.ok(data.scripts.includes('ollama'));
});

void test('tools/call unknown tool is a result with isError, not a transport error', async () => {
  const { status, json } = await rpc({
    jsonrpc: '2.0',
    id: 7,
    method: 'tools/call',
    params: { name: 'provision_everything', arguments: {} },
  });
  assert.equal(status, 200);
  assert.equal(expectResult(json).isError, true);
  assert.equal(json.error, undefined);
});

void test('unknown method returns JSON-RPC -32601', async () => {
  const { status, json } = await rpc({
    jsonrpc: '2.0',
    id: 8,
    method: 'resources/list',
    params: {},
  });
  assert.equal(status, 200);
  assert.equal(expectError(json).code, -32601);
});

void test('GET /.well-known/mcp.json serves the discovery card', async () => {
  const res = await app.fetch(
    new Request('https://install.doctor/.well-known/mcp.json'),
  );
  assert.equal(res.status, 200);
  /** @type {{ name?: string, serverInfo?: { name?: string } }} */
  const card = await res.json();
  assert.equal(card.name ?? card.serverInfo?.name, 'install.doctor');
  const text = JSON.stringify(card);
  assert.ok(text.includes('how_to_install'));
  assert.ok(text.includes(MCP_ENDPOINT));
});

void test('GET /mcp is not the JSON-RPC endpoint (POST-only) → 404', async () => {
  const res = await app.fetch(new Request('https://install.doctor/mcp'));
  assert.equal(res.status, 404);
});

void test('registered tools are all read-only (no mutating verb prefixes)', () => {
  // A mutating tool would start with an action verb. Read tools here begin with
  // info/list/how — never a verb that changes state. (Substring checks would
  // false-positive on the product name "install.doctor"; prefix is the signal.)
  const mutatingPrefix =
    /^(create|delete|remove|update|write|run|execute|provision|apply|deploy|pay|charge|rotate|set|put|post|enable|disable|start|stop)[_-]/i;
  for (const tool of INSTALL_DOCTOR_MCP_TOOLS) {
    assert.equal(
      mutatingPrefix.test(tool.name),
      false,
      `tool ${tool.name} looks mutating`,
    );
    // Positive allowlist: every tool is a known read-only shape (info / list / how).
    assert.ok(
      /^(install_doctor_info|list_|how_)/.test(tool.name),
      `tool ${tool.name} is not a known read-only shape`,
    );
  }
});

void test('a tool with no parameters rejects unexpected properties', async () => {
  const { json } = await rpc({
    jsonrpc: '2.0',
    id: 9,
    method: 'tools/call',
    params: { name: 'install_doctor_info', arguments: { execute: true } },
  });
  assert.equal(expectError(json).code, -32602);
});
