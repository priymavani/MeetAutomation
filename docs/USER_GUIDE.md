# Complete User Guide (Monthly Event Workflow)

MeetAutomation supports recurring monthly events through an **8-stage guided workflow**, alongside Task 1 Google Meet coordination.

## 1. Initial Setup

1. Follow [INSTALLATION_WINDOWS.md](INSTALLATION_WINDOWS.md) to install dependencies, verify MongoDB, configure `.env`, and start the app.
2. Load the unpacked `extension/` folder in Chrome, Edge, Brave, or Opera and pair each browser profile.
3. Open **Settings → System health, storage & backups** to verify MongoDB, connected browsers, AI provider configuration, and local storage health.

## 2. Running a Monthly Event (Stages 1–8)

Open **Monthly events → Create event**, enter name and month, then click the event. The **Overview** tab shows the **Event workflow guide** with real DB-computed progress and a **Continue Event** button.

1. **Stage 1 — Event setup**: Set event date, optional linked Google Meet record, and upload blank theme briefs, instruction screenshots, pre-survey PDF, feedback PDF, and nomination form PDF (24 MB max each).
2. **Stage 2 — Requirements analysis**: Confirm materials contain no personal data, then click **Analyze requirements** (or **Extract draft questions locally** offline). Review extracted form questions, typed artifacts, source citations, and conflicts. Resolve every conflict decision, then check review confirmation and click **Approve requirements**.
3. **Stage 3 — Master prompt**: Click **Generate master prompt** (or **Use local template** offline). Inspect requirement coverage and warnings. Edit if needed (creates a new version) and click **Approve prompt**.
4. **Stage 4 — Gemini responses**: Create numbered responses (**Response 1, 2, 3** or more). Pick a consenting participant (or Demonstration) and an active paired Google account. Enter a creative direction and click **Open Gemini**. Review the prepared prompt and press **Enter** yourself. Wait for the private `/app/<id>` route to link (or link manually if needed).
5. **Stage 5 — Artifact capture and verification**: Click **Capture Response** (from the card, details, or extension popup). Review transcript, creative text, actual vs suggested prompts, images, audio/video, docs/links, and missing items. Upload missing files manually into the response if direct capture is blocked. Open **Verify artifacts**, review every warning/candidate, confirm ownership, and click **Finalize response** to freeze an immutable snapshot.
6. **Stage 6 — Participants and forms**:
   - In **Participants**, set shared defaults and import CSV/XLSX/paste rosters. Review columns, confirm genuine consent, and link participant-owned verified snapshots.
   - In **Forms**, configure Pre-survey and Feedback live `/viewform` URLs, inspect with the matching account, validate/approve mappings, enter genuine confirmed participant answers, generate drafts, prepare supported browser controls, review manually, have the participant submit personally, and record the real receipt reference.
7. **Stage 7 — Best entry and nomination**:
   - In **Nomination**, compare eligible finalized participant entries (demonstrations are excluded).
   - Review/approve the evaluation **Criteria** rubric, score entries manually (or with authorized anonymous AI assistance), and separately confirm the selected winner.
   - Upload genuine organizer **Event evidence** and verify it.
   - Configure and inspect the live nomination form, approve mappings, enter manual answers, generate/approve the nomination draft, prepare supported controls in the authorized organizer browser profile, submit personally, and record the genuine receipt.
8. **Stage 8 — Review, export and archive**: Export the redacted (or explicitly authorized detailed) nomination ZIP package, download an **Event backup** from Overview (or full backup from **Settings**), and advance the workflow status.

## 3. What Is Automatic vs. Manual

| Action | Mode |
| --- | --- |
| Document OCR, text extraction, requirement drafting | Automatic (local or AI) |
| Master prompt compilation & coverage validation | Automatic + human approval |
| Opening Gemini & filling prepared prompt | Assisted (human presses Enter) |
| Capturing transcript, links & accessible media | Assisted (manual fallback if blocked) |
| Verifying file integrity, MIME, dimensions & duration | Automatic + human ownership attestation |
| Pre-survey / Feedback / Nomination field preparation | Assisted (never clicks Submit) |
| Google login, Meet admission, CAPTCHA, file uploads, form submission | **Always manual** |
| Recording receipts, consent, attendance & winner confirmation | **Always explicit human confirmation** |
