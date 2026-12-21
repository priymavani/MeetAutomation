# Acceptance tracker

- Gemini 2.1 adds account-checked prompt entry, same-tab follow-ups and local extraction from shared or linked chats. tests/worker.test.js exercises the unpacked extension on an isolated page. tests/browser.test.js and tests/chat.test.js cover matching, evidence boundaries and participant draft protection.

- Gemini workspace implements multi-turn chat, draft artifact extraction, account selection and participant feedback preparation. tests/chat.test.js covers saved conversation recovery, protected evidence and demonstration isolation with a simulated provider.

- [x] Validate the Gemini creative direction before submission and return a field-specific error for empty or overlong input.

- [x] Reproduced the localhost connection failure. Redirect the dashboard to the numeric loopback origin and cover deep links and live updates in the Chrome test.

Task 2 phases 1–15 have implementation and verification records in docs/TASK_2_VERIFICATION_REPORT.md. The December source material is loaded for administrator review. The local workflow supports creation through nomination preparation. Real provider and Google acceptance require the configured service and authorized operator.

- [x] 1.6.0 adds single and selected tab closing with filtered selection, browser acknowledgments, and optional matching for older sessions. Lint, build and 11 tests passed.

- [x] 1.5.0 adds per-participant reopening and in-call detection without an observed click or a working microphone. Lint, build and 11 tests passed. Four installed extensions reloaded. No historical join inferred.

- [x] 1.4.0 adds pre-join media shutoff and status recognition after manual admission requests. Verified with mock controls in the unpacked worker test. Live Meet remains unverified.

- [x] 1.3.0 fixes blocked queue slots. Production build and lint passed, 11 tests passed including 12 simulated account tabs at concurrency three and manual fallback.

- [x] Version 1.2.0 adds guided setup and immediate discovery on pairing and reconnect. All 11 tests passed including an empty slot between two simulated identities. Live recheck verified 12 accounts in three profiles.

- [x] Automatic account checks on Dashboard open and manual refresh. Production build, lint and 11 tests passed. Live checks returned 12 verified identities over three profiles. New account creation tested using mock Google Account pages.
1. [x] Inventory and design. Empty workspace, Node 22.20, npm 10.9, MongoDB 8.2 listener and four browser executables located.
2. [x] Validate models, CRUD, deadlines and duplicate prevention. Controller syntax passed node --check.
3. [x] Pair MV3 workers, detect duplicate connections and recover offline clients. Worker and popup passed node --check.
4. [x] Verify identity and manual meeting transitions.
5. [x] Build and exercise six responsive dashboard views.
6. [x] Persist snapshots and validate exports across restart.
7. [x] Run unit, socket, API and browser scenarios in isolation.
8. [x] Review local trust boundaries and task recovery.
Evidence for 2–8: six unit tests, two integration tests, Chrome dashboard and isolated unpacked worker passed individually. Manual identity and denial tested with intercepted pages only. Origin checks, stored secrets, duplicate instances and executable restrictions reviewed.
9. [x] Fix failures and rerun verification and production startup.
10. [x] Document results, installation and outstanding live acceptance.

Final evidence in docs/VERIFICATION_REPORT.md. npm run verify passed 10/10, production start and four dashboard checks passed. Three extra worker runs passed. Chrome installation and live Google verification remain manual.

11. [x] Schedule a persistent follow-up 45 seconds after timeout. The isolated worker test advances the due date, checks an unverified call, confirms the displayed account on a second check and verifies departure without creating another tab.
12. [x] Add selected foreground checks, preserve confirmed times, and observe call control changes between polling intervals. Cover selection and stale attempts in isolated dashboard and extension tests.
