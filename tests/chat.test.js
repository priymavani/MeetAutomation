import { fixture } from "./mock.js";
import test from "node:test";
import assert from "node:assert/strict";
import { Session } from "../backend/monthly/models.js";
test("Continue legacy Gemini sessions, restrict extraction and prepare participant feedback", async (t) => {
  const { api, restart, register, state: controllerState } = await fixture(t);
  const event = (
    await api("post", "/monthly", {
      name: "Creative sprint",
      month: "2027-01",
    }).expect(200)
  ).body;
  const base = "/monthly/" + event._id;
  const post = (p, b) => api("post", base + p, b);
  const state = async () => (await api("get", base).expect(200)).body;
  const f = {
    id: "plan",
    question: "Plan",
    source: "GENERATED_ARTIFACT",
    artifact: "Plan",
    type: "text",
    required: true,
    page: 1,
    document: "test",
    confidence: 1,
  };
  await post("/requirements", {
    requirements: {
      theme: "Test",
      objective: "Create a plan",
      tools: [],
      deliverables: ["Plan", "Image", "Chat link"],
      restrictions: [],
      criteria: [],
      participation: [],
      nomination: [],
      conflicts: [],
    },
    forms: {
      pre: [],
      feedback: [
        f,
        {
          ...f,
          id: "rating",
          question: "Rating",
          type: "rating",
          source: "PARTICIPANT_CONFIRMED_FEEDBACK",
        },
      ],
      nomination: [],
    },
  }).expect(200);
  const prompt = (await post("/prompts", { approved: true }).expect(200)).body;
  const member = (
    await post("/participants", {
      name: "Alice",
      email: "alice@example.org",
      consent: true,
    }).expect(200)
  ).body;
  const oldKey = process.env.MONTHLY_AI_KEY;
  process.env.MONTHLY_AI_KEY = "mock";
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    if (oldKey) process.env.MONTHLY_AI_KEY = oldKey;
    else delete process.env.MONTHLY_AI_KEY;
  });
  let messages;
  globalThis.fetch = async (url, opts) => {
    messages = JSON.parse(opts.body).messages;
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              reply: "Here is your plan",
              artifacts: [
                { title: "Plan", text: "Launch in May" },
                { title: "Image", text: "invented" },
                { title: "Chat link", text: "invented" },
              ],
            }),
          },
        },
      ],
    });
  };
  for (const memberId of ["", member._id]) {
    const s = (
      await post("/sessions", {
        memberId,
        promptId: prompt._id,
        direction: "Design",
      }).expect(200)
    ).body;
    const path = "/sessions/" + s._id;
    await Session.updateOne({ _id: s._id }, { output: "What is your goal?" });
    await post(path, {
      action: "reply",
      turn: 0,
      message: "Launch a project",
    }).expect((r) => assert.equal(r.status, 200, r.body.error));
    assert.equal(messages.at(-2).content, "What is your goal?");
    await post(path, { action: "reply", turn: 0, message: "duplicate" }).expect(
      400,
    );
    await restart();
    await post(path, { action: "remaining", turn: 3 }).expect(400);
    await post(path, { action: "reply", turn: 3, message: "Refine it" }).expect(
      200,
    );
    assert.equal(messages.at(-2).content, "Here is your plan");
    const d = await state();
    assert.equal(d.Artifact.filter((a) => a.sessionId === s._id).length, 1);
    if (!memberId) assert.equal(d.Response.length, 0);
    else {
      assert.equal(d.Response[0].answers.plan, "Launch in May");
      assert.deepEqual(d.Response[0].missing, ["Rating"]);
      assert.equal(d.Response[0].status, "DRAFT");
      const client = await register({ geminiWorkspace: true });
      const account = (
        await api("post", "/accounts", {
          browserId: (await controllerState()).browsers[0]._id,
          email: "alice@example.org",
          displayName: "Alice",
          isActive: true,
        }).expect(200)
      ).body;
      await post(path, { action: "account", accountId: account._id }).expect(
        200,
      );
      client.on("geminiWorkspace", (job, ack) =>
        ack({ turns: [{ role: "assistant", content: "Plan: Browser draft" }] }),
      );
      await post(path, {
        action: "shared",
        source: "https://example.org/invalid",
      }).expect(400);
      await post(path, {
        action: "shared",
        source: "https://share.gemini.google/demo",
      }).expect(200);
      assert.equal((await state()).Response[0].answers.plan, "Launch in May");
      assert.equal(
        (await state()).Session.find((x) => x._id === s._id).browserChat
          .fields[0].text,
        "Browser draft",
      );
    }
  }
});
