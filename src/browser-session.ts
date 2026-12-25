// Persistent browser session for login and application form filling.
// The user logs in to a board once in a visible browser window. The same profile
// is reused for auto-fill and auto-submit on that board, on this computer only.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
import { findBrowser, isSafePublicUrl } from "./scout.ts";

export interface BoardLogin {
  name: string;
  loginUrl: string;
  homeUrl: string;
}

export const BOARD_LOGINS: Record<string, BoardLogin> = {
  linkedin: { name: "LinkedIn", loginUrl: "https://www.linkedin.com/login", homeUrl: "https://www.linkedin.com/jobs/" },
  unstop: { name: "Unstop", loginUrl: "https://unstop.com/auth/login", homeUrl: "https://unstop.com/jobs" },
  internshala: { name: "Internshala", loginUrl: "https://internshala.com/login", homeUrl: "https://internshala.com/" },
  apna: { name: "Apna", loginUrl: "https://apna.co/login", homeUrl: "https://apna.co/" }
};

export interface ApplyProfile {
  name: string;
  email: string;
  phone: string;
  location: string;
  skills: string;
  links: string;
  targetRole: string;
  resumeText: string;
}

export interface ApplyInput {
  url: string;
  profile: ApplyProfile;
  roleTitle: string;
  company: string;
  autoSubmit: boolean;
}

export interface ApplyResult {
  needsLogin: boolean;
  loginUrl: string;
  filled: string[];
  unfilled: string[];
  fileInputs: number;
  submitted: boolean;
  note: string;
  finalUrl: string;
}

export interface BrowserOptions {
  browserPath?: string;
  headless?: boolean;
  timeoutMs?: number;
}

interface SocketLike {
  addEventListener(type: string, listener: (event: { data: unknown }) => void): void;
  send(data: string): void;
  close(): void;
}

function connectSocket(url: string): Promise<SocketLike> {
  const Ctor = (globalThis as unknown as { WebSocket?: new (target: string) => SocketLike }).WebSocket;
  if (Ctor === undefined) throw new Error("This Node version has no built-in WebSocket. Use Node 22 or newer.");
  return new Promise((resolve, reject) => {
    const socket = new Ctor(url);
    socket.addEventListener("open", () => resolve(socket));
    socket.addEventListener("error", () => reject(new Error("Could not talk to the browser window.")));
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
      exceptionDetails?: { text?: string; exception?: { description?: string } };
    };
    if (result.exceptionDetails !== undefined) {
      const details = result.exceptionDetails;
      throw new Error(details.exception?.description ?? details.text ?? "Page script failed.");
    }
    return result.result?.value;
  };
  return { send, evaluate };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

function splitName(name: string): [string, string] {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return ["", ""];
  return [parts[0] ?? "", parts.slice(1).join(" ")];
}

function pickLink(links: string, word: string): string {
  const pieces = links.split(/[\s,;]+/).map((p) => p.trim()).filter(Boolean);
  return pieces.find((p) => p.toLowerCase().includes(word)) ?? "";
}

/** Compose the short cover note used for "why do you want this role" boxes. */
export function coverNote(profile: ApplyProfile, roleTitle: string, company: string): string {
  const hello = profile.name.trim().length > 0 ? `Hello, I am ${profile.name.trim()}.` : "Hello,";
  const role = roleTitle.trim().length > 0 ? `I am applying for the ${roleTitle.trim()} role${company.trim().length > 0 ? ` at ${company.trim()}` : ""}.` : "I am interested in this role.";
  const skills = profile.skills.trim().length > 0 ? ` Skills: ${profile.skills.trim()}.` : "";
  const links = profile.links.trim().length > 0 ? ` Links: ${profile.links.trim()}.` : "";
  const resume = profile.resumeText.trim().length > 0 ? `\n\n${profile.resumeText.trim()}` : "";
  return `${hello} ${role}${skills}${links}${resume}`.trim().slice(0, 2500);
}

/**
 * Pick the profile value for one form field from its label, name, placeholder or id.
 * Returns null when the field is not a profile field we fill.
 */
export function profileValueFor(hint: string, kind: "text" | "textarea", profile: ApplyProfile, roleTitle = "", company = ""): string | null {
  const h = hint.toLowerCase();
  const has = (...words: string[]): boolean => words.some((word) => h.includes(word));
  if (kind === "textarea") {
    if (has("question", "query", "ask us", "message to recruiter") && !has("cover", "why", "yourself", "note")) return null;
    return coverNote(profile, roleTitle, company);
  }
  if (has("email", "e-mail")) return profile.email || null;
  if (has("phone", "mobile", "contact number", "whatsapp", "contact no")) return profile.phone || null;
  if (has("first name", "firstname", "given name")) return splitName(profile.name)[0] || null;
  if (has("last name", "lastname", "surname", "family name")) return splitName(profile.name)[1] || null;
  if (has("linkedin")) return pickLink(profile.links, "linkedin") || profile.links || null;
  if (has("github")) return pickLink(profile.links, "github") || profile.links || null;
  if (has("portfolio", "website", "personal site", "link")) return profile.links || null;
  if (has("location", "current city", "city", "address")) return profile.location || null;
  if (has("designation", "target role", "current role", "job title", "role you")) return profile.targetRole || null;
  if (has("skill")) return profile.skills || null;
  if (has("cover letter", "why do you", "why should", "about yourself", "about you", "tell us", "your summary", "note to")) {
    return coverNote(profile, roleTitle, company);
  }
  if (has("name") && !has("company", "college", "school", "university", "user", "referral", "recruiter", "father", "mother")) return profile.name || null;
  return null;
}

/* Runs in the open browser tab. Fills empty fields and reports labels only. */
export const FILL_SCRIPT = `(function (data) {
  function norm(s) { return (s || '').replace(/\\s+/g, ' ').trim(); }
  function labelOf(el) {
    var bits = [];
    if (el.labels && el.labels.length) { for (var i = 0; i < el.labels.length; i += 1) bits.push(el.labels[i].textContent || ''); }
    bits.push(el.getAttribute('aria-label') || '', el.getAttribute('placeholder') || '', el.getAttribute('name') || '', el.getAttribute('id') || '', el.getAttribute('autocomplete') || '');
    var p = el.closest('label, .field, .form-group, [class*="field"], [class*="question"]');
    if (p) { var lab = p.querySelector('label, legend, h4, h3, [class*="label"], [class*="question"]'); if (lab && lab !== el) bits.push(lab.textContent || ''); }
    return bits.join(' ').toLowerCase();
  }
  function visible(el) { return !!(el && el.offsetParent !== null && !el.disabled && !el.readOnly); }
  function setVal(el, value) {
    var proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    var setter = Object.getOwnPropertyDescriptor(proto, 'value');
    el.focus();
    if (setter && setter.set) setter.set.call(el, value); else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }
  var p = data.profile;
  var links = (p.links || '').split(/[\\s,;]+/).filter(Boolean);
  function linkFor(word) { for (var i = 0; i < links.length; i += 1) { if (links[i].toLowerCase().indexOf(word) >= 0) return links[i]; } return ''; }
  var nameParts = norm(p.name).split(' ').filter(Boolean);
  function cover() {
    var hello = p.name ? 'Hello, I am ' + norm(p.name) + '.' : 'Hello,';
    var role = data.roleTitle ? 'I am applying for the ' + data.roleTitle + ' role' + (data.company ? ' at ' + data.company : '') + '.' : 'I am interested in this role.';
    var out = hello + ' ' + role + (p.skills ? ' Skills: ' + p.skills + '.' : '') + (p.links ? ' Links: ' + p.links + '.' : '');
    if (p.resumeText) out += '\\n\\n' + p.resumeText;
    return out.trim().slice(0, 2500);
  }
  function match(hint, kind) {
    var h = hint;
    function has() { for (var i = 0; i < arguments.length; i += 1) { if (h.indexOf(arguments[i]) >= 0) return true; } return false; }
    if (kind === 'textarea') {
      if (has('question', 'query', 'ask us', 'message to recruiter') && !has('cover', 'why', 'yourself', 'note')) return '';
      return cover();
    }
    if (has('email', 'e-mail')) return p.email;
    if (has('phone', 'mobile', 'contact number', 'whatsapp', 'contact no')) return p.phone;
    if (has('first name', 'firstname', 'given name')) return nameParts[0] || '';
    if (has('last name', 'lastname', 'surname', 'family name')) return nameParts.slice(1).join(' ');
    if (has('linkedin')) return linkFor('linkedin') || p.links;
    if (has('github')) return linkFor('github') || p.links;
    if (has('portfolio', 'website', 'personal site', 'link')) return p.links;
    if (has('location', 'current city', 'city', 'address')) return p.location;
    if (has('designation', 'target role', 'current role', 'job title', 'role you')) return p.targetRole;
    if (has('skill')) return p.skills;
    if (has('cover letter', 'why do you', 'why should', 'about yourself', 'about you', 'tell us', 'your summary', 'note to')) return cover();
    if (has('name') && !has('company', 'college', 'school', 'university', 'user', 'referral', 'recruiter', 'father', 'mother')) return norm(p.name);
    return '';
  }
  var filled = [];
  var unfilled = [];
  var fileInputs = 0;
  var fields = document.querySelectorAll('input, textarea');
  for (var i = 0; i < fields.length && i < 120; i += 1) {
    var el = fields[i];
    var type = (el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'file') { if (visible(el) && el.closest('form')) fileInputs += 1; continue; }
    if (type === 'hidden' || type === 'password' || type === 'submit' || type === 'button' || type === 'checkbox' || type === 'radio' || type === 'search' || type === 'date' || type === 'number') continue;
    if (!visible(el)) continue;
    if (typeof el.value === 'string' && el.value.trim().length > 0) continue;
    var kind = el.tagName === 'TEXTAREA' ? 'textarea' : 'text';
    var hint = labelOf(el);
    var value = match(hint, kind);
    if (value) {
      setVal(el, value);
      filled.push(norm(hint).slice(0, 60) || ('field ' + i));
    } else {
      unfilled.push((norm(hint).slice(0, 60) || ('field ' + i)));
    }
  }
  function hasCaptcha() {
    var c = document.querySelector('iframe[src*="captcha"], [id*="captcha"], [class*="captcha"], [id*="Captcha"]');
    return !!(c && c.getBoundingClientRect().width > 0);
  }
  var submit = null;
  if (data.autoSubmit) {
    var buttons = document.querySelectorAll('button, input[type=submit], input[type=button], a[role=button]');
    for (var b = 0; b < buttons.length; b += 1) {
      var btn = buttons[b];
      if (!visible(btn)) continue;
      var text = norm(btn.textContent || btn.value || btn.getAttribute('aria-label') || '').toLowerCase();
      if (text.length === 0 || text.length > 50) continue;
      if (/login|log in|sign in|sign up|register|google|facebook|linkedin|save|draft|cancel|back|upload/.test(text)) continue;
      if (/submit|apply now|apply for|send application|complete application|^apply$|send message|send$/.test(text)) { submit = btn; break; }
    }
  }
  var captcha = hasCaptcha();
  var clicked = false;
  if (submit && !captcha) { submit.click(); clicked = true; }
  return {
    filled: filled,
    unfilled: unfilled.slice(0, 10),
    fileInputs: fileInputs,
    captcha: captcha,
    hasSubmit: !!submit,
    clicked: clicked
  };
})(__DATA__)`;

/** One persistent browser window with its own profile folder. */
export class SessionBrowser {
  private child: ChildProcess | null = null;
  private port = 0;
  private running = false;
  private readonly profileDir: string;
  private readonly options: BrowserOptions;

  constructor(profileDir: string, options: BrowserOptions = {}) {
    this.profileDir = profileDir;
    this.options = options;
  }

  isRunning(): boolean {
    return this.running;
  }

  private async alive(): Promise<boolean> {
    if (this.port === 0) return false;
    try {
      const res = await fetch(`http://127.0.0.1:${this.port}/json/version`, { signal: AbortSignal.timeout(1000) });
      return res.ok;
    } catch {
      return false;
    }
  }

  status(): { running: boolean; profileDir: string; note: string } {
    return {
      running: this.isRunning(),
      profileDir: this.profileDir,
      note: this.isRunning()
        ? "Login browser is open. Log in on each board once; the profile stays saved."
        : "Login browser is closed. It opens when you click a login or auto-apply button."
    };
  }

  private async ensureStarted(): Promise<void> {
    if (await this.alive()) { this.running = true; return; }
    mkdirSync(this.profileDir, { recursive: true });
    const browserPath = this.options.browserPath ?? findBrowser();
    const headless = this.options.headless ?? process.env.HUB_BROWSER_HEADLESS === "1";
    const port = await freePort();
    const args = [
      `--remote-debugging-port=${port}`, `--user-data-dir=${this.profileDir}`,
      "--no-first-run", "--no-default-browser-check", "--disable-features=msEdgeFirstRunExperience",
      "--hide-crash-restore-bubble", "--window-size=1280,900", "about:blank"
    ];
    if (headless) args.unshift("--headless=new");
    this.child = spawn(browserPath, args, { stdio: "ignore" });
    this.port = port;
    const deadline = Date.now() + (this.options.timeoutMs ?? 20000);
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`);
        if (res.ok) { this.running = true; return; }
      } catch {
        // The browser is still starting.
      }
      await wait(250);
    }
    this.running = false;
    throw new Error("The login browser did not start. Check that Edge or Chrome is installed.");
  }

  /** Open a new tab in the persistent window and wait for it to load. */
  private async openTab(url: string, waitMs = 1500): Promise<ReturnType<typeof cdpClient>> {
    await this.ensureStarted();
    const deadline = Date.now() + (this.options.timeoutMs ?? 20000);
    let target: { webSocketDebuggerUrl?: string } | null = null;
    while (Date.now() < deadline) {
      try {
        const listed = await fetch(`http://127.0.0.1:${this.port}/json/list`);
        if (listed.ok) {
          const pages = (await listed.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>;
          target = pages.find((item) => item.type === "page" && typeof item.webSocketDebuggerUrl === "string") ?? null;
        }
      } catch {
        target = null;
      }
      if (target !== null) break;
      await wait(250);
    }
    if (target === null || target.webSocketDebuggerUrl === undefined) throw new Error("Could not open a browser tab.");
    const socket = await connectSocket(target.webSocketDebuggerUrl);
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
        // Still loading.
      }
    }
    if (!ready) throw new Error("The page did not finish loading in time.");
    await wait(waitMs);
    return cdp;
  }

  /** Open a board login page in the visible window. The tab stays open for the user. */
  async openLogin(board: string): Promise<{ board: string; name: string; loginUrl: string; note: string }> {
    const entry = BOARD_LOGINS[board];
    if (entry === undefined) throw new Error("Pick a board: linkedin, unstop, internshala or apna.");
    const cdp = await this.openTab(entry.loginUrl, 800);
    (cdp as unknown as { close?: () => void }).close?.();
    return {
      board,
      name: entry.name,
      loginUrl: entry.loginUrl,
      note: `A browser window opened on the ${entry.name} login page. Log in there, then come back and run auto-apply. Your login stays saved in the hub profile.`
    };
  }

  async openUrl(url: string): Promise<{ url: string; note: string }> {
    if (!isSafePublicUrl(url)) throw new Error("Only public http(s) links can open in the login browser.");
    const cdp = await this.openTab(url, 500);
    return { url, note: "Opened in the login browser window." };
  }

  /** Fill the application form on a job page. Submit only when autoSubmit is true. */
  async apply(input: ApplyInput): Promise<ApplyResult> {
    if (!isSafePublicUrl(input.url)) throw new Error("This role has no public http(s) link to open.");
    const cdp = await this.openTab(input.url, 2200);
    const empty: ApplyResult = { needsLogin: false, loginUrl: "", filled: [], unfilled: [], fileInputs: 0, submitted: false, note: "", finalUrl: input.url };
    const page = (await cdp.evaluate(
      "({ url: location.href, title: document.title, password: !!document.querySelector('input[type=password]'), text: (document.body ? document.body.innerText : '').slice(0, 600) })"
    )) as { url?: string; title?: string; password?: boolean; text?: string };
    const finalUrl = typeof page.url === "string" ? page.url : input.url;
    empty.finalUrl = finalUrl;
    const loginWall = page.password === true
      || /(^|\.)\/(login|auth|signin|sign-in|checkpoint|uas\/login)/i.test(new URL(finalUrl).pathname)
      || /authwall|login/i.test(finalUrl) && (page.text ?? "").toLowerCase().includes("sign in");
    if (loginWall) {
      const board = Object.keys(BOARD_LOGINS).find((key) => finalUrl.includes(new URL(BOARD_LOGINS[key]?.homeUrl ?? "https://x").hostname)) ?? "";
      const loginUrl = BOARD_LOGINS[board]?.loginUrl ?? finalUrl;
      empty.needsLogin = true;
      empty.loginUrl = loginUrl;
      empty.note = `This page asks for a login. Log in on ${BOARD_LOGINS[board]?.name ?? "the site"} in the browser window that opened, then run auto-apply again. The hub never asks for or stores your password.`;
      return empty;
    }
    const data = { profile: input.profile, roleTitle: input.roleTitle, company: input.company, autoSubmit: input.autoSubmit };
    const raw = await cdp.evaluate(FILL_SCRIPT.replace("__DATA__", JSON.stringify(data)));
    const filledResult = (raw !== null && typeof raw === "object" ? raw : {}) as {
      filled?: unknown; unfilled?: unknown; fileInputs?: unknown; captcha?: unknown; hasSubmit?: unknown; clicked?: unknown;
    };
    const list = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
    const result: ApplyResult = {
      needsLogin: false,
      loginUrl: "",
      filled: list(filledResult.filled),
      unfilled: list(filledResult.unfilled),
      fileInputs: typeof filledResult.fileInputs === "number" ? filledResult.fileInputs : 0,
      submitted: false,
      note: "",
      finalUrl
    };
    if (filledResult.captcha === true) {
      result.note = `Filled ${result.filled.length} field(s). A captcha is on the page, so the hub did not submit. Finish the captcha and submit in the open browser window.`;
      return result;
    }
    if (input.autoSubmit !== true) {
      result.note = `Filled ${result.filled.length} field(s) in the open browser window. Review the form and click submit yourself.`;
      return result;
    }
    if (filledResult.clicked === true) {
      await wait(2500);
      const after = (await cdp.evaluate("({ url: location.href, text: (document.body ? document.body.innerText : '').slice(0, 300) })")) as { url?: string; text?: string };
      result.submitted = true;
      result.finalUrl = typeof after.url === "string" ? after.url : finalUrl;
      result.note = `Filled ${result.filled.length} field(s) and clicked the submit button. Check the open browser window to confirm the board accepted it.${result.fileInputs > 0 ? " The form asked for a file; attach your resume if it was not filled." : ""}`;
      return result;
    }
    result.note = `Filled ${result.filled.length} field(s), but no clear submit button was found. Check the open browser window and submit yourself.${result.unfilled.length > 0 ? ` Left empty: ${result.unfilled.slice(0, 4).join(", ")}.` : ""}`;
    return result;
  }

  /** Ask the browser to close through DevTools; fall back to killing the process. */
  async close(): Promise<void> {
    if (this.port !== 0) {
      try {
        const info = (await (await fetch(`http://127.0.0.1:${this.port}/json/version`, { signal: AbortSignal.timeout(1500) })).json()) as { webSocketDebuggerUrl?: string };
        if (typeof info.webSocketDebuggerUrl === "string") {
          const socket = await connectSocket(info.webSocketDebuggerUrl);
          socket.send(JSON.stringify({ id: 1, method: "Browser.close" }));
          await wait(300);
          try { socket.close(); } catch { /* closed by browser */ }
        }
      } catch {
        // No debug port; try the process.
      }
    }
    try { this.child?.kill(); } catch { /* already gone */ }
    this.child = null;
    this.port = 0;
    this.running = false;
  }
}

/** Small helper for tests and the office: short board name from a login key. */
export function boardName(board: string): string {
  return BOARD_LOGINS[board]?.name ?? board;
}
