# Storage

Participant retryUntil overrides the original deadline on a per-row retry. priorAttempts retains the previous result, error and timestamps. Exports describe the current attempt. Timeout counts are displayed separately from failures.
Browsers have unique instance IDs. Accounts reference a browser and are unique by normalized email and browser. Meetings store canonical codes, deadlines and concurrency. MeetingParticipants reference both and keep immutable email, browser and profile snapshots with a unique meeting/account index. Settings store local preferences. Timestamps use UTC.
