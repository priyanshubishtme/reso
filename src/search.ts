import { loadSearchFixture, type SearchFixtureEntry } from "./fixtures.ts";
import { truncate } from "./rules.ts";
import type { SearchProviderName, SearchResponse, SearchResultItem } from "./types.ts";

export interface SearchProvider {
  readonly name: string;
  search(query: string): Promise<SearchResponse>;
}

const EMPTY_RESPONSE: SearchResponse = { results: [], sampleCompetitors: [], sampleGaps: [] };

function dedupeResults(items: SearchResultItem[]): SearchResultItem[] {
  const seen = new Set<string>();
  const unique: SearchResultItem[] = [];
  for (const item of items) {
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    unique.push(item);
  }
  return unique;
}

function dedupeStrings(items: string[]): string[] {
  return [...new Set(items)];
}

export class FixtureSearchProvider implements SearchProvider {
  readonly name = "fixture";
  private readonly entries: SearchFixtureEntry[];

  constructor(filePath?: string) {
    this.entries = loadSearchFixture(filePath).entries;
  }

  async search(query: string): Promise<SearchResponse> {
    const normalized = query.toLowerCase();
    const matched = this.entries.filter((entry) =>
      entry.keywords.some((keyword) => normalized.includes(keyword.toLowerCase()))
    );
    if (matched.length === 0) return EMPTY_RESPONSE;
    return {
      results: dedupeResults(matched.flatMap((entry) => entry.results)).slice(0, 6),
      sampleCompetitors: dedupeStrings(matched.flatMap((entry) => entry.sampleCompetitors)).slice(0, 5),
      sampleGaps: dedupeStrings(matched.flatMap((entry) => entry.sampleGaps)).slice(0, 5)
    };
  }
}

type FetchLike = typeof fetch;

export class TavilySearchProvider implements SearchProvider {
  readonly name = "tavily";
  private readonly apiKey: string;
  private readonly fetchFn: FetchLike;

  constructor(apiKey: string, fetchFn: FetchLike = fetch) {
    this.apiKey = apiKey;
    this.fetchFn = fetchFn;
  }

  async search(query: string): Promise<SearchResponse> {
    const response = await this.fetchFn("https://api.tavily.com/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ api_key: this.apiKey, query, max_results: 5, search_depth: "basic" }),
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) throw new Error(`Tavily search failed with status ${response.status}`);
    const body = (await response.json()) as { results?: Array<{ title?: unknown; url?: unknown; content?: unknown }> };
    const results: SearchResultItem[] = [];
    for (const item of body.results ?? []) {
      if (typeof item.url !== "string" || !/^https?:\/\//i.test(item.url)) continue;
      results.push({
        title: truncate(typeof item.title === "string" && item.title.trim() ? item.title.trim() : item.url, 160),
        url: item.url,
        snippet: truncate(typeof item.content === "string" ? item.content.trim() : "", 400)
      });
    }
    return {
      results: dedupeResults(results),
      sampleCompetitors: results.slice(0, 3).map((item) => item.title),
      sampleGaps: []
    };
  }
}

interface DdgTopic {
  FirstURL?: unknown;
  Text?: unknown;
  Topics?: unknown;
}

export class DuckDuckGoSearchProvider implements SearchProvider {
  readonly name = "ddg";
  private readonly fetchFn: FetchLike;

  constructor(fetchFn: FetchLike = fetch) {
    this.fetchFn = fetchFn;
  }

  async search(query: string): Promise<SearchResponse> {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const response = await this.fetchFn(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`DuckDuckGo search failed with status ${response.status}`);
    const body = (await response.json()) as {
      Heading?: unknown;
      AbstractText?: unknown;
      AbstractURL?: unknown;
      RelatedTopics?: unknown;
    };
    const results: SearchResultItem[] = [];
    const heading = typeof body.Heading === "string" ? body.Heading : "";
    const abstractUrl = typeof body.AbstractURL === "string" ? body.AbstractURL : "";
    if (/^https?:\/\//i.test(abstractUrl)) {
      results.push({
        title: truncate(heading.length > 0 ? heading : abstractUrl, 160),
        url: abstractUrl,
        snippet: truncate(typeof body.AbstractText === "string" ? body.AbstractText : "", 400)
      });
    }
    const topics = Array.isArray(body.RelatedTopics) ? (body.RelatedTopics as DdgTopic[]) : [];
    for (const topic of topics.flatMap((item) => (Array.isArray(item.Topics) ? (item.Topics as DdgTopic[]) : [item]))) {
      const firstUrl = typeof topic.FirstURL === "string" ? topic.FirstURL : "";
      if (!/^https?:\/\//i.test(firstUrl)) continue;
      const text = typeof topic.Text === "string" ? topic.Text : firstUrl;
      results.push({ title: truncate(text, 160), url: firstUrl, snippet: truncate(text, 400) });
      if (results.length >= 5) break;
    }
    return {
      results: dedupeResults(results),
      sampleCompetitors: results.slice(0, 3).map((item) => item.title),
      sampleGaps: []
    };
  }
}

export function createSearchProvider(kind: SearchProviderName, tavilyApiKey: string | null): SearchProvider {
  if (kind === "tavily" && tavilyApiKey !== null) return new TavilySearchProvider(tavilyApiKey);
  if (kind === "ddg" || kind === "tavily") return new DuckDuckGoSearchProvider();
  return new FixtureSearchProvider();
}
