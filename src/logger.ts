import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export type LogValue = string | number | boolean | null | undefined | string[];
export type LogFields = Record<string, LogValue>;

export interface LoggerOptions {
  runsDir: string;
  runId: string;
  echo?: boolean;
}

const BLOCKED_KEY = /(token|secret|password|authorization|api[_-]?key|body|raw|prompt|snippet|subject|recipient|^from$|^to$)/i;
const SECRET_PATTERN = /(bearer\s+[a-z0-9._~+/=-]+|sk-[a-z0-9_-]{8,}|bot\d+:[a-z0-9_-]{10,}|ya29\.[a-z0-9._-]+)/gi;

export function redactText(value: string, maxLength = 300): string {
  return value.replace(SECRET_PATTERN, "[redacted]").slice(0, maxLength);
}

export function safeFields(fields: LogFields = {}): LogFields {
  const safe: LogFields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (BLOCKED_KEY.test(key)) continue;
    if (typeof value === "string") {
      safe[key] = redactText(value, 200);
    } else if (Array.isArray(value)) {
      safe[key] = value.slice(0, 20).map((item) => redactText(String(item), 80));
    } else {
      safe[key] = value;
    }
  }
  return safe;
}

export function makeRunId(prefix: string, date: Date): string {
  const iso = date.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/[:]/g, "-");
  return `${prefix}-${iso}`;
}

export function describeError(error: unknown): string {
  if (error instanceof Error) return redactText(error.message, 300);
  return redactText(String(error), 300);
}

export class RunLogger {
  readonly runId: string;
  readonly runsDir: string;
  readonly logPath: string;
  readonly jsonlPath: string;
  private readonly echo: boolean;

  constructor(options: LoggerOptions) {
    this.runId = options.runId;
    this.runsDir = options.runsDir;
    this.echo = options.echo ?? true;
    this.logPath = join(options.runsDir, `${options.runId}.log`);
    this.jsonlPath = join(options.runsDir, `${options.runId}.jsonl`);
    mkdirSync(options.runsDir, { recursive: true });
  }

  info(event: string, fields: LogFields = {}): void {
    this.write("INFO", event, fields);
  }

  warn(event: string, fields: LogFields = {}): void {
    this.write("WARN", event, fields);
  }

  error(event: string, error: unknown, fields: LogFields = {}): void {
    this.write("ERROR", event, { ...fields, error: describeError(error) });
  }

  private write(level: string, event: string, fields: LogFields): void {
    const safe = safeFields(fields);
    const timestamp = new Date().toISOString();
    const tail = Object.entries(safe)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => `${key}=${Array.isArray(value) ? value.join(",") : String(value)}`)
      .join(" ");
    const line = `[${timestamp}] ${level} ${event}${tail.length > 0 ? ` ${tail}` : ""}`;
    appendFileSync(this.logPath, `${line}\n`);
    appendFileSync(
      this.jsonlPath,
      `${JSON.stringify({ ts: timestamp, level, event, runId: this.runId, ...safe })}\n`
    );
    if (this.echo) console.log(line);
  }
}

export function createNullLogger(runId = "test"): RunLogger {
  return new RunLogger({ runsDir: join(process.cwd(), "data", "null-runs"), runId, echo: false });
}
