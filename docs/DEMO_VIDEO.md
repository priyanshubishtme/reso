# Demo video script - 3 minutes or less

## Recorded draft

`docs/demo/opportunity-desk-demo.mp4` is a recorded 2:00 draft (1280x720, 24 fps,
captioned, no audio). It was built from real screenshots of the running website:
title, landing page (crew + gate), live desk (Run the desk, inbox, research, approve,
edit, reject, morning report, setup), then cards with the real output of
`npm run crash-test`, `npm run demo`/`npm run status` and the running 6-hour run log.
It ends with an honest closing card: Omega was used; Tirion was not used for this build;
live Gmail, Telegram and paid model calls were not tested.

The draft has no Tirion clip. Add one if the rules require it (see below), then
re-record or append it.

## Shot list (for a manual recording with audio)

Record at 1080p with a screen recorder (Xbox Game Bar `Win+G`, OBS, or your phone).
Before you record:

```bash
npm run site                     # keep this terminal open
node src/cli.ts night-shift --source fake --hours 6 --interval 15 --dry-run --quiet   # optional: a fresh run
```

Have these windows ready: browser at `http://127.0.0.1:4173/`, a terminal in the repo folder,
SonarQube Cloud project page, and Tirion if you installed it.

## Shot list

| Time | Screen | Say this (short) |
| --- | --- | --- |
| 0:00-0:10 | Landing page `/` | "Opportunity Desk. Five Omega agents for your opportunity email. Nothing is sent without your approval." |
| 0:10-0:20 | Scroll to crew airplane, click one window, then the safety gate | "Collector, Triage, Researcher, Writer and Reporter. Each has one job. Every draft waits for your yes." |
| 0:20-0:28 | Click **Open the live desk** (`/desk.html`) | "This is the product. All of it runs in the browser." |
| 0:28-0:40 | Click **Run the desk** (sample inbox), wait for "Cycle done" | "One click runs the whole team. Five mails: two urgent, two opportunities, one ignore. Three researched. Four drafts. Zero sent." |
| 0:40-0:50 | Inbox: open "Read the message" on one urgent mail | "Triage marks each mail and gives the reason and the deadline." |
| 0:50-1:00 | Research tab: show BUILD verdict, competitors, gaps, source links | "The Researcher keeps source links. No link, no build verdict. The verdict is build or skip." |
| 1:00-1:15 | Drafts tab: **Approve** one, edit text in another and **Save edit & approve**, **Reject** a third | "Approve, edit or reject. Each action says: nothing was sent." |
| 1:15-1:22 | Morning report tab | "The Reporter writes the morning report. It is saved as a file too." |
| 1:22-1:30 | Setup tab: key status, baseline, activity log | "Setup shows which keys are connected and the sanitized log of the run. No mail text in logs." |
| 1:30-1:42 | Terminal: `npm run demo`, then `npm run status` | "The same pipeline runs from the terminal. Here are the deadlines and build or skip verdicts." |
| 1:42-2:02 | Terminal: `npm run crash-test` | "Pull the plug test. It kills the process with SIGKILL mid-agent. On restart it resumes from the Omega checkpoint. Finished steps do not run again." |
| 2:02-2:18 | Terminal: `tail -n 12 runs/night-shift-*.log` | "This is the six-hour unattended run: one cycle every 15 minutes, timestamped. On this machine it runs on the sample inbox because no Gmail key was added." |
| 2:18-2:32 | If Gmail + Telegram keys are set: desk -> pick Gmail -> Run; open Gmail draft and Telegram buttons. If not set, say so | "With Gmail keys, Approve creates a draft in the original thread. I open Gmail and send it myself. Telegram has the same buttons." |
| 2:32-2:45 | Tirion (only if you installed and used it) and SonarQube Cloud gate on `main` | "Tirion reviewed this file. SonarQube Cloud quality gate is passing on main." Do not say this if it is not true. |
| 2:45-2:55 | Landing page hero again or repo README | "Built with Omega workflows, steps and checkpoints. Nothing is sent or posted without your approval. Repo link in the description." |

Keep it under 3:00. If something fails during recording, stop and rerun; do not hide it with edits.

## Honest notes for the video

- Omega is used for real: `defineWorkflow`, `agentStep`, `toolStep`,
  `AgentWorkflowRunner`, checkpoints, `createProviderFromModel` and `FileMemoryStore`.
- Tirion was **not** used to build this repo here because the CLI is not installed.
  If the submission needs a Tirion clip, install it, open the folder, ask for a small
  review, and record that clip. Say what Tirion did.
- The offline `local-rules` model is a deterministic stand-in, not an LLM. Set
  `OMEGA_MODEL` and its key in `.env` to use a real model.
- Live Gmail, Telegram and Tavily were not tested here (no keys). Mocked tests cover them.
- SonarQube Cloud is connected by the owner. Show the passing gate only after you see it.
