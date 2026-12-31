// Opportunity Hub backend: profile, tracked applications, research notes,
// offers, to-do lists and plan templates, saved in local SQLite.
// Fetch helpers read public job boards, Wikipedia and Hacker News. No keys needed.
import { SaxesParser } from "saxes";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export interface HubProfile {
  name: string;
  email: string;
  phone: string;
  targetRole: string;
  location: string;
  skills: string;
  links: string;
  resumeText: string;
}
export const EMPTY_PROFILE: HubProfile = { name: "", email: "", phone: "", targetRole: "", location: "", skills: "", links: "", resumeText: "" };

export const APPLICATION_STATUSES = ["saved", "preparing", "applied", "interview", "offer", "rejected"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export interface JobApplication {
  id: string;
  title: string;
  company: string;
  url: string;
  source: string;
  location: string;
  contact: string;
  status: ApplicationStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ResearchSource {
  title: string;
  url: string;
}

export interface ResearchNote {
  id: string;
  topic: string;
  summary: string;
  points: string[];
  sources: ResearchSource[];
  missing: string[];
  createdAt: string;
}

export interface OfferItem {
  id: string;
  title: string;
  provider: string;
  category: string;
  code: string;
  url: string;
  expiresAt: string | null;
  howTo: string;
  claimed: boolean;
  verified: boolean;
  createdAt: string;
}

export interface OfferRanked extends OfferItem {
  expires: "past" | "soon" | "month" | "later" | "none";
  daysLeft: number | null;
  score: number;
}

export interface TodoItem {
  id: string;
  title: string;
  dueDate: string | null;
  priority: "high" | "normal" | "low";
  done: boolean;
  createdAt: string;
}

export interface PlanStep {
  title: string;
  days: number;
  priority: "high" | "normal" | "low";
}

export interface PlanTemplate {
  id: string;
  title: string;
  blurb: string;
  steps: PlanStep[];
}

export const PLAN_TEMPLATES: PlanTemplate[] = [
  {
    id: "documents",
    title: "Application documents",
    blurb: "One clean folder with every paper you need to apply.",
    steps: [
      { title: "Make one folder for resume, marksheets, ID proof and a passport photo", days: 0, priority: "high" },
      { title: "Scan each document and rename it clearly (name_document)", days: 1, priority: "normal" },
      { title: "Update the resume with latest projects, skills and links", days: 2, priority: "high" },
      { title: "Check the document list for each target application", days: 3, priority: "normal" }
    ]
  },
  {
    id: "driving",
    title: "Learner licence and driving practice",
    blurb: "A simple path from learner licence to test day.",
    steps: [
      { title: "Check the local RTO rules for learner licence and documents", days: 0, priority: "high" },
      { title: "Book the learner licence slot and keep ID proof ready", days: 1, priority: "high" },
      { title: "Study road signs and traffic rules for the learner test", days: 3, priority: "normal" },
      { title: "Pick a driving school and book a trial class", days: 5, priority: "normal" },
      { title: "Log practice hours and book the driving test slot", days: 14, priority: "normal" }
    ]
  },
  {
    id: "interview",
    title: "Interview prep week",
    blurb: "One week of small steps before the interview.",
    steps: [
      { title: "Read the job description and list 5 matching stories from your work", days: 0, priority: "high" },
      { title: "Revise core topics for the role for 45 minutes", days: 1, priority: "normal" },
      { title: "Run one mock interview and note two fixes", days: 3, priority: "normal" },
      { title: "Prepare 3 questions to ask the interviewer", days: 5, priority: "low" },
      { title: "Recheck the resume, links and portfolio before the call", days: 6, priority: "high" }
    ]
  }
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS hub_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hub_applications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'saved',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hub_research (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  summary TEXT NOT NULL,
  points_json TEXT NOT NULL,
  sources_json TEXT NOT NULL,
  missing_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hub_offers (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'tool',
  code TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  expires_at TEXT,
  how_to TEXT NOT NULL DEFAULT '',
  claimed INTEGER NOT NULL DEFAULT 0,
  verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hub_todos (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  due_date TEXT,
  priority TEXT NOT NULL DEFAULT 'normal',
  done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
`;

function limit(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : typeof value === "number" ? String(value) : "";
}
function safeUrl(value: unknown): string {
  const text = limit(value, 800);
  return /^https?:\/\//i.test(text) ? text : "";
}
function parseDateOnly(value: unknown): string | null {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(text)) return null;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : text.slice(0, 10);
}
function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (text === null || text === undefined) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}
function isStatus(value: unknown): value is ApplicationStatus {
  return typeof value === "string" && (APPLICATION_STATUSES as readonly string[]).includes(value);
}

interface AppRow {
  id: string; title: string; company: string; url: string; source: string; location: string;
  contact: string; status: string; notes: string; created_at: string; updated_at: string;
}
interface ResearchRow { id: string; topic: string; summary: string; points_json: string; sources_json: string; missing_json: string; created_at: string; }
interface OfferRow {
  id: string; title: string; provider: string; category: string; code: string; url: string;
  expires_at: string | null; how_to: string; claimed: number; verified: number; created_at: string;
}
interface TodoRow { id: string; title: string; due_date: string | null; priority: string; done: number; created_at: string; }

function rowToApp(row: AppRow): JobApplication {
  return {
    id: row.id, title: row.title, company: row.company, url: row.url, source: row.source,
    location: row.location, contact: row.contact, status: isStatus(row.status) ? row.status : "saved",
    notes: row.notes, createdAt: row.created_at, updatedAt: row.updated_at
  };
}
function rowToOffer(row: OfferRow): OfferItem {
  return {
    id: row.id, title: row.title, provider: row.provider, category: row.category, code: row.code,
    url: row.url, expiresAt: row.expires_at, howTo: row.how_to, claimed: row.claimed === 1,
    verified: row.verified === 1, createdAt: row.created_at
  };
}
function rowToTodo(row: TodoRow): TodoItem {
  const priority = row.priority === "high" || row.priority === "low" ? row.priority : "normal";
  return { id: row.id, title: row.title, dueDate: row.due_date, priority, done: row.done === 1, createdAt: row.created_at };
}

export class HubDb {
  private readonly db: DatabaseSync;
  private readonly now: () => Date;

  constructor(filePath: string, now: () => Date = () => new Date()) {
    this.db = new DatabaseSync(filePath);
    if (filePath !== ":memory:") this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec(SCHEMA);
    // Older installations stored the note but lost its outstanding questions.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('hub_research') WHERE name = 'missing_json'").get()) {
      this.db.exec("ALTER TABLE hub_research ADD COLUMN missing_json TEXT NOT NULL DEFAULT '[]'");
    }
    this.now = now;
  }

  close(): void {
    this.db.close();
  }

  /* ---------- profile ---------- */
  getProfile(): HubProfile {
    const row = this.db.prepare("SELECT data_json FROM hub_profile WHERE id = 1").get() as { data_json?: string } | undefined;
    const saved = parseJson<Partial<HubProfile>>(row?.data_json, {});
    return {
      name: limit(saved.name, 120), email: limit(saved.email, 160), phone: limit(saved.phone, 40),
      targetRole: limit(saved.targetRole, 140), location: limit(saved.location, 120),
      skills: limit(saved.skills, 600), links: limit(saved.links, 600), resumeText: limit(saved.resumeText, 20000)
    };
  }

  saveProfile(input: Record<string, unknown>): HubProfile {
    const current = this.getProfile();
    const next: HubProfile = {
      name: input.name === undefined ? current.name : limit(input.name, 120),
      email: input.email === undefined ? current.email : limit(input.email, 160),
      phone: input.phone === undefined ? current.phone : limit(input.phone, 40),
      targetRole: input.targetRole === undefined ? current.targetRole : limit(input.targetRole, 140),
      location: input.location === undefined ? current.location : limit(input.location, 120),
      skills: input.skills === undefined ? current.skills : limit(input.skills, 600),
      links: input.links === undefined ? current.links : limit(input.links, 600),
      resumeText: input.resumeText === undefined ? current.resumeText : limit(input.resumeText, 20000)
    };
    this.db.prepare("INSERT INTO hub_profile (id, data_json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at")
      .run(JSON.stringify(next), this.now().toISOString());
    return next;
  }

  /* ---------- applications ---------- */
  listApplications(): JobApplication[] {
    const rows = this.db.prepare("SELECT * FROM hub_applications ORDER BY updated_at DESC").all() as unknown as AppRow[];
    return rows.map(rowToApp);
  }

  addApplication(input: Record<string, unknown>): JobApplication {
    const nowIso = this.now().toISOString();
    const app: JobApplication = {
      id: `app-${randomUUID().slice(0, 8)}`, title: limit(input.title, 160) || "Untitled role",
      company: limit(input.company, 140), url: safeUrl(input.url), source: limit(input.source, 40),
      location: limit(input.location, 140), contact: limit(input.contact, 160), status: "saved",
      notes: limit(input.notes, 2000), createdAt: nowIso, updatedAt: nowIso
    };
    this.db.prepare("INSERT INTO hub_applications (id, title, company, url, source, location, contact, status, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(app.id, app.title, app.company, app.url, app.source, app.location, app.contact, app.status, app.notes, app.createdAt, app.updatedAt);
    return app;
  }

  updateApplication(id: string, patch: Record<string, unknown>): JobApplication | null {
    const row = this.db.prepare("SELECT * FROM hub_applications WHERE id = ?").get(id) as unknown as AppRow | undefined;
    if (row === undefined) return null;
    const current = rowToApp(row);
    const next: JobApplication = {
      ...current,
      status: patch.status === undefined ? current.status : isStatus(patch.status) ? patch.status : current.status,
      notes: patch.notes === undefined ? current.notes : limit(patch.notes, 2000),
      contact: patch.contact === undefined ? current.contact : limit(patch.contact, 160),
      updatedAt: this.now().toISOString()
    };
    this.db.prepare("UPDATE hub_applications SET status = ?, notes = ?, contact = ?, updated_at = ? WHERE id = ?")
      .run(next.status, next.notes, next.contact, next.updatedAt, id);
    return next;
  }

  deleteApplication(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM hub_applications WHERE id = ?").run(id).changes) > 0;
  }

  /* ---------- research notes ---------- */
  listResearch(): ResearchNote[] {
    const rows = this.db.prepare("SELECT * FROM hub_research ORDER BY created_at DESC").all() as unknown as ResearchRow[];
    return rows.map((row) => ({
      id: row.id, topic: row.topic, summary: row.summary, points: parseJson<string[]>(row.points_json, []),
      sources: parseJson<ResearchSource[]>(row.sources_json, []),
      missing: parseJson<string[]>(row.missing_json, []), createdAt: row.created_at
    }));
  }

  addResearch(input: { topic: string; summary: string; points: string[]; sources: ResearchSource[]; missing?: string[] }): ResearchNote {
    const note: ResearchNote = {
      id: `note-${randomUUID().slice(0, 8)}`, topic: limit(input.topic, 140), summary: limit(input.summary, 1200),
      points: input.points.slice(0, 8).map((p) => limit(p, 600)),
      sources: input.sources.slice(0, 8).map((s) => ({ title: limit(s.title, 140), url: safeUrl(s.url) })).filter((s) => s.url.length > 0),
      missing: (input.missing ?? []).slice(0, 5).map((m) => limit(m, 120)),
      createdAt: this.now().toISOString()
    };
    this.db.prepare("INSERT INTO hub_research (id, topic, summary, points_json, sources_json, missing_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(note.id, note.topic, note.summary, JSON.stringify(note.points), JSON.stringify(note.sources), JSON.stringify(note.missing), note.createdAt);
    return note;
  }

  deleteResearch(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM hub_research WHERE id = ?").run(id).changes) > 0;
  }

  /* ---------- offers ---------- */
  listOffers(): OfferItem[] {
    const rows = this.db.prepare("SELECT * FROM hub_offers ORDER BY created_at DESC").all() as unknown as OfferRow[];
    return rows.map(rowToOffer);
  }

  addOffer(input: Record<string, unknown>): OfferItem {
    const offer: OfferItem = {
      id: `offer-${randomUUID().slice(0, 8)}`, title: limit(input.title, 160) || "Untitled offer",
      provider: limit(input.provider, 120), category: limit(input.category, 40) || "tool",
      code: limit(input.code, 80), url: safeUrl(input.url), expiresAt: parseDateOnly(input.expiresAt),
      howTo: limit(input.howTo, 1000), claimed: input.claimed === true, verified: input.verified === true,
      createdAt: this.now().toISOString()
    };
    this.db.prepare("INSERT INTO hub_offers (id, title, provider, category, code, url, expires_at, how_to, claimed, verified, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(offer.id, offer.title, offer.provider, offer.category, offer.code, offer.url, offer.expiresAt, offer.howTo, offer.claimed ? 1 : 0, offer.verified ? 1 : 0, offer.createdAt);
    return offer;
  }

  updateOffer(id: string, patch: Record<string, unknown>): OfferItem | null {
    const row = this.db.prepare("SELECT * FROM hub_offers WHERE id = ?").get(id) as unknown as OfferRow | undefined;
    if (row === undefined) return null;
    const current = rowToOffer(row);
    const next: OfferItem = {
      ...current,
      claimed: patch.claimed === undefined ? current.claimed : patch.claimed === true,
      verified: patch.verified === undefined ? current.verified : patch.verified === true,
      expiresAt: patch.expiresAt === undefined ? current.expiresAt : parseDateOnly(patch.expiresAt),
      howTo: patch.howTo === undefined ? current.howTo : limit(patch.howTo, 1000),
      code: patch.code === undefined ? current.code : limit(patch.code, 80)
    };
    this.db.prepare("UPDATE hub_offers SET claimed = ?, verified = ?, expires_at = ?, how_to = ?, code = ? WHERE id = ?")
      .run(next.claimed ? 1 : 0, next.verified ? 1 : 0, next.expiresAt, next.howTo, next.code, id);
    return next;
  }

  deleteOffer(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM hub_offers WHERE id = ?").run(id).changes) > 0;
  }

  /* ---------- to-dos ---------- */
  listTodos(): TodoItem[] {
    const rows = this.db.prepare("SELECT * FROM hub_todos ORDER BY done ASC, due_date IS NULL, due_date ASC, created_at DESC").all() as unknown as TodoRow[];
    return rows.map(rowToTodo);
  }

  addTodo(input: Record<string, unknown>): TodoItem {
    const priority = input.priority === "high" || input.priority === "low" ? input.priority : "normal";
    const todo: TodoItem = {
      id: `todo-${randomUUID().slice(0, 8)}`, title: limit(input.title, 200) || "Untitled task",
      dueDate: parseDateOnly(input.dueDate), priority, done: false, createdAt: this.now().toISOString()
    };
    this.db.prepare("INSERT INTO hub_todos (id, title, due_date, priority, done, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(todo.id, todo.title, todo.dueDate, todo.priority, 0, todo.createdAt);
    return todo;
  }

  toggleTodo(id: string, done?: unknown): TodoItem | null {
    const row = this.db.prepare("SELECT * FROM hub_todos WHERE id = ?").get(id) as unknown as TodoRow | undefined;
    if (row === undefined) return null;
    const nextDone = typeof done === "boolean" ? done : row.done !== 1;
    this.db.prepare("UPDATE hub_todos SET done = ? WHERE id = ?").run(nextDone ? 1 : 0, id);
    return rowToTodo({ ...row, done: nextDone ? 1 : 0 });
  }

  deleteTodo(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM hub_todos WHERE id = ?").run(id).changes) > 0;
  }
}

/* ---------- small helpers ---------- */
export function rankOffers(offers: OfferItem[], now: Date): OfferRanked[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return offers
    .map((offer) => {
      let daysLeft: number | null = null;
      if (offer.expiresAt !== null) {
        const ms = Date.parse(`${offer.expiresAt}T00:00:00Z`);
        if (!Number.isNaN(ms)) daysLeft = Math.round((ms - today) / 86_400_000);
      }
      const expires: OfferRanked["expires"] =
        daysLeft === null ? "none" : daysLeft < 0 ? "past" : daysLeft <= 7 ? "soon" : daysLeft <= 30 ? "month" : "later";
      let score = 0;
      if (offer.claimed) score += 4;
      if (offer.verified) score += 3;
      if (expires === "soon") score += 3;
      else if (expires === "month") score += 2;
      else if (expires === "later") score += 1;
      if (expires === "past") score -= 6;
      return { ...offer, daysLeft, expires, score };
    })
    .sort((a, b) => b.score - a.score || (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999) || a.title.localeCompare(b.title));
}

export function buildPlan(templateId: string, now: Date): Array<{ title: string; dueDate: string; priority: "high" | "normal" | "low" }> {
  const template = PLAN_TEMPLATES.find((item) => item.id === templateId);
  if (template === undefined) throw new Error("Unknown plan template.");
  return template.steps.map((step) => ({
    title: step.title,
    dueDate: new Date(now.getTime() + step.days * 86_400_000).toISOString().slice(0, 10),
    priority: step.priority
  }));
}

export function writeHrEmail(profile: HubProfile, app: { title: string; company: string }): { subject: string; body: string } {
  const name = profile.name.trim() || "A student";
  const role = app.title.trim() || "the role";
  const company = app.company.trim() || "your team";
  const subject = `Application for ${role}`;
  const intro = `I am ${name}${profile.targetRole.trim().length > 0 ? `, looking for a ${profile.targetRole.trim()} role` : ""}. I would like to apply for ${role} at ${company}.`;
  const lines = [`Hello ${company} team,`, "", intro];
  if (profile.skills.trim().length > 0) lines.push("", `My skills: ${profile.skills.trim()}.`);
  if (profile.links.trim().length > 0) lines.push("", `My work: ${profile.links.trim()}`);
  lines.push("", "I have attached my resume for your review. I would be glad to answer any questions or share more details.", "", "Thank you for your time.", "", name);
  if (profile.email.trim().length > 0) lines.push(profile.email.trim());
  if (profile.phone.trim().length > 0) lines.push(profile.phone.trim());
  return { subject, body: lines.join("\n") };
}

/* ---------- public fetch helpers ---------- */
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

async function fetchJson(url: string, fetchFn: FetchFn): Promise<unknown> {
  const res = await fetchFn(url, {
    headers: { "User-Agent": "OpportunityDesk/0.1 (personal local tool)", Accept: "application/json" },
    signal: AbortSignal.timeout(9000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function isObj(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function str(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}
function strArr(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}
function httpUrl(value: unknown): string {
  const text = str(value).trim();
  return /^https?:\/\//i.test(text) ? text : "";
}
function stripHtml(input: string): string {
  return input
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}
function failText(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 120) : "request failed";
}

export interface JobHit {
  title: string;
  company: string;
  url: string;
  source: string;
  location: string;
  tags: string[];
  date: string;
  snippet: string;
}
export interface JobSourceStatus {
  source: string;
  ok: boolean;
  count: number;
  error?: string;
}
export interface JobSearchResult {
  query: string;
  hits: JobHit[];
  sources: JobSourceStatus[];
  boards: Array<{ name: string; url: string }>;
}

function jobMatches(query: string, text: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter((word) => word.length >= 2);
  if (words.length === 0) return true;
  const hay = text.toLowerCase();
  return words.every((word) => hay.includes(word));
}

export async function searchJobs(rawQuery: string, fetchFn: FetchFn = fetch): Promise<JobSearchResult> {
  const query = rawQuery.trim().slice(0, 80);
  const slug = encodeURIComponent(query.toLowerCase().replace(/\s+/g, "-"));
  const boards = [
    { name: "Internshala", url: query ? `https://internshala.com/jobs/keyword-${slug}` : "https://internshala.com/jobs" },
    { name: "Unstop", url: `https://unstop.com/jobs${query ? `?search=${encodeURIComponent(query)}` : ""}` },
    { name: "Unstop hackathons", url: `https://unstop.com/hackathons${query ? `?search=${encodeURIComponent(query)}` : ""}` },
    { name: "LinkedIn Jobs", url: `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(query)}` },
    { name: "Apna", url: `https://apna.co/jobs${query ? `?search=${encodeURIComponent(query)}` : ""}` }
  ];
  const all: JobHit[] = [];
  const statuses: JobSourceStatus[] = [];

  const arbeitnow = (async () => {
    try {
      const data = await fetchJson("https://www.arbeitnow.com/api/job-board-api", fetchFn);
      const rows = isObj(data) && Array.isArray(data.data) ? data.data : [];
      let count = 0;
      for (const raw of rows) {
        if (!isObj(raw)) continue;
        const title = str(raw.title);
        const company = str(raw.company_name);
        const tags = strArr(raw.tags);
        const desc = stripHtml(str(raw.description));
        const url = httpUrl(raw.url);
        if (title.length === 0 || url.length === 0) continue;
        if (!jobMatches(query, `${title} ${company} ${tags.join(" ")} ${desc}`)) continue;
        all.push({ title, company, url, source: "Arbeitnow", location: str(raw.location) || (raw.remote === true ? "Remote" : ""), tags: tags.slice(0, 4), date: str(raw.created_at), snippet: desc.slice(0, 180) });
        count += 1;
        if (count >= 10) break;
      }
      statuses.push({ source: "Arbeitnow", ok: true, count });
    } catch (error) {
      statuses.push({ source: "Arbeitnow", ok: false, count: 0, error: failText(error) });
    }
  })();

  const remotive = (async () => {
    try {
      const url = `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(query)}&limit=20`;
      const data = await fetchJson(url, fetchFn);
      const rows = isObj(data) && Array.isArray(data.jobs) ? data.jobs : [];
      let count = 0;
      for (const raw of rows) {
        if (!isObj(raw)) continue;
        const title = str(raw.title);
        const company = str(raw.company_name);
        const tags = strArr(raw.tags);
        const desc = stripHtml(str(raw.description));
        const link = httpUrl(raw.url);
        if (title.length === 0 || link.length === 0) continue;
        if (!jobMatches(query, `${title} ${company} ${tags.join(" ")} ${desc}`)) continue;
        const salary = str(raw.salary);
        all.push({ title, company, url: link, source: "Remotive", location: str(raw.candidate_required_location) || "Remote", tags: tags.slice(0, 4), date: str(raw.publication_date), snippet: (salary ? `${salary}. ` : "") + desc.slice(0, 160) });
        count += 1;
        if (count >= 10) break;
      }
      statuses.push({ source: "Remotive", ok: true, count });
    } catch (error) {
      statuses.push({ source: "Remotive", ok: false, count: 0, error: failText(error) });
    }
  })();

  const remoteok = (async () => {
    try {
      const data = await fetchJson("https://remoteok.com/api", fetchFn);
      const rows = Array.isArray(data) ? data : [];
      let count = 0;
      for (const raw of rows) {
        if (!isObj(raw)) continue;
        const title = str(raw.position);
        const company = str(raw.company);
        const tags = strArr(raw.tags);
        const desc = stripHtml(str(raw.description));
        const link = httpUrl(raw.url) || httpUrl(raw.apply_url);
        if (title.length === 0 || link.length === 0) continue;
        if (!jobMatches(query, `${title} ${company} ${tags.join(" ")} ${desc}`)) continue;
        const salary = Number(raw.salary_min) > 0 ? `$${Math.round(Number(raw.salary_min) / 1000)}k+` : "";
        all.push({ title, company, url: link, source: "RemoteOK", location: str(raw.location) || "Remote", tags: tags.slice(0, 4), date: str(raw.date), snippet: (salary ? `${salary}. ` : "") + desc.slice(0, 160) });
        count += 1;
        if (count >= 8) break;
      }
      statuses.push({ source: "RemoteOK", ok: true, count });
    } catch (error) {
      statuses.push({ source: "RemoteOK", ok: false, count: 0, error: failText(error) });
    }
  })();

  await Promise.all([arbeitnow, remotive, remoteok]);
  const seen = new Set<string>();
  const hits = all.filter((hit) => {
    if (seen.has(hit.url)) return false;
    seen.add(hit.url);
    return true;
  }).slice(0, 30);
  return { query, hits, sources: statuses, boards };
}

export interface ResearchResult {
  topic: string;
  summary: string;
  points: string[];
  sources: ResearchSource[];
}

export async function researchTopic(rawTopic: string, fetchFn: FetchFn = fetch): Promise<ResearchResult> {
  const topic = rawTopic.trim().slice(0, 120);
  if (topic.length === 0) throw new Error("Add a topic to research.");
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(topic)}&format=json&srlimit=4&origin=*`;
  const data = await fetchJson(searchUrl, fetchFn);
  const rows = isObj(data) && isObj(data.query) && Array.isArray(data.query.search) ? data.query.search : [];
  const titles = rows.map((row) => str(isObj(row) ? row.title : "")).filter((title) => title.length > 0).slice(0, 4);
  const found = await Promise.all(
    titles.map(async (title) => {
      try {
        const summary = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s/g, "_"))}`, fetchFn);
        if (!isObj(summary)) return null;
        const extract = str(summary.extract);
        const links = isObj(summary.content_urls) && isObj(summary.content_urls.desktop) ? summary.content_urls.desktop : null;
        const url = httpUrl(links !== null ? links.page : "") || `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s/g, "_"))}`;
        return extract.length > 0 ? { title, extract, url } : null;
      } catch {
        return null;
      }
    })
  );
  const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
  const sameStart = (a: string, b: string): boolean => a.slice(0, 80) === b.slice(0, 80);
  const points: string[] = [];
  const sources: ResearchSource[] = [];
  for (const item of found) {
    if (item === null) continue;
    const text = cut(item.extract, 420);
    if (points.some((point) => sameStart(point, text))) continue;
    points.push(text);
    sources.push({ title: item.title, url: item.url });
  }
  try {
    const ddg = await fetchJson(`https://api.duckduckgo.com/?q=${encodeURIComponent(topic)}&format=json&no_html=1&skip_disambig=1`, fetchFn);
    if (isObj(ddg)) {
      const abstract = cut(str(ddg.AbstractText), 420);
      const absUrl = httpUrl(ddg.AbstractURL);
      if (abstract.length > 0 && !points.some((point) => sameStart(point, abstract))) {
        points.unshift(abstract);
        if (absUrl.length > 0 && !sources.some((source) => source.url === absUrl)) {
          sources.unshift({ title: str(ddg.Heading) || "DuckDuckGo summary", url: absUrl });
        }
      }
    }
  } catch {
    // DuckDuckGo is a bonus; Wikipedia sources are enough.
  }
  if (points.length === 0) throw new Error("No public sources found for that topic. Try other words.");
  return { topic, summary: points[0] ?? "", points: points.slice(0, 6), sources: sources.slice(0, 6) };
}

export interface NewsItem {
  title: string;
  url: string;
  source: string;
  points: number;
  comments: number;
  createdAt: string;
}

export async function fetchNews(rawQuery: string, fetchFn: FetchFn = fetch, now: Date = new Date()): Promise<{ query: string; items: NewsItem[] }> {
  const query = rawQuery.trim().slice(0, 80);
  const since = Math.floor(now.getTime() / 1000) - 24 * 60 * 60;
  const hnUrl = `https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=30&numericFilters=created_at_i>${since}${query.length > 0 ? `&query=${encodeURIComponent(query)}` : ""}`;
  const hnTask = fetchJson(hnUrl, fetchFn).then((data): NewsItem[] => {
    const rows = isObj(data) && Array.isArray(data.hits) ? data.hits : [];
    const items: NewsItem[] = [];
    for (const raw of rows) {
      if (!isObj(raw)) continue;
      const title = str(raw.title);
      if (title.length === 0) continue;
      const id = str(raw.objectID);
      const hn = id.length > 0 ? `https://news.ycombinator.com/item?id=${encodeURIComponent(id)}` : "";
      items.push({
        title, url: httpUrl(raw.url) || hn || "https://news.ycombinator.com/", source: "Hacker News",
        points: Number(raw.points) || 0, comments: Number(raw.num_comments) || 0, createdAt: str(raw.created_at)
      });
    }
    return items;
  });
  const [hn, rss] = await Promise.allSettled([hnTask, fetchRssNews(query, now, fetchFn)]);
  const items = rss.status === "fulfilled" ? rss.value : [];
  if (hn.status === "fulfilled") items.push(...hn.value);
  else if (!items.length) throw new Error(`Hacker News feed failed: ${failText(hn.reason)}`);
  items.sort((a, b) => b.points - a.points);
  return { query, items: items.slice(0, 15) };
}

function parseFeed(xml: string, source: string, now: Date, query: string): NewsItem[] {
  const parser = new SaxesParser();
  const items: NewsItem[] = [];
  let row: Record<string, string> | undefined;
  let field = "";
  const append = (value: string) => {
    if (row && field) row[field] = (row[field] ?? "") + value;
  };
  parser.on("opentag", ({ name }) => {
    if (name === "item") row = Object.create(null);
    if (row && ["title", "link", "pubDate", "dc:date"].includes(name)) field = name;
  });
  parser.on("text", append);
  parser.on("cdata", append);
  parser.on("closetag", ({ name }) => {
    if (name === field) field = "";
    if (name !== "item" || !row) return;
    const title = stripHtml(row.title ?? "").trim();
    const url = httpUrl(row.link);
    const date = Date.parse(row.pubDate || row["dc:date"] || "");
    row = undefined;
    if (!url || !title || !title.toLowerCase().includes(query.toLowerCase())) return;
    if (!Number.isFinite(date) || date < now.getTime() - 86_400_000 || date > now.getTime()) return;
    items.push({ title, url, source, points: 0, comments: 0, createdAt: new Date(date).toISOString() });
  });
  parser.write(xml).close();
  return items;
}

async function fetchRssNews(query: string, now: Date, fetchFn: FetchFn): Promise<NewsItem[]> {
  const feeds = [
    { name: "NDTV", url: "https://feeds.feedburner.com/ndtvnews-news" },
    { name: "BBC News", url: "https://feeds.bbci.co.uk/news/rss.xml" },
    { name: "Reuters World", url: "https://www.reutersagency.com/feed/?taxonomy=Podcast&post_type=podcast&feed=rss2" },
    { name: "Guardian World", url: "https://www.theguardian.com/world/rss" },
    { name: "BBC World", url: "https://feeds.bbci.co.uk/news/world/rss.xml" }
  ];
  const results = await Promise.allSettled(feeds.map(async ({ name, url }) =>
    parseFeed(await fetchText(url, fetchFn), name, now, query)
  ));
  const byUrl = new Map<string, NewsItem>();
  for (const feed of results) {
    if (feed.status === "fulfilled") {
      for (const item of feed.value) if (!byUrl.has(item.url)) byUrl.set(item.url, item);
    }
  }
  return [...byUrl.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12);
}

async function fetchText(url: string, fetchFn: FetchFn): Promise<string> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}
