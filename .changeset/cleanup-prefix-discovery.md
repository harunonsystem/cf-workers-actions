---
"cf-workers-actions": minor
---

Add opt-in prefix discovery mode to the cleanup action: with `discover-by-prefix: true` and a `worker-prefix` ending in a hyphen (e.g. `myapp-pr-`), all account workers whose names start with the prefix and are strictly longer than it are discovered and targeted (subject to `exclude` and `dry-run`). This recovers orphaned preview workers whose exact names are unknown, e.g. when a run was cancelled before its cleanup step finished. Boolean inputs are now parsed strictly and case-insensitively, and inputs that parse to zero entries are rejected before any API call.
