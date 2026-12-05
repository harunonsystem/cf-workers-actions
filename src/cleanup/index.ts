import * as core from "@actions/core";
import { CloudflareApi } from "../shared/lib/cloudflare-api";
import { env } from "../shared/lib/env";
import { CLEANUP_ERROR_OUTPUTS, handleActionError } from "../shared/lib/error-handler";
import { info } from "../shared/lib/logger";
import { parseCommaSeparatedList } from "../shared/lib/string-utils";
import { getActionInputs } from "../shared/validation";
import {
  createDefaultCleanupPolicyDependencies,
  defaultRateLimitRetryDependencies,
  executeCleanupPolicy,
  withRateLimitRetry
} from "./cleanup-policy";
import { CleanupInputConfig, CleanupInputSchema } from "./schemas";
import {
  createCleanupSummary,
  createDryRunSummary,
  createExclusionFilter,
  filterWorkersByExclusion,
  parseStrictBooleanInput,
  parseWorkerNamesInput,
  setCleanupOutputs,
  setEmptyCleanupOutputs
} from "./utils";

async function run(): Promise<void> {
  try {
    // Get and validate inputs
    const inputs = getActionInputs(CleanupInputSchema, CleanupInputConfig, (raw) => {
      const rawWorkerNames = core.getInput("worker-names");
      const rawWorkerNumbers = core.getInput("worker-numbers");
      const workerPrefix = core.getInput("worker-prefix");

      // Parse boolean inputs strictly (case-insensitive) so that typos like
      // "yes" can never silently fall back to live deletion.
      const dryRun = parseStrictBooleanInput(String(raw.dryRun ?? ""), "dry-run", true);
      const discoverByPrefix = parseStrictBooleanInput(
        String(raw.discoverByPrefix ?? ""),
        "discover-by-prefix",
        false
      );

      // Reject inputs that parse to zero entries (e.g. ",," or ", "):
      // silently treating them as "not provided" could trigger unintended modes.
      const namesProvided = rawWorkerNames.trim().length > 0;
      const numbersProvided = rawWorkerNumbers.trim().length > 0;
      if (namesProvided && parseCommaSeparatedList(rawWorkerNames).length === 0) {
        throw new Error(
          'Input validation failed: "worker-names" was provided but contains no valid entries'
        );
      }
      if (numbersProvided && parseCommaSeparatedList(rawWorkerNumbers).length === 0) {
        throw new Error(
          'Input validation failed: "worker-numbers" was provided but contains no valid entries'
        );
      }

      if (discoverByPrefix) {
        if (namesProvided || numbersProvided) {
          throw new Error(
            'Input validation failed: "discover-by-prefix" cannot be combined with "worker-names" or "worker-numbers"'
          );
        }
        if (!workerPrefix) {
          throw new Error(
            'Input validation failed: "discover-by-prefix" requires "worker-prefix" to be set'
          );
        }
        if (!workerPrefix.endsWith("-")) {
          throw new Error(
            'Input validation failed: "worker-prefix" must end with a hyphen "-" (e.g. "myapp-pr-") when "discover-by-prefix" is true, so the prefix cannot collide with exact production names or unrelated words'
          );
        }
      }

      // Parse worker names from various input formats
      const workerNames = parseWorkerNamesInput(rawWorkerNames, rawWorkerNumbers, workerPrefix);
      return {
        ...raw,
        workerNames,
        dryRun,
        discoverByPrefix
      };
    });
    if (!inputs) {
      throw new Error("Input validation failed");
    }

    // Initialize Cloudflare API client
    const cf = new CloudflareApi(inputs.cloudflareApiToken, inputs.cloudflareAccountId);

    // Discovery mode (explicit opt-in via discover-by-prefix): list account
    // workers and match every script whose name starts with the prefix and is
    // strictly longer than it, so exact production names or unrelated words
    // sharing the stem can never match. This recovers orphaned preview workers
    // whose exact names are unknown (e.g. runs cancelled before their cleanup
    // step finished).
    let workerNames = inputs.workerNames ?? [];
    if (inputs.discoverByPrefix && inputs.workerPrefix) {
      const prefix = inputs.workerPrefix;
      info(`🔍 Discovering workers with prefix: ${prefix}`);
      const accountWorkers = await withRateLimitRetry(
        () => cf.listWorkers(),
        "list workers",
        defaultRateLimitRetryDependencies
      );
      workerNames = accountWorkers
        .map((worker) => worker.id)
        .filter((id) => id.startsWith(prefix) && id.length > prefix.length);
      info(
        `Discovered ${workerNames.length} workers matching prefix "${prefix}" (of ${accountWorkers.length} total)`
      );
    }

    info(`Processing specific workers: ${workerNames.join(", ")}`);
    const workersToProcess = filterWorkersByExclusion(
      workerNames,
      createExclusionFilter(inputs.exclude)
    );

    // Early exit if no workers to process
    if (workersToProcess.length === 0) {
      info("No workers found to process");
      setEmptyCleanupOutputs();
      return;
    }

    const result = await executeCleanupPolicy(
      { workerNames: workersToProcess, dryRun: inputs.dryRun },
      createDefaultCleanupPolicyDependencies(cf.deleteWorker.bind(cf))
    );

    if (result.dryRun) {
      setCleanupOutputs(result, true);
      await createDryRunSummary(result.deletedWorkers);
    } else {
      setCleanupOutputs(result, false);
      await createCleanupSummary(result, workersToProcess.length);
      info(
        `✅ Cleanup completed: ${result.deletedWorkers.length} deleted, ${result.skippedWorkers.length} skipped`
      );
    }
  } catch (err) {
    await handleActionError(err, {
      summaryTitle: "Cloudflare Workers Cleanup Failed",
      outputs: CLEANUP_ERROR_OUTPUTS
    });
  }
}

export { run };

// Execute if not in test environment
if (!env.isTest()) {
  void run();
}
