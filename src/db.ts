import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  DraftRecord,
  DraftStatus,
  EmailContextRow,
  EmailMessage,
  OpportunityInfo,
  OpportunityRecord,
  OpportunityStatus,
  PrepKit,
  ResearchHint,
  ResearchRecord,
  SearchResultItem,
  TriageHint,
  TriageRecord
} from "./types.ts";

type SqlValue = string | number | null;

export interface DigestSummary {
  digestKey: string;
  content: string;
  createdAt: string;
}

export interface PendingDraftView {
  id: string;
  emailId: string;
  subject: string;
  body: string;
  status: DraftStatus;
  opportunityTitle: string | null;
  verdict: string | null;
}

export interface StatsSnapshot {
  emails: number;
  opportunities: number;
  draftsByStatus: Record<DraftStatus, number>;
  pendingDrafts: number;
  prepKits: number;
  digests: number;
}

function parseEmailSource(value: string): EmailMessage["source"] {
  if (value === "gmail") return "gmail";
  if (value === "imported") return "imported";
  if (value === "sample") return "sample";
  return "fake";
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS emails (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  sender TEXT NOT NULL,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  received_at TEXT NOT NULL,
  source TEXT NOT NULL,
  collected_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS contexts (
  email_id TEXT PRIMARY KEY,
  triage_hint_json TEXT NOT NULL,
  sources_json TEXT NOT NULL DEFAULT '[]',
  sample_competitors_json TEXT NOT NULL DEFAULT '[]',
  sample_gaps_json TEXT NOT NULL DEFAULT '[]',
  suggestion_json TEXT,
  search_done INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS triage (
  email_id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  reason TEXT NOT NULL,
  opportunity_json TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS opportunities (
  id TEXT PRIMARY KEY,
  email_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  org TEXT,
  url TEXT,
  deadline TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS research (
  opportunity_id TEXT PRIMARY KEY,
  verdict TEXT NOT NULL,
  summary TEXT NOT NULL,
  competitors_json TEXT NOT NULL,
  gaps_json TEXT NOT NULL,
  sources_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  email_id TEXT NOT NULL,
  opportunity_id TEXT,
  kind TEXT NOT NULL DEFAULT 'reply',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  external_draft_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(email_id, kind)
);
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_id TEXT NOT NULL,
  action TEXT NOT NULL,
  edited_body TEXT,
  decided_at TEXT NOT NULL,
  decided_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS digests (
  id TEXT PRIMARY KEY,
  digest_key TEXT NOT NULL UNIQUE,
  content TEXT NOT NULL,
  run_id TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS deliveries (
  key TEXT PRIMARY KEY,
  detail TEXT,
  delivered_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS incidents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_key TEXT NOT NULL,
  scope TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS prep_kits (
  email_id TEXT PRIMARY KEY,
  opportunity_id TEXT,
  content_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS opportunity_status (
  opportunity_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (text === null || text === undefined) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function safeIdPart(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 40);
}

interface EmailRow {
  id: string;
  thread_id: string;
  sender: string;
  recipient: string;
  subject: string;
  body: string;
  received_at: string;
  source: string;
}

interface DraftRow {
  id: string;
  email_id: string;
  opportunity_id: string | null;
  kind: string;
  subject: string;
  body: string;
  status: string;
  external_draft_id: string | null;
  created_at: string;
  updated_at: string;
}

interface ContextRow {
  email_id: string;
  triage_hint_json: string;
  sources_json: string;
  sample_competitors_json: string;
  sample_gaps_json: string;
  suggestion_json: string | null;
  search_done: number;
}

export class DeskDb {
  readonly filePath: string;
  private readonly db: DatabaseSync;

  constructor(filePath: string) {
    this.filePath = filePath;
    if (filePath !== ":memory:") mkdirSync(dirname(filePath), { recursive: true });
    this.db = new DatabaseSync(filePath);
    if (filePath !== ":memory:") this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  private getRow<T>(sql: string, ...params: SqlValue[]): T | undefined {
    return this.db.prepare(sql).get(...params) as unknown as T | undefined;
  }

  private allRows<T>(sql: string, ...params: SqlValue[]): T[] {
    return this.db.prepare(sql).all(...params) as unknown as T[];
  }

  private run(sql: string, ...params: SqlValue[]): void {
    this.db.prepare(sql).run(...params);
  }

  // --- settings -----------------------------------------------------------

  getSetting(key: string): string | null {
    const row = this.getRow<{ value: string }>("SELECT value FROM settings WHERE key = ?", key);
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    this.run(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      key,
      value
    );
  }

  getBaselineMinutes(): number | null {
    const raw = this.getSetting("baseline_minutes");
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }

  setBaselineMinutes(minutes: number): void {
    this.setSetting("baseline_minutes", String(minutes));
  }

  setAwaitingEdit(chatId: string, draftId: string): void {
    this.setSetting(`awaiting_edit:${chatId}`, draftId);
  }

  getAwaitingEdit(chatId: string): string | null {
    return this.getSetting(`awaiting_edit:${chatId}`);
  }

  clearAwaitingEdit(chatId: string): void {
    this.run("DELETE FROM settings WHERE key = ?", `awaiting_edit:${chatId}`);
  }

  // --- emails -------------------------------------------------------------

  insertEmail(email: EmailMessage, now: Date = new Date()): boolean {
    const existing = this.getRow<{ id: string }>("SELECT id FROM emails WHERE id = ?", email.id);
    if (existing !== undefined) return false;
    this.run(
      `INSERT INTO emails (id, thread_id, sender, recipient, subject, body, received_at, source, collected_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      email.id,
      email.threadId,
      email.from,
      email.to,
      email.subject,
      email.body,
      email.receivedAt,
      email.source,
      now.toISOString()
    );
    return true;
  }

  getEmail(id: string): EmailMessage | null {
    const row = this.getRow<EmailRow>("SELECT * FROM emails WHERE id = ?", id);
    if (row === undefined) return null;
    return {
      id: row.id,
      threadId: row.thread_id,
      from: row.sender,
      to: row.recipient,
      subject: row.subject,
      body: row.body,
      receivedAt: row.received_at,
      source: parseEmailSource(row.source)
    };
  }

  listEmails(limit = 200): EmailMessage[] {
    const rows = this.allRows<EmailRow>("SELECT * FROM emails ORDER BY rowid ASC LIMIT ?", limit);
    return rows.map((row) => ({
      id: row.id,
      threadId: row.thread_id,
      from: row.sender,
      to: row.recipient,
      subject: row.subject,
      body: row.body,
      receivedAt: row.received_at,
      source: parseEmailSource(row.source)
    }));
  }

  countEmails(): number {
    const row = this.getRow<{ n: number }>("SELECT COUNT(*) AS n FROM emails");
    return row?.n ?? 0;
  }

  // --- context ------------------------------------------------------------

  ensureContext(emailId: string, hint: TriageHint, now: Date = new Date()): void {
    this.run(
      `INSERT OR IGNORE INTO contexts (email_id, triage_hint_json, updated_at) VALUES (?, ?, ?)`,
      emailId,
      JSON.stringify(hint),
      now.toISOString()
    );
  }

  getContextRow(emailId: string): EmailContextRow | null {
    const row = this.getRow<ContextRow>("SELECT * FROM contexts WHERE email_id = ?", emailId);
    if (row === undefined) return null;
    return {
      emailId: row.email_id,
      triageHintJson: row.triage_hint_json,
      sourcesJson: row.sources_json,
      sampleCompetitorsJson: row.sample_competitors_json,
      sampleGapsJson: row.sample_gaps_json,
      suggestionJson: row.suggestion_json,
      searchDone: row.search_done === 1
    };
  }

  getTriageHint(emailId: string): TriageHint | null {
    const row = this.getContextRow(emailId);
    if (row === null) return null;
    return parseJson<TriageHint | null>(row.triageHintJson, null);
  }

  getSources(emailId: string): SearchResultItem[] {
    const row = this.getContextRow(emailId);
    if (row === null) return [];
    return parseJson<SearchResultItem[]>(row.sourcesJson, []);
  }

  getSearchSamples(emailId: string): { competitors: string[]; gaps: string[] } {
    const row = this.getContextRow(emailId);
    if (row === null) return { competitors: [], gaps: [] };
    return {
      competitors: parseJson<string[]>(row.sampleCompetitorsJson, []),
      gaps: parseJson<string[]>(row.sampleGapsJson, [])
    };
  }

  saveSources(
    emailId: string,
    data: { sources: SearchResultItem[]; sampleCompetitors: string[]; sampleGaps: string[]; suggestion: ResearchHint },
    now: Date = new Date()
  ): void {
    this.run(
      `UPDATE contexts
       SET sources_json = ?, sample_competitors_json = ?, sample_gaps_json = ?, suggestion_json = ?, search_done = 1, updated_at = ?
       WHERE email_id = ?`,
      JSON.stringify(data.sources),
      JSON.stringify(data.sampleCompetitors),
      JSON.stringify(data.sampleGaps),
      JSON.stringify(data.suggestion),
      now.toISOString(),
      emailId
    );
  }

  getResearchHint(emailId: string): ResearchHint | null {
    const row = this.getContextRow(emailId);
    if (row === null) return null;
    return parseJson<ResearchHint | null>(row.suggestionJson, null);
  }

  // --- triage and opportunities -------------------------------------------

  saveTriage(emailId: string, triage: TriageRecord, now: Date = new Date()): void {
    const nowIso = now.toISOString();
    this.run(
      `INSERT INTO triage (email_id, category, reason, opportunity_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(email_id) DO UPDATE SET
         category = excluded.category,
         reason = excluded.reason,
         opportunity_json = excluded.opportunity_json,
         updated_at = excluded.updated_at`,
      emailId,
      triage.category,
      triage.reason,
      triage.opportunity === null ? null : JSON.stringify(triage.opportunity),
      nowIso
    );
    const opportunity = triage.opportunity;
    if (opportunity === null) {
      this.run(
        "DELETE FROM research WHERE opportunity_id IN (SELECT id FROM opportunities WHERE email_id = ?)",
        emailId
      );
      this.run("DELETE FROM opportunities WHERE email_id = ?", emailId);
      return;
    }
    const opportunityId = this.opportunityIdForEmail(emailId);
    this.run(
      `INSERT INTO opportunities (id, email_id, title, org, url, deadline, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(email_id) DO UPDATE SET
         id = excluded.id,
         title = excluded.title,
         org = excluded.org,
         url = excluded.url,
         deadline = excluded.deadline`,
      opportunityId,
      emailId,
      opportunity.title,
      opportunity.org,
      opportunity.url,
      opportunity.deadline,
      nowIso
    );
  }

  opportunityIdForEmail(emailId: string): string {
    return `opp_${safeIdPart(emailId)}`;
  }

  getTriage(emailId: string): TriageRecord | null {
    const row = this.getRow<{
      email_id: string;
      category: string;
      reason: string;
      opportunity_json: string | null;
    }>("SELECT * FROM triage WHERE email_id = ?", emailId);
    if (row === undefined) return null;
    const category = row.category === "urgent" || row.category === "opportunity" ? row.category : "ignore";
    return {
      emailId: row.email_id,
      category,
      reason: row.reason,
      opportunity: parseJson<OpportunityInfo | null>(row.opportunity_json, null)
    };
  }

  getOpportunityByEmail(emailId: string): (OpportunityInfo & { id: string }) | null {
    const row = this.getRow<{
      id: string;
      title: string;
      org: string | null;
      url: string | null;
      deadline: string | null;
    }>("SELECT id, title, org, url, deadline FROM opportunities WHERE email_id = ?", emailId);
    if (row === undefined) return null;
    return { id: row.id, title: row.title, org: row.org, url: row.url, deadline: row.deadline };
  }

  saveResearch(opportunityId: string, research: ResearchRecord, now: Date = new Date()): void {
    this.run(
      `INSERT INTO research (opportunity_id, verdict, summary, competitors_json, gaps_json, sources_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(opportunity_id) DO UPDATE SET
         verdict = excluded.verdict,
         summary = excluded.summary,
         competitors_json = excluded.competitors_json,
         gaps_json = excluded.gaps_json,
         sources_json = excluded.sources_json,
         created_at = excluded.created_at`,
      opportunityId,
      research.verdict,
      research.summary,
      JSON.stringify(research.competitors),
      JSON.stringify(research.gaps),
      JSON.stringify(research.sources),
      now.toISOString()
    );
  }

  getResearch(opportunityId: string): ResearchRecord | null {
    const row = this.getRow<{
      verdict: string;
      summary: string;
      competitors_json: string;
      gaps_json: string;
      sources_json: string;
    }>("SELECT * FROM research WHERE opportunity_id = ?", opportunityId);
    if (row === undefined) return null;
    return {
      verdict: row.verdict === "build" ? "build" : "skip",
      summary: row.summary,
      competitors: parseJson<string[]>(row.competitors_json, []),
      gaps: parseJson<string[]>(row.gaps_json, []),
      sources: parseJson<SearchResultItem[]>(row.sources_json, [])
    };
  }

  listOpportunities(): OpportunityRecord[] {
    const rows = this.allRows<{
      id: string;
      email_id: string;
      title: string;
      org: string | null;
      url: string | null;
      deadline: string | null;
      created_at: string;
    }>(
      "SELECT id, email_id, title, org, url, deadline, created_at FROM opportunities ORDER BY (deadline IS NULL), deadline ASC"
    );
    return rows.map((row) => ({
      id: row.id,
      emailId: row.email_id,
      title: row.title,
      org: row.org,
      url: row.url,
      deadline: row.deadline,
      research: this.getResearch(row.id),
      createdAt: row.created_at
    }));
  }

  // --- drafts and approvals -----------------------------------------------

  private mapDraft(row: DraftRow): DraftRecord {
    return {
      id: row.id,
      emailId: row.email_id,
      opportunityId: row.opportunity_id,
      kind: row.kind === "post_linkedin" || row.kind === "post_x" ? row.kind : "reply",
      subject: row.subject,
      body: row.body,
      status: row.status as DraftStatus,
      externalDraftId: row.external_draft_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  createDraftIfMissing(
    input: { emailId: string; opportunityId: string | null; subject: string; body: string },
    now: Date = new Date()
  ): { draft: DraftRecord; created: boolean } {
    const existing = this.getDraftByEmail(input.emailId);
    if (existing !== null) return { draft: existing, created: false };
    const id = `draft_${safeIdPart(input.emailId)}`;
    const nowIso = now.toISOString();
    this.run(
      `INSERT INTO drafts (id, email_id, opportunity_id, kind, subject, body, status, external_draft_id, created_at, updated_at)
       VALUES (?, ?, ?, 'reply', ?, ?, 'pending', NULL, ?, ?)`,
      id,
      input.emailId,
      input.opportunityId,
      input.subject,
      input.body,
      nowIso,
      nowIso
    );
    const draft = this.getDraft(id);
    if (draft === null) throw new Error(`Draft ${id} was not stored`);
    return { draft, created: true };
  }

  getDraft(id: string): DraftRecord | null {
    const row = this.getRow<DraftRow>("SELECT * FROM drafts WHERE id = ?", id);
    return row === undefined ? null : this.mapDraft(row);
  }

  getDraftByEmail(emailId: string): DraftRecord | null {
    const row = this.getRow<DraftRow>("SELECT * FROM drafts WHERE email_id = ? AND kind = 'reply'", emailId);
    return row === undefined ? null : this.mapDraft(row);
  }

  createKindDraftIfMissing(
    input: {
      emailId: string;
      opportunityId: string | null;
      kind: "post_linkedin" | "post_x";
      subject: string;
      body: string;
    },
    now: Date = new Date()
  ): { draft: DraftRecord; created: boolean } {
    const existing = this.getRow<DraftRow>(
      "SELECT * FROM drafts WHERE email_id = ? AND kind = ?",
      input.emailId,
      input.kind
    );
    if (existing !== undefined) return { draft: this.mapDraft(existing), created: false };
    const id = `draft_${safeIdPart(input.emailId)}_${input.kind}`;
    const nowIso = now.toISOString();
    this.run(
      `INSERT INTO drafts (id, email_id, opportunity_id, kind, subject, body, status, external_draft_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, ?, ?)`,
      id,
      input.emailId,
      input.opportunityId,
      input.kind,
      input.subject,
      input.body,
      nowIso,
      nowIso
    );
    const draft = this.getDraft(id);
    if (draft === null) throw new Error(`Draft ${id} was not stored`);
    return { draft, created: true };
  }

  listDrafts(status?: DraftStatus): DraftRecord[] {
    const rows =
      status === undefined
        ? this.allRows<DraftRow>("SELECT * FROM drafts ORDER BY created_at ASC")
        : this.allRows<DraftRow>("SELECT * FROM drafts WHERE status = ? ORDER BY created_at ASC", status);
    return rows.map((row) => this.mapDraft(row));
  }

  listPendingDrafts(): DraftRecord[] {
    return this.listDrafts("pending");
  }

  listPendingDraftViews(): PendingDraftView[] {
    const rows = this.allRows<{
      id: string;
      email_id: string;
      subject: string;
      body: string;
      status: string;
      opportunity_title: string | null;
      verdict: string | null;
    }>(
      `SELECT d.id, d.email_id, d.subject, d.body, d.status, o.title AS opportunity_title, r.verdict AS verdict
       FROM drafts d
       LEFT JOIN opportunities o ON o.id = d.opportunity_id
       LEFT JOIN research r ON r.opportunity_id = o.id
       WHERE d.status = 'pending'
       ORDER BY (o.deadline IS NULL), o.deadline ASC, d.created_at ASC`
    );
    return rows.map((row) => ({
      id: row.id,
      emailId: row.email_id,
      subject: row.subject,
      body: row.body,
      status: row.status as DraftStatus,
      opportunityTitle: row.opportunity_title,
      verdict: row.verdict
    }));
  }

  private addApproval(draftId: string, action: string, decidedBy: string, editedBody: string | null, now: Date): void {
    this.run(
      "INSERT INTO approvals (draft_id, action, edited_body, decided_at, decided_by) VALUES (?, ?, ?, ?, ?)",
      draftId,
      action,
      editedBody,
      now.toISOString(),
      decidedBy
    );
  }

  decideDraft(
    draftId: string,
    action: "approve" | "reject",
    decidedBy: string,
    now: Date = new Date()
  ): DraftRecord | null {
    const draft = this.getDraft(draftId);
    if (draft === null) return null;
    const target: DraftStatus = action === "approve" ? "approved" : "rejected";
    if (draft.status === target) return draft;
    if (draft.status === "approved" || draft.status === "rejected") return draft;
    this.run("UPDATE drafts SET status = ?, updated_at = ? WHERE id = ?", target, now.toISOString(), draftId);
    this.addApproval(draftId, action, decidedBy, null, now);
    return this.getDraft(draftId);
  }

  requestEdit(draftId: string, now: Date = new Date()): DraftRecord | null {
    const draft = this.getDraft(draftId);
    if (draft === null) return null;
    if (draft.status !== "pending" && draft.status !== "awaiting_edit") return draft;
    this.run("UPDATE drafts SET status = 'awaiting_edit', updated_at = ? WHERE id = ?", now.toISOString(), draftId);
    return this.getDraft(draftId);
  }

  saveEditedDraft(
    draftId: string,
    newBody: string,
    decidedBy: string,
    now: Date = new Date()
  ): DraftRecord | null {
    const draft = this.getDraft(draftId);
    if (draft === null) return null;
    if (draft.status !== "awaiting_edit" && draft.status !== "pending") return draft;
    this.run(
      "UPDATE drafts SET body = ?, status = 'approved', updated_at = ? WHERE id = ?",
      newBody,
      now.toISOString(),
      draftId
    );
    this.addApproval(draftId, "edit", decidedBy, newBody, now);
    return this.getDraft(draftId);
  }

  setExternalDraftId(draftId: string, externalDraftId: string, now: Date = new Date()): void {
    this.run(
      "UPDATE drafts SET external_draft_id = ?, updated_at = ? WHERE id = ?",
      externalDraftId,
      now.toISOString(),
      draftId
    );
  }

  countDraftsByStatus(): Record<DraftStatus, number> {
    const counts: Record<DraftStatus, number> = { pending: 0, approved: 0, rejected: 0, awaiting_edit: 0 };
    const rows = this.allRows<{ status: string; n: number }>("SELECT status, COUNT(*) AS n FROM drafts GROUP BY status");
    for (const row of rows) {
      if (row.status in counts) counts[row.status as DraftStatus] = row.n;
    }
    return counts;
  }

  // --- prep kits, opportunity status and social posts ---------------------

  savePrepKit(
    input: { emailId: string; opportunityId: string | null; content: PrepKit },
    now: Date = new Date()
  ): void {
    const nowIso = now.toISOString();
    this.run(
      `INSERT INTO prep_kits (email_id, opportunity_id, content_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(email_id) DO UPDATE SET
         opportunity_id = excluded.opportunity_id,
         content_json = excluded.content_json,
         updated_at = excluded.updated_at`,
      input.emailId,
      input.opportunityId,
      JSON.stringify(input.content),
      nowIso,
      nowIso
    );
  }

  getPrepKit(emailId: string): PrepKit | null {
    const row = this.getRow<{ content_json: string }>("SELECT content_json FROM prep_kits WHERE email_id = ?", emailId);
    return row === undefined ? null : parseJson<PrepKit | null>(row.content_json, null);
  }

  listPrepKits(): Array<{ emailId: string; opportunityId: string | null; content: PrepKit; updatedAt: string }> {
    const rows = this.allRows<{
      email_id: string;
      opportunity_id: string | null;
      content_json: string;
      updated_at: string;
    }>("SELECT email_id, opportunity_id, content_json, updated_at FROM prep_kits ORDER BY updated_at DESC, rowid DESC");
    return rows.map((row) => ({
      emailId: row.email_id,
      opportunityId: row.opportunity_id,
      content: parseJson<PrepKit>(row.content_json, {
        coachNote: "",
        checklist: [],
        questions: [],
        talkingPoints: [],
        askThem: []
      }),
      updatedAt: row.updated_at
    }));
  }

  countPrepKits(): number {
    return this.getRow<{ n: number }>("SELECT COUNT(*) AS n FROM prep_kits")?.n ?? 0;
  }

  /** True when an old finished item still needs the new Coach or Marketer output. */
  needsNewAgents(emailId: string): boolean {
    const triage = this.getTriage(emailId);
    if (triage === null || triage.category === "ignore") return false;
    if (this.getPrepKit(emailId) === null) return true;
    const opportunity = this.getOpportunityByEmail(emailId);
    if (opportunity === null) return false;
    const research = this.getResearch(opportunity.id);
    if (research?.verdict !== "build") return false;
    const posts =
      this.getRow<{ n: number }>(
        "SELECT COUNT(*) AS n FROM drafts WHERE email_id = ? AND kind IN ('post_linkedin','post_x')",
        emailId
      )?.n ?? 0;
    return posts < 2;
  }

  setOpportunityStatus(opportunityId: string, status: OpportunityStatus, now: Date = new Date()): boolean {
    const exists = this.getRow<{ id: string }>("SELECT id FROM opportunities WHERE id = ?", opportunityId);
    if (exists === undefined) return false;
    this.run(
      `INSERT INTO opportunity_status (opportunity_id, status, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(opportunity_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
      opportunityId,
      status,
      now.toISOString()
    );
    return true;
  }

  getOpportunityStatus(opportunityId: string): OpportunityStatus {
    const row = this.getRow<{ status: string }>(
      "SELECT status FROM opportunity_status WHERE opportunity_id = ?",
      opportunityId
    );
    const value = row?.status;
    if (value === "planning" || value === "applied" || value === "interview" || value === "offer" || value === "archived") {
      return value;
    }
    return "new";
  }

  // --- digests, deliveries, incidents -------------------------------------

  saveDigest(digestKey: string, content: string, runId: string | null, now: Date = new Date()): void {
    this.run(
      `INSERT INTO digests (id, digest_key, content, run_id, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(digest_key) DO UPDATE SET content = excluded.content, run_id = excluded.run_id, created_at = excluded.created_at`,
      `digest_${safeIdPart(digestKey)}`,
      digestKey,
      content,
      runId,
      now.toISOString()
    );
  }

  getDigest(digestKey: string): DigestSummary | null {
    const row = this.getRow<{ digest_key: string; content: string; created_at: string }>(
      "SELECT digest_key, content, created_at FROM digests WHERE digest_key = ?",
      digestKey
    );
    return row === undefined ? null : { digestKey: row.digest_key, content: row.content, createdAt: row.created_at };
  }

  getLatestDigest(): DigestSummary | null {
    const row = this.getRow<{ digest_key: string; content: string; created_at: string }>(
      "SELECT digest_key, content, created_at FROM digests ORDER BY created_at DESC, rowid DESC LIMIT 1"
    );
    return row === undefined ? null : { digestKey: row.digest_key, content: row.content, createdAt: row.created_at };
  }

  hasDelivery(key: string): boolean {
    return this.getRow<{ key: string }>("SELECT key FROM deliveries WHERE key = ?", key) !== undefined;
  }

  markDelivery(key: string, detail: string | null = null, now: Date = new Date()): void {
    this.run(
      "INSERT OR IGNORE INTO deliveries (key, detail, delivered_at) VALUES (?, ?, ?)",
      key,
      detail,
      now.toISOString()
    );
  }

  addIncident(runKey: string, scope: string, message: string, now: Date = new Date()): void {
    this.run(
      "INSERT INTO incidents (run_key, scope, message, created_at, resolved) VALUES (?, ?, ?, ?, 0)",
      runKey,
      scope,
      message,
      now.toISOString()
    );
  }

  listUnresolvedIncidents(limit = 10, createdAfterIso?: string): string[] {
    const rows =
      createdAfterIso === undefined
        ? this.allRows<{ message: string }>(
            "SELECT message FROM incidents WHERE resolved = 0 ORDER BY id DESC LIMIT ?",
            limit
          )
        : this.allRows<{ message: string }>(
            "SELECT message FROM incidents WHERE resolved = 0 AND created_at >= ? ORDER BY id DESC LIMIT ?",
            createdAfterIso,
            limit
          );
    return rows.map((row) => row.message);
  }

  stats(): StatsSnapshot {
    const opportunities = this.getRow<{ n: number }>("SELECT COUNT(*) AS n FROM opportunities")?.n ?? 0;
    const digests = this.getRow<{ n: number }>("SELECT COUNT(*) AS n FROM digests")?.n ?? 0;
    const draftsByStatus = this.countDraftsByStatus();
    return {
      emails: this.countEmails(),
      opportunities,
      draftsByStatus,
      pendingDrafts: draftsByStatus.pending,
      prepKits: this.countPrepKits(),
      digests
    };
  }
}
