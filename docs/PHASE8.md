# Phase 8 · Best entry and nomination

## Start and run a nomination

1. Start MongoDB and run `npm run dev` in MeetAutomation. For a fresh checkout run `npm install` first. Reload the unpacked extension in the authorized organizer profile. Verify it under Browsers and Google accounts. This phase uses the existing Docs permission.
2. In Monthly events, review the event requirements, participation instructions, evaluation criteria, creative deliverables, minimum event evidence and nomination questions. Correct the analysis before approval. The approved version determines the questions, sources and artifact requirements.
3. Register consenting participants. Complete any required surveys with genuine answers and record their real confirmations. In Responses, verify ownership, review artifacts and finalize each participant's own work. Check the assigned evidence in Participants. An assignment to different work requires resolution.
4. Open **Nomination → Compare entries**. Check every reason under an ineligible entry. Record observed participation only with a genuine reference. A linked meeting can supply observed attendance. Importing a profile cannot establish attendance.
5. Open **Criteria**. Compare the rules with the approved brief, including dates, pre-survey, feedback, participation and any extra required event evidence categories. Specify one category per line. Review the proposed weights, adjust descriptions and mandatory thresholds, and approve. A saved draft of the rubric does not replace the approved version. A new approval requires fresh assessments.
6. Compare any selected entries. Expand an artifact to review its content. Use **Manual scoring and corrections** or authorize AI assistance for cleared materials. Enter a reason and cite at least one verified artifact for each criterion. Scores alone never select an entry. Select a qualifying entry, write a justification and confirm it separately under **Selection**. A change or withdrawal preserves the history.
7. Under **Event evidence**, enter a category and description. Optionally enter related artifact or question IDs. Drop genuine organizer files or attach a permanent HTTPS link. Check the item, verify permission and confirm it. For replacements select the item under Version first. Archive and restore retain previous revisions. Restored, edited or replaced evidence needs new verification.
8. Under **Form mapping**, choose and explicitly authorize the submitting account. This can be an ambassador. Save the full Google Forms responder URL ending in /viewform. Expand short links yourself. Inspect with that account. If inspection is unavailable, enter visible structure using the manual JSON example in Configuration. Review sections, file requests, live options and validation hints against the approved PDF-derived questions.
9. Check every source and live match. Validate and preview. Resolve conflicts and acknowledge differences before approving. Use only observed live entry names. Review the template again after a winner or structure change.
10. In **Draft**, enter real manual answers. Use JSON arrays for multi-select answers and JSON objects keyed by row for grids. Confirm them, generate, revalidate and approve. Correct data at its source and regenerate. Compare an older revision with the current one. Restore creates a new revision using earlier manual inputs and current verified sources. It requires the same selection and mapping.
11. **Final review** shows the account, evidence, prepared answers and remaining checks. Prepare supported controls and review the actual browser page. The adapter can reuse the same tab for this event, organizer and draft. Review an interrupted page before resuming. Check every answer, manually select original files and complete any additional sections or unsupported controls. Use Copy for individual values.
12. Mark reviewed only after checking the browser. Submit personally in Google Forms. Record the real receipt reference only after observing successful submission. An organizer's attestation is explicitly labeled as manual confirmation. The extension never submits or clicks through a CAPTCHA.
13. Export a redacted package by default. Inspect the proposed evidence and answers before authorizing a detailed download. Keep local files, database backups, exports and screenshots containing participant data private.

## Existing architecture and integration

The controller already provides loopback authentication, event write serialization, real-time refresh and paired Socket.IO clients. Phase 2 stores approved requirements, versioned questions and form sources. Phase 3 pins the master prompt. Phase 4 links the response to an entry and account. Phase 5 captures candidate text, links and media. Phase 6 independently verifies artifacts and freezes the reviewed snapshot. Phase 7 joins participant identities to memberships and confirmations and validates that snapshot against the current session, prompt, capture and file hashes.

Phase 8 uses these records directly. The prior nomination editor and its single-record reviews are available under Earlier nomination reviews. The new decision history is separate. Normal event reads exclude the decision journal and historical drafts. The nomination page retrieves them only when needed. The existing workflow checkpoints recognize the new approval and recorded submission.

| Files | Responsibility |
| --- | --- |
| `backend/monthly/best-state.js` | Event-scoped eligibility, counts, source resolution, freshness and readiness |
| `backend/monthly/jury.js` | Rubric validation, score calculation and structured AI evaluation |
| `backend/monthly/best.js` | Authenticated review actions, evidence, mapping, nomination revisions, browser preparation, confirmation and restart handling |
| `backend/monthly/best-package.js` | Reviewed ZIP exports using the existing fflate dependency |
| `backend/monthly/models.js`, `router.js`, `form-engine.js`, `form-service.js`, `backend/controller.js` | Additive storage, routes, startup recovery and shared Phase 7 engine |
| `frontend/app/best.js`, `monthly.js`, `forms.js`, `style.css` | Seven review panels, existing file previews, shared configuration, account and mapping controls and responsive layouts |
| `extension/forms.js` | Resume matching tabs with session-only IDs and repeat identity and structure checks |
| `tests/best.test.js`, `tests/event-fixture.js`, `tests/forms.test.js`, `tests/best-visual.mjs`, `tests/visual.mjs` | Database, fixture, worker and layout coverage |

## Eligibility and judging

Eligibility is recomputed from current data. Demonstrations never qualify. A draft, missing consent, archival, author mismatch, missing review, outdated capture, changed file or different assigned snapshot blocks selection. Required approved creative evidence and profile fields count separately. Pre-survey, feedback and participation requirements come from reviewed eligibility settings. The application suggests requirements from the instructions. The reviewer must check custom wording and non-machine-readable constraints. A survey confirmation needs a matching submission record and receipt. An attendance reference is a human observation, separate from technical verification.

Rubric descriptions start with official criteria where available. Otherwise the editor labels general suggestions. The optional AI suggestions action sends the approved theme after consent. Saved versions distinguish matching official, suggested, AI-suggested and user-written descriptions. Weights are user-reviewable percentages totaling 100. Each score is 0–10. The server sums score × weight / 10 and rounds once to two decimal places. A mandatory minimum prevents selection even when the total is high. No response slot receives a scoring bonus.

AI evaluation uses the configured Phase 2 provider through the existing generate function. It sends an anonymous identifier, approved theme and instructions, weighted criteria and verified text excerpts with opaque evidence keys and file metadata. It omits account identifiers, raw files, links and participant records. The controller masks known profile strings, addresses, common phone patterns and URLs. Review creative text and event instructions for indirect or third-party identifiers before giving permission. Use manual scoring if any sensitive information remains. The AI cannot judge the unseen contents of media. Review those files locally.

The evaluator treats all submitted content as data. Strict output validation requires one score per criterion, known evidence keys and a supporting excerpt present in referenced text. Strengths, weaknesses, missing evidence and recommendations are constrained to criterion identifiers. The backend computes the total. These checks constrain unsupported references but cannot establish the truth of an opinion. Review the result manually. A missing key, rate limit, invalid output or lack of cleared text leaves manual assessment available.

## Storage and readiness

The additive `nominationDecisions` journal has a unique event and version index. Each record holds one action, timestamp and payload. It retains rubric, evaluation, participation, evidence, authorization, form configuration, mapping, selection, answer, preparation and confirmation history. Writes check the current event sequence under the controller's per-event queue. Use a single controller for a database. Overlapping tabs must refresh after a conflict. Multi-record changes are not MongoDB transactions. Keep backups of the database and MONTHLY_STORAGE together.

The existing FormMap and Draft collections store kind `nomination`. Revisions pin the selection, response snapshot, rubric, evaluation, schema, mapping and event evidence versions. The controller compares current fingerprints at action time. An unchanged generation is idempotent. Earlier revisions and Phase 6 snapshots remain intact. Stale work needs review. A newer selection invalidates linked mappings. Score corrections and later rubric approvals require a fresh selection.

The mapping engine shares Phase 7 conditions, field validation and live comparison. Additional sources cover selection reason, weighted assessment, participant-confirmed answers scoped to their survey and schema, submissions, counts and verified event evidence. Imported records, active consenting registrations, feedback confirmations and observed attendance are different measures. Review the applicable count definition with the organizer. No attendance is inferred from registrations.

Readiness separates completed checks, blockers, warnings, manual actions and non-applicable checks. Approval may be possible offline. Browser preparation requires a current mapping, reviewed answers, eligible confirmed winner, verified event requirements and an authorized connected account. Preparation records PREPARING before dispatch and refreshes the dashboard. The paired worker checks the current account, responder path and inspected structure. It fills supported controls without overwriting conflicting input. Changes require reinspection. The controller persists remaining actions and final-review notifications. A restart during preparation moves the task to manual review. A ready browser and a reviewed draft both remain unsubmitted until explicit organizer confirmation.

## API reference

Use the existing authenticated local frontend. Paths below are relative to `/monthly/:event/best`. Fetch GET / first. Every POST includes the current numeric seq. The binary upload takes seq and metadata in the query string. Review errors before retrying. Draft actions send the confirmed selection record ID in selection.

| Endpoint | Request or response |
| --- | --- |
| GET / | Recheck eligibility and return cards, evidence, current rule, selection, counts, checks, draft versions, latest preparation and history |
| POST /rubric | Criteria with id, description, weight, minimum, mandatory. Include pre, feedback, attendance, proof categories, optional deadline, approve and confirmed for approval |
| POST /suggest | Explicitly confirmed request for optional suggested criteria |
| POST /attendance | memberId, confirmed and observation reference |
| POST /evaluate | ids of eligible entries, MANUAL and evaluation for one entry or AI and confirmed for eligible entries |
| POST /selection | select with entryId and reason, or confirm or withdraw with confirmed |
| POST /upload | application/octet-stream with name, category, description, optional comma-separated requirements and optional replacement group |
| POST /link | Same evidence metadata and permanent HTTPS url |
| POST /proof | proofId and check, verify, edit, archive or restore action. Verification requires explicit confirmation |
| POST /account | Registered accountId and explicit authorization |
| POST /form-config, /form-inspect | Responder url, title, account requirements and optional structure, or authorized accountId for inspection |
| GET /mapping/nomination | Current schema, hash, suggestions, source options, mappings and detected differences |
| POST /mapping | schemaId, baseVersion, hash, fields, approve, optional validateOnly and reviewed |
| POST /answers | Confirmed manual values keyed by question ID for the selected entry |
| POST /draft | generate, restore with version, validate, approve, prepare with accountId, review or submit with receipt. The submit action records manual confirmation only. Use prepare again to resume |
| POST /package | details false for redacted ZIP. Detailed exports require details true and confirmed true |
| GET /monthly/:event/files/proof/:key | Event-owned evidence preview or download using an evidence decision ID |

## Limits and live acceptance

- Event file storage uses the existing 24 MiB limit and content-detected PDF, PNG, JPEG, WebP, MP3, WAV, Ogg, MP4 and WebM types. Export a presentation as PDF or attach its authorized link. File names are checked and storage paths use SHA-256. Checksums establish file identity. The organizer must still confirm authenticity, ownership, consent and relevance. A duplicate file or URL within one event is rejected. Use archive recovery to recover the same item.
- The optional link check uses the existing restricted public HEAD lookup. Unknown access requires manual review. Private material is never published. The ZIP contains event summary, selection, scoring report, answers in JSON and Markdown and a manifest with checksums. Authorized exports add available local creative and event files using generated names. Local file content is limited to 60 MiB combined. Remote content is never silently downloaded.
- Google routing uses the submitting email in authuser. It may remain in browser history. Only supported event metadata is eligible for prefilled answer parameters. Google can save filled answers before submission. Inspecting and preparing must be authorized. Custom controls, translated labels, unseen sections, file restrictions, login and CAPTCHA may need manual work. The extension stores a tab ID for the current browser session. A missing tab or browser restart can require a new tab.
- Automated tests use local fixtures, synthetic participants and isolated profiles. They do not establish live Gemini scoring quality, current production Google Forms markup or compatibility with every browser. No live nomination was submitted. Test live only with an authorized account and suitable material.

### Manual acceptance

1. Back up the event database and evidence. Use an organizer-owned test form with text, choices, a conditional section and upload requirement. Reload the extension and authorize the correct profile.
2. Compare a demonstration, an unfinished response and two consenting finalized entries. Confirm eligibility reasons. Check a weighted score by hand. If testing real Gemini, authorize only non-sensitive text, review references and exercise manual correction.
3. Confirm a winner, verify organizer evidence and map the form. Compare preview values and required statuses with the live form. Change the winner or a question and ensure approval cannot carry over. Check a redacted ZIP before testing a separately authorized export.
4. Test with a wrong account and signed-out profile. Verify no participant values are filled. Test the right organizer with a different winning participant. Interrupt the controller and inspect recovery. Check for conflicting values before resuming.
5. Confirm that preparation alone leaves the form open and unsubmitted. Stop there for synthetic material. Only for an actual authorized nomination, complete the manual steps and submit personally. Record its genuine reference and check history after restart.

## Reproducing verification

Use the project root, local MongoDB and the existing Playwright Chromium installation. Run sequentially because the browser fixtures share isolated controller ports.

```powershell
node --test tests/best.test.js
npm run verify
node --test tests/popup.mjs
$env:VISUAL_DIR = 'frontend/.next/audit'
node --test tests/visual.mjs
```

The December and storytelling cases use reduced configurations derived from the two existing event fixtures. They use different creative requirements, rubric descriptions, question ordering and types. One requires a local photograph and the other a report link, an observed count and a subjective response. The unpacked worker runs against locally intercepted responder pages. Eligibility, correction history, manual fallback, version restoration, account separation, tab resume, title mismatch, redaction, archive operations and interrupted preparation are covered. AI tests use injected structured output and a missing-key case.

| Check | Baseline | Phase 8 |
| --- | --- | --- |
| ESLint and production build | Passed | Passed |
| Consolidated tests | 47/47 | 53/53, zero failed or skipped |
| Focused nomination checks | — | 6/6 included above |
| Native extension popup | 1/1 | 1/1, 395 × 510 |
| Responsive audit | 1/1 with 30 views | 1/1 with all 42 views, zero reported page errors or overflow failures |

## Screenshots

New views use 360, 390, 768, 1024, 1440 and 1920 CSS pixels. The gallery retains desktop and mobile captures from the synthetic event.

| State | Desktop | Mobile |
| --- | --- | --- |
| Empty workspace | [1440](phase8/empty.png) | [390](phase8/empty-mobile.png) |
| Rubric editor | [1440](phase8/rubric.png) | [390](phase8/rubric-mobile.png) |
| Invalid weights | [1440](phase8/error.png) | [390](phase8/error-mobile.png) |
| Entry comparison | [1440](phase8/compare.png) | [390](phase8/compare-mobile.png) |
| Manual scores | [1440](phase8/scores.png) | [390](phase8/scores-mobile.png) |
| Confirmed selection | [1440](phase8/selection.png) | [390](phase8/selection-mobile.png) |
| Evidence gallery | [1440](phase8/gallery.png) | [390](phase8/gallery-mobile.png) |
| Field mapping | [1440](phase8/mapping.png) | [390](phase8/mapping-mobile.png) |
| Readiness and missing answers | [1440](phase8/readiness.png) | [390](phase8/readiness-mobile.png) |
| Draft | [1440](phase8/draft.png) | [390](phase8/draft-mobile.png) |
| Final review | [1440](phase8/final.png) | [390](phase8/final-mobile.png) |
| History | [1440](phase8/history.png) | [390](phase8/history-mobile.png) |

## Phase 9 handoff

The event-scoped read model exposes the decision sequence, selection and assessment versions, evidence revisions, approved draft, outstanding checks and source of any recorded receipt. Future work should revalidate ownership, freshness and authorization before consuming these records. Manual confirmation is distinct from independent provider verification. No Phase 9 feature was implemented.
