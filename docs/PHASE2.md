# Event requirement analysis

## Operator guide

1. Restart the Node controller after updating the project. Open Monthly events, choose an event and go to Event setup.
2. Upload blank forms and briefs under their corresponding roles. Uploads accept PDF, PNG, JPEG or WebP up to 24 MB per file and 80 pages per PDF. Multiple documents are supported per role. Identical bytes within an event are reused, and a conflicting role is rejected. Updated files are additional sources. The original remains available.
3. Expand a file to compare page text with its preview. Check OCR, unreadable choices, required markers and page boundaries. Retry processing reuses the stored original. English OCR is local. Pages containing both images and text can produce repeated lines.
4. Use **Extract draft questions locally** for a preliminary manual draft. It detects likely questions ending with a question mark or required marker. It cannot infer a complete creative brief or reliable answer choices. Add artifact requirements and edit event information. Use the JSON editor for advanced corrections, new questions, conditional rules, grids or source references.
5. For AI analysis, use materials free of participant information. Confirm consent on screen and choose **Analyze requirements**. Only event name, description, instructions and document identifiers, roles and extracted pages are included. Common emails and phone numbers are redacted from text on a best-effort basis. Names and other identifiers can remain. Optional image input sends original images without redaction. Never upload completed surveys or private rosters as briefs.
6. In Requirements, select the current version. Check all three forms, especially feedback. Expand source references, resolve conflicting instructions, correct classifications, select matching artifacts and save corrections. Select the review checkbox and choose **Approve requirements**. Saving creates a new version. Earlier versions are read-only. Reanalyze when sources change. The last approved configuration stays active until another approval.
7. If a request fails, inspect the status. Provider failure creates an explicitly labeled local fallback. Retry AI after correcting setup. No provider response is approved automatically.

## Provider

Use the existing project .env file. Keep keys out of source control.

```dotenv
MONTHLY_AI_KEY=<server-only key>
MONTHLY_AI_URL=https://generativelanguage.googleapis.com/v1beta/openai/chat/completions
MONTHLY_AI_MODEL=gemini-2.5-flash
MONTHLY_AI_VISION=false
```

Keep your existing working model. Run `node scripts/check-analysis.js` to probe both text and image support with a synthetic story and screenshot. This uses the configured API and may consume quota. Set MONTHLY_AI_VISION=true and restart only after confirming image support. The administrator must also opt in per analysis. The image budget is 12 MB total. PDFs always use local text extraction and OCR. No raw PDF input is assumed.

Requests use HTTPS except loopback, disallow redirects, have a 60-second timeout per attempt and allow one repair attempt for invalid output. Input text is limited to 400,000 characters, response envelopes to 1.2 MB and generated text to 180,000 characters. OCR pages are limited to 30,000 characters with a warning. Saved configurations are limited to 900 KB.

## Data model and API

Event routes below are relative to /monthly/{eventId}. Existing local controller and origin checks still apply.

- POST /documents?role=EVENT_THEME&name=brief.pdf uses a binary request. Other roles are ACTIVITY_INSTRUCTIONS, PRE_SURVEY, PARTICIPANT_FEEDBACK, NOMINATION_FORM and ADDITIONAL_REQUIREMENTS. Existing lowercase role aliases still work. POST /documents/{id}/retry reprocesses an owned document.
- POST /analyze accepts { "authorized": true, "images": false }. POST /local-analysis runs offline. Both store drafts. POST /draft-requirements and /requirements accept {requirements, forms, baseVersion} with reviewed set to true for approval. Use the most recent version or zero for a new workspace. The original unversioned manual format is retained for legacy clients.
- eventDocuments retains metadata and page text. Local originals use the event ID and SHA-256 hash. events stores progress, stale state, active requirements and approval/version pointers. requirementAnalyses has a unique eventId/version index, input checksums and fingerprint, provider, model, parent, origin, warnings, configuration, timestamps and approval decision. Legacy approvals are snapshotted on first change. formSchemas retains compatible versions. No destructive migration is required.
- The configuration contains requirements.artifacts and forms.pre, forms.feedback and forms.nomination. The canonical fields use fieldType and source. The compatibility projection uses lowercase type and GENERATED_ARTIFACT for existing forms. CHECKBOX_GRID metadata is retained but the legacy form renderer still uses its existing grid behavior. No new submission logic was added.
- Stable artifact IDs link questions via artifactId. Reverse field IDs are rebuilt on save. Identical source, title and type or question can preserve IDs on regeneration. Review changed wording and ambiguous duplicates. Ownership, capture, tool, document, page, required flag, validation and review status are recorded. Validation rules describe later capture needs. They do not verify media in this phase.
- Cross-document rules flag differences in durations, eligibility, winner selection and repeated questions. AI can report additional issues. These checks can flag harmless variations and miss subtle contradictions. Approval requires human review. A single local controller serializes event writes. MongoDB writes across collections are not a multi-document transaction.

## Code and verification

The domain schema and processing code live in backend/monthly/{domain,files,local-analysis,analysis,ai,pipeline,models,router}.js. The review controls live in frontend/app/{monthly,event-ui,review}.js. See tests/analysis.test.js, tests/visual.mjs and fixtures/monthly/{december-analysis,storytelling}.json. Run npm run verify, then node --test tests/visual.mjs with a local MongoDB instance and Chromium. Tests use isolated databases and synthetic materials.
