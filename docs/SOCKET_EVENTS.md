# Socket.IO over WebSocket

closeTabs carries validated participant keys, attempt numbers, meeting ID, URL and emails grouped by profile. The worker resolves IDs locally and checks the current URL before closing. Acknowledgements use the browser tab removal event. Each outcome is independent. Offline, changed and unconfirmed tabs are reported separately.

Version 1.5.0 accepts IN_CALL_UNVERIFIED from Ready or Waiting when two successive checks find a leave control and another call control without identity evidence. The worker watches for the account separately from the click and allows manual popup confirmation. Only a verified observation or explicit user confirmation records Joined. Retried commands include retry and a per-row expires deadline.

Version 1.3.0 limits concurrency to CHECKING_ACCOUNT and OPENING_MEETING operations. VERIFY_IDENTITY, READY_FOR_CONFIRMATION and WAITING_FOR_ADMISSION release slots while awaiting human input. The worker rechecks any cached Google account position by email before opening Meet. A focusTask request can only activate a stored tab for the matching participant and attempt. A successful tab creation is not evidence of admission.

Workers advertising discovery in auth accept discover with registered emails for their own browser. The acknowledgement contains identities (email and displayName) and signedOut (explicit matches). The controller drops stale replies, skips accounts in pending tasks and preserves concurrent changes. A scan times out after 45 seconds. Dashboard navigation or reconnection triggers a check. Each profile also checks automatically when paired or reconnected, including when the dashboard is closed.

The /ui namespace accepts only the configured dashboard origin. A change event invalidates the dashboard snapshot. The client also refreshes every ten seconds.

The default namespace requires a Chromium extension origin and auth with token, instanceId (UUID), name and profileName. Expect registered or problem. The worker emits heartbeat every 20 seconds. Socket.IO transport pings detect disconnects. A one-minute alarm helps revive suspended workers.

Controller command carries action (check, login or verify), key, email, expires and for meetings also meeting, url and attempt. Worker result includes key, email, status and matching attempt for meeting rows. The server acknowledges accepted updates with true. JOINED requires manual-in-call or confirmed-meet-controls with a matching identity. stop carries the meeting ID. Duplicate IDs are rejected. Reconnect requeues unresolved tasks with fresh attempts and the original deadline. Old tabs can remain open.
