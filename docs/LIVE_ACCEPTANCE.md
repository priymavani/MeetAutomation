# Live Acceptance Checklist

Automated tests use isolated MongoDB databases, synthetic fixtures, temporary browser profiles, and locally intercepted pages. **The following checks require an authorized live environment and remain PENDING until executed by the operator.**

## 1. Cross-Browser Compatibility Matrix

| Browser | Automated / Mock Test | Installed Browser Smoke | Live Google / Gemini / Forms |
| --- | --- | --- | --- |
| Chromium (Playwright) | **PASSED** (`58/58` suite, popup `395×510`, 42-view visual audit) | **PASSED** (headless unpacked MV3) | PENDING |
| Google Chrome | — | Prior v1.0–1.8 UI passed; v2.2.0 reload pending | PENDING |
| Brave | — | Prior v1.0–1.8 worker passed; v2.2.0 reload pending | PENDING |
| Microsoft Edge | — | Prior v1.0–1.8 worker passed; v2.2.0 reload pending | PENDING |
| Opera | — | Prior v1.0–1.8 worker passed; v2.2.0 reload pending | PENDING |

For each browser on v2.2.0:
- [ ] Reload unpacked `extension/` (confirm version `2.2.0`).
- [ ] Verify popup renders cleanly at ~380 px with Connected status.
- [ ] Verify profile identification, account discovery, heartbeat, disconnect/reconnect, and service worker recovery.
- [ ] Verify multi-account within one profile and multi-browser simultaneous connections.

## 2. Live Gemini Acceptance (Use a Dedicated Demo Account & Non-Sensitive Content)

- [ ] Open Gemini from **Response 1**; verify active account detection and prompt insertion.
- [ ] Send prompt manually; verify private `/app/<id>` URL links automatically.
- [ ] Close tab and click **Resume Gemini**; verify original chat reopens without creating a new chat.
- [ ] Test **Link existing conversation** on a manually opened private URL.
- [ ] Trigger **Capture Response** while still generating → confirm clean pending error.
- [ ] After completion, capture transcript, check user/assistant role ordering, actual vs suggested prompts, follow-up refinement prompts, existing share link (without auto-publishing), Google Doc links, and image/audio/video detection or download.
- [ ] Inspect `capture.diagnostics` in exported JSON for any selector drift in `extension/gemini-adapter.js`.
- [ ] Verify manual upload fallback for any CORS/auth-blocked media.

## 3. Live Google Forms Acceptance (Use an Organizer-Owned Test Form)

- [ ] Create a test form with short text, paragraph, email, number, radio, checkboxes, dropdown, date, time, rating/scale, grid, section break, conditional branch, and file upload.
- [ ] Inspect with matching account and verify extracted title, sections, required flags, and options.
- [ ] Test wrong account and signed-out profile → confirm preparation pauses without writing participant data.
- [ ] Test correct account → confirm supported controls fill, unsupported/file/additional-section items are listed as manual, and the form is **never** auto-submitted.
- [ ] Modify one question on the live form → confirm preparation stops until reinspected and remapped.
- [ ] Only on an authorized real submission: complete manual steps, submit personally, record genuine receipt reference, and verify persistence after controller restart.

## 4. Live Google Meet Task 1 Acceptance

- [ ] Verify canonical `https://meet.google.com/abc-defg-hij` link opens in intended profile.
- [ ] Verify pre-join mic/camera shutoff attempt, waiting-for-admission observation, manual identity confirmation, departure recording, and tab-close behavior.
