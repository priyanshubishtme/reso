import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("pull-the-plug test kills the process mid-job and resumes without repeats", { timeout: 120_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "opportunity-desk-crash-"));
  try {
    const result = spawnSync(
      process.execPath,
      [
        join(process.cwd(), "scripts", "crash-test.mjs"),
        "--work-dir",
        join(dir, "work"),
        "--runs-dir",
        join(dir, "runs")
      ],
      { cwd: process.cwd(), encoding: "utf8", timeout: 110_000 }
    );
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
    assert.equal(result.status, 0, output);
    assert.match(output, /pull-the-plug test PASSED/);
    assert.match(output, /not repeated/);
    assert.match(output, /kept save_triage=1/);
    assert.match(output, /ran after resume: save_research, save_prep, save_draft, save_posts/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
