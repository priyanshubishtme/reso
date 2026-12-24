# Running the desk 24/7 (and what happens when the laptop is off)

## Straight answer first

**When your laptop is shut down, Opportunity Desk is not running.** The agents are a Node.js process on
the computer that runs the repo. There is no hosted cloud copy in this project, and this README does not
pretend otherwise.

What *is* saved when the laptop sleeps:
- Collected mail, triage, research, prep kits, drafts, approvals and opportunity status live in
  `data/opportunity-desk.sqlite`.
- Every workflow step is checkpointed in `data/checkpoints/...` (Omega), so an interrupted email resumes
  where it stopped instead of starting again.
- The morning report files stay in `reports/`.

When a new run starts on the same data directory, the desk picks up the saved state. Finished emails are
skipped (unless they are old finished items that still need the newer Coach/Marketer outputs; those are
re-run once and logged as `email.upgrade_rerun`).

To have the agents work while you are away, use one of these three real options.

## Option A: keep your laptop on (Windows, easiest)

1. Finish `.env`: Gmail keys, `TAVILY_API_KEY`, optional `OMEGA_MODEL` and vendor key, and Telegram keys
   if you want approvals on your phone. `npm install` once.
2. Start the unattended loop:

   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\start-night-shift.ps1
   ```

   It runs `node src/cli.ts night-shift --source gmail --hours 6 --interval 15` hidden in the background,
   writes sanitized output to `runs/launcher-<time>.log`, and loops: collect → triage → research → prep kit
   → reply draft → social post drafts → Telegram approvals → morning report at `DIGEST_HOUR` (default 8).
3. To start it at logon, open **Task Scheduler** → **Create Basic Task** → trigger **At log on** → action
   **Start a program**:
   - Program: `powershell.exe`
   - Arguments: `-WindowStyle Hidden -ExecutionPolicy Bypass -File C:\full\path\to\reso\deploy\start-night-shift.ps1`
   - Start in: `C:\full\path\to\reso`
4. In **Settings → System → Power**, set "Put my device to sleep" to **Never** while plugged in, if you want
   the loop to survive the night. Closing the lid also sleeps the machine on most laptops; keep it open or
   change the lid setting.
5. For approvals from your phone, run `npm run listen` in another terminal (or let the loop poll; it checks
   Telegram between cycles). The live desk (`npm run site`) works while the server is running.

Limits of Option A: the loop stops if the laptop sleeps, shuts down, or the terminal session is closed
with a logoff policy. Nothing is claimed about uptime while the computer is off.

## Option B: a small always-on Linux server (real 24/7)

A tiny VPS or a home mini PC that stays on can run the same repo. The included systemd unit
[`deploy/opportunity-desk.service`](../deploy/opportunity-desk.service) has full setup comments. In short:

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin opportunity
sudo git clone https://github.com/priyanshubishtme/reso.git /opt/opportunity-desk
cd /opt/opportunity-desk && sudo npm ci
sudo -u opportunity cp .env.example .env    # then edit .env with your keys
sudo chmod 600 /opt/opportunity-desk/.env
sudo chown -R opportunity:opportunity /opt/opportunity-desk
sudo mkdir -p /var/log/opportunity-desk && sudo chown opportunity:opportunity /var/log/opportunity-desk
sudo cp deploy/opportunity-desk.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now opportunity-desk
sudo systemctl status opportunity-desk
```

What the unit does:
- Runs `node src/cli.ts night-shift --source gmail --hours 24 --interval 15` as the `opportunity` user.
- `Restart=always` starts it again after a crash or when the 24-hour loop ends.
- Logs sanitized app output to `/var/log/opportunity-desk/night-shift.log`.
- Uses the `.env` keys on that server exactly like on your laptop. The model still has no tools and the
  app still never sends mail or posts.

Optional web desk on the server: this repo's `src/web.ts` binds to `127.0.0.1:4173` only and has no login.
If you want the browser desk on a server, reach it through an SSH tunnel
(`ssh -L 4173:127.0.0.1:4173 user@server`) instead of exposing it to the internet. It is a personal tool,
not a multi-user service.

Note: this systemd unit and the Windows launcher were added in this change and are checked for syntax and
commands, but **they were not run on a real server or logged-on Windows session in the build environment**.

## Option C: use it only when you need it

`npm run site` starts the website and live desk on `http://127.0.0.1:4173/`. Run a cycle from the browser
with **Run the desk**, or run one offline/real cycle from the terminal:

```bash
node src/cli.ts night-shift --once --source fake --dry-run     # offline sample, no key
node src/cli.ts night-shift --once --source gmail --dry-run    # real Gmail, report file only
```

`--dry-run` never calls Telegram. Without `--dry-run` and with a Telegram bot configured, Rhea sends the
report and draft buttons to your chat.

## What keeps running when a job is interrupted

- The workflow saves an Omega checkpoint after every step. On restart, finished steps do not run again
  (`npm run crash-test` proves this with a real SIGKILL).
- Database writes are upserts: emails by id, triage and research by email/opportunity, prep kits by email,
  drafts unique per `(email_id, kind)`, deliveries by key. Re-running a step does not duplicate drafts.
- Telegram delivery is at-least-once only in the tiny window between a send and its delivery record; it
  never sends email or social posts.

## Honest limits

- Laptop off = agents off. Use Option A (keep it on) or Option B (a machine that stays on).
- No cloud deployment was created for you; the service file is configuration you or a host apply.
- Live Gmail, Telegram, Tavily and vendor model calls were not tested here (no credentials).
- Keep `data/` private: SQLite and checkpoints are plain text on disk. Back up `data/opportunity-desk.sqlite`
  if you want a copy of your desk history.
