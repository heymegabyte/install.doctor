# Follow-up on outstanding branches

The first integration at `111f0b52` preserved seven separate tips. This review records later decisions while keeping the original evidence intact.

## Compatible changes

- #211 `dependabot/github_actions/github-actions-3319c02d10` (`95d98bf0`) — Use the proposed Node and Go setup revisions only for platform, site build and broker validation. Keep the protected bootstrap, production, deployment, preview and image publishing workflows unchanged. Actionlint and six offline workflow contract suites passed.
- #180 `dependabot/npm_and_yarn/site/site-npm-6875c9ae95` (`6c42d652`) — Apply the same-major Store, node-fetch, Prismic DOM, PrismJS, ts-node and two type declaration updates. Preserve Stencil and TypeScript 4 compatibility. The proposed compiler rejected the current options and still yielded 205 diagnostics with those options migrated. The selected lock passed offline npm ci, type checking and a production Stencil build.
- #195 `dependabot/npm_and_yarn/packages/aid-core/workspace-npm-947cda9303` (`36cb446d`) — Install semver 7.8.6 from its integrity-checked lock in isolation and verify all seven consuming ranges. The full docs npm ci dry run hits the same React 16 and Prismic peer conflict before and after. Keep the installed typescript-eslint peer range (below 6.1), legacy React and Docusaurus, and the qualified control-plane dependencies. The proposed compiler 7 and grouped runtime upgrades require separate migrations.
- #57 `26_elasticagent` (`2dfb30a3`) — Retain the executable check and explicit missing-agent result. Replace implicit provisioning with a standalone file inspection that never runs a discovered binary. Omit the hardcoded Fleet destination, token rendering and privileged installation. The executable fixture remained untouched.
