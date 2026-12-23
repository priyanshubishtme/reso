import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { FileMemoryStore } from "@future-agi/omega-memory";
import { describeError } from "./logger.ts";

export type MemoryKindName = "semantic" | "preference" | "episodic" | "procedural";
export type MemoryBackend = "omega-file-memory" | "local-fallback";

export interface RememberOptions {
  tags?: string[];
  importance?: number;
  kind?: MemoryKindName;
  ownerId?: string;
}

export interface DeskMemoryOptions {
  /**
   * On Windows without developer mode, Omega's FileMemoryStore lock uses a
   * symlink and can fail with EPERM. Set false to force the local fallback.
   */
  nativeStore?: boolean;
}

/**
 * Durable user memory backed by Omega's FileMemoryStore, with a small JSONL
 * fallback for Windows machines where symlink locks are not permitted.
 * Stores small facts only (baseline time, run summaries), never email bodies.
 */
export class DeskMemory {
  readonly filePath: string;
  readonly fallbackPath: string;
  private readonly store: FileMemoryStore | null;

  constructor(dataDir: string, options: DeskMemoryOptions = {}) {
    mkdirSync(dataDir, { recursive: true });
    this.filePath = join(dataDir, "omega-memory.json");
    this.fallbackPath = join(dataDir, "memory-fallback.jsonl");
    this.store = options.nativeStore === false ? null : new FileMemoryStore(this.filePath);
  }

  async remember(content: string, options: RememberOptions = {}): Promise<MemoryBackend> {
    const record = {
      scope: "user" as const,
      ownerId: options.ownerId ?? "priyanshu",
      content,
      tags: options.tags ?? ["opportunity-desk"],
      importance: options.importance ?? 0.6,
      kind: options.kind ?? "semantic"
    };
    if (this.store !== null) {
      try {
        await this.store.put(record);
        return "omega-file-memory";
      } catch (error) {
        this.appendFallback(record, describeError(error));
        return "local-fallback";
      }
    }
    this.appendFallback(record, "native store disabled");
    return "local-fallback";
  }

  private appendFallback(record: Omit<Parameters<FileMemoryStore["put"]>[0], "id" | "createdAt" | "updatedAt">, reason: string): void {
    appendFileSync(
      this.fallbackPath,
      `${JSON.stringify({ ...record, createdAt: new Date().toISOString(), fallbackReason: reason })}\n`
    );
  }
}
