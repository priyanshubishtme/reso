import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { EmailMessage, SearchResultItem } from "./types.ts";

const FIXTURE_DIR = fileURLToPath(new URL("../fixtures/", import.meta.url));
const DAY_MS = 24 * 60 * 60 * 1000;
export const FIXTURE_ANCHOR = new Date("2026-12-24T00:00:00.000Z");

export interface SearchFixtureEntry {
  keywords: string[];
  results: SearchResultItem[];
  sampleCompetitors: string[];
  sampleGaps: string[];
}

export interface SearchFixture {
  entries: SearchFixtureEntry[];
}

function shiftDateParts(match: string, year: string, month: string, day: string, deltaDays: number): string {
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)) + deltaDays * DAY_MS);
  return date.toISOString().slice(0, 10);
}

/**
 * Sample emails are anchored to 24 Dec 2026. When the demo runs on a later day,
 * move the dates in the fixture forward by the same number of whole days so the
 * fake inbox always has live deadlines. Tests pass FIXTURE_ANCHOR for no shift.
 */
export function rebaseDateText(value: string, deltaDays: number): string {
  if (deltaDays === 0) return value;
  return value.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (match, year: string, month: string, day: string) =>
    shiftDateParts(match, year, month, day, deltaDays)
  );
}

export function loadFixtureEmails(
  now: Date,
  filePath: string = join(FIXTURE_DIR, "emails.sample.json")
): EmailMessage[] {
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as EmailMessage[];
  const deltaDays = Math.floor((now.getTime() - FIXTURE_ANCHOR.getTime()) / DAY_MS);
  if (deltaDays === 0) return parsed;
  return parsed.map((email) => ({
    ...email,
    subject: rebaseDateText(email.subject, deltaDays),
    body: rebaseDateText(email.body, deltaDays),
    receivedAt: rebaseDateText(email.receivedAt, deltaDays)
  }));
}

export function loadSearchFixture(filePath: string = join(FIXTURE_DIR, "search.sample.json")): SearchFixture {
  return JSON.parse(readFileSync(filePath, "utf8")) as SearchFixture;
}
