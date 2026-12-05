# Cleanup Action Examples

Clean up and delete Cloudflare Workers based on specific names or prefix+numbers.

## Quick Start

Choose the example that best fits your use case:

### 1. [basic-workflow.yml](./basic-workflow.yml)

**Simple PR cleanup** - Automatically delete worker when PR is closed

```yaml
# When PR #123 is closed -> deletes "myapp-pr-123"
worker-names: "myapp-pr-${{ github.event.pull_request.number }}"
```

### 2. [multi-trigger.yml](./multi-trigger.yml)

**Production-ready** - Multiple triggers with protection

- ✅ Manual execution via workflow_dispatch
- ✅ Prefix + Numbers mode for batch deletion
- ✅ Environment protection with `exclude`
- ✅ Dry-run preview

---

## Deletion Modes

### Mode 1: Exact Match (`worker-names`)

Delete specific workers by name

```yaml
worker-names: "myapp-pr-1,myapp-pr-2"
```

**Result**: Only `myapp-pr-1` and `myapp-pr-2` are deleted

### Mode 2: Prefix + Numbers (`worker-prefix` + `worker-numbers`)

Delete workers by combining prefix with numbers

```yaml
worker-prefix: "myapp-pr-"
worker-numbers: "1,2,3"
```

**Result**: Deletes `myapp-pr-1`, `myapp-pr-2`, `myapp-pr-3`

### Mode 3: Prefix Discovery (`discover-by-prefix: true` + `worker-prefix`)

Discover and target **all** workers in the account whose names start with the
prefix. Discovery is an explicit opt-in and cannot be combined with
`worker-names` or `worker-numbers`. Use this to sweep orphaned preview
workers whose exact names are unknown (for example, when a run was cancelled
before its cleanup step).

```yaml
worker-prefix: "myapp-pr-"
discover-by-prefix: "true"
dry-run: "true" # previews the matches only; set to "false" to actually delete
```

**Result** (with `dry-run: "true"` as above): nothing is deleted; the matching
`myapp-pr-*` workers are only listed in the `dry-run-results` output and step
summary. Review them, then re-run with `dry-run: "false"` to delete.

**Matching rules** (and their limits):

- The prefix **must end with a hyphen `-`** (e.g. `myapp-pr-`); a bare word
  like `foo` is rejected with a validation error before any API call.
- A worker matches only when its name starts with the prefix **and is strictly
  longer** than the prefix. This prevents exactly two collisions: an exact
  match on the stem (`foo-` never matches `foo`) and concatenated unrelated
  words (`foo-` never matches `foobar`).
- It does **not** prevent matching other workers that share the hyphenated
  prefix: `foo-` still matches `foo-production` and every live preview
  worker named `foo-*`.

**Caution**: discovery targets every matching worker in the account, including
previews of open pull requests. Always use a preview-specific prefix (e.g.
`my-app-pr-`), protect workers with `exclude` (e.g.
`exclude: "*-production"`) where needed, and check the dry-run output first
before any deletion.

---

## Protecting Environments

Use `exclude` to protect production and staging workers:

```yaml
worker-names: "myapp-pr-1"
exclude: "myapp,myapp-dev,myapp-stg"
```

**Supports**:

- Exact names: `myapp`, `myapp-dev`
- Wildcards: `*-production`, `myapp-release-*`

---

## Action Inputs

| Input                   | Description                                            | Required | Default |
| ----------------------- | ------------------------------------------------------ | -------- | ------- |
| `worker-prefix`         | Worker name prefix (e.g., `myapp-pr-`)                 | No       | -       |
| `worker-numbers`        | Numbers to delete (e.g., `1,2,3`)                      | No       | -       |
| `worker-names`          | Full names (overrides prefix+numbers)                  | No       | -       |
| `exclude`               | Workers/patterns to exclude                            | No       | -       |
| `dry-run`               | Preview mode (`true` = no deletion)                    | No       | `true`  |
| `discover-by-prefix`    | Discover all workers matching `worker-prefix` (opt-in) | No       | `false` |
| `cloudflare-api-token`  | Cloudflare API Token                                   | Yes      | -       |
| `cloudflare-account-id` | Cloudflare Account ID                                  | Yes      | -       |

## Action Outputs

| Output            | Description                                           |
| ----------------- | ----------------------------------------------------- |
| `deleted-workers` | List of deleted workers (JSON array)                  |
| `deleted-count`   | Number of workers deleted                             |
| `skipped-workers` | List of skipped workers (JSON array)                  |
| `dry-run-results` | Workers that would be deleted in dry-run (JSON array) |

---

## Usage

Copy one of the example files to `.github/workflows/` in your repository and customize:

1. Replace `myapp` with your worker name prefix
2. Configure `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets
3. Adjust `exclude` patterns for your environments
4. Set `dry-run: 'false'` for actual deletion
