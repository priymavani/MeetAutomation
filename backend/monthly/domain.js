import { z } from "zod";
export const id = z.string().regex(/^[a-f0-9]{24}$/);
export const line = z.string().trim().min(1).max(500);
export const prose = z.string().trim().max(60000);
export const link = z.url({ protocol: /^https$/ }).max(2048);
export const optionalLink = z.union([link, z.literal("")]).default("");
export const kinds = ["pre", "feedback", "nomination"];
export const stages = [
  "CREATED",
  "ANALYZING_REQUIREMENTS",
  "REVIEWING_REQUIREMENTS",
  "GENERATING_MASTER_PROMPT",
  "PREPARING_DEMONSTRATIONS",
  "REGISTERING_PARTICIPANTS",
  "COLLECTING_ENTRIES",
  "PREPARING_FORMS",
  "VERIFYING_COMPLETION",
  "PREPARING_NOMINATION",
  "REVIEW_REQUIRED",
  "COMPLETED",
];
export const eventInput = z.strictObject({
  name: line,
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  date: z.union([z.iso.date(), z.literal("")]).default(""),
  description: prose.default(""),
  instructions: prose.default(""),
  meetUrl: optionalLink,
  preUrl: optionalLink,
  feedbackUrl: optionalLink,
  nominationUrl: optionalLink,
  meetingId: id.optional(),
});
export const fieldTypes = [
  "text",
  "paragraph",
  "email",
  "phone",
  "url",
  "dropdown",
  "radio",
  "checkbox",
  "rating",
  "scale",
  "grid",
  "file",
  "date",
  "number",
  "section",
  "time",
];
export const sources = [
  "PARTICIPANT_PROFILE",
  "AMBASSADOR_PROFILE",
  "EVENT_CONFIGURATION",
  "PARTICIPANT_ENTRY",
  "GENERATED_ARTIFACT",
  "CREATIVE_ARTIFACT",
  "PARTICIPANT_CONFIRMED_FEEDBACK",
  "ACTUAL_EVENT_EVIDENCE",
  "ADMINISTRATOR_INPUT",
  "MANUAL_REVIEW",
];
const stable = z
  .string()
  .regex(/^[A-Za-z][\w-]{0,63}$/)
  .refine((k) => !(k in Object.prototype));
const score = z.number().min(0).max(1);
const review = z.enum(["PENDING", "REVIEW_REQUIRED", "APPROVED"]);
const list = z.array(line).max(120);
export const types = [
  "TEXT",
  "PROMPT",
  "PROMPT_LIST",
  "CHAT_LINK",
  "DOCUMENT",
  "DOCUMENT_LINK",
  "IMAGE",
  "IMAGE_GENERATION_LINK",
  "AUDIO",
  "AUDIO_GENERATION_LINK",
  "VIDEO",
  "VIDEO_GENERATION_LINK",
  "PRESENTATION",
  "PRESENTATION_SCRIPT",
  "PDF",
  "FILE",
  "PARTICIPANT_REFLECTION",
  "OTHER",
];
const limit = z.int().nonnegative();
export const validation = z
  .strictObject({
    minLength: limit.optional(),
    maxLength: limit.optional(),
    minItems: limit.optional(),
    minWords: limit.optional(),
    maxWords: limit.optional(),
    minWidth: limit.optional(),
    maxWidth: limit.optional(),
    minHeight: limit.optional(),
    maxHeight: limit.optional(),
    sections: list.optional(),
    maxItems: limit.optional(),
    mimeTypes: z
      .array(z.string().regex(/^[\w.+-]+\/[\w.+*-]+$/))
      .max(50)
      .optional(),
    minDuration: z.number().nonnegative().optional(),
    maxDuration: z.number().nonnegative().optional(),
    domain: z
      .string()
      .max(253)
      .regex(/^[\w-]+(?:\.[\w-]+)+$/)
      .optional(),
    fileUpload: z.boolean().optional(),
    shareableLink: z.boolean().optional(),
    formatting: list.optional(),
    notes: list.optional(),
    maxBytes: limit.optional(),
  })
  .refine(
    (v) =>
      ["Length", "Items", "Duration", "Words", "Width", "Height"].every(
        (k) => !(v["min" + k] > v["max" + k]),
      ),
    "Reversed validation limits",
  );
const ref = z.strictObject({ document: line, page: z.int().positive() });
export const artifactRequirement = z.strictObject({
  id: stable,
  title: line.max(200),
  description: prose.min(1),
  type: z.enum(types),
  required: z.boolean(),
  tool: z.string().max(200),
  fields: z.array(stable).max(540).default([]),
  ...ref.shape,
  validation,
  capture: line,
  ownership: line,
  review: review.default("PENDING"),
});
export const modernTypes = [
  "SHORT_TEXT",
  "PARAGRAPH",
  "EMAIL",
  "PHONE",
  "URL",
  "DROPDOWN",
  "RADIO",
  "CHECKBOX",
  "RATING",
  "LINEAR_SCALE",
  "MULTIPLE_CHOICE_GRID",
  "FILE_UPLOAD",
  "DATE",
  "NUMBER",
  "SECTION",
  "TIME",
  "CHECKBOX_GRID",
];
export const field = z.strictObject({
  id: stable,
  description: prose.default(""),
  section: prose.default(""),
  artifactId: stable.nullish(),
  fieldType: z.enum(modernTypes).optional(),
  validation: validation.default({}),
  uncertain: z.boolean().default(false),
  question: prose.min(1),
  type: z.enum([...fieldTypes, ...modernTypes]),
  required: z.boolean(),
  options: z.array(line).max(150).default([]),
  source: z.enum(sources),
  mapping: z.string().max(80).default(""),
  artifact: z.string().max(200).default(""),
  document: z.string().max(150),
  page: z.int().positive(),
  confidence: z.number().min(0).max(1),
  rules: z
    .strictObject({
      columns: list.optional(),
      min: z.number().optional(),
      max: z.number().optional(),
      rows: z.array(line).optional(),
      when: z.object({ field: line, equals: line }).optional(),
    })
    .default({}),
  review: review.default("PENDING"),
});
export const fields = z
  .array(field)
  .max(180)
  .refine(
    (a) => new Set(a.map((f) => f.id)).size === a.length,
    "Duplicate field IDs",
  );

export const requirements = z.strictObject({
  description: prose.default(""),
  activities: list.default([]),
  formatting: list.default([]),
  duration: list.default([]),
  submission: list.default([]),
  missing: list.default([]),
  confidence: score.default(0),
  references: z
    .array(ref.extend({ topic: line }))
    .max(500)
    .default([]),
  issues: z
    .array(
      z.strictObject({
        message: line,
        sources: z.array(ref).max(50),
        decision: prose.default(""),
      }),
    )
    .max(150)
    .default([]),
  artifacts: z.array(artifactRequirement).max(120).default([]),
  theme: line,
  objective: prose,
  tools: list,
  deliverables: list,
  restrictions: list,
  criteria: list,
  participation: list,
  nomination: list,
  minimumEvidence: z.int().min(1).max(100).default(1),
  conflicts: list,
});
export const analysis = z.strictObject({
  requirements,
  forms: z.strictObject({ pre: fields, feedback: fields, nomination: fields }),
});
export function master(req) {
  return [
    "Help me plan an original entry for " + req.theme + ".",
    req.objective,
    "Ask about my goals, context and constraints before drafting.",
    "Tools: " + req.tools.join(", "),
    "Produce: " + req.deliverables.join(", "),
    "Constraints: " + req.restrictions.join("; "),
    "Evaluation: " + req.criteria.join("; "),
    "Prepare a prompt for each required asset, then list each real file, actual session link, generation prompt and follow-up in an artifact checklist. Ask me to supply missing links and personally confirm my reflections, ratings and prior tool usage. Never invent evidence, assets or experience.",
  ].join("\n\n");
}
export function invalidFields(schema, answers) {
  return schema
    .filter((f) => {
      const v = answers[f.id];
      if (
        f.rules?.when &&
        answers[f.rules?.when.field] !== f.rules?.when.equals
      )
        return false;
      if (
        v === undefined ||
        v === null ||
        v === "" ||
        (Array.isArray(v) && !v.length)
      )
        return f.required && f.type !== "section";
      if (f.type === "section") return false;
      if (f.type === "url" || f.type === "file")
        return !link.safeParse(v).success;
      if (f.type === "email") return !z.email().safeParse(v).success;
      if (f.type === "date") return !z.iso.date().safeParse(v).success;
      if (f.type === "phone") return !/^[+\d][\d ()-]{5,22}$/.test(v);
      if (["number", "rating", "scale"].includes(f.type)) {
        const n = Number(v);
        return (
          !Number.isFinite(n) ||
          n < (f.rules?.min ?? -Infinity) ||
          n > (f.rules?.max ?? Infinity)
        );
      }
      if (f.type === "checkbox")
        return !Array.isArray(v) || v.some((x) => !f.options.includes(x));
      if (f.type === "grid")
        return (
          typeof v !== "object" ||
          (f.rules?.rows || []).some((row) => !f.options.includes(v[row]))
        );
      if (["radio", "dropdown"].includes(f.type)) return !f.options.includes(v);
      return typeof v !== "string";
    })
    .map((f) => f.question);
}
export function completeness(req, artifacts) {
  return req.deliverables.filter(
    (t) =>
      !artifacts.some(
        (a) => a.title === t && a.verified && (a.text || a.file || a.url),
      ),
  );
}
