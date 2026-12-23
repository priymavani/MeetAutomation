import { z } from "zod";
import { Event, Analysis, Prompt } from "./models.js";
import { id } from "./domain.js";
import { problem } from "./files.js";
import { endpoint, model } from "./ai.js";
import { contextFor, compose, validatePrompt } from "./prompt-generator.js";
import { digest } from "./analysis.js";

export function current(e, p) {
  return (
    !e.stale &&
    e.approved &&
    p.status !== "OUTDATED" &&
    (!p.analysisVersion || p.analysisVersion === e.approvedVersion)
  );
}
export const promptInput = z.strictObject({
  mode: z.enum(["AI", "LOCAL", "MANUAL"]),
  baseVersion: z.int().positive(),
  parent: id.optional(),
  text: z.string().trim().min(1).max(64000).optional(),
});
export const sessionContext = z.strictObject({
  goals: z.string().max(500).optional(),
  visual: z.string().max(500).optional(),
  musical: z.string().max(500).optional(),
  additional: z.string().max(500).optional(),
});
async function source(e) {
  const version = await Analysis.findOne({
    eventId: e.id,
    version: e.approvedVersion,
    approved: true,
  });
  if (
    !version ||
    (version.configuration.requirements.artifacts?.length &&
      digest(e.requirements) !== digest(version.configuration.requirements))
  )
    problem("Review and approve the current requirements.");
  return contextFor(e, version);
}
async function check(e, c) {
  const latest = await Event.findById(e.id);
  if (
    !latest ||
    latest.stale ||
    !latest.approved ||
    latest.approvedVersion !== c.version ||
    latest.instructions !== e.instructions ||
    digest(latest.requirements) !== digest(e.requirements)
  )
    problem("Requirements changed. Refresh and regenerate.");
}
export async function createPrompt(e, body, progress) {
  const input = promptInput.parse(body);
  progress("Preparing requirement context");
  const c = await source(e);
  if (input.baseVersion !== c.version)
    problem("Analysis changed. Refresh before generating.");
  let result,
    history = [];
  if (input.mode === "MANUAL") {
    const parent = await Prompt.findOne({
      eventId: e.id,
      _id: id.parse(input.parent),
    });
    if (!parent || !current(e, parent) || !input.text)
      problem("Choose a current version and enter prompt text.");
    result = {
      ...validatePrompt(c, input.text),
      title: parent.title || e.name,
      warnings: [],
    };
    history = [
      ...parent.history,
      {
        version: parent.version,
        checksum: digest(parent.text),
        editedAt: new Date(),
      },
    ];
  } else {
    progress("Generating master prompt");
    result = await compose(c, input.mode);
  }
  progress("Validating requirement coverage");
  const checked = validatePrompt(c, result.text);
  await check(e, c);
  progress("Saving prompt version");
  const last = await Prompt.findOne({ eventId: e.id }).sort({ version: -1 });
  const record = { ...result, ...checked, validationErrors: checked.errors };
  delete record.errors;
  return Prompt.create({
    ...record,
    history,
    version: (last?.version || 0) + 1,
    eventId: e.id,
    analysisVersion: c.version,
    checksum: c.checksum,
    mode: input.mode,
    approved: false,
    status: checked.errors.length ? "VALIDATION_FAILED" : "REVIEW_REQUIRED",
    generatedAt: new Date(),
    provider: input.mode === "AI" ? endpoint() : "Local",
    model: input.mode === "AI" ? model() : undefined,
  });
}
export async function approvePrompt(e, p) {
  const c = await source(e);
  if (!current(e, p) || p.checksum !== c.checksum)
    problem("Outdated prompt. Generate a new version.");
  const report = validatePrompt(c, p.text);
  if (report.errors.length) problem(report.errors[0]);
  await check(e, c);
  if (!p.approved)
    await p
      .set({
        coverage: report.coverage,
        sections: report.sections,
        validationErrors: [],
        status: "APPROVED",
        approved: true,
        approvedAt: new Date(),
      })
      .save();
  return p;
}
