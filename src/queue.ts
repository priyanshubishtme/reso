// Small background job queue for the hub. Jobs are saved in a JSON file so the
// history survives a server restart, and run one at a time in the server process.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type QueueStatus = "queued" | "running" | "done" | "error";
export type QueueKind = "apply" | "scout" | "email";

export interface QueueJob {
  id: string;
  kind: QueueKind;
  label: string;
  status: QueueStatus;
  createdAt: string;
  startedAt: string;
  finishedAt: string;
  summary: string;
  error: string;
  data: Record<string, unknown>;
}

export interface QueueRunResult {
  summary: string;
  data?: Record<string, unknown>;
}

const MAX_JOBS = 30;

export class HubQueue {
  private jobs: QueueJob[] = [];
  private busy = false;
  private readonly filePath: string;
  private readonly now: () => Date;

  constructor(filePath: string, now: () => Date = () => new Date()) {
    this.filePath = filePath;
    this.now = now;
    this.load();
  }

  private load(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as unknown;
      if (!Array.isArray(parsed)) return;
      this.jobs = parsed.filter((item): item is QueueJob => item !== null && typeof item === "object" && typeof (item as QueueJob).id === "string");
      // A job that was running when the server stopped cannot finish; mark it.
      for (const job of this.jobs) {
        if (job.status === "running" || job.status === "queued") {
          job.status = "error";
          job.error = "The server stopped before this job finished. Add it again.";
          job.finishedAt = this.now().toISOString();
        }
      }
    } catch {
      this.jobs = [];
    }
  }

  private save(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const temp = `${this.filePath}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify(this.jobs.slice(0, MAX_JOBS), null, 2), "utf8");
      renameSync(temp, this.filePath);
    } catch {
      // The queue keeps working in memory even if the file cannot be written.
    }
  }

  list(): QueueJob[] {
    return this.jobs.map((job) => ({ ...job }));
  }

  get(id: string): QueueJob | null {
    const job = this.jobs.find((item) => item.id === id);
    return job === undefined ? null : { ...job };
  }

  isBusy(): boolean {
    return this.busy;
  }

  enqueue(input: { kind: QueueKind; label: string; data?: Record<string, unknown> }): QueueJob {
    const created = this.now().toISOString();
    const job: QueueJob = {
      id: `job_${this.now().getTime().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      kind: input.kind,
      label: input.label.slice(0, 160),
      status: "queued",
      createdAt: created,
      startedAt: "",
      finishedAt: "",
      summary: "",
      error: "",
      data: input.data ?? {}
    };
    this.jobs.unshift(job);
    if (this.jobs.length > MAX_JOBS) this.jobs.length = MAX_JOBS;
    this.save();
    return { ...job };
  }

  /** Run queued jobs one by one with the given handler. Safe to call often. */
  async drain(handler: (job: QueueJob) => Promise<QueueRunResult>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (;;) {
        const job = [...this.jobs].reverse().find((item) => item.status === "queued");
        if (job === undefined) break;
        job.status = "running";
        job.startedAt = this.now().toISOString();
        this.save();
        try {
          const result = await handler({ ...job });
          job.status = "done";
          job.summary = result.summary.slice(0, 600);
          job.data = { ...job.data, ...(result.data ?? {}) };
        } catch (error) {
          job.status = "error";
          job.error = error instanceof Error ? error.message.slice(0, 400) : "The job failed.";
        }
        job.finishedAt = this.now().toISOString();
        this.save();
      }
    } finally {
      this.busy = false;
    }
  }
}
