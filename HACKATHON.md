# Night Shift hackathon - checklist and owner steps

Hackathon: **Night Shift** by WeMakeDevs, Sonar and Future AGI.
Project: **Opportunity Desk** (see PRD.md). Submission deadline printed in the
hackathon page: **Wednesday, 23 December 2026, 11:59 PM IST** - confirm the current
deadline on the WeMakeDevs project page before you submit.

This file separates what is done in the repo from what only the owner can do.
Nothing below claims a step is done unless it was done and checked.

## What is done and checked

| Item | Status | Evidence / command |
| --- | --- | --- |
| Public GitHub repo | Done | https://github.com/priyanshubishtme/reso |
| Phase 0 research with sources and verdict | Done | `RESEARCH.md` |
| Omega agent team (Collector, Triage, Researcher, Writer, Reporter) | Done, offline verified | `src/agents.ts`, `src/workflow/pipeline.ts`, `src/workflow/digest.ts` |
| Durable checkpoints + resume without repeating finished work | Done, verified with real SIGKILL | `npm run crash-test`; logs in `runs/crash-demo/` |
| Fake-data demo cycle, morning report file | Done, verified | `npm run demo`; logs `runs/demo-*.log`; report `reports/morning-<date>.md` |
| Pull-the-plug test | Done, verified | `npm test` (includes `tests/crash.test.ts`), `npm run crash-test` |
| 41 offline tests + TypeScript check | Passing | `npm run check` (checked on Node 26.15) |
| CI workflow for Node 22.18 | Added, not run on GitHub yet | `.github/workflows/ci.yml` - push triggers it; check the Actions tab |
| SonarQube Cloud config | Prepared, not connected | `sonar-project.properties`; owner must import repo and check the quality gate |
| Gmail read + draft client, least access, never sends | Implemented, tested with mocks; live not tested | `src/gmail.ts`, `tests/gmail.test.ts`; needs your Google credentials |
| Telegram approval flow (Approve / Edit / Reject) | Implemented, tested with fake transport; live not tested | `src/approvals.ts`, `src/telegram.ts`; needs your bot token and chat id |
| Researcher agent with sources and build/skip verdict | Implemented, verified on fixtures; live search not tested | `src/search.ts`, `src/workflow/tools.ts`; add `TAVILY_API_KEY` for live search |
| Timestamped logs in `runs/`, no private mail | Done | logger whitelist + redaction; tests check sample bodies never appear |
| Landing page (hero, airplane crew, safety gate) | Done, live-tested in headless Edge at 1440x900 and 390x844 | `site/index.html`, `docs/site-*.png`; run `npm run site` |

## What the owner must still do (required for judging)

### 1. Connect SonarQube Cloud and get a passing quality gate on `main`

1. Sign up / sign in at SonarQube Cloud with GitHub (free for public repositories).
2. Import `priyanshubishtme/reso`.
3. Check that automatic analysis runs on `main`. If the assigned project key or
   organization differs from `priyanshubishtme_reso` / `priyanshubishtme`, update
   `sonar-project.properties` and push.
4. Open the quality gate. Fix any issues it reports locally, run `npm run check`, commit
   and push again.
5. Copy the public project link into your submission.

### 2. Build/verify with Tirion

The Tirion CLI was not installed in the build environment. The project is structured for
Tirion: small typed modules, tests, `.env.example`, README, CI, Sonar config.

1. Install Tirion from https://www.tirion.dev (desktop app, or the install command from
   the hackathon page).
2. Open this folder in Tirion. Ask it to review/fix SonarQube issues or improve one
   small piece at a time. Commit as you go.
3. Record a short clip of Tirion working in the repo for the demo video.

### 3. Run the 6-hour unattended night shift and keep the log

The repo does not contain a fake 6-hour log. You must do a real run during the
hackathon.

```bash
npm run check
# Optional: record your baseline first
node src/cli.ts baseline 45
# Safe fake-data run (no keys, no messages sent):
npm run night-shift -- --hours 6 --interval 15 --dry-run
# Or with real Gmail:
npm run gmail-night-shift -- --interval 15
```

- Leave it running for at least 6 hours. Do not close the terminal.
- Logs are written to `runs/night-shift-<timestamp>.log` and `.jsonl`. They contain no
  mail bodies, subjects, addresses or tokens.
- Commit the log file only (not `data/` or `.env`):

```bash
git add runs/night-shift-*.log runs/night-shift-*.jsonl
git commit -m "chore: add 6-hour night shift run log"
git push
```

- The digest is delivered after `DIGEST_HOUR` (default 8, local time). You can also run
  `npm run report` in the morning, or run
  `node src/cli.ts night-shift --once --source gmail --dry-run` to build the report.
- If you use Gmail and Telegram, run `npm run listen` in another terminal in the morning
  to approve drafts (or keep the night shift running through the morning).

### 4. Record the demo video (3 minutes or less)

Suggested shot list:

1. (0:00-0:30) Open the landing page (`npm run site`, http://127.0.0.1:4173/): scroll
   the hero, open the crew airplane (click a window) and the safety gate. Then show the
   repo, README and SonarQube Cloud passing gate; mention Tirion built/reviewed parts
   of the code.
2. (0:30-1:10) `npm run demo`: show the timestamped log, `npm run status` (deadlines and
   build/skip verdicts) and the morning report with honest limits.
3. (1:10-1:50) `npm run crash-test`: show the real SIGKILL, the saved checkpoint, the
   restart and the proof that finished steps were not repeated.
4. (1:50-2:30) Show the 6-hour log, Telegram draft with Approve / Edit / Reject, and the
   Gmail draft created on approval (nothing sent).
5. (2:30-2:50) Close with the 3-minute summary of the morning report and what is next.

Keep it honest: say clearly that the offline model is a deterministic stand-in and
what was not tested live.

### 5. Submit

- Public repo: https://github.com/priyanshubishtme/reso
- SonarQube Cloud project link (quality gate passing on `main`)
- 6-hour run log in `runs/`
- Demo video (3 minutes or less)
- Feedback form on Tirion and Omega (from the hackathon page)
- Social posts on **X** and **LinkedIn** that say it is for the Night Shift hackathon and
  tag **Sonar**, **Future AGI** and **WeMakeDevs**:
  - X: `@SonarSource`, `@FutureAGI_`, `@WeMakeDevs`
  - LinkedIn: Sonar, Future AGI, WeMakeDevs
- Star https://github.com/future-agi/omega for the bonus draw.

## Honest limits in this repo

- Live Gmail, Telegram, Tavily and paid model calls were not verified here (no
  credentials in the build environment). Mock tests cover their request/response logic.
- The project was not built with the Tirion CLI in this environment and was not yet
  imported into SonarQube Cloud. Both steps are required for judging; do them before
  submitting.
- The landing page was checked in Chromium (preview panel and headless Edge) at
  1440x900 and 390x844, not in Firefox or Safari. The 3D robot loads three.js from
  unpkg, so it needs internet; the text and controls work without it.
- V2 and V3 PRD features are not built.
