# MeetAutomation Architecture

## System Overview

MeetAutomation is a single-operator, local Windows application combining:

1. **Frontend (`frontend/`)** — Next.js 16.5.1 (App Router, Turbopack) + React 19 + Zustand (`state.js`). Renders the dark grey glassmorphism workspace at `http://127.0.0.1:3000`. Real-time updates arrive over Socket.IO `/ui` with a 10-second polling fallback.
2. **Controller (`backend/`)** — Express 5.3 + Socket.IO 4.8 listening exclusively on `127.0.0.1:4100`. Enforces Host, Origin, `X-Meet: 1` header checks, per-event/per-session write serialization, and 64-hex `.local-pairing` authentication for MV3 workers.
3. **Database (MongoDB + Mongoose 9.13)** — Local MongoDB instance storing Task 1 and Task 2 collections with compound `eventId` indexes, partial unique indexes, and immutable snapshot guards.
4. **Local File Storage (`${MONTHLY_STORAGE || .local-monthly}`)** — Content-addressed SHA-256 storage for event briefs (`<eventId>/<hash>`) and response-scoped captures (`events/<eventId>/responses/<responseId>/<category>/<hash>`).
5. **Browser Extension (`extension/`, MV3 v2.2.0)** — One service worker per browser profile connecting via WebSocket. Injects isolated adapters on demand (`gemini-adapter.js` + `gemini.js`, `forms.js`) and never automates login, submission, CAPTCHA, or Meet admission.

## Module Map

### Task 1 (Meeting Coordination)
- `backend/controller.js`, `backend/domain.js`, `backend/models.js`, `backend/discovery.js`, `backend/close.js`
- `extension/worker.js`, `extension/discovery.js`, `extension/close.js`, `extension/observe.js`, `extension/prejoin.js`

### Task 2 (Monthly Creative Events)
| Phase | Backend | Extension | Frontend |
| --- | --- | --- | --- |
| 1. UI Shell | — | `popup.*` | `workspace.js`, `overview.js`, `ui.js`, `style.css` |
| 2. Requirement Analyzer | `analysis.js`, `pipeline.js`, `local-analysis.js`, `ai.js`, `files.js` | — | `review.js`, `event-ui.js` |
| 3. Master Prompt | `prompt-generator.js`, `prompts.js` | `popup.css` | `prompt.js` |
| 4. Response Workspace | `sessions.js` | `gemini.js` | `conversation.js`, `response-settings.js` |
| 5. Capture & Extraction | `capture.js`, `links.js`, `browser.js` | `gemini-adapter.js`, `gemini.js` | `capture.js` |
| 6. Artifact Verification | `verification.js`, `validators.js`, `evidence-links.js` | `popup.js` | `verification.js` |
| 7. Participants & Forms | `roster.js`, `form-engine.js`, `form-service.js`, `form-routes.js` | `forms.js` | `participants.js`, `forms.js` |
| 8. Best Entry & Nomination | `best-state.js`, `jury.js`, `best.js`, `best-package.js` | `forms.js` | `best.js` |
| 9. Audit, Ops & Release | `workflow.js`, `ops.js`, `backup.js`, `logger.js` | `gemini-adapter.js` | `event-guide.js`, `system-ops.js` |

## MongoDB Collections

- **Task 1**: `browsers`, `accounts`, `meetings`, `meetingparticipants`, `settings`
- **Task 2**: `events`, `eventDocuments`, `requirementAnalyses`, `formSchemas`, `masterPrompts`, `participants`, `ambassadors`, `eventParticipants`, `participantEntries`, `geminiSessions`, `conversationCaptures`, `artifacts`, `verificationRuns`, `verifiedResponseSnapshots`, `formResponses`, `formMappings`, `formDraftVersions`, `formSubmissions`, `nominations`, `nominationDecisions`, `workflowRuns`, `workflowLogs`

## Trust Boundaries & Safety Invariants

- Loopback-only binding (`127.0.0.1`).
- No Google passwords, session cookies, or OAuth tokens stored anywhere.
- AI provider keys stay server-side in `.env`; redacted automatically in logs and diagnostics.
- Untrusted documents and captured transcripts are isolated as DATA inside AI prompts; outputs are strictly Zod-validated with bounded repair.
- Public link HEAD probes (`evidence-links.js`) restrict hosts, pin resolved IPv4 unicast addresses, and cap redirects.
- Forms and Meet actions never click Submit, Join, or bypass CAPTCHA/login.
