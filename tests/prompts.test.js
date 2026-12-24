import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./mock.js";
import { sampleContext, spec, story, sample } from "./prompt-fixture.js";
import { prepare } from "../backend/monthly/analysis.js";
import { Event, Analysis, Prompt } from "../backend/monthly/models.js";
import {
  contextFor,
  requestContext,
  compose,
  validatePrompt,
} from "../backend/monthly/prompt-generator.js";
function configure(t) {
  const old = process.env.MONTHLY_AI_KEY;
  process.env.MONTHLY_AI_KEY = "test";
  t.after(() => {
    if (old) process.env.MONTHLY_AI_KEY = old;
    else delete process.env.MONTHLY_AI_KEY;
  });
}
function valid(c) {
  return {
    title: "Original workshop",
    role: "Act as a creative mentor",
    discovery: "Ask what motivates the participant.",
    plan: "Compare alternatives carefully.",
    steps: c.items.map((a) => ({
      id: a.id,
      instruction: "Use the approved constraints to plan " + a.title,
    })),
    warnings: [],
  };
}
const answer = (x) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(x) } }] });
test("Approved inputs, feedback boundaries, local contracts and classification", async () => {
  assert.throws(() => contextFor({}, {}));
  const c = sampleContext(true);
  const payload = JSON.stringify(requestContext(c));
  assert(
    !payload.includes("Full name") &&
      !payload.includes("Previous AI tool usage"),
  );
  const out = await compose(c, "LOCAL");
  assert.deepEqual(out.errors, []);
  assert.equal(c.items.length, 20);
  for (const term of [
    "Lyria",
    "Google Sans",
    "minDuration=15 seconds",
    "maxDuration=30 seconds",
    "PENDING",
    "Record only the exact prompts",
  ])
    assert(out.text.includes(term));
  assert.equal(
    out.coverage.filter((a) => a.status === "MANUAL_EVIDENCE_REQUIRED").length,
    7,
  );
  assert.equal(
    out.coverage.filter((a) => a.status === "PARTICIPANT_INPUT_REQUIRED")
      .length,
    6,
  );
  const missing = validatePrompt(
    c,
    out.text
      .split("\n")
      .filter((l) => !l.startsWith("[item0]"))
      .join("\n"),
  );
  assert.equal(missing.coverage[0].status, "MISSING");
  assert(validatePrompt(c, out.text + " https://example.org").errors.length);
  assert(validatePrompt(c, out.text + "\nMy rating is 5.").errors.length);
  const alt = await compose(sampleContext(), "LOCAL");
  assert.equal(alt.coverage.length, 8);
  assert.deepEqual(alt.errors, []);
  assert(!/Lyria|2027|vision board/i.test(alt.text));
  assert.match(alt.text, /VIDEO_GENERATION_LINK/);
});
test("AI structured output, bounded repair and missing instruction failure", async (t) => {
  configure(t);
  const c = sampleContext(),
    ok = valid(c);
  let n = 0;
  const out = await compose(c, "AI", async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(JSON.parse(body.messages[1].content).version, c.version);
    return answer(++n === 1 ? {} : ok);
  });
  assert.equal(n, 2);
  assert.deepEqual(out.errors, []);
  n = 0;
  const partial = await compose(c, "AI", async () => {
    n++;
    return answer({ ...ok, steps: ok.steps.slice(1) });
  });
  assert.equal(n, 2);
  assert(partial.errors.length);
  await assert.rejects(compose(c, "AI", async () => answer({ steps: [] })));
});
test("Event prompt lifecycle, failure recovery, edit revalidation, approval and immutable sessions", async (t) => {
  configure(t);
  const { api, restart } = await fixture(t);
  const e = await Event.create({ name: "Story", month: "2027-03" });
  const path = "/monthly/" + e.id;
  const post = (body, suffix = "/prompts") => api("post", path + suffix, body);
  const input = { mode: "AI", baseVersion: 1 };
  await post(input).expect(400);
  const configuration = prepare(spec(story), sample, {
    approve: true,
  }).configuration;
  const a = await Analysis.create({
    eventId: e.id,
    approved: true,
    version: 1,
    configuration,
  });
  await e
    .set({
      requirements: configuration.requirements,
      approved: true,
      approvedVersion: 1,
      analysisVersion: 1,
    })
    .save();
  const c = contextFor(e, a);
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("", { status: 503 }),
  );
  const failed = await post(input).expect(400);
  assert.match(failed.body.error, /503/);
  assert.equal(await Prompt.countDocuments(), 0);
  const local = (await post({ ...input, mode: "LOCAL" }).expect(200)).body;
  assert.equal(local.approved, false);
  const start = Promise.withResolvers(),
    finish = Promise.withResolvers();
  globalThis.fetch.mock.mockImplementation(async () => {
    start.resolve();
    await finish.promise;
    return answer(valid(c));
  });
  const generating = post(input)
    .expect(200)
    .then((r) => r.body);
  await start.promise;
  try {
    await post(input).expect(409);
  } finally {
    finish.resolve();
  }
  const ai = await generating;
  assert.equal(ai.version, 2);
  const approve = (p) => post({}, "/prompts/" + p._id + "/approve");
  const edit = (text) =>
    post({ ...input, mode: "MANUAL", text, parent: ai._id });
  const bad = (await edit("Oops").expect(200)).body;
  assert.equal(bad.status, "VALIDATION_FAILED");
  await approve(bad).expect(400);
  const p = (await edit(ai.text + "\nAsk before continuing.").expect(200)).body;
  assert.equal(p.history.length, 1);
  const session = () =>
    post(
      {
        promptId: p._id,
        direction: "Coastal",
        context: { goals: "Original story" },
      },
      "/sessions",
    );
  await session().expect(400);
  await approve(p).expect(200);
  const s = (await session().expect(200)).body;
  assert.equal(s.context.goals, "Original story");
  assert.equal((await Prompt.findById(p._id)).text, p.text);
  await restart();
  assert.equal((await Prompt.findById(p._id)).approved, true);
  await Event.updateOne({ _id: e.id }, { approvedVersion: 2 });
  await session().expect(400);
  await post(input).expect(400);
});
