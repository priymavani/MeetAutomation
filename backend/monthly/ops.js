import { readdir, stat } from "node:fs/promises";
import { resolve, relative } from "node:path";
import mongoose from "mongoose";
import * as db from "./models.js";
import { Browser, Account, Meeting, Participant } from "../models.js";
import { bytesFor } from "./files.js";
import { getProviderStatus } from "./ai.js";
import { getLogs } from "./logger.js";
import { readFileSync } from "node:fs";

const APP_VERSION = (() => {
  try {
    return (
      JSON.parse(
        readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
      ).version || "2.2.0"
    );
  } catch {
    return "2.2.0";
  }
})();

export const storageRoot = () =>
  resolve(process.env.MONTHLY_STORAGE || ".local-monthly");

async function walkFiles(dir, base = dir, out = []) {
  let items;
  try {
    items = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const item of items) {
    const full = resolve(dir, item.name);
    if (item.isDirectory()) {
      await walkFiles(full, base, out);
    } else if (item.isFile()) {
      const info = await stat(full);
      out.push({
        rel: relative(base, full).replace(/\\/g, "/"),
        size: info.size,
        mtime: info.mtime.toISOString(),
      });
    }
  }
  return out;
}

export async function collectReferencedFiles() {
  const [docs, artifacts, decisions] = await Promise.all([
    db.Document.find({ "file.hash": { $exists: true } })
      .select("eventId file")
      .lean(),
    db.Artifact.find({ "file.hash": { $exists: true } })
      .select("eventId sessionId file verified")
      .lean(),
    db.Decision.find({ action: "proof", "payload.file.hash": { $exists: true } })
      .select("eventId payload.file")
      .lean(),
  ]);
  const refs = [];
  for (const d of docs)
    refs.push({
      kind: "document",
      eventId: String(d.eventId),
      file: d.file,
      verified: false,
    });
  for (const a of artifacts)
    refs.push({
      kind: "artifact",
      eventId: String(a.eventId),
      sessionId: String(a.sessionId || ""),
      file: a.file,
      verified: !!a.verified,
    });
  for (const p of decisions)
    refs.push({
      kind: "proof",
      eventId: String(p.eventId),
      file: p.payload.file,
      verified: false,
    });
  return refs;
}

function relPathOf(eventId, file) {
  if (file?.storagePath) return file.storagePath.replace(/\\/g, "/");
  return `${eventId}/${file.hash}`;
}

export async function auditStorage() {
  const root = storageRoot();
  const [diskFiles, refs] = await Promise.all([
    walkFiles(root),
    collectReferencedFiles(),
  ]);
  const byRel = new Map(diskFiles.map((f) => [f.rel, f]));
  const referenced = new Set();
  const missing = [];
  const byEvent = {};
  const byCategory = {};
  let totalBytes = 0;

  for (const f of diskFiles) {
    totalBytes += f.size;
    const parts = f.rel.split("/");
    let ev = "other";
    let cat = "legacy";
    if (parts[0] === "events" && parts[1]) {
      ev = parts[1];
      cat = parts[4] || "events";
    } else if (/^[a-f0-9]{24}$/.test(parts[0])) {
      ev = parts[0];
      cat = "legacy";
    }
    byEvent[ev] = (byEvent[ev] || 0) + f.size;
    byCategory[cat] = (byCategory[cat] || 0) + f.size;
  }

  for (const r of refs) {
    const rel = relPathOf(r.eventId, r.file);
    referenced.add(rel);
    if (!byRel.has(rel)) {
      missing.push({
        kind: r.kind,
        eventId: r.eventId,
        rel,
        name: r.file.name || r.file.hash,
      });
    }
  }

  const unreferenced = diskFiles
    .filter((f) => !referenced.has(f.rel))
    .map((f) => ({ rel: f.rel, size: f.size, mtime: f.mtime }));

  return {
    root,
    totalBytes,
    fileCount: diskFiles.length,
    referencedCount: referenced.size,
    byEvent,
    byCategory,
    missingFiles: missing,
    unreferencedFiles: unreferenced,
    cleanupSafePreview: {
      deletableCount: unreferenced.length,
      reclaimableBytes: unreferenced.reduce((n, f) => n + f.size, 0),
      note: "Preview only. Verified and referenced files are never deleted automatically.",
    },
  };
}

export async function auditDatabaseIntegrity() {
  const [
    events,
    entries,
    sessions,
    captures,
    artifacts,
    snapshots,
    members,
    responses,
    submissions,
    runs,
  ] = await Promise.all([
    db.Event.find().select("_id name").lean(),
    db.Entry.find().select("_id eventId participantId").lean(),
    db.Session.find().select("_id eventId entryId status captureStatus").lean(),
    db.Capture.find().select("_id eventId sessionId").lean(),
    db.Artifact.find().select("_id eventId sessionId file").lean(),
    db.Snapshot.find().select("_id eventId sessionId").lean(),
    db.Member.find().select("_id eventId participantId email").lean(),
    db.Response.find().select("_id eventId participantId").lean(),
    db.Submission.find().select("_id eventId responseId").lean(),
    db.VerificationRun.find().select("_id eventId status").lean(),
  ]);

  const eventIds = new Set(events.map((e) => String(e._id)));
  const sessionIds = new Set(sessions.map((s) => String(s._id)));
  const entryIds = new Set(entries.map((e) => String(e._id)));
  const responseIds = new Set(responses.map((r) => String(r._id)));

  const issues = [];
  const orphan = (col, rows, check, msg) => {
    const bad = rows.filter(check);
    if (bad.length)
      issues.push({
        collection: col,
        severity: "warn",
        count: bad.length,
        message: msg,
        sampleIds: bad.slice(0, 5).map((x) => String(x._id)),
      });
  };

  orphan(
    "participantEntries",
    entries,
    (x) => !eventIds.has(String(x.eventId)),
    "Entries reference missing events",
  );
  orphan(
    "geminiSessions",
    sessions,
    (x) =>
      !eventIds.has(String(x.eventId)) || !entryIds.has(String(x.entryId)),
    "Sessions reference missing event or entry",
  );
  orphan(
    "conversationCaptures",
    captures,
    (x) => !sessionIds.has(String(x.sessionId)),
    "Captures reference missing session",
  );
  orphan(
    "artifacts",
    artifacts,
    (x) => !eventIds.has(String(x.eventId)),
    "Artifacts reference missing event",
  );
  orphan(
    "verifiedResponseSnapshots",
    snapshots,
    (x) => !sessionIds.has(String(x.sessionId)),
    "Snapshots reference missing session",
  );
  orphan(
    "formSubmissions",
    submissions,
    (x) => !responseIds.has(String(x.responseId)),
    "Submissions reference missing response",
  );

  // Check for interrupted or stuck verification runs
  const interruptedRuns = runs.filter((r) => r.status === "RUNNING");
  if (interruptedRuns.length)
    issues.push({
      collection: "verificationRuns",
      severity: "info",
      count: interruptedRuns.length,
      message: "Verification runs still marked RUNNING (check after restart)",
      sampleIds: interruptedRuns.slice(0, 5).map((x) => String(x._id)),
    });

  // Check referenced artifact files on disk (sample up to 200)
  let missingFiles = 0;
  for (const a of artifacts.filter((x) => x.file?.hash).slice(0, 200)) {
    const ok = await bytesFor(String(a.eventId), a.file)
      .then(() => true)
      .catch(() => false);
    if (!ok) missingFiles++;
  }
  if (missingFiles)
    issues.push({
      collection: "artifacts",
      severity: "error",
      count: missingFiles,
      message: "Artifact records reference missing local files",
      sampleIds: [],
    });

  return {
    checkedAt: new Date().toISOString(),
    ok: issues.every((i) => i.severity !== "error"),
    counts: {
      events: events.length,
      members: members.length,
      entries: entries.length,
      sessions: sessions.length,
      captures: captures.length,
      artifacts: artifacts.length,
      snapshots: snapshots.length,
      responses: responses.length,
      submissions: submissions.length,
    },
    issues,
  };
}

export async function getSystemHealth(clients = new Map()) {
  const [browsers, accounts, meetings, failedSessions, storage] =
    await Promise.all([
      Browser.find().select("name profileName connectionStatus lastHeartbeat").lean(),
      Account.countDocuments(),
      Meeting.countDocuments(),
      db.Session.countDocuments({
        $or: [{ status: "FAILED" }, { captureStatus: "FAILED" }],
      }),
      auditStorage(),
    ]);
  const failedParticipants = await Participant.countDocuments({
    status: "FAILED",
  });
  const extVersion = (() => {
    try {
      return JSON.parse(
        readFileSync(
          new URL("../../extension/manifest.json", import.meta.url),
          "utf8",
        ),
      ).version;
    } catch {
      return "unknown";
    }
  })();
  return {
    status: mongoose.connection.readyState === 1 ? "HEALTHY" : "DEGRADED",
    version: APP_VERSION,
    extensionVersion: extVersion,
    checkedAt: new Date().toISOString(),
    mongodb: {
      connected: mongoose.connection.readyState === 1,
      readyState: mongoose.connection.readyState,
      name: mongoose.connection.name || "meet_automation",
    },
    browsers: {
      total: browsers.length,
      online: browsers.filter((b) => b.connectionStatus === "ONLINE").length,
      connectedSockets: clients.size || 0,
      accounts,
      meetings,
    },
    aiProvider: getProviderStatus(),
    storage: {
      totalBytes: storage.totalBytes,
      fileCount: storage.fileCount,
      missingFiles: storage.missingFiles.length,
      unreferencedFiles: storage.unreferencedFiles.length,
    },
    failedOperations: {
      sessions: failedSessions,
      meetingParticipants: failedParticipants,
    },
    recentLogs: getLogs({ limit: 30 }),
  };
}
