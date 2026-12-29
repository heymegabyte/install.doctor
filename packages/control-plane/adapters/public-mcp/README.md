# Optional provisioning MCP adapter

The factory exposes four read-only tools through the shared theme.tools MCP Worker. It describes this repository's software catalog, platform priorities, launcher and post-install hooks. It never executes the launcher. This package does not mount any production route.

Use Node 24 or later, yq 4 and the peer dependencies declared in this directory. Run `npm test` here after changing the adapter or the provisioning catalog. The catalog check compares the Worker constants to the checkout so no machine data enters the responses.

Registering the adapter in production requires a separate admission decision. Keep the host routes, identity checks and release configuration unchanged until then.
