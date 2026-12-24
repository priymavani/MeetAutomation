import { readFile } from "node:fs/promises";
import { roles, prepare } from "../backend/monthly/analysis.js";
import { contextFor } from "../backend/monthly/prompt-generator.js";
const load = async (name) =>
  JSON.parse(
    await readFile(
      new URL("../fixtures/monthly/" + name + ".json", import.meta.url),
    ),
  );
const december = await load("december-analysis"),
  story = await load("storytelling");
const sample = Object.keys(roles).map((role) => ({
  id: role,
  role,
  file: { name: role },
  pages: [{ page: 1, text: role }],
}));
function mockResult(spec, docs = sample) {
  const ref = (role) => ({
    document: docs.find((d) => d.role === role).id,
    page: 1,
  });
  const field = (
    id,
    question,
    role = "feedback",
    source = "PARTICIPANT_CONFIRMED_FEEDBACK",
  ) => ({
    id,
    question,
    type: "SHORT_TEXT",
    required: true,
    source,
    ...ref(role),
    confidence: 0.91,
  });
  const artifacts = spec.artifacts.map((a, i) => ({
    ...a,
    id: "item" + i,
    description: "Create " + a.title,
    required: true,
    ...ref("theme"),
    capture: "Manual",
    ownership: "Participant",
  }));
  return {
    requirements: {
      ...spec,
      feedback: undefined,
      description: spec.theme,
      objective: "Produce original creative work",
      tools: [...new Set(artifacts.map((a) => a.tool))],
      deliverables: [],
      restrictions: [],
      criteria: [],
      nomination: [],
      conflicts: [],
      confidence: 0.94,
      references: [{ topic: "Brief", ...ref("theme") }],
      artifacts,
    },
    forms: {
      pre: [field("name", "Full name", "pre", "PARTICIPANT_PROFILE")],
      feedback: [
        ...artifacts.map((a, i) => ({
          ...field(
            "field" + i,
            a.title,
            "feedback",
            a.type === "PARTICIPANT_REFLECTION"
              ? "PARTICIPANT_CONFIRMED_FEEDBACK"
              : "CREATIVE_ARTIFACT",
          ),
          artifactId: a.id,
        })),
        ...spec.feedback.map((q, i) => field("subjective" + i, q)),
      ],
      nomination: [
        {
          ...field(
            "winner",
            "Winning entry",
            "nomination",
            "CREATIVE_ARTIFACT",
          ),
          artifactId: "item0",
        },
        field(
          "proof",
          "Event recording",
          "nomination",
          "ACTUAL_EVENT_EVIDENCE",
        ),
      ],
    },
  };
}
const spec = (...args) => JSON.parse(JSON.stringify(mockResult(...args)));
export function sampleContext(dec = false) {
  const v = prepare(spec(dec ? december : story), sample, {
    approve: true,
  }).configuration;
  return contextFor(
    {
      id: "a".repeat(24),
      name: v.requirements.theme,
      approvedVersion: 1,
      approved: true,
    },
    { eventId: "a".repeat(24), version: 1, approved: true, configuration: v },
  );
}
export { spec, story, december, sample };
