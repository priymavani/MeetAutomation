# Troubleshooting Guide

## Startup & Connection

- **Dashboard stuck on Connecting / Origin rejected**: Always open `http://127.0.0.1:3000` (exact numeric loopback). `localhost` redirects automatically; if cached, clear or open the numeric URL directly.
- **MongoDB unavailable**: Check `Get-Service MongoDB` in PowerShell. Run `Start-Service MongoDB` from an elevated prompt or run `mongod --dbpath <private-dir> --bind_ip 127.0.0.1`.
- **Missing `extension/socket.js`**: Run `node scripts/vendor.js` and reload the unpacked extension.
- **Pairing rejected / Duplicate instance**: Copy the current 64-hex key from **Browsers → Add browser**. Do not clone a browser profile's extension storage — each profile needs a unique `instanceId`.
- **Quick health check**: Run `node scripts/diagnose.js` or open **Settings → System health, storage & backups**.

## AI Provider

- **HTTP 404 or timeout**: Check `MONTHLY_AI_MODEL` in `.env` (tested working model: `gemini-3.1-flash-lite`; `gemini-2.5-flash` returned 404 and `gemini-helium` timed out previously). Restart the controller after editing `.env`.
- **HTTP 429 (Rate limit)**: The backend retries transient `429`/`503` responses once with short backoff and logs the event under Settings. Use local templates/manual review if quota is exhausted.
- **AI vision disabled**: `MONTHLY_AI_VISION` defaults to `false`. Probe image support with `node scripts/check-analysis.js` before enabling.

## Gemini & Capture

- **"Gemini is still generating"**: Wait until generation finishes (`Stop generating` disappears) and click **Capture Response** again.
- **Image/audio detected but not downloaded**: Cross-origin/CORS/authenticated media URLs are never bypassed. Download the file manually from Gemini and upload it in **Capture results → Missing**.
- **Partial transcript warning**: Scroll up inside the Gemini chat so earlier turns load, then click **Recapture**.
- **Changed Gemini UI**: Export the capture JSON and inspect `diagnostics`. Update selectors in `extension/gemini-adapter.js` and reload the extension.
- **Creative direction locked**: Direction and account lock after launch to prevent accidental cross-session mixing. Cancel or create a new response slot if needed.

## Google Forms & Nomination

- **Form changed / preparation blocked**: Reinspect the live `/viewform` URL, update mappings, approve a new mapping version, and regenerate the draft.
- **Wrong Google account**: Switch or sign in manually inside that browser profile and verify under **Google accounts**.
- **Missing attendance or feedback confirmation**: Confirmations require real recorded receipts and explicit observation — profiles alone never satisfy eligibility.

## Storage & Backups

- **Missing local files**: Run `node scripts/audit-db.js` to list missing or unreferenced files. Restore missing files from a backup archive without overwriting healthy records.
- **Checkpoints / interrupted runs**: Controller restart automatically marks interrupted verification runs `INTERRUPTED` and interrupted form preparations `MANUAL_ACTION_REQUIRED`. Re-run verification or inspect the open browser tab before resuming.
