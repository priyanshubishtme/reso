// Local API key settings and GitHub issue helper for Opportunity Desk.
// The site can save keys into .env on this computer. Secret values are never sent back
// to the browser; the site only shows whether a key is set.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export interface ConnectionField {
  key: string;
  label: string;
  group: "gmail" | "telegram" | "github" | "research" | "model";
  secret: boolean;
  hint: string;
}

export const CONNECTION_FIELDS: ConnectionField[] = [
  { key: "GMAIL_CLIENT_ID", label: "Gmail client id", group: "gmail", secret: true, hint: "Google Cloud OAuth client (desktop app)." },
  { key: "GMAIL_CLIENT_SECRET", label: "Gmail client secret", group: "gmail", secret: true, hint: "Google Cloud OAuth client secret." },
  { key: "GMAIL_REFRESH_TOKEN", label: "Gmail refresh token", group: "gmail", secret: true, hint: "Scope: gmail.readonly + gmail.compose for drafts, plus gmail.send if you want the Send button." },
  { key: "GMAIL_USER", label: "Gmail address (sending)", group: "gmail", secret: false, hint: "Your full Gmail address for sending, e.g. you@gmail.com." },
  { key: "GMAIL_APP_PASSWORD", label: "Gmail app password (sending)", group: "gmail", secret: true, hint: "One key for sending: 16-letter App Password from Google Account → Security → App passwords (needs 2-Step Verification)." },
  { key: "TELEGRAM_BOT_TOKEN", label: "Telegram bot token", group: "telegram", secret: true, hint: "Create a bot with @BotFather." },
  { key: "TELEGRAM_CHAT_ID", label: "Telegram chat id", group: "telegram", secret: false, hint: "Only this chat may approve drafts." },
  { key: "GITHUB_TOKEN", label: "GitHub token", group: "github", secret: true, hint: "Fine-grained token with Issues: read and write on the repo you choose." },
  { key: "GITHUB_REPO", label: "GitHub repo", group: "github", secret: false, hint: "owner/name, for example priyanshubishtme/reso." },
  { key: "TAVILY_API_KEY", label: "Tavily API key", group: "research", secret: true, hint: "Web research for Rex. Optional; DuckDuckGo works without it." },
      { key: "OMEGA_MODEL", label: "Model (Omega provider:model)", group: "model", secret: false, hint: "Example: openai:gpt-4.1-mini. Leave empty for the offline rule model. Pick the provider that matches the key you save below." },
  { key: "OPENAI_API_KEY", label: "OpenAI API key", group: "model", secret: true, hint: "Only if OMEGA_MODEL uses an OpenAI model." },
  { key: "ANTHROPIC_API_KEY", label: "Anthropic API key", group: "model", secret: true, hint: "Only if OMEGA_MODEL uses a Claude model." },
  { key: "GEMINI_API_KEY", label: "Gemini API key", group: "model", secret: true, hint: "Only if OMEGA_MODEL uses a Gemini model." }
];

const FIELD_BY_KEY = new Map(CONNECTION_FIELDS.map((field) => [field.key, field] as const));
const ENV_LINE = /^\s*([A-Z][A-Z0-9_]*)=(.*)$/;

export interface ConnectionStatus {
  key: string;
  label: string;
  group: ConnectionField["group"];
  secret: boolean;
  hint: string;
  set: boolean;
}

/** Key names and whether each is set. Never includes values. */
export function connectionStatus(env: NodeJS.ProcessEnv = process.env): ConnectionStatus[] {
  return CONNECTION_FIELDS.map((field) => {
    const current = env[field.key];
    return {
      ...field,
      set: typeof current === "string" && current.trim().length > 0
    };
  });
}

function cleanValue(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length > 4000) return null;
  if (/[\r\n]/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Save allowed keys into <cwd>/.env, keep comments and other lines, and update
 * process.env so the running server sees the change at once.
 */
export function applyConnectionUpdates(
  cwd: string,
  updates: Record<string, unknown>,
  env: NodeJS.ProcessEnv = process.env
): { updated: string[]; received: number } {
  const envPath = resolve(cwd, ".env");
  const lines = existsSync(envPath) ? readFileSync(envPath, "utf8").split(/\r?\n/) : [];
  const updated: string[] = [];
  let received = 0;

  for (const [key, raw] of Object.entries(updates)) {
    if (!FIELD_BY_KEY.has(key)) continue;
    const value = cleanValue(raw);
    if (value === null) continue;
    received += 1;
    let found = false;
    for (let i = 0; i < lines.length; i += 1) {
      const match = ENV_LINE.exec(lines[i] ?? "");
      if (match !== null && match[1] === key) {
        lines[i] = value.length > 0 ? `${key}=${value}` : `# ${key}=`;
        found = true;
        break;
      }
    }
    if (!found && value.length > 0) lines.push(`${key}=${value}`);
    if (value.length > 0) env[key] = value;
    else delete env[key];
    updated.push(key);
  }

  const text = `${lines.join("\n").replace(/\n{3,}$/, "\n")}\n`;
  const tempPath = `${envPath}.${process.pid}.tmp`;
  writeFileSync(tempPath, text, { encoding: "utf8", mode: 0o600 });
  renameSync(tempPath, envPath);
  return { updated, received };
}

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

async function readDetail(res: Response): Promise<string> {
  const data = (await res.json().catch(() => null)) as { message?: unknown; description?: unknown; error?: { message?: unknown } } | null;
  if (data === null) return "";
  const message = data.error?.message ?? data.message ?? data.description ?? "";
  return typeof message === "string" ? message.slice(0, 160) : "";
}

/** Test one saved connection with a small read-only call. */
export async function testConnection(key: string, env: NodeJS.ProcessEnv = process.env, fetchFn: FetchFn = fetch): Promise<{ ok: boolean; message: string }> {
  const value = (env[key] ?? "").trim();
  if (value.length === 0) return { ok: false, message: `${key} is not set.` };
  try {
    if (key === "GITHUB_TOKEN") {
      const res = await fetchFn("https://api.github.com/user", {
        headers: { Authorization: `Bearer ${value}`, Accept: "application/vnd.github+json", "User-Agent": "OpportunityDesk/0.1", "X-GitHub-Api-Version": "2022-11-28" }
      });
      if (!res.ok) return { ok: false, message: `GitHub said no (HTTP ${res.status}). ${await readDetail(res)}` };
      const user = (await res.json()) as { login?: string };
      return { ok: true, message: `GitHub token works for @${user.login ?? "user"}.` };
    }
    if (key === "GITHUB_REPO") {
      const res = await fetchFn(`https://api.github.com/repos/${value}`, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "OpportunityDesk/0.1", "X-GitHub-Api-Version": "2022-11-28" }
      });
      if (!res.ok) return { ok: false, message: `Repo not found or not public (HTTP ${res.status}).` };
      const repo = (await res.json()) as { full_name?: string };
      return { ok: true, message: `Repo ${repo.full_name ?? value} exists.` };
    }
    if (key === "TELEGRAM_BOT_TOKEN") {
      const res = await fetchFn(`https://api.telegram.org/bot${value}/getMe`);
      if (!res.ok) return { ok: false, message: `Telegram said no (HTTP ${res.status}).` };
      const data = (await res.json()) as { ok?: boolean; result?: { username?: string } };
      return data.ok === true
        ? { ok: true, message: `Telegram bot @${data.result?.username ?? "bot"} is alive.` }
        : { ok: false, message: "Telegram did not accept this token." };
    }
    if (key === "GMAIL_CLIENT_ID" || key === "GMAIL_CLIENT_SECRET" || key === "GMAIL_REFRESH_TOKEN") {
      const id = (env.GMAIL_CLIENT_ID ?? "").trim();
      const secret = (env.GMAIL_CLIENT_SECRET ?? "").trim();
      const refresh = (env.GMAIL_REFRESH_TOKEN ?? "").trim();
      if (id.length === 0 || secret.length === 0 || refresh.length === 0) return { ok: false, message: "Add all three Gmail keys first." };
      const res = await fetchFn("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: refresh, grant_type: "refresh_token" }).toString()
      });
      if (!res.ok) return { ok: false, message: `Google said no (HTTP ${res.status}). ${await readDetail(res)}` };
      return { ok: true, message: "Gmail keys work. Read + draft only." };
    }
    return { ok: true, message: `${key} is saved. This key has no live test here.` };
  } catch (error) {
    return { ok: false, message: `Test failed: ${error instanceof Error ? error.message.slice(0, 120) : "network error"}` };
  }
}

/** Create one GitHub issue. Needs a token with Issues: read and write. */
export async function createGitHubIssue(
  input: { token: string; repo: string; title: string; body?: string },
  fetchFn: FetchFn = fetch
): Promise<{ number: number; url: string }> {
  if (input.token.trim().length === 0) throw new Error("Add a GitHub token in Connections first.");
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input.repo.trim())) throw new Error("Repo must look like owner/name.");
  const title = input.title.trim().slice(0, 200);
  if (title.length === 0) throw new Error("Add an issue title.");
  const res = await fetchFn(`https://api.github.com/repos/${input.repo.trim()}/issues`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.token.trim()}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "OpportunityDesk/0.1",
      "X-GitHub-Api-Version": "2022-11-28"
    },
    body: JSON.stringify({ title, body: (input.body ?? "").slice(0, 20000) })
  });
  if (!res.ok) throw new Error(`GitHub returned HTTP ${res.status}. ${await readDetail(res)}`);
  const data = (await res.json()) as { number?: number; html_url?: string };
  if (typeof data.number !== "number" || typeof data.html_url !== "string") throw new Error("GitHub did not return the new issue.");
  return { number: data.number, url: data.html_url };
}
