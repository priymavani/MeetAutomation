# Local Express API

POST /meetings/:id/close-tabs accepts rows (1–200 objects containing participant id and attempt number) and optional includeOlder (default false). The controller checks membership and attempts, dispatches to each paired profile and returns a result per row. Only confirmed removals set tabClosedAt. Joined becomes disconnected and gets a departure timestamp. Pending participation becomes cancelled. Prior timeout or cancellation results stay intact.

POST /reopen/:id accepts a participant row ID for a failed, timed-out, cancelled, login-required or disconnected row. It checks that the original active mapping is unchanged and online, rejects duplicate active work and requeues only this account. The new deadline applies only to that participant.

Send Origin http://127.0.0.1:3000 and X-Meet 1 with JSON requests to 127.0.0.1 port 4100. Dashboard fetch sets these automatically. Errors use 400 for invalid requests or operation failure, 403 for origin/header rejection and 409 for unique conflicts.

| Method and route | Input or output |
| --- | --- |
| GET /state | browsers, accounts, meetings, rows, settings and private pairing key |
| POST /discover | Start one check per connected profile. GET /state includes per-browser scans and counts. |
| PUT /settings | timeout 5–86400 seconds, concurrency 1–30, paths keyed by browser |
| POST /launch | name from Chrome, Edge, Opera, Brave |
| POST /accounts or PUT /accounts/:id | browserId, displayName, email, isActive |
| DELETE /accounts/:id | Remove current registration |
| POST /accounts/:id/login or /verify | Open assigned Google tab |
| POST /meetings | meetingUrl, ids (1–200), timeout, concurrency |
| POST /focus/:id | Focus an assigned tab for this participant row through its paired worker |
| POST /cancel/:id | Cancel outstanding participants |
| GET /report/:id/csv or /json | Full snapshot report, including manualActionRequired |
