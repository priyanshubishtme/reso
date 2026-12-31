import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.ts";
import { buildPlan, fetchNews, HubDb, rankOffers, researchTopic, searchJobs, writeHrEmail, type FetchFn } from "../src/hub.ts";
import { createDeskServer } from "../src/web.ts";

function reply(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

test("hub database stores profile, applications, offers, research and to-dos locally", () => {
  const dir = mkdtempSync(join(tmpdir(), "opportunity-hub-"));
  try {
    const db = new HubDb(join(dir, "hub.sqlite"), () => new Date("2026-12-25T08:00:00.000Z"));
    try {
      const profile = db.saveProfile({ name: "Asha", targetRole: "SDE Intern", skills: "Node, SQL", resumeText: "CV text" });
      assert.equal(profile.name, "Asha");
      assert.equal(db.getProfile().targetRole, "SDE Intern");

      const app = db.addApplication({ title: "SDE Intern", company: "Acme", url: "https://acme.example/jobs/1", contact: "hr@acme.example", source: "Arbeitnow" });
      assert.equal(app.status, "saved");
      assert.equal(app.url, "https://acme.example/jobs/1");
      assert.equal(db.updateApplication(app.id, { status: "applied", notes: "Sent CV" })?.status, "applied");
      assert.equal(db.updateApplication(app.id, { status: "bogus" })?.status, "applied");
      const badApp = db.addApplication({ title: "Bad link", url: "javascript:alert(1)" });
      assert.equal(badApp.url, "");
      assert.equal(db.deleteApplication(app.id), true);
      assert.equal(db.listApplications().length, 1);
      assert.equal(db.deleteApplication(badApp.id), true);
      assert.equal(db.listApplications().length, 0);

      const note = db.addResearch({ topic: "Retrieval augmented generation", summary: "Short summary", points: ["a", "b"], sources: [{ title: "Wiki", url: "https://en.wikipedia.org/wiki/RAG" }] });
      assert.equal(note.points.length, 2);
      assert.equal(db.listResearch().length, 1);
      assert.equal(db.deleteResearch(note.id), true);

      const offer = db.addOffer({ title: "Cloud credits", provider: "CloudCo", category: "cloud", expiresAt: "2026-12-30", howTo: "Redeem from the dashboard", verified: true, claimed: true });
      const ranked = rankOffers(db.listOffers(), new Date("2026-12-25T08:00:00.000Z"));
      assert.equal(ranked[0]?.expires, "soon");
      assert.equal(ranked[0]?.daysLeft, 5);
      assert.equal(ranked[0]?.claimed, true);
      assert.equal(db.updateOffer(offer.id, { claimed: false })?.claimed, false);
      assert.equal(db.deleteOffer(offer.id), true);

      const todo = db.addTodo({ title: "Scan ID proof", dueDate: "2026-12-26", priority: "high" });
      assert.equal(todo.done, false);
      assert.equal(db.toggleTodo(todo.id, true)?.done, true);
      assert.equal(db.deleteTodo(todo.id), true);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("job search merges public boards, filters by words and gives board links", async () => {
  const mock: FetchFn = async (url) => {
    if (url.includes("arbeitnow")) {
      return reply({ data: [
        { title: "Backend Intern", company_name: "Acme", url: "https://acme.example/1", location: "Berlin", tags: ["Node"], description: "<p>Build APIs with Node</p>", created_at: "2026-12-24" },
        { title: "Graphic Designer", company_name: "Ink", url: "https://ink.example/2", tags: ["Design"], description: "Posters" }
      ] });
    }
    if (url.includes("remotive")) {
      return reply({ jobs: [
        { title: "Node.js Developer", company_name: "Beta", url: "https://beta.example/3", tags: ["node", "api"], description: "Remote APIs", candidate_required_location: "Anywhere", publication_date: "2026-12-25", salary: "$40k" }
      ] });
    }
    if (url.includes("remoteok")) {
      return reply([{ legal: "notice" }, { position: "Junior Backend Engineer", company: "Gamma", url: "https://gamma.example/4", tags: ["node"], description: "APIs", location: "Remote", salary_min: 50000 }]);
    }
    return reply({});
  };
  const result = await searchJobs("node backend", mock);
  assert.equal(result.hits.length, 2);
  assert.deepEqual(result.hits.map((hit) => hit.source).sort(), ["Arbeitnow", "RemoteOK"]);
  assert.equal(result.sources.every((source) => source.ok), true);
  assert.ok(result.boards.some((board) => board.name === "Internshala" && board.url.includes("internshala.com")));
  assert.ok(result.boards.some((board) => board.url.includes("linkedin.com/jobs")));
  assert.ok(result.boards.some((board) => board.url.includes("unstop.com")));
  assert.ok(result.boards.some((board) => board.url.includes("apna.co")));
});

test("research gathers Wikipedia summaries and DuckDuckGo abstract with sources", async () => {
  const mock: FetchFn = async (url) => {
    if (url.includes("w/api.php")) return reply({ query: { search: [{ title: "Retrieval-augmented generation" }] } });
    if (url.includes("rest_v1/page/summary")) return reply({ extract: "RAG combines search with language models.", content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Retrieval-augmented_generation" } } });
    if (url.includes("duckduckgo")) return reply({ AbstractText: "Short abstract.", AbstractURL: "https://example.org/rag", Heading: "RAG" });
    return reply({});
  };
  const result = await researchTopic("retrieval augmented generation", mock);
  assert.equal(result.points.length, 2);
  assert.equal(result.summary, "Short abstract.");
  assert.equal(result.sources.length, 2);
});

test("news fetch asks for the last 24 hours and ranks by points", async () => {
  let seenUrl = "";
  const mock: FetchFn = async (url) => {
    if (!url.includes("hn.algolia.com")) return new Response("<rss/>");
    seenUrl = url;
    return reply({ hits: [
      { title: "Small story", url: "https://a.example", points: 5, num_comments: 1, objectID: "1", created_at: "2026-12-25T06:00:00Z" },
      { title: "Big story", url: "https://b.example", points: 120, num_comments: 40, objectID: "2", created_at: "2026-12-25T07:00:00Z" }
    ] });
  };
  const result = await fetchNews("ai", mock, new Date("2026-12-25T08:00:00.000Z"));
  assert.equal(result.items[0]?.title, "Big story");
  assert.match(seenUrl, /numericFilters=created_at_i>\d+/);
  assert.match(seenUrl, /query=ai/);
});

test("HR email draft and plan templates use the saved profile", () => {
  const draft = writeHrEmail({ name: "Asha", email: "asha@example.com", phone: "", targetRole: "SDE Intern", location: "", skills: "Node, SQL", links: "github.com/asha", resumeText: "" }, { title: "Backend Intern", company: "Acme" });
  assert.match(draft.subject, /Backend Intern/);
  assert.match(draft.body, /Asha/);
  assert.match(draft.body, /Node, SQL/);
  const steps = buildPlan("documents", new Date("2026-12-25T08:00:00.000Z"));
  assert.equal(steps.length, 4);
  assert.equal(steps[0]?.dueDate, "2026-12-25");
  assert.throws(() => buildPlan("nope", new Date()));
});

test("hub API saves profile, application, offer, todo and draft without network", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opportunity-hub-api-"));
  const config = loadConfig({}, {
    cwd: dir, dataDir: join(dir, "data"), runsDir: join(dir, "runs"), reportsDir: join(dir, "reports"),
    source: "fake", searchProvider: "fixture", now: () => new Date("2026-12-25T08:00:00.000Z")
  });
  const desk = createDeskServer({ config, quiet: true });
  const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    const { url } = await desk.listen(0, "127.0.0.1");
    const empty = await (await fetch(`${url}api/hub/state`)).json() as { ok: boolean; applications: unknown[] };
    assert.equal(empty.ok, true);
    assert.equal(empty.applications.length, 0);

    const profile = await fetch(`${url}api/hub/profile`, post({ name: "Asha", targetRole: "SDE Intern", email: "asha@example.com" }));
    assert.equal(profile.status, 200);

    const added = await (await fetch(`${url}api/hub/applications`, post({ action: "add", title: "Backend Intern", company: "Acme", url: "https://acme.example/1", contact: "hr@acme.example" }))).json() as { ok: boolean; application: { id: string } };
    assert.equal(added.ok, true);

    const draftRes = await (await fetch(`${url}api/hub/draft`, post({ id: added.application.id }))).json() as { ok: boolean; draft: { subject: string; body: string } };
    assert.equal(draftRes.ok, true);
    assert.match(draftRes.draft.body, /Asha/);

    const todoRes = await (await fetch(`${url}api/hub/todos`, post({ action: "add", title: "Send CV", priority: "high" }))).json() as { ok: boolean; todo: { id: string } };
    assert.equal(todoRes.ok, true);
    const toggled = await (await fetch(`${url}api/hub/todos`, post({ action: "toggle", id: todoRes.todo.id, done: true }))).json() as { ok: boolean; todo: { done: boolean } };
    assert.equal(toggled.todo.done, true);

    const plan = await (await fetch(`${url}api/hub/plan`, post({ template: "interview" }))).json() as { ok: boolean; added: number };
    assert.equal(plan.added, 5);

    const bad = await fetch(`${url}api/hub/applications`, post({ action: "add", title: "" }));
    assert.equal(bad.status, 400);

    const state = await (await fetch(`${url}api/hub/state`)).json() as { profile: { name: string }; applications: unknown[]; todos: unknown[] };
    assert.equal(state.profile.name, "Asha");
    assert.equal(state.applications.length, 1);
    assert.equal(state.todos.length, 6);
  } finally {
    await desk.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("RSS accepts recent matching stories when other providers fail", async () => {
  const now = new Date("2026-12-25T08:00:00Z");
  const item = (title: string, link: string, date = "2026-12-25T07:00:00Z") =>
    `<item><title><![CDATA[${title}]]></title><link>${link}</link><pubDate>${date}</pubDate></item>`;
  const mock: FetchFn = async (url) => {
    if (url.includes("hn.algolia.com")) throw new Error("offline");
    if (!url.includes("bbci")) return new Response("<broken>");
    return new Response("<rss><channel>" +
      item("AI & music", "https://a.example") + item("AI copy", "https://a.example") +
      item("Sport", "https://b.example") + item("AI old", "https://c.example", "2025-01-01") +
      item("AI invalid", "javascript:void(0)") + "</channel></rss>");
  };
  const { items } = await fetchNews("ai", mock, now);
  assert.deepEqual(items.map(i => [i.title, i.source]), [["AI & music", "BBC News"]]);
});

test("legacy research rows survive upgrade and missing details persist across restarts", () => {
  const dir = mkdtempSync(join(tmpdir(), "hub-migration-"));
  const path = join(dir, "legacy.sqlite");
  try {
    const legacy = new DatabaseSync(path);
    legacy.exec("CREATE TABLE hub_research (id TEXT PRIMARY KEY, topic TEXT, summary TEXT, points_json TEXT, sources_json TEXT, created_at TEXT)");
    legacy.exec("INSERT INTO hub_research VALUES ('old','topic','summary','[]','[]','2020-01-01')");
    legacy.close();
    const db = new HubDb(path);
    try {
      assert.deepEqual(db.listResearch()[0]?.missing, []);
      db.addResearch({ topic: "new", summary: "", points: [], sources: [], missing: ["deadline"] });
    } finally { db.close(); }
    const reopened = new HubDb(path);
    try {
      assert.deepEqual(reopened.listResearch().map(n => n.missing), [["deadline"], []]);
    } finally { reopened.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
