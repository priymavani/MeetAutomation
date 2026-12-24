# Phase 6 · Artifact verification and response snapshots

## Start and use

From the MeetAutomation directory run `npm install` if dependencies have not been updated. Restart `npm run dev` and reload the unpacked extension in paired profiles for the popup connection fix. There are no new browser permissions. Use a single controller per database.

1. Open **Monthly events → Responses**. Select an existing response with an approved typed analysis and matching prompt. **Review capture** shows the Phase 5 transcript and extraction. Preserve the original source before replacing anything.
2. Open **Verify artifacts** and run the check. Each response uses its pinned analysis. A newer event approval is shown separately. Older title-only sessions keep their previous workflow. They do not silently acquire typed rules or Phase 6 snapshots.
3. Expand each requirement. Check source message IDs against the captured conversation. Compare alternative text, links or media. Use **Select candidate** or **Supply or replace evidence** when needed. For an already verified value, a new manual text or URL can be added as a candidate. Explicitly select the replacement. Use recapture for actual user prompts. A proposed prompt alone cannot satisfy an actual generation requirement.
4. Confirm the original work, participant consent, creator, correct account, intended content and any unsupported checks before choosing **Confirm ownership and evidence**. Record how warnings were resolved in the review note. A review is an administrator attestation. It is not a Google identity certificate or a participant survey response.
5. **Check again** targets a row. **Recheck issues** revisits unresolved items. **Verify artifacts** and **Finalize response** re-evaluate the whole response. A change can invalidate a prior review. A missing, invalid or unreviewed mandatory item blocks finalization. Optional evidence only enters a snapshot after review.
6. **View verified response** opens a versioned preview with media controls. Export JSON from the snapshot or export individual checks from verification history. Exports can contain private URLs, account IDs, original prompts and participant data. Keep them local and share only with authorization.

## Antigravity handoff

The checkout was on main at 3344df4 with substantial uncommitted changes and untracked Phase 1–5 modules. No reset or migration of production data was performed. The repo has a phase1 screenshot directory, with no separate PHASE1.md. The review covered README, PLANS, Phase 2–5 handoffs, project and frontend instructions, the installed Next client-component guide, the December and storytelling fixtures, and the existing test suites.

| Layer reviewed | Findings |
| --- | --- |
| Extension gemini-adapter.js, gemini.js, worker.js, popup.js, popup.css and manifest.json | Scoped tab inspection, identity and route checks, bounded history probing, partial and generating states, observed shares, limited inline media, authenticated popup capture and existing meeting workflow. No automatic sharing. |
| Backend monthly links, capture, browser, chat, files, models, sessions, router and controller | The reported conversationCaptures collection, session capture fields including title, artifact metadata, confidence, candidates and selection fields are present. Capture uses deterministic mapping, optional AI text extraction, content hashes, response-scoped files, immutable-by-workflow capture versions and incremental reconciliation. |
| Frontend capture, event-ui, conversation, monthly and style | Capture review, transcript, observed links and media, uploads and session navigation already existed. Verification reuses these records. |
| Tests | Capture, popup and visual suites plus earlier meeting, API, account discovery, analysis, prompt, session, browser and UI coverage were checked against the working tree. |

Important differences and limits of the handoff

- The DOM collector can report a partial transcript. A player or generated-image marker need not have stored bytes. Existing file deduplication is scoped by response and category. It does not establish ownership.
- Phase 5 retained verified content on recapture and marked it CHANGED while the legacy boolean stayed true. The older manual verify endpoint accepted any nonempty item. Neither flag can complete a typed analysis through the old response endpoint. Phase 6 requires its own version-bound review. Earlier candidate records may lack a capture ID or timestamp. The new capture path retains these references and previous alternatives.
- The popup path previously called capture outside the normal session route lock. It now shares the same lock. A separate popup state race was possible between the initial storage read and subscribing to updates. The popup now reads state again after subscribing.
- Baseline `rtk proxy npm run verify` passed lint and the build, then passed 34/35 tests. The worker timed out waiting for Connected. After the popup fix the full baseline passed 35/35. The baseline native popup and responsive audits passed separately, including 19 views. The original failure is consistent with the state race. It was not reproduced deterministically.

## Implementation and persistence

- **backend/monthly/validators.js** checks pinned text, prompt, document and media rules. **evidence-links.js** builds on Phase 5 classification. **verification.js** loads scoped records, evaluates each requirement, compares candidate fingerprints, persists review history and assembles the final record. **domain.js** accepts additional word, dimension and section constraints.
- **models.js** adds session summaries, artifact review and selection metadata and indexes for duplicate detection. **verificationRuns** embeds each result with requirement ID, artifact ID, source references, candidate previews, version, timestamp, technical checks, warnings and ownership review. **verifiedResponseSnapshots** has unique response/version and digest indexes, update guards and no mutation endpoint. Files remain content-addressed references. Retrieval checks their hashes. Back up both the database and file storage.
- **router.js**, **sessions.js**, **capture.js** and **controller.js** connect the workflow to existing local authentication, serialization, invalidation and recovery. A single response runs sequential checks. Cancel is cooperative between rows. Completed runs and earlier snapshots remain accessible. Startup marks unfinished runs INTERRUPTED. Rerun verification to resume. Cancellation does not roll back an explicit earlier review.
- On standalone MongoDB, unique indexes, ordered saves and repeatable finalization replace a multi-document transaction. A snapshot is inserted before updating the entry and summary. If interrupted, rerun finalization to reuse the same digest. Direct database writes are outside application guards. File changes outside the application are detected on recheck, finalization or preview. There is no background filesystem watcher.
- **frontend/app/verification.js**, capture.js, conversation.js, monthly.js, event-ui.js and style.css add response-scoped navigation, status filters, evidence previews, candidate comparison, review, history and JSON export. **extension/popup.js** is the only extension change in this phase. Package manifests add mediabunny and ipaddr.js. Tests are in tests/verification.test.js and tests/visual.mjs.

## What counts as evidence

| Evidence | Deterministic checks | Human checks |
| --- | --- | --- |
| Text | Stable requirement and response, source IDs, length, placeholder and URL rejection, words and line-based item counts when configured | Originality, factual accuracy, ambiguous extraction, free-form lists and semantic constraints |
| Prompts | Exact stored turns, speaker, generation attribution, ordered refinements, counts, relevant media kind when identifiable | Confirm the intended generation and tool. Missing attribution needs original turns. |
| Links | HTTPS, service and route, temporary markers, document or share type, private route association, optional public access probe | Check source, intended content, real sharing and access as the intended recipient |
| Images | Stored bytes, SHA-256, size, file-type signature, recorded MIME, decode and dimensions | Creative origin and visual match |
| Audio and video | Stored hash, MIME and format, readable encoded packet, track duration, video dimensions and pinned ranges. Browser duration remains separate. | Full playback, quality, media identity, generation context. Track inspection is not full decoding of every frame. |
| Documents | PDF readability, configured sections in extractable text on the first 80 pages, or approved link type | Inspect scans, linked content and actual typography. Google Sans 12 pt stays unknown until inspected. |

Checks use Phase 5 storage formats. Unsupported or blocked media needs a supported original file. The December fixture supplies the 15–30 second range and word limits. Storytelling supplies its separate video range. Exact file hashes, identical URLs and matching long text across entries flag possible reuse without disclosing the other owner's identity. A repeated source warrants review. Survey reflections are kept out of creative completion.

Public checking is opt-in. Only eligible Google Docs, Drive file and Gemini share routes can receive a credential-free HTTPS HEAD request. The checker restricts query keys, rejects non-public DNS answers, pins a resolved IPv4 address, checks each redirect, caps headers and the chain, sets a deadline and reads no body. A login redirect or denial is restricted. Unknown results need manual inspection. Private chats, signed media and arbitrary external URLs are never fetched by this checker. HTTP success alone proves neither public visibility nor authorship.

## API and Phase 7 contract

Use the existing authenticated controller under `/monthly/:event/sessions/:key/verification`.

| Method and suffix | Purpose |
| --- | --- |
| GET | Current summary, versions, latest completed report, history and snapshot list |
| POST | action all, one, recheck, access, select, review or finalize. Row actions take requirementId. Review also takes artifactId, current fingerprint, confirmed true and optional note. Selection takes artifactId, zero-based candidate index and candidate fingerprint. |
| POST /cancel | Request cooperative cancellation |
| GET /reports/:record or /snapshots/:record | Response-scoped record. Add ?export=json to download. |
| GET /file/:record/:hash | Integrity-checked evidence bytes referenced by a valid report item or snapshot |

The snapshot envelope stores event, session, version, digest and finalizedAt. Its response contains entry type, author, optional participant and account, browser instance, pinned approval and prompt, conversation, capture version, summary and verified items. Each verified item contains its evidence, checks, source, review and artifact version. Mapped fields include kind, schema version and origin, field ID, expected type, requirement ID, artifact version, value and source. Where no separately matching form schema exists, the pinned analysis version is explicitly identified as the origin. Participant facts, feedback and unmapped fields remain separate. feedbackConfirmed stays false. Demonstrations retain their label and cannot become genuine submissions via this workflow.

## Final regression evidence

Commands ran in the MeetAutomation directory, using the fixture's isolated MongoDB databases and temporary Chromium profiles. The visual audit used `$env:VISUAL_DIR='frontend/.next/audit'` to keep prior screenshots separate.

| Command | Observed result |
| --- | --- |
| `rtk proxy npm run verify` | ESLint and Next.js 16.5.1 production build passed. 41/41 tests passed with no skips or failures. This includes the earlier 35 tests and six verification tests. |
| `rtk node --test tests/popup.mjs` | 1/1 passed. Native toolbar measured 395 × 510 with a 380 px content area. |
| `rtk node --test tests/visual.mjs` | 1/1 passed. Twenty views at six viewport sizes. The new check exercises a missing mandatory item, blocked finalization, supplying evidence, explicit synthetic review and desktop and mobile final preview. |

Regression scope includes Task 1 meeting, discovery, pairing and isolation, earlier analysis, prompt and response flows, incremental capture, manual replacement and candidate selection, file storage and exports. The new tests use real generated PNG and WAV data, intentionally damaged bytes, both theme fixtures, simulated HTTP responses and synthetic ownership confirmation. The integration scenario verifies two independent captures, an untouched third session, stale and mismatched evidence, pinned requirements, immutable versions, repeat finalization, interrupted run recovery and JSON retrieval after restart. Production participant accounts were excluded.

[Response cards](phase6/responses.png) · [Verification](phase6/verification.png) · [Final preview](phase6/verified.png) · [Mobile verification](phase6/verification-mobile.png) · [Mobile preview](phase6/verified-mobile.png)

## Live acceptance still required

No live participant account, authenticated Gemini chat, public endpoint or external form was used for unattended testing. The following procedure is for a separately authorized demonstration.

1. Choose one approved demo and test profile. Verify the displayed account, open Gemini, review the composed prompt and send it yourself. Wait for completion and the exact private conversation association.
2. Produce an image and an audio clip with genuine refinement turns. If a share already exists, check its exact target. Do not change sharing without permission.
3. Capture from the associated tab. Compare ordered turns, IDs, media bytes, actual prompts, suggested prompts, links and completeness against the live chat. If direct retrieval fails, upload the original file into this response.
4. Check the pinned rules and measured duration. Open links with the intended access level and inspect the document format. Confirm sources and ownership only after reviewing them. Check both missing and invalid cases before correcting them.
5. Finalize and export. Restart the controller and compare snapshot IDs, selected evidence and playback. Change one candidate, verify that review is required again and retain the earlier snapshot. Confirm that feedback remains unresolved. Do not submit any forms.

No dynamic form management, external submission or nomination upgrade was implemented.
