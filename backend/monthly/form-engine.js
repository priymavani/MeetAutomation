import { z } from "zod";
import { fieldTypes, modernTypes } from "./domain.js";
import { problem } from "./files.js";
import { suggestKey, safeKey } from "./roster.js";
import { classify, digest } from "./analysis.js";
import { evidenceURL } from "./evidence-links.js";
export const kind = z.enum(["pre", "feedback"]);
export const formURL = z
  .string()
  .max(2048)
  .regex(
    /^https:\/\/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[\w-]+\/viewform\/?(?:\?[^#\s]*)?$/,
  )
  .transform((x) =>
    x
      .split("?")[0]
      .replace(/\/$/, "")
      .replace(/\/forms\/u\/\d+\//, "/forms/"),
  );
const key = z.string().min(1).max(80);
const value = z.union([
  z.string().max(60000),
  z.number(),
  z.boolean(),
  z.array(z.string().max(2000)).max(150),
  z.record(
    safeKey,
    z.union([z.string().max(2000), z.array(z.string().max(2000)).max(150)]),
  ),
]);
export const answer = z.object({
  state: z.enum(["PROVIDED", "CONFIRMED", "MISSING", "NOT_APPLICABLE"]),
  value: value.optional(),
  origin: z
    .enum(["PARTICIPANT", "IMPORTED", "TRANSCRIBED"])
    .default("PARTICIPANT"),
});
export const liveSchema = z.object({
  title: z.string().max(500),
  sections: z.array(z.string().max(500)).max(100).default([]),
  next: z.boolean().default(false),
  questions: z
    .array(
      z.object({
        question: z.string().min(1).max(2000),
        type: z.string().max(60),
        required: z.boolean(),
        options: z.array(z.string().max(1000)).max(150).default([]),
        entry: z
          .string()
          .regex(/^(?:entry\.\d+)?$/)
          .default(""),
        constraints: z.string().max(1000).default(""),
        section: z.string().max(500).default(""),
      }),
    )
    .max(180),
});
export const mapping = z.object({
  formFieldId: key,
  sourceType: z.enum([
    "PROFILE",
    "AMBASSADOR",
    "EVENT",
    "THEME",
    "ARTIFACT",
    "CONVERSATION",
    "ANSWER",
    "CONSTANT",
    "UNMAPPED",
  ]),
  sourcePath: z.string().max(2000).default(""),
  liveIndex: z.int().min(-1).max(179).default(-1),
  confidence: z.number().min(0).max(1).default(0),
});
export const typeOf = (f) =>
  f.fieldType === "CHECKBOX_GRID" || f.type === "CHECKBOX_GRID"
    ? "checkbox_grid"
    : fieldTypes[modernTypes.indexOf(f.fieldType || f.type)] || f.type;
const norm = (x) => String(x).toLowerCase().replace(/\s+/g, " ").trim();
const creative = (f) =>
  !!f.artifactId ||
  ["GENERATED_ARTIFACT", "CREATIVE_ARTIFACT"].includes(f.source);
export const personal = (f) =>
  ["PARTICIPANT_CONFIRMED_FEEDBACK", "ACTUAL_EVENT_EVIDENCE"].includes(
    f.source,
  ) ||
  ["rating", "scale"].includes(typeOf(f)) ||
  classify(f.question) === "PARTICIPANT_CONFIRMED_FEEDBACK" ||
  /attend|satisfaction|opinion|learning outcome|intend|how did|previous|before the event|experience|personal reflection/i.test(
    f.question,
  );
export function suggest(f, live, reqs = []) {
  const source = f.source || classify(f.question),
    k = suggestKey(f.question || "");
  let sourceType = "ANSWER",
    sourcePath = f.id;
  if (!personal(f)) {
    if (creative(f)) {
      sourceType = "ARTIFACT";
      sourcePath =
        f.artifactId ||
        reqs.find((a) => a.title === f.artifact || a.fields?.includes(f.id))
          ?.id ||
        "";
    } else if (
      source === "AMBASSADOR_PROFILE" ||
      /^(ambassadorName|ambassadorEmail|gid)$/.test(k)
    ) {
      sourceType = "AMBASSADOR";
      sourcePath = f.mapping || k;
    } else if (source === "EVENT_CONFIGURATION") {
      sourceType = /theme/i.test(f.question) ? "THEME" : "EVENT";
      sourcePath = f.mapping || (/date/i.test(f.question) ? "date" : "name");
    } else if (
      source === "PARTICIPANT_PROFILE" ||
      [
        "email",
        "name",
        "phone",
        "college",
        "department",
        "year",
        "city",
        "state",
        "campus",
      ].includes(k)
    ) {
      sourceType = "PROFILE";
      sourcePath = f.mapping || k;
    } else if (source === "MANUAL_REVIEW") sourceType = "UNMAPPED";
  }
  const matches = (live?.questions || [])
    .map((q, i) => (norm(q.question) === norm(f.question) ? i : -1))
    .filter((i) => i >= 0);
  return {
    formFieldId: f.id,
    sourceType,
    sourcePath,
    confidence:
      sourceType === "UNMAPPED" ? 0 : f.artifactId || f.mapping ? 1 : 0.7,
    liveIndex: matches.length === 1 ? matches[0] : -1,
  };
}
export function compare(fields, maps, live, reqs = [], kind) {
  const errors = [],
    used = new Set(),
    diff = [];
  for (const f of fields) {
    if (typeOf(f) === "section") continue;
    const rows = maps.filter((x) => x.formFieldId === f.id),
      m = rows[0],
      title = f.question;
    if (rows.length !== 1) {
      errors.push("Missing or duplicate mapping for " + title);
      continue;
    }
    const { sourceType: t, sourcePath: p, liveIndex: i } = m;
    if (
      f.source === "PARTICIPANT_PROFILE" &&
      ["name", "fullName", "phone", "email", "mobile"].includes(
        f.mapping || suggestKey(title),
      ) &&
      !["PROFILE", "ANSWER", "UNMAPPED"].includes(t)
    )
      errors.push("Use participant contact details for " + title);
    const nomination = kind === "nomination";
    if (
      nomination &&
      f.source === "ACTUAL_EVENT_EVIDENCE" &&
      !["EVENT_PROOF", "COUNT"].includes(t)
    )
      errors.push("Use verified event evidence for " + title);
    if (
      nomination &&
      t === "COUNT" &&
      /attend|present at/i.test(title) &&
      p !== "attended"
    )
      errors.push("Attendance requires observed participation.");
    if (
      nomination &&
      f.source === "PARTICIPANT_CONFIRMED_FEEDBACK" &&
      !["ANSWER", "PARTICIPANT_ANSWER"].includes(t)
    )
      errors.push("Use a confirmed participant answer.");
    if (nomination && t === "CONSTANT")
      errors.push("Confirm manual answers for this selection.");
    if (
      personal(f) &&
      t !== "ANSWER" &&
      !(
        nomination &&
        (t === "PARTICIPANT_ANSWER" ||
          (f.source === "ACTUAL_EVENT_EVIDENCE" &&
            ["EVENT_PROOF", "COUNT"].includes(t)) ||
          (t === "COUNT" && /count|number|how many/i.test(title)))
      )
    )
      errors.push("Participant confirmation required for " + title);
    if (
      !personal(f) &&
      creative(f) &&
      !["ARTIFACT", "CONVERSATION"].includes(t)
    )
      errors.push("Verified evidence required for " + title);
    if (
      t === "ARTIFACT" &&
      (!reqs.some((x) => x.id === p && x.type !== "PARTICIPANT_REFLECTION") ||
        (f.artifactId && p !== f.artifactId))
    )
      errors.push("Select the approved artifact for " + title);
    if (
      t === "CONVERSATION" &&
      (!["title", "shareUrl", "url"].includes(p) ||
        (f.artifactId &&
          reqs.find((x) => x.id === f.artifactId)?.type !== "CHAT_LINK") ||
        (p === "url" && (f.validation?.shareableLink || f.artifactId)))
    )
      errors.push("Check conversation mapping for " + title);
    if (
      (t === "UNMAPPED" && f.required) ||
      (t === "CONSTANT" && !p.trim()) ||
      (["PROFILE", "AMBASSADOR", "EVENT"].includes(t) &&
        !safeKey.safeParse(p).success)
    )
      errors.push("Unmapped field " + title);
    if (live) {
      const q = live.questions[i];
      if (!q) {
        diff.push("Not matched · " + title);
        continue;
      }
      if (used.has(i)) errors.push("Conflicting live question · " + q.question);
      used.add(i);
      const compatible =
        q.type === typeOf(f) ||
        (q.type === "text" &&
          ["email", "url", "phone", "number"].includes(typeOf(f))) ||
        (q.type === "radio" && ["rating", "scale"].includes(typeOf(f)));
      if (
        !compatible ||
        q.required !== f.required ||
        norm(q.question) !== norm(title) ||
        digest(q.options) !== digest(f.options || []) ||
        q.constraints ||
        f.rules?.when ||
        q.section !== (f.section || "")
      )
        diff.push(
          "Check wording, type, options, section or validation · " + title,
        );
    }
  }
  live?.questions.forEach((q, i) => {
    if (!used.has(i)) diff.push("New or unmatched · " + q.question);
  });
  if (live?.next)
    diff.push("Further sections require manual navigation and branch review.");
  return { errors, diff };
}
const empty = (v) =>
  v == null ||
  (typeof v === "string" && !v.trim()) ||
  (Array.isArray(v) && !v.length);
export function validate(f, v) {
  const t = typeOf(f),
    rules = f.rules || {},
    opts = f.options || [],
    limits = f.validation || {};
  if (t === "section") return "";
  if (empty(v)) return f.required ? "Required answer missing" : "";
  if (t === "file")
    return v?.hash || (v?.manual && v?.name)
      ? ""
      : "Select the original file manually";
  if (t === "checkbox")
    return Array.isArray(v) &&
      v.every((x) => opts.includes(x)) &&
      new Set(v).size === v.length &&
      v.length >= (limits.minItems ?? 0) &&
      v.length <= (limits.maxItems ?? Infinity)
      ? ""
      : "Check selections";
  if (t === "grid" || t === "checkbox_grid") {
    const rows = rules.rows || [],
      cols = rules.columns?.length ? rules.columns : opts;
    return rows.length &&
      typeof v === "object" &&
      Object.keys(v).every((k) => rows.includes(k)) &&
      rows.every((k) =>
        t === "grid"
          ? cols.includes(v[k])
          : Array.isArray(v[k]) &&
            v[k].length &&
            v[k].every((x) => cols.includes(x)),
      )
      ? ""
      : "Check grid rows and columns";
  }
  if (!["string", "number"].includes(typeof v)) return "Unexpected answer type";
  if (["number", "scale", "rating"].includes(t))
    return Number.isFinite(Number(v)) &&
      +v >= (rules.min ?? -Infinity) &&
      +v <= (rules.max ?? Infinity) &&
      (t === "number" || Number.isInteger(+v))
      ? ""
      : "Check numeric range";
  if (["dropdown", "radio"].includes(t) && !opts.includes(v))
    return "Choose an available option";
  if (t === "email" && !z.email().safeParse(v).success) return "Invalid email";
  if (
    t === "phone" &&
    (!/^\+?[\d ()-]+$/.test(v) ||
      !/^\d{7,15}$/.test(String(v).replace(/\D/g, "")))
  )
    return "Invalid phone";
  if (
    (t === "date" && !z.iso.date().safeParse(v).success) ||
    (t === "time" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v))
  )
    return "Check date or time";
  if (
    t === "url" &&
    (!evidenceURL(v) ||
      (limits.domain && new URL(v).hostname !== limits.domain) ||
      (limits.shareableLink &&
        evidenceURL(v).category === "PRIVATE_GEMINI_CHAT"))
  )
    return "Check permanent HTTPS link";
  if (
    String(v).length < (limits.minLength ?? 0) ||
    String(v).length > (limits.maxLength ?? Infinity)
  )
    return "Check length";
  return fieldTypes.includes(t) ? "" : "Unsupported question type";
}
export function buildRows(
  fields,
  maps,
  m,
  e,
  snapshot,
  ambassador,
  kind,
  resolve,
) {
  const profile = m.profile || {},
    defaults = e.defaults || {},
    answers = m.provided?.[kind] || {};
  const rows = fields.map((f) => {
    const map = maps.find((x) => x.formFieldId === f.id) || {},
      t = map.sourceType,
      k = map.sourcePath;
    let v,
      source = t,
      proof,
      err = "";
    if (
      resolve &&
      [
        "EVENT_PROOF",
        "SELECTION",
        "SCORE",
        "COUNT",
        "PARTICIPANT_ANSWER",
        "SUBMISSION",
      ].includes(t)
    ) {
      ({ value: v, proof } = resolve(f, t, k));
    } else if (t === "PROFILE" || t === "AMBASSADOR") {
      const key =
        t === "AMBASSADOR"
          ? { name: "ambassadorName", email: "ambassadorEmail" }[k] || k
          : { fullName: "name", mobile: "phone", branch: "department" }[k] || k;
      v =
        profile[key] ||
        m[key === "email" || key === "name" ? key : ""] ||
        (key === "department" ? profile.branch : undefined);
      if (!empty(v)) source = "Participant override · " + key;
      else if (!["name", "email", "phone", "consent"].includes(key)) {
        v = defaults[key];
        source = "Event default · " + key;
        if (empty(v) && t === "AMBASSADOR") {
          v =
            ambassador?.[
              { ambassadorName: "name", ambassadorEmail: "email", gid: "gid" }[
                key
              ]
            ];
          source = "Ambassador profile";
        }
      }
    } else if (t === "EVENT") {
      v = ["name", "date", "month"].includes(k) ? e[k] : defaults[k];
    } else if (t === "THEME") v = e.requirements?.theme;
    else if (t === "CONSTANT") v = k;
    else if (t === "ANSWER") {
      const a = answers[f.id];
      source = a?.state || "MISSING";
      if (a?.state === "CONFIRMED")
        v =
          typeOf(f) === "file" && typeof a.value === "string"
            ? { manual: true, name: a.value.trim() }
            : a.value;
      else if (a?.state === "PROVIDED")
        err = "Awaiting participant confirmation";
    } else if (t === "ARTIFACT" || t === "CONVERSATION") {
      const data = snapshot?.response;
      const a = data?.verified.find(
        (x) =>
          x.requirementId === (t === "ARTIFACT" ? k : f.artifactId) &&
          x.status === "VERIFIED" &&
          x.review?.confirmedAt,
      );
      if (t === "ARTIFACT" && a)
        v = typeOf(f) === "file" ? a.value.file : a.value.url || a.value.text;
      if (
        t === "CONVERSATION" &&
        data &&
        (!f.artifactId || a?.value.url === data.conversation?.[k])
      )
        v = data.conversation?.[k];
      if (data)
        proof = {
          snapshotId: snapshot._id,
          participantId: data.participantId,
          requirementId: a?.requirementId,
          artifactId: a?.artifactId,
          artifactVersion: a?.artifactVersion,
          verification: a?.status,
          source: a?.source,
        };
      if (empty(v) && f.required)
        err = "Assign matching finalized participant evidence";
    }
    return {
      id: f.id,
      question: f.question,
      type: typeOf(f),
      required: f.required,
      source,
      sourceType: t,
      sourcePath: k,
      proof,
      value: v,
      error: err || validate(f, v),
      manual:
        ["file", "grid", "checkbox_grid"].includes(typeOf(f)) ||
        map.liveIndex < 0,
      liveIndex: map.liveIndex,
    };
  });
  const active = (f, seen = []) => {
    const cond = f.rules?.when;
    if (!cond) return true;
    const parent = fields.find((x) => x.id === cond.field);
    if (!parent || seen.includes(f.id))
      problem("Review the conditional mapping.");
    const v = rows.find((x) => x.id === cond.field)?.value;
    return (
      active(parent, [...seen, f.id]) &&
      (Array.isArray(v)
        ? v.includes(cond.equals)
        : String(v ?? "") === cond.equals)
    );
  };
  let section = true;
  fields.forEach((f, i) => {
    if (typeOf(f) === "section") section = active(f);
    if (!section || !active(f))
      Object.assign(rows[i], {
        hidden: true,
        value: undefined,
        error: "",
        proof: undefined,
      });
  });
  return rows;
}
