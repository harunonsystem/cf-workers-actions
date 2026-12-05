import * as core from "@actions/core";
import { CloudflareApi } from "../shared/lib/cloudflare-api";
import { env } from "../shared/lib/env";
import { CLEANUP_ERROR_OUTPUTS, handleActionError } from "../shared/lib/error-handler";
import { info } from "../shared/lib/logger";
import { getActionInputs } from "../shared/validation";
import { createDefaultCleanupPolicyDependencies, executeCleanupPolicy } from "./cleanup-policy";
import { CleanupInputConfig, CleanupInputSchema } from "./schemas";
import {
  createCleanupSummary,
  createDryRunSummary,
  createExclusionFilter,
  filterWorkersByExclusion,
  parseWorkerNamesInput,
  setCleanupOutputs,
  setEmptyCleanupOutputs
} from "./utils";

async function run(): Promise<void> {
  try {
    // Get and validate inputs
    const inputs = getActionInputs(CleanupInputSchema, CleanupInputConfig, (raw) => {
      // Parse worker names from various input formats
      const workerNames = parseWorkerNamesInput(
        core.getInput("worker-names"),
        core.getInput("worker-numbers"),
        core.getInput("worker-prefix")
      );
      return {
        ...raw,
        workerNames,
        dryRun: raw.dryRun === "true"
      };
    });
    if (!inputs) {
      throw new Error("Input validation failed");
    }

    // Initialize Cloudflare API client
    const cf = new CloudflareApi(inputs.cloudflareApiToken, inputs.cloudflareAccountId);

    // Discovery mode: when only worker-prefix is given (no names/numbers),
    // list account workers and match every script whose name starts with the
    // prefix. This recovers orphaned preview workers whose exact names are
    // unknown (e.g. runs cancelled before their cleanup step finished).
    let workerNames = inputs.workerNames ?? [];
    if (workerNames.length === 0 && inputs.workerPrefix) {
      info(`🔍 Discovering workers with prefix: ${inputs.workerPrefix}`);
      const accountWorkers = await cf.listWorkers();
      workerNames = accountWorkers
        .map((worker) => worker.id)
        .filter((id) => id.startsWith(inputs.workerPrefix as string));
      info(
        `Discovered ${workerNames.length} workers matching prefix "${inputs.workerPrefix}" (of ${accountWorkers.length} total)`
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
