// Headless browser scout for Opportunity Desk.
// Opens a public job, internship or hackathon page in the installed Edge or Chrome
// (headless, separate temp profile), reads the visible cards and returns clean hits.
// No new packages are needed: it talks to the browser over the DevTools protocol.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type ScoutBoard = "internshala" | "unstop" | "linkedin" | "apna" | "any";

export interface ScoutHit {
  title: string;
  company: string;
  url: string;
  source: string;
  location: string;
  tags: string[];
  date: string;
  snippet: string;
}

export interface ScoutResult {
  board: ScoutBoard;
  url: string;
  pageTitle: string;
  hits: ScoutHit[];
  note: string;
}

const BOARD_LABEL: Record<ScoutBoard, string> = {
  internshala: "Internshala",
  unstop: "Unstop",
  linkedin: "LinkedIn",
  apna: "Apna",
  any: "Web page"
};

const PRIVATE_HOST = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|\[?::1\]?|\[?fe80:[0-9a-f:]+\]?)$/i;

/** True only for a public http(s) URL. Blocks local files and private networks. */
export function isSafePublicUrl(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_HOST.test(host)) return false;
  if (host.endsWith(".local") || host.endsWith(".internal")) return false;
  const v4 = /^172\.(\d+)\./.exec(host);
  if (v4 !== null) {
    const second = Number(v4[1]);
    if (second >= 16 && second <= 31) return false;
  }
  return true;
}

/** Build the public search URL for a board. `board: "any"` needs a safe custom URL. */
export function boardUrl(board: ScoutBoard, query: string, customUrl = ""): string {
  const q = query.trim().slice(0, 80);
  const slug = encodeURIComponent(q.toLowerCase().replace(/\s+/g, "-"));
  if (board === "internshala") {
    return q.length > 0 ? `https://internshala.com/internships/keyword-${slug}` : "https://internshala.com/internships";
  }
  if (board === "unstop") {
    return `https://unstop.com/jobs${q.length > 0 ? `?search=${encodeURIComponent(q)}` : ""}`;
  }
  if (board === "linkedin") {
    return `https://www.linkedin.com/jobs/search?keywords=${encodeURIComponent(q)}&location=India`;
  }
  if (board === "apna") {
    return `https://apna.co/jobs${q.length > 0 ? `?search=${encodeURIComponent(q)}` : ""}`;
  }
  const raw = customUrl.trim();
  if (!isSafePublicUrl(raw)) throw new Error("Enter a public http(s) page URL. Local and private addresses are blocked.");
  return raw;
}

/** Find an installed Chromium browser. Set SCOUT_BROWSER to use a custom path. */
export function findBrowser(): string {
  const custom = process.env.SCOUT_BROWSER;
  const candidates: string[] = [];
  if (custom !== undefined && custom.trim().length > 0) candidates.push(custom.trim());
  if (process.platform === "win32") {
    candidates.push(
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe"
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium"
    );
  } else {
    candidates.push("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge");
  }
  const found = candidates.find((path) => existsSync(path));
  if (found === undefined) {
    throw new Error("No Edge or Chrome was found for the headless scout. Set SCOUT_BROWSER to the browser path.");
  }
  return found;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = address !== null && typeof address === "object" ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

interface SocketLike {
  addEventListener(type: string, listener: (event: { data: unknown }) => void): void;
  send(data: string): void;
  close(): void;
}

function connect(url: string): Promise<SocketLike> {
  const Ctor = (globalThis as unknown as { WebSocket?: new (target: string) => SocketLike }).WebSocket;
  if (Ctor === undefined) throw new Error("This Node version has no built-in WebSocket. Use Node 22 or newer.");
  return new Promise((resolve, reject) => {
    const socket = new Ctor(url);
    socket.addEventListener("open", () => resolve(socket));
    socket.addEventListener("error", () => reject(new Error("Could not talk to the headless browser.")));
  });
}

function cdpClient(socket: SocketLike) {
  let nextId = 1;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  socket.addEventListener("message", (event) => {
    let message: { id?: number; result?: unknown; error?: { message?: string } };
    try {
      message = JSON.parse(String(event.data)) as typeof message;
    } catch {
      return;
    }
    if (message.id === undefined) return;
    const entry = pending.get(message.id);
    if (entry === undefined) return;
    pending.delete(message.id);
    if (message.error !== undefined) entry.reject(new Error(message.error.message ?? "Browser error."));
    else entry.resolve(message.result);
  });
  const send = (method: string, params: Record<string, unknown> = {}): Promise<unknown> => {
    const id = nextId;
    nextId += 1;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  };
  const evaluate = async (expression: string): Promise<unknown> => {
    const result = (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })) as {
      result?: { value?: unknown };
      exceptionDetails?: { text?: string };
    };
    if (result.exceptionDetails !== undefined) {
      const details = result.exceptionDetails as { text?: string; exception?: { description?: string } };
      throw new Error(details.exception?.description ?? details.text ?? "Page script failed.");
    }
    return result.result?.value;
  };
  return { send, evaluate };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function listTargets(port: number): Promise<Array<{ type?: string; webSocketDebuggerUrl?: string }>> {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`);
  if (!response.ok) throw new Error(`Browser debug port returned ${response.status}.`);
  return (await response.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>;
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function keepPublic(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^https?:\/\//i.test(text)) return "";
  return text.slice(0, 800);
}

/** Clean the raw hits that the page script returned. */
export function normalizeScoutHits(raw: unknown, source: string, query: string): ScoutHit[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const hits: ScoutHit[] = [];
  for (const item of raw) {
    if (item === null || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const title = cleanText(row.title, 160);
    const url = keepPublic(row.url);
    if (title.length < 4 || url.length === 0 || seen.has(url)) continue;
    seen.add(url);
    hits.push({
      title,
      company: cleanText(row.company, 120),
      url,
      source,
      location: cleanText(row.location, 120),
      tags: [],
      date: "",
      snippet: cleanText(row.snippet, 180) || (query.length > 0 ? `Scouted for "${query}"` : "")
    });
    if (hits.length >= 30) break;
  }
  return hits;
}

/* Runs inside the browser page. Returns { title, hits } for the chosen board. */
const PAGE_SCRIPT = `(function (board) {
  function abs(href) { try { return new URL(href, location.href).href; } catch (e) { return ''; } }
  function txt(el) { return el && el.textContent ? el.textContent.replace(/\\s+/g, ' ').trim() : ''; }
  function first(root, sels) {
    for (var i = 0; i < sels.length; i += 1) { var el = root.querySelector(sels[i]); if (el) return el; }
    return null;
  }
  var out = [];
  if (board === 'internshala') {
    Array.prototype.forEach.call(document.querySelectorAll('.individual_internship'), function (card) {
      var a = first(card, ['.job-title-href', '.job-internship-name a', 'a[href*="/internship/detail/"]', 'a[href*="/job/detail/"]']);
      var title = txt(first(card, ['.job-internship-name', '.job-title-href', 'h3', 'h2'])) || txt(a);
      var company = txt(first(card, ['.company-name', '.company_name', '.link_display_like_text']));
      var loc = txt(first(card, ['.location_link', '.locations', '#location_names', '.location span']));
      var snippet = txt(first(card, ['.about_job', '.internship_other_details_container', '.job-description']));
      var url = abs(a ? a.getAttribute('href') : '');
      if (title && url) out.push({ title: title, company: company, url: url, location: loc, snippet: snippet });
    });
  } else if (board === 'linkedin') {
    Array.prototype.forEach.call(document.querySelectorAll('.base-search-card, li .base-card'), function (card) {
      var a = first(card, ['a.base-card__full-link', 'a[href*="/jobs/view/"]']);
      var title = txt(first(card, ['.base-search-card__title', '.sr-only']));
      var company = txt(first(card, ['.base-search-card__subtitle', '.hidden-nested-link']));
      var loc = txt(first(card, ['.job-search-card__location']));
      var url = abs(a ? a.getAttribute('href') : '').split('?')[0];
      if (title && url) out.push({ title: title, company: company, url: url, location: loc, snippet: '' });
    });
  }
  if (out.length === 0) {
    var seen = {};
    var kw = /job|intern|hackathon|competi|career|opening|position|role|opportunit|apply|challenge/i;
    var nav = /^(jobs|internships|hackathons|competitions|login|signup|register|post-a-job|employers?)?$/i;
    function pageText(el) { return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; }
    Array.prototype.forEach.call(document.querySelectorAll('a[href]'), function (a) {
      var href = abs(a.getAttribute('href'));
      if (!href || seen[href] || !/^https?:/i.test(href)) return;
      var u; try { u = new URL(href); } catch (e) { return; }
      var parts = u.pathname.split('/').filter(Boolean);
      if (nav.test(parts.join('/')) || parts.some(function (p) { return /^(auth|login|signup|register)$/i.test(p); })) return;
      if (href.split('#')[0] === location.href.split('#')[0]) return;
      var card = a.closest('li, article, .card, [class*="card"], [class*="job"], [class*="opportunit"], [class*="internship"]') || a;
      var heading = card.querySelector('h1, h2, h3, h4, [class*="title"], [class*="designation"]') || a.querySelector('h1, h2, h3, h4');
      var t = pageText(heading) || pageText(a) || a.getAttribute('aria-label') || a.getAttribute('title') || '';
      if (t.length > 110) return;
      if (t.length < 12) return;
      if (!kw.test(href + ' ' + t + ' ' + String(a.className || ''))) return;
      var sub = pageText(first(card, ['[class*="company"]', '[class*="org"]', '[class*="subtitle"]', '[class*="employer"]'])) || pageText(first(card, ['[class*="location"]', '.meta']));
      seen[href] = 1;
      out.push({ title: t, company: sub, url: href, location: '', snippet: '' });
    });
  }
  return { title: document.title, hits: out.slice(0, 40) };
})`;

export interface ScoutOptions {
  browserPath?: string;
  timeoutMs?: number;
  extraWaitMs?: number;
}

/** Open the board in headless Edge/Chrome and read the visible cards. */
export async function scoutBoard(input: { board: ScoutBoard; query?: string; url?: string }, options: ScoutOptions = {}): Promise<ScoutResult> {
  const board = input.board;
  const query = (input.query ?? "").trim().slice(0, 80);
  const url = boardUrl(board, query, input.url ?? "");
  const label = BOARD_LABEL[board];
  const browserPath = options.browserPath ?? findBrowser();
  const timeoutMs = options.timeoutMs ?? 30000;
  const port = await freePort();
  const profile = mkdtempSync(join(tmpdir(), "od-scout-"));
  let child: ChildProcess | null = null;
  let socket: SocketLike | null = null;
  const started = Date.now();
  const deadline = started + timeoutMs;
  try {
    child = spawn(
      browserPath,
      [
        "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
        "--window-size=1400,1100", "--no-first-run", "--disable-gpu", "--disable-extensions",
        "--disable-background-networking", "--disable-sync", "--no-default-browser-check",
        "--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        "about:blank"
      ],
      { stdio: "ignore" }
    );
    let target: { webSocketDebuggerUrl?: string } | null = null;
    while (Date.now() < deadline) {
      try {
        const targets = await listTargets(port);
        target = targets.find((item) => item.type === "page" && typeof item.webSocketDebuggerUrl === "string") ?? null;
      } catch {
        target = null;
      }
      if (target !== null) break;
      await wait(250);
    }
    if (target === null || target.webSocketDebuggerUrl === undefined) throw new Error("The headless browser did not start in time.");
    socket = await connect(target.webSocketDebuggerUrl);
    const cdp = cdpClient(socket);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Page.navigate", { url });
    let ready = false;
    while (Date.now() < deadline) {
      await wait(300);
      try {
        const state = (await cdp.evaluate("({ ready: document.readyState, href: location.href })")) as { ready?: string; href?: string };
        if (state.ready === "complete" && typeof state.href === "string" && state.href.length > 0) { ready = true; break; }
      } catch {
        // The page is still loading.
      }
    }
    if (!ready) throw new Error("The page did not finish loading in time.");
    await wait(options.extraWaitMs ?? (board === "internshala" ? 800 : 2200));
    const raw = await cdp.evaluate(`${PAGE_SCRIPT}(${JSON.stringify(board)})`);
    const parsed = (raw !== null && typeof raw === "object" ? raw : {}) as { title?: unknown; hits?: unknown };
    const hits = normalizeScoutHits(parsed.hits, `Scout · ${label}`, query);
    const pageTitle = cleanText(parsed.title, 160);
    const note = hits.length > 0
      ? `Read ${hits.length} item(s) from ${label} in ${((Date.now() - started) / 1000).toFixed(1)}s. Check each role before you add it.`
      : `${label} showed no readable job cards for this search. The site may need a login or show results after you scroll. Try another board or paste a page URL.`;
    return { board, url, pageTitle, hits, note };
  } finally {
    try { socket?.close(); } catch { /* ignore */ }
    try { child?.kill(); } catch { /* ignore */ }
    await wait(250);
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* browser may still hold a file on Windows */ }
  }
}
