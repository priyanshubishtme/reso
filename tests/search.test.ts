import test from "node:test";
import assert from "node:assert/strict";
import {
  DuckDuckGoSearchProvider,
  FixtureSearchProvider,
  TavilySearchProvider,
  createSearchProvider
} from "../src/search.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

test("fixture search returns sample sources, competitors and gaps", async () => {
  const provider = new FixtureSearchProvider();
  const response = await provider.search("National AI Hackathon 2027 sources");
  assert.equal(response.results.length, 2);
  assert.equal(response.sampleCompetitors.length, 3);
  assert.equal(response.sampleGaps.length, 2);
  assert.match(response.results[0]?.url ?? "", /^https:\/\/unstop\.example\//);

  const empty = await provider.search("something that is not in the fixture");
  assert.deepEqual(empty.results, []);
});

test("tavily provider parses results and rejects unsafe URLs", async () => {
  let seenBody = "";
  const mockFetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    seenBody = String(init?.body ?? "");
    return jsonResponse({
      results: [
        { title: "Official page", url: "https://unstop.example/x", content: "Details" },
        { title: "Bad", url: "javascript:alert(1)", content: "nope" }
      ]
    });
  }) as unknown as typeof fetch;
  const provider = new TavilySearchProvider("test-key", mockFetch);
  const response = await provider.search("hackathon");
  assert.equal(JSON.parse(seenBody).query, "hackathon");
  assert.equal(response.results.length, 1);
  assert.equal(response.results[0]?.title, "Official page");
});

test("tavily provider throws on an API error status", async () => {
  const mockFetch = (async () => jsonResponse({ error: "bad" }, 401)) as unknown as typeof fetch;
  const provider = new TavilySearchProvider("test-key", mockFetch);
  await assert.rejects(provider.search("x"), /status 401/);
});

test("duckduckgo provider reads abstract and related topics", async () => {
  const mockFetch = (async () =>
    jsonResponse({
      Heading: "AI Hackathon",
      AbstractText: "A student hackathon.",
      AbstractURL: "https://unstop.example/ai-hackathon",
      RelatedTopics: [
        { FirstURL: "https://news.example.org/story", Text: "Coverage of the event" },
        { Topics: [{ FirstURL: "https://notes.example.org/guide", Text: "Prep guide" }] }
      ]
    })) as unknown as typeof fetch;
  const provider = new DuckDuckGoSearchProvider(mockFetch);
  const response = await provider.search("ai hackathon");
  assert.equal(response.results.length, 3);
  assert.equal(response.results[0]?.url, "https://unstop.example/ai-hackathon");
});

test("provider factory honors the requested kind", () => {
  assert.equal(createSearchProvider("fixture", null).name, "fixture");
  assert.equal(createSearchProvider("tavily", "key").name, "tavily");
  assert.equal(createSearchProvider("tavily", null).name, "ddg");
  assert.equal(createSearchProvider("ddg", null).name, "ddg");
});
