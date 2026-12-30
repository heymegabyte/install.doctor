# Follow-up on outstanding branches

The first integration at `111f0b52` preserved seven separate tips. This review records later decisions while keeping the original evidence intact.

## Compatible changes

- #211 `dependabot/github_actions/github-actions-3319c02d10` (`95d98bf0`) — Use the proposed Node and Go setup revisions only for platform, site build and broker validation. Keep the protected bootstrap, production, deployment, preview and image publishing workflows unchanged. Actionlint and six offline workflow contract suites passed.
- #180 `dependabot/npm_and_yarn/site/site-npm-6875c9ae95` (`6c42d652`) — Apply the same-major Store, node-fetch, Prismic DOM, PrismJS, ts-node and two type declaration updates. Preserve Stencil and TypeScript 4 compatibility. The proposed compiler rejected the current options and still yielded 205 diagnostics with those options migrated. The selected lock passed offline npm ci, type checking and a production Stencil build.
- #195 `dependabot/npm_and_yarn/packages/aid-core/workspace-npm-947cda9303` (`36cb446d`) — Install semver 7.8.6 from its integrity-checked lock in isolation and verify all seven consuming ranges. The full docs npm ci dry run hits the same React 16 and Prismic peer conflict before and after. Keep the installed typescript-eslint peer range (below 6.1), legacy React and Docusaurus, and the qualified control-plane dependencies. The proposed compiler 7 and grouped runtime upgrades require separate migrations.
- #57 `26_elasticagent` (`2dfb30a3`) — Retain the executable check and explicit missing-agent result. Replace implicit provisioning with a standalone file inspection that never runs a discovered binary. Omit the hardcoded Fleet destination, token rendering and privileged installation. The executable fixture remained untouched.
- #187 `fix/meg-20-elastic-agent-enrollment` (`14aa6586`) — Keep package path fallbacks, the Fleet URL and CA fingerprint checks, sidebar and integration guide. The registry fix is already in main. Preserve existing secret handling and omit automatic enrollment, re-enrollment and log forwarding. The isolated CLI test, input checks and documented example passed without running an agent or connecting to Fleet.

## Separate histories

- #59 `29_etcd` (`fa3b21e5`) embeds private peer addresses without evidence they are examples. Its unattended hook would start an unauthenticated foreground server. Keep this history separate to preserve network privacy and the current startup behavior.
- `claude/grants-cloudflare-build-guide-jMkmJ` (`12db9e46`) is an unrelated application guide containing production resource identifiers. Keep its history with the application owner pending a decision on publication.

The five additional merge parents bring the original total to 67 of 69 non-main tips. That count includes the published `master` tip. Its signed release role remains separate from `main`. This follow-up leaves production, activation, release and deployment workflows unchanged, along with bootstrap identities, control-plane dependencies and machine provisioning.
