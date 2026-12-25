// Gmail sending for the hub. Two ways:
// 1. Gmail API with the existing OAuth keys (needs the gmail.send scope).
// 2. Gmail app password: GMAIL_USER + GMAIL_APP_PASSWORD (one 16-letter key).
// Sending only happens when the user clicks a Send button in the hub.
import { connect as tlsConnect } from "node:tls";
import { GmailClient } from "./gmail.ts";

export interface MailInput {
  to: string;
  subject: string;
  body: string;
  from?: string;
}

export interface SmtpTransport {
  write(data: string): void;
  close(): void;
  onData(handler: (chunk: string) => void): void;
  onError(handler: (error: Error) => void): void;
}

function encodeHeader(value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ").trim();
  // Plain ASCII headers stay readable; other text uses RFC 2047 base64 words.
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

/** Build a plain-text RFC 2822 message with CRLF line endings. */
export function buildMimeMessage(input: MailInput): string {
  const body = Buffer.from(input.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
  const headers = [
    `From: ${input.from ?? ""}`.trim(),
    `To: ${input.to.trim()}`,
    `Subject: ${encodeHeader(input.subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "Date: " + new Date().toUTCString()
  ];
  return `${headers.join("\r\n")}\r\n\r\n${body}`;
}

/** Gmail API raw message (base64url). */
export function buildGmailRaw(input: MailInput): string {
  return Buffer.from(buildMimeMessage(input), "utf8").toString("base64url");
}

/** RFC 5321 dot-stuffing before the end-of-data marker. */
export function dotStuff(message: string): string {
  return message.replace(/(^|\r\n)\./g, "$1..");
}

class ReplyReader {
  private buffer = "";
  private lines: string[] = [];
  private replies: Array<{ code: number; text: string }> = [];
  private waiters: Array<(reply: { code: number; text: string }) => void> = [];

  feed(chunk: string): void {
    this.buffer += chunk;
    let index = this.buffer.indexOf("\n");
    while (index >= 0) {
      const line = this.buffer.slice(0, index).replace(/\r$/, "");
      this.buffer = this.buffer.slice(index + 1);
      this.lines.push(line);
      // A final line has a space after the 3-digit code: "250 done".
      if (/^\d{3} /.test(line)) {
        const code = Number(line.slice(0, 3));
        const reply = { code, text: this.lines.join("\n") };
        this.lines = [];
        const waiter = this.waiters.shift();
        if (waiter !== undefined) waiter(reply);
        else this.replies.push(reply);
      }
      index = this.buffer.indexOf("\n");
    }
  }

  next(): Promise<{ code: number; text: string }> {
    const ready = this.replies.shift();
    if (ready !== undefined) return Promise.resolve(ready);
    return new Promise((resolve) => this.waiters.push(resolve));
  }
}

function defaultTransport(): SmtpTransport {
  const socket = tlsConnect({ host: "smtp.gmail.com", port: 465, servername: "smtp.gmail.com" });
  return {
    write: (data) => { socket.write(data); },
    close: () => { socket.end(); },
    onData: (handler) => { socket.on("data", (chunk) => handler(chunk.toString("utf8"))); },
    onError: (handler) => { socket.on("error", handler); }
  };
}

/** Send one plain-text email through smtp.gmail.com:465 with an app password. */
export async function sendGmailSmtp(
  input: MailInput & { user: string; appPassword: string },
  makeTransport: () => SmtpTransport = defaultTransport
): Promise<{ accepted: true; message: string }> {
  const user = input.user.trim();
  const password = input.appPassword.replace(/\s+/g, "");
  const to = input.to.trim();
  if (user.length === 0 || !user.includes("@")) throw new Error("Add your Gmail address in Connections.");
  if (password.length === 0) throw new Error("Add your Gmail app password in Connections.");
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) throw new Error("Add a valid recipient email first.");
  if (input.subject.trim().length === 0) throw new Error("Add an email subject first.");
  const transport = makeTransport();
  const reader = new ReplyReader();
  let failed: Error | null = null;
  transport.onData((chunk) => reader.feed(chunk));
  transport.onError((error) => { failed = error; reader.feed("\r\n"); });
  const expect = async (codes: number[], step: string) => {
    const timer = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`Gmail SMTP timed out at ${step}.`)), 15000));
    const reply = await Promise.race([reader.next(), timer]);
    if (failed !== null) throw failed;
    if (!codes.includes(reply.code)) throw new Error(`Gmail SMTP refused at ${step}: ${reply.text.slice(0, 140)}`);
    return reply;
  };
  try {
    await expect([220], "greeting");
    transport.write("EHLO opportunity-desk\r\n");
    await expect([250], "hello");
    transport.write("AUTH LOGIN\r\n");
    await expect([334], "auth");
    transport.write(`${Buffer.from(user, "utf8").toString("base64")}\r\n`);
    await expect([334], "username");
    transport.write(`${Buffer.from(password, "utf8").toString("base64")}\r\n`);
    const auth = await expect([235], "password").catch((error: unknown) => {
      throw new Error(`Gmail did not accept the app password. Check that 2-Step Verification is on and use a new App Password. (${error instanceof Error ? error.message.slice(0, 80) : ""})`);
    });
    void auth;
    const message = buildMimeMessage({ ...input, from: `<${user}>` });
    transport.write(`MAIL FROM:<${user}>\r\n`);
    await expect([250], "sender");
    transport.write(`RCPT TO:<${to}>\r\n`);
    await expect([250, 251], "recipient");
    transport.write("DATA\r\n");
    await expect([354], "data");
    transport.write(`${dotStuff(message)}\r\n.\r\n`);
    const sent = await expect([250], "send");
    transport.write("QUIT\r\n");
    transport.close();
    return { accepted: true, message: sent.text.replace(/^\d{3}[ -]?/, "").trim() || "Message accepted by Gmail." };
  } finally {
    try { transport.close(); } catch { /* already closed */ }
  }
}

export type SendVia = "gmail-api" | "gmail-smtp";

/** Pick the configured Gmail send path and send one email. */
export async function sendEmail(
  env: NodeJS.ProcessEnv,
  input: MailInput,
  deps: { fetchFn?: (url: string, init?: RequestInit) => Promise<Response>; makeTransport?: () => SmtpTransport } = {}
): Promise<{ via: SendVia; id?: string; message: string }> {
  const to = input.to.trim();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) throw new Error("Add a valid recipient email first.");
  if (input.subject.trim().length === 0) throw new Error("Add an email subject first.");
  if (input.body.trim().length === 0) throw new Error("The email message is empty.");
  const clientId = (env.GMAIL_CLIENT_ID ?? "").trim();
  const clientSecret = (env.GMAIL_CLIENT_SECRET ?? "").trim();
  const refreshToken = (env.GMAIL_REFRESH_TOKEN ?? "").trim();
  const user = (env.GMAIL_USER ?? "").trim();
  const appPassword = (env.GMAIL_APP_PASSWORD ?? "").trim();
  if (clientId.length > 0 && clientSecret.length > 0 && refreshToken.length > 0) {
    const sendFetch = deps.fetchFn;
    const client = new GmailClient({
      settings: { clientId, clientSecret, refreshToken },
      fetchFn: sendFetch === undefined ? undefined : (input, init) => sendFetch(String(input), init)
    });
    const sent = await client.sendMessage({ to, subject: input.subject, body: input.body });
    return { via: "gmail-api", id: sent.id, message: "Email sent through the Gmail API." };
  }
  if (user.length > 0 && appPassword.length > 0) {
    const sent = await sendGmailSmtp({ ...input, user, appPassword }, deps.makeTransport);
    return { via: "gmail-smtp", message: `Email sent from ${user}. ${sent.message}` };
  }
  throw new Error("Add Gmail send keys in Connections: either GMAIL_USER + GMAIL_APP_PASSWORD, or the OAuth trio with a gmail.send scope.");
}
