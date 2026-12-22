# Monthly workspace architecture
The Next.js catch-all route renders the event list at /monthly and the workspace at /monthly/<eventId>. The Express router in backend/monthly/router.js reuses the existing host, origin and request-header checks. Monthly writes serialize per event in the single controller process. The existing Socket.IO change notification refreshes the workspace.

The controller stores file metadata and extracted pages in MongoDB. Binary files stay on the local filesystem. OCR runs on the server with bundled English language data. The optional AI client receives the selected event instructions and extracted document text when the operator chooses analysis. The roster and browser credentials are outside that request.

The application assumes one trusted local operator. A participant or independent reviewer supplies genuine answers and evidence through that operator. The local dashboard does not authenticate individual survey respondents.
