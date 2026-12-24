# Phase 5 · Conversation and artifact capture

## Overview

Phase 5 implements end-to-end capture of explicitly associated Gemini conversations, structured transcript persistence, link classification, supported media file capture into response-scoped storage, hybrid deterministic + optional AI semantic extraction mapped to Phase 2 typed requirement IDs and Phase 3 stable output identifiers, incremental/selective recapture, and a detailed Capture Results UI — without altering final artifact verification, form submission, or nomination workflows.

## Architecture

- **Isolated Gemini DOM adapter** — `extension/gemini-adapter.js` holds all Gemini-specific selectors (`GEMINI_ADAPTER`), passed as a serializable argument into `chrome.scripting.executeScript` so live DOM changes can be updated in one place without touching orchestration logic.
- **Conversation & media collector** — `extension/gemini.js` adds `collectGeminiConversation` and the `captureResponse` action while preserving all Phase 4 actions (`open`, `resume`, `link`, `observe`, `next`, `capture`, `shared`). It:
  - Verifies active Google account email, canonical private `/app/<id>` route, and opening prompt (when `!manual`).
  - Detects active generation (`Stop response` / `Stop generating`) and returns `{ pending: true }` instead of saving partial output.
  - Excludes sidebar/navigation containers (`nav`, `aside`, `bard-sidenav`, `[role='navigation']`, `[role='complementary']`).
  - Performs bounded scroll-to-top probing (max 3 attempts) for virtualized/lazy-loaded history and marks `completeness: "PARTIAL"` with explicit reasons if earlier turns may be missing.
  - Extracts ordered messages (`id`, `seq`, `role`, `text`, structured `blocks`, observed HTTPS `links`, and `media` references).
  - Detects existing shareable links (`share.gemini.google` / `gemini.google.com/share`) **without silently publishing private conversations**.
  - Captures accessible image/audio/video bytes (`blob:`, `data:`, or CORS-allowed `https:` under a 6 MB per-item / 12 MB total inline cap, `credentials: "omit"`). Blocked/CORS/missing downloads explicitly report `manual_action_required` with a clear reason. No cookies, auth headers, or access tokens are extracted or stored.
- **Extension worker & popup** — `extension/worker.js` loads `gemini-adapter.js`, advertises `geminiCapture: true` in Socket.IO auth, and relays popup `captureActiveGemini` requests via authenticated `geminiCaptureRequest`. `extension/popup.js` and `extension/popup.css` keep the Phase 3 360–420 px width and display event name, response number, account, association status, capture status, and a context-aware **Capture Response** button only on associated Gemini tabs.
- **Link classification engine** — `backend/monthly/links.js` classifies URLs into `PRIVATE_GEMINI_CHAT`, `PUBLIC_GEMINI_SHARE`, `GOOGLE_DOC`, `GOOGLE_DRIVE_FILE`, `IMAGE_GENERATION_LINK`, `AUDIO_GENERATION_LINK`, `VIDEO_GENERATION_LINK`, `TEMPORARY_MEDIA_URL`, `EXTERNAL_EVIDENCE`, and `UNKNOWN`, preserving source message, label, tool, origin `kind` priority (`user_supplied` > `service_generated` > `observed_anchor` > `text_mention`), and temporary-URL warnings.
- **Hybrid capture & extraction engine** — `backend/monthly/capture.js`:
  - Loads pinned Phase 2 approved `Analysis` artifact requirements (`session.analysisVersion`), falling back cleanly to legacy deliverable titles.
  - **Deterministic extractor**: extracts private vs public URLs, observed links, media metadata (width, height, duration, size, MIME, SHA-256), actual user-submitted generation prompts vs Gemini-suggested prompts vs genuine follow-up refinement prompts, and `[requirementId]` / heading / bullet / revised-turn outputs (rejecting placeholders and URLs inside text-only items).
  - **Optional semantic AI extractor**: opt-in via `useAI: true` for textual creative deliverables only (`TEXT`, `PROMPT`, `PRESENTATION_SCRIPT`, `OTHER`). Treats transcripts as untrusted DATA, rejects nonexistent requirement IDs and nonexistent `sourceMessageIds`, rejects URLs in text-only items, and uses bounded repair (max 1 retry).
  - **Requirement mapper & missing detector**: reports `CAPTURED`, `PARTIALLY_CAPTURED`, `MISSING`, `AMBIGUOUS`, `UNSUPPORTED`, or `MANUAL_ACTION_REQUIRED` with specific reasons and candidate lists. Observed audio/video duration mismatches are retained as warnings for Phase 6 verification.
  - **Incremental persistence**: saves immutable `conversationCaptures` versions (`eventId`, `sessionId`, `version` unique index) and reconciles into `artifacts` by `requirementId` **without silently overwriting previously verified artifacts** (changed verified artifacts keep their original value and `verified: true`, appending the new candidate and setting `reviewState: "CHANGED"`).
- **Response-scoped file storage** — `backend/monthly/files.js` adds `saveResponseFile(eventId, responseId, category, bytes, name)` storing validated binary files at `${MONTHLY_STORAGE || .local-monthly}/events/${eventId}/responses/${responseId}/${category}/${sha256}` with MIME sniffing (`file-type`), image dimensions (`@napi-rs/canvas`), SHA-256 deduplication, 24 MB cap, and strict `root + sep` path boundary validation. Legacy flat storage paths remain readable.
- **Legacy compatibility** — `backend/monthly/browser.js` retains `shareUrl`, `parseBrowserChat`, and `importBrowserChat` for existing callers/tests while reusing `classifyLink` and fixing the `turns.indexOf(t)` lookup.
- **Controller & API routes** — `backend/controller.js` handles `geminiCaptureRequest` with full browser/session/account ownership checks. `backend/monthly/router.js` adds (all serialized per session):
  - `POST /monthly/:event/sessions/:key/capture` (extension live, share link, or manual paste fallback; real Socket.IO progress updates across `CAPTURING_CONVERSATION` → `COLLECTING_LINKS` → `COLLECTING_MEDIA` → `EXTRACTING_FIELDS` → `SAVING_ARTIFACTS` → final status).
  - `GET /monthly/:event/sessions/:key/captures`
  - `GET /monthly/:event/sessions/:key/captures/:captureId`
  - `GET /monthly/:event/sessions/:key/captures/:captureId/export?format=md|json`
  - `POST /monthly/:event/sessions/:key/captures/:captureId/reextract`
  - `POST /monthly/:event/sessions/:key/artifacts/select`
  - `POST /monthly/:event/sessions/:key/artifacts/upload` (binary raw upload into response-scoped storage)
  - `POST /monthly/:event/sessions/:key` also accepts `action: "captureResponse"` and marks `captureStatus: "CANCELLED"` on `cancel`.

## Supported Artifact Types

- **Text & scripts**: `TEXT`, `PROMPT`, `PRESENTATION_SCRIPT`, `OTHER` (deterministic + optional AI semantic extraction).
- **Prompt records**: `PROMPT_LIST` (genuine user follow-up prompts only; never fabricated).
- **Links**: `CHAT_LINK`, `DOCUMENT_LINK`, `IMAGE_GENERATION_LINK`, `AUDIO_GENERATION_LINK`, `VIDEO_GENERATION_LINK` (private vs public URLs separated; multiple Google Docs flagged `AMBIGUOUS`).
- **Media & files**: `IMAGE`, `AUDIO`, `VIDEO` (auto-captured when directly accessible, otherwise `MANUAL_ACTION_REQUIRED` with upload fallback); `DOCUMENT`, `PRESENTATION`, `PDF`, `FILE` (manual upload fallback into response-scoped storage).
- **Participant-owned**: `PARTICIPANT_REFLECTION` (always `MANUAL_ACTION_REQUIRED` until confirmed by participant).

## Database Changes (Additive Only)

- **New collection `conversationCaptures`**: unique `{ eventId, sessionId, version }` index and `{ sessionId, createdAt }` index. Stores raw messages, observed links, observed media, prompt attribution, completeness, warnings, errors, method, categories, extraction metadata, requirement snapshot, and diagnostics. Uses `suppressReservedKeysWarning: true` for the `errors` pathname.
- **Extended `geminiSessions`**: adds `captureStatus`, `captureProgress`, `lastCaptureId`, `lastCaptureAt`, `captureSummary`, `captureError`, and `conversation.title`.
- **Extended `artifacts`**: adds `requirementId`, `accountId`, `accountEmail`, `captureId`, `sourceMessageIds`, `captureMethod`, `captureStatus`, `extractionConfidence`, `metadata`, `candidates`, `reviewState`, and `isSelected`, plus `{ eventId, sessionId, requirementId }` index.

## Files Created & Modified

- **New backend**: `backend/monthly/links.js`, `backend/monthly/capture.js`
- **Modified backend**: `backend/monthly/models.js`, `backend/monthly/files.js`, `backend/monthly/browser.js`, `backend/monthly/sessions.js`, `backend/monthly/router.js`, `backend/controller.js`
- **New extension**: `extension/gemini-adapter.js`
- **Modified extension**: `extension/gemini.js`, `extension/worker.js`, `extension/popup.js`, `extension/popup.css`
- **New frontend**: `frontend/app/capture.js`
- **Modified frontend**: `frontend/app/conversation.js`, `frontend/app/event-ui.js`, `frontend/app/monthly.js`, `frontend/app/style.css`
- **Config / tests / docs**: `eslint.config.js`, `tests/capture.test.js`, `PLANS.md`, `docs/PHASE5.md`, `docs/phase5/`

## UI Screenshots

Isolated visual audit screenshots generated with synthetic fixture data:

- [Responses](phase5/responses.png) · [Mobile responses](phase5/responses-mobile.png) · [Empty slot](phase5/empty-slot.png)
- [Response details](phase5/detail.png) · [Mobile details](phase5/detail-mobile.png)

## Verification Results

- **Baseline before Phase 5 edits**: ESLint passed; `27/27` automated tests passed.
- **Final `rtk npm run verify`**:
  - ESLint (`backend extension frontend/app scripts tests`): **passed** (0 errors).
  - Next.js 16.5.1 production build (`Turbopack`): **passed**.
  - Automated test suite: **35/35 passed**, 0 failed, 0 skipped (including all 8 new tests in `tests/capture.test.js` covering December 20-requirement and Storytelling 7-requirement fixtures, link classification, prompt attribution, heading variations, revision candidates, bounded AI repair/validation, response-scoped storage & traversal rejection, MongoDB incremental capture, verified artifact preservation, Response 1 vs 2 isolation, export, re-extraction, restart recovery, and unpacked MV3 extension capture on mock Gemini).
- **Popup audit (`rtk node --test tests/popup.mjs`)**: **passed** (native toolbar `[395, 510, 380, 25]`).
- **Responsive visual audit (`rtk node --test tests/visual.mjs`)**: **passed** all 19 views across six viewport sizes.

## Mock-Only Coverage vs. Live Gemini Verification

- **Live Gemini verification**: **Not performed in this environment** (no authorized live authenticated Gemini session/profile was supplied). No live Gemini prompt, download, or share action was executed.
- **Mock-only coverage**: All extension capture, DOM selector diagnostics, image byte retrieval, audio player detection, share link detection, generating-state blocking, and wrong-account rejection were verified using an unpacked Chromium MV3 extension against controlled mock Gemini pages and isolated MongoDB databases.

### Manual Live Verification Procedure

1. Restart the controller and dashboard (`npm run dev`), then reload the unpacked extension in each paired browser profile.
2. Open an approved monthly event → **Responses**, launch **Response 1** in Gemini, send the prompt manually, and wait for generation to finish.
3. Click **Capture Response** (or use the extension popup button on the linked tab).
4. Inspect **Review Extraction** sections A–H: verify transcript ordering, private vs share URL separation, image download (or manual upload fallback), audio player/duration detection (or manual upload fallback), actual vs suggested prompts, and missing requirements.
5. Check `capture.diagnostics` inside the exported JSON capture to identify any live Gemini DOM selector drift to update in `extension/gemini-adapter.js`.

## Known Limitations & Manual Fallbacks

- Live Gemini UI markup, shadow DOM boundaries, regional labels, and CORS/download rules for Nano Banana images, Lyria audio, and Veo video remain unverified until exercised on a live authorized account.
- Cross-origin or authenticated media URLs are **never** bypassed or persisted as permanent files; when direct capture is blocked, the UI marks the requirement `MANUAL_ACTION_REQUIRED` and provides a direct response-scoped file upload fallback.
- Shareable Gemini links are **never** auto-published silently; if no existing share link is visible in the page DOM, supply it manually via the Share Link fallback.
- `CaptureResults` loads lazily per session; live multi-tab capture screenshots of the populated `CaptureResults` sub-tabs (sections A–H with real media previews) were not added to `tests/visual.mjs`.
- Pre-existing Mongoose deprecation warnings for `new: true` in legacy `router.js` routes and PDF.js `Indexing all PDF objects` remain nonfatal.

## Phase Boundary

Phase 5 ends at capture, extraction, requirement mapping, persistence, incremental recapture, and capture review UI. Final artifact verification automation, auto-approval, form preparation upgrades, automatic external form submission, and nomination upgrades are intentionally left for subsequent phases.
