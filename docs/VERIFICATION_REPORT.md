# Verification report

## Version 1.6.0

All 11 tests, lint and the production build passed. The browser test checked dismissal, selection, filter changes and confirmation. The isolated worker test covered single and bulk close, changed URLs, stale attempts, departure tracking, preservation of unselected tabs, and opting in to a unique older match while skipping duplicates. All four paired profiles loaded version 1.6.0. No personal tabs were closed during deployment.

## Version 1.5.0

All 11 tests, production build and lint passed. Isolated Chromium tests checked tab closure and replacement, reusing a tab after cancellation, detecting a call without a click or microphone label, and withholding Joined until an identity matches. Browser UI tests exercised Reopen tab. The API rejected duplicate retries and preserved the previous timeout. All four installed instances reconnected. The live report returned HTTP 200. The active Meet interface showed Leave call and Chat with everyone alongside a microphone error. No live retry or retroactive join was recorded.

## Version 1.4.0

All 11 tests, lint and production build passed. Chromium with intercepted test pages demonstrated mic and camera shutoff in the lobby, waiting after a test click and admission detection after two observations of in-call controls. In-call microphone controls remained unchanged. The test uses an isolated database. Real Meet labels, device state and admission are unverified. Earlier tasks were not replayed.

## Version 1.3.0

Lint and build passed. All 11 tests passed. The unpacked worker opened 12 intercepted meeting tabs at concurrency three with the expected email hints, focused the selected tab and recorded no joins. Another simulated identity required manual verification. All three paired profiles loaded 1.3.0. Live Meet account selection and admission remain unverified.

## Version 1.2.0

Lint, production build and all 11 tests passed. The unpacked extension registered two simulated accounts across a gap on first pairing without a dashboard request. Chrome automation checked the Opera setup instructions. The running dashboard showed the correct local extension folder. The three upgraded live profiles reconnected and reported 12 verified accounts with no duplicate additions.

## Version 1.1.0 update

The updated npm run verify passed lint, production build and 11 tests with zero failures. Isolated tests covered new registrations from simulated Google pages, duplicate responses, disabled accounts, renamed accounts and inconclusive or signed-out results. After upgrading the three paired instances, a live dashboard visit rechecked one account per Chrome profile and ten in Brave. No new Google login was performed. The earlier initial release results below predate this update.

Windows host, Node 22.20.0, npm 10.9.3, MongoDB 8.2 installation. Dependencies installed locally. ESLint 9 emitted a maintenance deprecation notice during install.

## Final automated results

npm run verify exited 0. Lint passed. Next.js 16.5.1 production build succeeded. Node reported 10 passed, 0 failed, 0 skipped. Six unit tests, two database/API tests, one production Chrome dashboard scenario and one unpacked Chromium extension scenario ran. Supertest, Socket.IO, real MongoDB writes and a controller restart verified snapshot persistence, including after account removal. Earlier failures in monorepo resolution, server rendering, account text layout, popup sender checks and offline test initialization were corrected before the final run.

npm start served the application on 127.0.0.1 ports 3000 and 4100. The four-browser smoke check observed Live updates on all four. No live accounts were configured.

| Installed browser | Production dashboard | Unpacked worker |
| --- | --- | --- |
| Chrome | Passed, including full UI scenario | Automated loading did not expose the worker. Install manually to verify. |
| Edge | Passed | Separate isolated worker test passed |
| Brave | Passed | Separate isolated worker test passed |
| Opera | Passed | Separate isolated worker test passed |

The three additional worker runs each passed 1 of 1. Each used a temporary profile with the same test configuration label, verified pairing and exercised wrong identity, opening, waiting and denial against intercepted pages. These results do not verify Google login, account switching or Meet markup.

## Remaining checks

No authorized live meeting or authenticated profiles were supplied. Live admission, user-confirmed joining and departure, real multi-account switching, and long-duration background suspension remain unverified. The launch controls require trusted paths and were not exercised against personal profiles. Opening an assigned tab cannot establish participation. Joined timestamps record operator confirmation. Missing departure data stays blank. The dashboard loads all history into memory, appropriate for small local deployments. The controller assumes one trusted local operator and one server process. See SECURITY.md and EXTENSION_SETUP.md before live use.
