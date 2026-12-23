# RESEARCH.md - Opportunity Desk (Phase 0)

Author: Priyanshu · Date: 24 December 2026 · Status: Phase 0 complete, waiting for owner review

## 1. The question

Is "Opportunity Desk" - one agent team that finds opportunities in your email, judges
whether each one is worth your time, researches it with source links, drafts replies,
and waits for your approval on Telegram - different enough from existing tools to be
worth building?

Method: I checked official docs, public repositories and public product pages on
23-24 December 2026. I did not use paid market reports. Where a number comes from a
source, the source is linked. Where I could not verify something, I say so.

## 2. What already exists

### 2.1 General personal agents

| Tool | What it does | Source |
| --- | --- | --- |
| **Hermes Agent** (Nous Research, MIT license, first released February 2026) | Self-hosted agent with a learning loop (skills), persistent memory, a scheduler (cron), subagents, web search, and one gateway to 20+ surfaces including Telegram, Discord, Slack, WhatsApp, Signal and email. | [Official docs](https://hermes-agent.nousresearch.com/docs) · [Features](https://hermes-agent.nousresearch.com/docs/user-guide/features/overview) · [GitHub](https://github.com/NousResearch/hermes-agent) · [Cron](https://hermes-agent.nousresearch.com/docs/user-guide/features/cron) · [Nous Research facts](https://nousresearch.com/hermes.md) |

Hermes is strong at *general* assistance. It can read email and schedule jobs, but it
does not ship a ready-made "opportunity desk": there is no built-in Unstop email parser
with a deadline list, no per-opportunity research verdict with sources, and no
Approve / Edit / Reject queue for reply drafts. A user could build that flow on top of
Hermes, or on top of Omega like this project does.

### 2.2 Hackathon and opportunity trackers

| Tool | What it does | Source |
| --- | --- | --- |
| **HackScout** | One list of hackathons collected from Devpost, Unstop, Devfolio, MLH and Hack2Skill, filterable by region, topic and deadline, with calendar planning. | [hackscout.xyz](https://hackscout.xyz/) |
| **BuildSeek** | Aggregates hackathons from Devfolio, Unstop, Devpost and Hack2skill; deadline countdowns, calendar export and Telegram deadline alerts. | [buildseek.vercel.app](https://buildseek.vercel.app/) |
| **HackRadar** (Telegram-Hackathon-Bot) | Telegram bot that fetches hackathons from 7 platforms (MLH, Devpost, Devfolio, DoraHacks, Unstop, Kaggle, Hack2Skill) and sends alerts with inline keyboards. | [GitHub](https://github.com/Spartan-71/Telegram-Hackathon-Bot) |
| **Hackathon-Tracker** | Live board for open hackathons from Devpost, MLH and Unstop; auto-refresh and source filters. | [GitHub](https://github.com/Aryan-SVNIT/Hackathon-Tracker) |
| **Unstop Case Comp Tracker** (Chrome extension) | Finds Unstop case competitions you are eligible for, tracks registrations, rounds and deadlines, sends reminders and optional Google Calendar sync. | [casecomptracker.me](https://casecomptracker.me/) |
| **HackathonRadar** | Weekly new-hackathon alerts, saved-search alerts and a weekly digest by email. | [Docs](https://www.hackathonradar.com/docs/discover/notifications) |
| **Apify "Hackathon Finder" actor** | Pulls listings from Devpost, Devfolio, Unstop and MLH into one sorted feed. | [Apify listing](https://apify.com/alabaster_estate_eo8/hackathon-finder/pricing) |
| **DevSafar / brabble.ai** | Public pages that list open Unstop hackathons by deadline. | [DevSafar](https://www.devsafar.app/hackathons/on-unstop) · [brabble.ai](https://brabble.ai/platforms/unstop) |

### 2.3 What these tools miss (the gap)

1. **They collect public listings, not your inbox.** Unstop sends notification emails
   for events you follow or register for. The trackers above rely on public listing
   pages or scrapers. Scraping Unstop conflicts with the PRD rule ("No scraping of
   Unstop"), and scrapers can break whenever the site changes.
2. **They cover hackathons, not your whole opportunity load.** Internship mails,
   recruiter messages, interview slots, case competitions and college mail often sit in
   the same inbox. A Chrome extension limited to registered Unstop rounds does not
   triage that mail.
3. **Tracking is not judging.** None of the tools I found answers "is this worth my
   weekend?" with competitors, gaps, source links and a build-or-skip verdict. They
   list events; they do not research them for you.
4. **No approval-gated drafting in the same flow.** I did not find a tool that turns an
   opportunity email into a reply draft and asks for Approve / Edit / Reject before
   anything leaves your account. (Generic assistants can draft, but the approval queue
   and the tracker are not one product.)
5. **Unverified gap:** I could not find a direct product that does exactly this flow.
   That does not prove demand. The PRD treats this difference as an assumption, and
   Section 6 says how to test it.

## 3. What is different about Opportunity Desk

| Area | Existing trackers / general agents | Opportunity Desk |
| --- | --- | --- |
| Source of truth | Public listing pages (scraped or via feeds) | The user's own Unstop notification emails and Gmail inbox - no Unstop scraping |
| Output | A list of events | Triage (urgent / opportunity / ignore), then research with sources and a **build / skip verdict**, then reply drafts |
| Control | Mostly read-only alerts | Telegram **Approve / Edit / Reject** queue; nothing is sent or posted without approval |
| Reliability | Usually stateless scripts or long-running daemons | Omega workflow checkpoints after every step; a crash resumes without repeating finished work |
| Privacy and safety | Varies | Least-privilege Gmail scopes (read + create drafts, never send), email and web text treated as data, secrets only in `.env`, no private mail in logs |
| Scope | Broad general agent | One focused flow: find -> judge -> research -> draft -> approve |

## 4. Verdict

**BUILD - as a focused V1.** Do not compete with Hermes as a general assistant, and do
not compete with HackScout or BuildSeek as another listing site. Build the one flow the
PRD describes, email-first and approval-gated, on Omega.

**Change to watch:** if the one-week trial shows that most value comes only from
deadline reminders, drop the researcher/writer complexity and keep the Unstop email
tracker. If drafts rarely need edits and the verdict is trusted, V2 (social posts,
project explainer, WhatsApp helper) is justified.

**What is not verified:**
- Demand from other students. No survey or interviews were done in this pass.
- Whether Gmail labels/filters or existing Gmail summarisation would already solve
  enough of the problem for one user.
- Actual time savings. The PRD says to measure the baseline first; the app has a
  `baseline` command for that.

## 5. How to test the assumption in week 1

1. Record the baseline time spent on mail and opportunities each day before using it
   (`node src/cli.ts baseline <minutes>`).
2. Run the night shift on fake data for 2 days, then on real Gmail with least access.
3. Track: missed deadlines (target 0), messages sent without approval (target 0),
   drafts needing only small edits (target most), daily minutes vs baseline (target
   lower).
4. Ask 5-10 students who use Unstop whether they would use an email-first version and
   what they would pay in time saved. Do not build V2 before this answer.

## 6. Technology choices (verified)

- **Omega** 1.9.0 (`@future-agi/omega-core`, `@future-agi/omega-sdk`,
  `@future-agi/omega-memory`), Node.js >= 22.18.0. The crash-safe workflow uses
  `defineWorkflow`, `agentStep`, `toolStep`, `AgentWorkflowRunner` and an `onEvent`
  checkpoint saver, following cookbook recipe 39
  ([durability docs](https://docs.future-agi/omega/blob/main/docs/public-docs/concepts/durability.md),
  [cookbook 39](https://github.com/future-agi/omega/tree/main/examples/cookbook/39-crash-safe-workflow),
  [cookbook 41](https://github.com/future-agi/omega/tree/main/examples/cookbook/41-nightly-scheduled-agent)).
  I read the package type definitions after install to confirm every exported name
  used in `src/`. No API is invented. Nothing is installed from the `@omega` scope.
- **SQLite** through Node's built-in `node:sqlite` (ships with Node 22.13+), no extra
  dependency.
- **Gmail API** read + draft scopes only; **Telegram Bot API** for approval.
- **SonarQube Cloud** automatic analysis for GitHub repos
  ([docs](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/automatic-analysis)).
- **Tirion**: the CLI was not installed in the build environment used for this pass,
  so the code was written directly and is prepared for Tirion / SonarQube checks. The
  owner must build/verify with Tirion and connect the repo to SonarQube Cloud before
  submitting to the hackathon. This document does not claim those steps are done.

## 7. Hackathon prompt: the three developer chores

The Night Shift starter prompt asks to compare three developer chores. The PRD is the
source of truth for this project, so the table records why they were considered and
not chosen as the main chore.

| Chore | Who has the problem | Existing tools | What they miss | Beginner difficulty | Verdict |
| --- | --- | --- | --- | --- | --- |
| **Dependency updates** | Teams of any size, especially maintainers of public repos | GitHub **Dependabot** (version + security update PRs, configurable schedules) and **Renovate** (multi-platform, dependency dashboard, grouped updates) - [Dependabot docs](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-version-updates), [Renovate docs](https://docs.renovatebot.com/), [Renovate vs Dependabot comparison](https://docs.renovatebot.com/bot-comparison/) | Mature tools already open PRs; the hard part left is reviewing breaking changes and proving tests. That is useful, but it competes with established bots. | Medium (needs test runs and rollback thinking) | Not chosen: crowded, and the PRD targets a student's opportunity flow |
| **Docs drift fixing** | Maintainers with large README/API docs | Docs-drift checkers ([docs-drift](https://github.com/ayushagarwalhere/docs-drift), [Docverity](https://github.com/deveshagarwal/docverity), [Drift](https://github.com/pallaprolus/drift)), link checkers and vendor doc agents. A 2026 review lists Mintlify Autopilot, oasdiff, Doc Detective and others ([review](https://codeintelligently.com/blog/documentation-drift-tools)) | Many tools detect drift; fewer write a safe update and still need a human to approve prose changes. Mostly useful for repos that already have rich docs. | Medium | Backup idea for a later hackathon; not the PRD |
| **GitHub issue triage** | Open-source maintainers with busy issue trackers | GitHub's AI issue triage and issue-labeler action ([docs](https://docs.github.com/en/issues/tracking-your-work-with-issues/administering-issues/triaging-an-issue-with-ai), [issue-labeler](https://github.com/github/issue-labeler)), GitHub Agentic Workflows ([issue-triage](https://github.com/githubnext/agentics/blob/main/workflows/issue-triage.md)). An open benchmark reports that no duplicate detector it tested is safe to act on alone ([triage-bench](https://github.com/TiagoCK/triage-bench)) | Good tools exist for labels and suggestions; duplicate decisions still need a human. Requires a busy repo to be useful. | Medium to hard | Not chosen: needs a busy community repo to show value |

**Recommendation:** keep the PRD's Opportunity Desk as the project. It is a real
recurring chore for a student, it fits the approval-gated night-shift pattern, and its
gap is narrower: email-first opportunity triage plus sourced research plus
approval-gated drafts.

## 8. Sources checked (summary)

- Hermes Agent: https://hermes-agent.nousresearch.com/docs · https://github.com/NousResearch/hermes-agent
- HackScout: https://hackscout.xyz/
- BuildSeek: https://buildseek.vercel.app/
- HackRadar Telegram bot: https://github.com/Spartan-71/Telegram-Hackathon-Bot
- Hackathon-Tracker: https://github.com/Aryan-SVNIT/Hackathon-Tracker
- Unstop Case Comp Tracker: https://casecomptracker.me/
- HackathonRadar notifications: https://www.hackathonradar.com/docs/discover/notifications
- Omega: https://github.com/future-agi/omega · https://docs.futureagi.com/docs/omega/
- SonarQube Cloud automatic analysis: https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/automatic-analysis
- Dependabot: https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-version-updates
- Renovate: https://docs.renovatebot.com/ · https://docs.renovatebot.com/bot-comparison/
- GitHub issue triage: https://docs.github.com/en/issues/tracking-your-work-with-issues/administering-issues/triaging-an-issue-with-ai · https://github.com/github/issue-labeler · https://github.com/TiagoCK/triage-bench

**Cannot verify:** private analytics of any competitor, real user counts, Unstop's
current terms of service for scraping, and whether any unlisted product does this exact
flow.

**Owner decision needed:** approve this verdict (build the focused V1) or change it
before Phase 1.
