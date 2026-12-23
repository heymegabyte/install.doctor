# Reject contradictory Infisical records

**Architect:** Codex

**Architect Role:** assigned

The standalone Worker reader stops on a failed reply envelope but accepts a failure on the audited project, sync or masked secret record inside that same reply. That can produce a false source observation after an unnecessary follow-up read. Close this gap without collecting additional data, changing authorization, or expanding the endpoints.
