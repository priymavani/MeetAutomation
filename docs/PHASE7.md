# Phase 7 · Participants and form preparation

## Operator guide

1. Start MongoDB. From MeetAutomation run `npm install` on a new checkout, then `npm run dev`. Reload the unpacked extension in each participating browser profile and review the new Docs host permission. Confirm the profile is online under Browsers and verify the intended email in Accounts.
2. Open Monthly events, select an event and review the approved Requirements. Check both question sets, field types, choices, evidence requirements and conditional rules. Correct the analysis and approve it again if needed. A form title by itself cannot define a Phase 7 draft.
3. In Participants, set shared defaults. Add a person or download the template and import CSV, XLSX or spreadsheet paste. Use text cells for phone numbers and IDs with leading zeros. The parser limits imports to 2 MiB and up to 2,000 data rows. Review proposed column names, map custom fields, correct invalid values and select rows before importing. A duplicate requires review of the existing record. Keep CSV exports private.
4. Open the participant profile. Confirm consent only after receiving permission. Individual values override shared defaults. An incomplete profile can be saved. Supply the matching email before using Google account assistance or verified work. Archiving revokes consent. After restoration, reconfirm consent.
5. In Forms choose Pre-survey or Participant feedback. Under Configuration save the full Google Forms responder URL ending in /viewform. Expand short links in the browser first. Select a paired account with access and inspect. Review the title, visible sections, required flags, types, choices and reported constraints. You can enter the structure manually when inspection is unavailable.
6. Open Mapping. Check suggestions, select the source and path for each question and match the corresponding live control. Review conflicts, unmatched questions and differences. Validate, review the participant preview and approve. Saved templates are starting points. Revalidate them for the new event and form. Repeat independently for the second form.
7. Collect the pre-survey **before** the activity. Use Answers to enter or import actual responses keyed by question ID. Review imported values with the participant. Only mark them confirmed after the participant agrees. Optional answers can be marked not applicable. Never reconstruct missed pre-surveys or infer ratings from creative work.
8. For creative feedback, use the participant's own response in the existing response workspace. Capture, verify, review and finalize it. In Creative evidence, confirm ownership and select the matching snapshot. Demonstrations cannot supply participant work. Recapture requires another review and, when relevant, a new assignment and draft.
9. Generate, validate and review the draft. Bulk controls generate or validate local drafts only. Correct values at their source in Profile, Answers, Mapping or Creative evidence. Regenerate explicitly and compare versions. Export JSON or readable answers if needed. Approve only the reviewed version.
10. Prepare one approved form with the matching participant account. Review every visible answer in the browser. Complete any additional sections, grids, unsupported controls and uploads personally. A recorded filename is a reminder. Select the original file in Forms and check sharing permissions. The participant decides whether to click Submit. Record manual confirmation only after an actual submission, with a genuine receipt reference.

## Architecture and persistence

Phase 2 supplies the approved analysis, form schemas and artifact requirements. Phase 6 already ties a finalized snapshot to the event, session, entry, participant and reviewed artifacts. The new workflow reads those snapshots and leaves the original responses and verification records intact. It checks ownership, consent, the current finalization and requirement version, plus referenced file integrity. The roster parser and answer preparation run locally without sending imported profiles to Gemini.

The controller still serves the local Express API, authenticates the dashboard and routes work through registered Socket.IO peers. The existing monthly event workspace hosts both pages. The changes are additive. Back up MongoDB and local evidence together before an upgrade. Keep a single controller per database.

| Area | Files and responsibilities |
| --- | --- |
| Roster | `backend/monthly/roster.js` handles local import, normalization, spreadsheet safety, CSV quoting, membership and activity. Package files declare fflate for archive checks. |
| Dynamic forms | `backend/monthly/form-engine.js` suggests sources, compares schemas and validates conditional rows. `form-service.js` resolves evidence, versions, account jobs and confirmation. `form-routes.js` handles inputs, event scoping, status decoration and recovery. |
| Integration | `backend/monthly/models.js`, `router.js`, `domain.js`, `capture.js` and `backend/controller.js` integrate with existing storage, field types, capture invalidation and startup. |
| Browser | `extension/manifest.json`, `worker.js` and `forms.js` add capability registration, routing and the isolated visible-form adapter. |
| Interface | `frontend/app/participants.js`, `forms.js`, `monthly.js`, `event-ui.js`, `response-settings.js` and `style.css` integrate roster, defaults, evidence, answers, mapping and drafts with existing navigation. |
| Checks | `tests/forms.test.js`, `tests/participant-visual.mjs` and `tests/visual.mjs` cover isolated data, browser and layout behavior. |

Event stores defaults and per-kind live configuration. Member stores event-specific profile, archive state, consent, activity, provided answers and evidence assignment. Email normalization and the existing person identity support duplicate checks per event. Email-less rows use provisional identities. Keep linked identities stable when editing. The same person can participate in different events.

FormMap uses a unique event, kind and version key. Each mapping records question ID, source type and path, confidence and live question index. Its parent pins the approved schema and configuration hash. Draft revisions use a unique event, participant, kind and version key. Each contains resolved rows, provenance, a fingerprint, schema and mapping versions and the applicable snapshot ID. The existing Response holds current status and preparation details. Submission holds one confirmation per response with its source, receipt, time and draft version. Older records remain in place. No destructive migration or new credential store is required.

Sources include participant overrides, ambassador data, event defaults, approved theme, constants, participant answers and reviewed artifact or conversation data. Subjective fields require participant confirmation. Conditional rules use the referenced field's value and section visibility. Hidden questions are skipped. Version changes, changed evidence or a different live structure require review. Generating an unchanged draft reuses it. Changes require explicit replacement and preserve earlier revisions.

## Controller API

All paths below are relative to `/monthly/:event` under the existing authenticated controller. Use the event membership ID for memberId or :key. The controller derives the underlying participant ID. Valid kinds are `pre` and `feedback`.

| Method and path | Data or result |
| --- | --- |
| GET roster, GET roster/export | Membership list or CSV. Use ?template=1 or ?columns=name,email,college. |
| POST roster/parse?format=csv | Raw upload bytes. Also supports paste and xlsx. Returns rows and suggested keys. |
| POST roster/import | Send keys and rows for preview. Include selected row indices to save. |
| POST roster, POST defaults | Save a profile, apply edits, archive or restore members, or save shared defaults. |
| GET or POST roster/:key/evidence | List relevant snapshots or associate an eligible snapshotId. |
| POST form-config, POST form-inspect | Save kind, URL, title, account requirements and optional structure. Inspect by kind and accountId. |
| GET mapping/:kind | Approved schema, hash, mapping suggestions and saved versions. |
| POST mapping | Send kind, schemaId, hash, baseVersion, fields and approve. Use validateOnly with optional memberId to preview, and reviewed for acknowledged differences. |
| POST answers | Send memberId, kind and question-keyed values with origin and state. Confirmed values require explicit confirmation. |
| POST drafts | Send memberId, kind and action. Actions are generate, validate, approve, prepare and confirm. Supply version for concurrency checking, replace for regeneration, confirmed for approval, accountId for preparation and confirmed plus receipt for confirmation. |
| GET drafts/:key/:kind | Current response, revision and history. Optional version and export=json or export=text. |

Incomplete drafts show MISSING_INFORMATION. READY_FOR_REVIEW leads to APPROVED. PREPARING is persisted before the browser request. Interrupted preparation returns to MANUAL_ACTION_REQUIRED at startup. A supported complete fill yields PREPARED. Changes may yield STALE. SUBMITTED_CONFIRMED uses MANUAL_PARTICIPANT_CONFIRMATION and does not assert independent verification by Google. Opening, inspecting or filling cannot generate a submission record.

## Browser boundaries and live acceptance

The worker advertises Forms support on the paired connection. The controller uses a 30-second acknowledgement deadline and checks the request, instance, event, account and action. The adapter allows HTTPS Google Forms responder URLs and verifies the intended Google identity again on the visible page. Browser permission prompts may describe the whole docs.google.com host. Only enable access for authorized profiles.

The selected email appears in Google's authuser routing parameter and can appear in browser history. Prefilled answer parameters are limited to inspected entry identifiers for event name, month and date. Participant answers, constants and creative evidence are excluded from these parameters. Google may save drafts when fields are filled. Treat preparing a real form as disclosing those values to Google. The extension never clicks Submit, uploads a file, solves a CAPTCHA or bypasses access controls.

The adapter compares visible structure before applying supported values. It can handle ordinary text inputs, text areas, radio groups, checkboxes and native selects in the controlled fixture. Custom dropdowns, translated labels, dynamically changing controls, login prompts, hidden rules, validation enforced on submission and later sections may require manual work. An approved conditional rule can hide a local draft question. The extension cannot discover every server-side branch from one visible page. Review upload limits and branch destinations in the original form. Reinspect after edits. A mismatch blocks preparation until reviewed.

Live Google Forms acceptance is pending. Use an authorized private test form and a consenting account.

1. Include a required text question, choices, checkboxes, dropdown, conditional section and file request. Inspect and compare each visible question with the approved configuration.
2. Try a signed-out profile and a different account. Verify the task pauses and participant fields remain untouched.
3. Use the correct account and approved draft. Compare each filled value against its source. Verify the remaining manual tasks, then close the tab without submitting. Verify there is no submission confirmation.
4. Change a question or option. Verify preparation stops, refresh the structure, approve a new mapping and regenerate. Restart the controller during preparation and check that it asks for manual review.
5. For a genuine submission only, have the participant review all sections and upload authorized files, submit personally and check the receipt. Record the receipt reference once. Check that the other form and other participants are unchanged.

## Verification and screenshots

| Check | Before Phase 7 | Final result |
| --- | --- | --- |
| ESLint and Next.js production build | Passed | Passed |
| npm run verify automated tests | 41/41 | 47/47, zero failed or skipped |
| Focused Phase 7 suite | — | 6/6, also included in the 47 |
| Native popup | 1/1 | 1/1, measured 395 × 510 |
| Responsive browser audit | 1/1, 20 existing views | 1/1, 20 existing views and 10 new states |

The ten new states passed overflow checks at 360, 390, 768, 1024, 1440 and 1920 CSS pixels. The screenshots below use synthetic data.

From the project root with local MongoDB and Playwright Chromium available, run the checks sequentially. The fixtures use isolated databases, temporary storage and browser profiles. Do not point fixture settings at production data.

```powershell
npm run verify
node --test tests/popup.mjs
$env:VISUAL_DIR = 'frontend/.next/audit'
node --test tests/visual.mjs
```

For a focused check use `node --test tests/forms.test.js`. The two event cases derive different creative requirements from the December and storytelling fixtures and use reduced question sets with different ordering, profile requirements and branching. They exercise actual local review and finalization with synthetic data. The unpacked extension test intercepts Google URLs with local fixtures. It checks signed-out and wrong accounts, changed structure, supported controls, manual work, preparation without submission, restart recovery and explicit confirmation. No real survey was submitted.

| View | Desktop | Mobile |
| --- | --- | --- |
| Empty | [1440](phase7/empty.png) | [390](phase7/empty-mobile.png) |
| Import | [1440](phase7/import.png) | [390](phase7/import-mobile.png) |
| Error | [1440](phase7/error.png) | [390](phase7/error-mobile.png) |
| Roster | [1440](phase7/roster.png) | [390](phase7/roster-mobile.png) |
| Profile | [1440](phase7/profile.png) | [390](phase7/profile-mobile.png) |
| Configuration | [1440](phase7/configuration.png) | [390](phase7/configuration-mobile.png) |
| Mapping | [1440](phase7/mapping.png) | [390](phase7/mapping-mobile.png) |
| Answers | [1440](phase7/answers.png) | [390](phase7/answers-mobile.png) |
| Missing | [1440](phase7/missing.png) | [390](phase7/missing-mobile.png) |
| Draft | [1440](phase7/draft.png) | [390](phase7/draft-mobile.png) |

## Phase 8 handoff

Future work can look up a participant-owned snapshot, the approved feedback revision and its submission source by event and participant. Check freshness and distinguish manual confirmation from independent verification before using these records. The existing nomination area is unchanged. This phase adds no best-entry selection or nomination automation.
