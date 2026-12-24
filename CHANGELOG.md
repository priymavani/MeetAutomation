# Changelog

## 2.2.0 — Phase 9 (Final Release Stabilization)

### Added
- Unified 8-stage guided monthly workflow engine (`backend/monthly/workflow.js`), `GET /monthly/:event/workflow-status`, and Overview UI (`frontend/app/event-guide.js`) with genuine DB-computed progress, upstream-to-downstream invalidation notices, and **Continue Event** CTA.
- Structured diagnostic logger (`backend/monthly/logger.js`) with automatic redaction of API keys, tokens, pairing secrets, cookies, emails, and SHA-256 hashes.
- AI provider telemetry and bounded single retry backoff for transient HTTP `429`/`503` responses in `backend/monthly/ai.js`.
- Non-destructive database integrity audit, local storage usage breakdown (by event and category, missing/unreferenced file detection, safe cleanup preview), and system health snapshot (`backend/monthly/ops.js`).
- Validated full and event-scoped backup/restore engine (`backend/monthly/backup.js`) using `fflate` with SHA-256 manifest, traversal/tamper checks, and zero credentials included.
- System Health, Storage, Integrity, Backup & Diagnostics panel in **Settings** (`frontend/app/system-ops.js`).
- Controller endpoints: `GET /system/health`, `GET /system/storage`, `GET /system/integrity`, `GET /system/diagnostics`, `POST /system/backup`, and `POST /monthly/:event/backup`.
- Windows-safe CLI scripts: `scripts/diagnose.js`, `scripts/audit-db.js`, and `scripts/backup.js`.
- Third distinct event fixture (`fixtures/monthly/hackathon.json`) and Phase 9 test suite (`tests/phase9.test.js`).
- Complete release documentation: `docs/PHASE9.md`, `docs/USER_GUIDE.md`, `docs/INSTALLATION_WINDOWS.md`, `docs/BACKUP_RESTORE.md`, `docs/LIVE_ACCEPTANCE.md`, plus refreshed `ARCHITECTURE.md`, `SECURITY.md`, `TROUBLESHOOTING.md`, `README.md`, and `.env.example`.

### Changed
- Aligned `package.json` and `extension/manifest.json` release version at `2.2.0`.
- Added compound MongoDB indexes on `eventDocuments`, `participantEntries`, `formResponses`, `formSubmissions`, `workflowLogs`, `eventParticipants`, and `geminiSessions`.
- Replaced deprecated Mongoose `new: true` options in `backend/monthly/router.js` with `returnDocument: "after"` (eliminating all Mongoose deprecation warnings).
- Hardened `extension/gemini-adapter.js` (`2026-12-phase9`) with additional semantic account and message-author-role fallbacks.
- Cleaned up leftover unused label array on the Event setup `meetUrl` input in `frontend/app/monthly.js`.

## 2.1.0 — Phases 1–8
- Phase 8: Best entry evaluation rubric, manual/optional-AI scoring, winner confirmation, event evidence gallery, nomination mapping/drafts, browser preparation, redacted/detailed ZIP packages.
- Phase 7: Participant roster import, shared defaults, live Google Forms inspection/mapping, snapshot-bound drafts, manual submission confirmations.
- Phase 6: Artifact verification runs, media validation (`mediabunny`), public link probes (`ipaddr.js`), immutable verified response snapshots.
- Phase 5: Conversation capture, isolated Gemini DOM adapter, link classification, response-scoped media storage, hybrid deterministic + optional AI extraction, Capture Results UI.
- Phase 4: Three-response workspace, numbered slots, identity-bound Gemini session lifecycle, private route recovery.
- Phase 3: Popup sizing fix (`360–420 px`), staged master prompt generator, immutable versions and coverage validation.
- Phase 2: PDF/OCR requirement analyzer, source-linked graphs, conflict checks, immutable `requirementAnalyses`.
- Phase 1: Unified dark grey glassmorphism interface and event-scoped navigation.
