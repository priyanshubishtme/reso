# Features research: what we added and why

Date: 24 December 2026. Question: "What new features can be added to Opportunity Desk, and which make the
product more useful for a student who chases hackathons and jobs?"

## What I looked at

Sources consulted in this research round:

- findmyorbit.com/agents — AI agents for students (task helpers and career/application support).
- github.com/avirlsaxena16/Campus-Companion — student opportunity companion style project.
- github.com/olivercai813/email-assistant — email assistant with draft-first, review-before-send flow.
- github.com/girmmy/agent-opportunity-tracker — tracker for opportunities with deadlines and status.
- finta.ai blog — practical notes on AI-assisted outreach and follow-ups.
- github.com/obra/superpowers — agent skills methodology (brainstorming, short plans, tests first, review,
  verify) used to shape how this change was planned and checked.

These are signals for what students expect from an "agent team" product, not code copied into this repo.

## Ideas and what was decided

| Idea seen in research | Decision for Opportunity Desk | Where it lives now |
| --- | --- | --- |
| Students want help preparing for an interview or application, not only a reply draft | **Built: Cora the Coach** — prep kit for every urgent mail and opportunity (coach note, checklist, likely questions, talking points, questions to ask back) | `coach_agent`, `save_prep` tool, `prep_kits` table, **Prep kits** tab |
| Sharing a good opportunity is part of student life, but auto-posting is risky | **Built: Mika the Marketer** — LinkedIn + X post drafts for `build` verdicts only, stored as pending drafts with the same approval gate; never posted | `marketer_agent`, `save_posts` tool, `drafts.kind = post_linkedin / post_x`, grouped **Drafts** tab |
| Trackers need deadlines, countdowns and a status pipeline | **Built: Timeline tab** — deadline list with live countdown, status per opportunity (`new`, `planning`, `applied`, `interview`, `offer`, `archived`), and an `.ics` calendar export | `POST /api/opportunities/:id/status`, `GET /api/calendar.ics`, `opportunity_status` table, Timeline tab |
| Agents feel more trustworthy when each has a clear role and voice | **Built: named characters** — Milo (Mail Runner), Tara (Chief Sorter), Rex (Fact Checker), Cora (Career Coach), Wren (Wordsmith), Mika (Megaphone), Rhea (Storyteller), and You (The Approver) | `site/crew.js` (names, roles, SVG avatars), prompts in `src/agents.ts`, landing page crew and pipeline avatars |
| People want to know where keys go, what the model does, and whether it runs with the laptop off | **Built: plain answers in the product and docs** — landing "Model, keys and background" section and Setup tab blocks | `docs/HOW-THE-MODEL-WORKS.md`, `docs/RUNNING-24-7.md`, `deploy/` |
| Full auto-send / auto-post, scraping Unstop, WhatsApp helper, repo explainer, design helper | **Not built**: these break the approval gate, the no-scraping rule, or are outside this request | — |

## How the research was applied (superpowers alignment)

The superpowers repo (`obra/superpowers`) describes a working style: brainstorm, write a short plan, make
small changes, test each step, review, then verify. This change followed that order:

1. **Brainstorm and pick** the three features above plus the character system and the "honest answers"
   content.
2. **Short plan**: data model → rules → agents/tools → workflow wiring → API → tests → UI → docs.
3. **Tiny steps with checks**: backend first; `npm run typecheck`; then tests updated for the new counts
   (fresh fake cycle now creates 4 reply drafts, 6 social posts and 4 prep kits) and new endpoints, plus a
   rules test for prep kits and posts; `npm run check` → 43/43 pass.
4. **Crash safety re-check**: `npm run crash-test` updated to expect `save_prep` and `save_posts` after a
   resume, 4 prep kits and 3 post sets; it passes.
5. **Review and verify in a browser**: headless Edge check of landing and desk pages (desktop + mobile
   widths, no console errors, run cycle, tabs, status change, `.ics` download, import) — see the notes in
   the commit and README.
6. **Docs**: this file, `HOW-THE-MODEL-WORKS.md`, `RUNNING-24-7.md`, deploy files.

Superpowers was used as a method reference only; it is not installed as a dependency in this repo.

## Behaviour rules added with the features

- Prep kits are advice only. They are not created for `ignore` mail; they are created for urgent mail even
  when no opportunity was extracted.
- Social posts are created only when research verdict is `build`; X posts are cut to 280 characters.
- Posts and replies both start `pending`. Approving a post marks it approved and tells you to copy and share
  it yourself; it never creates a Gmail draft and never posts anywhere.
- Timeline status changes and the `.ics` export are local-only; they never change the mail or send anything.
- Old finished checkpoints from before these features are re-run once (`email.upgrade_rerun`) so existing
  data gets Cora and Mika outputs, then normal "finished, skip" behaviour returns.

## Sources

- https://www.findmyorbit.com/agents
- https://github.com/avirlsaxena16/Campus-Companion
- https://github.com/olivercai813/email-assistant
- https://github.com/girmmy/agent-opportunity-tracker
- https://www.finta.ai/blog
- https://github.com/obra/superpowers
