import { randomUUID, createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import * as db from "./models.js";
import { Browser, Account, Meeting, Participant, Settings } from "../models.js";
import { bytesFor, problem } from "./files.js";
import { storageRoot } from "./ops.js";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const MAX_RESTORE_FILES = 2000;
const MAX_RESTORE_BYTES = 120 * 1024 * 1024;
const SCHEMA_VERSION = 1;

const eventCollections = {
  events: db.Event,
  eventDocuments: db.Document,
  requirementAnalyses: db.Analysis,
  formSchemas: db.Schema,
  masterPrompts: db.Prompt,
  eventParticipants: db.Member,
  participantEntries: db.Entry,
  geminiSessions: db.Session,
  conversationCaptures: db.Capture,
  artifacts: db.Artifact,
  verificationRuns: db.VerificationRun,
  verifiedResponseSnapshots: db.Snapshot,
  formResponses: db.Response,
  formMappings: db.FormMap,
  formDraftVersions: db.Draft,
  formSubmissions: db.Submission,
  nominations: db.Nomination,
  nominationDecisions: db.Decision,
  workflowRuns: db.Run,
  workflowLogs: db.Log,
};

const globalCollections = {
  participants: db.Person,
  ambassadors: db.Ambassador,
  browsers: Browser,
  accounts: Account,
  meetings: Meeting,
  meetingParticipants: Participant,
  settings: Settings,
};

export async function createBackupArchive({ eventId = null, appVersion = "2.2.0" } = {}) {
  const files = {};
  const recordCounts = {};
  const fileManifest = [];
  const referenced = [];

  if (eventId) {
    const e = await db.Event.findById(eventId).lean();
    if (!e) problem("Event unavailable for backup.");
    files["db/events.json"] = strToU8(JSON.stringify([e], null, 2));
    recordCounts.events = 1;
    for (const [name, Model] of Object.entries(eventCollections)) {
      if (name === "events") continue;
      const rows = await Model.find({ eventId }).lean();
      files[`db/${name}.json`] = strToU8(JSON.stringify(rows, null, 2));
      recordCounts[name] = rows.length;
      if (["eventDocuments", "artifacts"].includes(name)) {
        for (const r of rows)
          if (r.file?.hash) referenced.push({ eventId: String(r.eventId), file: r.file });
      }
      if (name === "nominationDecisions") {
        for (const r of rows)
          if (r.payload?.file?.hash)
            referenced.push({ eventId: String(r.eventId), file: r.payload.file });
      }
    }
    const memberPids = (
      await db.Member.find({ eventId }).select("participantId").lean()
    ).map((m) => m.participantId);
    const people = memberPids.length
      ? await db.Person.find({ _id: { $in: memberPids } }).lean()
      : [];
    files["db/participants.json"] = strToU8(JSON.stringify(people, null, 2));
    recordCounts.participants = people.length;
    if (e.ambassadorId) {
      const amb = await db.Ambassador.findById(e.ambassadorId).lean();
      files["db/ambassadors.json"] = strToU8(
        JSON.stringify(amb ? [amb] : [], null, 2),
      );
      recordCounts.ambassadors = amb ? 1 : 0;
    }
  } else {
    for (const [name, Model] of Object.entries({
      ...eventCollections,
      ...globalCollections,
    })) {
      const rows = await Model.find().lean();
      files[`db/${name}.json`] = strToU8(JSON.stringify(rows, null, 2));
      recordCounts[name] = rows.length;
      if (["eventDocuments", "artifacts"].includes(name)) {
        for (const r of rows)
          if (r.file?.hash) referenced.push({ eventId: String(r.eventId), file: r.file });
      }
      if (name === "nominationDecisions") {
        for (const r of rows)
          if (r.payload?.file?.hash)
            referenced.push({ eventId: String(r.eventId), file: r.payload.file });
      }
    }
  }

  const seenPaths = new Set();
  for (const ref of referenced) {
    const rel = ref.file.storagePath
      ? ref.file.storagePath.replace(/\\/g, "/")
      : `${ref.eventId}/${ref.file.hash}`;
    if (seenPaths.has(rel)) continue;
    seenPaths.add(rel);
    const bytes = await bytesFor(ref.eventId, ref.file).catch(() => null);
    if (!bytes) continue;
    const sum = sha256(bytes);
    if (sum !== ref.file.hash) continue;
    files[`storage/${rel}`] = bytes;
    fileManifest.push({ path: rel, size: bytes.length, sha256: sum });
  }

  const manifest = {
    backupId: randomUUID(),
    appVersion,
    schemaVersion: SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    scope: eventId ? { type: "event", eventId: String(eventId) } : { type: "full" },
    credentialsIncluded: false,
    recordCounts,
    fileCount: fileManifest.length,
    files: fileManifest,
  };
  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2));
  return { buffer: Buffer.from(zipSync(files, { level: 0 })), manifest };
}

export function validateBackupArchive(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length)
    problem("Backup archive is empty.");
  let total = 0;
  let count = 0;
  let entries;
  try {
    entries = unzipSync(buffer, {
      filter: (f) => {
        count++;
        total += f.originalSize || 0;
        if (count > MAX_RESTORE_FILES || total > MAX_RESTORE_BYTES)
          throw Error("Archive exceeds safety limits.");
        if (
          /(?:^|\/)\.\.(?:\/|$)|^\/|\\/.test(f.name) ||
          !/^(?:manifest\.json|db\/[a-zA-Z]+\.json|storage\/[a-zA-Z0-9/._-]+)$/.test(
            f.name,
          )
        )
          throw Error("Unsafe path in backup archive: " + f.name);
        return true;
      },
    });
  } catch (err) {
    problem(err.message || "Invalid backup archive.");
  }
  if (!entries["manifest.json"]) problem("Backup archive missing manifest.json.");
  let manifest;
  try {
    manifest = JSON.parse(strFromU8(entries["manifest.json"]));
  } catch {
    problem("Backup manifest is corrupted.");
  }
  if (
    !manifest.backupId ||
    manifest.schemaVersion !== SCHEMA_VERSION ||
    !Array.isArray(manifest.files)
  )
    problem("Unsupported or invalid backup manifest.");
  for (const f of manifest.files) {
    const data = entries[`storage/${f.path}`];
    if (!data) problem("Backup missing referenced file: " + f.path);
    if (sha256(data) !== f.sha256)
      problem("Backup file checksum mismatch: " + f.path);
  }
  return { manifest, entries };
}

// Restores ONLY into the currently connected MongoDB database & specified target storage dir.
// Callers must pass an isolated database and temp directory for verification tests.
export async function restoreBackupArchive(buffer, targetStorage = storageRoot()) {
  const { manifest, entries } = validateBackupArchive(buffer);
  const root = resolve(targetStorage);
  await mkdir(root, { recursive: true });
  let restoredFiles = 0;
  for (const f of manifest.files) {
    const out = resolve(root, f.path);
    if (!out.startsWith(root + sep)) problem("Unsafe target storage path.");
    await mkdir(resolve(out, ".."), { recursive: true });
    await writeFile(out, entries[`storage/${f.path}`]);
    restoredFiles++;
  }

  const allModels = { ...eventCollections, ...globalCollections };
  const restoredCounts = {};
  for (const [name, Model] of Object.entries(allModels)) {
    const raw = entries[`db/${name}.json`];
    if (!raw) continue;
    const docs = JSON.parse(strFromU8(raw));
    if (!Array.isArray(docs) || !docs.length) {
      restoredCounts[name] = 0;
      continue;
    }
    const ops = docs.map((doc) => ({
      replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true },
    }));
    await Model.bulkWrite(ops, { ordered: false });
    restoredCounts[name] = docs.length;
  }

  return {
    backupId: manifest.backupId,
    restoredFiles,
    restoredCounts,
  };
}
