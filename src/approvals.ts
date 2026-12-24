import type { DeskDb } from "./db.ts";
import type { RunLogger } from "./logger.ts";
import { truncate } from "./rules.ts";
import type { InlineButton, TelegramTransport, TelegramUpdate } from "./telegram.ts";
import type { DraftRecord } from "./types.ts";

export interface GmailDraftCreator {
  createReplyDraft(input: { threadId: string; to: string; subject: string; body: string }): Promise<{ id: string }>;
}

export interface ApprovalDeps {
  db: DeskDb;
  chatId: string;
  telegram: TelegramTransport | null;
  gmailDraftCreator?: GmailDraftCreator | null;
  logger: RunLogger;
  now?: () => Date;
}

export interface ApprovalResult {
  handled: boolean;
  action: string;
  detail: string;
}

const MAX_EDIT_LENGTH = 8000;
const DRAFT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export function draftActionButtons(draftId: string): InlineButton[][] {
  return [
    [
      { text: "Approve", callbackData: `approve:${draftId}` },
      { text: "Edit", callbackData: `edit:${draftId}` },
      { text: "Reject", callbackData: `reject:${draftId}` }
    ]
  ];
}

export function formatStatus(db: DeskDb): string {
  const stats = db.stats();
  return [
    `Opportunity Desk status`,
    `Emails collected: ${stats.emails}`,
    `Opportunities: ${stats.opportunities}`,
    `Drafts pending: ${stats.draftsByStatus.pending}`,
    `Drafts approved: ${stats.draftsByStatus.approved}`,
    `Drafts rejected: ${stats.draftsByStatus.rejected}`,
    `Waiting for edit text: ${stats.draftsByStatus.awaiting_edit}`,
    `Digests written: ${stats.digests}`
  ].join("\n");
}

function chatIdOf(update: TelegramUpdate): string | null {
  const callbackChat = update.callback_query?.message?.chat?.id;
  if (callbackChat !== undefined) return String(callbackChat);
  const messageChat = update.message?.chat?.id;
  if (messageChat !== undefined) return String(messageChat);
  return null;
}

async function reply(deps: ApprovalDeps, text: string): Promise<void> {
  if (deps.telegram === null) return;
  await deps.telegram.sendMessage(deps.chatId, text);
}

async function finishCallback(deps: ApprovalDeps, callbackId: string, shortText: string, messageText: string): Promise<string> {
  if (deps.telegram !== null) {
    await deps.telegram.answerCallbackQuery(callbackId, shortText);
    await deps.telegram.sendMessage(deps.chatId, messageText);
  }
  return messageText;
}

async function handleApprove(draft: DraftRecord, draftId: string, deps: ApprovalDeps): Promise<string> {
  if (draft.status === "approved") return `Draft ${draftId} is already approved. Nothing new was sent.`;
  if (draft.status === "rejected") return `Draft ${draftId} was rejected. It cannot be approved.`;
  const now = deps.now ?? (() => new Date());
  const decided = deps.db.decideDraft(draftId, "approve", deps.chatId, now());
  if (decided === null) return `Draft ${draftId} was not found.`;

  const creator = deps.gmailDraftCreator ?? null;
  if (creator === null || decided.kind !== "reply") {
    const howTo =
      decided.kind === "reply"
        ? "Copy the text and send it yourself."
        : "Copy the post and share it yourself. The app never posts.";
    return `Draft ${draftId} approved. Nothing was sent. ${howTo}`;
  }
  if (decided.externalDraftId !== null) {
    return `Draft ${draftId} approved. Gmail draft ${decided.externalDraftId} already exists. Nothing was sent.`;
  }
  const email = deps.db.getEmail(decided.emailId);
  if (email === null) {
    return `Draft ${draftId} approved. The original email is missing, so no Gmail draft was created. Nothing was sent.`;
  }
  try {
    const created = await creator.createReplyDraft({
      threadId: email.threadId,
      to: email.from,
      subject: decided.subject,
      body: decided.body
    });
    deps.db.setExternalDraftId(draftId, created.id, now());
    deps.logger.info("approval.gmail_draft_created", { draftId, externalDraftId: created.id });
    return `Draft ${draftId} approved. Gmail draft ${created.id} is ready in Gmail. Nothing was sent.`;
  } catch (error) {
    deps.logger.error("approval.gmail_draft_failed", error, { draftId });
    deps.db.addIncident(deps.logger.runId, `approval:${draftId}`, "Gmail draft creation failed after approval.", now());
    return `Draft ${draftId} approved, but the Gmail draft could not be created. Nothing was sent. Copy the text and send it yourself.`;
  }
}

async function handleEdit(draft: DraftRecord, draftId: string, deps: ApprovalDeps): Promise<string> {
  if (draft.status !== "pending" && draft.status !== "awaiting_edit") {
    return `Draft ${draftId} is ${draft.status} and cannot be edited now.`;
  }
  const now = deps.now ?? (() => new Date());
  deps.db.requestEdit(draftId, now());
  deps.db.setAwaitingEdit(deps.chatId, draftId);
  return `Send the new text for ${draftId} as your next message. It will be saved and marked approved. Nothing is sent automatically.`;
}

async function handleReject(draft: DraftRecord, draftId: string, deps: ApprovalDeps): Promise<string> {
  if (draft.status === "approved") return `Draft ${draftId} is already approved. Reject was ignored.`;
  if (draft.status === "rejected") return `Draft ${draftId} is already rejected.`;
  const now = deps.now ?? (() => new Date());
  deps.db.decideDraft(draftId, "reject", deps.chatId, now());
  return `Draft ${draftId} rejected. Nothing was sent.`;
}

async function handleCallback(update: TelegramUpdate, deps: ApprovalDeps): Promise<ApprovalResult> {
  const callback = update.callback_query;
  if (callback === undefined) return { handled: false, action: "ignored", detail: "no callback query" };
  const data = callback.data ?? "";
  const separator = data.indexOf(":");
  const action = separator > 0 ? data.slice(0, separator) : "";
  const draftId = separator > 0 ? data.slice(separator + 1) : "";
  if ((action !== "approve" && action !== "edit" && action !== "reject") || !DRAFT_ID_RE.test(draftId)) {
    const text = await finishCallback(deps, callback.id, "Unknown action", "Unknown button action. Nothing was changed.");
    return { handled: true, action: "unknown", detail: text };
  }
  const draft = deps.db.getDraft(draftId);
  if (draft === null) {
    const text = await finishCallback(deps, callback.id, "Draft not found", `Draft ${draftId} was not found. Nothing was changed.`);
    return { handled: true, action: "missing", detail: text };
  }
  const now = deps.now ?? (() => new Date());
  let resultText: string;
  if (action === "approve") resultText = await handleApprove(draft, draftId, { ...deps, now });
  else if (action === "edit") resultText = await handleEdit(draft, draftId, { ...deps, now });
  else resultText = await handleReject(draft, draftId, { ...deps, now });

  deps.logger.info("approval.decision", { draftId, action, status: deps.db.getDraft(draftId)?.status });
  if (deps.telegram !== null) {
    await deps.telegram.answerCallbackQuery(callback.id, `${action} handled`);
    await deps.telegram.sendMessage(deps.chatId, resultText);
  }
  return { handled: true, action, detail: resultText };
}

async function handleMessage(update: TelegramUpdate, deps: ApprovalDeps): Promise<ApprovalResult> {
  const message = update.message;
  const text = message?.text?.trim() ?? "";
  if (text.length === 0) return { handled: false, action: "ignored", detail: "empty message" };
  const now = deps.now ?? (() => new Date());

  if (text === "/status" || text === "/start" || text === "/help") {
    const status = formatStatus(deps.db);
    await reply(deps, status);
    return { handled: true, action: "status", detail: status };
  }

  const awaiting = deps.db.getAwaitingEdit(deps.chatId);
  if (awaiting !== null) {
    const draft = deps.db.getDraft(awaiting);
    if (draft === null) {
      deps.db.clearAwaitingEdit(deps.chatId);
      await reply(deps, "The draft waiting for an edit no longer exists. Nothing was changed.");
      return { handled: true, action: "edit_missing", detail: "draft missing" };
    }
    if (text.length > MAX_EDIT_LENGTH) {
      await reply(deps, `That text is too long (${text.length} characters). Please send at most ${MAX_EDIT_LENGTH} characters.`);
      return { handled: true, action: "edit_too_long", detail: "text too long" };
    }
    const updated = deps.db.saveEditedDraft(awaiting, text, deps.chatId, now());
    deps.db.clearAwaitingEdit(deps.chatId);
    const detail = `Edit saved for ${awaiting}. Status: ${updated?.status ?? "unknown"}. Nothing was sent.`;
    deps.logger.info("approval.edit_saved", { draftId: awaiting, status: updated?.status });
    await reply(deps, detail);
    return { handled: true, action: "edit_saved", detail };
  }

  const help = truncate("Use the Approve, Edit or Reject buttons on a draft message, or send /status.", 300);
  await reply(deps, help);
  return { handled: true, action: "help", detail: help };
}

export interface WebDecisionDeps {
  db: DeskDb;
  gmailDraftCreator: GmailDraftCreator | null;
  logger: RunLogger;
}

export interface WebDecisionResult {
  ok: boolean;
  action: string;
  message: string;
  draft: DraftRecord | null;
}

/**
 * Approve, edit or reject a draft from the local website. Like the Telegram
 * path it never sends email: Approve (and a saved Edit) can create a Gmail
 * draft when Gmail is configured, and nothing more.
 */
export async function decideDraftFromWeb(
  draftId: string,
  action: string,
  options: { body?: string | undefined; decidedBy?: string },
  deps: WebDecisionDeps,
  now: () => Date = () => new Date()
): Promise<WebDecisionResult> {
  const decidedBy = options.decidedBy ?? "web-ui";
  const draft = deps.db.getDraft(draftId);
  if (draft === null) {
    return { ok: false, action, message: `Draft ${draftId} was not found.`, draft: null };
  }
  const baseDeps: ApprovalDeps = {
    db: deps.db,
    chatId: decidedBy,
    telegram: null,
    gmailDraftCreator: deps.gmailDraftCreator,
    logger: deps.logger,
    now
  };

  if (action === "approve" || action === "reject") {
    const message =
      action === "approve"
        ? await handleApprove(draft, draftId, baseDeps)
        : await handleReject(draft, draftId, baseDeps);
    const updated = deps.db.getDraft(draftId);
    const status = updated?.status ?? null;
    const ok = action === "approve" ? status === "approved" : status === "rejected";
    deps.logger.info("approval.web_decision", { draftId, action, status });
    return { ok, action, message, draft: updated };
  }

  if (action === "edit") {
    if (draft.status !== "pending" && draft.status !== "awaiting_edit") {
      return { ok: false, action, message: `Draft ${draftId} is ${draft.status} and cannot be edited now.`, draft };
    }
    const newBody = (options.body ?? "").trim();
    if (newBody.length === 0) {
      return { ok: false, action, message: "The edited text is empty. Nothing was changed.", draft };
    }
    if (newBody.length > MAX_EDIT_LENGTH) {
      return {
        ok: false,
        action,
        message: `That text is too long (${newBody.length} characters). Use at most ${MAX_EDIT_LENGTH}.`,
        draft
      };
    }
    const updated = deps.db.saveEditedDraft(draftId, newBody, decidedBy, now());
    let message = `Edit saved for ${draftId}. Status: ${updated?.status ?? "unknown"}. Nothing was sent.`;
    const creator = deps.gmailDraftCreator;
    if (updated !== null && creator !== null && updated.externalDraftId === null) {
      const email = deps.db.getEmail(updated.emailId);
      if (email !== null) {
        try {
          const created = await creator.createReplyDraft({
            threadId: email.threadId,
            to: email.from,
            subject: updated.subject,
            body: updated.body
          });
          deps.db.setExternalDraftId(draftId, created.id, now());
          message = `Edit saved for ${draftId}. Gmail draft ${created.id} is ready in Gmail. Nothing was sent.`;
        } catch (error) {
          deps.logger.error("approval.gmail_draft_failed", error, { draftId });
          deps.db.addIncident(deps.logger.runId, `approval:${draftId}`, "Gmail draft creation failed after an edit.", now());
          message = `Edit saved for ${draftId}. The Gmail draft could not be created. Copy the text yourself. Nothing was sent.`;
        }
      }
    }
    deps.logger.info("approval.web_edit_saved", { draftId, status: updated?.status });
    return { ok: true, action, message, draft: deps.db.getDraft(draftId) };
  }

  return { ok: false, action, message: "Unknown draft action. Nothing was changed.", draft };
}

/**
 * Handles one Telegram update. It never sends email or social posts.
 * Only messages from the configured chat are accepted.
 */
export async function handleTelegramUpdate(update: TelegramUpdate, deps: ApprovalDeps): Promise<ApprovalResult> {
  const chatId = chatIdOf(update);
  if (chatId === null || chatId !== deps.chatId) {
    deps.logger.warn("telegram.ignored_unlisted_chat");
    return { handled: false, action: "ignored", detail: "chat is not allowed" };
  }
  if (update.callback_query !== undefined) return handleCallback(update, deps);
  if (update.message !== undefined) return handleMessage(update, deps);
  return { handled: false, action: "ignored", detail: "unsupported update" };
}
