---
"cf-workers-actions": minor
---

Add prefix discovery mode to the cleanup action: when `worker-prefix` is given without `worker-names` or `worker-numbers`, all account workers whose names start with the prefix are discovered and targeted (subject to `exclude` and `dry-run`). This recovers orphaned preview workers whose exact names are unknown, e.g. when a run was cancelled before its cleanup step finished.
