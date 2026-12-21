# Reproduce verification

Run npm run verify for lint, the production frontend build, domain tests, MongoDB integration tests, the isolated extension test and Chromium UI tests. Monthly integration fixtures use temporary artifact storage. Tests supply simulated consent, attendance and receipts. All external AI calls in tests use mocks.

Use a local MongoDB on 127.0.0.1:27017 with permission to create and drop isolated test databases. Tests generate a random meet_test_ database per fixture and only drop that database. Reserve ports 3210 and 4210 and leave 4209 unused. Stop Next before rebuilding.

Install dependencies using npm ci. Use Chrome at the standard Program Files location or set CHROME_PATH. Supply CHROMIUM_PATH for an extension-capable test browser or install Chromium with npx playwright install chromium. The worker test also looks in the local Playwright cache.

- npm run verify runs lint, the production build and the sequential Node test suite.
- node --test tests/domain.test.js checks validation, transitions, deadlines, uniqueness rules and CSV safety.
- node --test tests/api.test.js uses Supertest and simulated Socket.IO clients. It covers rejected origins and keys, duplicate clients, registration, edits, disabled accounts, stale responses, disconnect recovery, admission denial, exports, restart and timeout.
- node --test tests/ui.test.js needs a production build. It serves Next on 3210 and drives Chrome with a mock extension and local HTML meeting. It checks navigation, account creation, login required, task submission, admission, cancellation, filters, history, narrow layout and offline UI.
- node --test tests/worker.test.js loads the real MV3 code in a disposable profile. HTTPS tab requests are fulfilled by a mock page before any workflow is requested. No simulated event is accepted as proof of joining. Repeat with CHROMIUM_PATH set to another installed executable.
- node scripts/browsers.js checks each installed browser against the running default dashboard with a temporary profile. Override CHROME_PATH, EDGE_PATH, BRAVE_PATH or OPERA_PATH when necessary.

For a live test, obtain organizer authorization, follow EXTENSION_SETUP.md and verify the displayed identity, lobby, admission, in-call state and departure against the actual meeting. Compare both exports after restarting. Test each real profile separately.
