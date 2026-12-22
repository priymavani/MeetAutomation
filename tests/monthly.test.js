import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { fixture, link } from "./mock.js";
import { Meeting, Participant } from "../backend/models.js";
import mongoose from "mongoose";
import { analyze } from "../backend/monthly/ai.js";
import { field, invalidFields, master } from "../backend/monthly/domain.js";
import { extract, importPeople } from "../backend/monthly/files.js";
import { localAnalysis } from "../backend/monthly/local-analysis.js";
const december = JSON.parse(
  await readFile(new URL("../fixtures/monthly/december.json", import.meta.url)),
);
const question = field.parse({
  id: "rating",
  question: "How useful was the session?",
  type: "rating",
  required: true,
  source: "PARTICIPANT_CONFIRMED_FEEDBACK",
  document: "brief",
  page: 1,
  confidence: 0.8,
  rules: { min: 1, max: 5 },
});
const answers = { rating: 4 };
test("Monthly analysis, imports and evidence validation", async () => {
  assert(invalidFields([question], { rating: 12 }).length);
  assert(master(december.requirements).includes("Lyria"));
  const rows = await importPeople(
    Buffer.from('name,email,consent\n"One, Alex",alex@example.org,true'),
    "csv",
  );
  assert.equal(rows[0].name, "One, Alex");
  assert.equal(rows[0].consent, true);
  await assert.rejects(
    importPeople(Buffer.from(JSON.stringify([...rows, ...rows])), "json"),
  );
  const doc = {
    id: "brief",
    file: { name: "feedback.pdf" },
    role: "feedback",
    pages: [{ page: 1, text: "Your email? *", confidence: 0.9 }],
  };
  const draft = localAnalysis(
    { name: "January campus mapping", description: "Map local paths" },
    [doc],
  );
  assert.equal(draft.forms.feedback[0].source, "PARTICIPANT_PROFILE");
  const old = process.env.MONTHLY_AI_KEY;
  process.env.MONTHLY_AI_KEY = "test";
  try {
    const mock = async () =>
      Response.json({
        choices: [{ message: { content: JSON.stringify(draft) } }],
      });
    assert.equal(
      (await analyze({ name: "January" }, [doc], mock)).requirements.theme,
      "January campus mapping",
    );
    await assert.rejects(
      analyze({}, [], async () => new Response("", { status: 503 })),
    );
    await assert.rejects(
      analyze({}, [], async () =>
        Response.json({ choices: [{ message: { content: "{}" } }] }),
      ),
    );
  } finally {
    if (old) process.env.MONTHLY_AI_KEY = old;
    else delete process.env.MONTHLY_AI_KEY;
  }
  await assert.rejects(extract(Buffer.from("invalid"), "application/pdf"));
});
test(
  "Monthly event, authored entries, evidence, forms, nomination and restart",
  { timeout: 120000 },
  async (t) => {
    const { api, restart } = await fixture(t);
    process.env.MONTHLY_STORAGE = await mkdtemp(join(tmpdir(), "meet-files-"));
    t.after(() => delete process.env.MONTHLY_STORAGE);
    const meeting = await Meeting.create({
      meetingCode: "abc-defg-hij",
      meetingUrl: link,
      status: "COMPLETED",
      timeout: 30,
      concurrency: 1,
      startedAt: new Date(),
    });
    const e = (
      await api("post", "/monthly", {
        name: "Campus maps",
        month: "2027-01",
        meetingId: meeting.id,
      }).expect(200)
    ).body;
    const base = "/monthly/" + e._id;
    const post = (path, data) => api("post", base + path, data);
    const state = async () => (await api("get", base).expect(200)).body;
    const canvas = createCanvas(500, 120),
      ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 500, 120);
    ctx.fillStyle = "black";
    ctx.font = "34px Arial";
    ctx.fillText("Campus maps", 20, 70);
    const png = canvas.toBuffer("image/png");
    const upload = (path, bytes) =>
      api("post", base + path, bytes).set(
        "Content-Type",
        "application/octet-stream",
      );
    const d = (
      await upload("/documents?role=theme&name=theme.png", png).expect(200)
    ).body;
    assert.match(d.pages[0].text, /Campus/i);
    assert.equal(d.pages[0].method, "ocr");
    const spec = {
      requirements: {
        ...december.requirements,
        theme: "Campus maps",
        deliverables: ["Campus map"],
        tools: ["Mapping tool"],
      },
      forms: { pre: [question], feedback: [question], nomination: [question] },
    };
    await post("/requirements", spec).expect(200);
    const p = (await post("/prompts", { approved: true }).expect(200)).body;
    await post("/prompts", { text: "Version two" }).expect(200);
    const member = (
      await post("/participants", {
        name: "Author",
        email: "student@example.org",
        consent: true,
      }).expect(200)
    ).body;
    const dirs = ["Trees", "Bikes", "Cafes"];
    for (const direction of ["   ", "x".repeat(501)]) {
      const invalid = await post("/sessions", {direction, promptId:p._id}).expect(400);
      assert.match(invalid.body.error, /creative direction/);
    }
    for (const direction of dirs)
      await post("/sessions", { direction, promptId: p._id }).expect(200);
    const s = (
      await post("/sessions", {
        direction: "Access",
        promptId: p._id,
        memberId: member._id,
      }).expect(200)
    ).body;
    await post("/sessions/" + s._id, { action: "verify" }).expect(400);
    await post("/sessions/" + s._id, { action: "open" }).expect(400);
    const a = (
      await post("/artifacts", {
        sessionId: s._id,
        title: "Campus map",
        type: "image",
        tool: "Artist",
      }).expect(200)
    ).body;
    await upload("/artifacts/" + a._id + "/file?name=map.png", png).expect(200);
    await api("get", base + "/files/artifact/" + a._id).expect(200);
    await post("/artifacts/" + a._id + "/verify", {}).expect(200);
    await post("/sessions/" + s._id, { action: "verify" }).expect(200);
    const nominate = {
      entryId: s.entryId,
      reason: "Accessible route",
      evaluation: "Recorded room vote",
      evidence: [
        "https://example.org/photo",
        "https://example.org/photo2",
        "https://example.org/photo3",
      ],
      answers,
    };
    await post("/nomination", nominate).expect(400);
    for (const kind of ["pre", "feedback"]) {
      const body = { kind, memberId: member._id };
      await post("/forms", { ...body, action: "confirm" }).expect(400);
      for (const action of ["draft", "confirm", "submitted", "verified"])
        await post("/forms", {
          ...body,
          action,
          values: answers,
          receipt: "Mock evidence",
        }).expect(200);
    }
    await Participant.create({
      meetingId: meeting.id,
      accountId: new mongoose.Types.ObjectId(),
      browserId: new mongoose.Types.ObjectId(),
      email: member.email,
      browser: "Chrome",
      profile: "Test",
      status: "JOINED",
      joinedAt: new Date(),
    });
    await post("/nomination", nominate).expect(200);
    await post("/workflow", { action: "advance" }).expect(200);
    await post("/workflow", { action: "pause" }).expect(200);
    await restart();
    assert((await state()).Run[0].paused);
    await post("/workflow", { action: "resume" }).expect(200);
    const another = (
      await api("post", "/monthly", {
        name: december.name,
        month: december.month,
      }).expect(200)
    ).body;
    await api(
      "get",
      "/monthly/" + another._id + "/files/artifact/" + a._id,
    ).expect(400);
    const snapshot = await state();
    assert.equal(snapshot.Prompt.length, 2);
    assert.equal(
      snapshot.Entry.filter((x) => x.kind === "DEMONSTRATION").length,
      3,
    );
    assert.equal(snapshot.Nomination[0].status, "READY_FOR_REVIEW");
  },
);
