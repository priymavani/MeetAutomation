import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mongoose from "mongoose";
import { zipSync, strToU8 } from "fflate";
import { createCanvas } from "@napi-rs/canvas";
import { fixture } from "./mock.js";
import {
  Event,
  Analysis,
  Prompt,
  Member,
  Person,
  Artifact,
  Capture,
  Document,
} from "../backend/monthly/models.js";
import {
  logEvent,
  getLogs,
  exportDiagnostics,
  redactValue,
} from "../backend/monthly/logger.js";
import { generate, getProviderStatus } from "../backend/monthly/ai.js";
import {
  createBackupArchive,
  validateBackupArchive,
  restoreBackupArchive,
} from "../backend/monthly/backup.js";
import { saveResponseFile } from "../backend/monthly/files.js";
import {
  normalizeMessages,
  parseStructuredOutputs,
  mapRequirements,
  extractPrompts,
} from "../backend/monthly/capture.js";
import { computeWorkflowStatus } from "../backend/monthly/workflow.js";
import { compose, contextFor } from "../backend/monthly/prompt-generator.js";

function makePng(label = "Hackathon") {
  const c = createCanvas(300, 180);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#181a1f";
  ctx.fillRect(0, 0, 300, 180);
  ctx.fillStyle = "#ffffff";
  ctx.font = "20px Arial";
  ctx.fillText(label, 20, 96);
  return c.toBuffer("image/png");
}

test("Logger redacts secrets, tokens, emails, hashes and cookies", () => {
  const row = logEvent({
    module: "phase9-test",
    severity: "warn",
    code: "TEST_REDACT",
    message: "Failed for alice@example.org with Bearer secret1234567890",
    context: {
      apiKey: "AIzaSyFakeKeyValue12345",
      pairing: "a".repeat(64),
      cookie: "session=xyz",
      safe: "ok",
    },
  });
  assert.ok(!row.message.includes("alice@example.org"));
  assert.ok(!row.message.includes("secret1234567890"));
  assert.equal(row.context.apiKey, "[redacted]");
  assert.equal(row.context.pairing, "[redacted]");
  assert.equal(row.context.cookie, "[redacted]");
  assert.equal(row.context.safe, "ok");
  assert.equal(redactValue("AIzaSyFakeKeyValue12345"), "[redacted-key]");
  assert.ok(getLogs({ limit: 5 }).length >= 1);
  const diag = exportDiagnostics({ note: "bob@example.org" });
  assert.equal(diag.redacted, true);
  assert.ok(!diag.note.includes("bob@example.org"));
});

test("AI provider retries transient 429 once and tracks redacted telemetry", async (t) => {
  const old = process.env.MONTHLY_AI_KEY;
  process.env.MONTHLY_AI_KEY = "test-phase9-key";
  t.after(() => {
    if (old) process.env.MONTHLY_AI_KEY = old;
    else delete process.env.MONTHLY_AI_KEY;
  });
  let calls = 0;
  const out = await generate(
    "Reply OK",
    { ping: true },
    false,
    async () => {
      calls++;
      if (calls === 1) return new Response("", { status: 429 });
      return Response.json({
        choices: [{ message: { content: "OK" } }],
      });
    },
    undefined,
    { timeout: 5000, retries: 1 },
  );
  assert.equal(calls, 2);
  assert.equal(out, "OK");
  const status = getProviderStatus();
  assert.equal(status.configured, true);
  assert.ok(status.rateLimited >= 1);
  assert.ok(status.lastSuccessAt);
  assert.ok(!JSON.stringify(status).includes("test-phase9-key"));
});

test("Third distinct event fixture (hackathon) works through prompt and capture pipeline", async (t) => {
  await fixture(t);
  const hack = JSON.parse(
    await readFile(
      new URL("../fixtures/monthly/hackathon.json", import.meta.url),
    ),
  );
  const e = await Event.create({
    name: hack.theme,
    month: "2027-05",
    description: hack.objective,
    approved: true,
    approvedVersion: 1,
    analysisVersion: 1,
    requirements: {
      theme: hack.theme,
      objective: hack.objective,
      tools: hack.tools,
      deliverables: hack.artifacts
        .filter((a) => a.type !== "PARTICIPANT_REFLECTION")
        .map((a) => a.title),
      restrictions: [],
      criteria: hack.criteria,
      participation: hack.participation,
      nomination: [],
      conflicts: [],
      duration: hack.duration,
      artifacts: hack.artifacts.map((a, i) => ({
        ...a,
        id: "hk" + i,
        description: a.title,
        required: true,
        document: "doc1",
        page: 1,
        capture: "Review",
        ownership: "Participant",
      })),
    },
  });
  const analysis = await Analysis.create({
    eventId: e.id,
    version: 1,
    approved: true,
    configuration: {
      requirements: e.requirements,
      forms: { pre: [], feedback: [], nomination: [] },
    },
  });
  const ctx = contextFor(e, analysis);
  const promptOut = await compose(ctx, "LOCAL");
  assert.deepEqual(promptOut.errors, []);
  assert.match(promptOut.text, /Campus Climate Hackathon/);
  assert.match(promptOut.text, /minDuration=20 seconds/);

  const msgs = normalizeMessages([
    {
      id: "m1",
      role: "assistant",
      text: "[hk0] Problem statement: Campus buildings waste HVAC energy overnight when unoccupied across lecture halls.",
      links: [
        {
          url: "https://docs.google.com/document/d/hack-arch-1/edit",
          text: "Architecture Doc",
        },
      ],
    },
  ]);
  const mapped = mapRequirements({
    requirements: e.requirements.artifacts,
    deterministic: parseStructuredOutputs(msgs, e.requirements.artifacts),
    semantic: null,
    observedLinks: [
      {
        category: "GOOGLE_DOC",
        url: "https://docs.google.com/document/d/hack-arch-1/edit",
        sourceMessageId: "m1",
        kind: "observed_anchor",
      },
    ],
    observedMedia: [],
    prompts: extractPrompts(msgs),
  });
  assert.equal(
    mapped.results.find((r) => r.requirementId === "hk0").status,
    "CAPTURED",
  );
  assert.equal(
    mapped.results.find((r) => r.requirementId === "hk1").status,
    "MANUAL_ACTION_REQUIRED",
  );
  assert.equal(
    mapped.results.find((r) => r.requirementId === "hk4").status,
    "CAPTURED",
  );
  assert.equal(
    mapped.results.find((r) => r.requirementId === "hk6").status,
    "MANUAL_ACTION_REQUIRED",
  );
});

test("Backup archive validates integrity, rejects traversal/tampering and restores cleanly in isolation", async (t) => {
  const dir1 = await mkdtemp(join(tmpdir(), "phase9-bk-src-"));
  const dir2 = await mkdtemp(join(tmpdir(), "phase9-bk-dst-"));
  const old = process.env.MONTHLY_STORAGE;
  process.env.MONTHLY_STORAGE = dir1;
  t.after(() => {
    if (old) process.env.MONTHLY_STORAGE = old;
    else delete process.env.MONTHLY_STORAGE;
  });
  await fixture(t);

  const e = await Event.create({
    name: "Backup Event",
    month: "2027-06",
    approved: true,
    approvedVersion: 1,
    requirements: { deliverables: ["Board"] },
  });
  const file = await saveResponseFile(
    e.id,
    "1".repeat(24),
    "images",
    makePng("Saved"),
    "board.png",
  );
  await Artifact.create({
    eventId: e.id,
    sessionId: "1".repeat(24),
    entryId: "2".repeat(24),
    title: "Board",
    type: "IMAGE",
    file,
    verified: false,
  });

  const { buffer, manifest } = await createBackupArchive({ eventId: e.id });
  assert.equal(manifest.credentialsIncluded, false);
  assert.equal(manifest.fileCount, 1);

  const validated = validateBackupArchive(buffer);
  assert.equal(validated.manifest.backupId, manifest.backupId);

  // Reject path traversal
  const evil = Buffer.from(
    zipSync({
      "manifest.json": strToU8(
        JSON.stringify({
          backupId: "x",
          schemaVersion: 1,
          files: [],
        }),
      ),
      "../escape.txt": strToU8("bad"),
    }),
  );
  assert.throws(() => validateBackupArchive(evil));

  // Reject tampered file bytes
  const tampered = Buffer.from(
    zipSync({
      "manifest.json": strToU8(
        JSON.stringify({
          backupId: "x",
          schemaVersion: 1,
          files: [{ path: "events/test.bin", sha256: "0".repeat(64), size: 3 }],
        }),
      ),
      "storage/events/test.bin": strToU8("abc"),
    }),
  );
  assert.throws(() => validateBackupArchive(tampered));

  // Restore into isolated directory (and clear event in DB first)
  await Event.deleteMany({});
  await Artifact.deleteMany({});
  const restored = await restoreBackupArchive(buffer, dir2);
  assert.equal(restored.restoredFiles, 1);
  assert.equal(await Event.countDocuments({ name: "Backup Event" }), 1);
  const restoredBytes = await readFile(join(dir2, file.storagePath));
  assert.deepEqual(restoredBytes, makePng("Saved"));
  await writeFile(join(dir2, "keep.txt"), "ok");
});

test("Workflow status, system health, storage, integrity and diagnostics API + scale check (100 participants)", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "phase9-ops-"));
  const old = process.env.MONTHLY_STORAGE;
  process.env.MONTHLY_STORAGE = dir;
  t.after(() => {
    if (old) process.env.MONTHLY_STORAGE = old;
    else delete process.env.MONTHLY_STORAGE;
  });
  const { api } = await fixture(t);

  const e = await Event.create({
    name: "Scale Event",
    month: "2027-07",
    date: "2027-07-15",
    approved: true,
    approvedVersion: 1,
    analysisVersion: 1,
    requirements: { deliverables: ["Plan"] },
  });
  await Document.create({
    eventId: e.id,
    role: "theme",
    status: "EXTRACTED",
    pages: [{ page: 1, text: "Brief" }],
  });
  await Analysis.create({
    eventId: e.id,
    version: 1,
    approved: true,
    configuration: { requirements: e.requirements, forms: { pre: [], feedback: [], nomination: [] } },
  });
  await Prompt.create({
    eventId: e.id,
    version: 1,
    analysisVersion: 1,
    text: "Prompt",
    approved: true,
    status: "APPROVED",
  });

  // Seed 100 synthetic participants & check workflow-status + API response time
  const start = Date.now();
  const docs = [];
  for (let i = 0; i < 100; i++) {
    const pid = new mongoose.Types.ObjectId();
    await Person.create({ _id: pid, email: `p${i}@example.org` });
    docs.push({
      eventId: e.id,
      participantId: pid,
      email: `p${i}@example.org`,
      name: `Participant ${i}`,
      consent: true,
      archived: false,
      profile: { name: `Participant ${i}`, email: `p${i}@example.org` },
    });
  }
  await Member.insertMany(docs);
  const seedMs = Date.now() - start;
  assert.ok(seedMs < 15000);

  const wfStart = Date.now();
  const wf = (
    await api("get", `/monthly/${e.id}/workflow-status`).expect(200)
  ).body;
  const wfMs = Date.now() - wfStart;
  assert.equal(wf.stages.length, 8);
  assert.equal(wf.counts.participants, 100);
  assert.equal(wf.completedStages, 3); // setup, analysis, prompt
  assert.equal(wf.continueAction.stage, 4); // Gemini responses next
  assert.ok(wfMs < 2000, `workflow-status took ${wfMs}ms`);

  // Verify upstream invalidation notice when stale
  await Event.updateOne({ _id: e.id }, { stale: true });
  const staleWf = await computeWorkflowStatus(await Event.findById(e.id));
  assert.ok(staleWf.invalidations.length >= 1);
  assert.equal(staleWf.continueAction.stage, 2);

  // System health, storage, integrity & redacted diagnostics
  const health = (await api("get", "/system/health").expect(200)).body;
  assert.equal(health.status, "HEALTHY");
  assert.equal(health.version, "2.2.0");
  assert.equal(health.extensionVersion, "2.2.0");
  assert.equal(health.mongodb.connected, true);

  const storage = (await api("get", "/system/storage").expect(200)).body;
  assert.equal(storage.fileCount, 0);

  const integrity = (await api("get", "/system/integrity").expect(200)).body;
  assert.equal(integrity.ok, true);
  assert.equal(integrity.counts.members, 100);

  const diag = await api("get", "/system/diagnostics").expect(200);
  assert.match(diag.text, /"redacted": true/);

  // Event & full backup downloads return valid ZIPs
  const bk = await api("post", `/monthly/${e.id}/backup`, {})
    .buffer(true)
    .parse((res, cb) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    })
    .expect(200);
  assert.equal(validateBackupArchive(bk.body).manifest.scope.type, "event");

  // Capture count remains 0 cleanly
  assert.equal(await Capture.countDocuments({ eventId: e.id }), 0);
});
