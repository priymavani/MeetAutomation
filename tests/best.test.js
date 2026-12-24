import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { unzipSync } from "fflate";
import { fixture } from "./mock.js";
import { nominateFixture, scoreFixture, mapFixture } from "./event-fixture.js";
import { Account } from "../backend/models.js";
import {
  Decision,
  Member,
  Snapshot,
  Session,
  Entry,
} from "../backend/monthly/models.js";
import { grade, rubric, evaluateAI } from "../backend/monthly/jury.js";
test("Rubric normalization, bounded scores, evidence references and anonymous AI", async () => {
  const rule = {
    version: 1,
    criteria: [
      {
        id: "story",
        description: "Narrative",
        weight: 75,
        mandatory: true,
        minimum: 9,
      },
      {
        id: "style",
        weight: 25,
        description: "Style",
        mandatory: false,
        minimum: 0,
      },
    ],
    pre: false,
    feedback: false,
    attendance: false,
    approve: true,
    proof: [],
  };
  rubric.parse(rule);
  assert.throws(() =>
    rubric.parse({ ...rule, criteria: rule.criteria.slice(1) }),
  );
  const score = {
    entryId: "test",
    rubricVersion: 1,
    criteria: rule.criteria.map((x, i) => ({
      criterionId: x.id,
      score: i ? 4 : 8,
      maxScore: 10,
      reason: "Blue bird",
      evidenceReferences: ["E0"],
    })),
    confidence: "HIGH",
  };
  const refs = { E0: { text: "Blue bird" } };
  assert.equal(grade(score, rule, "test", refs).total, 70);
  assert.throws(() => grade(score, rule, "test", {}));
  for (const patch of [
    { criterionId: "extra" },
    { score: 11 },
    { reason: "Fake quote" },
  ])
    assert.throws(() =>
      grade(
        {
          ...score,
          criteria: [{ ...score.criteria[0], ...patch }, score.criteria[1]],
        },
        rule,
        "test",
        refs,
        true,
      ),
    );
  const entry = {
    name: "Alex",
    email: "alex@example.org",
    entryId: "test",
    snapshotId: "123",
    artifacts: [
      {
        requirementId: "art",
        value: { text: "Blue bird Alex alex@example.org" },
      },
    ],
  };
  const result = await evaluateAI(
    { theme: "Draw" },
    rule,
    entry,
    async (_, data) => {
      assert.doesNotMatch(JSON.stringify(data), /alex|example.org/i);
      return JSON.stringify({ ...score, entryId: data.entryId });
    },
  );
  assert.deepEqual(result.unmet, ["Narrative"]);
});
export async function photo(
  api,
  f,
  name = "day.png",
  bytes = createCanvas(15, 12).toBuffer("image/png"),
) {
  const { seq } = await f.get();
  return api(
    "post",
    f.base +
      "/best/upload?" +
      new URLSearchParams({
        category: "Photograph",
        description: "Opening session",
        name,
        seq,
      }),
    bytes,
  ).set("Content-Type", "application/octet-stream");
}
for (const story of [false, true])
  test(
    "Nomination workflow, review and restart · " +
      (story ? "storytelling" : "December"),
    async (t) => {
      const dir = await mkdtemp(join(tmpdir(), "best-"));
      process.env.MONTHLY_STORAGE = dir;
      t.after(() => rm(dir, { recursive: true, force: true }));
      const { api, register, state, restart } = await fixture(t),
        f = await nominateFixture(api, story);
      const { cmd, get, e, fields } = f;
      const x = await get();
      assert.equal(
        x.list.filter((a) => a.eligible).length,
        2,
        JSON.stringify(x.list.map((a) => a.reasons)),
      );
      await cmd(
        "selection",
        { action: "select", entryId: x.list[0].entryId, reason: "Test" },
        400,
      );
      await cmd("rubric", {
        ...x.rule,
        attendance: true,
        approve: true,
        confirmed: true,
      });
      assert.ok((await get()).list.every((x) => !x.eligible));
      await cmd("rubric", { ...x.rule, approve: true, confirmed: true });
      await scoreFixture(f);
      await cmd(
        "link",
        { url: "http://127.0.0.1", category: "Report", description: "Invalid" },
        400,
      );
      if (story)
        await cmd("link", {
          url: "https://example.org/report",
          category: "Report",
          description: "Event summary",
        });
      else {
        assert.equal((await photo(api, f, "../x.png")).status, 400);
        assert.equal(
          (await photo(api, f, "x.png", Buffer.from("bad contents"))).status,
          400,
        );
        assert.equal((await photo(api, f)).status, 200);
        assert.equal((await photo(api, f)).status, 400);
      }
      const proof = (await get()).proofs[0];
      await cmd("proof", {
        proofId: proof._id,
        action: "verify",
        confirmed: true,
      });
      const client = await register({ forms: true });
      const account = await Account.create({
        browserId: (await state()).browsers[0]._id,
        email: "host@example.org",
        displayName: "Organizer",
        isActive: true,
        loginStatus: "LOGGED_IN",
      });
      const structure = {
        title: "Nominate",
        questions: fields.map((f) => ({
          question: f.question,
          type: f.type,
          required: f.required,
        })),
      };
      client.on("formWorkspace", (job, ack) =>
        ack({
          ref: job.ref,
          email: job.email,
          structure,
          count: job.fields?.length || 0,
          manual: [],
        }),
      );
      await cmd("account", { accountId: account.id, confirmed: true });
      await cmd("form-config", {
        title: "Nominate",
        url: "https://docs.google.com/forms/d/e/mock/viewform",
        account: "Organizer",
      });
      await cmd("form-inspect", { accountId: account.id });
      await mapFixture(api, f);
      const draft = (action, b = {}, status) =>
        cmd("draft", { action, ...b }, status);
      await draft("generate");
      await draft("generate");
      assert.equal((await get()).versions.length, 1);
      if (story) {
        await draft("approve", { confirmed: true }, 400);
        await cmd("answers", {
          confirmed: true,
          values: {
            opinion: { value: "Clear presentation", state: "CONFIRMED" },
          },
        });
        await draft("generate");
      }
      const view = await get();
      assert.equal(
        view.rows.filter((x) => x.error).length,
        0,
        JSON.stringify(view.rows.map((x) => x.error)),
      );
      await draft("approve", { confirmed: true });
      await draft("prepare", { accountId: x.list[0].memberId }, 400);
      await draft("prepare", { accountId: account.id });
      const ready = await get();
      assert.equal(ready.submitted, false);
      assert.equal(
        ready.status,
        story ? "READY_FOR_FINAL_REVIEW" : "MANUAL_ACTION_REQUIRED",
      );
      await cmd("package", { details: true }, 400);
      const sensitive = await api("post", f.base + "/best/package", {
        seq: ready.seq,
        details: true,
        confirmed: true,
      })
        .expect(200)
        .buffer(true)
        .parse((res, cb) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => cb(null, Buffer.concat(chunks)));
        });
      if (!story)
        assert.ok(
          Object.keys(unzipSync(sensitive.body)).some((k) =>
            k.startsWith("event-evidence/"),
          ),
        );
      await draft("submit", { confirmed: true, receipt: "Premature" }, 400);
      const zip = (
        await api("post", f.base + "/best/package", {
          seq: ready.seq,
          details: false,
        })
          .expect(200)
          .buffer(true)
          .parse((res, cb) => {
            const parts = [];
            res.on("data", (c) => parts.push(c));
            res.on("end", () => cb(null, Buffer.concat(parts)));
          })
      ).body;
      assert.doesNotMatch(
        Buffer.from(unzipSync(zip)["nomination-answers.json"]).toString(),
        /Ada|Lin Park|example.org/,
      );
      if (story) {
        await draft("review", { confirmed: true });
        await draft("submit", {
          confirmed: true,
          receipt: "Synthetic test receipt",
        });
        await restart();
        assert.equal((await get()).submitted, true);
      } else {
        await Decision.create({
          eventId: e.id,
          action: "flow",
          version: ready.seq + 1,
          payload: { state: "PREPARING", draft: 1 },
        });
        await restart();
        assert.equal((await get()).status, "MANUAL_ACTION_REQUIRED");
        await draft("restore", { version: 1, confirmed: true });
        await cmd("selection", {
          action: "select",
          entryId: x.list[1].entryId,
          reason: "Second review",
        });
        assert.equal((await get()).status, "STALE");
        await cmd("selection", { action: "confirm", confirmed: true });
        assert.ok(!(await get()).mapping);
        await Member.updateOne({ _id: x.list[1].memberId }, { consent: false });
        assert.ok(!(await get()).winner);
        assert.equal(await Snapshot.countDocuments({ eventId: e.id }), 2);
      }
    },
  );
test("Demonstrations and foreign event evidence are excluded", async (t) => {
  const { api } = await fixture(t),
    one = await nominateFixture(api, true, true),
    two = await nominateFixture(api, false, true);
  await Entry.create({ eventId: one.e.id, kind: "DEMONSTRATION" });
  assert.equal((await one.get()).list[0].eligible, false);
  await one.cmd("link", {
    url: "https://example.org/report",
    category: "Report",
    description: "Session",
  });
  await two.cmd(
    "proof",
    {
      action: "verify",
      confirmed: true,
      proofId: (await one.get()).proofs[0]._id,
    },
    400,
  );
});

test("Rubric and evidence changes invalidate dependent nominations and stale writes", async (t) => {
  const { api } = await fixture(t),
    f = await nominateFixture(api, true);
  const { cmd, get, base } = f;
  await scoreFixture(f);
  const initial = await get();
  await cmd("link", {
    category: "Report",
    description: "Report",
    url: "https://example.org/summary",
  });
  await api("post", base + "/best/selection", {
    seq: initial.seq,
    action: "withdraw",
    confirmed: true,
  }).expect(400);
  await cmd("proof", {
    action: "verify",
    proofId: (await get()).proofs[0]._id,
    confirmed: true,
  });
  await mapFixture(api, f);
  await cmd("draft", { action: "generate" });
  const before = await get();
  assert.equal(before.rows.find((x) => x.id === "count").value, "1");
  await cmd("proof", { action: "archive", proofId: before.proofs[0]._id });
  assert.equal((await get()).status, "STALE");
  await cmd("proof", {
    action: "restore",
    proofId: (await get()).proofs[0]._id,
  });
  assert.equal((await get()).proofs[0].verified, false);
  await cmd("rubric", {
    ...initial.rule,
    approve: true,
    confirmed: true,
    feedback: true,
  });
  const updated = await get();
  assert.ok(
    !updated.winner && updated.list.every((a) => !a.eligible && !a.score),
  );
  assert.ok(updated.list[0].reasons.includes("Missing feedback confirmation"));
  await Session.updateOne(
    { _id: initial.list[0].sessionId },
    { $set: { "verification.status": "STALE" } },
  );
  assert.ok(
    (await get()).list[0].reasons.includes("Outdated response snapshot"),
  );
});
test("Judging preserves score history, revokes confirmation and offers a manual fallback without a key", async (t) => {
  const { api } = await fixture(t),
    f = await nominateFixture(api, false);
  await scoreFixture(f);
  const { list, rule } = await f.get(),
    x = list[0];
  const old = process.env.MONTHLY_AI_KEY;
  delete process.env.MONTHLY_AI_KEY;
  try {
    await f.cmd(
      "evaluate",
      { mode: "AI", ids: [x.entryId], confirmed: true },
      400,
    );
  } finally {
    if (old) process.env.MONTHLY_AI_KEY = old;
  }
  await f.cmd("evaluate", {
    mode: "MANUAL",
    ids: [x.entryId],
    evaluation: {
      entryId: x.entryId,
      rubricVersion: rule.version,
      criteria: x.score.criteria,
      confidence: "LOW",
    },
  });
  const result = await f.get();
  assert.equal(
    result.history.filter(
      (h) => h.action === "evaluation" && h.entryId === x.entryId,
    ).length,
    2,
  );
  assert.equal(result.current, false);
  await f.cmd("selection", { action: "withdraw", confirmed: true });
  assert.equal((await f.get()).selection.state, "WITHDRAWN");
});
