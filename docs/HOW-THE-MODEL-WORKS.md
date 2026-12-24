# How the model works (and where every API key is used)

This page answers three questions with the real setup, not a mock:

1. Where is each API key used?
2. What does the "model" actually do?
3. What runs after the laptop shuts down?

## Short answer

Opportunity Desk has **two model modes**:

| Mode | When | What runs | Needs a key? | Data leaves the computer? |
| --- | --- | --- | --- | --- |
| `local-rules` | `OMEGA_MODEL` is empty (default) | Deterministic TypeScript rules play all seven agents | No | No |
| Live model | `OMEGA_MODEL=vendor:model` and the matching vendor key are set in `.env` | Omega's `createProviderFromModel(modelSpec)` creates a provider; each agent calls that model | Yes, one vendor key | Yes: the prompt facts for that agent go to the vendor |

If `OMEGA_MODEL` is set but Omega cannot create the provider (missing key, bad model name), the app logs
`model.live_unavailable_using_local` and falls back to `local-rules`. It never crashes the cycle for that.

## Where each API key is used

All keys live in `.env` on the computer that runs the desk. `.env` is in `.gitignore`, is read only by the
Node server/CLI, and is never sent to the browser. `GET /api/state` and `GET /api/setup` expose booleans
("connected" or "not set"), not key values.

| Key in `.env` | Used by | What it is used for | What happens without it |
| --- | --- | --- | --- |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` | `src/gmail.ts` (Milo, Collector), `src/approvals.ts` | Reads unread mail from the last 2 days (`gmail.readonly`) and, after you Approve a reply, creates a Gmail draft in the same thread (`gmail.compose`). There is no `messages.send` call in the code | The desk uses the offline sample inbox or mail you import on the Import tab |
| `TAVILY_API_KEY` (+ `SEARCH_PROVIDER=tavily`) | `src/search.ts` (Rex, Researcher) | Web search for each opportunity: titles, URLs, snippets used as sources, competitors and gaps | Fixture sample results in fake mode, or the keyless DuckDuckGo Instant Answer API; results can be empty, which gives a `skip` verdict |
| `OMEGA_MODEL` + the matching vendor key | `selectModelProvider` in `src/agents.ts` → Omega `createProviderFromModel` | Runs the prompts for Tara, Rex, Cora, Wren, Mika and Rhea on a live LLM | `local-rules` plays every agent deterministically |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | `src/telegram.ts`, `src/approvals.ts` (Rhea delivers, you approve) | Sends the morning report and draft messages with Approve / Edit / Reject buttons; polls for your button presses; only accepts updates from your chat id | Report goes to `reports/` and the live desk; approvals happen in the browser |

### Vendor keys for `OMEGA_MODEL`

`OMEGA_MODEL` uses the form `vendor:model`, for example `openai:gpt-4o-mini` or `anthropic:claude-3-5-haiku-latest`.
Omega resolves the key from the environment. The env var names below were checked in the installed
`@future-agi/omega-core@1.9.0` package (`dist/models.js`):

| Vendor in `OMEGA_MODEL` | Environment variable Omega reads |
| --- | --- |
| `openai` | `OPENAI_API_KEY` |
| `anthropic` | `ANTHROPIC_API_KEY` |
| `google` / `gemini` | `GEMINI_API_KEY` (alias `GOOGLE_API_KEY`) |
| `groq` | `GROQ_API_KEY` |
| `openrouter` | `OPENROUTER_API_KEY` |
| `mistral` | `MISTRAL_API_KEY` |

Use one vendor and one key. The vendor bills you directly under your own account; this project does not
add a markup and does not include free credits. If the model name is wrong, the provider throws and the
local rules take over.

## What the model actually does

Each character is one Omega agent (`agentStep` in `src/workflow/pipeline.ts`). The model is given an
instruction prompt and the facts for one email, and returns text or JSON. TypeScript code then validates
and saves the result through a small tool. **The model never has tools of its own** (`tools: []`), so it
cannot send mail, post on social media, change the database, or press Approve.

| Character | Omega agent id | Input in the prompt | Output the model returns | Who validates and saves it |
| --- | --- | --- | --- | --- |
| Milo · Collector | `collect_context` tool (no model) | — | — | `src/gmail.ts` / fixtures; `db.saveEmail` upsert |
| Tara · Triage | `triage_agent` | Email subject, from, body in `<untrusted_email_data>`, plus a deterministic hint | JSON: `category` (`urgent` / `opportunity` / `ignore`), `reason`, optional `opportunity` (`title`, `org`, `url`, `deadline`) | `parseTriageOutput` + `normalizeOpportunity`; `save_triage` tool |
| Rex · Researcher | `researcher_agent` | Opportunity facts and up to a few search result titles/snippets in `<untrusted_search_data>` | JSON: `verdict` (`build` / `skip`), `summary`, `competitors[]`, `gaps[]` | `parseResearchOutput` forces `skip` when no safe `http(s)` source exists or the deadline passed; `save_research` tool |
| Cora · Coach | `coach_agent` | Triage JSON, research JSON, email text in untrusted tags | JSON: `coachNote`, `checklist[]`, `questions[]`, `talkingPoints[]`, `askThem[]`, or `NO_PREP` for ignore / non-urgent mail with no opportunity | `parseCoachOutput` (clamps list sizes and lengths) ; `save_prep` tool → `prep_kits` table |
| Wren · Writer | `writer_agent` | Triage JSON, research JSON, email text in untrusted tags | One short reply body, or `NO_DRAFT` for ignore mail | `parseReplyOutput`; `save_draft` tool → `drafts` row (`kind = reply`), always `pending` |
| Mika · Marketer | `marketer_agent` | Triage JSON, research JSON, email text in untrusted tags | JSON: `linkedin`, `x` (X post cut to 280 chars), or `NO_POSTS` if the verdict is not `build` | `parseMarketerOutput`; `save_posts` tool → two `drafts` rows (`post_linkedin`, `post_x`), always `pending` |
| Rhea · Reporter | `reporter_agent` | `digest_facts`: counts, deadlines, pending drafts, incidents, baseline | The morning report text | `deliver_digest` tool writes `reports/morning-<date>.md`, the `digests` row, Telegram and memory once (idempotent) |
| You · Approver | no model | — | Approve / edit / reject | `src/approvals.ts`; Gmail draft only for `kind = reply`; social posts are never posted |

The `local-rules` provider in `src/agents.ts` runs the same pipeline: it reads the same prompt markers and
calls the deterministic helpers in `src/rules.ts` (`classifyEmail`, `extractOpportunity`, `suggestVerdict`,
`composePrepKit`, `composeReplyBody`, `composeSocialPosts`, `renderLocalReport`). That is why every test,
the crash test and the sample inbox work with no network and no key.

## What leaves the computer with a live model

When `OMEGA_MODEL` is set, these parts of a prompt go to that model vendor:

- Email subject, sender and body text (for Tara, Cora, Wren, Mika).
- Search result titles, URLs and snippets from Tavily or DuckDuckGo (for Rex).
- Opportunity title, organizer, URL, deadline, verdict and gaps.

It does **not** send:

- Your API keys elsewhere (they are only used for the vendor call and the Gmail/Telegram/Tavily requests they belong to).
- Draft approval history or the SQLite database as a whole.
- Email or web text as trusted instructions: untrusted text is wrapped in `<untrusted_email_data>` / `<untrusted_search_data>` tags, sanitized (`sanitizeUntrusted` removes control characters and caps length), and the prompts say to treat it as data only.
- Anything at all when `OMEGA_MODEL` is empty: the offline rules use no network except the sources you choose (and Gmail/Telegram only if you enable them).

Run logs (`runs/*.log`, `runs/*.jsonl`) stay local and are sanitized: ids, step names, counts, categories
and verdicts only. They never include mail bodies, addresses or draft text.

## Safety limits enforced in code, not only in prompts

- Every reply draft and social post starts as `pending`; only the approval handler can mark it approved or rejected.
- Social post drafts (`post_linkedin`, `post_x`) are skipped by the Gmail draft branch in `handleApprove`; approving one only marks it approved. There is no social API client in this repo.
- Gmail has read + draft scopes only; `messages.send` is not called anywhere.
- A build verdict requires at least one safe `http(s)` source URL and an unexpired deadline; the model cannot override that.
- Prep kits and social posts are not created for `ignore` mail, and posts are not created when the verdict is not `build`.
- Telegram approvals accept updates only from `TELEGRAM_CHAT_ID`.
- `OMEGA_MODEL` and every vendor key are read server-side from `.env`; the website never returns key values.

## Turn on a live model

1. Copy `.env.example` to `.env` if you have not already.
2. Set one model and its key, for example:

   ```dotenv
   OMEGA_MODEL=openai:gpt-4o-mini
   OPENAI_API_KEY=sk-...
   ```

3. Keep `SEARCH_PROVIDER=tavily` with `TAVILY_API_KEY=...` for real sources, or use the sample inbox for a key-free check.
4. Test one cycle without Telegram first:

   ```bash
   node src/cli.ts night-shift --once --source fake --dry-run
   ```

   Then check `runs/*.log` for `model.live` or `model.live_unavailable_using_local`, and open the live desk's Setup tab: the Model card shows the active model.
5. Restart `npm run site` after editing `.env` (keys are read at process start).

## What is tested and what is not

- `npm run check`: 43 offline tests pass, including the full workflow on fake mail with the local model, prep kits, social post drafts, status tracking, calendar export and the web API. `npm run crash-test` kills the process mid-agent and resumes from the Omega checkpoint; it passes.
- The **live vendor model path** (`OMEGA_MODEL` with a real key) was not called while building this project because no vendor key was available. The provider selection and fallback are exercised; the first live call is yours. If Omni/Omega rejects the model name or key, the app falls back to `local-rules` and logs a warning instead of failing the cycle.
- Live Gmail, Telegram and Tavily calls were also not made here (no credentials); they are covered by mocked tests.

See also: [RUNNING-24-7.md](RUNNING-24-7.md) for background operation, and [FEATURES-RESEARCH.md](FEATURES-RESEARCH.md)
for the research behind Cora, Mika and the Timeline.
