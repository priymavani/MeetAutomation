# Phase 3 operator guide

## Run and review

Restart the controller and frontend with `npm run dev` from MeetAutomation. Reload the unpacked extension in each browser profile. There are no permission or worker changes.

Open Monthly events, select an event and open Master prompt. If generation is disabled, review the current analysis in Requirements, map every creative feedback question and deliverable to a typed artifact and approve. Older title-only configurations remain readable. The advanced generator needs an approved typed version.

Choose **Generate master prompt** or **Regenerate with AI**. The provider receives event context, creative questions and constraints. Use only materials cleared for provider use. The generator does not query participant records, survey answers, credentials or chat history. Remove pasted private data and raw URLs from the creative brief before generation. Detection of embedded commands and personal data is heuristic.

**Use local template** creates a separate local draft without an API call. Provider errors never trigger a silent fallback. The existing MONTHLY_AI_KEY, MONTHLY_AI_URL and MONTHLY_AI_MODEL settings apply. No new key is required. Prompts have a 120-second timeout per request and at most one repair for invalid output. Run `node scripts/check-prompt.js` for a synthetic provider probe that can consume quota.

Review every instruction, warning and evidence requirement. Edit the prompt, save and revalidate, compare versions, copy or download Markdown. Keep the bracketed IDs, labels, collection lines, constraints and checklist intact. The conservative validator can flag equivalent rewording. It checks structure and several unsafe patterns and cannot guarantee semantic correctness. Only approve after reading the full text.

## Data and implementation

- extension/popup.html, popup.css and popup.js constrain the root and content width, separate status from profile identity and retain the existing pairing, dashboard and tab actions. The old body-only width was limited to 100vw during intrinsic sizing, while the root had no minimum width and overflow-wrap allowed breaks anywhere. Long values can now wrap without shrinking the header. No registered account total or last-seen time is fabricated. Counts use current tracked tabs and their distinct emails.
- backend/monthly/prompt-generator.js parses approved Phase 2 snapshots, classifies outputs and requests structured coaching steps. It compiles validated steps into the prompt, attaches exact source labels and computes coverage from the resulting text. The same check runs for edits and approval. Files, share links and actual refinement records require real evidence. Ratings and reflections require participant input. The final summary must mark absent evidence PENDING.
- backend/monthly/prompts.js and router.js handle generation, manual edits and approval. POST /monthly/{event}/prompts takes mode AI, LOCAL or MANUAL and baseVersion equal to the approved analysis version. MANUAL also needs parent and text. POST /monthly/{event}/prompts/{prompt}/approve approves the selected version. The old untyped endpoint remains for legacy clients. Existing event locks reject duplicate generation requests. Transient progress uses the existing Socket.IO refresh mechanism. An interrupted request must be started again after restart.
- models.js extends masterPrompts under its unique event/version index. Each version stores analysisVersion, checksum, title, text, sections, coverage, provider, model, generatedAt, mode, warnings, validationErrors, status, approvedAt and manual parent history. pipeline.js and router.js mark superseded versions OUTDATED. Session snapshots keep the original prompt, promptVersion and separate context. Optional context properties on session creation are goals, visual, musical and additional. The existing direction field is preserved.
- frontend/app/prompt.js, monthly.js and style.css add a responsive editor, metadata, coverage, historical comparison, validation and export. Draft edits hide saved coverage until revalidated. Unapproved and outdated versions cannot start new sessions.

## Verification

Baseline passed 21 tests. Final lint, production build and 24 tests passed with zero failures or skips. The separate popup and responsive audits passed. The upgraded suite adds prompt contract, bounded repair, versioning, failure, stale approval, concurrency and session coverage. Run `npm run verify`, `node --test tests/popup.mjs` and `node --test tests/visual.mjs`. The browser tests use disposable Chromium profiles and isolated MongoDB data. The visual audit covers 19 pages at six sizes including the prompt editor, local generation, approval and downloaded Markdown equality.

The unpacked Chromium toolbar opened at 395 × 510 with content width 380 and title height 25. Separate popup documents were checked at 360, 380 and 420 pixels. See [connected](phase3/connected.png), [disconnected](phase3/disconnected.png), [long profile and tasks](phase3/tasks.png) and [connection error](phase3/error.png). These screenshots use simulated storage states. The worker regression test separately exercises local controller pairing. Installed personal Chrome, Edge, Opera and Brave toolbars were not exercised.

The configured gemini-helium model timed out. A one-off gemini-2.5-flash request returned HTTP 404. The same provider and key worked with gemini-3.1-flash-lite on both synthetic themes. For December, 13 creative requirements were covered, seven required genuine evidence and six additional feedback fields needed participant input. The storytelling case covered three creative items, three evidence items, a participant reflection and a separate rating. No real participant materials were sent. The saved .env file was left untouched. Set MONTHLY_AI_MODEL=gemini-3.1-flash-lite and restart to use that tested model. This shared setting affects other monthly AI tasks too.

The phase ends at prompt preparation. There are no new capture, submission, media retrieval or winner-selection features.
