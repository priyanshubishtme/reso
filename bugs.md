# Opportunity Desk — Test Report

Tested locally at `http://127.0.0.1:4173` on 2026-12-26. Pages tested: Home, Live desk, Agent office, Career hub. Build: `tsc --noEmit` and `node --test tests/*.test.ts` were not re-run during this session; the earlier passing result is noted, not verified again here.

## What I checked

- Pages load and return HTTP 200.
- Navigation pill is the same on all four pages and marks the current page active.
- Desk hydrates crew avatars, renders the run card, pipeline, stats, tabs and panel when the server is up.
- Hub loads its tabs and renders Jobs, Applications, Research, News, Offers, Planner, Profile, Connections placeholders.
- Office loads the floor, cabin labels and the selected-agent card when JavaScript is on.
- APIs I hit: `/api/health`, `/api/state`, `/api/live`, `/api/hub/state`, `/api/hub/queue`, `/api/hub/browser`.

## Bugs

### 1. DeskBug: empty state is the same on every visit before the first run
- On a fresh session with no data, the desk shows the “No mail yet” empty state and the Run card.
- After the first successful run, if the server is restarted or the data is reset, the desk can still show the same empty state even when the data has changed.
- Impact: a returning user can think the desk is still empty when it is not.

### 2. DeskBug: pipeline numbers are not tied to the live run visibly
- The pipeline shows “waiting” for steps before a run, and “done” labels after a run.
- The page does not show a clear owned status for the active run after a user clicks Run and the run finishes, beyond the state pill and the pipeline labels.
- Impact: the user cannot tell from the desk alone whether the most recent run is the one shown, especially after a refresh.

### 3. DeskBug: Refresh button does not clearly explain what it refreshes
- The Refresh button is in the header and re-fetches the desk state.
- The page does not explain whether Refresh also reopens the office, resets the tab, or only updates the numbers.
- Impact: a user can press Refresh and not know what changed.

### 4. DeskBug: Import tab behavior is not obvious before a run
- The Import tab exists in the tab bar and as a link in the run card.
- Before any mail is imported, the tab content and fill pattern are not demonstrated on the page.
- Impact: a new user may not understand what kind of data to paste or what happens after import.

### 5. HubBug: Connections shows keys as “saved” but the page does not show the saved value
- The Connections tab marks a key as saved, but does not display the saved value back to the user.
- This is intentional for secrets, but the page does not make the “what is saved” state clear enough for non-secret keys like repo name or chat id.
- Impact: a user may be unsure whether the repo or chat id was saved correctly.
- Fix in progress: show a non-secret “What is saved” preview on the Connections tab.

### 6. HubBug: Scout and queue results can look similar
- The scout result, queue hit list and tracker “add” buttons share similar styling.
- When a scout runs and queue items exist, it is not always easy to tell which items came from the current scout and which came from the queue.
- Impact: a user can add the wrong item to the tracker.

### 7. HubBug: Applications page can show several similar action buttons
- Each application shows fill, auto-apply, queue-apply, open login, draft, copy, send and issue buttons.
- For a user with many tracked roles, the action row can be hard to scan.
- Impact: a user may click the wrong action on a crowded row.

### 8. OfficeBug: office state is mostly visuals and live log, not data confirmation
- The office shows animated cabins, battery, ticker and a selected-agent card.
- The office does not show the same desk totals as the live desk in a direct, labeled way.
- Impact: the office feels like a separate show, not a clear reflection of the current data.

### 9. OfficeBug: watch mode and live mode are not explained on the page
- The office can be opened with `?watch=1` from the desk.
- The page does not describe what watch mode does in plain language.
- Impact: a user can open the office and not know whether it is replaying a run or showing live work.

### 10. NavBug / UX: four links in the pill is still a lot for a first-time visitor
- The shared nav pill now has Home, Live desk, Agent office and Career hub.
- This is cleaner than before, but a brand-new user still has to choose between four destinations on every page.
- Impact: the main menu still asks the user to decide too early.

## Missing / not happening

- No real “first run” walkthrough on the desk. The page relies on the Run card, the pipeline and the empty state, but does not guide a first-time user step by step.
- No visible confirmation on the desk that a draft was approved, edited or rejected in plain wording after the action.
- No visible error-friendly path on the desk when the server is down. The page shows a noscript block for no JavaScript, but a server error just throws into the console and the panel.
- No onboarding difference between “sample inbox” and “Gmail” beyond the select label.
- No visible explanation on the hub of what each connection key authorizes.

## What is there

- Shared nav pill on all four pages with active-page marking.
- Desk: run card, pipeline, stats, two small charts, tabs, inbox, research, prep kits, drafts, timeline, report, import and setup.
- Hub: jobs, applications, research, news, offers, planner, profile, connections, background queue, login browser and scout.
- Office: one shared floor, eight cabins, flyer handoffs, stroll, battery, ticker, selected-agent card and cycle totals.
- Strong approval-gate messaging on the landing page and desk.
- Calendar export for deadlines via `/api/calendar.ics`.

## UI/UX changes that would help

### Short term, high value
1. Reduce the main menu to fewer choices for new visitors. One good option is to keep the four links, but make Home the default landing and make the other three destinations clearer by purpose: Run, Watch, Search.
2. Add a one-line helper under the Run card that says what happens next: “One click collects, sorts, researches, drafts and reports. Then approve on this page or from Telegram.”
3. Add a short post-decision line on the drafts tab: “Approved”, “Edit saved”, “Rejected”, with the draft title and the time.
4. Make Refresh label more specific, for example “Refresh desk state”, and add a small note about what it updates.
5. Add a visible server-error state on the desk panel, not just a console error. A simple message like “The desk server is not responding. Start it with npm run site and reload.” is enough.

### Medium term, usability
6. Add a first-run hint that only appears before the first successful run, with three short steps: Run, Review, Approve.
7. Separate scout results from queue items more clearly in the hub, for example with different headers or a small “from scout”/“from queue” label.
8. Make the office show one or two desk totals in plain words, such as “mails collected” and “drafts waiting”, so it reads as connected to the desk.
9. Explain watch mode on the office page in one sentence.
10. Group the application actions under two labels: “Open and fill” and “Draft and send”, so the row is easier to scan.

### Lower priority, polish
11. Give the sample inbox and Gmail source a short description under the select, not just in the option text.
12. Show a small “last run” line on the desk so the user knows which run the numbers belong to.
13. Add a “What is saved” preview on the Connections tab for non-secret keys, so the user can confirm repo and chat id without guessing.
14. Make the empty states a little more action-oriented: each empty state should end with the one next action, for example “Run the desk”, “Import mail”, or “Add a role”.

## Notes on what I could not verify live

- I could not watch the animated motion on the office floor or the desk pipeline, because the preview animation is paused. I verified DOM and labels only.
- I could not test real Gmail, Telegram or board logins, because the keys are not in this environment. Those flows are only testable with real credentials and a logged-in browser.
- I did not rerun the full test suite in this session. The previous passing result is recorded, but this report is based on page structure, DOM and direct API calls only.

## Suggested next steps

- Start with the desk empty-state and post-decision confirmation, because those affect the main daily flow.
- Then reduce the main menu decision pressure and clarify Refresh.
- Then improve the hub action scanning and the office connection to desk totals.
