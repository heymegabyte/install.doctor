# Follow-up on outstanding branches

The first integration at `111f0b52` preserved seven separate tips. This review records later decisions while keeping the original evidence intact.

## Compatible changes

- #211 `dependabot/github_actions/github-actions-3319c02d10` (`95d98bf0`) — Use the proposed Node and Go setup revisions only for platform, site build and broker validation. Keep the protected bootstrap, production, deployment, preview and image publishing workflows unchanged. Actionlint and six offline workflow contract suites passed.
