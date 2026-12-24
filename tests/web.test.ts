import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.ts";
import { createDeskServer, type DeskState } from "../src/web.ts";

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<{ status: number; body: T }> {
  const response = await fetch(url, init);
  const body = (await response.json()) as T;
  return { status: response.status, body };
}

function post(body: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

test("website serves the desk, runs the team and takes approvals without sending", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opportunity-desk-web-"));
  const config = loadConfig(
    {},
    {
      cwd: dir,
      dataDir: join(dir, "data"),
      runsDir: join(dir, "runs"),
      reportsDir: join(dir, "reports"),
      source: "fake",
      searchProvider: "fixture",
      now: () => new Date("2026-12-24T07:00:00.000Z")
    }
  );
  const desk = createDeskServer({ config, quiet: true });
  try {
    const { url } = await desk.listen(0, "127.0.0.1");

    const page = await fetch(`${url}desk.html`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Run your/);
    assert.match(html, /Run the desk/);

    const home = await fetch(url);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Opportunity Desk/);

    const before = await jsonRequest<DeskState>(`${url}api/state`);
    assert.equal(before.status, 200);
    assert.equal(before.body.stats.emails, 0);
    assert.equal(before.body.digest, null);

    const run = await jsonRequest<{ ok: boolean; summary: { processed: number; digestStatus: string } }>(
      `${url}api/run`,
      post({ source: "fake", dryRun: true })
    );
    assert.equal(run.status, 200);
    assert.equal(run.body.ok, true);
    assert.equal(run.body.summary.processed, 5);

    const after = await jsonRequest<DeskState>(`${url}api/state`);
    assert.equal(after.status, 200);
    const state = after.body;
    assert.equal(state.stats.emails, 5);
    assert.equal(state.stats.opportunities, 3);
    assert.equal(state.stats.researched, 3);
    assert.equal(state.stats.draftsByStatus.pending, 10);
    assert.equal(state.stats.prepKits, 4);
    assert.equal(state.prepKits.length, 4);
    assert.equal(state.opportunities.every((item) => item.prep !== null && item.status === "new"), true);
    assert.equal(state.emails.filter((email) => email.category === "urgent").length, 2);
    assert.equal(state.emails.filter((email) => email.category === "opportunity").length, 2);
    assert.equal(state.emails.filter((email) => email.category === "ignore").length, 1);
    assert.ok(state.digest !== null);
    assert.match(state.digest.content, /Morning Report/);
    assert.ok(state.activity.lines.length > 0);
    assert.ok(state.activity.lines.some((line) => line.includes("cycle.done")));
    assert.equal(state.activity.lines.some((line) => line.includes("National AI Hackathon")), false);

    const pending = state.drafts.filter((draft) => draft.status === "pending");
    assert.equal(pending.length, 10);
    const replies = pending.filter((draft) => draft.kind === "reply");
    const posts = pending.filter((draft) => draft.kind === "post_linkedin" || draft.kind === "post_x");
    assert.equal(replies.length, 4);
    assert.equal(posts.length, 6);
    const [first, second, third] = replies;
    assert.ok(first !== undefined && second !== undefined && third !== undefined);

    const approved = await jsonRequest<{ ok: boolean; message: string; draft: { status: string } }>(
      `${url}api/drafts/${first.id}/decision`,
      post({ action: "approve" })
    );
    assert.equal(approved.status, 200);
    assert.equal(approved.body.ok, true);
    assert.equal(approved.body.draft.status, "approved");
    assert.match(approved.body.message, /Nothing was sent/);

    const edited = await jsonRequest<{ ok: boolean; message: string; draft: { status: string; body: string } }>(
      `${url}api/drafts/${second.id}/decision`,
      post({ action: "edit", body: "My own reply text." })
    );
    assert.equal(edited.status, 200);
    assert.equal(edited.body.ok, true);
    assert.equal(edited.body.draft.status, "approved");
    assert.equal(edited.body.draft.body, "My own reply text.");
    assert.match(edited.body.message, /Nothing was sent/);

    const emptyEdit = await jsonRequest<{ ok: boolean; message: string }>(
      `${url}api/drafts/${third.id}/decision`,
      post({ action: "edit", body: "   " })
    );
    assert.equal(emptyEdit.status, 400);
    assert.equal(emptyEdit.body.ok, false);

    const rejected = await jsonRequest<{ ok: boolean; message: string; draft: { status: string } }>(
      `${url}api/drafts/${third.id}/decision`,
      post({ action: "reject" })
    );
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.ok, true);
    assert.equal(rejected.body.draft.status, "rejected");
    assert.match(rejected.body.message, /Nothing was sent/);

    const approveRejected = await jsonRequest<{ ok: boolean; message: string }>(
      `${url}api/drafts/${third.id}/decision`,
      post({ action: "approve" })
    );
    assert.equal(approveRejected.status, 400);
    assert.equal(approveRejected.body.ok, false);
    assert.match(approveRejected.body.message, /rejected/);

    const missing = await jsonRequest<{ ok: boolean }>(`${url}api/drafts/draft_missing/decision`, post({ action: "approve" }));
    assert.equal(missing.status, 400);
    assert.equal(missing.body.ok, false);

    const postDraft = posts[0];
    assert.ok(postDraft !== undefined);
    const approvedPost = await jsonRequest<{ ok: boolean; message: string; draft: { status: string; kind: string } }>(
      `${url}api/drafts/${postDraft.id}/decision`,
      post({ action: "approve" })
    );
    assert.equal(approvedPost.status, 200);
    assert.equal(approvedPost.body.ok, true);
    assert.equal(approvedPost.body.draft.status, "approved");
    assert.match(approvedPost.body.message, /Nothing was sent/);
    assert.match(approvedPost.body.message, /never posts/);

    const statusUpdate = await jsonRequest<{ ok: boolean; status: string }>(
      `${url}api/opportunities/opp_fake-mail-001/status`,
      post({ status: "applied" })
    );
    assert.equal(statusUpdate.status, 200);
    assert.equal(statusUpdate.body.status, "applied");
    const badStatus = await jsonRequest<{ ok: boolean }>(
      `${url}api/opportunities/opp_fake-mail-001/status`,
      post({ status: "lost" })
    );
    assert.equal(badStatus.status, 400);
    const missingStatus = await jsonRequest<{ ok: boolean }>(
      `${url}api/opportunities/opp_missing/status`,
      post({ status: "applied" })
    );
    assert.equal(missingStatus.status, 404);

    const calendar = await fetch(`${url}api/calendar.ics`);
    assert.equal(calendar.status, 200);
    assert.match(calendar.headers.get("content-type") ?? "", /text\/calendar/);
    const ics = await calendar.text();
    assert.match(ics, /BEGIN:VCALENDAR/);
    assert.match(ics, /END:VCALENDAR/);
    assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 3);
    assert.match(ics, /SUMMARY:Deadline: National Case Cup 2027/);
    assert.match(ics, /Status: applied/);

    const baseline = await jsonRequest<{ ok: boolean; baselineMinutes: number }>(
      `${url}api/baseline`,
      post({ minutes: 45 })
    );
    assert.equal(baseline.status, 200);
    assert.equal(baseline.body.baselineMinutes, 45);

    const badBaseline = await jsonRequest<{ ok: boolean }>(`${url}api/baseline`, post({ minutes: -3 }));
    assert.equal(badBaseline.status, 400);

    const gmailRun = await jsonRequest<{ ok: boolean; error: string }>(`${url}api/run`, post({ source: "gmail" }));
    assert.equal(gmailRun.status, 400);
    assert.match(gmailRun.body.error, /Gmail is not connected/);

    const poll = await jsonRequest<{ ok: boolean; checked: number; message: string }>(`${url}api/poll`, post({}));
    assert.equal(poll.status, 200);
    assert.equal(poll.body.checked, 0);
    assert.match(poll.body.message, /Telegram is not set/);

    const finalState = await jsonRequest<DeskState>(`${url}api/state`);
    assert.equal(finalState.body.baselineMinutes, 45);
    assert.equal(finalState.body.stats.draftsByStatus.approved, 3);
    assert.equal(finalState.body.stats.draftsByStatus.rejected, 1);
    assert.equal(finalState.body.stats.draftsByStatus.pending, 6);
    const oppOne = finalState.body.opportunities.find((item) => item.id === "opp_fake-mail-001");
    assert.equal(oppOne?.status, "applied");
    assert.equal(finalState.body.stats.prepKits, 4);

    const imported = await jsonRequest<{ ok: boolean; imported: number; message: string }>(
      `${url}api/import`,
      post({
        emails: [
          {
            from: "Talent Team <talent@beta.example>",
            subject: "Design Intern role at Beta Labs",
            body: "Role: Design Intern\nDeadline: 2027-02-01\nApply: https://beta.example/apply"
          }
        ]
      })
    );
    assert.equal(imported.status, 200);
    assert.equal(imported.body.ok, true);
    assert.equal(imported.body.imported, 1);
    assert.match(imported.body.message, /Run the desk/);

    const afterImport = await jsonRequest<DeskState>(`${url}api/state`);
    assert.equal(afterImport.body.stats.emails, 6);
    assert.equal(afterImport.body.emails.filter((email) => email.source === "imported").length, 1);

    const badImport = await jsonRequest<{ ok: boolean }>(
      `${url}api/import`,
      post({ emails: [{ from: "x", subject: "", body: "" }] })
    );
    assert.equal(badImport.status, 400);
    const emptyImport = await jsonRequest<{ ok: boolean }>(`${url}api/import`, post({ emails: [] }));
    assert.equal(emptyImport.status, 400);

    const rerun = await jsonRequest<{ ok: boolean; summary: { processed: number } }>(
      `${url}api/run`,
      post({ source: "fake", dryRun: true })
    );
    assert.equal(rerun.status, 200);
    assert.equal(rerun.body.summary.processed, 1);
    const afterRerun = await jsonRequest<DeskState>(`${url}api/state`);
    assert.equal(afterRerun.body.stats.prepKits, 5);
    assert.equal(afterRerun.body.emails.filter((email) => email.source === "imported").length, 1);

    const unknown = await jsonRequest<{ ok: boolean }>(`${url}api/nope`);
    assert.equal(unknown.status, 404);
  } finally {
    await desk.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
