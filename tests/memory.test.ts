import { FileMemoryStore } from "@future-agi/omega-memory";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DeskMemory } from "../src/memory.ts";

test("omega memory (or its Windows fallback) stores a small fact on disk", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opportunity-desk-memory-"));
  try {
    const memory = new DeskMemory(dir);
    const backend = await memory.remember("Baseline mail time is 45 minutes per day.", {
      tags: ["baseline"],
      importance: 0.8
    });
    const usedPath = backend === "omega-file-memory" ? memory.filePath : memory.fallbackPath;
    assert.equal(existsSync(usedPath), true);
    const text = backend === "omega-file-memory"
      ? JSON.stringify(await new FileMemoryStore(usedPath).list("user"))
      : readFileSync(usedPath, "utf8");
    assert.match(text, /45 minutes per day/);
    assert.match(text, /baseline/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("memory falls back to JSONL when the native store is disabled", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opportunity-desk-memory-fallback-"));
  try {
    const memory = new DeskMemory(dir, { nativeStore: false });
    const backend = await memory.remember("Night shift processed 5 items.");
    assert.equal(backend, "local-fallback");
    assert.equal(existsSync(memory.fallbackPath), true);
    assert.match(readFileSync(memory.fallbackPath, "utf8"), /Night shift processed 5 items/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
