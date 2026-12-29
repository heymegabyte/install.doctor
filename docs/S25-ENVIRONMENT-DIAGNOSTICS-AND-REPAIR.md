# S25 & C25: Idempotent Environment Diagnostics, Setup, and Troubleshooting

**Owner:** `heymegabyte/install.doctor`
**Catalog Coverage:**
- `S25`: Environment diagnostics in `install.doctor` for Sentry setup, release/source-map readiness, and secret-reference troubleshooting.
- `C25`: Cloudflare CLI / Wrangler / Zero Trust Access / Sandbox Bridge environment diagnostics in `install.doctor`.

---

## 1. Non-Destructive Idempotent Diagnostic Checklist

Use these checks to review a workstation or Proxmox host before provisioning.

1. **Node 24 Native TypeScript Runtime**:
   ```bash
   node --version # Must be >= v24.11.0 for native --experimental-strip-types
   ```
2. **Infisical & Secret Reference Hygiene (`S08`, `L17`)**:
   - Verify secrets are injected via Infisical Universal Auth or Cloudflare Worker secrets rather than plaintext `.env` or `wrangler.toml` literals.
3. **Langfuse Fail-Open Local JSONL Spool (`L18`, `L19`)**:
   - Default spool path: `~/.cache/megabyte/ai/langfuse-spool/traces.jsonl` (or `$LANGFUSE_SPOOL_DIR/traces.jsonl`).
   - Verify the directory mode is `0700` and inspect local replay status if a spool is configured.
4. **Sentry Release & Debug-ID Readiness (`S01–S03`, `S22`, `S25`)**:
   - Confirm `SENTRY_RELEASE` / service version tags and `beforeSend` PII scrubbing hooks are active before enabling production error sampling.
5. **Cloudflare Wrangler & Zero Trust Access (`C01–C04`, `C22`, `C25`)**:
   - Confirm `wrangler.toml` separates local/preview/production bindings and all Cloudflare Access applications enforce Google-only SSO (`auto_redirect_to_identity: true`) restricted to authorized owner emails.
