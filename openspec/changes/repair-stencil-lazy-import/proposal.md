# Recover interrupted Install Doctor component imports

- Owner is Codex. INSTALL-DOCTOR-5 occurs on the production homepage when the lazy entry request fails. Stencil turns the rejection into an undefined constructor.
- Scope is the SHA-256 pinned legacy production runtime only. Firebase publication is unavailable. Use a separate Cloudflare route like the brand icon deployment.
- Retry once with a distinct module URL, share that retry across callers and preserve permanent import errors. Keep unknown releases intact.
- Verify baseline failure, interrupted and successful requests, a permanent outage, six viewport widths, unaffected paths, live revision and origin fallback.
- Retire this Worker route when Firebase replaces the runtime with a verified native fix. Remove only its route to roll back immediately.

## Verification and release

Use Playwright 1.66 from the workspace or install it in a disposable checkout. Run `TEST_LOCAL=1 node deploy/stencil-retry/check.mjs` to test the rewrite in Chromium. Set PW_CHROMIUM to an installed Chromium executable if needed. A deliberately permanent failure must still surface the import failure.

Publish with `wrangler deploy --config deploy/stencil-retry/wrangler.json`, purge the versioned and unversioned runtime URLs, then rerun the browser test without TEST_LOCAL. Verify the repair header on the runtime and its absence on the adjacent app entry. Already cached browser or service worker responses may persist until revalidation.
