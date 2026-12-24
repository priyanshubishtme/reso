# Night Shift hackathon - checklist and owner steps

Hackathon: **Night Shift** by WeMakeDevs, Sonar and Future AGI.
Project: **Opportunity Desk** (see PRD.md).
Submission deadline printed in the hackathon page: **Wednesday, 23 December 2026,
11:59 PM IST** - confirm the current deadline on the WeMakeDevs project page.

This file separates what is done in the repo from what only the owner can do.
Nothing below claims a step is done unless it was done and checked.
The short submission pack (ENV list, links, exact commands) is in
[SUBMISSION.md](SUBMISSION.md).

## What is done and checked

| Item | Status | Evidence / command |
| --- | --- | --- |
| Public GitHub repo | Done | https://github.com/priyanshubishtme/reso |
| Phase 0 research with sources and verdict | Done | `RESEARCH.md` |
| Omega agent team: Milo (Collector), Tara (Triage), Rex (Researcher), Cora (Coach), Wren (Writer), Mika (Marketer), Rhea (Reporter) | Done, offline verified | `src/agents.ts`, `src/workflow/pipeline.ts`, `src/workflow/digest.ts`, `src/workflow/tools.ts` |
| Coach prep kits, Marketer LinkedIn/X post drafts, Timeline status + `.ics` export | Done, verified offline and in headless Edge | `src/rules.ts`, `src/db.ts`, `src/web.ts`, `tests/night-shift.test.ts`, `tests/web.test.ts`; see `docs/FEATURES-RESEARCH.md` |
| Model, keys and 24/7 docs + background files | Done (configs not run on a server here) | `docs/HOW-THE-MODEL-WORKS.md`, `docs/RUNNING-24-7.md`, `deploy/` |
| Durable checkpoints + resume without repeating finished work | Done, verified with real SIGKILL | `npm run crash-test`; logs in `runs/crash-demo/` |
| Fake-data demo cycle, morning report file | Done, verified | `npm run demo`; logs `runs/demo-*.log`; report `reports/morning-<date>.md` |
| Pull-the-plug test | Done, verified | `npm test` (includes `tests/crash.test.ts`), `npm run crash-test` |
| 43 offline tests + TypeScript check | Passing | `npm run check` (checked on Node 26.15) |
| CI workflow for Node 22.18 | Added, not run on GitHub yet | `.github/workflows/ci.yml` - push triggers it; check the Actions tab |
| SonarQube Cloud config | Prepared, not connected | `sonar-project.properties`; owner must import repo and check the quality gate |
| Gmail read + draft client, least access, never sends | Implemented, tested with mocks; live not tested | `src/gmail.ts`, `tests/gmail.test.ts`; needs your Google credentials |
| Telegram approval flow (Approve / Edit / Reject) | Implemented, tested with fake transport; live not tested | `src/approvals.ts`, `src/telegram.ts`; needs your bot token and chat id |
| Researcher agent with sources and build/skip verdict | Implemented, verified on fixtures; live search not tested | `src/search.ts`, `src/workflow/tools.ts`; add `TAVILY_API_KEY` for live search |
| Timestamped logs in `runs/`, no private mail | Done | logger whitelist + redaction; tests check sample bodies never appear |
| Landing page (cream paper + ink theme from the reference art: crew hull of 8 ink window portraits, live desk preview, 7-step night route, 8 crew cards with quotes, safety gate, model/keys/background columns, start steps) | Done, live-tested in headless Edge at 1440x900 and 390x844 | `site/index.html`, `site/crew.js`, `site/app.css`, `docs/site-*.png`; run `npm run site` |
| Live desk website (run agents, 8-step avatar pipeline, inbox, research, prep kits, grouped drafts, timeline with status + `.ics`, report, import mail, setup with key/model/background blocks) | Done, live-tested in headless Edge at 1440x900 and 390x844 | `site/desk.html`, `src/web.ts`, `tests/web.test.ts`; `npm run site` then open `/desk.html` |
| Omega packages used and verified | Done | `@future-agi/omega-core`, `omega-sdk`, `omega-memory`; workflows, steps, runner, checkpoints, model provider, memory |
| Demo video (2:00, captioned, no audio) | Draft recorded from the real site and real CLI output; it predates the crew characters and Prep/Timeline tabs | `docs/demo/opportunity-desk-demo.mp4`; script in `docs/DEMO_VIDEO.md`; add a Tirion clip and re-record if needed |
| Tirion build / review | **Not done** | Tirion CLI is not installed on this computer; the repo is ready for it |

## What the owner must still do (required for judging)

### 1. Connect SonarQube Cloud and get a passing quality gate on `main`

1. Sign up / sign in at SonarQube Cloud with GitHub (free for public repositories).
2. Import `priyanshubishtme/reso`.
3. Check that automatic analysis runs on `main`. If the assigned project key or
   organization differs from `priyanshubishtme_reso` / `priyanshubishtme`, update
   `sonar-project.properties` and push.
4. Open the quality gate. If it fails, send the issue list here. Do not claim it passes
   before you see it pass on `main`.
5. Copy the public project link into your submission.

### 2. Use Tirion

The Tirion CLI was not installed in the build environment, so **Tirion was not used to
build this project**. The project is structured for it: small typed modules, tests,
`.env.example`, README, CI, Sonar config.

1. Install Tirion from the hackathon page or https://www.tirion.dev.
2. Open this folder in Tirion. Ask it to review/fix SonarQube issues or improve one
   small piece at a time. Commit as you go.
3. Record a short clip of Tirion working in the repo for the demo video.

### 3. Run the 6-hour unattended night shift and keep the log

A real 6-hour run was started on 2026-12-24 at 04:14:22 UTC and finished at
10:14:22 UTC (15:44 IST):

```bash
node src/cli.ts night-shift --source fake --hours 6 --interval 15 --dry-run --quiet
```

- Log files: `runs/night-shift-2026-12-24T04-14-22Z.log` and `.jsonl` (sanitized: no
  mail bodies, subjects, addresses or tokens). The final line is
  `night_shift.end cycles=24 processed=0 failed=0 durationMinutes=360`.
- The completed log is committed and pushed. `grep -c "night_shift.end"` returns 1.

To run it again (for example on real Gmail with keys in `.env`):

```bash
npm run check
node src/cli.ts baseline 45                         # optional baseline
npm run gmail-night-shift -- --interval 15          # real Gmail, 6 hours
npm run night-shift -- --hours 6 --interval 15 --dry-run   # sample inbox, 6 hours
```

Leave it running for 6 hours. Do not close the terminal.

### 4. Demo video (3 minutes or less)

A 2:00 captioned draft is recorded: `docs/demo/opportunity-desk-demo.mp4`. It uses
real screenshots of the landing page, the live desk (run, research, approve, edit,
reject, report, setup), the real `npm run crash-test` output, `npm run demo`/
`npm run status` output and the running 6-hour log. It has captions and no audio.
It does **not** show Tirion or live Gmail/Telegram because neither was available here.
Add those clips and re-record if the rules require them.

Full shot list and narration: [docs/DEMO_VIDEO.md](docs/DEMO_VIDEO.md). Short version:

1. (0:00-0:20) Landing page (`npm run site`): hero, crew cards, safety gate.
2. (0:20-1:05) Live desk (`/desk.html`): click **Run the desk**, show inbox, research
   with source links, approve one draft, edit another, reject a third, show the morning
   report and the setup tab (key status, activity log).
3. (1:05-1:25) `npm run demo`, `npm run status`, `npm run report`.
4. (1:25-1:50) `npm run crash-test`: the real kill, the checkpoint and the resume.
5. (1:50-2:15) Six-hour log tail (`runs/night-shift-*.log`) and, if keys are set, a
   Gmail draft created on approval (nothing sent).
6. (2:15-2:35) Tirion clip (if you installed it) and the SonarQube Cloud gate.
7. (2:35-2:50) Close: what the agents did, what was not tested live, next step.

Keep it honest: say that the offline model is a deterministic stand-in, and do not say
Tirion built code unless you recorded it doing so.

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
  The live desk hides Gmail as a source until the keys are set in `.env`.
- **Tirion was not used** in this environment. **SonarQube Cloud is not connected yet.**
  Both are judging items and need the owner.
- The website was checked in Chromium (preview panel and headless Edge) at 1440x900 and
  390x844, not in Firefox or Safari. It needs no CDN or internet: fonts and styles are
  served locally from `site/`.
- The 6-hour log is a real run on the sample inbox, not on real Gmail, unless you rerun
  it with Gmail keys set.
- V2/V3 PRD ideas repo explainer, WhatsApp helper and design helper are not built. LinkedIn and X post drafts (Mika) are built as pending drafts only; approving one never posts it.
- When the laptop is shut down the agents do not run. Saved data resumes on the next run. Background options are in `docs/RUNNING-24-7.md` (`deploy/start-night-shift.ps1` on Windows, `deploy/opportunity-desk.service` on a Linux server).
