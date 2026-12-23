import test from "node:test";
import assert from "node:assert/strict";
import { GmailClient, buildReplyRawMessage, parseGmailMessage, type GmailApiMessage } from "../src/gmail.ts";

function b64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64url");
}

const MESSAGE: GmailApiMessage = {
  id: "m1",
  threadId: "t1",
  internalDate: "1766556000000",
  payload: {
    mimeType: "multipart/alternative",
    headers: [
      { name: "From", value: "Unstop Notifications <notifications@unstop.example>" },
      { name: "To", value: "student@example.com" },
      { name: "Subject", value: "Unstop | National AI Hackathon 2027" },
      { name: "Date", value: "Thu, 24 Dec 2026 06:00:00 +0000" }
    ],
    parts: [
      { mimeType: "text/plain", body: { data: b64("Plain body about the hackathon") } },
      { mimeType: "text/html", body: { data: b64("<p>HTML body</p>") } }
    ]
  }
};

test("gmail message parser prefers plain text and reads headers", () => {
  const email = parseGmailMessage(MESSAGE);
  assert.ok(email);
  assert.equal(email.id, "m1");
  assert.equal(email.threadId, "t1");
  assert.equal(email.subject, "Unstop | National AI Hackathon 2027");
  assert.match(email.from, /notifications@unstop\.example/);
  assert.equal(email.body, "Plain body about the hackathon");
  assert.equal(email.source, "gmail");
  assert.equal(email.receivedAt, new Date(1766556000000).toISOString());
});

test("gmail message parser falls back to stripped HTML and rejects missing ids", () => {
  const htmlOnly: GmailApiMessage = {
    id: "m2",
    threadId: "t2",
    payload: {
      mimeType: "text/html",
      headers: [{ name: "Subject", value: "HTML mail" }],
      body: { data: b64("<p>Hello <b>there</b></p><script>evil()</script>") }
    }
  };
  const email = parseGmailMessage(htmlOnly);
  assert.ok(email);
  assert.equal(email.body, "Hello there");
  assert.equal(parseGmailMessage({ payload: {} }), null);
});

test("reply raw message encodes headers and removes line breaks", () => {
  const raw = buildReplyRawMessage({
    to: "talent@acme-labs.example\r\nBcc: attacker@example.org",
    subject: "Re: Intern role\nX-Evil: 1",
    body: "Hello,\n\nThanks."
  });
  const decoded = Buffer.from(raw, "base64url").toString("utf8");
  assert.match(decoded, /^To: talent@acme-labs\.example Bcc: attacker@example\.org\r\n/);
  assert.match(decoded, /\r\nSubject: Re: Intern role X-Evil: 1\r\n/);
  assert.equal(decoded.split("\r\n").filter((line) => line.startsWith("Bcc:")).length, 0);
  assert.match(decoded, /Hello,\n\nThanks\.$/);
});

test("gmail client lists mail and creates drafts, never sends", async () => {
  const calls: Array<{ method: string; url: string }> = [];
  const captured: { raw: string | null; threadId: string | null } = { raw: null, threadId: null };

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url });
    if (url === "https://oauth2.googleapis.com/token") {
      return new Response(JSON.stringify({ access_token: "test-token", expires_in: 3600 }), { status: 200 });
    }
    if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages?")) {
      return new Response(JSON.stringify({ messages: [{ id: "m1" }] }), { status: 200 });
    }
    if (url.includes("/users/me/messages/m1")) {
      return new Response(JSON.stringify(MESSAGE), { status: 200 });
    }
    if (url === "https://gmail.googleapis.com/gmail/v1/users/me/drafts" && method === "POST") {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as { message: { threadId: string; raw: string } };
      captured.raw = parsed.message.raw;
      captured.threadId = parsed.message.threadId;
      return new Response(JSON.stringify({ id: "gmail-draft-1" }), { status: 200 });
    }
    throw new Error(`Unexpected request in test: ${method} ${url}`);
  }) as unknown as typeof fetch;

  const client = new GmailClient({
    settings: { clientId: "id", clientSecret: "secret", refreshToken: "refresh" },
    fetchFn: mockFetch
  });

  const emails = await client.listNewEmails();
  assert.equal(emails.length, 1);
  assert.equal(emails[0]?.id, "m1");

  const created = await client.createReplyDraft({
    threadId: "t1",
    to: "notifications@unstop.example",
    subject: "Re: Unstop | National AI Hackathon 2027",
    body: "Hello,\n\nInterested."
  });
  assert.equal(created.id, "gmail-draft-1");
  assert.ok(captured.raw !== null);
  assert.equal(captured.threadId, "t1");
  const decoded = Buffer.from(captured.raw, "base64url").toString("utf8");
  assert.match(decoded, /Subject: Re: Unstop \| National AI Hackathon 2027/);
  assert.equal(calls.some((call) => call.url.includes("/send")), false);
  assert.equal(calls.some((call) => call.url.includes("/drafts")), true);
});

test("gmail client reports API errors without leaking the token", async () => {
  const mockFetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("oauth2")) return new Response(JSON.stringify({ access_token: "secret-token", expires_in: 3600 }), { status: 200 });
    return new Response("private mail text", { status: 500 });
  }) as unknown as typeof fetch;
  const client = new GmailClient({
    settings: { clientId: "id", clientSecret: "secret", refreshToken: "refresh" },
    fetchFn: mockFetch
  });
  await assert.rejects(client.listNewEmails(), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /status 500/);
    assert.equal(error.message.includes("secret-token"), false);
    assert.equal(error.message.includes("private mail text"), false);
    return true;
  });
});
