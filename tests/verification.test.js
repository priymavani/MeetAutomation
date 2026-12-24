import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createCanvas } from "@napi-rs/canvas";
import { fixture } from "./mock.js";
import * as db from "../backend/monthly/models.js";
import { saveResponseFile } from "../backend/monthly/files.js";
import { validateEvidence } from "../backend/monthly/validators.js";
import {
  accessCheck,
  publicAddress,
  evidenceURL,
} from "../backend/monthly/evidence-links.js";
const spec = async (name) =>
  JSON.parse(
    await readFile(
      new URL("../fixtures/monthly/" + name + ".json", import.meta.url),
      "utf8",
    ),
  );
const december = await spec("december-analysis"),
  story = await spec("storytelling");
const s = { eventId: "a".repeat(24), _id: "b".repeat(24) };
const check = (r, a, cap) => validateEvidence(r, a, s, cap);
test("Configured word limits, placeholders and item counts", async () => {
  const hook = december.artifacts.find((x) => x.title.includes("hook"));
  for (const text of [
    "TBD",
    "[insert words here]",
    "two words",
    "one two three four five six seven",
  ])
    assert.equal((await check(hook, { text })).technical, "INVALID");
  assert.equal(
    (await check(hook, { text: "Dance through the night" })).technical,
    "VALID",
  );
  assert.equal(
    (
      await check(
        { type: "TEXT", validation: { minItems: 2 } },
        { text: "One" },
      )
    ).technical,
    "INVALID",
  );
});
test("Actual generation and ordered follow-ups require original user turns", async () => {
  const messages = ["first", "second", "third"].map((text, i) => ({
    text,
    id: String(i),
    role: "user",
  }));
  const [first, ...rest] = messages.map((m) => ({
    text: m.text,
    sourceMessageId: m.id,
  }));
  const cap = { messages, prompts: { used: [first], followUps: rest } };
  const prompt = async (type, text, sourceMessageIds) =>
    (
      await check(
        { type, title: "Actual", validation: {} },
        { text, sourceMessageIds },
        cap,
      )
    ).technical;
  assert.equal(await prompt("PROMPT", "first", ["0"]), "VALID");
  assert.equal(await prompt("PROMPT", "first revised", ["0"]), "INVALID");
  assert.equal(
    await prompt("PROMPT_LIST", "third\n---\nsecond", ["2", "1"]),
    "INVALID",
  );
  assert.equal(
    await prompt("PROMPT_LIST", "second\n---\nthird", ["1", "2"]),
    "VALID",
  );
  messages[0].role = "assistant";
  assert.equal(await prompt("PROMPT", "first", ["0"]), "INVALID");
});
test("Public, private, temporary and unsafe links, bounded redirect policy", async () => {
  const url = "https://share.gemini.google/real";
  assert.equal(evidenceURL(url).category, "PUBLIC_GEMINI_SHARE");
  for (const raw of [
    "javascript:1",
    "https://127.1/",
    "https://[::1]/",
    "https://localhost/",
    "https://metadata.google.internal/",
    "https://user@docs.google.com/document/d/abc",
    url + "?token=secret",
    "https://docs.google.com/other",
  ])
    assert.equal(evidenceURL(raw), null);
  for (const ip of [
    "127.0.0.1",
    "169.254.169.254",
    "192.168.1.10",
    "::1",
    "100.64.0.1",
  ])
    assert.equal(publicAddress(ip), false);
  let n = 0;
  assert.equal(
    await accessCheck(url, async () => {
      n++;
      return { code: 302, location: "https://127.0.0.1/" };
    }),
    "BLOCKED_REDIRECT",
  );
  assert.equal(n, 1);
  assert.equal(
    await accessCheck(url, async () => ({ code: 403 })),
    "RESTRICTED",
  );
  assert.equal(
    (
      await check(
        { type: "CHAT_LINK", validation: { shareableLink: true } },
        { url: "https://gemini.google.com/app/abc" },
      )
    ).technical,
    "INVALID",
  );
  assert.equal(
    (await check({ type: "DOCUMENT_LINK" }, { url })).technical,
    "INVALID",
  );
});
function wav(sec) {
  const n = sec * 8000,
    b = Buffer.alloc(44 + n);
  b.write("RIFF");
  b.writeUInt32LE(36 + n, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write("data", 36);
  b.writeUInt32LE(n, 40);
  return b;
}
test("Image decoding, response path, corruption, WAV duration and media type", async (t) => {
  process.env.MONTHLY_STORAGE = await mkdtemp(join(tmpdir(), "verify-"));
  t.after(() => delete process.env.MONTHLY_STORAGE);
  const store = (bytes, name) =>
    saveResponseFile(s.eventId, s._id, undefined, bytes, name);
  const image = story.artifacts.find((x) => x.type === "IMAGE"),
    audio = december.artifacts.find((x) => x.type === "AUDIO");
  const file = await store(
    createCanvas(35, 21).toBuffer("image/png"),
    "test.png",
  );
  assert.equal((await check(image, { file })).meta.width, 35);
  assert.equal(
    (
      await check(image, {
        file: {
          ...file,
          storagePath: file.storagePath.replace(s._id, s.eventId),
        },
      })
    ).technical,
    "INVALID",
  );
  assert.equal(
    (await check(image, { file: { ...file, mime: "image/jpeg" } })).technical,
    "INVALID",
  );
  await writeFile(
    join(process.env.MONTHLY_STORAGE, file.storagePath),
    Buffer.from("corrupt"),
  );
  assert.match((await check(image, { file })).failed.join(), /SHA-256/);
  const clip = await store(wav(17), "clip.wav");
  const result = await check(audio, {
    file: clip,
    metadata: { duration: 500 },
  });
  assert.equal(result.meta.duration, 17, JSON.stringify(result));
  assert.equal(result.technical, "VALID");
  assert.equal(
    (await check(audio, { file: await store(wav(5), "short.wav") })).technical,
    "INVALID",
  );
  assert.equal(
    (
      await check(
        story.artifacts.find((x) => x.type === "VIDEO"),
        { file: clip },
      )
    ).technical,
    "INVALID",
  );
  assert.equal((await check(audio, {})).technical, "INVALID");
});
test("Document formatting remains unknown and inaccessible links stay blocked", async () => {
  const r = december.artifacts.find((x) => x.type === "DOCUMENT_LINK");
  const a = { url: "https://docs.google.com/document/d/abc/edit" };
  const result = await check(r, a);
  assert.equal(result.meta.formatting, "UNKNOWN");
  assert.equal(result.meta.access, "UNKNOWN");
  assert.equal(
    (await validateEvidence(r, a, s, null, "RESTRICTED")).technical,
    "INVALID",
  );
});
test("Independent responses, selection, fresh reviews, snapshots, export and restart", async (t) => {
  const { api, restart } = await fixture(t);
  const e = await db.Event.create({
    name: "Cinema",
    month: "2027-01",
    approved: true,
    approvedVersion: 1,
    analysisVersion: 1,
  });
  const r = { ...story.artifacts[0], id: "title", required: true };
  await db.Analysis.create({
    eventId: e.id,
    version: 1,
    approved: true,
    configuration: {
      requirements: {
        artifacts: [
          r,
          { ...story.artifacts.at(-1), id: "personal", required: true },
        ],
      },
      forms: {
        feedback: [
          {
            id: "story",
            type: "text",
            source: "CREATIVE_ARTIFACT",
            artifactId: r.id,
          },
          {
            id: "rate",
            source: "PARTICIPANT_CONFIRMED_FEEDBACK",
            type: "rating",
          },
        ],
      },
    },
  });
  const p = await db.Prompt.create({
    eventId: e.id,
    version: 1,
    analysisVersion: 1,
    text: "Create",
    approved: true,
    status: "APPROVED",
  });
  const base = "/monthly/" + e.id + "/sessions";
  const slots = [];
  for (const responseNumber of [1, 2, 3])
    slots.push(
      (
        await api("post", base, {
          responseNumber,
          direction: "Scene " + responseNumber,
          promptId: p.id,
          manual: true,
        }).expect(200)
      ).body._id,
    );
  const path = (i = 0) => base + "/" + slots[i];
  const run = (action, extra = {}, i = 0) =>
    api("post", path(i) + "/verification", { action, ...extra });
  const capture = (i, text) =>
    api("post", path(i) + "/capture", {
      pasted: JSON.stringify([
        { role: "assistant", content: "[title] Story title: " + text },
      ]),
    }).expect(200);
  const first = async () => (await run("all").expect(200)).body.results[0];
  const review = async () => {
    const { artifactId, fingerprint } = await first();
    await run("review", {
      artifactId,
      fingerprint,
      confirmed: true,
      requirementId: r.id,
    }).expect(200);
  };
  assert.equal((await first()).status, "MISSING");
  await run("finalize").expect(400);
  await capture(0, "Night journey");
  await capture(1, "Early morning");
  const second = (await run("all", {}, 1).expect(200)).body.results[0];
  assert.equal(second.value.text, "Early morning");
  const replace = async (text) =>
    api("post", path(1) + "/artifacts/select", {
      requirementId: r.id,
      text,
    }).expect(200);
  await replace("TBD");
  assert.equal(
    (await run("one", { requirementId: r.id }, 1).expect(200)).body.summary
      .invalid,
    1,
  );
  await replace("Afternoon");
  assert.equal(
    (await run("recheck", {}, 1).expect(200)).body.summary.pending,
    1,
  );
  assert.equal((await db.Session.findById(slots[2])).verification, undefined);
  await run("review", {
    confirmed: true,
    requirementId: r.id,
    fingerprint: second.fingerprint,
    artifactId: second.artifactId,
  }).expect(400);
  await review();
  const one = (await run("finalize").expect(200)).body;
  assert.equal(one.response.fields[0].value, "Night journey");
  assert.equal(one.response.feedbackConfirmed, false);
  assert.equal(one.response.feedback.length, 2);
  assert.equal((await run("finalize").expect(200)).body._id, one._id);
  await capture(0, "Night bus");
  assert.equal(
    (await db.Session.findById(slots[0])).verification.status,
    "CHANGED",
  );
  await run("finalize").expect(400);
  const row = await first(),
    c = row.candidates.find((x) => x.value.text === "Night bus");
  assert.ok(c);
  await run("select", {
    requirementId: r.id,
    artifactId: row.artifactId,
    candidate: c.index,
    fingerprint: c.fingerprint,
  }).expect(200);
  assert.equal((await first()).value.text, "Night bus");
  await run("finalize").expect(400);
  await review();
  await db.Event.updateOne({ _id: e.id }, { approvedVersion: 2 });
  const two = (await run("finalize").expect(200)).body;
  assert.equal(two.version, 2);
  assert.equal(two.response.analysisVersion, 1);
  const interrupted = await db.VerificationRun.create({
    eventId: e.id,
    sessionId: slots[1],
    version: 100,
    status: "VALIDATING",
  });
  await restart();
  assert.equal(
    (await db.VerificationRun.findById(interrupted.id)).status,
    "INTERRUPTED",
  );
  const endpoint = "/verification/snapshots/" + one._id + "?export=json";
  await api("get", path(1) + endpoint).expect(400);
  const old = (await api("get", path() + endpoint).expect(200)).body;
  assert.equal(old.response.verified[0].value.text, "Night journey");
  assert.equal(
    (await api("get", path() + "/verification").expect(200)).body.snapshots
      .length,
    2,
  );
  await assert.rejects(
    db.Snapshot.updateOne({ _id: one._id }, { digest: "changed" }),
  );
  const bound = await db.Session.findById(slots[0]);
  bound.conversation.conversationId = "late";
  await bound.save();
  assert.equal(
    (await db.Session.findById(slots[0])).verification.status,
    "CHANGED",
  );
  await run("finalize").expect(400);
  const a = await db.Artifact.findById(row.artifactId);
  a.entryId = (await db.Session.findById(slots[1])).entryId;
  await a.save();
  assert.equal((await first()).status, "INVALID");
});
