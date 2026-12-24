import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { fixture } from "./mock.js";
import { analyze } from "../backend/monthly/ai.js";
import {
  classify,
  compare,
  prepare,
  roles,
  detectQuestionCandidates,
  computeCoverageReport,
} from "../backend/monthly/analysis.js";
import { extract } from "../backend/monthly/files.js";
import { modernTypes } from "../backend/monthly/domain.js";
import { spec, story, december, sample } from "./prompt-fixture.js";
const reply = (x) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(x) } }] });
function configure(t) {
  const old = { ...process.env };
  process.env.MONTHLY_AI_KEY = "mock";
  t.after(() => {
    for (const k of ["MONTHLY_AI_KEY", "MONTHLY_STORAGE"])
      if (old[k]) process.env[k] = old[k];
      else delete process.env[k];
  });
}
test("AI JSON, stable mappings and separate subjective fields for two different events", async (t) => {
  configure(t);
  for (const scenario of [december, story]) {
    const out = await analyze({}, sample, async () => reply(spec(scenario)));
    assert.deepEqual(out.requirements.artifacts[0].fields, [
      "field0",
      "winner",
    ]);
    assert.equal(out.requirements.artifacts.length, scenario.artifacts.length);
    assert(
      out.forms.feedback
        .slice(-scenario.feedback.length)
        .every(
          (f) => f.source === "PARTICIPANT_CONFIRMED_FEEDBACK" && !f.artifactId,
        ),
    );
    if (scenario === december) {
      assert.equal(out.requirements.artifacts.length, 20);
      assert.equal(out.requirements.artifacts[15].validation.maxDuration, 30);
      assert.equal(out.requirements.tools.length, 4);
    } else
      assert(!out.requirements.deliverables.includes("Participant reflection"));
  }
});
test("Malformed AI repair is bounded, source, rule and identifier validation fail closed", async (t) => {
  configure(t);
  let calls = 0;
  await analyze({}, sample, async () =>
    reply(++calls === 1 ? {} : spec(story)),
  );
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(
    analyze({}, sample, async () => {
      calls++;
      return reply({});
    }),
  );
  assert.equal(calls, 2);
  for (const change of [
    (x) => (x.forms.pre[0].page = 3),
    (x) => (x.forms.feedback[0].artifactId = "unknown"),
    (x) => (x.requirements.artifacts[0].document = "foreign"),
    (x) => (x.requirements.artifacts[1].id = "item0"),
    (x) => (x.forms.pre[0].id = "winner"),
    (x) =>
      (x.requirements.artifacts[0].validation = { minItems: 5, maxItems: 2 }),
    (x) => (x.requirements.artifacts[0].type = "unknown"),
    (x) => (x.forms.feedback[0].source = "bot"),
  ]) {
    const x = spec(story);
    change(x);
    assert.throws(() => prepare(x, sample, { ai: true }));
  }
});
test("Field source classification, legacy types, grids, warnings and sourced conflicts", () => {
  for (const [q, s] of Object.entries({
    "Ambassador GID": "AMBASSADOR_PROFILE",
    "Gemini chat link": "CREATIVE_ARTIFACT",
    "Previous AI tool usage": "PARTICIPANT_CONFIRMED_FEEDBACK",
    "Event recording": "ACTUAL_EVENT_EVIDENCE",
    "Full name": "PARTICIPANT_PROFILE",
  }))
    assert.equal(classify(q), s);
  const raw = spec(story);
  raw.forms.pre = modernTypes.map((type, i) => ({
    ...raw.forms.pre[0],
    type,
    id: "q" + i,
  }));
  const { configuration, warnings } = prepare(raw, sample);
  assert.deepEqual(
    configuration.forms.pre.map((f) => f.fieldType),
    modernTypes,
  );
  assert.equal(configuration.forms.pre.at(-1).review, "REVIEW_REQUIRED");
  assert(warnings.length);
  const conflicts = compare(
    ["30", "60"].map((n, i) => ({
      id: String(i),
      pages: [
        {
          page: 1,
          text: "Video " + n + " seconds\nEligible " + n + "\nWinner by " + n,
        },
      ],
    })),
    {},
  );
  assert.equal(conflicts.length, 3);
  assert.equal(conflicts[0].sources.length, 2);
});
function picture() {
  const c = createCanvas(680, 110),
    ctx = c.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 680, 110);
  ctx.fillStyle = "black";
  ctx.font = "36px Arial";
  ctx.fillText("Campus story workshop", 18, 76);
  return c;
}
function pdf() {
  const jpg = picture().toBuffer("image/jpeg").toString("latin1");
  const stream = (s, attrs = "") =>
    "<< " +
    attrs +
    " /Length " +
    s.length +
    " >>\nstream\n" +
    s +
    "\nendstream";
  const page = (n) =>
    "<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R >> /XObject << /I 4 0 R >> >> /MediaBox [0 0 500 210] /Contents " +
    n +
    " 0 R >>";
  const text =
      "BT /F1 14 Tf 20 180 Td (Review all required questions in this event form.) Tj ET\n",
    scan = "q 450 0 0 75 10 30 cm /I Do Q";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [5 0 R 7 0 R 9 0 R] /Count 3 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    stream(
      jpg,
      "/Type /XObject /Subtype /Image /Width 680 /Height 110 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode",
    ),
    page(6),
    stream(text),
    page(8),
    stream(scan),
    page(10),
    stream(text + scan),
  ];
  let data = "%PDF-1.4\n",
    xref = "xref\n0 11\n0000000000 65535 f \n";
  objs.forEach((obj, i) => {
    xref += String(data.length).padStart(10, "0") + " 00000 n \n";
    data += i + 1 + " 0 obj\n" + obj + "\nendobj\n";
  });
  return Buffer.from(
    data +
      xref +
      "trailer\n<< /Size 11 /Root 1 0 R >>\nstartxref\n" +
      data.length +
      "\n%%EOF",
    "latin1",
  );
}
test("PDF text, scans and mixed pages plus WebP OCR", async () => {
  const pages = await extract(pdf(), "application/pdf");
  assert.deepEqual(
    pages.map((p) => p.method),
    ["text", "ocr", "text+ocr"],
  );
  assert.match(pages[0].text, /required/);
  for (const p of pages.slice(1)) assert.match(p.text, /Campus/i);
  assert.match(
    (await extract(picture().toBuffer("image/webp"), "image/webp"))[0].text,
    /Campus/i,
  );
});
test("MongoDB upload, retry, provider recovery, edits, approval, stale drafts and restart", async (t) => {
  configure(t);
  const { api, restart } = await fixture(t);
  process.env.MONTHLY_STORAGE = await mkdtemp(join(tmpdir(), "analysis-"));
  const base =
    "/monthly/" +
    (
      await api("post", "/monthly", { name: "Story", month: "2027-02" }).expect(
        200,
      )
    ).body._id;
  const post = (p, x) => api("post", base + p, x);
  const upload = (role, data) =>
    post("/documents?role=" + role + "&name=brief.png", data).set(
      "Content-Type",
      "application/octet-stream",
    );
  const docs = [];
  for (const role of ["theme", "pre", "feedback", "nomination"]) {
    const data = Buffer.concat([
      picture().toBuffer("image/png"),
      Buffer.from(role),
    ]);
    const d = (await upload(roles[role], data).expect(200)).body;
    assert.equal(d.classification, roles[role]);
    assert.equal(d.pageCount, 1);
    assert.equal((await upload(role, data)).body._id, d._id);
    docs.push({ ...d, id: d._id });
  }
  const broken = (
    await upload("additional", Buffer.from("%PDF-1.4\nbroken")).expect(200)
  ).body;
  assert.equal(broken.status, "FAILED");
  assert.equal(
    (await post("/documents/" + broken._id + "/retry", {}).expect(200)).body
      .status,
    "FAILED",
  );
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("", { status: 503 }),
  );
  await post("/analyze", {}).expect(400);
  const fallback = (await post("/analyze", { authorized: true }).expect(200))
    .body;
  assert.equal(fallback.origin, "fallback");
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers();
  globalThis.fetch.mock.mockImplementation(async () => {
    started.resolve();
    await gate.promise;
    return reply(spec(story, docs));
  });
  const pending = post("/analyze", { authorized: true })
    .expect(200)
    .then((r) => r.body);
  await started.promise;
  try {
    await post("/local-analysis", {}).expect(409);
    assert.equal(
      (await api("get", base)).body.event.analysisStatus,
      "ANALYZING",
    );
  } finally {
    gate.resolve();
  }
  const draft = await pending;
  assert.equal(draft.origin, "ai");
  const edit = draft.configuration;
  edit.requirements.objective = "Edited";
  edit.requirements.issues = [
    {
      message: "Conflicting rules",
      sources: [{ document: docs[0].id, page: 1 }],
      decision: "",
    },
  ];
  const edited = (
    await post("/draft-requirements", { ...edit, baseVersion: 2 }).expect((r) =>
      assert.equal(r.status, 200, r.body.error),
    )
  ).body;
  assert.equal(edited.version, 3);
  const approval = { ...edit, baseVersion: 3, reviewed: true };
  await post("/requirements", approval).expect(400);
  edit.requirements.issues[0].decision = "Use printed rules";
  await post("/requirements", approval).expect(200);
  await post("/requirements", approval).expect(400);
  await post("/analyze", { authorized: true }).expect(200);
  await restart();
  const state = (await api("get", base).expect(200)).body;
  assert.equal(state.event.approvedVersion, 4);
  assert.equal(state.event.requirements.objective, "Edited");
  assert.equal(state.Analysis.length, 5);
  assert.equal(
    state.Analysis[1].configuration.requirements.artifacts.length,
    7,
  );
  assert.equal(state.Schema.filter((s) => s.approved).length, 3);
  await post("/configuration", { instructions: "Revised" }).expect(200);
  assert.equal((await api("get", base)).body.event.stale, true);
  await post("/requirements", { ...approval, baseVersion: 5 }).expect(400);
});

test("Multi-page extraction runs page-by-page, stamps exact attribution and reports coverage", async (t) => {
  configure(t);
  const docs = [
    {
      id: "111111111111111111111111",
      role: "theme",
      file: { name: "brief.png" },
      status: "EXTRACTED",
      pages: [{ page: 1, text: "Create a poster and video." }],
    },
    {
      id: "222222222222222222222222",
      role: "feedback",
      file: { name: "feedback.pdf" },
      status: "EXTRACTED",
      pages: [
        { page: 1, text: "Full Name *\nYour Email +" },
        { page: 2, text: "Poster Link *\nMissed Question *" },
      ],
    },
  ];
  let pageCalls = 0;
  const out = await analyze(
    { name: "Multi", description: "", instructions: "" },
    docs,
    async (_url, opts) => {
      const body = JSON.parse(opts.body);
      const payload = JSON.parse(body.messages[1].content);
      // Pass 1 returns requirements only (no forms key)
      if (!payload.pageNumber) {
        return reply({
          requirements: {
            theme: "Multi",
            objective: "Create media",
            description: "",
            confidence: 0.9,
            tools: ["Studio"],
            deliverables: ["Poster", "Unmatched Extra"],
            restrictions: [],
            formatting: [],
            duration: [],
            submission: [],
            criteria: [],
            participation: [],
            nomination: [],
            missing: [],
            conflicts: [],
            references: [],
            issues: [],
            artifacts: [
              {
                id: "poster_art",
                title: "Poster",
                description: "Main poster",
                type: "IMAGE",
                required: true,
                tool: "Studio",
                document: docs[0].id,
                page: 1,
                validation: {},
                capture: "File",
                ownership: "Participant",
              },
            ],
          },
        });
      }
      pageCalls++;
      // Return wrong document ID intentionally — Pass 2 must stamp exact (document, page) deterministically!
      if (payload.pageNumber === 1) {
        return reply({
          questions: [
            {
              id: "q_name",
              question: "Full Name",
              type: "SHORT_TEXT",
              required: true,
              source: "PARTICIPANT_PROFILE",
              document: "bad_typo_id",
              page: 99,
              confidence: 0.9,
            },
            {
              id: "q_email",
              question: "Your Email",
              type: "EMAIL",
              required: true,
              source: "PARTICIPANT_PROFILE",
              document: "bad_typo_id",
              page: 99,
              confidence: 0.9,
            },
          ],
        });
      }
      // Page 2 intentionally omits "Missed Question *" and attaches artifactId to non-creative evidence
      return reply({
        questions: [
          {
            id: "q_poster",
            question: "Poster Link",
            type: "URL",
            required: true,
            source: "CREATIVE_ARTIFACT",
            artifactId: "poster_art",
            document: docs[1].id,
            page: 2,
            confidence: 0.9,
          },
          {
            id: "q_dup",
            question: "Full Name",
            type: "SHORT_TEXT",
            required: true,
            source: "PARTICIPANT_PROFILE",
            artifactId: "poster_art",
            document: docs[1].id,
            page: 2,
            confidence: 0.9,
          },
        ],
      });
    },
    false,
  );
  assert.equal(pageCalls, 2);
  assert.equal(out.forms.feedback.length, 4);
  assert.equal(out.forms.feedback[0].document, docs[1].id);
  assert.equal(out.forms.feedback[0].page, 1);
  assert.equal(out.forms.feedback[2].page, 2);
  assert.equal(out.forms.feedback[3].artifactId, null); // non-creative artifactId stripped cleanly
  assert.equal(out.requirements.references.length, 3); // all 3 pages referenced!

  const cands = detectQuestionCandidates(docs[1]);
  assert.equal(cands.length, 4);
  const report = computeCoverageReport(docs, out);
  assert.equal(report.forms.feedback.pagesProcessed, 2);
  assert.equal(report.forms.feedback.extractedCount, 4);
  assert.equal(report.forms.feedback.unmatchedCandidates.length, 1);
  assert.equal(
    report.forms.feedback.unmatchedCandidates[0].text,
    "Missed Question",
  );
  assert.equal(report.forms.feedback.possibleDuplicates.length, 1);
  assert.deepEqual(report.unmatchedDeliverables, ["Unmatched Extra"]);
  assert.equal(report.missingSourcePages.length, 0);
});
