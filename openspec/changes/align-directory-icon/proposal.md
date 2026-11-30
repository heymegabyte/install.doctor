# Align the Install Doctor icon

Owner, Codex current session.

Match the directory mark on the website favicon, Apple touch icon, and PWA install icons. Check the committed assets and live Firebase release.

The existing Firebase workflow builds the site but its publish step is blocked. The Cloudflare asset Worker publishes the icon and manifest URLs without replacing the site. The route suffixes also accept the existing cache-version parameters, and the Worker forwards requests for other paths to the original origin. Deploy with `node deploy/brand-icons/build.mjs` and `wrangler deploy --config deploy/brand-icons/wrangler.json`.
