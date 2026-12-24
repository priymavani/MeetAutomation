# Windows Installation & Startup Guide

## Prerequisites

- Windows 11 (or Windows 10 x64)
- **Node.js** 22.20+ (tested on `v22.20.0`, `npm 10.9.3`)
- **MongoDB** 8.x running locally on `127.0.0.1:27017`
- One or more supported Chromium browsers: Google Chrome, Brave, Microsoft Edge, or Opera

No administrator privileges are required after MongoDB is running. Paths containing spaces are supported.

## 1. Install Dependencies

```powershell
Set-Location "D:\Meeting_browser_extention\MeetAutomation"
npm ci
```

`postinstall` runs `node scripts/vendor.js` to copy `socket.io-client` into `extension/socket.js`.

## 2. Configure Environment

Copy `.env.example` to `.env` if you do not already have one:

```powershell
Copy-Item .env.example .env
```

Review non-secret defaults:

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/meet_automation
PORT=4100
# MONTHLY_STORAGE=.local-monthly
# MONTHLY_AI_KEY=<your server-only key>
# MONTHLY_AI_URL=https://generativelanguage.googleapis.com/v1beta/openai/chat/completions
# MONTHLY_AI_MODEL=gemini-3.1-flash-lite
# MONTHLY_AI_VISION=false
```

Never commit `.env`, `.local-pairing`, logs, exports, or backups.

## 3. Verify MongoDB

```powershell
Get-Service MongoDB
# If stopped (elevated PowerShell):
Start-Service MongoDB
```

## 4. Start the Application

**Development mode**:
```powershell
npm run dev
```

**Production-like mode**:
```powershell
npm run build
npm start
```

Open **http://127.0.0.1:3000** (use `127.0.0.1`, not `localhost`; `localhost` automatically redirects to `127.0.0.1`). The local controller binds exclusively to `127.0.0.1:4100`.

## 5. Install the Unpacked Browser Extension

1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`, `opera://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder inside MeetAutomation.
4. Click the MeetAutomation icon → **Controller settings**.
5. Enter a unique **Profile** name, port `4100`, and the 64-hex **Pairing key** shown under **Browsers → Add browser** on the dashboard.
6. Click **Save and connect**.

## 6. Diagnostic & Maintenance Commands

```powershell
node scripts/diagnose.js          # System health check (redacted)
node scripts/audit-db.js          # Non-destructive DB + storage integrity check
node scripts/backup.js            # Create full backup ZIP
npm run verify                    # ESLint + production build + automated tests
```

## Moving to Another Windows Computer

1. Run `node scripts/backup.js` on the old machine to export a full backup ZIP.
2. Install Node.js 22+, MongoDB, and your browsers on the new machine.
3. Clone/copy MeetAutomation, run `npm ci`, and create a fresh `.env` with your own keys.
4. Restore the backup following [BACKUP_RESTORE.md](BACKUP_RESTORE.md).
5. Build and start (`npm run build && npm start`), then reload and re-pair the unpacked extension in each profile (a new `.local-pairing` key is generated automatically).
