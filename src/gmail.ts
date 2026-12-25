import type { GmailSettings } from "./config.ts";
import { truncate } from "./rules.ts";
import type { EmailMessage } from "./types.ts";

export interface GmailPayloadPart {
  mimeType?: string;
  filename?: string;
  headers?: Array<{ name?: string; value?: string }>;
  body?: { data?: string };
  parts?: GmailPayloadPart[];
}

export interface GmailApiMessage {
  id?: string;
  threadId?: string;
  internalDate?: string;
  payload?: GmailPayloadPart;
}

type FetchLike = typeof fetch;

function decodeBase64Url(data: string): string {
  try {
    return Buffer.from(data, "base64url").toString("utf8");
  } catch {
    return "";
  }
}

function headerValue(part: GmailPayloadPart | undefined, name: string): string {
  if (part?.headers === undefined) return "";
  const match = part.headers.find((header) => header.name?.toLowerCase() === name.toLowerCase());
  return match?.value ?? "";
}

function stripHtml(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function collectBody(part: GmailPayloadPart | undefined, mime: "text/plain" | "text/html"): string[] {
  if (part === undefined) return [];
  if (part.filename !== undefined && part.filename.length > 0) return [];
  const own: string[] = [];
  if (part.mimeType === mime && part.body?.data !== undefined) {
    const decoded = decodeBase64Url(part.body.data);
    own.push(mime === "text/html" ? stripHtml(decoded) : decoded);
  }
  const children = (part.parts ?? []).flatMap((child) => collectBody(child, mime));
  return [...own, ...children];
}

export function parseGmailMessage(message: GmailApiMessage): EmailMessage | null {
  if (typeof message.id !== "string" || message.id.length === 0) return null;
  const plain = collectBody(message.payload, "text/plain").join("\n").trim();
  const html = collectBody(message.payload, "text/html").join("\n").trim();
  const body = truncate(plain.length > 0 ? plain : html, 20_000);
  const dateHeader = headerValue(message.payload, "Date");
  const headerMs = Date.parse(dateHeader);
  const internalMs = message.internalDate === undefined ? Number.NaN : Number(message.internalDate);
  let receivedAt = new Date(0);
  if (Number.isFinite(internalMs)) receivedAt = new Date(internalMs);
  else if (!Number.isNaN(headerMs)) receivedAt = new Date(headerMs);
  return {
    id: message.id,
    threadId: message.threadId ?? message.id,
    from: headerValue(message.payload, "From") || "unknown sender",
    to: headerValue(message.payload, "To"),
    subject: headerValue(message.payload, "Subject") || "(no subject)",
    body,
    receivedAt: receivedAt.toISOString(),
    source: "gmail"
  };
}

function singleLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function buildReplyRawMessage(input: { to: string; subject: string; body: string }): string {
  const to = singleLine(input.to);
  const subject = singleLine(input.subject);
  const raw = [
    `To: ${to}`,
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    input.body
  ].join("\r\n");
  return Buffer.from(raw, "utf8").toString("base64url");
}

export interface GmailClientOptions {
  settings: GmailSettings;
  fetchFn?: FetchLike;
}

/**
 * Minimal Gmail REST client. It reads mail and creates drafts.
 * The desk flow never sends; only the hub's explicit Send button calls sendMessage.
 */
export class GmailClient {
  readonly name = "gmail";
  private readonly settings: GmailSettings;
  private readonly fetchFn: FetchLike;
  private accessToken: string | null = null;
  private tokenExpiresAt = 0;

  constructor(options: GmailClientOptions) {
    this.settings = options.settings;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private async getAccessToken(): Promise<string> {
    const nowMs = Date.now();
    if (this.accessToken !== null && nowMs < this.tokenExpiresAt - 60_000) return this.accessToken;
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: this.settings.clientId,
      client_secret: this.settings.clientSecret,
      refresh_token: this.settings.refreshToken
    });
    const response = await this.fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) throw new Error(`Gmail token refresh failed with status ${response.status}`);
    const parsed = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof parsed.access_token !== "string") throw new Error("Gmail token response has no access token");
    const expiresIn = typeof parsed.expires_in === "number" ? parsed.expires_in : 3600;
    this.accessToken = parsed.access_token;
    this.tokenExpiresAt = nowMs + expiresIn * 1000;
    return this.accessToken;
  }

  private async apiGet(path: string): Promise<unknown> {
    const token = await this.getAccessToken();
    const response = await this.fetchFn(`https://gmail.googleapis.com/gmail/v1/${path}`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) throw new Error(`Gmail API failed with status ${response.status}`);
    return response.json();
  }

  async listNewEmails(options: { query?: string; maxResults?: number } = {}): Promise<EmailMessage[]> {
    const query = options.query ?? "is:unread -from:me newer_than:2d";
    const maxResults = Math.min(Math.max(options.maxResults ?? 20, 1), 50);
    const listPath = `users/me/messages?q=${encodeURIComponent(query)}&maxResults=${maxResults}`;
    const list = (await this.apiGet(listPath)) as { messages?: Array<{ id?: string }> };
    const emails: EmailMessage[] = [];
    for (const item of list.messages ?? []) {
      if (typeof item.id !== "string") continue;
      const message = (await this.apiGet(`users/me/messages/${encodeURIComponent(item.id)}?format=full`)) as GmailApiMessage;
      const parsed = parseGmailMessage(message);
      if (parsed !== null) emails.push(parsed);
    }
    return emails;
  }

  /** Creates a Gmail draft. Never sends. */
  async createReplyDraft(input: { threadId: string; to: string; subject: string; body: string }): Promise<{ id: string }> {
    const token = await this.getAccessToken();
    const raw = buildReplyRawMessage({ to: input.to, subject: input.subject, body: input.body });
    const response = await this.fetchFn("https://gmail.googleapis.com/gmail/v1/users/me/drafts", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ message: { threadId: input.threadId, raw } }),
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) throw new Error(`Gmail draft creation failed with status ${response.status}`);
    const parsed = (await response.json()) as { id?: unknown };
    if (typeof parsed.id !== "string") throw new Error("Gmail draft response has no id");
    return { id: parsed.id };
  }

  /** Sends an email through the Gmail API. Needs the gmail.send scope on the token. */
  async sendMessage(input: { to: string; subject: string; body: string }): Promise<{ id: string }> {
    const token = await this.getAccessToken();
    const to = input.to.trim().replace(/[\r\n]+/g, "");
    const subject = input.subject.replace(/[\r\n]+/g, " ").trim();
    const encodedSubject = /^[\x20-\x7e]*$/.test(subject)
      ? subject
      : `=?UTF-8?B?${Buffer.from(subject, "utf8").toString("base64")}?=`;
    const mime = [
      `To: ${to}`,
      `Subject: ${encodedSubject}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      Buffer.from(input.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n")
    ].join("\r\n");
    const raw = Buffer.from(mime, "utf8").toString("base64url");
    const response = await this.fetchFn("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) {
      const hint = response.status === 403 ? " Add the gmail.send scope to your Gmail refresh token to allow sending." : "";
      throw new Error(`Gmail send failed with status ${response.status}.${hint}`);
    }
    const parsed = (await response.json()) as { id?: unknown };
    return { id: typeof parsed.id === "string" ? parsed.id : "sent" };
  }
}
