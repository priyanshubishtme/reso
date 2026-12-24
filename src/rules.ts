import type {
  EmailMessage,
  OpportunityInfo,
  PrepKit,
  ResearchHint,
  ResearchRecord,
  SearchResultItem,
  SocialPosts,
  TriageCategory,
  TriageHint,
  Verdict
} from "./types.ts";

const OPPORTUNITY_RE =
  /\b(hackathon|hackathons|internship|internships|intern\b|hiring|job|jobs|competition|competitions|case (?:study|competition)|scholarship|fellowship|grant|challenge|recruitment|recruiting|placement|apply now)\b/i;
const URGENT_RE =
  /\b(urgent|action required|interview|assessment|online assessment|offer letter|last date|deadline (?:is )?(?:today|tomorrow)|expires (?:today|tomorrow)|respond today|reply today|slot tomorrow|confirm (?:that )?this slot)\b/i;
const BULK_SENDER_RE = /(no-?reply|newsletter|notifications?@|digest@|marketing@|promo|updates@)/i;
const PROMO_RE = /\b(unsubscribe|newsletter|webinar|sale|discount|coupon|offer of the day|weekly digest|product update)\b/i;
const UNSTOP_RE = /unstop/i;
const PRIORITY_WINDOW_MS = 72 * 60 * 60 * 1000;
const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11
};

export function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

export function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}

export function parseSender(from: string): { name: string; address: string; domain: string } {
  const match = /<([^>]+)>/.exec(from);
  const address = (match?.[1] ?? from).trim().toLowerCase();
  const name = (match?.[1] === undefined ? "" : from.replace(/<[^>]+>/, "")).trim();
  const at = address.lastIndexOf("@");
  const domain = at >= 0 ? address.slice(at + 1) : "";
  return { name, address, domain };
}

export function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? [];
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const raw of matches) {
    const url = raw.replace(/[.,;:!?]+$/, "");
    if (!seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  }
  return urls;
}

function labeledValue(text: string, pattern: RegExp): string | null {
  const match = pattern.exec(text);
  const value = match?.[1]?.trim();
  return value !== undefined && value.length > 0 ? value : null;
}

function cleanSubject(subject: string): string {
  let current = subject.replace(/\s+/g, " ").trim();
  const prefix = /^(re|fw|fwd|unstop(?:\s+notifications?)?|reminder|new|urgent|update)\s*[:\-|]\s*/i;
  for (let i = 0; i < 6; i += 1) {
    const next = current.replace(prefix, "").trim();
    if (next === current) break;
    current = next;
  }
  return truncate(current.length > 0 ? current : "Untitled email", 140);
}

function domainToOrg(domain: string): string | null {
  if (domain.length === 0) return null;
  const root = domain.split(".")[0] ?? "";
  if (root.length === 0) return null;
  return root
    .split(/[-_]/)
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function pickUrl(urls: string[], preferUnstop: boolean): string | null {
  if (urls.length === 0) return null;
  if (preferUnstop) {
    const unstopUrl = urls.find((url) => /unstop/i.test(url) && !/unsubscribe|settings|privacy/i.test(url));
    if (unstopUrl !== undefined) return unstopUrl;
  }
  return urls.find((url) => !/unsubscribe|settings|privacy/i.test(url)) ?? urls[0] ?? null;
}

function monthNumber(name: string): number | null {
  const key = name.slice(0, 3).toLowerCase();
  return key in MONTHS ? (MONTHS[key] ?? null) : null;
}

function buildUtcDate(
  year: number,
  monthIndex: number,
  day: number,
  hour: number | null,
  minute: number
): string | null {
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;
  const h = hour ?? 23;
  const m = hour === null ? 59 : minute;
  const s = hour === null ? 59 : 0;
  const date = new Date(Date.UTC(year, monthIndex, day, h, m, s));
  if (date.getUTCMonth() !== monthIndex || date.getUTCDate() !== day) return null;
  return date.toISOString();
}

function parseTime(hourText: string | undefined, minuteText: string | undefined, meridiem: string | undefined): {
  hour: number;
  minute: number;
} | null {
  if (hourText === undefined) return null;
  let hour = Number(hourText);
  const minute = minuteText === undefined ? 0 : Number(minuteText);
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute < 0 || minute > 59) return null;
  if (meridiem !== undefined) {
    if (hour < 1 || hour > 12) return null;
    const pm = meridiem.toLowerCase() === "pm";
    if (hour === 12) hour = pm ? 12 : 0;
    else if (pm) hour += 12;
  }
  if (hour < 0 || hour > 23) return null;
  return { hour, minute };
}

function parseDateCandidate(candidate: string): string | null {
  const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(candidate);
  if (isoDateOnly !== null) {
    return buildUtcDate(Number(isoDateOnly[1]), Number(isoDateOnly[2]) - 1, Number(isoDateOnly[3]), null, 0);
  }
  const isoFull = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(candidate);
  if (isoFull !== null) {
    const ms = Date.parse(candidate);
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  }
  const dayMonthYear =
    /^(\d{1,2})\s+([A-Za-z]+)\.?,?\s+(\d{4})(?:,?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?$/i.exec(
      candidate
    );
  if (dayMonthYear !== null) {
    const month = monthNumber(dayMonthYear[2] ?? "");
    if (month === null) return null;
    const time = parseTime(dayMonthYear[4], dayMonthYear[5], dayMonthYear[6]);
    if (dayMonthYear[4] !== undefined && time === null) return null;
    return buildUtcDate(
      Number(dayMonthYear[3]),
      month,
      Number(dayMonthYear[1]),
      time?.hour ?? null,
      time?.minute ?? 0
    );
  }
  const monthDayYear =
    /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})(?:,?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?$/i.exec(
      candidate
    );
  if (monthDayYear !== null) {
    const month = monthNumber(monthDayYear[1] ?? "");
    if (month === null) return null;
    const time = parseTime(monthDayYear[4], monthDayYear[5], monthDayYear[6]);
    if (monthDayYear[4] !== undefined && time === null) return null;
    return buildUtcDate(
      Number(monthDayYear[3]),
      month,
      Number(monthDayYear[2]),
      time?.hour ?? null,
      time?.minute ?? 0
    );
  }
  const slashDate = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(candidate);
  if (slashDate !== null) {
    return buildUtcDate(Number(slashDate[3]), Number(slashDate[2]) - 1, Number(slashDate[1]), null, 0);
  }
  return null;
}

const DATE_PATTERNS: RegExp[] = [
  /\b(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?)\b/,
  /\b(\d{1,2}\s+[A-Za-z]+\.?,?\s+\d{4}(?:,?\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?)\b/i,
  /\b([A-Za-z]+\.?\s+\d{1,2},?\s+\d{4}(?:,?\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?)\b/i,
  /\b(\d{1,2}\/\d{1,2}\/\d{4})\b/
];

function findDateIn(text: string): string | null {
  for (const pattern of DATE_PATTERNS) {
    const match = pattern.exec(text);
    if (match?.[1] === undefined) continue;
    const candidate = match[1].replace(/\s+/g, " ").trim();
    const parsed = parseDateCandidate(candidate);
    if (parsed !== null) return parsed;
  }
  return null;
}

export function extractDeadline(text: string): string | null {
  const labeledLines = text
    .split(/\r?\n/)
    .filter((line) => /\b(deadline|last date|closes|apply by|due date|registration closes)\b/i.test(line));
  for (const line of labeledLines) {
    const parsed = findDateIn(line);
    if (parsed !== null) return parsed;
  }
  return findDateIn(text);
}

export function extractOpportunity(email: EmailMessage): OpportunityInfo | null {
  const sender = parseSender(email.from);
  const text = `${email.subject}\n${email.body}`;
  const isUnstop = UNSTOP_RE.test(sender.address) || UNSTOP_RE.test(sender.name) || UNSTOP_RE.test(email.subject);
  const hasSignal = isUnstop || OPPORTUNITY_RE.test(text);
  if (!hasSignal) return null;

  const labeledTitle = labeledValue(
    text,
    /^(?:Opportunity|Event|Role|Position|Title)\s*:\s*(.+)$/im
  );
  const title = truncate(labeledTitle ?? cleanSubject(email.subject), 140);
  const labeledOrg = labeledValue(
    text,
    /^(?:Organizer|Organisation|Organization|Company|Host)\s*:\s*(.+)$/im
  );
  const org = labeledOrg ?? (isUnstop ? null : domainToOrg(sender.domain));
  const url = pickUrl(extractUrls(text), isUnstop);
  const deadline = extractDeadline(text);
  return { title, org, url, deadline };
}

export function classifyEmail(email: EmailMessage, now: Date): TriageHint {
  const sender = parseSender(email.from);
  const isUnstop = UNSTOP_RE.test(sender.address) || UNSTOP_RE.test(sender.name);
  const isBulk = BULK_SENDER_RE.test(sender.address);
  const text = `${email.subject}\n${email.body}`;
  const normalized = normalizeText(text);
  const opportunity = extractOpportunity(email);

  if (!isUnstop && !isBulk && URGENT_RE.test(normalized)) {
    return {
      category: "urgent",
      reason: "Direct message that asks for action within 72 hours.",
      opportunity: opportunity !== null && opportunity.url !== null ? opportunity : null
    };
  }

  if (opportunity !== null) {
    if (isBulk && !isUnstop) {
      return {
        category: "ignore",
        reason: "Bulk newsletter mentions an opportunity but is not a direct opportunity notice.",
        opportunity: null
      };
    }
    if (opportunity.deadline !== null) {
      const deadlineMs = Date.parse(opportunity.deadline);
      if (!Number.isNaN(deadlineMs) && deadlineMs < now.getTime()) {
        return {
          category: "ignore",
          reason: "Opportunity deadline has already passed.",
          opportunity: null
        };
      }
      if (!Number.isNaN(deadlineMs) && deadlineMs - now.getTime() <= PRIORITY_WINDOW_MS) {
        return {
          category: "urgent",
          reason: "Opportunity deadline is within 72 hours.",
          opportunity
        };
      }
    }
    return {
      category: "opportunity",
      reason: "Contains an opportunity with a role or deadline.",
      opportunity
    };
  }

  if (PROMO_RE.test(normalized) || isBulk) {
    return {
      category: "ignore",
      reason: "Bulk mail, newsletter or promotion with no opportunity.",
      opportunity: null
    };
  }

  return { category: "ignore", reason: "No opportunity or urgent action found.", opportunity: null };
}

export function sanitizeUntrusted(text: string, maxLength = 6000): string {
  const withoutControl = Array.from(text)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code === 9 || code === 10 || code === 13 || code >= 32;
    })
    .join("");
  return truncate(withoutControl, maxLength);
}

export function parseJsonObject(text: string): Record<string, unknown> | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidates = [fenced?.[1], text];
  for (const candidate of candidates) {
    if (candidate === undefined) continue;
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start < 0 || end <= start) continue;
    try {
      const parsed: unknown = JSON.parse(candidate.slice(start, end + 1));
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

function asTrimmedString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? truncate(trimmed, maxLength) : null;
}

export function normalizeDeadline(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || /^null$/i.test(trimmed) || /^none$/i.test(trimmed)) return null;
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function normalizeOpportunity(value: unknown): OpportunityInfo | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const urlText = asTrimmedString(record.url, 500);
  const url = urlText !== null && /^https?:\/\//i.test(urlText) ? urlText : null;
  const title = asTrimmedString(record.title, 140) ?? (url !== null ? "Untitled opportunity" : null);
  if (title === null) return null;
  return {
    title,
    org: asTrimmedString(record.org, 100),
    url,
    deadline: normalizeDeadline(record.deadline)
  };
}

export function parseTriageOutput(output: string, hint: TriageHint): TriageHint {
  const parsed = parseJsonObject(output);
  if (parsed === null) return hint;
  const rawCategory = parsed.category;
  const category: TriageCategory =
    rawCategory === "urgent" || rawCategory === "opportunity" || rawCategory === "ignore"
      ? rawCategory
      : hint.category;
  const reason = asTrimmedString(parsed.reason, 300) ?? hint.reason;
  let opportunity: OpportunityInfo | null = category === "ignore" ? null : normalizeOpportunity(parsed.opportunity);
  if (opportunity === null && category !== "ignore") opportunity = hint.opportunity;
  return { category, reason, opportunity };
}

export function suggestVerdict(
  opportunity: OpportunityInfo,
  sourceCount: number,
  now: Date
): { verdict: Verdict; reason: string } {
  if (sourceCount < 1) {
    return { verdict: "skip", reason: "No source links found, so the opportunity could not be verified." };
  }
  if (opportunity.deadline !== null) {
    const deadlineMs = Date.parse(opportunity.deadline);
    if (!Number.isNaN(deadlineMs) && deadlineMs < now.getTime()) {
      return { verdict: "skip", reason: "The deadline has already passed." };
    }
  }
  return { verdict: "build", reason: "At least one source link was found and the deadline has not passed." };
}

export function buildResearchHint(
  opportunity: OpportunityInfo,
  sources: SearchResultItem[],
  sampleCompetitors: string[],
  sampleGaps: string[],
  now: Date
): ResearchHint {
  const suggested = suggestVerdict(opportunity, sources.length, now);
  const competitors =
    sampleCompetitors.length > 0 ? sampleCompetitors.slice(0, 5) : sources.slice(0, 3).map((item) => item.title);
  const gaps =
    sampleGaps.length > 0
      ? sampleGaps.slice(0, 5)
      : ["Not enough public sources were found to list clear gaps."];
  const deadlineText = opportunity.deadline === null ? "no clear deadline" : `deadline ${opportunity.deadline}`;
  const summary = `${opportunity.title} (${deadlineText}). ${sources.length} source link(s) found. ${suggested.reason}`;
  return {
    verdict: suggested.verdict,
    reason: suggested.reason,
    summary,
    competitors,
    gaps,
    sources
  };
}

function stringArray(value: unknown, maxItems: number, maxLength: number): string[] | null {
  if (!Array.isArray(value)) return null;
  const items: string[] = [];
  for (const item of value) {
    const text = asTrimmedString(item, maxLength);
    if (text !== null) items.push(text);
    if (items.length >= maxItems) break;
  }
  return items;
}

export function parseResearchOutput(output: string, hint: ResearchHint): ResearchRecord {
  const parsed = parseJsonObject(output);
  if (parsed === null) {
    return { verdict: hint.verdict, summary: hint.summary, competitors: hint.competitors, gaps: hint.gaps, sources: hint.sources };
  }
  let verdict: Verdict = hint.verdict;
  if (parsed.verdict === "build" || parsed.verdict === "skip") verdict = parsed.verdict;
  if (verdict === "build" && hint.sources.length === 0) verdict = "skip";
  const summary = asTrimmedString(parsed.summary, 800) ?? hint.summary;
  const competitors = stringArray(parsed.competitors, 5, 200) ?? hint.competitors;
  const gaps = stringArray(parsed.gaps, 5, 200) ?? hint.gaps;
  return { verdict, summary, competitors, gaps, sources: hint.sources };
}

export function composeReplyBody(input: {
  category: TriageCategory;
  subject: string;
  opportunity: OpportunityInfo | null;
  verdict: Verdict | null;
}): string {
  if (input.category === "ignore") return "NO_DRAFT";
  const opportunity = input.opportunity;
  if (opportunity !== null) {
    const deadlineLine =
      opportunity.deadline === null ? "" : ` I plan to apply before ${opportunity.deadline.slice(0, 10)}.`;
    const linkLine = opportunity.url === null ? "" : `\nDetails: ${opportunity.url}`;
    const verdictLine = input.verdict === null ? "" : ` My research note says: ${input.verdict}.`;
    return [
      "Hello,",
      "",
      `Thank you for sharing "${opportunity.title}".${deadlineLine}${verdictLine}`,
      "Could you please confirm the eligibility rules and the next step?",
      linkLine.trim().length > 0 ? linkLine.trim() : "",
      "",
      "Thanks,"
    ]
      .filter((line, index, lines) => line.length > 0 || (index > 0 && lines[index - 1]?.length !== 0))
      .join("\n")
      .trim();
  }
  return [
    "Hello,",
    "",
    `Thank you for your message about "${truncate(input.subject, 100)}". I have noted it and will reply with the details you asked for.`,
    "Could you please confirm the exact time and the link or documents needed?",
    "",
    "Thanks,"
  ].join("\n");
}

export function composePrepKit(input: {
  title: string;
  org: string | null;
  deadline: string | null;
  url: string | null;
  category: TriageCategory;
  verdict: Verdict | null;
  gaps: string[];
}): PrepKit {
  const orgText = input.org === null ? "" : ` at ${truncate(input.org, 60)}`;
  const deadlineDate = input.deadline === null ? null : input.deadline.slice(0, 10);
  const urgentOnly = input.category === "urgent" && input.verdict === null;
  const checklist = [
    `Re-read the original email about "${truncate(input.title, 90)}" and check what it asks you to do.`,
    urgentOnly
      ? "Note the time, place or call link from the email, then check it twice."
      : input.url === null
        ? "Find the official apply page in the email and open it."
        : `Open the official page and read the rules: ${input.url}`,
    "Write a 3-line profile note: your skills, one project you built, and why this fits.",
    urgentOnly
      ? "Practice a 60-second answer about your skills and one project you built."
      : `Practice your answer to: "Why do you want to join${orgText}?"`,
    deadlineDate === null
      ? (urgentOnly ? "Confirm the time and place in a short reply today." : "Put the deadline from the email on your calendar.")
      : `Finish and submit before ${deadlineDate} (UTC).`,
    urgentOnly
      ? "Prepare one clear question for them and keep your resume or proof ready."
      : "Ask the organizer one clear question if a rule is unclear."
  ];
  const questions = urgentOnly
    ? [
        "Tell us about yourself and one project you built.",
        `Why do you want this chance${orgText}?`,
        "What will you do in the first week if you are selected?",
        "What is one question you have for us?"
      ]
    : [
        `Why do you want to join ${truncate(input.title, 90)}?`,
        "Tell us about one project you built and what you learned.",
        input.gaps[0] !== undefined
          ? `How would you fix this gap: ${truncate(input.gaps[0], 110)}?`
          : "How would you use this chance to build something new?",
        "What will you do in the first week if you are selected?"
      ];
  const talkingPoints = urgentOnly
    ? [
        "Reply today to confirm the time, place or call link from the email.",
        "Bring one short proof of your work: a link, a demo, or a 2-line result.",
        "Keep your answers short: situation, what you did, what you learned."
      ]
    : [
        input.verdict === "build"
          ? "Research verdict is BUILD: a source link was found and the deadline has not passed."
          : input.verdict === "skip"
            ? "Research verdict is SKIP: check the missing proof before you spend hours."
            : "Not researched yet: read the links first, then decide.",
        input.gaps[0] !== undefined
          ? `Mention the gap you noticed: ${truncate(input.gaps[0], 140)}`
          : "Mention one concrete thing you can build or improve.",
        "Keep one short proof of your work ready: a link, a demo, or a 2-line result."
      ];
  const askThem = urgentOnly
    ? [
        "What are the next steps after this meeting?",
        "Is there anything you want me to bring or prepare?",
        "What does a strong candidate do in the first week?"
      ]
    : [
        "What are the next steps after I apply?",
        "Are there rules about team size or student eligibility?",
        "Is there any support for travel, tools or mentorship?"
      ];
  const coachNote = urgentOnly
    ? "Confirm the details in a short reply today, then prepare with the checklist."
    : input.verdict === "build"
      ? `This looks worth your time. Block one focused session and finish the checklist${deadlineDate === null ? "." : ` before ${deadlineDate} (UTC).`}`
      : input.verdict === "skip"
        ? "Check the missing proof first. Do not spend long hours until a real source or deadline is clear."
        : "Read the email and the links first, then decide if it is worth your time.";
  return { coachNote, checklist, questions, talkingPoints, askThem };
}

export function parseCoachOutput(output: string, hint: PrepKit): PrepKit {
  const parsed = parseJsonObject(output);
  if (parsed === null) return hint;
  return {
    coachNote: asTrimmedString(parsed.coachNote, 500) ?? hint.coachNote,
    checklist: stringArray(parsed.checklist, 8, 240) ?? hint.checklist,
    questions: stringArray(parsed.questions, 6, 240) ?? hint.questions,
    talkingPoints: stringArray(parsed.talkingPoints, 6, 240) ?? hint.talkingPoints,
    askThem: stringArray(parsed.askThem, 6, 240) ?? hint.askThem
  };
}

export function composeSocialPosts(input: {
  title: string;
  org: string | null;
  deadline: string | null;
  url: string | null;
  gaps: string[];
}): SocialPosts {
  const org = input.org === null ? "an organizer" : truncate(input.org, 60);
  const deadline = input.deadline === null ? "" : ` Deadline: ${input.deadline.slice(0, 10)} UTC.`;
  const gap = input.gaps[0] === undefined ? "" : ` One gap I noticed: ${truncate(input.gaps[0], 110)}`;
  const url = input.url === null ? "" : ` ${input.url}`;
  const title = truncate(input.title, 100);
  const linkedin = `On my radar: ${title} by ${org}.${deadline}${gap}\n\nSharing it in case it helps someone else building this week.${url}`.trim();
  const x = truncate(`On my radar: ${title} by ${org}.${deadline}${gap}${url}`.trim(), 260);
  return { linkedin: truncate(linkedin, 1000), x };
}

export function parseMarketerOutput(output: string, hint: SocialPosts): SocialPosts {
  const parsed = parseJsonObject(output);
  if (parsed === null) return hint;
  return {
    linkedin: asTrimmedString(parsed.linkedin, 1200) ?? hint.linkedin,
    x: truncate(asTrimmedString(parsed.x, 300) ?? hint.x, 280)
  };
}

export function replySubject(subject: string): string {
  const trimmed = subject.trim();
  return /^re:/i.test(trimmed) ? trimmed : `Re: ${trimmed}`;
}
