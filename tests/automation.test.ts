import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.ts";
import { buildGmailRaw, buildMimeMessage, dotStuff, sendEmail, sendGmailSmtp, type SmtpTransport } from "../src/mail.ts";
import { coverNote, profileValueFor, type ApplyProfile } from "../src/browser-session.ts";
import { HubQueue } from "../src/queue.ts";
import { applyConnectionUpdates, connectionStatus } from "../src/connections.ts";
import { createDeskServer } from "../src/web.ts";

const profile: ApplyProfile = {
  name: "Asha Sharma",
  email: "asha@example.com",
  phone: "+91 90000 00000",
  location: "Pune",
  skills: "Node, TypeScript",
  links: "https://github.com/asha https://linkedin.com/in/asha",
  targetRole: "Backend Intern",
  resumeText: "B.Tech CSE 2026"
};

function fakeSmtp(log: string[], password = "abcd efgh ijkl mnop"): SmtpTransport {
  let push: (chunk: string) => void = () => undefined;
  const say = (text: string) => setTimeout(() => push(text), 1);
  let askedPassword = false;
  const goodPassword = Buffer.from(password.replace(/\s+/g, "")).toString("base64");
  return {
    onData(handler) { push = handler; say("220 smtp.gmail.com ESMTP ready\r\n"); },
    onError() { /* ignored in the happy path test */ },
    close() { /* nothing to close */ },
    write(data) {
      log.push(data);
      if (data.startsWith("EHLO")) say("250-smtp.gmail.com\r\n250 AUTH LOGIN\r\n");
      else if (data.startsWith("AUTH LOGIN")) say("334 VXNlcm5hbWU6\r\n");
      else if (data.trim() === Buffer.from("me@gmail.com").toString("base64")) { askedPassword = true; say("334 UGFzc3dvcmQ6\r\n"); }
      else if (askedPassword && data.trim() === goodPassword) { askedPassword = false; say("235 2.7.0 Accepted\r\n"); }
      else if (askedPassword) { askedPassword = false; say("535 5.7.8 Username and Password not accepted\r\n"); }
      else if (data.startsWith("MAIL FROM")) say("250 OK\r\n");
      else if (data.startsWith("RCPT TO")) say("250 OK\r\n");
      else if (data === "DATA\r\n") say("354 go ahead\r\n");
      else if (data.endsWith("\r\n.\r\n")) say("250 2.0.0 OK queued as abc\r\n");
      else if (data.startsWith("QUIT")) say("221 bye\r\n");
    }
  };
}

test("profile values match common application fields and cover notes stay short", () => {
  assert.equal(profileValueFor("Email address", "text", profile), "asha@example.com");
  assert.equal(profileValueFor("Mobile number", "text", profile), "+91 90000 00000");
  assert.equal(profileValueFor("First name", "text", profile), "Asha");
  assert.equal(profileValueFor("Last name", "text", profile), "Sharma");
  assert.equal(profileValueFor("Your full name", "text", profile), "Asha Sharma");
  assert.equal(profileValueFor("Company name", "text", profile), null);
  assert.equal(profileValueFor("LinkedIn profile", "text", profile), "https://linkedin.com/in/asha");
  assert.equal(profileValueFor("GitHub URL", "text", profile), "https://github.com/asha");
  assert.equal(profileValueFor("Current city", "text", profile), "Pune");
  assert.equal(profileValueFor("Skills", "text", profile), "Node, TypeScript");
  assert.equal(profileValueFor("Expected salary", "text", profile), null);
  const note = profileValueFor("Why do you want this role?", "textarea", profile, "Backend Intern", "Acme");
  assert.match(note ?? "", /Asha Sharma/);
  assert.match(note ?? "", /Acme/);
  assert.match(note ?? "", /B\.Tech CSE 2026/);
  assert.equal(profileValueFor("Do you have any questions for us?", "textarea", profile), null);
  assert.match(coverNote({ ...profile, name: "" }, "", ""), /^Hello,/);
});

test("email MIME is well formed and dot-stuffed", () => {
  const raw = buildMimeMessage({ from: "<me@gmail.com>", to: "hr@acme.com", subject: "Application for Backend Intern", body: "Hi,\n.leading dot\nBye" });
  assert.match(raw, /To: hr@acme\.com\r\n/);
  assert.match(raw, /Subject: Application for Backend Intern\r\n/);
  assert.match(raw, /Content-Type: text\/plain; charset=UTF-8/);
  const encoded = Buffer.from(raw.split("\r\n\r\n")[1]?.replace(/\r\n/g, "") ?? "", "base64").toString("utf8");
  assert.match(encoded, /leading dot/);
  const unicode = buildMimeMessage({ from: "<me@gmail.com>", to: "hr@acme.com", subject: "आवेदन", body: "नमस्ते" });
  assert.match(unicode, /Subject: =\?UTF-8\?B\?/);
  assert.equal(dotStuff("a\r\n.b\r\n..c"), "a\r\n..b\r\n...c");
  const gmail = buildGmailRaw({ to: "hr@acme.com", subject: "Hi", body: "Hello" });
  assert.equal(/^[A-Za-z0-9_-]+$/.test(gmail), true);
});

test("Gmail app password sends through SMTP and rejects a bad password", async () => {
  const log: string[] = [];
  const sent = await sendGmailSmtp({ user: "me@gmail.com", appPassword: "abcd efgh ijkl mnop", to: "hr@acme.com", subject: "Application", body: "Hello HR" }, () => fakeSmtp(log));
  assert.equal(sent.accepted, true);
  assert.match(sent.message, /queued/);
  assert.equal(log.some((line) => line.startsWith("AUTH LOGIN")), true);
  assert.equal(log.some((line) => line.startsWith("RCPT TO:<hr@acme.com>")), true);
  assert.equal(log.some((line) => line.includes("Content-Transfer-Encoding: base64")), true);
  await assert.rejects(
    () => sendGmailSmtp({ user: "me@gmail.com", appPassword: "wrong", to: "hr@acme.com", subject: "x", body: "y" }, () => fakeSmtp(log)),
    /app password/i
  );
  await assert.rejects(() => sendGmailSmtp({ user: "me@gmail.com", appPassword: "abcd", to: "not-an-email", subject: "x", body: "y" }), /recipient/i);
});

test("sendEmail picks Gmail SMTP or the Gmail API and reports the missing scope", async () => {
  const log: string[] = [];
  const viaSmtp = await sendEmail({ GMAIL_USER: "me@gmail.com", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop" }, { to: "hr@acme.com", subject: "Hi", body: "Body" }, { makeTransport: () => fakeSmtp(log) });
  assert.equal(viaSmtp.via, "gmail-smtp");
  await assert.rejects(() => sendEmail({}, { to: "hr@acme.com", subject: "Hi", body: "Body" }), /Add Gmail send keys/);

  const calls: string[] = [];
  const oauthEnv = { GMAIL_CLIENT_ID: "id", GMAIL_CLIENT_SECRET: "secret", GMAIL_REFRESH_TOKEN: "refresh" };
  const okFetch = async (url: string): Promise<Response> => {
    calls.push(url);
    if (url.includes("oauth2.googleapis.com")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
    return new Response(JSON.stringify({ id: "msg_1" }), { status: 200 });
  };
  const viaApi = await sendEmail(oauthEnv, { to: "hr@acme.com", subject: "Hi", body: "Body" }, { fetchFn: okFetch });
  assert.equal(viaApi.via, "gmail-api");
  assert.equal(viaApi.id, "msg_1");
  assert.equal(calls.some((url) => url.endsWith("/users/me/messages/send")), true);
  const denied = await sendEmail(oauthEnv, { to: "hr@acme.com", subject: "Hi", body: "Body" }, {
    fetchFn: async (url) => (url.includes("oauth2") ? new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 }) : new Response("{}", { status: 403 }))
  }).catch((error: unknown) => error as Error);
  assert.match(denied instanceof Error ? denied.message : "", /gmail\.send/);
});

test("Gmail send keys are allowed connection fields and stay masked", () => {
  const dir = mkdtempSync(join(tmpdir(), "od-mail-conn-"));
  try {
    const env: NodeJS.ProcessEnv = {};
    applyConnectionUpdates(dir, { GMAIL_USER: "me@gmail.com", GMAIL_APP_PASSWORD: "secret-app-pass" }, env);
    const text = readFileSync(join(dir, ".env"), "utf8");
    assert.match(text, /GMAIL_USER=me@gmail\.com/);
    assert.match(text, /GMAIL_APP_PASSWORD=secret-app-pass/);
    const statuses = connectionStatus(env);
    assert.equal(statuses.find((s) => s.key === "GMAIL_APP_PASSWORD")?.set, true);
    assert.equal(JSON.stringify(statuses).includes("secret-app-pass"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("background queue runs jobs in order, records errors and survives restarts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "od-queue-"));
  try {
    const file = join(dir, "hub-queue.json");
    const queue = new HubQueue(file);
    queue.enqueue({ kind: "scout", label: "Scout one", data: { board: "unstop" } });
    queue.enqueue({ kind: "scout", label: "Scout two", data: {} });
    const order: string[] = [];
    await queue.drain(async (job) => {
      order.push(job.label);
      if (job.label === "Scout one") throw new Error("Board blocked us");
      return { summary: "Found 3 roles", data: { hits: [1, 2, 3] } };
    });
    assert.deepEqual(order, ["Scout one", "Scout two"]);
    const listed = queue.list();
    assert.equal(listed.find((j) => j.label === "Scout one")?.status, "error");
    assert.match(listed.find((j) => j.label === "Scout one")?.error ?? "", /Board blocked/);
    assert.equal(listed.find((j) => j.label === "Scout two")?.summary, "Found 3 roles");
    const saved = JSON.parse(readFileSync(file, "utf8")) as Array<{ status: string; label: string }>;
    assert.equal(saved.length, 2);
    saved[0] = { ...saved[0], status: "running", label: "Was running" } as { status: string; label: string };
    writeFileSync(file, JSON.stringify(saved));
    const reloaded = new HubQueue(file);
    assert.equal(reloaded.list().find((j) => j.label === "Was running")?.status, "error");
    assert.match(reloaded.list().find((j) => j.label === "Was running")?.error ?? "", /server stopped/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hub automation API validates browser, apply, send and queue requests", async () => {
  const dir = mkdtempSync(join(tmpdir(), "od-auto-api-"));
  const before = { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD, id: process.env.GMAIL_CLIENT_ID };
  delete process.env.GMAIL_USER; delete process.env.GMAIL_APP_PASSWORD; delete process.env.GMAIL_CLIENT_ID;
  const desk = createDeskServer({ config: loadConfig({}, { cwd: dir }), quiet: true });
  const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    const { url } = await desk.listen(0, "127.0.0.1");
    const browser = (await (await fetch(`${url}api/hub/browser`)).json()) as { ok: boolean; running: boolean };
    assert.equal(browser.ok, true);
    assert.equal(browser.running, false);
    const queue = (await (await fetch(`${url}api/hub/queue`)).json()) as { ok: boolean; jobs: unknown[] };
    assert.equal(queue.ok, true);
    assert.equal(queue.jobs.length, 0);
    assert.equal((await fetch(`${url}api/hub/browser/login`, post({ board: "myspace" }))).status, 400);
    assert.equal((await fetch(`${url}api/hub/apply`, post({ id: "missing" }))).status, 404);
    assert.equal((await fetch(`${url}api/hub/queue`, post({ kind: "nope" }))).status, 400);
    assert.equal((await fetch(`${url}api/hub/queue`, post({ kind: "apply", id: "missing" }))).status, 404);
    const send = await fetch(`${url}api/hub/send`, post({ to: "hr@acme.com", subject: "Hi", body: "Hello" }));
    assert.equal(send.status, 400);
    assert.match(((await send.json()) as { error: string }).error, /Gmail send keys/);

    const added = (await (await fetch(`${url}api/hub/applications`, post({ action: "add", title: "Backend Intern", company: "Acme", url: "https://acme.example/apply", contact: "hr@acme.com" }))).json()) as { application: { id: string } };
    const queued = await fetch(`${url}api/hub/queue`, post({ kind: "email", id: added.application.id, to: "hr@acme.com", subject: "Hi", body: "Hello" }));
    assert.equal(queued.status, 200);
    const queuedJson = (await queued.json()) as { ok: boolean; job: { status: string } };
    assert.equal(queuedJson.ok, true);
    assert.match(queuedJson.job.status, /queued|running|error/);
  } finally {
    await desk.close();
    if (before.user === undefined) delete process.env.GMAIL_USER; else process.env.GMAIL_USER = before.user;
    if (before.pass === undefined) delete process.env.GMAIL_APP_PASSWORD; else process.env.GMAIL_APP_PASSWORD = before.pass;
    if (before.id === undefined) delete process.env.GMAIL_CLIENT_ID; else process.env.GMAIL_CLIENT_ID = before.id;
    rmSync(dir, { recursive: true, force: true });
  }
});
