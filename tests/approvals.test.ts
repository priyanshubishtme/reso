import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleTelegramUpdate, type ApprovalDeps, type GmailDraftCreator } from "../src/approvals.ts";
import { DeskDb } from "../src/db.ts";
import { RunLogger } from "../src/logger.ts";
import type { InlineButton, TelegramTransport, TelegramUpdate } from "../src/telegram.ts";

class FakeTelegram implements TelegramTransport {
  sent: Array<{ chatId: string; text: string; buttons?: InlineButton[][] }> = [];
  answers: Array<{ id: string; text?: string }> = [];

  async sendMessage(chatId: string, text: string, buttons?: InlineButton[][]): Promise<{ messageId?: string }> {
    this.sent.push({ chatId, text, buttons });
    return { messageId: "msg-1" };
  }

  async answerCallbackQuery(callbackId: string, text?: string): Promise<void> {
    this.answers.push({ id: callbackId, text });
  }
}

interface Harness {
  db: DeskDb;
  telegram: FakeTelegram;
  logger: RunLogger;
  deps: ApprovalDeps;
  draftId: string;
  gmailCalls: Array<{ threadId: string; to: string; subject: string; body: string }>;
  cleanup: () => void;
}

function setup(options: { gmailFails?: boolean; withGmail?: boolean } = {}): Harness {
  const dir = mkdtempSync(join(tmpdir(), "opportunity-desk-approvals-"));
  const db = new DeskDb(":memory:");
  const telegram = new FakeTelegram();
  const logger = new RunLogger({ runsDir: join(dir, "runs"), runId: "test", echo: false });
  const gmailCalls: Harness["gmailCalls"] = [];
  const creator: GmailDraftCreator | null =
    options.withGmail === false
      ? null
      : {
          async createReplyDraft(input) {
            gmailCalls.push(input);
            if (options.gmailFails === true) throw new Error("Gmail draft creation failed with status 500");
            return { id: "gmail-draft-9" };
          }
        };
  db.insertEmail({
    id: "mail-1",
    threadId: "thread-1",
    from: "Talent Team <talent@acme-labs.example>",
    to: "student@example.com",
    subject: "Software Engineering Intern role",
    body: "Role: Software Engineering Intern",
    receivedAt: "2026-12-24T06:00:00.000Z",
    source: "fake"
  });
  const draft = db.createDraftIfMissing({
    emailId: "mail-1",
    opportunityId: null,
    subject: "Re: Software Engineering Intern role",
    body: "Hello draft body"
  }).draft;
  const deps: ApprovalDeps = {
    db,
    chatId: "42",
    telegram,
    gmailDraftCreator: creator,
    logger,
    now: () => new Date("2026-12-24T07:00:00.000Z")
  };
  return {
    db,
    telegram,
    logger,
    deps,
    draftId: draft.id,
    gmailCalls,
    cleanup: () => {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

function callbackUpdate(data: string, chatId = 42): TelegramUpdate {
  return {
    update_id: 1,
    callback_query: { id: "cb-1", data, message: { chat: { id: chatId }, message_id: 10 } }
  };
}

function textUpdate(text: string, chatId = 42): TelegramUpdate {
  return { update_id: 2, message: { chat: { id: chatId }, text } };
}

test("approve creates a Gmail draft, never sends, and is idempotent", async () => {
  const h = setup();
  try {
    const result = await handleTelegramUpdate(callbackUpdate(`approve:${h.draftId}`), h.deps);
    assert.equal(result.handled, true);
    assert.equal(h.db.getDraft(h.draftId)?.status, "approved");
    assert.equal(h.db.getDraft(h.draftId)?.externalDraftId, "gmail-draft-9");
    assert.equal(h.gmailCalls.length, 1);
    assert.equal(h.gmailCalls[0]?.threadId, "thread-1");
    assert.match(h.gmailCalls[0]?.to ?? "", /talent@acme-labs\.example/);
    assert.match(h.telegram.sent[0]?.text ?? "", /Nothing was sent/);
    assert.equal(h.telegram.answers.length, 1);

    await handleTelegramUpdate(callbackUpdate(`approve:${h.draftId}`), h.deps);
    assert.equal(h.gmailCalls.length, 1);
    assert.match(h.telegram.sent.at(-1)?.text ?? "", /already approved/);
  } finally {
    h.cleanup();
  }
});

test("approve without Gmail only marks the draft approved", async () => {
  const h = setup({ withGmail: false });
  try {
    await handleTelegramUpdate(callbackUpdate(`approve:${h.draftId}`), h.deps);
    assert.equal(h.db.getDraft(h.draftId)?.status, "approved");
    assert.equal(h.db.getDraft(h.draftId)?.externalDraftId, null);
    assert.match(h.telegram.sent[0]?.text ?? "", /Copy the text and send it yourself/);
  } finally {
    h.cleanup();
  }
});

test("a Gmail failure keeps the draft approved and records an incident", async () => {
  const h = setup({ gmailFails: true });
  try {
    const result = await handleTelegramUpdate(callbackUpdate(`approve:${h.draftId}`), h.deps);
    assert.equal(result.handled, true);
    assert.equal(h.db.getDraft(h.draftId)?.status, "approved");
    assert.match(h.telegram.sent[0]?.text ?? "", /could not be created/);
    assert.equal(h.db.listUnresolvedIncidents().length, 1);
  } finally {
    h.cleanup();
  }
});

test("edit asks for new text and saves it as approved", async () => {
  const h = setup();
  try {
    await handleTelegramUpdate(callbackUpdate(`edit:${h.draftId}`), h.deps);
    assert.equal(h.db.getDraft(h.draftId)?.status, "awaiting_edit");
    assert.match(h.telegram.sent[0]?.text ?? "", /Send the new text/);

    const saved = await handleTelegramUpdate(textUpdate("Hello,\n\nMy edited reply."), h.deps);
    assert.equal(saved.action, "edit_saved");
    const draft = h.db.getDraft(h.draftId);
    assert.equal(draft?.status, "approved");
    assert.equal(draft?.body, "Hello,\n\nMy edited reply.");
    assert.equal(h.db.getAwaitingEdit("42"), null);
    assert.equal(h.gmailCalls.length, 0);
    assert.match(h.telegram.sent.at(-1)?.text ?? "", /Nothing was sent/);
  } finally {
    h.cleanup();
  }
});

test("reject blocks later approval", async () => {
  const h = setup();
  try {
    await handleTelegramUpdate(callbackUpdate(`reject:${h.draftId}`), h.deps);
    assert.equal(h.db.getDraft(h.draftId)?.status, "rejected");
    await handleTelegramUpdate(callbackUpdate(`approve:${h.draftId}`), h.deps);
    assert.equal(h.db.getDraft(h.draftId)?.status, "rejected");
    assert.equal(h.gmailCalls.length, 0);
  } finally {
    h.cleanup();
  }
});

test("updates from an unlisted chat are ignored", async () => {
  const h = setup();
  try {
    const result = await handleTelegramUpdate(callbackUpdate(`approve:${h.draftId}`, 999), h.deps);
    assert.equal(result.handled, false);
    assert.equal(h.db.getDraft(h.draftId)?.status, "pending");
    assert.equal(h.telegram.sent.length, 0);
    assert.equal(h.telegram.answers.length, 0);
  } finally {
    h.cleanup();
  }
});

test("/status reports pending draft counts", async () => {
  const h = setup();
  try {
    const result = await handleTelegramUpdate(textUpdate("/status"), h.deps);
    assert.equal(result.action, "status");
    assert.match(h.telegram.sent[0]?.text ?? "", /Drafts pending: 1/);
  } finally {
    h.cleanup();
  }
});

test("unknown callback data changes nothing", async () => {
  const h = setup();
  try {
    const result = await handleTelegramUpdate(callbackUpdate(`delete:${h.draftId}`), h.deps);
    assert.equal(result.action, "unknown");
    assert.equal(h.db.getDraft(h.draftId)?.status, "pending");
  } finally {
    h.cleanup();
  }
});
