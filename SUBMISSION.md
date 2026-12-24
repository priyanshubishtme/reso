# Submission pack - Night Shift hackathon

Project: **Opportunity Desk** - an approval-gated Omega agent team that turns
opportunity email into triage, sourced research, prep kits, reply and social post
drafts, and a morning report. Seven named characters run the desk: Milo, Tara, Rex,
Cora, Wren, Mika and Rhea.
Repo: https://github.com/priyanshubishtme/reso
Docs: [HOW-THE-MODEL-WORKS.md](docs/HOW-THE-MODEL-WORKS.md), [RUNNING-24-7.md](docs/RUNNING-24-7.md),
[FEATURES-RESEARCH.md](docs/FEATURES-RESEARCH.md)

This file lists what is ready, what you must do yourself, and the exact ENV values.
Nothing here is marked done unless it was done and checked.

## 1. The four required items

| Required item | Status | Where / what to do |
| --- | --- | --- |
| Public GitHub repo with README | Ready | https://github.com/priyanshubishtme/reso - README explains the agents and how to run them |
| SonarQube Cloud project link, quality gate passing on `main` | **Owner step** (~2 min) | Import the repo at https://sonar.sonarcloud.io/ ; config is in `sonar-project.properties`; see section 4 below |
| Run log of at least 6 hours unattended | **Done** | `runs/night-shift-2026-12-24T04-14-22Z.log` and `.jsonl` are written by a real 6-hour run (2026-12-24 04:14:22Z to 10:14:22Z). The end line has `durationMinutes=360` and the log is committed |
| Demo video, 3 minutes or less | Draft recorded (2:00, captioned, no audio) | `docs/demo/opportunity-desk-demo.mp4` (real site screenshots + real CLI output). Add your Tirion clip and re-record if the rules require it. See section 6 |
| Feedback form on Tirion and Omega | **Owner step** | Link on the hackathon page; takes a few minutes and goes to Sonar and Future AGI |

## 2. ENV - what to put in `.env`

Nothing is required for the offline demo. Copy `.env.example` to `.env` and fill only
what you need. Never commit `.env`.

| Variable | Needed for | How to get it |
| --- | --- | --- |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` | Read real Gmail and create Gmail drafts | Google Cloud Console -> enable Gmail API -> OAuth client (Desktop app) |
| `GMAIL_REFRESH_TOKEN` | Same | OAuth 2.0 Playground with your own client id/secret, scopes `gmail.readonly` + `gmail.compose` |
| `TELEGRAM_BOT_TOKEN` | Approve / edit / reject from Telegram | Create a bot with @BotFather |
| `TELEGRAM_CHAT_ID` | Only this chat is accepted | Send a message to your bot, open `https://api.telegram.org/bot<TOKEN>/getUpdates`, copy `message.chat.id` |
| `TAVILY_API_KEY` | Live web search for the Researcher | https://tavily.com |
| `SEARCH_PROVIDER` | `fixture` (offline samples), `ddg` (no key) or `tavily` | Set to `tavily` with the key above |
| `OMEGA_MODEL` + one vendor key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` / `GOOGLE_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` or `MISTRAL_API_KEY`) | Real LLM writing instead of the offline rule model | Example: `OMEGA_MODEL=openai:gpt-4o-mini`; full key table in `docs/HOW-THE-MODEL-WORKS.md` |
| `MAIL_SOURCE` | Default inbox: `fake` or `gmail` | The live desk page lets you pick per run |
| `SITE_PORT` | Port for `npm run site` (default 4173) | Optional |
| `DIGEST_HOUR`, `NIGHT_SHIFT_HOURS`, `NIGHT_SHIFT_INTERVAL_MINUTES`, `BASELINE_MINUTES_PER_DAY`, `DATA_DIR`, `RUNS_DIR`, `REPORTS_DIR` | App settings | Optional, defaults in `.env.example` |
| `SONAR_TOKEN` | SonarQube Cloud scan from CI | GitHub repo secret only. Automatic analysis needs no token |

After you edit `.env`, restart `npm run site`.

## 3. Test it yourself (2 minutes)

```bash
npm install
npm run check                 # typecheck + 43 offline tests
npm run site                  # http://127.0.0.1:4173/  and  /desk.html
npm run crash-test            # real SIGKILL + resume proof
```

1. Open <http://127.0.0.1:4173/> and click **Open the live desk**.
2. Click **Run the desk** (sample inbox). You get 5 mails, 3 researched, 4 prep kits, 4 reply drafts + 6 social post drafts (10 pending), 1 report, 0 sent or posted.
3. Open **Prep kits**: read Cora's plan, checklist, likely questions, talking points and questions to ask back.
4. Open **Drafts**: replies from Wren and social posts from Mika are grouped. Approve one, edit and save another, reject a third. Approving a post never posts it.
5. Open **Timeline**: see countdowns, change a status, and download the `.ics` calendar file.
6. Open **Morning report** and **Setup** (key status, where keys are used, model, background running, baseline, activity log).
7. With Gmail keys set: pick **Gmail** as the source and run again. Test one cycle first:
   `node src/cli.ts night-shift --once --source gmail --dry-run`

## 4. SonarQube Cloud (owner, ~2 minutes)

1. Sign in at https://sonar.sonarcloud.io/ with GitHub.
2. Import `priyanshubishtme/reso`. Automatic analysis runs on `main`.
3. If the project key or organization differs from `priyanshubishtme_reso` /
   `priyanshubishtme`, update `sonar-project.properties`, run `npm run check`, commit, push.
4. Wait for the analysis, then open the quality gate. Submission link:
   `https://sonarcloud.io/project/overview?id=priyanshubishtme_reso`
   (replace the id if Sonar assigned a different key).
5. If Sonar reports issues, send them here; each fix is small and local.

This was not done from the build environment because there is no SonarQube Cloud login there.
Do not write "quality gate passing" in the submission until you see it pass on `main`.

## 5. Six-hour run log

A real unattended run was started on 2026-12-24 at 04:14:22 UTC:

```bash
node src/cli.ts night-shift --source fake --hours 6 --interval 15 --dry-run --quiet
```

- It runs one full cycle every 15 minutes for 6 hours and writes
  `runs/night-shift-2026-12-24T04-14-22Z.log` and `.jsonl`.
- The log holds timestamps, counts, ids and verdicts only. No mail text or addresses.
- The run completed on 2026-12-24 at 10:14:22 UTC (15:44 IST). The final line is
  `night_shift.end cycles=24 processed=0 failed=0 durationMinutes=360`.
- The Agent team is the same code as the browser desk. The sample inbox is used because
  no Gmail keys are in this build environment. With Gmail keys set, run instead:

```bash
npm run gmail-night-shift -- --interval 15
```

The complete log is committed and pushed. Do not edit timestamps.

## 6. Demo video (3 minutes or less)

A 2:00 captioned draft is in `docs/demo/opportunity-desk-demo.mp4` (no audio). It shows
the landing page, the live desk run, research, approve/edit/reject, the morning report
and setup, then the real `npm run crash-test`, `npm run demo`/`status` output and the
running 6-hour log. It was recorded before the crew characters, Prep kits, Timeline and
Model/keys section were added, so re-record it if the rules require the current UI.
It does not include a Tirion clip or live Gmail/Telegram.

See `docs/DEMO_VIDEO.md` for the full shot list and narration. Key honest point:
the code uses **Omega** for real (workflows, steps, checkpoints, model provider, memory),
but **Tirion was not used** to build it because the Tirion CLI is not installed on this
computer. If the rules require a Tirion clip, install Tirion from the hackathon page,
open this folder, ask it to review one small file, and record that 10-15 second clip for
the video. Do not claim Tirion built code it did not touch.

## 7. What uses Omega and what uses Tirion

**Omega - used and verified.** Packages `@future-agi/omega-core@1.9.0`,
`@future-agi/omega-sdk@1.9.0`, `@future-agi/omega-memory@1.9.0` (no `@omega` scope).

| Omega piece | Where it is used |
| --- | --- |
| `defineWorkflow`, `inputStep`, `outputStep`, `agentStep`, `toolStep` | `src/workflow/pipeline.ts` (one workflow per email), `src/workflow/digest.ts` (morning report) |
| `AgentWorkflowRunner`, `OmegaRuntime`, `ToolRegistry`, `tool` | `src/workflow/runtime.ts` |
| `createProviderFromModel` | `src/agents.ts` (live model when `OMEGA_MODEL` is set, with fallback to `local-rules`) |
| `FileMemoryStore` | `src/memory.ts` (Omega memory; Windows fallback file when the symlink lock fails) |

Evidence: `npm run check` (43 tests), `npm run crash-test` and `runs/crash-demo/`
(real SIGKILL, checkpoint on disk, resume without repeating finished steps).

**Tirion - not used.** The Tirion CLI was not installed here, so no build, review or fix
came from Tirion. The repo is ready for it (TypeScript, tests, `.env.example`, CI, Sonar
config). This is the one judging item that cannot be completed from this environment.

## 8. After the owner steps

- Feedback form: open the link on the hackathon page and answer it honestly: Omega
  workflows and checkpoints worked; Windows memory symlink fallback was needed; Tirion
  was not tried; live Gmail/Telegram were not tested here.
- Social posts on X and LinkedIn: mention Night Shift hackathon and tag Sonar, Future AGI
  and WeMakeDevs. Add the repo link, the live desk screenshot and the video.
- Star https://github.com/future-agi/omega for the bonus draw.
