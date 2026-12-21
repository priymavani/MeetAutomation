# AI configuration

Expand an existing session in Gemini workspace. Send reply continues the saved conversation including previous creative drafts. Generate remaining content requests missing text. Extract from conversation uses the API to collect previously drafted text, including a manually imported browser response. The backend sends the conversation and creative drafts to the configured service. Review each proposed artifact before verifying it. Supply actual files, follow-up prompts and share links in Artifacts.

Browser account lets you associate a paired account after session creation. Open Gemini starts the browser workflow, with Copy session prompt available for transferring the prompt. Browser chat and API history are independent.

Demonstrations display a feedback preview. Consenting participant sessions prepare a draft in Forms from the approved schema. Verify the entry, collect genuine participant answers and confirm the draft before recording submission. Existing confirmed and submitted responses are protected.
Set MONTHLY_AI_KEY in the local .env file and restart the backend. MONTHLY_AI_URL selects an OpenAI-compatible chat completions endpoint. MONTHLY_AI_MODEL selects the provider model. The defaults target Google's compatible endpoint and gemini-2.5-flash. The URL must use HTTPS except for localhost testing.

Analyze with configured AI sends the event instructions and extracted source pages to the configured provider. Review uploaded documents for personal information before invoking this action. The server validates the response format, types and cited page IDs. Local draft extraction works offline with PDFs and images, and its low-confidence question candidates need human review.

Approve requirements before generating a master prompt. Each edit creates a new version. Create a session from an approved version, copy the session prompt or request model text, and collect the actual output. Browser sessions require an active paired profile. API text and consumer Gemini share links are stored separately.
