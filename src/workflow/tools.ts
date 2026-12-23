import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tool, type ToolDefinition } from "@future-agi/omega-core";
import { draftActionButtons } from "../approvals.ts";
import type { DeskDb } from "../db.ts";
import type { EffectRecorder } from "../effects.ts";
import type { AppConfig } from "../config.ts";
import type { RunLogger } from "../logger.ts";
import { describeError } from "../logger.ts";
import {
  buildResearchHint,
  classifyEmail,
  parseResearchOutput,
  parseTriageOutput,
  parseSender,
  replySubject,
  sanitizeUntrusted,
  truncate
} from "../rules.ts";
import type { SearchProvider } from "../search.ts";
import type { TelegramTransport } from "../telegram.ts";
import type { SearchResultItem, TriageRecord } from "../types.ts";
import { collectDigestFacts } from "./digest-facts.ts";

export interface PipelineToolDeps {
  db: DeskDb;
  search: SearchProvider;
  effects: EffectRecorder;
  logger: RunLogger;
  now: () => Date;
}

export function createPipelineTools(deps: PipelineToolDeps): ToolDefinition[] {
  const { db, search, effects, logger, now } = deps;

  const collectContext = tool({
    name: "collect_context",
    description: "Load one collected email, compute the rule-based triage hint and store the context.",
    inputSchema: { emailId: "string" },
    execute: ({ emailId }: { emailId: string }) => {
      const email = db.getEmail(emailId);
      if (email === null) throw new Error(`Email not found: ${emailId}`);
      const hint = classifyEmail(email, now());
      db.ensureContext(emailId, hint, now());
      const existing = db.getTriageHint(emailId) ?? hint;
      const emailData = JSON.stringify({
        from: parseSender(email.from).address,
        subject: truncate(sanitizeUntrusted(email.subject, 200), 200),
        body: sanitizeUntrusted(email.body, 4000)
      });
      effects.record("collect_context", emailId, hint.category);
      logger.info("step.collect_context", { emailId, category: hint.category });
      return {
        emailId,
        category: existing.category,
        emailData,
        hintJson: JSON.stringify(existing)
      };
    }
  });

  const saveTriage = tool({
    name: "save_triage",
    description: "Validate the Triage agent output and save the triage result and opportunity.",
    inputSchema: { emailId: "string", triageOutput: "string" },
    execute: ({ emailId, triageOutput }: { emailId: string; triageOutput: string }) => {
      const hint = db.getTriageHint(emailId);
      if (hint === null) throw new Error(`No context for email: ${emailId}`);
      const parsed = parseTriageOutput(triageOutput, hint);
      const record: TriageRecord = {
        emailId,
        category: parsed.category,
        reason: parsed.reason,
        opportunity: parsed.category === "ignore" ? null : parsed.opportunity
      };
      db.saveTriage(emailId, record, now());
      effects.record("save_triage", emailId, record.category);
      logger.info("step.save_triage", {
        emailId,
        category: record.category,
        hasOpportunity: record.opportunity !== null
      });
      return {
        emailId,
        category: record.category,
        triageJson: JSON.stringify(record),
        opportunityJson: JSON.stringify(record.opportunity),
        opportunityTitle: record.opportunity?.title ?? null
      };
    }
  });

  const collectSources = tool({
    name: "collect_sources",
    description: "Search the web for one opportunity and cache the source links for the Researcher agent.",
    inputSchema: { emailId: "string" },
    execute: async ({ emailId }: { emailId: string }) => {
      const triage = db.getTriage(emailId);
      const opportunity = triage?.opportunity ?? null;
      if (triage === null || triage.category === "ignore" || opportunity === null) {
        effects.record("collect_sources", emailId, "skipped");
        logger.info("step.collect_sources", { emailId, sourceCount: 0, skipped: true });
        return {
          emailId,
          searchDone: true,
          sourceCount: 0,
          sourcesJson: "[]",
          suggestionJson: "null"
        };
      }

      const context = db.getContextRow(emailId);
      if (context !== null && context.searchDone) {
        const cachedSources = db.getSources(emailId);
        const cachedHint = db.getResearchHint(emailId);
        logger.info("step.collect_sources", { emailId, sourceCount: cachedSources.length, cached: true });
        return {
          emailId,
          searchDone: true,
          sourceCount: cachedSources.length,
          sourcesJson: JSON.stringify(cachedSources),
          suggestionJson: JSON.stringify(cachedHint)
        };
      }

      const query = [opportunity.title, opportunity.org ?? ""].join(" ").trim();
      let results: SearchResultItem[] = [];
      let sampleCompetitors: string[] = [];
      let sampleGaps: string[] = [];
      try {
        const response = await search.search(query);
        results = response.results;
        sampleCompetitors = response.sampleCompetitors;
        sampleGaps = response.sampleGaps;
      } catch (error) {
        logger.error("step.collect_sources.search_failed", error, { emailId });
        db.addIncident(logger.runId, `search:${emailId}`, `Web search failed: ${describeError(error)}`, now());
      }
      const suggestion = buildResearchHint(opportunity, results, sampleCompetitors, sampleGaps, now());
      db.saveSources(
        emailId,
        { sources: results, sampleCompetitors, sampleGaps, suggestion },
        now()
      );
      effects.record("collect_sources", emailId, String(results.length));
      logger.info("step.collect_sources", { emailId, sourceCount: results.length });
      return {
        emailId,
        searchDone: true,
        sourceCount: results.length,
        sourcesJson: JSON.stringify(results),
        suggestionJson: JSON.stringify(suggestion)
      };
    }
  });

  const saveResearch = tool({
    name: "save_research",
    description: "Validate the Researcher agent output and save the verdict, competitors, gaps and sources.",
    inputSchema: { emailId: "string", researchOutput: "string" },
    execute: ({ emailId, researchOutput }: { emailId: string; researchOutput: string }) => {
      const opportunity = db.getOpportunityByEmail(emailId);
      if (opportunity === null) {
        effects.record("save_research", emailId, "skipped");
        logger.info("step.save_research", { emailId, verdict: "skip", skipped: true });
        return {
          emailId,
          verdict: "skip",
          opportunityTitle: null,
          researchJson: JSON.stringify({
            verdict: "skip",
            summary: "This item is not an opportunity.",
            competitors: [],
            gaps: []
          })
        };
      }
      const sources = db.getSources(emailId);
      const storedHint = db.getResearchHint(emailId);
      const samples = db.getSearchSamples(emailId);
      const hint =
        storedHint ??
        buildResearchHint(opportunity, sources, samples.competitors, samples.gaps, now());
      const research = parseResearchOutput(researchOutput, hint);
      db.saveResearch(opportunity.id, research, now());
      effects.record("save_research", emailId, research.verdict);
      logger.info("step.save_research", {
        emailId,
        verdict: research.verdict,
        sourceCount: research.sources.length
      });
      return {
        emailId,
        verdict: research.verdict,
        opportunityTitle: opportunity.title,
        researchJson: JSON.stringify({
          verdict: research.verdict,
          summary: research.summary,
          competitors: research.competitors,
          gaps: research.gaps
        })
      };
    }
  });

  const saveDraft = tool({
    name: "save_draft",
    description: "Save the Writer agent output as a pending draft. Drafts are never sent automatically.",
    inputSchema: { emailId: "string", draftOutput: "string" },
    execute: ({ emailId, draftOutput }: { emailId: string; draftOutput: string }) => {
      const triage = db.getTriage(emailId);
      const email = db.getEmail(emailId);
      if (email === null) throw new Error(`Email not found: ${emailId}`);
      const cleaned = draftOutput.trim();
      if (
        triage === null ||
        triage.category === "ignore" ||
        cleaned.length === 0 ||
        /^NO_DRAFT\b/i.test(cleaned)
      ) {
        effects.record("save_draft", emailId, "skipped");
        logger.info("step.save_draft", { emailId, skipped: true });
        return { emailId, draftId: null, status: "skipped", created: false };
      }
      const opportunity = db.getOpportunityByEmail(emailId);
      const created = db.createDraftIfMissing(
        {
          emailId,
          opportunityId: opportunity?.id ?? null,
          subject: replySubject(email.subject),
          body: truncate(cleaned, 6000)
        },
        now()
      );
      effects.record("save_draft", emailId, created.draft.id);
      logger.info("step.save_draft", {
        emailId,
        draftId: created.draft.id,
        status: created.draft.status,
        created: created.created
      });
      return {
        emailId,
        draftId: created.draft.id,
        status: created.draft.status,
        created: created.created
      };
    }
  });

  return [collectContext, saveTriage, collectSources, saveResearch, saveDraft];
}

export interface DigestToolDeps {
  config: AppConfig;
  db: DeskDb;
  effects: EffectRecorder;
  logger: RunLogger;
  telegram: TelegramTransport | null;
  now: () => Date;
}

export function createDigestTools(deps: DigestToolDeps): ToolDefinition[] {
  const { config, db, effects, logger, telegram, now } = deps;

  const digestFacts = tool({
    name: "digest_facts",
    description: "Collect the facts for the morning report from SQLite.",
    inputSchema: { digestKey: "string" },
    execute: ({ digestKey }: { digestKey: string }) => {
      const facts = collectDigestFacts(db, digestKey, now());
      effects.record("digest_facts", digestKey, String(facts.pendingDrafts.length));
      logger.info("step.digest_facts", {
        digestKey,
        pendingDrafts: facts.pendingDrafts.length,
        incidents: facts.incidents.length
      });
      return { digestKey, factsJson: JSON.stringify(facts) };
    }
  });

  const deliverDigest = tool({
    name: "deliver_digest",
    description: "Write the morning report file and send the report and draft buttons to Telegram when configured.",
    inputSchema: { digestKey: "string", reportText: "string" },
    execute: async ({ digestKey, reportText }: { digestKey: string; reportText: string }) => {
      const report = reportText.trim().length > 0 ? reportText.trim() : "Morning report unavailable.";
      const timestamp = now();
      db.saveDigest(digestKey, report, logger.runId, timestamp);
      mkdirSync(config.reportsDir, { recursive: true });
      const reportPath = join(config.reportsDir, `morning-${digestKey}.md`);
      const pending = db.listPendingDraftViews();
      const draftLines = pending.flatMap((draft) => [
        `### ${draft.id} - ${draft.subject}`,
        `- Opportunity: ${draft.opportunityTitle ?? "none"}`,
        `- Verdict: ${draft.verdict ?? "not researched"}`,
        `- Status: ${draft.status}`,
        "",
        "```text",
        draft.body,
        "```",
        ""
      ]);
      const fileText = [
        `# Morning report - ${digestKey}`,
        "",
        report,
        "",
        "## Drafts waiting for approval",
        "",
        ...(pending.length === 0 ? ["No drafts are waiting for approval.", ""] : draftLines),
        "Nothing is sent automatically. Approve, Edit or Reject each draft first.",
        ""
      ].join("\n");
      writeFileSync(reportPath, fileText);

      const chatId = config.telegram?.chatId ?? null;
      const canSend = telegram !== null && chatId !== null && !config.dryRunTelegram;
      let telegramSent = false;
      let delivered = 0;

      if (canSend && telegram !== null && chatId !== null) {
        const digestDeliveryKey = `digest:${digestKey}`;
        if (!db.hasDelivery(digestDeliveryKey)) {
          try {
            await telegram.sendMessage(chatId, report);
            db.markDelivery(digestDeliveryKey, "telegram", timestamp);
            delivered += 1;
          } catch (error) {
            logger.error("step.deliver_digest.telegram_report_failed", error, { digestKey });
            db.addIncident(logger.runId, `digest:${digestKey}`, "Telegram report delivery failed.", timestamp);
          }
        }
        for (const draft of pending) {
          const draftDeliveryKey = `draft:${draft.id}`;
          if (db.hasDelivery(draftDeliveryKey)) continue;
          const preview = truncate(draft.body, 900);
          const text = [
            `Draft ${draft.id}`,
            draft.subject,
            `Opportunity: ${draft.opportunityTitle ?? "none"} | Verdict: ${draft.verdict ?? "not researched"}`,
            "",
            preview,
            "",
            "Approve, Edit or Reject below. Nothing is sent without approval."
          ].join("\n");
          try {
            await telegram.sendMessage(chatId, text, draftActionButtons(draft.id));
            db.markDelivery(draftDeliveryKey, "telegram", timestamp);
            delivered += 1;
          } catch (error) {
            logger.error("step.deliver_digest.telegram_draft_failed", error, { draftId: draft.id });
            db.addIncident(logger.runId, `draft:${draft.id}`, "Telegram draft delivery failed.", timestamp);
          }
        }
        telegramSent = delivered > 0;
      } else {
        db.markDelivery(`digest:${digestKey}:file`, reportPath, timestamp);
      }

      effects.record("deliver_digest", digestKey, telegramSent ? "telegram" : "file");
      logger.info("step.deliver_digest", {
        digestKey,
        delivered,
        pendingDrafts: pending.length,
        telegramSent
      });
      return {
        digestKey,
        reportPath,
        delivered,
        pendingDrafts: pending.length,
        telegramSent
      };
    }
  });

  return [digestFacts, deliverDigest];
}
