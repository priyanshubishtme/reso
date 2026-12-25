import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.ts";
import { applyConnectionUpdates, connectionStatus, CONNECTION_FIELDS, createGitHubIssue, testConnection } from "../src/connections.ts";
import { boardUrl, isSafePublicUrl, normalizeScoutHits } from "../src/scout.ts";
import { createDeskServer } from "../src/web.ts";

test("scout builds board URLs and blocks local or private pages", () => {
  assert.match(boardUrl("internshala", "Backend Intern"), /internshala\.com\/internships\/keyword-backend-intern$/);
  assert.match(boardUrl("linkedin", "developer"), /location=India/);
  assert.match(boardUrl("unstop", "ui designer"), /search=ui%20designer/);
  assert.equal(boardUrl("apna", "sales"), "https://apna.co/jobs?search=sales");
  assert.equal(boardUrl("any", "", "https://example.com/jobs"), "https://example.com/jobs");
  assert.throws(() => boardUrl("any", "", "http://127.0.0.1:4173/"));
  assert.throws(() => boardUrl("any", "", "file:///C:/secret.txt"));
  assert.equal(isSafePublicUrl("https://internshala.com/internships"), true);
  assert.equal(isSafePublicUrl("http://localhost:3000"), false);
  assert.equal(isSafePublicUrl("http://192.168.1.5/admin"), false);
  assert.equal(isSafePublicUrl("http://172.20.0.1/"), false);
  assert.equal(isSafePublicUrl("http://printer.local/"), false);
});

test("scout hits are cleaned, deduped and capped", () => {
  const raw = [
    { title: " Backend  Intern ", company: "Acme", url: "https://acme.example/1", location: "Remote", snippet: "Node" },
    { title: "Backend Intern", company: "Acme", url: "https://acme.example/1", location: "Remote" },
    { title: "Bad link", company: "X", url: "javascript:alert(1)" },
    { title: "ok", url: "https://acme.example/2" },
    null,
    "text"
  ];
  const hits = normalizeScoutHits(raw, "Scout · Internshala", "backend");
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.title, "Backend Intern");
  assert.equal(hits[0]?.source, "Scout · Internshala");
  assert.equal(hits[0]?.location, "Remote");
  const many = Array.from({ length: 50 }, (_, i) => ({ title: `Role ${i} intern`, url: `https://example.com/${i}` }));
  assert.equal(normalizeScoutHits(many, "Scout", "").length, 30);
});

test("connections write keys to .env, keep comments, mask values and clear keys", () => {
  const dir = mkdtempSync(join(tmpdir(), "od-conn-"));
  try {
    writeFileSync(join(dir, ".env"), "# my notes\nMAIL_SOURCE=fake\n# GITHUB_TOKEN=old\n");
    const env: NodeJS.ProcessEnv = {};
    const saved = applyConnectionUpdates(dir, {
      GITHUB_TOKEN: "ghp_example_value",
      GITHUB_REPO: "owner/repo",
      EVIL_KEY: "ignored",
      GMAIL_CLIENT_ID: "bad\nvalue"
    }, env);
    assert.deepEqual(saved.updated.sort(), ["GITHUB_REPO", "GITHUB_TOKEN"]);
    const text = readFileSync(join(dir, ".env"), "utf8");
    assert.match(text, /# my notes/);
    assert.match(text, /MAIL_SOURCE=fake/);
    assert.match(text, /GITHUB_TOKEN=ghp_example_value/);
    assert.match(text, /GITHUB_REPO=owner\/repo/);
    assert.equal(text.includes("EVIL_KEY"), false);
    assert.equal(env.GITHUB_TOKEN, "ghp_example_value");

    const statuses = connectionStatus(env);
    assert.equal(statuses.length, CONNECTION_FIELDS.length);
    assert.equal(statuses.find((s) => s.key === "GITHUB_TOKEN")?.set, true);
    assert.equal(statuses.find((s) => s.key === "TELEGRAM_BOT_TOKEN")?.set, false);
    assert.equal(JSON.stringify(statuses).includes("ghp_example_value"), false);

    applyConnectionUpdates(dir, { GITHUB_REPO: "new/repo", GITHUB_TOKEN: "" }, env);
    const again = readFileSync(join(dir, ".env"), "utf8");
    assert.match(again, /GITHUB_REPO=new\/repo/);
    assert.match(again, /# GITHUB_TOKEN=/);
    assert.equal(env.GITHUB_TOKEN, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("connection tests call GitHub and Telegram and report clear results", async () => {
  const calls: string[] = [];
  const fetchFn = async (url: string): Promise<Response> => {
    calls.push(url);
    if (url === "https://api.github.com/user") return new Response(JSON.stringify({ login: "asha" }), { status: 200 });
    if (url.includes("api.telegram.org")) return new Response(JSON.stringify({ ok: true, result: { username: "desk_bot" } }), { status: 200 });
    return new Response(JSON.stringify({ message: "Bad credentials" }), { status: 401 });
  };
  assert.equal((await testConnection("GITHUB_TOKEN", {}, fetchFn)).ok, false);
  const gh = await testConnection("GITHUB_TOKEN", { GITHUB_TOKEN: "tok" }, fetchFn);
  assert.equal(gh.ok, true);
  assert.match(gh.message, /@asha/);
  const tg = await testConnection("TELEGRAM_BOT_TOKEN", { TELEGRAM_BOT_TOKEN: "123:abc" }, fetchFn);
  assert.equal(tg.ok, true);
  assert.match(tg.message, /@desk_bot/);
  const bad = await testConnection("GITHUB_TOKEN", { GITHUB_TOKEN: "wrong" }, async (url) => (url === "https://api.github.com/user" ? new Response("{}", { status: 401 }) : fetchFn(url)));
  assert.equal(bad.ok, false);
  assert.match(bad.message, /HTTP 401/);
  assert.equal(calls.some((u) => u.includes("/user")), true);
});

test("GitHub issues need a token, valid repo and title, then return the issue", async () => {
  const sent: Array<{ url: string; body: unknown; auth: string | null }> = [];
  const fetchFn = async (url: string, init?: RequestInit): Promise<Response> => {
    sent.push({ url, body: JSON.parse(String(init?.body)), auth: new Headers(init?.headers).get("Authorization") });
    if (url.includes("/bad/bad/")) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    return new Response(JSON.stringify({ number: 42, html_url: "https://github.com/owner/repo/issues/42" }), { status: 201 });
  };
  await assert.rejects(() => createGitHubIssue({ token: "", repo: "owner/repo", title: "x" }, fetchFn), /token/i);
  await assert.rejects(() => createGitHubIssue({ token: "t", repo: "nope", title: "x" }, fetchFn), /owner\/name/);
  await assert.rejects(() => createGitHubIssue({ token: "t", repo: "owner/repo", title: "  " }, fetchFn), /title/i);
  const issue = await createGitHubIssue({ token: "tok", repo: "owner/repo", title: "Application: Backend Intern", body: "- Status: saved" }, fetchFn);
  assert.equal(issue.number, 42);
  assert.equal(issue.url, "https://github.com/owner/repo/issues/42");
  assert.equal(sent[0]?.auth, "Bearer tok");
  assert.match(sent[0]?.url ?? "", /repos\/owner\/repo\/issues$/);
  await assert.rejects(() => createGitHubIssue({ token: "tok", repo: "bad/bad", title: "x" }, fetchFn), /HTTP 404/);
});

test("hub API saves and clears keys and rejects bad scout or issue requests", async () => {
  const dir = mkdtempSync(join(tmpdir(), "od-conn-api-"));
  const beforeRepo = process.env.GITHUB_REPO;
  const beforeToken = process.env.GITHUB_TOKEN;
  delete process.env.GITHUB_REPO;
  delete process.env.GITHUB_TOKEN;
  const config = loadConfig({}, { cwd: dir });
  const desk = createDeskServer({ config, quiet: true });
  const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    const { url } = await desk.listen(0, "127.0.0.1");
    const initial = (await (await fetch(`${url}api/hub/connections`)).json()) as { ok: boolean; connections: Array<{ key: string; set: boolean; secret?: string }> };
    assert.equal(initial.ok, true);
    assert.equal(initial.connections.find((c) => c.key === "GITHUB_REPO")?.set, false);
    assert.equal(initial.connections.some((c) => "value" in c), false);

    const saved = (await (await fetch(`${url}api/hub/connections`, post({ updates: { GITHUB_REPO: "owner/repo", UNKNOWN: "x" } }))).json()) as { ok: boolean; saved: string[]; connections: Array<{ key: string; set: boolean }> };
    assert.equal(saved.ok, true);
    assert.deepEqual(saved.saved, ["GITHUB_REPO"]);
    assert.equal(saved.connections.find((c) => c.key === "GITHUB_REPO")?.set, true);
    assert.match(readFileSync(join(dir, ".env"), "utf8"), /GITHUB_REPO=owner\/repo/);
    assert.equal(process.env.GITHUB_REPO, "owner/repo");

    const badTest = await fetch(`${url}api/hub/connections/test`, post({ key: "DROP TABLE" }));
    assert.equal(badTest.status, 400);
    const badScout = await fetch(`${url}api/hub/scout`, post({ board: "evil", query: "x" }));
    assert.equal(badScout.status, 400);
    const localScout = await fetch(`${url}api/hub/scout`, post({ board: "any", url: "http://127.0.0.1:4173/" }));
    assert.equal(localScout.status, 502);
    const noToken = await fetch(`${url}api/hub/github/issue`, post({ title: "Application: Test" }));
    assert.equal(noToken.status, 400);

    const cleared = (await (await fetch(`${url}api/hub/connections`, post({ updates: { GITHUB_REPO: "" } }))).json()) as { ok: boolean; connections: Array<{ key: string; set: boolean }> };
    assert.equal(cleared.connections.find((c) => c.key === "GITHUB_REPO")?.set, false);
    assert.equal(process.env.GITHUB_REPO, undefined);
  } finally {
    await desk.close();
    if (beforeRepo === undefined) delete process.env.GITHUB_REPO; else process.env.GITHUB_REPO = beforeRepo;
    if (beforeToken === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = beforeToken;
    rmSync(dir, { recursive: true, force: true });
  }
});
