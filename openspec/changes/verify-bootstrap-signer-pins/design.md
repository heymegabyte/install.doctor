# Compare the files the operator would actually ship

**Architect:** Codex

**Architect Role:** assigned

Both prior digests match the scripts at f6fee84c. The reviewed changes through 79537e16 try GNU stat before the BSD syntax for mode and owner. Neither script changed thereafter on this main revision. Continue checking each copied script before use in the job. Keep a separate test for source drift that runs without GitHub Actions.

Read one unambiguous top-level environment declaration per signer. Reject a missing value, duplicate, override or mismatch. Hash the tracked script bytes without executing the signer. Never derive a replacement pin as part of release execution. Inspect the diff first. Exercise actual changed bytes and mismatched pins on copies, then replay the original files. Undo this change as a unit if a regression appears. The separate master branch and live channel require their own reconciliation.

## Qualification on December 23

Run `bash scripts/test-bootstrap-release-workflow.sh` followed by `bash openspec/changes/verify-bootstrap-signer-pins/verify.sh`. No provider connection or signing material is needed. The former suite passed 60 checks while the new checks identified both stale pins. After correction all 62 passed. Ten altered fixtures failed as expected, and both original checks recovered. All four checks of staged script copies accepted the intended bytes and rejected an appended newline.

The two workflow files passed actionlint. The fixture passed ShellCheck. The existing test retained its seven informational SC2016 messages. No jobs ran on GitHub. The workflows reference master, so changing main alone cannot publish a signed release or restore /start. Keep release publication, activation and branch reconciliation separate from this repair.
