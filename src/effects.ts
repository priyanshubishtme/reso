import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

export interface EffectEntry {
  ts: string;
  kind: "effect" | "hang";
  step?: string;
  agent?: string;
  itemId: string;
  detail?: string | null;
  pid?: number;
}

/**
 * Append-only evidence file used by the pull-the-plug test.
 * Every completed workflow node records one line. After a crash and resume,
 * a completed node must not appear a second time for the same item.
 */
export class EffectRecorder {
  readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    mkdirSync(dirname(filePath), { recursive: true });
  }

  record(step: string, itemId: string, detail: string | null = null): void {
    this.append({ ts: new Date().toISOString(), kind: "effect", step, itemId, detail, pid: process.pid });
  }

  markHang(agent: string, itemId: string): void {
    this.append({ ts: new Date().toISOString(), kind: "hang", agent, itemId, pid: process.pid });
  }

  private append(entry: EffectEntry): void {
    appendFileSync(this.filePath, `${JSON.stringify(entry)}\n`);
  }
}

export function readEffects(filePath: string): EffectEntry[] {
  if (!existsSync(filePath)) return [];
  const entries: EffectEntry[] = [];
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed !== null && typeof parsed === "object" && "kind" in parsed) {
        entries.push(parsed as EffectEntry);
      }
    } catch {
      // Ignore a partial line left by a hard kill.
    }
  }
  return entries;
}

export function countStepEffects(entries: EffectEntry[], itemId: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of entries) {
    if (entry.kind !== "effect" || entry.itemId !== itemId || entry.step === undefined) continue;
    counts[entry.step] = (counts[entry.step] ?? 0) + 1;
  }
  return counts;
}
