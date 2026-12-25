import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GmailDraftCreator } from "../src/approvals.ts";
import { loadConfig, type AppConfig } from "../src/config.ts";
import { readEffects } from "../src/effects.ts";
import { FIXTURE_ANCHOR } from "../src/fixtures.ts";
import { RunLogger } from "../src/logger.ts";
import { DeskSession, type SessionOptions } from "../src/night-shift.ts";
import type { InlineButton, TelegramTransport, TelegramUpdate } from "../src/telegram.ts";
import { isDigestDue, todayDigestKey } from "../src/workflow/digest-facts.ts";

const NOW = FIXTURE_ANCHOR;

class FakeTelegram implements TelegramTransport {
  sent: Array<{ chatId: string; text: string; buttons?: InlineButton[][] }> = [];
  answers: Array<{ id: string; text?: string }> = [];

  async sendMessage(chatId: string, text: string, buttons?: InlineButton[][]): Promise<{ messageId?: string }> {
    this.sent.push({ chatId, text, buttons });
    return { messageId: `msg-${this.sent.length}` };
  }

  async answerCallbackQuery(callbackId: string, text?: string): Promise<void> {
    this.answers.push({ id: callbackId, text });
  }
}

interface Harness {
  dir: string;
  config: AppConfig;
  logger: RunLogger;
  cleanup: () => void;
}

function makeHarness(overrides: Partial<AppConfig> = {}, runId = "cycle-test"): Harness {
  const dir = mkdtempSync(join(tmpdir(), "opportunity-desk-cycle-"));
  const config = loadConfig(
    {},
    {
      cwd: dir,
      dataDir: join(dir, "data"),
      runsDir: join(dir, "runs"),
      reportsDir: join(dir, "reports"),
      source: "fake",
      searchProvider: "fixture",
      dryRunTelegram: true,
      now: () => NOW,
      ...overrides
    }
  );
  const logger = new RunLogger({ runsDir: config.runsDir, runId, echo: false });
  return { dir, config, logger, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test("one offline cycle processes all fake emails and sends nothing", async () => {
  const h = makeHarness();
  const session = new DeskSession(h.config, h.logger);
  try {
    const summary = await session.runCycle({ forceDigest: true });
    assert.equal(summary.fetched, 5);
    assert.equal(summary.newEmails, 5);
    assert.equal(summary.processed, 5);
    assert.equal(summary.failed, 0);
    assert.equal(summary.resumed, 0);
    assert.equal(summary.digestStatus, "started");

    const stats = session.db.stats();
    assert.equal(stats.emails, 5);
    assert.equal(stats.opportunities, 3);
    assert.deepEqual(stats.draftsByStatus, { pending: 10, approved: 0, rejected: 0, awaiting_edit: 0 });
    assert.equal(stats.prepKits, 4);
    assert.equal(session.db.countPrepKits(), 4);
    assert.ok(session.db.getPrepKit("fake-mail-001") !== null);
    assert.equal(session.db.getPrepKit("fake-mail-004"), null);
    assert.equal(session.db.getPrepKit("fake-mail-005")?.checklist.length ?? 0, 6);

    const opportunities = session.db.listOpportunities();
    assert.equal(opportunities.filter((item) => item.research?.verdict === "build").length, 3);
    assert.equal(opportunities.every((item) => (item.research?.sources.length ?? 0) >= 2), true);

    const allDrafts = session.db.listDrafts();
    assert.equal(allDrafts.filter((item) => item.kind === "reply").length, 4);
    assert.equal(allDrafts.filter((item) => item.kind === "post_linkedin").length, 3);
    assert.equal(allDrafts.filter((item) => item.kind === "post_x").length, 3);
    const linkedinPost = allDrafts.find((item) => item.kind === "post_linkedin" && item.emailId === "fake-mail-001");
    assert.ok(linkedinPost);
    assert.match(linkedinPost.body, /National AI Hackathon 2027/);
    const xPost = allDrafts.find((item) => item.kind === "post_x" && item.emailId === "fake-mail-001");
    assert.ok(xPost);
    assert.equal(xPost.body.length <= 280, true);

    assert.equal(session.db.getDraftByEmail("fake-mail-004"), null);
    assert.equal(session.db.getDraftByEmail("fake-mail-005")?.subject, "Re: Interview slot tomorrow at 3 PM");
    const draft = session.db.getDraftByEmail("fake-mail-001");
    assert.ok(draft);
    assert.equal(draft.subject, "Re: Unstop | National AI Hackathon 2027 - registrations open");
    assert.match(draft.body, /National AI Hackathon 2027/);
    assert.match(draft.body, /2027-01-15/);

    assert.equal(summary.digestKey, todayDigestKey(NOW));
    const digest = session.db.getDigest(summary.digestKey);
    assert.ok(digest);
    assert.match(digest.content, /Drafts waiting for approval: 10/);
    assert.match(digest.content, /Nothing was sent/);
    const reportPath = join(h.config.reportsDir, `morning-${summary.digestKey}.md`);
    assert.equal(existsSync(reportPath), true);
    assert.match(readFileSync(reportPath, "utf8"), /## Drafts waiting for approval/);
    assert.equal(session.db.hasDelivery(`digest:${summary.digestKey}:file`), true);

    const effects = readEffects(session.effects.filePath).filter((entry) => entry.kind === "effect");
    const keys = effects.map((entry) => `${entry.step}:${entry.itemId}`);
    assert.equal(new Set(keys).size, keys.length);

    const log = readFileSync(h.logger.logPath, "utf8");
    assert.equal(log.includes("Build an AI project"), false);
    assert.equal(log.includes("meera.rao@"), false);
    assert.equal(log.includes("talent@acme-labs.example"), false);
    assert.match(log, /cycle\.done/);

    const checkpoint = JSON.parse(
      readFileSync(join(h.config.dataDir, "checkpoints", "opportunity-email", "fake-mail-001.json"), "utf8")
    ) as { checkpoint: { phase: string; completedNodeIds: string[] } };
    assert.equal(checkpoint.checkpoint.phase, "finished");
    assert.equal(checkpoint.checkpoint.completedNodeIds.includes("researcher_agent"), true);
    assert.equal(checkpoint.checkpoint.completedNodeIds.includes("coach_agent"), true);
    assert.equal(checkpoint.checkpoint.completedNodeIds.includes("marketer_agent"), true);
  } finally {
    session.close();
    h.cleanup();
  }
});

test("a second cycle skips finished work and adds no effects", async () => {
  const h = makeHarness();
  const first = new DeskSession(h.config, h.logger);
  let effectLineCount = 0;
  try {
    await first.runCycle({ forceDigest: true });
    effectLineCount = readEffects(first.effects.filePath).length;
  } finally {
    first.close();
  }
  const logger2 = new RunLogger({ runsDir: h.config.runsDir, runId: "cycle-2", echo: false });
  const second = new DeskSession(h.config, logger2);
  try {
    const summary = await second.runCycle({ forceDigest: true });
    assert.equal(summary.newEmails, 0);
    assert.equal(summary.processed, 0);
    assert.equal(summary.skipped, 5);
    assert.equal(summary.digestStatus, "skipped");
    assert.equal(readEffects(second.effects.filePath).length, effectLineCount);
    assert.equal(second.db.stats().draftsByStatus.pending, 10);
    const log = readFileSync(logger2.logPath, "utf8");
    assert.match(log, /digest\.skip_finished/);
    assert.match(log, /email\.skip_finished/);
  } finally {
    second.close();
    h.cleanup();
  }
});

test("Telegram delivery shows draft buttons and approves without sending", async () => {
  const h = makeHarness({
    dryRunTelegram: false,
    telegram: { botToken: "test-token", chatId: "42" }
  });
  const fakeTelegram = new FakeTelegram();
  const updates: TelegramUpdate[] = [];
  const poller = {
    async getUpdates(): Promise<TelegramUpdate[]> {
      return updates.splice(0);
    }
  };
  const gmailCalls: Array<{ threadId: string; to: string; subject: string; body: string }> = [];
  const gmailDraftCreator: GmailDraftCreator = {
    async createReplyDraft(input) {
      gmailCalls.push(input);
      return { id: "gmail-draft-1" };
    }
  };
  const options: SessionOptions = {
    telegramTransport: fakeTelegram,
    telegramPoller: poller,
    gmailDraftCreator
  };
  const session = new DeskSession(h.config, h.logger, options);
  try {
    await session.runCycle({ forceDigest: true });
    assert.equal(fakeTelegram.sent.length, 11);
    assert.match(fakeTelegram.sent[0]?.text ?? "", /Morning Report/);
    const draftMessage = fakeTelegram.sent.find((item) => item.text.startsWith("Draft draft_fake-mail-001"));
    assert.ok(draftMessage);
    assert.equal(draftMessage.chatId, "42");
    assert.equal(draftMessage.buttons?.[0]?.length, 3);
    assert.equal(draftMessage.buttons?.[0]?.[0]?.callbackData, "approve:draft_fake-mail-001");
    assert.equal(draftMessage.buttons?.[0]?.[1]?.callbackData, "edit:draft_fake-mail-001");
    assert.equal(draftMessage.buttons?.[0]?.[2]?.callbackData, "reject:draft_fake-mail-001");
    assert.match(draftMessage.text, /Nothing is sent without approval/);

    updates.push({
      update_id: 101,
      callback_query: {
        id: "cb-9",
        data: "approve:draft_fake-mail-001",
        message: { chat: { id: 42 }, message_id: 9 }
      }
    });
    const polled = await session.pollApprovals(0);
    assert.equal(polled.handled, 1);
    assert.equal(session.db.getDraft("draft_fake-mail-001")?.status, "approved");
    assert.equal(session.db.getDraft("draft_fake-mail-001")?.externalDraftId, "gmail-draft-1");
    assert.equal(gmailCalls.length, 1);
    assert.match(fakeTelegram.sent.at(-1)?.text ?? "", /Nothing was sent/);

    const again = await session.pollApprovals(0);
    assert.equal(again.checked, 0);
    assert.equal(gmailCalls.length, 1);
    assert.equal(session.db.getSetting("telegram_update_offset"), "102");
  } finally {
    session.close();
    h.cleanup();
  }
});

test("digest due helpers use local time and the force flag", () => {
  assert.equal(isDigestDue(new Date(2026, 11, 24, 7, 59), 8, false), false);
  assert.equal(isDigestDue(new Date(2026, 11, 24, 8, 0), 8, false), true);
  assert.equal(isDigestDue(new Date(2026, 11, 24, 2, 0), 8, true), true);
  assert.equal(todayDigestKey(new Date(2026, 11, 24, 8, 0)), "2026-12-24");
});

test("a fresh cycle works finished mail again without duplicates", async () => {
  const h = makeHarness({}, "fresh-cycle");
  const session = new DeskSession(h.config, h.logger);
  try {
    const first = await session.runCycle({ forceDigest: true });
    assert.equal(first.processed, 5);
    const skipped = await session.runCycle({ forceDigest: true });
    assert.equal(skipped.processed, 0);
    assert.equal(skipped.skipped, 5);

    const fresh = await session.runCycle({ forceDigest: true, reprocess: true });
    assert.equal(fresh.processed, 5);
    assert.equal(fresh.skipped, 0);
    assert.equal(fresh.failed, 0);
    const stats = session.db.stats();
    assert.equal(stats.emails, 5);
    assert.equal(stats.draftsByStatus.pending, 10);
    assert.equal(stats.prepKits, 4);
    const log = readFileSync(h.logger.logPath, "utf8");
    assert.match(log, /email\.reprocess/);
    assert.match(log, /step\.save_draft/);
  } finally {
    session.close();
    h.cleanup();
  }
});

test("a short night shift writes start and end logs and saves memory", async () => {
  const h = makeHarness({ digestHour: 23 }, "short-shift");
  const session = new DeskSession(h.config, h.logger);
  try {
    const summary = await session.nightShift({ hours: 0.0002, intervalMinutes: 0.01 });
    assert.equal(summary.cycles >= 1, true);
    const log = readFileSync(h.logger.logPath, "utf8");
    assert.match(log, /night_shift\.start/);
    assert.match(log, /night_shift\.end/);
    assert.match(log, /memory\.saved/);
    const memoryWritten =
      existsSync(join(h.config.dataDir, "omega-memory.json")) ||
      existsSync(join(h.config.dataDir, "memory-fallback.jsonl"));
    assert.equal(memoryWritten, true);
  } finally {
    session.close();
    h.cleanup();
  }
});
