# Opportunity Desk

One AI agent team for a student who chases hackathons and jobs.

**Where to start**

Run the sample email workflow first. Compare one opportunity with its cited source and inspect the draft before approving any external action. Keep real inbox data out of shared logs.

It reads your opportunity email, marks each mail as **urgent**, **opportunity** or
**ignore**, researches every opportunity with source links and a **build / skip**
verdict, builds a prep kit, drafts replies and social posts, and writes a short
**morning report**. You approve each reply and post. Seven named characters run the
desk: Milo, Tara, Rex, Cora, Wren, Mika and Rhea. You are the approver.

**Nothing is sent or posted without your approval.** API keys stay in `.env`.

Three pages matter most:
- **Landing page** (`/`) explains the product in plain words.
- **Live desk** (`/desk.html`) is the product in the browser: run the team, read the
  inbox, research, prep kits and drafts, and approve or reject each draft.
- **Career hub** (`/hub.html`) is the work around the inbox: real jobs, applications,
  research, news, offers, planner, profile and connections.

The **agent office** (`/office.html`) opens in a new tab when you run a cycle. It
mirrors the live desk and shows the crew at work. Use it two ways: open it from the
live desk with `?watch=1` to replay the last run step by step, or click **Run a
fresh cycle** on the page to start a new one. Nothing is sent or posted from the
office page; approve drafts on the live desk.

Built for the **Night Shift hackathon** (WeMakeDevs · Sonar · Future AGI) with
[Omega](https://github.com/future-agi/omega), TypeScript on Node.js 22.18+, and
configuration for **SonarQube Cloud** and **Tirion** checks. See
[HACKATHON.md](HACKATHON.md) for the submission checklist and the steps that only the
owner can do (6-hour run, demo video, social posts, feedback form).

- Product requirements: [PRD.md](PRD.md)
- Phase 0 research and build/skip verdict: [RESEARCH.md](RESEARCH.md)
- Hackathon submission status and owner steps: [SUBMISSION.md](SUBMISSION.md), [HACKATHON.md](HACKATHON.md)
- Website: landing page [`site/index.html`](site/index.html) and live desk [`site/desk.html`](site/desk.html) (see [Website: landing page and live desk](#website-landing-page-and-live-desk))
- Features research and what was built: [docs/FEATURES-RESEARCH.md](docs/FEATURES-RESEARCH.md)
- Where API keys are used and what the model does: [docs/HOW-THE-MODEL-WORKS.md](docs/HOW-THE-MODEL-WORKS.md)
- Background running and the laptop-off question: [docs/RUNNING-24-7.md](docs/RUNNING-24-7.md)
- Demo video (2:00, captioned, from the live site and real command output, no audio): [`docs/demo/opportunity-desk-demo.mp4`](docs/demo/opportunity-desk-demo.mp4) (recorded before the crew characters and Prep/Timeline tabs were added)
- Video shot list and narration: [docs/DEMO_VIDEO.md](docs/DEMO_VIDEO.md)

## How the team works

| Character | What it does | Omega part |
| --- | --- | --- |
| Milo · Collector (Mail Runner) | Wakes on a schedule, reads new mail (fake fixtures or Gmail) and saves each mail once | `collect_context` tool step + `collectEmails` |
| Tara · Triage agent (Chief Sorter) | Marks each item as urgent, opportunity or ignore and extracts title, org, link and deadline | `agentStep` + `save_triage` tool step |
| Rex · Researcher agent (Fact Checker) | Searches the web, records source links, competitors and gaps, and gives a build or skip verdict | `collect_sources` + `agentStep` + `save_research` tool step |
| Cora · Coach agent (Career Coach) | Builds a prep kit for every urgent mail and opportunity: plan, checklist, likely questions, talking points, questions to ask back | `agentStep` + `save_prep` tool step (`prep_kits` table) |
| Wren · Writer agent (Wordsmith) | Drafts a reply for urgent and opportunity mail. Never has tools and never sends | `agentStep` + `save_draft` tool step (`kind = reply`) |
| Mika · Marketer agent (Megaphone) | Drafts one LinkedIn post and one X post for build verdicts only. Never has tools and never posts | `agentStep` + `save_posts` tool step (`kind = post_linkedin / post_x`) |
| Rhea · Reporter agent (Storyteller) | Writes the morning report and sends it with draft buttons to Telegram, or writes a report file | `digest_facts` + `agentStep` + `deliver_digest` tool step |
| You · Approval handler (The Approver) | Approves, edits or rejects replies and social posts from the live desk or the allowed Telegram chat only | `src/approvals.ts` |

Every email runs through its own Omega workflow (`defineWorkflow` +
`AgentWorkflowRunner`, following Omega cookbook recipes 39 and 41). The workflow takes
a checkpoint after each step and writes it to disk before the next step starts. If the
process stops in the middle of a job, a restart resumes from the saved checkpoint.
Finished steps do not run again, and all tools use idempotent upserts in SQLite.

Sequence for one email:

```text
input -> collect_context -> triage_agent -> save_triage -> collect_sources
      -> researcher_agent -> save_research -> coach_agent -> save_prep
      -> writer_agent -> save_draft -> marketer_agent -> save_posts -> final
```

Morning report workflow:

```text
input -> digest_facts -> reporter_agent -> deliver_digest -> final
```

### Model

- **Default (no API key):** the built-in offline rule model `local-rules` plays all
  seven agents deterministically. Demo, tests and the crash test use it, so they need
  no network and no key.
- **Real model or Ollama:** set `OMEGA_MODEL` (for example `openai:gpt-4o-mini`) and
  the matching vendor key in `.env` (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`,
  `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` or `MISTRAL_API_KEY`). The
  app calls Omega's `createProviderFromModel` and, if that fails, logs a warning and
  falls back to `local-rules`. Omega resolves vendor keys and OpenAI-compatible
  endpoints itself; see the [Omega docs](https://docs.futureagi.com/docs/omega/) and
  [docs/HOW-THE-MODEL-WORKS.md](docs/HOW-THE-MODEL-WORKS.md).
- **When the laptop is off, the desk is off.** The agents run as a Node process on the
  computer that runs the repo. Keep it on with `deploy/start-night-shift.ps1` or run it
  on an always-on Linux server with `deploy/opportunity-desk.service`; see
  [docs/RUNNING-24-7.md](docs/RUNNING-24-7.md).

Agents are offered **no tools** (`tools: []`). Text from emails and web pages is
wrapped in untrusted-data tags in every prompt and is treated as data, never as
instructions.

## Quick start

Requirements: **Node.js 22.18 or later** (`node -v`), npm, Git. Tested with Node 26.15
on Windows and configured for Node 22.18 in CI.

```bash
npm install
npm run check        # typecheck + 43 offline tests
npm run crash-test   # real SIGKILL crash and resume test
npm run demo         # one offline cycle on fake emails, dry-run Telegram
npm run status       # counts, opportunities with deadlines and verdicts, drafts
npm run report       # print the latest morning report
npm run site         # website + live desk at http://127.0.0.1:4173/
```

Then open <http://127.0.0.1:4173/> for the landing page and
<http://127.0.0.1:4173/desk.html> for the live desk. On the live desk, click
**Run the desk** to run the whole agent team from the browser and approve, edit or
reject each draft there. Both need no keys.

`npm run demo` uses `fixtures/emails.sample.json` (fake addresses on `.example`
domains). It writes:

- `data/opportunity-desk.sqlite`: emails, triage, opportunities, research, drafts,
  approvals, digests, deliveries, incidents
- `runs/demo-*.log` and `runs/demo-*.jsonl`: timestamped step log (no mail bodies or
  addresses)
- `reports/morning-<date>.md`: the morning report with all pending drafts
- `data/checkpoints/...`: Omega checkpoints (plain text; never committed)

Expected result on the fake inbox: 5 emails collected, 2 urgent, 2 opportunity,
1 ignore, 3 researched opportunities (all `build` with 2 source links each), 4 prep
kits, 4 reply drafts + 6 social post drafts (LinkedIn and X for the 3 build
verdicts) = 10 pending drafts, 1 morning report, 0 messages sent or posted.

Record your baseline before real use:

```bash
node src/cli.ts baseline 45    # replace 45 with your current minutes per day on mail
```

## Commands

| Command | What it does |
| --- | --- |
| `node src/cli.ts night-shift --once --source fake --dry-run` | One full offline cycle, report file only (`npm run demo`) |
| `node src/cli.ts night-shift --hours 6 --interval 15 --source gmail` | Unattended run for 6 hours; polls Telegram between cycles (`npm run gmail-night-shift`) |
| `node src/cli.ts night-shift --source fake --hours 6 --interval 15 --dry-run` | Same, with fake mail (`npm run night-shift`) |
| `node src/cli.ts listen` | Poll Telegram for Approve / Edit / Reject until Ctrl+C (`npm run listen`) |
| `node src/cli.ts status` | Show counts, deadlines, verdicts and draft status |
| `node src/cli.ts report` | Print the latest morning report |
| `node src/cli.ts baseline <minutes>` | Store your daily mail time baseline |
| `npm test` / `npm run typecheck` / `npm run check` | Offline tests, TypeScript check |
| `npm run crash-test` | Pull-the-plug test (SIGKILL during a job, then resume) |
| `npm run site` | Serve the website and live desk at `http://127.0.0.1:4173/` (use `SITE_PORT` to change the port) |
| `gh auth login` | Sign in to GitHub once so the hub and terminal can use the repo |
| `gh issue create --title 'My issue' --body 'My body'` | Create an issue from the terminal |
| `gh issue list` | List issues in the repo |
| `gh issue view <number>` | Read one issue |
| `powershell -ExecutionPolicy Bypass -File deploy/start-night-shift.ps1` | Windows background launcher for the 6-hour Gmail loop (laptop must stay on) |
| `deploy/opportunity-desk.service` | systemd unit for an always-on Linux server (real 24/7 without your laptop) |

Common flags: `--data-dir`, `--runs-dir`, `--reports-dir`, `--run-id`, `--quiet`,
`--model <vendor:model>`, `--hang-agent <triage|researcher|writer|reporter>` (demo/test
only), `--dry-run` (never call Telegram even if configured).

The morning report is due at `DIGEST_HOUR` (local hour, default 8). `--once` forces it
immediately. In a long run, the next cycle after `DIGEST_HOUR` delivers that day's
report once.

## Website: live desk, agent office and career hub

`npm run site` starts one local server (`src/web.ts`, 127.0.0.1 only) that serves the
website and a small JSON API. All pages share one theme in
[`site/app.css`](site/app.css): warm cream paper with a faint dot grid, black ink line
work, one burnt-orange accent, heavy tight headlines, mono labels and dark pill
buttons. The crew appears as hand-drawn ink portraits inside round window frames
(`site/crew.js`). No external CDN, 3D library or remote font is needed.

- Landing page: <http://127.0.0.1:4173/>
- Live desk (run the cycle, inbox, research, prep kits, drafts, timeline, report,
  import, setup): <http://127.0.0.1:4173/desk.html>
- Agent office (one shared pixel room, opened by **Run the desk** in a new tab, or
  opened on its own to watch a run with `?watch=1`): <http://127.0.0.1:4173/office.html>
- Career hub (jobs, scout, applications, research, news, offers, planner, profile,
  connections): <http://127.0.0.1:4173/hub.html>

The app is two working pages, the live desk and the career hub, plus the agent office
page that opens when you run a cycle. All pages read the same local server. The hub
shows a strip of the last desk totals and the desk links straight to the hub.

The main menu on every page now reads **Home · Run · Watch · Search**: Home goes to the
landing page, Run goes to the live desk, Watch goes to the agent office, and Search
goes to the career hub. The brand mark goes home, each page marks itself active, and
browser Back moves through tabs and pages.

### Landing page

The landing page is a single file: [`site/index.html`](site/index.html). It explains the
product in plain words with an editorial layout: a hero with the crew in round ink
window portraits, a preview of the live desk, a numbered night route for the cycle,
eight crew cards with portraits and quotes, the safety gate, the "Model, keys and
background" columns and the start steps. It has a "Two rooms, one desk" section with a
card for each page, scroll-in reveal motion, a softly moving crew hull and a blinking
caret in the speech bubble. Every main button opens the live desk, the office or the
hub.

![Opportunity Desk landing page](docs/site-intro.png)

| Section | What is on it |
| --- | --- |
| Hero | Orange kicker, big headline with a hand-drawn underline, plain-English summary, three buttons ("Open the live desk", "See the agent office", "Open the career hub"), proof line and the crew hull: eight ink window portraits (Milo, Tara, Rex, Cora, Wren, Mika, Rhea, You) with a speech bubble |
| Two rooms, one desk | Two large cards that explain the two working pages: the live desk and the career hub. The career card has direct shortcuts to Find jobs, Applications, Planner, Offers and Connections. Each card has its own preview and buttons |
| Tonight's desk | A browser-frame preview of the live desk after a run: morning report headline, triage rows, cycle ticks, a reply draft and a social post draft at the approval gate |
| How it works | A numbered night route of seven agents with window portraits: Milo (Mail Runner), Tara (Chief Sorter), Rex (Fact Checker), Cora (Career Coach), Wren (Wordsmith), Mika (Megaphone), Rhea (Storyteller), plus the orange "You · The Approver" row |
| The crew | Eight cards with ink portraits and a quote from each character: Milo, Tara, Rex, Cora, Wren, Mika, Rhea and You, plus role, description and sample output |
| Model, keys and background | Three manual-style columns: where each API key is used, what the model does for each agent, and the honest answer about the laptop being shut down |
| Safety gate | A dark ink band with the big rule "Nothing is sent or posted without your approval" and four safety rules |
| Try it now | Three steps, two buttons and a dark terminal card with the commands to start the local site |

![Tonight's desk preview](docs/site-desk.png)
![How it works route](docs/site-how.png)
![Crew section](docs/site-crew.png)
![Gate section](docs/site-gate.png)
![Model, keys and background](docs/site-power.png)

- Plain HTML and CSS with `site/app.css`; no framework, no build step, no external
  requests. Fonts come from `site/fonts.css`.

### Agent office: one shared room where the crew works

The office is its own page. Click **Run the desk** and the live desk opens
<http://127.0.0.1:4173/office.html?watch=1> in a new tab and starts one real cycle
(the "Work all mail again" box is on by default, so every mail runs the full crew
again; tools upsert, so nothing is duplicated). The office reads the same `/api/live`
log, replays it event by event and shows each agent working in turn. When you open
the office on saved data, every desk shows the last finished cycle instead of sitting
idle. Its **Run a fresh cycle** button starts a cycle from the office itself.

The crew shares **one open-plan floor**: no separate cabins. Milo, Tara, Rex and Cora
sit along the top desks, Wren, Mika, Rhea and You along the bottom, with a rug, water
cooler, plant and coffee table in the middle. Each station has a pixel sprite, a
nameplate, a live action bubble, progress bar, typing arms, a scanning monitor, a
moving paper tray, a steaming cup and a status line. When work passes from one agent
to the next, a paper note flies across the room to the next desk. Agents who are not
working take a short walk in the room. The wall board names the agent working right
now, and the ticker shows the latest sanitized log line.

Click any agent to open its card, which starts on the WORK tab: a to-do list that
ticks off as the agent works, a progress bar, the current action, the active model and
the recent log lines. STATUS shows the to-do count, done count, model and quote. TOOLS
lists the agent's tools. MODEL shows the active model and what it does for that agent.
LOG shows the timestamped run lines. The card also shows mood hearts, level, XP and a
crew battery with a percent label. Settings show the model, seat and gate. Nothing is
sent from this page.

![Pixel office after a cycle](docs/site-office.png)
![Pixel office while agents work](docs/office-active.png)
![Agent cabin card](docs/office-you.png)

### Career hub: jobs, research, news, offers and plans

<http://127.0.0.1:4173/hub.html> holds the work around the inbox, in eight tabs. The
tab bar stays on screen while you scroll, tab changes work with browser Back and
Forward, and the home page links straight to Jobs, Applications, Planner, Offers and
Connections. A strip at the top shows the live desk totals (mail, researched, prep
kits, drafts waiting) and links back to the desk.

The main job-search flow is simple: type a role, see results from three public boards,
open a board link, or use the headless browser scout to read a board and add any role to
the tracker. Scout results and queue items are shown with separate headers and markers, so
you can tell which came from the current scout and which came from the background queue.

| Tab | What it does |
| --- | --- |
| Jobs | Searches the public feeds of Arbeitnow, Remotive and RemoteOK for roles (no key needed), shows source counts and gives direct search links for Internshala, Unstop (jobs and hackathons), LinkedIn Jobs and Apna. The headless browser scout opens a public board (Internshala, Unstop, LinkedIn, Apna or any URL) in headless Edge or Chrome, reads the visible cards and returns links to add. **Run scout in background** sends the same headless scout to the queue, and finished scout jobs list their hits in the queue card with an Add to tracker button. Any role can be added to the tracker |
| Applications | Track every saved role through `saved`, `preparing`, `applied`, `interview`, `offer` or `rejected`. Keep the HR email and notes, and write an HR email draft from your saved profile with copy, Gmail compose, mail app and WhatsApp share buttons |
| Research | Reads Wikipedia articles and a DuckDuckGo summary for a topic and saves a note with the summary, key points and source links. Each note can be removed |
| News | Shows stories from the last 24 hours on Hacker News, ranked by points, with an optional keyword. More news sources are planned for later. |
| Offers | Save student packs, credits, courses or passes with code, expiry and how-to. Offers are ranked by claimed first, then verified, then expiry, with day counts |
| Planner | Next-up list combines tasks, expiring offers and desk deadlines. Add tasks with due dates and priority, or turn a starter plan (documents, driving licence, interview week) into dated tasks. A voice-style plan mode is planned for later. |
| Profile | Name, email, target role, skills, links and resume text, kept in local SQLite for search defaults and HR email drafts |
| Connections | Paste API keys for Gmail (including `GMAIL_USER` + `GMAIL_APP_PASSWORD` for sending), Telegram, GitHub, Tavily and the model. Keys are saved to the local `.env` file, never shown back in the browser, and used by the running server at once. Test buttons check GitHub, Telegram, Gmail and the repo. Non-secret keys such as the repo name and chat id are shown in a “What is saved” preview so you can confirm them. GitHub issues can be created from any tracked role or research note |

![Career hub jobs](docs/site-hub-jobs.png)
![Career hub applications](docs/site-hub-apps.png)
![Career hub planner](docs/site-hub-planner.png)
![Career hub research](docs/site-hub-research.png)
![Career hub offers](docs/site-hub-offers.png)

### Login browser, auto-apply, Gmail send and the background queue

The Applications tab groups its actions into two clear parts:
- **Open and fill**: open the role link in a browser, open a board login window, fill
  the form in the browser, or run auto-apply in the background.
- **Draft and send**: write an HR email draft from your saved profile, copy it, open it
  in Gmail or your mail app, send it via Gmail, or share it on WhatsApp.

- **Login browser**: the Applications tab has login buttons for LinkedIn, Unstop,
  Internshala and Apna. Each opens the login page in a visible Edge or Chrome window
  with its own profile in `data/browser-profile`. Log in there yourself. The hub never
  asks for or stores your password; the browser keeps the session.
- **Fill form / Auto-apply**: each tracked role with a link has "Fill form in browser"
  and "Auto-apply (fill + submit)". The hub reuses the same browser profile to open the
  role page, fills empty fields from your Profile (name, email, phone, city, links,
  skills and a cover note built from your resume text) and, for Auto-apply, clicks the
  submit button. If the page asks for a login it says so. If it sees a captcha it fills
  but does not submit. File uploads are counted and left for you.
- **Background queue**: "Run auto-apply in background" and scout jobs can be queued.
  Jobs run one by one while `npm run site` runs, and the history is saved in
  `data/hub-queue.json`. There is no timer: jobs start when you add them, and a job cut
  off by a server stop is marked failed at the next start.
- **Gmail send**: after a draft is written, "Send via Gmail" sends it after a confirm
  dialog. It uses your Gmail app password or the OAuth trio with the `gmail.send` scope.
  Sending advances `saved`/`preparing` to `applied` and adds a note.
- **WhatsApp**: "Open WhatsApp Web" opens a prefilled chat in your own browser; you
  press send. Automated WhatsApp sending is not built.

What was tested: the form-fill script filled a real HTML form in headless Edge (email,
first and last name, cover note) and clicked its submit button; the login browser opened
a real board login page, stayed running and reported a login wall on apply; the new API
logic is unit-tested with a fake SMTP server and mocked GitHub/Gmail fetches. Real board
forms, a real Gmail send and a real GitHub issue still need your own login and keys, so
they were not tested live.

### Live desk: use the agents from the browser

Open <http://127.0.0.1:4173/desk.html>. This is the product in the browser. It uses the
same `DeskSession`, SQLite database and Omega workflows as the command line, so what
you do on the page is the real agent run and the real approval records.

The first time you open it, a short hint above the Run card walks you through three
steps: run, review, approve. The Run card also shows a **Last run** line after the first
cycle, so you know which run the numbers belong to. Press **Refresh desk** to reload the
state; it updates the inbox, research, drafts, timeline, report and totals only.

If the server is down, the desk shows a plain error message with the command to start it.

![Live desk: inbox after a run](docs/desk-inbox.png)

| Part | What you can do |
| --- | --- |
| Run the desk | Pick the inbox source (sample inbox, or Gmail when the keys are set), tick "Keep delivery in the browser" for a dry run, then click **Run the desk**. One click opens the agent office in a new tab and runs the full cycle: Milo, Tara, Rex, Cora, Wren, Mika, Rhea and the morning report |
| Agent pipeline | A visual strip of eight steps with character avatars (Milo, Tara, Rex, Cora, Wren, Mika, Rhea, You approve). Each step lights up while a cycle runs, then shows its real count: mails, sorted, researched, prep kits, replies, posts, report and drafts waiting for you |
| Totals + charts | Mails collected, opportunity, researched, prep kits, drafts pending, urgent, build verdicts and "sent by agents" (always 0), plus visual bars for the triage split, research verdicts and a desk extras summary |
| Inbox | Every collected mail with its triage badge, reason, deadline, opportunity and the full message text. Filter buttons: All, Urgent, Opportunity, Ignore |
| Research | Each opportunity with its build/skip verdict, summary, competitors, gaps and clickable source links |
| Prep kits | Cora's prep kit per urgent mail or opportunity: coach note, checklist, likely questions, talking points and questions to ask back |
| Drafts | Grouped into **Replies from Wren** and **Social posts from Mika** (LinkedIn / X). Edit the text in the box, then **Approve**, **Save edit & approve**, **Reject** or **Copy text**. Approve creates a Gmail draft only for a reply when Gmail is connected; a post is never posted. Nothing is sent |
| Timeline | Deadlines sorted with live countdowns, a status selector per opportunity (`new`, `planning`, `applied`, `interview`, `offer`, `archived`) and an **Add deadlines to calendar (.ics)** download |
| Morning report | The latest report, rendered from the stored text, with a copy button |
| Import | Add your own opportunity mail. Paste one email (From, Subject, Message) or upload/paste a JSON list (`from`, `subject`, `body`, optional `receivedAt`), then optionally run the desk on it at once. Up to 50 emails at a time |
| Setup | Which keys are connected (Gmail, Telegram, research, model), where each API key is used, what each character's model call does, the laptop-on/off background guide, the baseline form, the sanitized activity log of the latest run and the terminal commands |
| Check Telegram approvals | Polls Telegram once for Approve / Edit / Reject callbacks when a bot is set |

![Research tab](docs/desk-research.png)
![Prep kits tab](docs/desk-prep.png)
![Drafts tab with approve, edit and reject](docs/desk-drafts.png)
![Timeline tab with countdowns, status and calendar export](docs/desk-timeline.png)
![Morning report tab](docs/desk-report.png)
![Import tab](docs/desk-import.png)
![Setup tab](docs/desk-setup.png)
![Mobile desk, 390px wide](docs/desk-mobile.png)

How the local API works (`src/web.ts`):

| Route | Purpose |
| --- | --- |
| `GET /api/state` | Full desk state for the page: totals, mails, triage, research, drafts, report, activity, key status |
| `POST /api/run` | Runs one full cycle (`{ source: "fake" \| "gmail", dryRun: boolean }`) and writes a `runs/web-*.log` |
| `POST /api/drafts/:id/decision` | `{ action: "approve" \| "edit" \| "reject", body?: string }`; same rules as Telegram, never sends |
| `POST /api/poll` | One Telegram approval poll when the bot is set |
| `POST /api/baseline` | `{ minutes: number }` saves the daily mail baseline |
| `POST /api/import` | `{ emails: [{ from?, subject, body, receivedAt? }] }` validates up to 50 emails and saves them as imported mail (source `imported`) for the next run |
| `POST /api/opportunities/:id/status` | `{ status: "new" \| "planning" \| "applied" \| "interview" \| "offer" \| "archived" }`; saves your local status for an opportunity |
| `GET /api/calendar.ics` | Downloads a calendar file (`opportunity-desk.ics`) with one event for each opportunity deadline |
| `GET /api/health` | Server check |

Website limits:

- The server binds to `127.0.0.1` only and has no login. It is a local personal tool;
  do not expose it to the internet.
- Run logs are sanitized. Mail text and addresses stay in SQLite and in the page response.
- Checked in headless Edge (Chromium) at 1440x900 and 390x844, not in Firefox or Safari.
  All tabs and buttons were clicked in that check: run, approve, edit, reject, baseline,
  import (single email and rerun), reload and mobile layout (0px horizontal overflow).
  No console errors.

## Pull-the-plug test (crash safety)

```bash
npm run crash-test
```

`scripts/crash-test.mjs` really kills a child process and restarts it:

1. Starts `night-shift --once` on fake data with the Researcher agent told to hang.
2. Waits until the researcher for the first email starts, then sends **SIGKILL** to the
   whole process.
3. Reads the Omega checkpoint on disk: completed `collect_context`, `triage_agent`,
   `save_triage`, `collect_sources`; next `researcher_agent`.
4. Starts a new process on the same data directory. It resumes at `researcher_agent`.
5. Checks that completed steps did not run again (one effect each), `save_research`,
   `save_prep`, `save_draft` and `save_posts` ran after resume, all step effects are
   unique, 4 reply drafts, 3 social post sets, 4 prep kits and 1 morning report exist,
   and no email text leaked into the logs.

Sample output from the committed run (see `runs/crash-demo/`):

```text
crash: killed pid 58884 (SIGKILL) while the researcher agent was running on fake-mail-001
checkpoint: phase=after_superstep superstep=4 completed=[input, collect_context, triage_agent, save_triage, collect_sources] next=[researcher_agent]
resume: exit 0; checkpoint finished; started at [researcher_agent]
  kept collect_context=1 for fake-mail-001 (not repeated)
  kept save_triage=1 for fake-mail-001 (not repeated)
  kept collect_sources=1 for fake-mail-001 (not repeated)
  ran after resume: save_research, save_prep, save_draft, save_posts for fake-mail-001
all 5 emails processed: unique step effects=37, reply drafts=4, post sets=3, prep kits=4, morning report=morning-2026-12-25.md
pull-the-plug test PASSED
```

**Limit (from Omega docs):** a step that was in flight when the process died runs
again after resume. Finished steps do not. All tools are idempotent: triage and research
upsert by email id, search results are cached, drafts are created once per email, and
Telegram deliveries use a delivery log. A kill in the tiny window after a Telegram send
and before its delivery record is written can resend one message; it never sends email
or social posts.

## Real Gmail (least access)

The Gmail client (`src/gmail.ts`) only calls `users.messages.list`,
`users.messages.get` and `users.drafts.create`. **It has no send method.** Scopes:

- `https://www.googleapis.com/auth/gmail.readonly`
- `https://www.googleapis.com/auth/gmail.compose`

Setup:

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a
   project and enable the **Gmail API**.
2. Configure the OAuth consent screen (External, Testing) and add your own Gmail as a
   test user.
3. Create an OAuth client ID. For a quick personal setup, a Desktop app client works.
4. Get a refresh token for the two scopes above. The
   [OAuth 2.0 Playground](https://developers.google.com/oauthplayground) can do this:
   open the settings gear, tick "Use your own OAuth credentials" and paste your client
   id and secret, authorize the two scopes, then exchange the authorization code for a
   refresh token.
5. Copy `.env.example` to `.env` and set `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`,
   `GMAIL_REFRESH_TOKEN`. Never commit `.env`.
6. Test safely without Telegram first:

```bash
node src/cli.ts night-shift --once --source gmail --dry-run
```

The client reads unread mail from the last two days (`is:unread -from:me newer_than:2d`).
Non-Unstop mail is triaged and drafted too. On **Approve**, if Gmail credentials are
configured, the app creates a Gmail draft in the original thread and records its id;
you open Gmail and send it yourself. Without Gmail credentials, Approve only marks the
draft approved and shows the text to copy.

Live Gmail was **not** called while building this project because no Google credentials
were available. The client, parser, token refresh and draft creation are tested with
mocked HTTP; the first real run is yours.

## Telegram approval

1. Create a bot with [@BotFather](https://t.me/BotFather) and copy the token.
2. Send any message to your bot, then open
   `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` and copy
   `message.chat.id`. Keep the token private.
3. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env`.
4. Run `npm run listen` (or keep `night-shift` running; it polls during sleeps), then
   use the buttons on each draft message:

- **Approve**: marks the draft approved; creates a Gmail draft when Gmail is configured;
  never sends.
- **Edit**: the bot asks for the new text. Send it as your next message; the draft is
  saved and marked approved (not sent).
- **Reject**: marks the draft rejected; it cannot be approved later.
- `/status`: shows counts.

Only updates from `TELEGRAM_CHAT_ID` are accepted; other chats are logged and ignored.
Without Telegram configured, the morning report is written to `reports/` and the draft
text is saved in SQLite.

Live Telegram was **not** called while building this project (no bot token available).
The bot client and all approval flows are tested with a fake transport.

## Research and the build/skip verdict

- A deterministic pre-check reads the email and suggests a category and research hint.
- The Triage agent returns JSON; `parseTriageOutput` validates it and falls back to the
  hint on bad output.
- `collect_sources` searches the web for opportunities only:
  - `fixture`: offline sample results (`fixtures/search.sample.json`) used in fake mode
  - `tavily`: set `TAVILY_API_KEY` and `SEARCH_PROVIDER=tavily`
  - `ddg`: DuckDuckGo Instant Answer API, no key; results can be empty
- Verdict rule: **build** needs at least one `http(s)` source link and an unexpired
  deadline (or no deadline); otherwise **skip** with a reason. The Researcher agent
  writes the summary, competitors and gaps; a `build` claim without sources is forced to
  `skip` by `parseResearchOutput`.
- Unstop tracking reads Unstop notification **emails** only. There is no Unstop
  scraper. Deadline strings like `2027-01-15T18:00:00+05:30`, `15 Jan 2027`,
  `Jan 15, 2027`, `15/01/2027` are parsed; date-only values are treated as 23:59:59 UTC
  for that date. Deadlines within 72 hours make the item `urgent`; passed deadlines
  become `ignore`.
- Fake fixtures are anchored to 24 December 2026 and shift forward by whole days when
  the demo runs on a later date.

## Privacy and safety

- `.env` is ignored by Git. `.env.example` has only comments and non-secret defaults.
- `data/` (SQLite, checkpoints, effects, Omega memory), `reports/` and `coverage/` are
  ignored by Git.
- Logs in `runs/` are sanitized: only ids, counts, categories, verdicts and node names
  are written; keys matching token/secret/body/subject/sender are dropped and token-like
  strings are redacted. Tests assert that sample email bodies and addresses never appear
  in logs.
- Checkpoints and SQLite are plain text on disk, as Omega documents for its run stores.
  Keep `data/` private.
- Nothing is sent or posted: Gmail has no send call; approvals only create a draft or
  mark a local draft; there is no WhatsApp login and no social posting.
- LinkedIn and X post drafts (Mika) are built as approval-gated drafts; approving one
  only marks it approved. There is no social API client and nothing is posted. The
  V2/V3 PRD ideas repo explainer, WhatsApp helper and design helper are **not** built.

## Project layout

```text
src/
  config.ts, logger.ts, types.ts, rules.ts, fixtures.ts
  db.ts            SQLite schema and queries (node:sqlite)
  effects.ts       append-only step-effect evidence for the crash test
  gmail.ts         Gmail REST client: read + create drafts only
  telegram.ts      Telegram Bot API transport
  approvals.ts     Approve / Edit / Reject logic, chat allowlist
  search.ts        fixture, Tavily and DuckDuckGo search providers
  memory.ts        Omega FileMemoryStore wrapper with Windows fallback
  agents.ts        agent specs, prompts, offline local model, live model selection
  workflow/
    pipeline.ts    per-email Omega workflow
    digest.ts      morning report Omega workflow
    tools.ts       idempotent tool steps
    checkpoints.ts atomic checkpoint saver + resume helper
    runtime.ts     ToolRegistry/OmegaRuntime/AgentWorkflowRunner wiring
    digest-facts.ts report facts and local report text
  night-shift.ts   DeskSession: collect, process, digest, approvals, loop
  cli.ts           command line
  hub.ts           profile, applications, research, offers, to-dos, plan templates + job/news/research fetchers
  browser-session.ts login browser (persistent profile) + form fill / auto-submit
  mail.ts          Gmail send: app-password SMTP or Gmail API, MIME builder
  queue.ts         background job queue saved in data/hub-queue.json
  web.ts           local website server + JSON API for the live desk, office and hub (npm run site)
scripts/crash-test.mjs   pull-the-plug test
site/index.html    single-file landing page (no build step)
site/desk.html     live desk app: run the agents, import mail and approve drafts in the browser
site/office.html   agent office: one shared pixel room, opened by Run the desk in a new tab
site/office.js     pixel sprites, office scene, live log replay and cabin cards
site/hub.html      career hub page: jobs, applications, research, news, offers, planner, profile
site/hub.js        career hub logic, drafts and share links
site/app.css       shared theme for all pages
site/fonts.css     shared font faces
site/crew.js       character names, roles, quotes and hand-drawn ink window portraits (window.DESK_CREW, crewAvatar)
docs/              screenshots, demo video (docs/demo/) and feature/model/24-7 guides
deploy/            background run files: start-night-shift.ps1, opportunity-desk.service
fixtures/          fake emails and fake search results (.example domains only)
tests/             63 offline tests (node:test)
runs/              timestamped sanitized logs kept for the hackathon
```

Omega names used (`AgentWorkflowRunner`, `OmegaRuntime`, `ProviderRegistry`,
`ToolRegistry`, `agentStep`, `defineWorkflow`, `inputStep`, `outputStep`, `tool`,
`toolStep`, `createProviderFromModel`, `FileMemoryStore`) were checked against the
installed packages `@future-agi/omega-core@1.9.0`, `@future-agi/omega-sdk@1.9.0` and
`@future-agi/omega-memory@1.9.0`, and follow cookbook recipes 39 and 41. Nothing is
installed from the `@omega` scope.

## GitHub commands

The hub can create GitHub issues from a tracked role or a research note when the
`GITHUB_TOKEN` and `GITHUB_REPO` keys are saved in Connections. You can also use the
same repo from the terminal with the `gh` CLI.

```bash
gh auth login            # sign in to GitHub once
 gh repo view --json name -q .name   # confirm the repo, for example priyanshubishtme/reso
gh issue create --title 'My title' --body 'My body'
gh issue list
gh issue view <number>
```

The hub uses a fine-grained token with Issues: read and write on the repo. It creates
one issue per role or note and shows the issue number and link on that card.

## Checks, SonarQube Cloud and Tirion

```bash
npm run check       # tsc --noEmit + node --test (63 tests, offline)
npm run crash-test  # separate pull-the-plug test
```

- `.github/workflows/ci.yml` runs typecheck, tests and the crash test on Node 22.18 for
  every push to `main`.
- `sonar-project.properties` holds the expected SonarQube Cloud key
  (`priyanshubishtme_reso`). To connect: sign in to
  [SonarQube Cloud](https://sonar.sonarcloud.io/) with GitHub, import
  `priyanshubishtme/reso`, and let
  [automatic analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/automatic-analysis)
  run on `main`. If Sonar assigns a different project key or organization, update the
  properties file. Check that the quality gate passes on `main`. **This was not done in
  the build environment** (no SonarQube Cloud session), so the README does not claim a
  passing gate yet.
- The project is prepared for Tirion (`README`, `.env.example`, tests, CI, clean
  TypeScript). The Tirion CLI was not installed in the build environment, so this
  project was not built with Tirion there. See HACKATHON.md for the owner steps.

## Known limits

- Live Gmail, Telegram, Tavily and live vendor model calls were not tested here (no
  credentials). All are covered by mocked tests; see
  [docs/HOW-THE-MODEL-WORKS.md](docs/HOW-THE-MODEL-WORKS.md).
- When the laptop is shut down the agents do not run (they are a local Node process).
  Saved data and checkpoints wait for the next run. Background options are in
  [docs/RUNNING-24-7.md](docs/RUNNING-24-7.md).
- Omega's `FileMemoryStore` can fail on Windows without Developer Mode because its
  lock uses a symlink. `DeskMemory` catches that and appends to
  `data/memory-fallback.jsonl`; on Linux/macOS/CI it uses Omega Memory.
- The offline `local-rules` model is a deterministic stand-in, not an LLM. It keeps the
  demo and tests free and repeatable; set `OMEGA_MODEL` for real writing.
- Telegram delivery is at-least-once around a crash exactly between send and delivery
  record (see the crash-safety section).
- DuckDuckGo Instant Answer often returns no results for niche hackathons. The verdict
  then stays `skip` with the reason "No source links found". Use Tavily or the fixture
  search for a richer demo.
- The hub's headless scout reads public pages without logging in. It needs Edge or
  Chrome on the computer (set `SCOUT_BROWSER` to choose the browser path). Sites can
  change their markup, ask for a login or show a captcha; then the scout returns
  fewer or no cards. It was tested live with real pages on Internshala, Unstop,
  LinkedIn Jobs and Apna in headless Edge.
- Auto-apply fills forms by matching field labels and names. It was tested on a local
  test form, not on real LinkedIn, Unstop, Internshala or Apna forms. Those sites can
  change markup, use custom dropdowns, captchas, file uploads or extra steps; expect
  to finish some forms by hand in the login browser window. The hub never logs in and
  never stores passwords.
- Gmail sending and GitHub issue creation were tested with a fake SMTP server and
  mocked fetches, not with real keys here. Gmail OAuth needs the `gmail.send` scope;
  the app password path uses smtp.gmail.com:465.
- Automated WhatsApp sending, scheduled runs (a timer or cron), and public hosting are
  not built. The background queue runs only while the local server is running.
- The live desk approval flow still never sends Gmail; only the hub's explicit Send
  button sends. Telegram stays approval-only.
- WhatsApp has no free bot API here, so the hub opens a WhatsApp share link with the
  draft text. Real WhatsApp Business API calls need a Meta business account and
  tokens. Gmail sends/drafts still use the existing approval gate in the live desk.
- The hub's job, news and research tabs need internet access. Tests use mocked feeds;
  the live page was checked in headless Edge with the real public feeds.
- GitHub, calendar, contacts and background execution of the hub actions are not
  automated yet. Calendar export and Telegram approvals still work from the live desk.

## License

MIT. See [LICENSE](LICENSE).
