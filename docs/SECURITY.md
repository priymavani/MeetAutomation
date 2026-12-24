# Security and Privacy Model

## Local Trust Boundary

- MeetAutomation assumes **one trusted local Windows operator** on a private machine.
- Both frontend (`127.0.0.1:3000`) and controller (`127.0.0.1:4100`) bind exclusively to loopback.
- Controller HTTP endpoints enforce `Host`, `Origin`, and `X-Meet: 1` header checks.
- Extension WebSocket connections require a `chrome-extension://` origin and the 64-hex secret key stored in `.local-pairing` (mode `0600`).
- Do **not** expose ports 3000, 4100, or 27017 on your LAN or internet.

## Browser Extension Least Privilege

Current MV3 manifest permissions (`extension/manifest.json` v2.2.0):
- Permissions: `storage`, `alarms`, `scripting` (no `cookies`, no `history`, no `downloads`, no `<all_urls>`).
- Host permissions: `http://127.0.0.1/*`, `https://myaccount.google.com/*`, `https://gemini.google.com/*`, `https://docs.google.com/forms/*`, `https://meet.google.com/*`.
- Adapters (`gemini.js`, `forms.js`) are injected strictly on demand into the explicitly requested tab.

## AI & External URL Protections

- `MONTHLY_AI_KEY` is read solely on the Node.js backend and never sent to the browser or serialized into diagnostics/backups.
- Uploaded documents and captured Gemini transcripts are treated as untrusted data; structured outputs are Zod-validated and reject unknown IDs, nonexistent message citations, and URLs inside text-only fields.
- AI endpoints must use HTTPS (except loopback testing). Redirects are disallowed (`redirect: "error"`). Response envelopes are capped at `1.2 MB`.
- Public link probes (`backend/monthly/evidence-links.js`) allow only eligible Google Docs/Drive/Gemini share hosts, reject non-public DNS answers (IPv4 unicast check via `ipaddr.js`), pin resolved IPs, cap redirect hops (4), and read no body.
- Temporary signed media URLs (`blob:`, `data:`, expiring tokens) are flagged and never stored as permanent files.

## File & Backup Security

- Binary uploads are MIME-sniffed from file contents (`file-type`), capped at `24 MiB` (spreadsheets `2 MiB` with ZIP-bomb/macro inspection via `fflate`).
- All storage paths are validated with `resolve()` and `root + sep` boundary checks; filenames are sanitized to prevent traversal.
- Backups omit `.env`, `.local-pairing`, API keys, cookies, and tokens. Restores reject unsafe archive paths and SHA-256 mismatches before writing anything.

## Logging & Personal Data Redaction

- `backend/monthly/logger.js` automatically redacts API keys, `Bearer` tokens, emails, 64-hex hashes/pairing secrets, cookies, and passwords.
- Redacted diagnostic exports (`GET /system/diagnostics`) never include raw keys or full participant records.
- Nomination ZIP exports default to redacted mode (`details: false`); detailed exports require explicit confirmation.

## Dependency Audit

- Verified with `npm audit --omit=dev`: **0 vulnerabilities** (`info: 0, low: 0, moderate: 0, high: 0, critical: 0`).

## Remaining Operational Risks

- Native local processes running under the same Windows user can read `.local-pairing`, `.env`, MongoDB, and `.local-monthly`. Protect the Windows account and filesystem permissions.
- Google account routing uses the `authuser` query parameter on Gemini and Forms URLs, which can remain in browser history.
- If a credential is ever accidentally exposed, rotate `MONTHLY_AI_KEY` in Google AI Studio and move `.local-pairing` to private backup storage before restarting and re-pairing extensions.
