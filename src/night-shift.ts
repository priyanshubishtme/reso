import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { ModelProvider } from "@future-agi/omega-core";
import { selectModelProvider } from "./agents.ts";
import type { GmailDraftCreator } from "./approvals.ts";
import { handleTelegramUpdate } from "./approvals.ts";
import type { AppConfig } from "./config.ts";
import { DeskDb } from "./db.ts";
import type { EffectRecorder } from "./effects.ts";
import { EffectRecorder as EffectRecorderClass } from "./effects.ts";
import { loadFixtureEmails } from "./fixtures.ts";
import { GmailClient } from "./gmail.ts";
import { describeError, type RunLogger } from "./logger.ts";
import { DeskMemory } from "./memory.ts";
import { createSearchProvider, type SearchProvider } from "./search.ts";
import { TelegramClient, type TelegramTransport, type TelegramUpdate } from "./telegram.ts";
import type { EmailMessage } from "./types.ts";
import {
  checkpointPath,
  readSavedCheckpoint,
  runOrResumeWorkflow
} from "./workflow/checkpoints.ts";
import { isDigestDue, todayDigestKey } from "./workflow/digest-facts.ts";
import {
  createDigestRuntime,
  createEmailRuntime,
  type WorkflowEnv
} from "./workflow/runtime.ts";

export interface TelegramPoller {
  getUpdates(offset: number, timeoutSeconds: number): Promise<TelegramUpdate[]>;
}

export interface SessionOptions {
  search?: SearchProvider;
  telegramTransport?: TelegramTransport | null;
  telegramPoller?: TelegramPoller | null;
  gmail?: GmailClient | null;
  gmailDraftCreator?: GmailDraftCreator | null;
  model?: ModelProvider;
  modelIsLive?: boolean;
}

export interface CollectSummary {
  fetched: number;
  newCount: number;
  errors: string[];
}

export interface CycleSummary {
  fetched: number;
  newEmails: number;
  processed: number;
  resumed: number;
  skipped: number;
  failed: number;
  digestKey: string;
  digestStatus: "started" | "resumed" | "failed" | "skipped" | "not_due";
  errors: string[];
}

export interface NightShiftSummary {
  cycles: number;
  processed: number;
  failed: number;
  durationMinutes: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

export class DeskSession {
  readonly config: AppConfig;
  readonly logger: RunLogger;
  readonly db: DeskDb;
  readonly effects: EffectRecorder;
  readonly search: SearchProvider;
  readonly telegramClient: TelegramClient | null;
  readonly telegramPoller: TelegramPoller | null;
  readonly telegramTransport: TelegramTransport | null;
  readonly gmail: GmailClient | null;
  readonly gmailDraftCreator: GmailDraftCreator | null;
  readonly memory: DeskMemory;
  readonly model: ModelProvider;
  readonly modelIsLive: boolean;

  constructor(config: AppConfig, logger: RunLogger, options: SessionOptions = {}) {
    this.config = config;
    this.logger = logger;
    this.db = new DeskDb(join(config.dataDir, "opportunity-desk.sqlite"));
    this.effects = new EffectRecorderClass(join(config.dataDir, "effects.jsonl"));
    this.search = options.search ?? createSearchProvider(config.searchProvider, config.tavilyApiKey);

    const realTelegram = config.telegram === null ? null : new TelegramClient(config.telegram.botToken);
    this.telegramClient = realTelegram;
    this.telegramTransport =
      options.telegramTransport !== undefined ? options.telegramTransport : realTelegram;
    this.telegramPoller =
      options.telegramPoller !== undefined ? options.telegramPoller : realTelegram;

    this.gmail = options.gmail ?? (config.gmail === null ? null : new GmailClient({ settings: config.gmail }));
    this.gmailDraftCreator =
      options.gmailDraftCreator !== undefined ? options.gmailDraftCreator : this.gmail;

    this.memory = new DeskMemory(config.dataDir);

    if (options.model !== undefined) {
      this.model = options.model;
      this.modelIsLive = options.modelIsLive ?? false;
    } else {
      const selected = selectModelProvider({
        modelSpec: config.modelSpec,
        db: this.db,
        effects: this.effects,
        hangAgent: config.hangAgent,
        now: config.now,
        logger
      });
      this.model = selected.provider;
      this.modelIsLive = selected.isLive;
    }
  }

  close(): void {
    this.db.close();
  }

  private workflowEnv(): WorkflowEnv {
    return {
      config: this.config,
      db: this.db,
      search: this.search,
      effects: this.effects,
      logger: this.logger,
      model: this.model,
      telegram: this.telegramTransport,
      now: this.config.now
    };
  }

  async collectEmails(): Promise<CollectSummary> {
    let fetched = 0;
    let newCount = 0;
    const errors: string[] = [];
    try {
      let emails: EmailMessage[];
      if (this.config.source === "gmail") {
        if (this.gmail === null) {
          throw new Error("Gmail credentials are not set (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN).");
        }
        emails = await this.gmail.listNewEmails();
      } else {
        emails = loadFixtureEmails(this.config.now());
      }
      fetched = emails.length;
      for (const email of emails) {
        if (this.db.insertEmail(email, this.config.now())) newCount += 1;
      }
    } catch (error) {
      const message = describeError(error);
      errors.push(message);
      this.logger.error("collect.failed", error, { source: this.config.source });
      this.db.addIncident(this.logger.runId, "collector", `Email collection failed: ${message}`, this.config.now());
    }
    this.logger.info("collect.done", {
      source: this.config.source,
      fetched,
      newCount,
      errors: errors.length
    });
    return { fetched, newCount, errors };
  }

  async processEmail(emailId: string): Promise<"succeeded" | "failed" | "skipped"> {
    const checkpointFile = checkpointPath(this.config.dataDir, "opportunity-email", emailId);
    const saved = readSavedCheckpoint(checkpointFile);
    if (saved !== null && saved.checkpoint.phase === "finished") {
      if (this.db.needsNewAgents(emailId)) {
        try {
          unlinkSync(checkpointFile);
        } catch {
          // A missing checkpoint still lets the workflow start fresh.
        }
        this.logger.info("email.upgrade_rerun", { emailId });
      } else {
        this.logger.info("email.skip_finished", { emailId });
        return "skipped";
      }
    }
    try {
      const bundle = createEmailRuntime(this.workflowEnv(), checkpointFile);
      const result = await runOrResumeWorkflow({
        runner: bundle.runner,
        workflow: bundle.workflow,
        input: { emailId },
        checkpointFile,
        itemKey: emailId,
        logger: this.logger
      });
      if (result.outcome === "failed") {
        this.logger.warn("email.failed", { emailId });
        this.db.addIncident(
          this.logger.runId,
          `email:${emailId}`,
          `Pipeline failed for ${emailId}.`,
          this.config.now()
        );
        return "failed";
      }
      this.logger.info("email.done", { emailId, outcome: result.outcome });
      return result.outcome === "skipped" ? "skipped" : "succeeded";
    } catch (error) {
      this.logger.error("email.error", error, { emailId });
      this.db.addIncident(
        this.logger.runId,
        `email:${emailId}`,
        `Pipeline error for ${emailId}: ${describeError(error)}`,
        this.config.now()
      );
      return "failed";
    }
  }

  async runDigest(digestKey: string): Promise<"started" | "resumed" | "failed" | "skipped"> {
    const checkpointFile = checkpointPath(this.config.dataDir, "morning-digest", digestKey);
    const saved = readSavedCheckpoint(checkpointFile);
    if (saved !== null && saved.checkpoint.phase === "finished") {
      this.logger.info("digest.skip_finished", { digestKey });
      return "skipped";
    }
    try {
      const bundle = createDigestRuntime(this.workflowEnv(), checkpointFile);
      const result = await runOrResumeWorkflow({
        runner: bundle.runner,
        workflow: bundle.workflow,
        input: { digestKey },
        checkpointFile,
        itemKey: digestKey,
        logger: this.logger
      });
      if (result.outcome === "failed") {
        this.logger.warn("digest.failed", { digestKey });
        this.db.addIncident(
          this.logger.runId,
          `digest:${digestKey}`,
          `Morning report failed for ${digestKey}.`,
          this.config.now()
        );
        return "failed";
      }
      this.logger.info("digest.done", { digestKey, outcome: result.outcome });
      return result.outcome === "skipped" ? "skipped" : result.outcome;
    } catch (error) {
      this.logger.error("digest.error", error, { digestKey });
      this.db.addIncident(
        this.logger.runId,
        `digest:${digestKey}`,
        `Morning report error for ${digestKey}: ${describeError(error)}`,
        this.config.now()
      );
      return "failed";
    }
  }

  async pollApprovals(timeoutSeconds: number): Promise<{ checked: number; handled: number }> {
    const chatId = this.config.telegram?.chatId ?? null;
    if (this.telegramTransport === null || chatId === null || this.telegramPoller === null) {
      return { checked: 0, handled: 0 };
    }
    let offset = Number(this.db.getSetting("telegram_update_offset") ?? "0");
    if (!Number.isFinite(offset)) offset = 0;
    const updates = await this.telegramPoller.getUpdates(offset, timeoutSeconds);
    let handled = 0;
    for (const update of updates) {
      if (typeof update.update_id !== "number" || update.update_id < offset) continue;
      const result = await handleTelegramUpdate(update, {
        db: this.db,
        chatId,
        telegram: this.telegramTransport,
        gmailDraftCreator: this.gmailDraftCreator,
        logger: this.logger,
        now: this.config.now
      });
      offset = update.update_id + 1;
      this.db.setSetting("telegram_update_offset", String(offset));
      if (result.handled) handled += 1;
      this.logger.info("telegram.update", { action: result.action, handled: result.handled });
    }
    return { checked: updates.length, handled };
  }

  async runCycle(options: { forceDigest?: boolean; reprocess?: boolean } = {}): Promise<CycleSummary> {
    const collection = await this.collectEmails();
    const summary: CycleSummary = {
      fetched: collection.fetched,
      newEmails: collection.newCount,
      processed: 0,
      resumed: 0,
      skipped: 0,
      failed: 0,
      digestKey: todayDigestKey(this.config.now()),
      digestStatus: "not_due",
      errors: [...collection.errors]
    };

    for (const email of this.db.listEmails(500)) {
      const checkpointFile = checkpointPath(this.config.dataDir, "opportunity-email", email.id);
      if (options.reprocess === true) {
        // A fresh cycle works every mail again. Tools use idempotent upserts, so no duplicates appear.
        const finished = readSavedCheckpoint(checkpointFile);
        if (finished !== null && finished.checkpoint.phase === "finished") {
          try {
            unlinkSync(checkpointFile);
            this.logger.info("email.reprocess", { emailId: email.id });
          } catch {
            // A missing checkpoint still lets the workflow start fresh.
          }
        }
      }
      const saved = readSavedCheckpoint(checkpointFile);
      const wasIncomplete = saved !== null && saved.checkpoint.phase !== "finished";
      const status = await this.processEmail(email.id);
      if (status === "succeeded") {
        summary.processed += 1;
        if (wasIncomplete) summary.resumed += 1;
      } else if (status === "skipped") {
        summary.skipped += 1;
      } else {
        summary.failed += 1;
      }
    }

    if (options.reprocess === true) {
      const digestFile = checkpointPath(this.config.dataDir, "morning-digest", summary.digestKey);
      const finishedDigest = readSavedCheckpoint(digestFile);
      if (finishedDigest !== null && finishedDigest.checkpoint.phase === "finished") {
        try {
          unlinkSync(digestFile);
          this.logger.info("digest.reprocess", { digestKey: summary.digestKey });
        } catch {
          // A missing checkpoint still lets the report run again.
        }
      }
    }

    const now = this.config.now();
    if (isDigestDue(now, this.config.digestHour, options.forceDigest === true)) {
      summary.digestStatus = await this.runDigest(summary.digestKey);
    }

    try {
      await this.pollApprovals(0);
    } catch (error) {
      this.logger.error("telegram.poll_failed", error);
    }

    this.logger.info("cycle.done", {
      fetched: summary.fetched,
      newEmails: summary.newEmails,
      processed: summary.processed,
      resumed: summary.resumed,
      skipped: summary.skipped,
      failed: summary.failed,
      digestKey: summary.digestKey,
      digestStatus: summary.digestStatus
    });
    return summary;
  }

  private async waitWithPolling(ms: number): Promise<void> {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const remaining = until - Date.now();
      if (this.telegramPoller !== null && this.telegramTransport !== null) {
        const started = Date.now();
        const timeoutSeconds = Math.max(1, Math.min(25, Math.ceil(Math.min(remaining, 25_000) / 1000)));
        try {
          await this.pollApprovals(timeoutSeconds);
        } catch (error) {
          this.logger.error("telegram.poll_failed", error);
        }
        const elapsed = Date.now() - started;
        if (elapsed < 500) await sleep(Math.min(500 - elapsed, Math.max(0, until - Date.now())));
      } else {
        await sleep(Math.min(remaining, 5000));
      }
    }
  }

  async nightShift(options: {
    hours: number;
    intervalMinutes: number;
    forceFirstDigest?: boolean;
  }): Promise<NightShiftSummary> {
    const hours = Math.max(options.hours, 0.0001);
    const intervalMs = Math.max(options.intervalMinutes, 0.01) * 60_000;
    const startMs = Date.now();
    const endMs = startMs + hours * 60 * 60 * 1000;
    this.logger.info("night_shift.start", {
      hours,
      intervalMinutes: options.intervalMinutes,
      source: this.config.source,
      liveModel: this.modelIsLive
    });
    let cycles = 0;
    let processed = 0;
    let failed = 0;
    do {
      const cycle = await this.runCycle({ forceDigest: cycles === 0 && options.forceFirstDigest === true });
      cycles += 1;
      processed += cycle.processed;
      failed += cycle.failed;
      const remaining = endMs - Date.now();
      if (remaining <= 0) break;
      await this.waitWithPolling(Math.min(intervalMs, remaining));
    } while (Date.now() < endMs);

    const durationMinutes = Math.round((Date.now() - startMs) / 60_000);
    this.logger.info("night_shift.end", { cycles, processed, failed, durationMinutes });
    try {
      const backend = await this.memory.remember(
        `Night shift run ${this.logger.runId}: ${cycles} cycle(s), processed ${processed} item(s), ${failed} failure(s).`,
        { tags: ["night-shift"], kind: "episodic" }
      );
      this.logger.info("memory.saved", { backend });
    } catch (error) {
      this.logger.warn("memory.save_failed", { error: describeError(error) });
    }
    return { cycles, processed, failed, durationMinutes };
  }
}

export function reportPathFor(config: AppConfig, digestKey: string): string {
  return join(config.reportsDir, `morning-${digestKey}.md`);
}

export function reportExists(config: AppConfig, digestKey: string): boolean {
  return existsSync(reportPathFor(config, digestKey));
}
