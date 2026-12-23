# Check the calendar tool before using it

**Architect:** Codex

**Architect Role:** assigned

Prefer GNU epoch syntax when a known UTC date renders correctly. Otherwise require the BSD epoch syntax to produce the same known date. Never retry an actual conversion failure as a filename lookup. Require a canonical eight-digit result. Use the existing Node dependency as an independent UTC calendar oracle in the publisher fixture.

A malformed result, unsupported tool, UTC mismatch or changed script digest must stop processing. Revert the script and digest together. Run both Mac tool orders in isolated shells with fixture-only keys. No permission to run a production job follows from this change.

## Qualification

Run `bash openspec/changes/verify-bootstrap-renewal-calendar/verify.sh` and `bash scripts/test-bootstrap-release-publisher.sh` on each available toolchain with the locked control-plane dependencies. Check `bash scripts/test-bootstrap-release-workflow.sh` and the signer digest fixtures.

On the owner Mac, placing GNU coreutils first previously failed at the epoch conversion. Native and GNU runs now each passed all eleven date checks and all 39 isolated publisher checks. The publisher fixture obtains the expected day from Node independently. The offline release suite rejected the obsolete digest before its explicit update, then passed 71 checks. Ten altered pin fixtures still failed as expected. These checks used temporary local fixtures. They do not establish a live signature, active channel or Linux runner success.
