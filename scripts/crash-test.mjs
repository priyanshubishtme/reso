#!/usr/bin/env node
/**
 * Pull-the-plug test for Opportunity Desk.
 *
 * 1. Start the night shift on fake data with the Researcher agent told to hang.
 * 2. Wait until the researcher for the first email is running, then kill the
 *    whole process with SIGKILL (the same as closing the terminal).
 * 3. Check the Omega checkpoint on disk.
 * 4. Start a new process on the same data directory. It must resume from the
 *    checkpoint: finished nodes do not run again, and all effects stay unique.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const CLI = join(ROOT, "src", "cli.ts");

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = "true";
    }
  }
  return flags;
}

const flags = parseFlags(process.argv.slice(2));
const workDir = resolve(flags["work-dir"] ?? join(ROOT, "data", "crash-demo"));
const runsDir = resolve(flags["runs-dir"] ?? join(ROOT, "runs", "crash-demo"));
const reportsDir = join(workDir, "reports");
const effectsFile = join(workDir, "effects.jsonl");

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

function readJsonLines(file) {
  if (!existsSync(file)) return [];
  const entries = [];
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      entries.push(JSON.parse(trimmed));
    } catch {
      // Ignore a partial line left by SIGKILL.
    }
  }
  return entries;
}

function fail(message) {
  console.error(`pull-the-plug test FAILED: ${message}`);
  process.exit(1);
}

function spawnCli(runId, extraArgs) {
  const cliArgs = [
    CLI,
    "night-shift",
    "--once",
    "--source",
    "fake",
    "--dry-run",
    // Both processes must evaluate the same sample deadlines, even years later.
    "--fixture-time", "2026-12-24T07:00:00.000Z",
    "--search", "fixture",
    "--data-dir",
    workDir,
    "--runs-dir",
    runsDir,
    "--reports-dir",
    reportsDir,
    "--run-id",
    runId,
    "--quiet",
    ...extraArgs
  ];
  const child = spawn(process.execPath, cliArgs, {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    output += chunk.toString();
  });
  const exited = new Promise((resolveExit) => {
    child.once("exit", (code, signal) => resolveExit({ code, signal, output }));
  });
  return { child, exited };
}

function effectCount(entries, step, itemId) {
  return entries.filter((entry) => entry.kind === "effect" && entry.step === step && entry.itemId === itemId).length;
}

rmSync(workDir, { recursive: true, force: true });
rmSync(runsDir, { recursive: true, force: true });
mkdirSync(workDir, { recursive: true });
mkdirSync(runsDir, { recursive: true });

// --- run 1: crash in the middle of a job ------------------------------------
const first = spawnCli("crash-1", ["--hang-agent", "researcher"]);
let hang = null;
const waitUntil = Date.now() + 45_000;
while (Date.now() < waitUntil) {
  hang = readJsonLines(effectsFile).find((entry) => entry.kind === "hang" && entry.agent === "researcher") ?? null;
  if (hang !== null) break;
  if (first.child.exitCode !== null) {
    const exited = await first.exited;
    fail(`first run exited before the researcher agent started (code ${exited.code}):\n${exited.output.slice(-800)}`);
  }
  await sleep(40);
}
if (hang === null) {
  first.child.kill("SIGKILL");
  await first.exited;
  fail("first run never reached the researcher agent");
}

first.child.kill("SIGKILL");
const crashed = await first.exited;
const crashedItem = hang.itemId;
const checkpointFile = join(workDir, "checkpoints", "opportunity-email", `${crashedItem}.json`);
if (!existsSync(checkpointFile)) fail(`no checkpoint was saved for ${crashedItem} before the crash`);
const saved = JSON.parse(readFileSync(checkpointFile, "utf8"));
const checkpoint = saved.checkpoint ?? saved;
if (checkpoint.phase !== "after_superstep" && checkpoint.phase !== "waiting") {
  fail(`unexpected checkpoint phase after crash: ${checkpoint.phase}`);
}
const crashEffects = readJsonLines(effectsFile);
const completedBefore = checkpoint.completedNodeIds.filter((nodeId) => !["input"].includes(nodeId));
const completedWithEffects = completedBefore.filter((nodeId) => effectCount(crashEffects, nodeId, crashedItem) > 0);

console.log(`crash: killed pid ${first.child.pid} (${crashed.signal ?? `code ${crashed.code}`}) while the researcher agent was running on ${crashedItem}`);
console.log(`checkpoint: phase=${checkpoint.phase} superstep=${checkpoint.superstep} completed=[${checkpoint.completedNodeIds.join(", ")}] next=[${checkpoint.nextNodeIds.join(", ")}]`);
if (checkpoint.nextNodeIds.includes("researcher_agent") === false) {
  fail(`checkpoint does not point at researcher_agent: ${checkpoint.nextNodeIds.join(", ")}`);
}

// --- run 2: restart on the same data directory ------------------------------
const second = spawnCli("crash-2-resume", []);
let resumeTimer = null;
const timeout = new Promise((resolveTimeout) => {
  resumeTimer = setTimeout(() => resolveTimeout(null), 90_000);
  if (typeof resumeTimer.unref === "function") resumeTimer.unref();
});
const resumed = await Promise.race([second.exited, timeout]);
if (resumeTimer !== null) clearTimeout(resumeTimer);
if (resumed === null) {
  second.child.kill("SIGKILL");
  fail("resume run timed out");
}
if (resumed.code !== 0) fail(`resume run exited with code ${resumed.code}:\n${resumed.output.slice(-800)}`);

const finalEffects = readJsonLines(effectsFile);
const checkpointAfter = JSON.parse(readFileSync(checkpointFile, "utf8"));
const afterState = checkpointAfter.checkpoint ?? checkpointAfter;
if (afterState.phase !== "finished") fail(`checkpoint after resume is ${afterState.phase}, expected finished`);

for (const nodeId of completedWithEffects) {
  const before = effectCount(crashEffects, nodeId, crashedItem);
  const after = effectCount(finalEffects, nodeId, crashedItem);
  if (after !== before) {
    fail(`finished node ${nodeId} for ${crashedItem} ran again after the resume (effects ${before} -> ${after})`);
  }
}
const expectedAfterResume = ["save_research", "save_prep", "save_draft", "save_posts"];
const ranAfterResume = expectedAfterResume.filter(
  (step) => effectCount(finalEffects, step, crashedItem) >= 1 && effectCount(crashEffects, step, crashedItem) === 0
);
if (ranAfterResume.length !== expectedAfterResume.length) {
  fail(`expected ${expectedAfterResume.join(", ")} to run after resume, got: ${ranAfterResume.join(", ") || "none"}`);
}

const seen = new Set();
const effectLines = finalEffects.filter((entry) => entry.kind === "effect");
for (const entry of effectLines) {
  const key = `${entry.step}:${entry.itemId}`;
  if (seen.has(key)) fail(`duplicate effect after restart: ${key}`);
  seen.add(key);
}

const draftEffects = effectLines.filter((entry) => entry.step === "save_draft");
const savedDrafts = draftEffects.filter((entry) => entry.detail !== "skipped").length;
if (savedDrafts !== 4) fail(`expected 4 saved reply drafts from 5 fake emails, got ${savedDrafts}`);
const prepEffects = effectLines.filter((entry) => entry.step === "save_prep");
const savedPreps = prepEffects.filter((entry) => entry.detail !== "skipped").length;
if (savedPreps !== 4) fail(`expected 4 saved prep kits from 5 fake emails, got ${savedPreps}`);
const postEffects = effectLines.filter((entry) => entry.step === "save_posts");
const savedPostSets = postEffects.filter((entry) => entry.detail !== "skipped").length;
if (savedPostSets !== 3) fail(`expected 3 saved social post sets from 5 fake emails, got ${savedPostSets}`);
const digestEffects = effectLines.filter((entry) => entry.step === "deliver_digest");
if (digestEffects.length !== 1) fail(`expected 1 morning report delivery, got ${digestEffects.length}`);
const reports = existsSync(reportsDir) ? readdirSync(reportsDir).filter((name) => name.startsWith("morning-")) : [];
if (reports.length !== 1) fail(`expected 1 morning report file, got ${reports.length}`);

const resumeLog = readFileSync(join(runsDir, "crash-2-resume.log"), "utf8");
if (!resumeLog.includes("workflow.resume") || !resumeLog.includes(crashedItem)) {
  fail("resume log does not show a resumed workflow for the crashed item");
}
if (resumeLog.includes("Build an AI project") || resumeLog.includes("meera.rao@")) {
  fail("private email text leaked into the run log");
}

console.log(`resume: exit 0; checkpoint finished; started at [${checkpoint.nextNodeIds.join(", ")}]`);
for (const nodeId of completedWithEffects) {
  console.log(`  kept ${nodeId}=${effectCount(finalEffects, nodeId, crashedItem)} for ${crashedItem} (not repeated)`);
}
console.log(`  ran after resume: ${ranAfterResume.join(", ")} for ${crashedItem}`);
console.log(`all 5 emails processed: unique step effects=${seen.size}, reply drafts=${savedDrafts}, post sets=${savedPostSets}, prep kits=${savedPreps}, morning report=${reports[0]}`);
console.log(`logs: ${runsDir}`);
console.log("pull-the-plug test PASSED");
