import type { DeskDb } from "../db.ts";
import { truncate } from "../rules.ts";
import type { DigestFacts, Verdict } from "../types.ts";

export function todayDigestKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isDigestDue(now: Date, digestHour: number, force: boolean): boolean {
  if (force) return true;
  return now.getHours() >= digestHour;
}

export function collectDigestFacts(db: DeskDb, digestKey: string, now: Date): DigestFacts {
  const triaged = { urgent: 0, opportunity: 0, ignore: 0 };
  for (const email of db.listEmails(500)) {
    const triage = db.getTriage(email.id);
    if (triage !== null) triaged[triage.category] += 1;
  }

  const pendingDrafts = db.listPendingDraftViews().map((view) => ({
    id: view.id,
    emailId: view.emailId,
    subject: view.subject,
    preview: truncate(view.body.replace(/\s+/g, " ").trim(), 180),
    opportunityTitle: view.opportunityTitle,
    verdict: (view.verdict === "build" || view.verdict === "skip" ? view.verdict : null) as Verdict | null
  }));

  const deadlines = db
    .listOpportunities()
    .slice(0, 8)
    .map((opportunity) => ({
      title: opportunity.title,
      deadline: opportunity.deadline,
      verdict: opportunity.research?.verdict ?? null
    }));

  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const incidents = db.listUnresolvedIncidents(5, since);
  const notes: string[] = [];
  if (pendingDrafts.length === 0) notes.push("No drafts are waiting for approval.");
  if (deadlines.length === 0) notes.push("No opportunities were tracked.");

  return {
    digestKey,
    generatedAt: now.toISOString(),
    collected: db.countEmails(),
    triaged,
    pendingDrafts,
    deadlines,
    incidents,
    baselineMinutes: db.getBaselineMinutes(),
    notes
  };
}

export function renderLocalReport(facts: DigestFacts): string {
  const lines: string[] = [];
  lines.push(`Opportunity Desk - Morning Report (${facts.digestKey})`);
  lines.push("");

  lines.push("What I did");
  lines.push(
    `- Collected ${facts.collected} email(s): ${facts.triaged.urgent} urgent, ${facts.triaged.opportunity} opportunity, ${facts.triaged.ignore} ignore.`
  );
  lines.push(`- Drafts waiting for approval: ${facts.pendingDrafts.length}.`);
  lines.push(`- Opportunities tracked: ${facts.deadlines.length}.`);
  lines.push("");

  lines.push("Deadlines");
  if (facts.deadlines.length === 0) {
    lines.push("- None found.");
  } else {
    for (const item of facts.deadlines) {
      const deadline = item.deadline === null ? "no clear deadline" : item.deadline;
      const verdict = item.verdict === null ? "not researched" : item.verdict;
      lines.push(`- ${item.title} - ${deadline} - verdict: ${verdict}.`);
    }
  }
  lines.push("");

  lines.push("Drafts waiting for approval");
  if (facts.pendingDrafts.length === 0) {
    lines.push("- None.");
  } else {
    for (const draft of facts.pendingDrafts.slice(0, 8)) {
      const context =
        draft.opportunityTitle === null
          ? ""
          : ` [${draft.opportunityTitle}; verdict: ${draft.verdict ?? "not researched"}]`;
      lines.push(`- ${draft.id}: ${draft.subject}${context}`);
      lines.push(`  Preview: "${draft.preview}"`);
    }
    if (facts.pendingDrafts.length > 8) {
      lines.push(`- +${facts.pendingDrafts.length - 8} more draft(s) are listed on the website.`);
    }
  }
  lines.push("");

  lines.push("What went wrong");
  if (facts.incidents.length === 0) {
    lines.push("- No errors recorded in the last 24 hours.");
  } else {
    for (const incident of facts.incidents) lines.push(`- ${incident}`);
  }
  if (facts.notes.length > 0) {
    for (const note of facts.notes) lines.push(`- Note: ${note}`);
  }
  lines.push("");

  lines.push("Time baseline");
  if (facts.baselineMinutes === null) {
    lines.push("- Not recorded yet. Run: node src/cli.ts baseline <minutes-per-day>");
  } else {
    lines.push(`- Baseline before using Opportunity Desk: ${facts.baselineMinutes} minutes per day.`);
    lines.push("- Compare after one week of use. No time saving is claimed yet.");
  }
  lines.push("");
  lines.push(
    "Nothing was sent. Approve, Edit or Reject drafts on Telegram, or copy approved drafts yourself."
  );
  return lines.join("\n");
}
