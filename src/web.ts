// Local website + API for Opportunity Desk.
// Run: npm run site  (open http://127.0.0.1:4173/desk.html)
// The server binds to 127.0.0.1 only and never sends email or social posts.
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, readdir, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { decideDraftFromWeb, formatStatus } from "./approvals.ts";
import { ensureDirs, loadConfig, loadDotEnv, type AppConfig } from "./config.ts";
import { DeskDb } from "./db.ts";
import { GmailClient } from "./gmail.ts";
import { buildPlan, fetchNews, HubDb, PLAN_TEMPLATES, rankOffers, researchTopic, searchJobs, writeHrEmail } from "./hub.ts";
import { applyConnectionUpdates, CONNECTION_FIELDS, connectionStatus, createGitHubIssue, testConnection } from "./connections.ts";
import { scoutBoard, type ScoutBoard } from "./scout.ts";
import { sendEmail } from "./mail.ts";
import { HubQueue, type QueueJob, type QueueRunResult } from "./queue.ts";
import { SessionBrowser } from "./browser-session.ts";
import { describeError, makeRunId, RunLogger } from "./logger.ts";
import { DeskSession } from "./night-shift.ts";
import type {
  DraftRecord,
  DraftStatus,
  OpportunityStatus,
  PrepKit,
  ResearchRecord,
  TriageCategory,
  Verdict
} from "./types.ts";

const MAX_BODY_BYTES = 65_536;
const DRAFT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const ACTIVITY_LINES = 40;

const STATIC_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8"
};

export interface DeskStatsView {
  emails: number;
  opportunities: number;
  researched: number;
  build: number;
  skip: number;
  draftsByStatus: Record<DraftStatus, number>;
  prepKits: number;
  digests: number;
}

export interface DeskEmailView {
  id: string;
  from: string;
  subject: string;
  body: string;
  receivedAt: string;
  source: string;
  category: TriageCategory | null;
  reason: string | null;
  opportunity: { id: string; title: string; deadline: string | null } | null;
  verdict: Verdict | null;
}

export interface DeskOpportunityView {
  id: string;
  emailId: string;
  title: string;
  org: string | null;
  url: string | null;
  deadline: string | null;
  status: OpportunityStatus;
  research: ResearchRecord | null;
  prep: PrepKit | null;
}

export interface DeskPrepView {
  emailId: string;
  opportunityId: string | null;
  title: string;
  org: string | null;
  deadline: string | null;
  verdict: Verdict | null;
  source: string;
  content: PrepKit;
  updatedAt: string;
}

export interface DeskDraftView extends DraftRecord {
  opportunityTitle: string | null;
  verdict: Verdict | null;
}

export interface DeskDigestView {
  digestKey: string;
  content: string;
  createdAt: string;
}

export interface DeskActivityView {
  runId: string | null;
  logPath: string | null;
  lines: string[];
}

export interface DeskSetupView {
  gmail: boolean;
  telegram: boolean;
  tavily: boolean;
  model: boolean;
}

export interface DeskState {
  generatedAt: string;
  source: string;
  searchProvider: string;
  model: string;
  digestHour: number;
  baselineMinutes: number | null;
  setup: DeskSetupView;
  stats: DeskStatsView;
  emails: DeskEmailView[];
  opportunities: DeskOpportunityView[];
  prepKits: DeskPrepView[];
  drafts: DeskDraftView[];
  digest: DeskDigestView | null;
  incidents: string[];
  activity: DeskActivityView;
}

function hasValue(value: string | undefined): boolean {
  return value !== undefined && value.trim().length > 0;
}

export function detectSetup(env: NodeJS.ProcessEnv = process.env): DeskSetupView {
  return {
    gmail:
      hasValue(env.GMAIL_CLIENT_ID) &&
      hasValue(env.GMAIL_CLIENT_SECRET) &&
      hasValue(env.GMAIL_REFRESH_TOKEN),
    telegram: hasValue(env.TELEGRAM_BOT_TOKEN) && hasValue(env.TELEGRAM_CHAT_ID),
    tavily: hasValue(env.TAVILY_API_KEY),
    model: hasValue(env.OMEGA_MODEL)
  };
}

export async function readActivity(
  runsDir: string,
  maxLines: number = ACTIVITY_LINES
): Promise<DeskActivityView> {
  try {
    // Cycle logs only: skip the short web-approval and web-poll logs.
    const names = (await readdir(runsDir)).filter((name) => /^(web|night-shift|demo|listen)-\d{4}-\d{2}-\d{2}T.*\.log$/.test(name));
    const dated = await Promise.all(
      names.map(async (name) => ({ name, mtime: (await stat(join(runsDir, name))).mtimeMs }))
    );
    dated.sort((a, b) => b.mtime - a.mtime);
    const latest = dated[0];
    if (latest === undefined) return { runId: null, logPath: null, lines: [] };
    const text = await readFile(join(runsDir, latest.name), "utf8");
    const all = text.trimEnd().split("\n").filter((line) => line.length > 0);
    return {
      runId: latest.name.replace(/\.log$/, ""),
      logPath: join(runsDir, latest.name),
      lines: all.slice(-maxLines)
    };
  } catch {
    return { runId: null, logPath: null, lines: [] };
  }
}

export async function buildState(
  config: AppConfig,
  env: NodeJS.ProcessEnv = process.env
): Promise<DeskState> {
  const db = new DeskDb(join(config.dataDir, "opportunity-desk.sqlite"));
  try {
    const stats = db.stats();
    const opportunities = db.listOpportunities();
    const opportunityById = new Map(opportunities.map((item) => [item.id, item] as const));

    const emailRows = db.listEmails(500);
    const emails: DeskEmailView[] = emailRows.map((email) => {
      const triage = db.getTriage(email.id);
      const opportunity = db.getOpportunityByEmail(email.id);
      const research = opportunity === null ? null : db.getResearch(opportunity.id);
      return {
        id: email.id,
        from: email.from,
        subject: email.subject,
        body: email.body,
        receivedAt: email.receivedAt,
        source: email.source,
        category: triage?.category ?? null,
        reason: triage?.reason ?? null,
        opportunity:
          opportunity === null ? null : { id: opportunity.id, title: opportunity.title, deadline: opportunity.deadline },
        verdict: research?.verdict ?? null
      };
    });

    const opportunityViews: DeskOpportunityView[] = opportunities.map((item) => ({
      id: item.id,
      emailId: item.emailId,
      title: item.title,
      org: item.org,
      url: item.url,
      deadline: item.deadline,
      status: db.getOpportunityStatus(item.id),
      research: item.research,
      prep: db.getPrepKit(item.emailId)
    }));

    const prepKits: DeskPrepView[] = db.listPrepKits().map((kit) => {
      const email = emailRows.find((item) => item.id === kit.emailId);
      const opportunity = kit.opportunityId === null ? undefined : opportunityById.get(kit.opportunityId);
      return {
        emailId: kit.emailId,
        opportunityId: kit.opportunityId,
        title: opportunity?.title ?? email?.subject ?? "Untitled",
        org: opportunity?.org ?? null,
        deadline: opportunity?.deadline ?? null,
        verdict: opportunity?.research?.verdict ?? null,
        source: email?.source ?? "fake",
        content: kit.content,
        updatedAt: kit.updatedAt
      };
    });

    const drafts: DeskDraftView[] = db.listDrafts().map((draft) => {
      const opportunity = draft.opportunityId === null ? undefined : opportunityById.get(draft.opportunityId);
      return {
        ...draft,
        opportunityTitle: opportunity?.title ?? null,
        verdict: opportunity?.research?.verdict ?? null
      };
    });

    const latestDigest = db.getLatestDigest();
    const triageCounts: Record<TriageCategory, number> = { urgent: 0, opportunity: 0, ignore: 0 };
    for (const email of emails) {
      if (email.category !== null) triageCounts[email.category] += 1;
    }
    const researched = opportunityViews.filter((item) => item.research !== null).length;
    const build = opportunityViews.filter((item) => item.research?.verdict === "build").length;
    const skip = opportunityViews.filter((item) => item.research?.verdict === "skip").length;

    return {
      generatedAt: new Date().toISOString(),
      source: config.source,
      searchProvider: config.searchProvider,
      model: config.modelSpec ?? "local-rules",
      digestHour: config.digestHour,
      baselineMinutes: db.getBaselineMinutes(),
      setup: detectSetup(env),
      stats: {
        emails: stats.emails,
        opportunities: stats.opportunities,
        researched,
        build,
        skip,
        draftsByStatus: stats.draftsByStatus,
        prepKits: db.countPrepKits(),
        digests: stats.digests
      },
      emails,
      opportunities: opportunityViews,
      prepKits,
      drafts,
      digest: latestDigest === null ? null : { ...latestDigest },
      incidents: db.listUnresolvedIncidents(5),
      activity: await readActivity(config.runsDir)
    };
  } finally {
    db.close();
  }
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Request body is too large.");
    chunks.push(buffer);
  }
  if (size === 0) return {};
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new HttpError(400, "Request body must be a JSON object.");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

export interface DeskServerOptions {
  config?: AppConfig;
  siteDir?: string;
  quiet?: boolean;
}

export interface DeskServer {
  server: Server;
  listen(port?: number, host?: string): Promise<{ port: number; url: string }>;
  close(): Promise<void>;
}

export function createDeskServer(options: DeskServerOptions = {}): DeskServer {
  const siteDir = options.siteDir ?? resolve(fileURLToPath(new URL("../site", import.meta.url)));
  const fixedConfig = options.config ?? null;
  const quiet = options.quiet ?? true;
  let busy = false;
  let hubBrowser: SessionBrowser | null = null;
  let hubQueue: HubQueue | null = null;
  const browserFor = (): SessionBrowser => {
    if (hubBrowser === null) hubBrowser = new SessionBrowser(join(configFor().dataDir, "browser-profile"));
    return hubBrowser;
  };
  const queueFor = (): HubQueue => {
    if (hubQueue === null) {
      const config = configFor();
      hubQueue = new HubQueue(join(config.dataDir, "hub-queue.json"), config.now);
    }
    return hubQueue;
  };
  const advanceAfterSend = (app: { status: string; notes: string }, line: string): { status: string; notes: string } => ({
    status: app.status === "saved" || app.status === "preparing" ? "applied" : app.status,
    notes: `${app.notes ? `${app.notes}\n` : ""}${line}`
  });
  const runQueueJob = async (job: QueueJob): Promise<QueueRunResult> => {
    const config = configFor();
    ensureDirs(config);
    const db = new HubDb(join(config.dataDir, "opportunity-desk.sqlite"), config.now);
    try {
      if (job.kind === "apply") {
        const app = db.listApplications().find((item) => item.id === job.data.applicationId) ?? null;
        if (app === null) throw new Error("Application not found.");
        const result = await browserFor().apply({
          url: app.url, profile: db.getProfile(), roleTitle: app.title, company: app.company, autoSubmit: job.data.autoSubmit === true
        });
        if (result.submitted) {
          const stamp = new Date().toISOString().slice(0, 10);
          db.updateApplication(app.id, advanceAfterSend(app, `Auto-applied in the hub browser on ${stamp}.`));
        }
        return { summary: result.needsLogin ? "Needs login in the hub browser window. Log in, then run auto-apply again." : result.note, data: { filled: result.filled, submitted: result.submitted } };
      }
      if (job.kind === "scout") {
        const result = await scoutBoard({ board: (job.data.board as ScoutBoard) ?? "internshala", query: String(job.data.query ?? ""), url: String(job.data.url ?? "") });
        return { summary: result.note, data: { hits: result.hits.slice(0, 15) } };
      }
      if (job.kind === "email") {
        const sent = await sendEmail(process.env, { to: String(job.data.to ?? ""), subject: String(job.data.subject ?? ""), body: String(job.data.body ?? "") });
        return { summary: sent.message, data: { via: sent.via } };
      }
      throw new Error("Unknown job kind.");
    } finally {
      db.close();
    }
  };

  const configFor = (): AppConfig => fixedConfig ?? loadConfig(process.env);

  const buildHubState = async (config: AppConfig): Promise<Record<string, unknown>> => {
    ensureDirs(config);
    const db = new HubDb(join(config.dataDir, "opportunity-desk.sqlite"), config.now);
    try {
      return {
        ok: true,
        profile: db.getProfile(),
        applications: db.listApplications(),
        research: db.listResearch(),
        offers: rankOffers(db.listOffers(), config.now()),
        todos: db.listTodos(),
        plans: PLAN_TEMPLATES.map((plan) => ({ id: plan.id, title: plan.title, blurb: plan.blurb, steps: plan.steps.length }))
      };
    } finally {
      db.close();
    }
  };

  const handleHubPost = async (path: string, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const body = await readJsonBody(req);
    const config = configFor();
    ensureDirs(config);
    const db = new HubDb(join(config.dataDir, "opportunity-desk.sqlite"), config.now);
    try {
      if (path === "/api/hub/profile") {
        sendJson(res, 200, { ok: true, profile: db.saveProfile(body) });
        return;
      }
      if (path === "/api/hub/applications") {
        const action = typeof body.action === "string" ? body.action : "add";
        const id = typeof body.id === "string" ? body.id : "";
        if (action === "add") {
          if (typeof body.title !== "string" || body.title.trim().length === 0) throw new HttpError(400, "Add a role title first.");
          sendJson(res, 200, { ok: true, application: db.addApplication(body) });
        } else if (action === "update") {
          const updated = db.updateApplication(id, body);
          if (updated === null) throw new HttpError(404, "Application not found.");
          sendJson(res, 200, { ok: true, application: updated });
        } else if (action === "delete") {
          sendJson(res, 200, { ok: db.deleteApplication(id) });
        } else throw new HttpError(400, "Unknown application action.");
        return;
      }
      if (path === "/api/hub/research") {
        const action = typeof body.action === "string" ? body.action : "add";
        const id = typeof body.id === "string" ? body.id : "";
        if (action === "delete") {
          sendJson(res, 200, { ok: true, deleted: db.deleteResearch(id) });
          return;
        }
        const topic = typeof body.topic === "string" ? body.topic : "";
        if (topic.trim().length === 0) throw new HttpError(400, "Add a topic to research.");
        const result = await researchTopic(topic, fetch);
        sendJson(res, 200, { ok: true, note: db.addResearch(result) });
        return;
      }
      if (path === "/api/hub/offers") {
        const action = typeof body.action === "string" ? body.action : "add";
        const id = typeof body.id === "string" ? body.id : "";
        if (action === "add") {
          if (typeof body.title !== "string" || body.title.trim().length === 0) throw new HttpError(400, "Add an offer title first.");
          sendJson(res, 200, { ok: true, offer: db.addOffer(body) });
        } else if (action === "update") {
          const updated = db.updateOffer(id, body);
          if (updated === null) throw new HttpError(404, "Offer not found.");
          sendJson(res, 200, { ok: true, offer: updated });
        } else if (action === "delete") {
          sendJson(res, 200, { ok: db.deleteOffer(id) });
        } else throw new HttpError(400, "Unknown offer action.");
        return;
      }
      if (path === "/api/hub/todos") {
        const action = typeof body.action === "string" ? body.action : "add";
        const id = typeof body.id === "string" ? body.id : "";
        if (action === "add") {
          if (typeof body.title !== "string" || body.title.trim().length === 0) throw new HttpError(400, "Add a task title first.");
          sendJson(res, 200, { ok: true, todo: db.addTodo(body) });
        } else if (action === "toggle") {
          const updated = db.toggleTodo(id, body.done);
          if (updated === null) throw new HttpError(404, "Task not found.");
          sendJson(res, 200, { ok: true, todo: updated });
        } else if (action === "delete") {
          sendJson(res, 200, { ok: db.deleteTodo(id) });
        } else throw new HttpError(400, "Unknown task action.");
        return;
      }
      if (path === "/api/hub/plan") {
        const template = typeof body.template === "string" ? body.template : "";
        let steps: ReturnType<typeof buildPlan>;
        try {
          steps = buildPlan(template, config.now());
        } catch {
          throw new HttpError(400, "Unknown plan template.");
        }
        const todos = steps.map((step) => db.addTodo({ title: step.title, dueDate: step.dueDate, priority: step.priority }));
        sendJson(res, 200, { ok: true, added: todos.length, todos });
        return;
      }
      if (path === "/api/hub/draft") {
        const id = typeof body.id === "string" ? body.id : "";
        const app = db.listApplications().find((item) => item.id === id) ?? null;
        if (app === null) throw new HttpError(404, "Application not found.");
        sendJson(res, 200, { ok: true, draft: writeHrEmail(db.getProfile(), app) });
        return;
      }
      if (path === "/api/hub/connections") {
        const updates = body.updates !== null && typeof body.updates === "object" ? (body.updates as Record<string, unknown>) : null;
        if (updates === null) throw new HttpError(400, "Send an updates object with the keys to save.");
        const saved = applyConnectionUpdates(config.cwd, updates, process.env);
        sendJson(res, 200, { ok: true, saved: saved.updated, connections: connectionStatus(process.env) });
        return;
      }
      if (path === "/api/hub/connections/test") {
        const key = typeof body.key === "string" ? body.key : "";
        if (!CONNECTION_FIELDS.some((field) => field.key === key)) throw new HttpError(400, "Unknown connection key.");
        const result = await testConnection(key, process.env, fetch);
        sendJson(res, 200, { ok: true, passed: result.ok, message: result.message, connections: connectionStatus(process.env) });
        return;
      }
      if (path === "/api/hub/scout") {
        const boards: ScoutBoard[] = ["internshala", "unstop", "linkedin", "apna", "any"];
        const board = typeof body.board === "string" && boards.includes(body.board as ScoutBoard) ? (body.board as ScoutBoard) : null;
        if (board === null) throw new HttpError(400, "Pick a board: internshala, unstop, linkedin, apna or any.");
        try {
          const result = await scoutBoard({
            board,
            query: typeof body.query === "string" ? body.query : "",
            url: typeof body.url === "string" ? body.url : ""
          });
          sendJson(res, 200, { ok: true, ...result });
        } catch (error) {
          throw new HttpError(502, error instanceof Error ? error.message : "The headless scout could not read this page.");
        }
        return;
      }
      if (path === "/api/hub/github/issue") {
        const token = (process.env.GITHUB_TOKEN ?? "").trim();
        const repo = typeof body.repo === "string" && body.repo.trim().length > 0 ? body.repo : (process.env.GITHUB_REPO ?? "").trim();
        try {
          const issue = await createGitHubIssue({
            token,
            repo,
            title: typeof body.title === "string" ? body.title : "",
            body: typeof body.body === "string" ? body.body : ""
          }, fetch);
          sendJson(res, 200, { ok: true, issue });
        } catch (error) {
          throw new HttpError(400, error instanceof Error ? error.message : "Could not create the GitHub issue.");
        }
        return;
      }
      if (path === "/api/hub/browser/close") {
        await browserFor().close();
        sendJson(res, 200, { ok: true, ...browserFor().status() });
        return;
      }
      if (path === "/api/hub/browser/login") {
        const board = typeof body.board === "string" ? body.board : "";
        try {
          const opened = await browserFor().openLogin(board);
          sendJson(res, 200, { ok: true, ...opened });
        } catch (error) {
          throw new HttpError(400, error instanceof Error ? error.message : "Could not open the login browser.");
        }
        return;
      }
      if (path === "/api/hub/apply") {
        const id = typeof body.id === "string" ? body.id : "";
        const app = db.listApplications().find((item) => item.id === id) ?? null;
        if (app === null) throw new HttpError(404, "Application not found.");
        if (app.url.length === 0) throw new HttpError(400, "Add the role link first so the hub can open the form.");
        try {
          const result = await browserFor().apply({
            url: app.url, profile: db.getProfile(), roleTitle: app.title, company: app.company, autoSubmit: body.autoSubmit === true
          });
          let application = app;
          if (result.submitted) {
            const stamp = new Date().toISOString().slice(0, 10);
            application = db.updateApplication(app.id, advanceAfterSend(app, `Auto-applied in the hub browser on ${stamp}.`)) ?? app;
          }
          sendJson(res, 200, { ok: true, result, application });
        } catch (error) {
          throw new HttpError(502, error instanceof Error ? error.message : "The browser could not fill this form.");
        }
        return;
      }
      if (path === "/api/hub/send") {
        const id = typeof body.id === "string" ? body.id : "";
        const app = db.listApplications().find((item) => item.id === id) ?? null;
        const draft = app !== null ? writeHrEmail(db.getProfile(), app) : null;
        const to = typeof body.to === "string" && body.to.trim().length > 0 ? body.to : (app?.contact ?? "");
        const subject = typeof body.subject === "string" && body.subject.trim().length > 0 ? body.subject : (draft?.subject ?? "");
        const message = typeof body.body === "string" && body.body.trim().length > 0 ? body.body : (draft?.body ?? "");
        try {
          const sent = await sendEmail(process.env, { to, subject, body: message });
          let application = app;
          if (app !== null) {
            const stamp = new Date().toISOString().slice(0, 10);
            application = db.updateApplication(app.id, advanceAfterSend(app, `HR email sent to ${to} via Gmail on ${stamp}.`)) ?? app;
          }
          sendJson(res, 200, { ok: true, via: sent.via, message: sent.message, application });
        } catch (error) {
          throw new HttpError(400, error instanceof Error ? error.message : "Could not send the email.");
        }
        return;
      }
      if (path === "/api/hub/queue") {
        const kind = body.kind;
        if (kind !== "apply" && kind !== "scout" && kind !== "email") throw new HttpError(400, "Pick a job kind: apply, scout or email.");
        const queue = queueFor();
        let job: QueueJob;
        if (kind === "apply") {
          const id = typeof body.id === "string" ? body.id : "";
          const app = db.listApplications().find((item) => item.id === id) ?? null;
          if (app === null) throw new HttpError(404, "Application not found.");
          if (app.url.length === 0) throw new HttpError(400, "Add the role link first so the hub can open the form.");
          job = queue.enqueue({ kind, label: `Auto-apply: ${app.title}${app.company ? ` at ${app.company}` : ""}`, data: { applicationId: app.id, autoSubmit: body.autoSubmit !== false } });
        } else if (kind === "scout") {
          const boards: ScoutBoard[] = ["internshala", "unstop", "linkedin", "apna", "any"];
          const board = typeof body.board === "string" && boards.includes(body.board as ScoutBoard) ? (body.board as ScoutBoard) : null;
          if (board === null) throw new HttpError(400, "Pick a board: internshala, unstop, linkedin, apna or any.");
          const query = typeof body.query === "string" ? body.query : "";
          job = queue.enqueue({ kind, label: `Scout ${board}${query ? `: ${query}` : ""}`, data: { board, query, url: typeof body.url === "string" ? body.url : "" } });
        } else {
          job = queue.enqueue({ kind, label: `Send email to ${typeof body.to === "string" && body.to.trim().length > 0 ? body.to.trim() : "HR"}`, data: { to: body.to ?? "", subject: body.subject ?? "", body: body.body ?? "" } });
        }
        void queue.drain(runQueueJob).catch(() => undefined);
        sendJson(res, 200, { ok: true, job, jobs: queue.list() });
        return;
      }
      throw new HttpError(404, `Unknown API route: POST ${path}`);
    } finally {
      db.close();
    }
  };

  const handleRun = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const body = await readJsonBody(req);
    const source = body.source === "gmail" ? "gmail" : "fake";
    const dryRun = body.dryRun === true;
    const fresh = body.fresh === true;
    const base = configFor();
    if (source === "gmail" && base.gmail === null) {
      throw new HttpError(
        400,
        "Gmail is not connected. Add GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REFRESH_TOKEN to .env, then restart the website server."
      );
    }
    if (busy) throw new HttpError(409, "The agents are already working on a cycle. Wait for it to finish.");
    busy = true;
    const config: AppConfig = { ...base, source, dryRunTelegram: dryRun };
    ensureDirs(config);
    const runId = makeRunId("web", config.now());
    const logger = new RunLogger({ runsDir: config.runsDir, runId, echo: !quiet });
    const session = new DeskSession(config, logger);
    try {
      const summary = await session.runCycle({ forceDigest: true, reprocess: fresh });
      sendJson(res, 200, { ok: true, runId, summary, logPath: logger.logPath });
    } finally {
      session.close();
      busy = false;
    }
  };

  const handleDecision = async (
    draftId: string,
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> => {
    const body = await readJsonBody(req);
    const action = typeof body.action === "string" ? body.action : "";
    const editBody = typeof body.body === "string" ? body.body : undefined;
    const config = configFor();
    ensureDirs(config);
    const db = new DeskDb(join(config.dataDir, "opportunity-desk.sqlite"));
    const logger = new RunLogger({
      runsDir: config.runsDir,
      runId: makeRunId("web-approval", config.now()),
      echo: false
    });
    const gmail = config.gmail === null ? null : new GmailClient({ settings: config.gmail });
    try {
      const result = await decideDraftFromWeb(
        draftId,
        action,
        { body: editBody, decidedBy: "web-ui" },
        { db, gmailDraftCreator: gmail, logger },
        config.now
      );
      sendJson(res, result.ok ? 200 : 400, result);
    } finally {
      db.close();
    }
  };

  const handlePoll = async (res: ServerResponse): Promise<void> => {
    const base = configFor();
    if (base.telegram === null) {
      sendJson(res, 200, {
        ok: true,
        checked: 0,
        handled: 0,
        message: "Telegram is not set. Approve drafts with the buttons on this page."
      });
      return;
    }
    ensureDirs(base);
    const config: AppConfig = { ...base, dryRunTelegram: false };
    const logger = new RunLogger({ runsDir: config.runsDir, runId: makeRunId("web-poll", config.now()), echo: false });
    const session = new DeskSession(config, logger);
    try {
      const result = await session.pollApprovals(0);
      sendJson(res, 200, {
        ok: true,
        checked: result.checked,
        handled: result.handled,
        message: `Telegram checked: ${result.checked} update(s), ${result.handled} handled.`
      });
    } finally {
      session.close();
    }
  };

  const handleBaseline = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const body = await readJsonBody(req);
    const minutes = Number(body.minutes);
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) {
      throw new HttpError(400, "Minutes per day must be a number between 0 and 1440.");
    }
    const config = configFor();
    ensureDirs(config);
    const db = new DeskDb(join(config.dataDir, "opportunity-desk.sqlite"));
    try {
      db.setBaselineMinutes(minutes);
    } finally {
      db.close();
    }
    sendJson(res, 200, { ok: true, baselineMinutes: minutes, message: `Baseline saved: ${minutes} minutes per day.` });
  };

  const handleImport = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const body = await readJsonBody(req);
    const raw = body.emails;
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new HttpError(400, "Add at least one email to import.");
    }
    if (raw.length > 50) {
      throw new HttpError(400, "Import at most 50 emails at one time.");
    }
    const normalized: Array<{ from: string; subject: string; body: string; receivedAt: string }> = [];
    const fallbackDate = configFor().now().toISOString();
    raw.forEach((entry, index) => {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
        throw new HttpError(400, `Email ${index + 1} is not a valid object.`);
      }
      const item = entry as Record<string, unknown>;
      const from = typeof item.from === "string" && item.from.trim().length > 0 ? item.from.trim() : "Imported mail";
      const subject = typeof item.subject === "string" ? item.subject.trim() : "";
      const text = typeof item.body === "string" ? item.body.trim() : "";
      if (subject.length === 0) throw new HttpError(400, `Email ${index + 1} needs a subject.`);
      if (text.length === 0) throw new HttpError(400, `Email ${index + 1} needs a message body.`);
      if (subject.length > 300 || text.length > 20_000) throw new HttpError(400, `Email ${index + 1} is too long.`);
      let receivedAt = fallbackDate;
      if (typeof item.receivedAt === "string" && item.receivedAt.trim().length > 0) {
        const parsed = new Date(item.receivedAt);
        if (Number.isNaN(parsed.getTime())) throw new HttpError(400, `Email ${index + 1} has an invalid receivedAt date.`);
        receivedAt = parsed.toISOString();
      }
      normalized.push({ from: from.slice(0, 200), subject: subject.slice(0, 300), body: text.slice(0, 20_000), receivedAt });
    });
    const config = configFor();
    ensureDirs(config);
    const now = config.now();
    const db = new DeskDb(join(config.dataDir, "opportunity-desk.sqlite"));
    const ids: string[] = [];
    try {
      for (const mail of normalized) {
        const id = `import-${randomUUID()}`;
        const inserted = db.insertEmail(
          {
            id,
            threadId: id,
            from: mail.from,
            to: "you@local",
            subject: mail.subject,
            body: mail.body,
            receivedAt: mail.receivedAt,
            source: "imported"
          },
          now
        );
        if (inserted) ids.push(id);
      }
    } finally {
      db.close();
    }
    sendJson(res, 200, {
      ok: true,
      imported: ids.length,
      ids,
      message: `Imported ${ids.length} email(s). Click Run the desk to triage and research them.`
    });
  };

  const handleOpportunityStatus = async (
    opportunityId: string,
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> => {
    const body = await readJsonBody(req);
    const status = typeof body.status === "string" ? body.status : "";
    const allowed: OpportunityStatus[] = ["new", "planning", "applied", "interview", "offer", "archived"];
    if (!allowed.includes(status as OpportunityStatus)) {
      throw new HttpError(400, "Status must be one of: new, planning, applied, interview, offer, archived.");
    }
    const config = configFor();
    ensureDirs(config);
    const db = new DeskDb(join(config.dataDir, "opportunity-desk.sqlite"));
    try {
      if (!db.setOpportunityStatus(opportunityId, status as OpportunityStatus, config.now())) {
        throw new HttpError(404, "Opportunity not found.");
      }
    } finally {
      db.close();
    }
    sendJson(res, 200, { ok: true, opportunityId, status });
  };

  const handleCalendar = async (res: ServerResponse): Promise<void> => {
    const config = configFor();
    ensureDirs(config);
    const db = new DeskDb(join(config.dataDir, "opportunity-desk.sqlite"));
    try {
      const opportunities = db.listOpportunities();
      const stamp = (date: Date): string => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
      const escapeIcs = (text: string): string =>
        text.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
      const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Opportunity Desk//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:Opportunity Desk deadlines"
      ];
      const nowStamp = stamp(config.now());
      for (const item of opportunities) {
        if (item.deadline === null) continue;
        const ms = Date.parse(item.deadline);
        if (Number.isNaN(ms)) continue;
        const verdict = item.research?.verdict ?? "not researched";
        const status = db.getOpportunityStatus(item.id);
        const description = [
          `Organizer: ${item.org ?? "unknown"}`,
          `Verdict: ${verdict}`,
          `Status: ${status}`,
          "Nothing is sent automatically."
        ].join("\n");
        lines.push(
          "BEGIN:VEVENT",
          `UID:${escapeIcs(item.id)}@opportunity-desk`,
          `DTSTAMP:${nowStamp}`,
          `DTSTART:${stamp(new Date(ms))}`,
          `DTEND:${stamp(new Date(ms + 30 * 60 * 1000))}`,
          `SUMMARY:${escapeIcs(`Deadline: ${item.title}`)}`,
          `DESCRIPTION:${escapeIcs(description)}`
        );
        if (item.url !== null) lines.push(`URL:${item.url.replace(/\s/g, "%20")}`);
        lines.push("END:VEVENT");
      }
      lines.push("END:VCALENDAR");
      const body = `${lines.join("\r\n")}\r\n`;
      res.writeHead(200, {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'attachment; filename="opportunity-desk.ics"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Length": Buffer.byteLength(body)
      });
      res.end(body);
    } finally {
      db.close();
    }
  };

  const handleApi = async (req: IncomingMessage, res: ServerResponse, path: string): Promise<void> => {
    if (path === "/api/health" && req.method === "GET") {
      sendJson(res, 200, { ok: true, name: "opportunity-desk" });
      return;
    }
    if (path === "/api/state" && req.method === "GET") {
      sendJson(res, 200, await buildState(configFor()));
      return;
    }
    if (path === "/api/live" && req.method === "GET") {
      const config = configFor();
      sendJson(res, 200, { ok: true, busy, activity: await readActivity(config.runsDir, 600) });
      return;
    }
    if (path === "/api/hub/state" && req.method === "GET") {
      sendJson(res, 200, await buildHubState(configFor()));
      return;
    }
    if (path === "/api/hub/connections" && req.method === "GET") {
      sendJson(res, 200, { ok: true, connections: connectionStatus(process.env) });
      return;
    }
    if (path === "/api/hub/queue" && req.method === "GET") {
      const queue = queueFor();
      sendJson(res, 200, { ok: true, busy: queue.isBusy(), jobs: queue.list() });
      return;
    }
    if (path === "/api/hub/browser" && req.method === "GET") {
      sendJson(res, 200, { ok: true, ...browserFor().status() });
      return;
    }
    if ((path === "/api/hub/jobs" || path === "/api/hub/news") && req.method === "GET") {
      const query = new URL(req.url ?? "/", "http://127.0.0.1").searchParams.get("q") ?? "";
      if (path === "/api/hub/jobs") sendJson(res, 200, { ok: true, ...(await searchJobs(query, fetch)) });
      else sendJson(res, 200, { ok: true, ...(await fetchNews(query, fetch, configFor().now())) });
      return;
    }
    if (path.startsWith("/api/hub/") && req.method === "POST") {
      await handleHubPost(path, req, res);
      return;
    }
    if (path === "/api/calendar.ics" && req.method === "GET") {
      await handleCalendar(res);
      return;
    }
    const statusMatch = /^\/api\/opportunities\/([^/]+)\/status$/.exec(path);
    if (req.method === "POST" && statusMatch !== null) {
      const opportunityId = decodeURIComponent(statusMatch[1] ?? "");
      if (!/^[A-Za-z0-9_-]{1,120}$/.test(opportunityId)) throw new HttpError(400, "Opportunity id is not valid.");
      await handleOpportunityStatus(opportunityId, req, res);
      return;
    }
    if (path === "/api/status" && req.method === "GET") {
      const config = configFor();
      const db = new DeskDb(join(config.dataDir, "opportunity-desk.sqlite"));
      try {
        sendJson(res, 200, { ok: true, status: formatStatus(db) });
      } finally {
        db.close();
      }
      return;
    }
    if (req.method === "POST" && path === "/api/run") {
      await handleRun(req, res);
      return;
    }
    if (req.method === "POST" && path === "/api/poll") {
      await handlePoll(res);
      return;
    }
    if (req.method === "POST" && path === "/api/baseline") {
      await handleBaseline(req, res);
      return;
    }
    if (req.method === "POST" && path === "/api/import") {
      await handleImport(req, res);
      return;
    }
    const decisionMatch = /^\/api\/drafts\/([^/]+)\/decision$/.exec(path);
    if (req.method === "POST" && decisionMatch !== null) {
      const draftId = decodeURIComponent(decisionMatch[1] ?? "");
      if (!DRAFT_ID_RE.test(draftId)) throw new HttpError(400, "Draft id is not valid.");
      await handleDecision(draftId, req, res);
      return;
    }
    throw new HttpError(404, `Unknown API route: ${req.method ?? "GET"} ${path}`);
  };

  const handleStatic = async (req: IncomingMessage, res: ServerResponse, path: string): Promise<void> => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      throw new HttpError(405, "Method not allowed.");
    }
    let rel = path === "/" ? "/index.html" : path === "/desk" ? "/desk.html" : path;
    try {
      rel = decodeURIComponent(rel);
    } catch {
      throw new HttpError(400, "Path is not valid.");
    }
    const file = normalize(join(siteDir, rel));
    if (file !== siteDir && !file.startsWith(siteDir + sep)) {
      throw new HttpError(403, "Forbidden.");
    }
    const body = await readFile(file);
    res.writeHead(200, {
      "Content-Type": STATIC_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Length": body.length
    });
    res.end(req.method === "HEAD" ? undefined : body);
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    const handler = path.startsWith("/api/") ? handleApi(req, res, path) : handleStatic(req, res, path);
    handler.catch((error: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (error instanceof HttpError) {
        sendJson(res, error.status, { ok: false, error: error.message });
        return;
      }
      if (path.startsWith("/api/")) {
        sendJson(res, 500, { ok: false, error: describeError(error) });
        return;
      }
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
    });
  });

  return {
    server,
    listen(port = 0, host = "127.0.0.1"): Promise<{ port: number; url: string }> {
      return new Promise((resolveListen, reject) => {
        const onError = (error: Error): void => reject(error);
        server.once("error", onError);
        server.listen(port, host, () => {
          server.off("error", onError);
          const address = server.address();
          const actual = address !== null && typeof address === "object" ? address.port : port;
          resolveListen({ port: actual, url: `http://${host}:${actual}/` });
        });
      });
    },
    close(): Promise<void> {
      return new Promise((resolveClose) => {
        server.close(() => resolveClose());
        server.closeAllConnections();
      });
    }
  };
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  loadDotEnv();
  const config = loadConfig(process.env);
  ensureDirs(config);
  const port = Number(process.env.SITE_PORT || 4173);
  const desk = createDeskServer({ config, quiet: true });
  try {
    const { url } = await desk.listen(port, "127.0.0.1");
    console.log(`Opportunity Desk website: ${url}`);
    console.log(`Live desk: ${url}desk.html`);
    console.log(`Mail source: ${config.source}. Gmail: ${config.gmail === null ? "not set" : "set"}. Telegram: ${config.telegram === null ? "not set" : "set"}.`);
    console.log("Press Ctrl+C to stop.");
  } catch (error) {
    console.error(`Could not start the website server on port ${port}: ${describeError(error)}`);
    console.error("Set SITE_PORT to a free port and try again.");
    process.exitCode = 1;
  }
}
