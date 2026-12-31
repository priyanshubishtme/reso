import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { formatStatus } from "./approvals.ts";
import {
  ensureDirs,
  loadConfig,
  loadDotEnv,
  type AppConfig,
  type ConfigOverrides
} from "./config.ts";
import { DeskDb } from "./db.ts";
import { describeError, makeRunId, RunLogger } from "./logger.ts";
import { DeskMemory } from "./memory.ts";
import { DeskSession, reportPathFor } from "./night-shift.ts";

interface ParsedArgs {
  command: string;
  flags: Record<string, string>;
  booleans: Set<string>;
  positional: string[];
}

const BOOLEAN_FLAGS = new Set(["once", "quiet", "dry-run", "help"]);

function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = { command: "", flags: {}, booleans: new Set(), positional: [] };
  let i = 0;
  while (i < argv.length) {
    const token = argv[i] ?? "";
    if (token.startsWith("--")) {
      const key = token.slice(2);
      if (BOOLEAN_FLAGS.has(key)) {
        parsed.booleans.add(key);
        i += 1;
        continue;
      }
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        parsed.flags[key] = next;
        i += 2;
      } else {
        parsed.booleans.add(key);
        i += 1;
      }
      continue;
    }
    if (parsed.command === "") parsed.command = token;
    else parsed.positional.push(token);
    i += 1;
  }
  return parsed;
}

function numberFrom(value: string | undefined, envValue: string | undefined, fallback: number): number {
  const parsed = Number(value ?? envValue ?? "");
  return Number.isFinite(parsed) ? parsed : fallback;
}

function buildConfig(args: ParsedArgs): AppConfig {
  const cwd = process.cwd();
  const overrides: ConfigOverrides = {};
  if (args.flags["data-dir"] !== undefined) overrides.dataDir = resolve(cwd, args.flags["data-dir"]);
  if (args.flags["runs-dir"] !== undefined) overrides.runsDir = resolve(cwd, args.flags["runs-dir"]);
  if (args.flags["reports-dir"] !== undefined) overrides.reportsDir = resolve(cwd, args.flags["reports-dir"]);
  if (args.flags.source === "gmail" || args.flags.source === "fake") overrides.source = args.flags.source;
  if (args.flags.search === "fixture" || args.flags.search === "ddg" || args.flags.search === "tavily") {
    overrides.searchProvider = args.flags.search;
  }
  if (args.flags.model !== undefined) overrides.modelSpec = args.flags.model;
  if (args.flags["hang-agent"] !== undefined) overrides.hangAgent = args.flags["hang-agent"];
  overrides.dryRunTelegram = args.booleans.has("dry-run");
  if (overrides.source === "fake" && overrides.dryRunTelegram && args.flags["fixture-time"]) {
    const clock = Date.parse(args.flags["fixture-time"]);
    if (!Number.isFinite(clock)) throw new Error("Invalid fixture time");
    overrides.now = () => new Date(clock);
  }
  return loadConfig(process.env, overrides);
}

function usage(): string {
  return [
    "Opportunity Desk - approval-gated opportunity agent on Omega",
    "",
    "Commands:",
    "  night-shift [--once] [--hours 6] [--interval 30] [--source fake|gmail]",
    "              [--dry-run] [--model <vendor:model>] [--hang-agent triage|researcher|writer|reporter]",
    "  listen      Poll Telegram for Approve / Edit / Reject (Ctrl+C to stop)",
    "  status      Show collected counts, opportunities and pending drafts",
    "  report      Print the latest morning report",
    "  baseline <minutes>  Record your current daily minutes on mail",
    "",
    "Common flags: --data-dir <dir> --runs-dir <dir> --reports-dir <dir> --run-id <id> --quiet",
    ""
  ].join("\n");
}

async function commandNightShift(args: ParsedArgs): Promise<void> {
  loadDotEnv();
  const config = buildConfig(args);
  ensureDirs(config);
  const once = args.booleans.has("once");
  const runId = args.flags["run-id"] ?? makeRunId(once ? "demo" : "night-shift", config.now());
  const logger = new RunLogger({ runsDir: config.runsDir, runId, echo: !args.booleans.has("quiet") });
  const session = new DeskSession(config, logger);
  try {
    if (once) {
      const summary = await session.runCycle({ forceDigest: true });
      const reportPath = reportPathFor(config, summary.digestKey);
      console.log(
        `Cycle done: fetched=${summary.fetched} new=${summary.newEmails} processed=${summary.processed} resumed=${summary.resumed} skipped=${summary.skipped} failed=${summary.failed} digest=${summary.digestStatus}`
      );
      if (existsSync(reportPath)) console.log(`Morning report: ${reportPath}`);
      if (config.telegram === null) console.log("Telegram is not configured, so delivery stayed in files.");
      console.log(`Log: ${logger.logPath}`);
      return;
    }
    const hours = numberFrom(args.flags.hours, process.env.NIGHT_SHIFT_HOURS, 6);
    const intervalMinutes = numberFrom(args.flags.interval, process.env.NIGHT_SHIFT_INTERVAL_MINUTES, 30);
    await session.nightShift({ hours, intervalMinutes });
    console.log(`Night shift finished. Log: ${logger.logPath}`);
  } finally {
    session.close();
  }
}

async function commandListen(args: ParsedArgs): Promise<void> {
  loadDotEnv();
  const config = buildConfig(args);
  if (config.telegram === null) {
    console.error("Telegram is not configured. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env.");
    process.exitCode = 1;
    return;
  }
  ensureDirs(config);
  const runId = args.flags["run-id"] ?? makeRunId("listen", config.now());
  const logger = new RunLogger({ runsDir: config.runsDir, runId, echo: !args.booleans.has("quiet") });
  const session = new DeskSession(config, logger);
  let stopping = false;
  const stop = (): void => {
    stopping = true;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  console.log("Listening for Telegram approvals. Press Ctrl+C to stop.");
  try {
    while (!stopping) {
      try {
        await session.pollApprovals(25);
      } catch (error) {
        logger.error("telegram.poll_failed", error);
        await new Promise((resolveWait) => setTimeout(resolveWait, 2000));
      }
    }
    logger.info("listen.stop");
  } finally {
    session.close();
  }
}

function openDbFromArgs(args: ParsedArgs): DeskDb {
  const cwd = process.cwd();
  const dataDir = args.flags["data-dir"] !== undefined ? resolve(cwd, args.flags["data-dir"]) : resolve(cwd, process.env.DATA_DIR ?? "data");
  return new DeskDb(resolve(dataDir, "opportunity-desk.sqlite"));
}

function commandStatus(args: ParsedArgs): void {
  loadDotEnv();
  const db = openDbFromArgs(args);
  try {
    console.log(formatStatus(db));
    const opportunities = db.listOpportunities();
    console.log("\nOpportunities (deadline order):");
    if (opportunities.length === 0) console.log("- none");
    for (const opportunity of opportunities.slice(0, 25)) {
      const deadline = opportunity.deadline ?? "no clear deadline";
      const verdict = opportunity.research?.verdict ?? "not researched";
      console.log(`- ${opportunity.title} | ${deadline} | verdict: ${verdict}`);
    }
    console.log("\nDrafts:");
    const drafts = db.listDrafts();
    if (drafts.length === 0) console.log("- none");
    for (const draft of drafts) {
      console.log(`- ${draft.id} | ${draft.status} | ${draft.subject}${draft.externalDraftId === null ? "" : " | gmail: " + draft.externalDraftId}`);
    }
    console.log("\nDelivery is manual: nothing is sent without approval.");
  } finally {
    db.close();
  }
}

function commandReport(args: ParsedArgs): void {
  loadDotEnv();
  const db = openDbFromArgs(args);
  try {
    const latest = db.getLatestDigest();
    if (latest === null) {
      console.log("No morning report yet. Run: npm run demo");
      return;
    }
    console.log(`Morning report ${latest.digestKey} (${latest.createdAt})\n`);
    console.log(latest.content);
  } finally {
    db.close();
  }
}

async function commandBaseline(args: ParsedArgs): Promise<void> {
  loadDotEnv();
  const raw = args.positional[0] ?? args.flags.minutes;
  const minutes = Number(raw);
  if (raw === undefined || !Number.isFinite(minutes) || minutes < 0) {
    console.error("Usage: node src/cli.ts baseline <minutes-per-day>");
    process.exitCode = 1;
    return;
  }
  const config = buildConfig(args);
  const db = openDbFromArgs(args);
  try {
    db.setBaselineMinutes(minutes);
    const memory = new DeskMemory(config.dataDir);
    const backend = await memory.remember(`Baseline mail time is ${minutes} minutes per day.`, {
      tags: ["baseline"],
      importance: 0.8,
      kind: "preference"
    });
    console.log(`Baseline saved: ${minutes} minutes per day (memory: ${backend}).`);
  } finally {
    db.close();
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const command = args.command === "" ? "help" : args.command;
  if (args.booleans.has("help") || command === "help") {
    console.log(usage());
    return;
  }
  if (command === "night-shift") return commandNightShift(args);
  if (command === "listen") return commandListen(args);
  if (command === "status") {
    commandStatus(args);
    return;
  }
  if (command === "report") {
    commandReport(args);
    return;
  }
  if (command === "baseline") return commandBaseline(args);
  console.error(`Unknown command: ${command}\n`);
  console.log(usage());
  process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error(`Error: ${describeError(error)}`);
  process.exitCode = 1;
}
