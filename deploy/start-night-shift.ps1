# Starts the Opportunity Desk night shift in the background on Windows.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File deploy\start-night-shift.ps1
#   powershell -ExecutionPolicy Bypass -File deploy\start-night-shift.ps1 -Hours 8 -IntervalMinutes 15
#
# Needs: Node.js 22.18+, `npm install` done once, and .env with Gmail keys.
# Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID to approve from your phone.
#
# The agents run only while this computer is on. When the laptop shuts down the
# process stops; saved data, checkpoints and drafts wait for the next run.
# To start it at logon, register this file with Windows Task Scheduler
# ("At log on" trigger, program: powershell.exe, arguments:
#  -WindowStyle Hidden -ExecutionPolicy Bypass -File <full path>\deploy\start-night-shift.ps1).

param(
  [int]$Hours = 6,
  [int]$IntervalMinutes = 15
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path (Join-Path $root "node_modules"))) {
  throw "Run 'npm install' in $root first."
}
if (-not (Test-Path (Join-Path $root ".env"))) {
  Write-Warning ".env is missing. Runs will use the sample inbox or offline rules only."
}

$runs = Join-Path $root "runs"
if (-not (Test-Path $runs)) { New-Item -ItemType Directory -Path $runs | Out-Null }

$stamp = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH-mm-ssZ")
$log = Join-Path $runs ("launcher-$stamp.log")
$errLog = Join-Path $runs ("launcher-$stamp.err.log")
$nodeArgs = @(
  "src/cli.ts", "night-shift",
  "--source", "gmail",
  "--hours", "$Hours",
  "--interval", "$IntervalMinutes"
)

Write-Host "Starting Opportunity Desk night shift for $Hours hour(s), one cycle every $IntervalMinutes minute(s)."
Write-Host "Sanitized run logs: $log"
$proc = Start-Process -FilePath "node" -ArgumentList $nodeArgs -WorkingDirectory $root `
  -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError $errLog -PassThru
Write-Host "Started pid $($proc.Id). The desk runs while this computer is on. Nothing is sent or posted without your approval."
Write-Host "Approve drafts from the live desk (npm run site) or from Telegram (npm run listen)."
