# Architecture
Next.js serves a local App Router dashboard. Zustand consumes Express snapshots refreshed by Socket.IO invalidations. One controller owns MongoDB scheduling and authenticated worker connections. Each profile runs one MV3 worker with a bundled Socket.IO client. Users verify the exact Google identity and observe meeting state in their own tabs. The controller never clicks Join.
