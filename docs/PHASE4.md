# Phase 4 · Response workspace

## Run and recover a response

1. Restart the project with `npm run dev` so the controller loads the new routes and migrates existing sessions. Reload the unpacked MeetAutomation extension in each paired profile. No new manifest permissions are required. Check Browsers for a connection.
2. Open Monthly events, choose the approved event and open **Responses**. Check the requirements and approved prompt version. Empty slots have no database session. Create a response in slots 1–3 or add another. Select a demonstration or a consenting participant and their authorized account. Check the email, browser and profile. Finish any manual Google login and verification in the paired profile.
3. Enter a creative direction. Review the composed prompt in response details. The approved prompt stays unchanged. After launch begins the selected account and direction are locked to prevent accidental reassignment.
4. Choose **Open Gemini**. Check the prepared text and press **Enter** yourself. Prompt ready means text was prepared. Conversation linked means a private route was verified. Neither status indicates completed work. Wait for the link before closing the tab.
5. Use **Resume Gemini** to focus the verified original tab or reopen the saved private route. Reconnect an offline profile first. If no private route was saved and the original tab is gone, use **Link existing conversation**. Paste the private Gemini conversation URL, confirm ownership, then let the extension check the selected account and route. Check the conversation yourself when linking manually, as an external conversation may have a different initial prompt.
6. Existing capture, artifact review, API chat and transcript imports remain available in details and Advanced Tools. Private URLs do not grant access to other users. Public links are separate, supplied explicitly. The extension does not enable sharing.

## Storage and boundaries

- The MongoDB session ID identifies the response. Partial unique indexes enforce one response number per event and exclusive ownership of a private conversation ID. The session stores entry and account associations, browser instance and profile, approved analysis and prompt versions, direction, composed text in `prompt`, SHA-256 checksum, status history, errors and conversation metadata. A tab ID is a temporary hint.
- On startup, older unnumbered sessions with entries receive the first available number in creation order. Their original prompt text is retained. The entry receives the same number. Existing records and artifacts are preserved. Records missing the corresponding entry are skipped. The migration cannot reconstruct a private URL from a public share link.
- Browser session storage holds the temporary verified mapping. The extension checks the visible Google identity and editor, preserves unsent text and checks the initial user prompt for automatically associated chats. Only supported Gemini private routes under `/app/<id>` or `/u/<number>/app/<id>` qualify. The stored URL is canonicalized and reopened with the selected account. If verification fails, the workflow stops for review. Resume never falls back to starting a new chat.
- Session actions are serialized per response. A repeated open after successful launch follows the resume path. Cancellation blocks further actions and requests cleanup of the associated mapping. It does not delete the Gemini conversation.

## Interfaces

Under `/monthly/:event/sessions`, GET lists sessions and POST accepts approved promptId, direction, optional context, responseNumber, accountId and optional memberId. Numbered browser sessions require an active account. Advanced manual sessions use `manual: true`. Older callers may omit the number for automatic assignment.

GET `/:key` returns details. POST `/:key` accepts account, direction, open, resume, link (url and confirmed set to true), cancel and existing chat and capture actions. GET `/:key/conversation` returns event, session, entry, account, browser and instance references, conversation metadata, analysis version, typed artifact requirements, prompt ID, version and checksum for future capture. Phase 4 adds no new extraction, media download or submission engine.

Paired Socket.IO clients advertise `geminiSessions`. The controller waits up to 30 seconds for a correlated `geminiWorkspace` acknowledgement. The reference includes event, session, entry, account, browser instance, action and request UUID. The worker reports `geminiObserved` on private route detection. The controller checks the launch reference and ownership before saving. Disconnects update affected browser sessions. The controller sends `geminiCancelled` on cancellation of a launched session.

## Files changed for Phase 4

- Controller and persistence — `backend/controller.js`, `backend/monthly/{models,router,sessions}.js`
- Extension — `extension/{gemini,worker,popup}.js`, `extension/popup.css`
- Dashboard — `frontend/app/{monthly,event-ui,conversation,response-settings}.js`, `frontend/app/style.css`
- Verification — `tests/{mock,worker.test,sessions.test}.js`, `tests/visual.mjs`
- Handoff — `PLANS.md`, this document and the screenshots below

## Screenshots

[Empty slot](phase4/empty-slot.png) · [Responses](phase4/responses.png) · [Response details](phase4/detail.png) · [Mobile responses](phase4/responses-mobile.png) · [Mobile details](phase4/detail-mobile.png)

## Verification results

- Before editing, the baseline passed 24/24 tests.
- `npm run verify` passed ESLint, the Next.js production build and 27/27 tests, including meeting, pairing, discovery, analysis, prompt, session, capture and form regressions.
- `node --test tests/popup.mjs` passed the unpacked popup audit with a 380 px content area.
- `tests/visual.mjs` passed 19 views across six viewport sizes, including an empty slot, selecting an account, creating Response 3, opening and resuming it and handling an offline profile. The screenshots use synthetic fixture data.

## Test boundaries

The controlled test uses local MongoDB, the real controller, paired Socket.IO and an unpacked Chromium extension with intercepted Google and Gemini pages. Three synthetic accounts receive independent prompts and private routes. It closes the first tab, clears temporary extension session mappings to simulate browser state loss, restarts the controller and resumes the first saved conversation. It checks that the other two sessions retain their own associations.

A physical browser restart and live Google accounts were not tested. Google sign-in screens, account labels, chat markup, regional UI changes and private route behavior still need live acceptance in each target browser. No prompt was sent to a live Gemini account during Phase 4 testing.
