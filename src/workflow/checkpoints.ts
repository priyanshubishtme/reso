import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
  AgentWorkflowCheckpoint,
  AgentWorkflowRunOutput,
  AgentWorkflowRunner,
  AgentWorkflowStreamEvent
} from "@future-agi/omega-core";
import type { RunLogger } from "../logger.ts";

export interface SavedCheckpoint {
  workflowRunId: string;
  checkpoint: AgentWorkflowCheckpoint;
  savedAt: string;
}

type Workflow = Parameters<AgentWorkflowRunner["run"]>[0];

export function checkpointPath(dataDir: string, workflowId: string, itemKey: string): string {
  return join(dataDir, "checkpoints", workflowId, `${itemKey}.json`);
}

export function readSavedCheckpoint(filePath: string): SavedCheckpoint | null {
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Partial<SavedCheckpoint> & Partial<AgentWorkflowCheckpoint>;
    if (parsed.checkpoint !== undefined && typeof parsed.checkpoint.phase === "string") {
      return {
        workflowRunId: parsed.workflowRunId ?? parsed.checkpoint.id ?? "unknown",
        checkpoint: parsed.checkpoint,
        savedAt: parsed.savedAt ?? new Date().toISOString()
      };
    }
    if (typeof parsed.phase === "string" && parsed.state !== undefined) {
      return {
        workflowRunId: parsed.id ?? "unknown",
        checkpoint: parsed as AgentWorkflowCheckpoint,
        savedAt: new Date().toISOString()
      };
    }
    return null;
  } catch {
    // A corrupt checkpoint is treated as absent; finished work stays in SQLite and upserts are idempotent.
    return null;
  }
}

/**
 * Persists every Omega workflow checkpoint to disk before the next superstep starts.
 * Writes go to a temp file and are renamed, so a kill during the write keeps the last good checkpoint.
 */
export function createCheckpointSaver(
  filePath: string,
  logger: RunLogger
): (event: AgentWorkflowStreamEvent) => void {
  mkdirSync(dirname(filePath), { recursive: true });
  return (event: AgentWorkflowStreamEvent) => {
    if (event.kind !== "workflow.checkpointed") return;
    const checkpoint = event.checkpoint;
    if (checkpoint === undefined) return;
    const saved: SavedCheckpoint = {
      workflowRunId: event.workflowRunId,
      checkpoint,
      savedAt: new Date().toISOString()
    };
    writeFileSync(`${filePath}.tmp`, JSON.stringify(saved));
    renameSync(`${filePath}.tmp`, filePath);
    appendFileSync(
      `${filePath}.history.jsonl`,
      `${JSON.stringify({
        ts: saved.savedAt,
        phase: checkpoint.phase,
        superstep: checkpoint.superstep,
        completed: checkpoint.completedNodeIds,
        next: checkpoint.nextNodeIds
      })}\n`
    );
    logger.info("workflow.checkpoint", {
      itemKey: itemKeyFromPath(filePath),
      phase: checkpoint.phase,
      superstep: checkpoint.superstep,
      next: checkpoint.nextNodeIds.join(",")
    });
  };
}

function itemKeyFromPath(filePath: string): string {
  const base = filePath.split(/[\\/]/).pop() ?? filePath;
  return base.replace(/\.json$/, "");
}

export interface WorkflowRunResult {
  outcome: "started" | "resumed" | "skipped" | "failed";
  run: AgentWorkflowRunOutput | null;
}

export async function runOrResumeWorkflow(args: {
  runner: AgentWorkflowRunner;
  workflow: Workflow;
  input: Record<string, string>;
  checkpointFile: string;
  itemKey: string;
  logger: RunLogger;
}): Promise<WorkflowRunResult> {
  const { runner, workflow, input, checkpointFile, itemKey, logger } = args;
  const saved = readSavedCheckpoint(checkpointFile);
  if (saved !== null && saved.checkpoint.phase === "finished") {
    logger.info("workflow.skip_finished", { itemKey });
    return { outcome: "skipped", run: null };
  }

  if (saved !== null) {
    logger.info("workflow.resume", {
      itemKey,
      phase: saved.checkpoint.phase,
      superstep: saved.checkpoint.superstep,
      next: saved.checkpoint.nextNodeIds.join(",")
    });
    const restoredInput = saved.checkpoint.state.input;
    const resumeInput = { input: restoredInput === undefined ? input : restoredInput };
    const run = await runner.resume(workflow, resumeInput, { checkpoint: saved.checkpoint });
    const outcome = run.status === "failed" ? "failed" : "resumed";
    logger.info("workflow.resume_finished", { itemKey, status: run.status, supersteps: run.supersteps });
    return { outcome, run };
  }

  logger.info("workflow.start", { itemKey });
  const run = await runner.run(workflow, { input });
  const outcome = run.status === "failed" ? "failed" : "started";
  logger.info("workflow.finished", { itemKey, status: run.status, supersteps: run.supersteps });
  return { outcome, run };
}
