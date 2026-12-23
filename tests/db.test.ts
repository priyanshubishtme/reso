import test from "node:test";
import assert from "node:assert/strict";
import { DeskDb } from "../src/db.ts";
import type { EmailMessage, ResearchRecord, TriageRecord } from "../src/types.ts";

const EMAIL: EmailMessage = {
  id: "mail-1",
  threadId: "thread-1",
  from: "Talent Team <talent@acme-labs.example>",
  to: "student@example.com",
  subject: "Software Engineering Intern role",
  body: "Role: Software Engineering Intern\nDeadline: 2027-01-20\nApply: https://careers.acme-labs.example/jobs/se-intern",
  receivedAt: "2026-12-24T06:00:00.000Z",
  source: "fake"
};

const TRIAGE: TriageRecord = {
  emailId: "mail-1",
  category: "opportunity",
  reason: "Contains an opportunity.",
  opportunity: {
    title: "Software Engineering Intern",
    org: "Acme Labs",
    url: "https://careers.acme-labs.example/jobs/se-intern",
    deadline: "2027-01-20T23:59:59.000Z"
  }
};

const RESEARCH: ResearchRecord = {
  verdict: "build",
  summary: "Fits the profile and has sources.",
  competitors: ["Campus portal"],
  gaps: ["No joining date listed"],
  sources: [{ title: "Acme careers (sample)", url: "https://careers.acme-labs.example/internships", snippet: "Sample" }]
};

test("emails are stored once and listed in order", () => {
  const db = new DeskDb(":memory:");
  assert.equal(db.insertEmail(EMAIL), true);
  assert.equal(db.insertEmail(EMAIL), false);
  assert.equal(db.countEmails(), 1);
  const loaded = db.getEmail("mail-1");
  assert.ok(loaded);
  assert.equal(loaded.from, EMAIL.from);
  assert.equal(loaded.source, "fake");
  assert.equal(db.getEmail("missing"), null);
  db.close();
});

test("triage, opportunity and research are linked by email", () => {
  const db = new DeskDb(":memory:");
  db.insertEmail(EMAIL);
  db.ensureContext("mail-1", { category: "ignore", reason: "hint", opportunity: null });
  db.saveTriage("mail-1", TRIAGE);
  assert.equal(db.getTriage("mail-1")?.category, "opportunity");
  const opportunity = db.getOpportunityByEmail("mail-1");
  assert.ok(opportunity);
  assert.equal(opportunity.id, "opp_mail-1");
  db.saveResearch(opportunity.id, RESEARCH);
  const listed = db.listOpportunities();
  assert.equal(listed.length, 1);
  assert.equal(listed[0]?.research?.verdict, "build");

  db.saveTriage("mail-1", { ...TRIAGE, category: "ignore", opportunity: null });
  assert.equal(db.getOpportunityByEmail("mail-1"), null);
  assert.equal(db.listOpportunities().length, 0);
  db.close();
});

test("drafts are created once per email and follow the approval rules", () => {
  const db = new DeskDb(":memory:");
  db.insertEmail(EMAIL);
  const first = db.createDraftIfMissing({
    emailId: "mail-1",
    opportunityId: "opp_mail-1",
    subject: "Re: Software Engineering Intern role",
    body: "Hello draft"
  });
  assert.equal(first.created, true);
  assert.equal(first.draft.status, "pending");
  const second = db.createDraftIfMissing({
    emailId: "mail-1",
    opportunityId: "opp_mail-1",
    subject: "Re: Software Engineering Intern role",
    body: "Different body must not overwrite"
  });
  assert.equal(second.created, false);
  assert.equal(second.draft.body, "Hello draft");

  const approved = db.decideDraft(first.draft.id, "approve", "42");
  assert.equal(approved?.status, "approved");
  db.decideDraft(first.draft.id, "reject", "42");
  assert.equal(db.getDraft(first.draft.id)?.status, "approved");
  db.close();
});

test("edit flow stores the new body and marks the draft approved", () => {
  const db = new DeskDb(":memory:");
  db.insertEmail(EMAIL);
  const { draft } = db.createDraftIfMissing({ emailId: "mail-1", opportunityId: null, subject: "Re: x", body: "old" });
  assert.equal(db.requestEdit(draft.id)?.status, "awaiting_edit");
  const edited = db.saveEditedDraft(draft.id, "new body", "42");
  assert.equal(edited?.status, "approved");
  assert.equal(edited?.body, "new body");
  db.close();
});

test("digests, deliveries, baseline and incidents persist", () => {
  const db = new DeskDb(":memory:");
  db.saveDigest("2026-12-24", "Morning report", "run-1");
  db.saveDigest("2026-12-24", "Updated report", "run-1");
  assert.equal(db.getLatestDigest()?.content, "Updated report");
  assert.equal(db.hasDelivery("digest:2026-12-24"), false);
  db.markDelivery("digest:2026-12-24", "dry-run");
  assert.equal(db.hasDelivery("digest:2026-12-24"), true);
  db.setBaselineMinutes(50);
  assert.equal(db.getBaselineMinutes(), 50);
  db.setAwaitingEdit("42", draftId("x"));
  assert.equal(db.getAwaitingEdit("42"), "draft_x");
  db.clearAwaitingEdit("42");
  assert.equal(db.getAwaitingEdit("42"), null);
  db.addIncident("run-1", "collector", "Gmail API failed with status 500");
  assert.equal(db.listUnresolvedIncidents().length, 1);
  assert.equal(db.listUnresolvedIncidents(5, "2999-01-01T00:00:00.000Z").length, 0);
  db.close();
});

function draftId(value: string): string {
  return `draft_${value}`;
}
