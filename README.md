# MeetAutomation

Local Windows dashboard for coordinating authorized Google Meet sessions. It opens the appropriate tabs and records human confirmations. It cannot establish attendance independently.

## Start

**Recheck status (1.8.0)** — In the latest meeting report, use Recheck status beside one account or tick accounts and click Recheck status above the table. Select all respects the current filters. Leave the browser alone during the scan. Unconfirmed tabs come forward one at a time so Meet can render its controls. The dashboard shows remaining checks and the last check time. Checking does not send another join request. A previous confirmed join is retained if a later check is inconclusive. Closed tabs cannot prove past participation.

**Timeout recovery (extension 1.7.1)** — Keep the paired profile and its original Meet tabs open. The controller schedules one read-only check 45 seconds after timeout, even for a completed report. An offline profile is checked when it reconnects. The extension checks the same assigned tab twice, one second apart. Joined uses the confirmation time. Call detected means the controls suggest a call but identity or visibility still needs confirmation. Use Show tab to inspect it, then Reopen tab to resume verification if needed. The Recheck timed-out tabs button retries unresolved checks for the whole report without opening tabs. Newer runs of the same meeting link supersede older checks.

Use Node 22.20 or compatible newer Node, npm and a local MongoDB service. In PowerShell, check MongoDB with `Get-Service MongoDB` and run `Start-Service MongoDB` from an elevated prompt if stopped. If you installed only the binary, create a private data directory and run mongod with --dbpath pointing there and --bind_ip 127.0.0.1. Use just one server.

```powershell
Set-Location D:\Meeting_browser_extention\MeetAutomation
npm ci
npm run build
npm start
```

Open http://127.0.0.1:3000 using the exact host. This workspace already has dependencies and a build. Subsequent starts need only npm start. Ctrl+C stops the servers. For development use npm run dev instead. npm run setup installs dependencies and postinstall copies the packaged Socket.IO client. npm run lint, npm test (after building) and npm run verify are available.

The controller listens on 127.0.0.1 port 4100. Default database is mongodb://127.0.0.1:27017/meet_automation. To change either, copy .env.example to .env, edit it and restart. Update the port in Settings and paired popups. Settings also stores timeout, per-task concurrency and browser paths.

## Automatic Google account checks

Use Browsers → Add browser for setup instructions and the extension folder path. New pairings and reconnects automatically check signed-in accounts without any email entry. Open or reload Dashboard to repeat the scan, or use Check now on Dashboard, Browsers or Accounts. Keep the browser open. Version 1.2.0 needs access to https://myaccount.google.com/ in each profile. Reload older unpacked copies from the browser's Extensions page.

The extension checks Google Account identity labels in the background. New matches are registered as active. Existing labels and disabled settings are preserved. Removing an account while it is still signed in allows it to be rediscovered. Use Disable to exclude it from tasks. A missing identity is inconclusive unless Google explicitly displays a signed-out page. Use Verify for uncertain rows. Meeting tasks still require confirmation.

## Workflow

**Close meeting tabs** — In Meeting history open the report and use Close tab beside an account, or tick accounts and use Close selected tabs. Select all applies to the visible eligible rows and filters clear the selection. Confirming will disconnect anyone in the closed tabs. A closed tab can be reopened from its row.

Older timed-out or cancelled tabs may no longer have saved assignments. For the most recent workflow for that meeting code, the optional Include older tabs checkbox also permits a single matching Meet URL and email hint in the same profile, including a manually opened tab. Leave this off if unsure.

**Recover one account** — Open Meeting history, choose the meeting and click Reopen tab beside the affected email. The extension looks for an existing tab with the same meeting URL and email hint before opening a new one. This starts a fresh check for that row, even after the original timeout. Previous attempts stay available under Notes. Use the original browser profile and keep it connected.

**Confirm identity** — If the report says In call unverified, choose Show tab, check which Google account is actually in Meet and open the extension. Enter that email and confirm only if inside the call. A timeout indicates missing confirmation. It does not establish that admission failed.

1. Follow [extension setup](docs/EXTENSION_SETUP.md). Review automatically registered emails under Accounts. Sign in yourself and use Check now if needed.
2. For an authorized test, use a canonical https://meet.google.com/abc-defg-hij style link without query parameters. Choose active accounts and start. The default five minutes includes offline time and organizer delays.
3. The worker checks each email against a fresh Google Account page. A match opens Meet in a background tab. Use Show tab in the report and check the Meet identity before joining yourself. If verification is inconclusive, use Show tab and verify the displayed email through the extension. Check the mic and camera before joining. The extension tries to turn off both devices in the lobby and watches for admission after your click. Report the result manually if needed. Use the popup when leaving.
4. Open Meeting history to inspect the per-account record or export all rows. Cancelling stops pending work and leaves tabs and live calls alone.

Read [user guide](docs/USER_GUIDE.md), [Windows installation](docs/INSTALLATION_WINDOWS.md), [architecture](docs/ARCHITECTURE.md), [backup & restore](docs/BACKUP_RESTORE.md), [security](docs/SECURITY.md), [testing](docs/TESTING.md), [live acceptance](docs/LIVE_ACCEPTANCE.md), [troubleshooting](docs/TROUBLESHOOTING.md), [Phase 9 release report](docs/PHASE9.md) and [changelog](CHANGELOG.md).
