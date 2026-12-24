import { readFile } from "node:fs/promises";
import * as db from "../backend/monthly/models.js";
export const field = (id, question, type, source, extra = {}) => ({
  id,
  question,
  type,
  source,
  required: true,
  options: [],
  ...extra,
});
export async function setup(story = false) {
  const spec = JSON.parse(
    await readFile(
      "fixtures/monthly/" +
        (story ? "storytelling" : "december-analysis") +
        ".json",
    ),
  );
  const creative = { ...spec.artifacts[0], id: "creative", required: true };
  const requirements = { theme: spec.theme, artifacts: [creative] };
  const e = await db.Event.create({
    name: spec.theme,
    month: story ? "2027-01" : "2026-12",
    requirements,
    approved: true,
    approvedVersion: 1,
    analysisVersion: 1,
  });
  const name = field("student", "Full name", "text", "PARTICIPANT_PROFILE", {
    mapping: "name",
  });
  const pre = story
    ? [
        field("school", "College", "text", "PARTICIPANT_PROFILE", {
          mapping: "college",
        }),
        name,
      ]
    : [name];
  const rating = field(
    "opinion",
    "Your rating",
    "rating",
    "PARTICIPANT_CONFIRMED_FEEDBACK",
    { rules: { min: 1, max: 5 } },
  );
  const proof = field("work", creative.title, "text", "CREATIVE_ARTIFACT", {
    artifactId: "creative",
  });
  const feedback = story
    ? [
        rating,
        proof,
        field("why", "Why?", "paragraph", "PARTICIPANT_CONFIRMED_FEEDBACK", {
          rules: { when: { field: "opinion", equals: "1" } },
        }),
      ]
    : [proof, rating];
  for (const [kind, fields] of Object.entries({ pre, feedback }))
    await db.Schema.create({
      eventId: e.id,
      approved: true,
      kind,
      version: 1,
      fields,
    });
  await db.Analysis.create({
    eventId: e.id,
    approved: true,
    version: 1,
    configuration: { requirements, forms: { pre, feedback } },
  });
  return { e, base: "/monthly/" + e.id };
}

export async function nominateFixture(api, story = false, empty = false) {
  const { base, e } = await setup(story);
  const send = (url, b) => api("post", base + url, b);
  const question = field(
    "student",
    "Full name",
    "text",
    "PARTICIPANT_PROFILE",
    { mapping: "name" },
  );
  const proof = field(
    "work",
    "Creative work",
    "paragraph",
    "CREATIVE_ARTIFACT",
    { artifactId: "creative" },
  );
  const why = field(
    "why",
    "Reason for selection",
    "paragraph",
    "ADMINISTRATOR_INPUT",
  );
  const upload = field(
    "picture",
    "Photograph",
    "file",
    "ACTUAL_EVENT_EVIDENCE",
  );
  const count = field(
    "count",
    "Number of participants",
    "number",
    "ACTUAL_EVENT_EVIDENCE",
  );
  const feedback = field(
    "opinion",
    "Organizer experience",
    "paragraph",
    "ADMINISTRATOR_INPUT",
  );
  const fields = story
    ? [
        why,
        field("part", "Presentation", "section", "ADMINISTRATOR_INPUT", {
          required: false,
        }),
        count,
        proof,
        feedback,
      ]
    : [question, proof, why, upload];
  const criteria = story
    ? ["Narrative structure", "Use of language"]
    : ["Vision and clarity", "Originality"];
  e.requirements = {
    ...e.requirements,
    criteria,
    deliverables: [],
    nomination: [],
    tools: [],
    restrictions: [],
    participation: [],
    minimumEvidence: 1,
  };
  e.date = story ? "2027-01-24" : "2026-12-21";
  await e.save();
  await db.Run.create({
    eventId: e.id,
    status: "PREPARING_NOMINATION",
    stage: 0,
  });
  await db.Schema.create({
    eventId: e.id,
    kind: "nomination",
    version: 1,
    approved: true,
    fields,
  });
  const get = async () => (await api("get", base + "/best").expect(200)).body;
  const cmd = async (path, body = {}, status = 200) => {
    const x = await get();
    const res = await send("/best/" + path, {
      seq: x.seq,
      selection: x.selection?._id,
      ...body,
    });
    if (res.status !== status)
      throw Error(
        path + " " + res.status + " " + JSON.stringify(res.body).slice(0, 350),
      );
    return res.body;
  };
  const fixture = { base, e, get, cmd, fields };
  if (empty) return fixture;
  const prompt = await db.Prompt.create({
    eventId: e.id,
    version: 1,
    analysisVersion: 1,
    approved: true,
    text: "Master",
  });
  for (const [name, email] of [
    ["Ada Singh", "ada@example.org"],
    ["Lin Park", "lin@example.org"],
  ]) {
    const m = (
      await send("/participants", { email, name, consent: true }).expect(200)
    ).body;
    const s = (
      await send("/sessions", {
        direction: name === "Ada Singh" ? "The first step" : "Beyond campus",
        promptId: prompt.id,
        memberId: m._id,
        manual: true,
      }).expect(200)
    ).body;
    const value = story ? "Trail of light" : "Learning design";
    await send("/sessions/" + s._id + "/artifacts/select", {
      requirementId: "creative",
      text: value + " · " + name.slice(0, 1),
    }).expect(200);
    const verify = (action, body = {}) =>
      send("/sessions/" + s._id + "/verification", { action, ...body });
    const row = (await verify("all").expect(200)).body.results[0];
    await verify("review", {
      requirementId: "creative",
      artifactId: row.artifactId,
      fingerprint: row.fingerprint,
      confirmed: true,
    }).expect(200);

    await verify("finalize").expect(200);
  }
  return fixture;
}
export async function scoreFixture(f) {
  const { cmd, get } = f;
  await cmd("rubric", {
    ...(await get()).rule,
    approve: true,
    confirmed: true,
  });
  const { list, rule } = await get();
  await cmd("attendance", {
    memberId: list[0].memberId,
    confirmed: true,
    reference: "Synthetic fixture observation",
  });
  for (const [i, x] of list.entries())
    await cmd("evaluate", {
      ids: [x.entryId],
      mode: "MANUAL",
      evaluation: {
        entryId: x.entryId,
        rubricVersion: rule.version,
        criteria: rule.criteria.map((c) => ({
          criterionId: c.id,
          score: 9 - i,
          maxScore: 10,
          reason: "The plan describes concrete steps.",
          evidenceReferences: ["creative"],
        })),
        strengths: ["Clear focus"],
        confidence: "HIGH",
      },
    });
  await cmd("selection", {
    action: "select",
    entryId: list[0].entryId,
    reason: "Clear progression from a goal to a practical first step.",
  });
  await cmd("selection", { action: "confirm", confirmed: true });
}
export async function mapFixture(api, f) {
  const x = (await api("get", f.base + "/best/mapping/nomination").expect(200))
    .body;
  await f.cmd("mapping", {
    schemaId: x.schema._id,
    fields: x.suggestions,
    approve: true,
    reviewed: true,
    baseVersion: x.latest?.version || 0,
    hash: x.hash,
  });
}
