export type TriageCategory = "urgent" | "opportunity" | "ignore";
export type Verdict = "build" | "skip";
export type DraftStatus = "pending" | "approved" | "rejected" | "awaiting_edit";
export type DraftKind = "reply" | "post_linkedin" | "post_x";
export type OpportunityStatus = "new" | "planning" | "applied" | "interview" | "offer" | "archived";
export type MailSourceName = "fake" | "gmail";
export type SearchProviderName = "fixture" | "ddg" | "tavily";

export interface EmailMessage {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  receivedAt: string;
  source: MailSourceName | "sample" | "imported";
}

export interface OpportunityInfo {
  title: string;
  org: string | null;
  url: string | null;
  deadline: string | null;
}

export interface TriageHint {
  category: TriageCategory;
  reason: string;
  opportunity: OpportunityInfo | null;
}

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchResponse {
  results: SearchResultItem[];
  sampleCompetitors: string[];
  sampleGaps: string[];
}

export interface ResearchRecord {
  verdict: Verdict;
  summary: string;
  competitors: string[];
  gaps: string[];
  sources: SearchResultItem[];
}

export interface ResearchHint extends ResearchRecord {
  reason: string;
}

export interface TriageRecord {
  emailId: string;
  category: TriageCategory;
  reason: string;
  opportunity: OpportunityInfo | null;
}

export interface PrepKit {
  coachNote: string;
  checklist: string[];
  questions: string[];
  talkingPoints: string[];
  askThem: string[];
}

export interface SocialPosts {
  linkedin: string;
  x: string;
}

export interface DraftRecord {
  id: string;
  emailId: string;
  opportunityId: string | null;
  kind: DraftKind;
  subject: string;
  body: string;
  status: DraftStatus;
  externalDraftId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OpportunityRecord {
  id: string;
  emailId: string;
  title: string;
  org: string | null;
  url: string | null;
  deadline: string | null;
  research: ResearchRecord | null;
  createdAt: string;
}

export interface DigestFacts {
  digestKey: string;
  generatedAt: string;
  collected: number;
  triaged: { urgent: number; opportunity: number; ignore: number };
  pendingDrafts: Array<{
    id: string;
    emailId: string;
    subject: string;
    preview: string;
    opportunityTitle: string | null;
    verdict: Verdict | null;
  }>;
  deadlines: Array<{ title: string; deadline: string | null; verdict: Verdict | null }>;
  incidents: string[];
  baselineMinutes: number | null;
  notes: string[];
}

export interface EmailContextRow {
  emailId: string;
  triageHintJson: string;
  sourcesJson: string;
  sampleCompetitorsJson: string;
  sampleGapsJson: string;
  suggestionJson: string | null;
  searchDone: boolean;
}
