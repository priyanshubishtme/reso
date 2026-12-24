# Opportunity Desk

One AI agent team for a student who chases hackathons and jobs.

It reads your opportunity email, marks each mail as **urgent**, **opportunity** or
**ignore**, researches every opportunity with source links and a **build / skip**
verdict, drafts replies, and sends a short **morning report** with
**Approve / Edit / Reject** buttons on Telegram.

**Nothing is sent or posted without your approval.** API keys stay in `.env`.

Built for the **Night Shift hackathon** (WeMakeDevs · Sonar · Future AGI) with
[Omega](https://github.com/future-agi/omega), TypeScript on Node.js 22.18+, and
configuration for **SonarQube Cloud** and **Tirion** checks. See
[HACKATHON.md](HACKATHON.md) for the submission checklist and the steps that only the
owner can do (6-hour run, demo video, social posts, feedback form).

- Product requirements: [PRD.md](PRD.md)
- Phase 0 research and build/skip verdict: [RESEARCH.md](RESEARCH.md)
- Hackathon submission status and owner steps: [SUBMISSION.md](SUBMISSION.md), [HACKATHON.md](HACKATHON.md)
- Website: landing page [`site/index.html`](site/index.html) and live desk [`site/desk.html`](site/desk.html) (see [Website: landing page and live desk](#website-landing-page-and-live-desk))
- Demo video (2:00, captioned, from the live site and real command output, no audio): [`docs/demo/opportunity-desk-demo.mp4`](docs/demo/opportunity-desk-demo.mp4)
- Video shot list and narration: [docs/DEMO_VIDEO.md](docs/DEMO_VIDEO.md)

## How the team works

| Role | What it does | Omega part |
| --- | --- | --- |
| Collector | Wakes on a schedule, reads new mail (fake fixtures or Gmail) and saves each mail once | `collect_context` tool step + `collectEmails` |
| Triage agent | Marks each item as urgent, opportunity or ignore and extracts title, org, link and deadline | `agentStep` + `save_triage` tool step |
| Researcher agent | Searches the web, records source links, competitors and gaps, and gives a build or skip verdict | `collect_sources` + `agentStep` + `save_research` tool step |
| Writer agent | Drafts a reply for urgent and opportunity mail. Never has tools and never sends | `agentStep` + `save_draft` tool step |
| Reporter agent | Writes the morning report and sends it with draft buttons to Telegram, or writes a report file | `digest_facts` + `agentStep` + `deliver_digest` tool step |
| Approval handler | Handles Approve, Edit and Reject from the allowed Telegram chat only | `src/approvals.ts` |

Every email runs through its own Omega workflow (`defineWorkflow` +
`AgentWorkflowRunner`, following Omega cookbook recipes 39 and 41). The workflow takes
a checkpoint after each step and writes it to disk before the next step starts. If the
process stops in the middle of a job, a restart resumes from the saved checkpoint.
Finished steps do not run again, and all tools use idempotent upserts in SQLite.

Sequence for one email:

```text
input -> collect_context -> triage_agent -> save_triage -> collect_sources
      -> researcher_agent -> save_research -> writer_agent -> save_draft -> final
```

Morning report workflow:

```text
input -> digest_facts -> reporter_agent -> deliver_digest -> final
```

### Model

- **Default (no API key):** the built-in offline rule model `local-rules` plays the
  four agents deterministically. Demo, tests and the crash test use it, so they need no
  network and no key.
- **Real model or Ollama:** set `OMEGA_MODEL` (for example `openai:gpt-4o-mini`) and
  the matching key in `.env`. The app calls Omega's `createProviderFromModel` and, if
  that fails, logs a warning and falls back to `local-rules`. Omega resolves vendor
  keys and OpenAI-compatible endpoints itself; see the
  [Omega docs](https://docs.futureagi.com/docs/omega/).

Agents are offered **no tools** (`tools: []`). Text from emails and web pages is
wrapped in untrusted-data tags in every prompt and is treated as data, never as
instructions.

## Quick start

Requirements: **Node.js 22.18 or later** (`node -v`), npm, Git. Tested with Node 26.15
on Windows and configured for Node 22.18 in CI.

```bash
npm install
npm run check        # typecheck + 42 offline tests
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
1 ignore, 3 researched opportunities (all `build` with 2 source links each), 4 pending
drafts, 1 morning report, 0 messages sent.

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

Common flags: `--data-dir`, `--runs-dir`, `--reports-dir`, `--run-id`, `--quiet`,
`--model <vendor:model>`, `--hang-agent <triage|researcher|writer|reporter>` (demo/test
only), `--dry-run` (never call Telegram even if configured).

The morning report is due at `DIGEST_HOUR` (local hour, default 8). `--once` forces it
immediately. In a long run, the next cycle after `DIGEST_HOUR` delivers that day's
report once.

## Website: landing page and live desk

`npm run site` starts one local server (`src/web.ts`, 127.0.0.1 only) that serves the
website and a small JSON API. Both pages share one clean, readable theme in
[`site/app.css`](site/app.css): soft off-white background, white cards, ink text, blue
accent, large type and clear labels. No external CDN or 3D library is needed.

- Landing page: <http://127.0.0.1:4173/>
- Live desk (the working app): <http://127.0.0.1:4173/desk.html>

### Landing page

The landing page is a single file: [`site/index.html`](site/index.html). It explains the
product in plain words, with a visual mock of the live desk in the hero, an icon card
for each step, six crew cards and the safety gate. Every button opens the live desk.

![Opportunity Desk landing page](docs/site-intro.png)

| Section | What is on it |
| --- | --- |
| Hero | Headline, short plain-English summary, two buttons ("Run the desk" and "See how it works"), three proof points and a visual mock of a finished desk run with a draft waiting at the approval gate |
| How it works | Five numbered cards (Collector, Triage, Researcher, Writer, Reporter), each with an icon and one short job, plus the "your turn" approval band |
| The crew | Six cards with icons: Collector, Triage, Researcher, Writer, Reporter and You, each with its job and sample output |
| Safety gate | The big rule "Nothing is sent or posted without your approval" and four safety rules |
| Try it now | Three steps and the terminal commands to start the local site |

![Crew section](docs/site-crew.png)
![Gate section](docs/site-gate.png)

- Plain HTML and CSS with `site/app.css`; no framework, no build step, no external
  requests. Fonts come from `site/fonts.css`.

### Live desk: use the agents from the browser

Open <http://127.0.0.1:4173/desk.html>. This is the product in the browser. It uses the
same `DeskSession`, SQLite database and Omega workflows as the command line, so what
you do on the page is the real agent run and the real approval records.

![Live desk: inbox after a run](docs/desk-inbox.png)

| Part | What you can do |
| --- | --- |
| Run the desk | Pick the inbox source (sample inbox, or Gmail when the keys are set), tick "Keep delivery in the browser" for a dry run, then click **Run the desk**. One click runs the full cycle: Collector, Triage, Researcher, Writer, Reporter and the morning report |
| Agent pipeline | A visual strip of six steps (Collector, Triage, Researcher, Writer, Reporter, You approve). Each step lights up while a cycle runs, then shows its real count: mails, sorted, researched, drafts, report and drafts waiting for you |
| Totals + charts | Mails collected, opportunity, researched, drafts pending, urgent, ignore, build verdicts and "sent by agents" (always 0), plus two visual bars for the triage split and research verdicts |
| Inbox | Every collected mail with its triage badge, reason, deadline, opportunity and the full message text. Filter buttons: All, Urgent, Opportunity, Ignore |
| Research | Each opportunity with its build/skip verdict, summary, competitors, gaps and clickable source links |
| Drafts | Edit the text in the box, then **Approve**, **Save edit & approve**, **Reject** or **Copy text**. Approve creates a Gmail draft only when Gmail is connected. Nothing is sent |
| Morning report | The latest report, rendered from the stored text, with a copy button |
| Import | Add your own opportunity mail. Paste one email (From, Subject, Message) or upload/paste a JSON list (`from`, `subject`, `body`, optional `receivedAt`), then optionally run the desk on it at once. Up to 50 emails at a time |
| Setup | Which keys are connected (Gmail, Telegram, research, model), the baseline form, the sanitized activity log of the latest run and the terminal commands |
| Check Telegram approvals | Polls Telegram once for Approve / Edit / Reject callbacks when a bot is set |

![Research tab](docs/desk-research.png)
![Drafts tab with approve, edit and reject](docs/desk-drafts.png)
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
5. Checks that completed steps did not run again (one effect each), `save_research` and
   `save_draft` ran after resume, all step effects are unique, 4 drafts and 1 morning
   report exist, and no email text leaked into the logs.

Sample output from the committed run (see `runs/crash-demo/`):

```text
crash: killed pid 28384 (SIGKILL) while the researcher agent was running on fake-mail-001
checkpoint: phase=after_superstep superstep=4 completed=[input, collect_context, triage_agent, save_triage, collect_sources] next=[researcher_agent]
resume: exit 0; checkpoint finished; started at [researcher_agent]
  kept collect_context=1 for fake-mail-001 (not repeated)
  kept save_triage=1 for fake-mail-001 (not repeated)
  kept collect_sources=1 for fake-mail-001 (not repeated)
  ran after resume: save_research, save_draft for fake-mail-001
all 5 emails processed: unique step effects=27, drafts saved=4, morning report=morning-2026-12-24.md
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
- V2/V3 PRD features (social posts, repo explainer, WhatsApp helper, design helper) are
  **not** built in this version.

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
  web.ts           local website server + JSON API for the live desk (npm run site)
scripts/crash-test.mjs   pull-the-plug test
site/index.html    single-file landing page (no build step)
site/desk.html     live desk app: run the agents, import mail and approve drafts in the browser
site/app.css       shared theme for the landing page and the live desk
site/fonts.css     shared font faces
docs/              screenshots and demo video (docs/demo/) used in this README
fixtures/          fake emails and fake search results (.example domains only)
tests/             42 offline tests (node:test)
runs/              timestamped sanitized logs kept for the hackathon
```

Omega names used (`AgentWorkflowRunner`, `OmegaRuntime`, `ProviderRegistry`,
`ToolRegistry`, `agentStep`, `defineWorkflow`, `inputStep`, `outputStep`, `tool`,
`toolStep`, `createProviderFromModel`, `FileMemoryStore`) were checked against the
installed packages `@future-agi/omega-core@1.9.0`, `@future-agi/omega-sdk@1.9.0` and
`@future-agi/omega-memory@1.9.0`, and follow cookbook recipes 39 and 41. Nothing is
installed from the `@omega` scope.

## Checks, SonarQube Cloud and Tirion

```bash
npm run check       # tsc --noEmit + node --test (42 tests, offline)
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

- Live Gmail, Telegram, Tavily and paid model calls were not tested here (no
  credentials). All are covered by mocked tests.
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

## License

MIT. See [LICENSE](LICENSE).
