import { createHash } from "node:crypto";
import { analysis, fieldTypes, modernTypes, kinds } from "./domain.js";
import { problem } from "./files.js";
import { parseDocumentBlocks, normText } from "./templates.js";
export const roles = {
  theme: "EVENT_THEME",
  activity: "ACTIVITY_INSTRUCTIONS",
  pre: "PRE_SURVEY",
  feedback: "PARTICIPANT_FEEDBACK",
  nomination: "NOMINATION_FORM",
  additional: "ADDITIONAL_REQUIREMENTS",
};
export const digest = (x) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function classify(q, fallback = "MANUAL_REVIEW", section = "") {
  const sec = String(section || "");
  if (
    /previous|prior |ever used|how (often|many times|easy|useful|satisfied)|experience|usability|iteration|reflect|your feedback|rate\b|rating|did you|would you/i.test(
      q,
    )
  )
    return "PARTICIPANT_CONFIRMED_FEEDBACK";
  if (/ambassador|\bgsa\b|\bgid\b/i.test(q)) return "AMBASSADOR_PROFILE";
  if (/ambassador/i.test(sec) && /full name|^name\b|e-?mail|gmail|phone|mobile/i.test(q))
    return "AMBASSADOR_PROFILE";
  if (/recording|event (photo|video|proof)|attendance|actual vote/i.test(q))
    return "ACTUAL_EVENT_EVIDENCE";
  if (/full name|^name\b|your name|participant (?:name|gmail|e-?mail)|e-?mail|phone|mobile/i.test(q))
    return "PARTICIPANT_PROFILE";
  if (/event (date|title|name|theme)/i.test(q)) return "EVENT_CONFIGURATION";
  if (
    /prompt|chat link|session link|conversation link|generated (image|video|audio)|script|lyrics|illustration|document link/i.test(
      q,
    )
  )
    return "CREATIVE_ARTIFACT";
  return fallback === "GENERATED_ARTIFACT" ? "CREATIVE_ARTIFACT" : fallback;
}
const noConflictPattern =
  /^(?:none|none identified|no conflicts?|no contradictions?|n\/a|nil)\.?$/i;

export function isMeaningfulIssue(message) {
  const m = String(message || "").trim();
  return m.length >= 6 && !noConflictPattern.test(m);
}

export function classifyRequirementRole(item) {
  const t = String(item?.type || "");
  const label = `${item?.title || ""} ${item?.description || ""}`.toLowerCase();
  if (
    /pre[- ]?survey|participant feedback form|post[- ]?survey|feedback form\b/.test(
      label,
    ) &&
    t === "DOCUMENT"
  )
    return "WORKFLOW_REQUIREMENT";
  if (/feedback form confirmation|i confirm that all participants/.test(label))
    return "ORGANIZER_CONFIRMATION";
  if (
    /event (?:photo|media|video|recording)|session recording|attendance/.test(
      label,
    )
  )
    return "ACTUAL_EVENT_EVIDENCE";
  if (t === "PARTICIPANT_REFLECTION") return "PARTICIPANT_ANSWER";
  if (t === "PROMPT_LIST" && /follow[- ]?up|iteration|refin|actual/.test(label))
    return "ACTUAL_FOLLOW_UP_PROMPTS";
  if (t === "PROMPT") return "ACTUAL_USED_PROMPT";
  if (t.endsWith("_LINK")) return "ARTIFACT_LINK";
  return "CREATIVE_ARTIFACT";
}

export function compare(docs, forms) {
  const findings = [],
    groups = new Map();
  function add(key, value, ref) {
    const last = groups.get(key);
    if (last && last.value !== value && last.ref.document !== ref.document)
      findings.push({
        message: (key + " differs — " + last.value + " / " + value).slice(
          0,
          500,
        ),
        sources: [last.ref, ref],
        decision: "",
      });
    else if (!last) groups.set(key, { value, ref });
  }
  for (const doc of docs)
    for (const { page, text } of doc.pages)
      for (const raw of text.split("\n")) {
        const line = raw.trim().toLowerCase(),
          ref = { document: doc.id, page };
        const time = line.match(
          /\b\d+(?:\s*(?:-|–|to)\s*\d+)?[\s-]*(?:seconds?|secs?|minutes?|mins?)\b/,
        );
        if (time)
          add(
            "Duration " +
              (
                line.match(
                  /audio|track|music|video|presentation|pitch|speech|film/,
                )?.[0] || ""
              )
                .replace(/track|music/, "audio")
                .replace(/pitch|speech/, "presentation")
                .replace("film", "video"),
            time[0].replace(/\s/g, "").replace(/–|to/, "-"),
            ref,
          );
        if (
          /eligible|eligibility|participants? (must|only)|students only/.test(
            line,
          )
        )
          add("Eligibility", line.slice(0, 210), ref);
        if (/winner|vot(e|ing)|judg(es|ing)/.test(line))
          add("Winner selection", line.slice(0, 210), ref);
      }
  // Do NOT flag independent survey-stage differences (e.g. Pre-survey 5-col grid vs Feedback 4-col grid) as conflicts!
  // Only compare identical questions inside the SAME form kind.
  for (const kind of Object.keys(forms || {})) {
    const localGroups = new Map();
    for (const f of forms[kind] || []) {
      if (f.type === "section") continue;
      const key =
        kind +
        " question " +
        f.question.replace(/\*/g, "").trim().toLowerCase().slice(0, 100);
      const val = JSON.stringify([f.type, f.required, f.options, f.rules]).slice(
        0,
        180,
      );
      const ref = { document: f.document, page: f.page };
      const last = localGroups.get(key);
      if (last && last.val !== val && last.ref.page !== ref.page) {
        findings.push({
          message: (key + " differs — " + last.val + " / " + val).slice(0, 500),
          sources: [last.ref, ref],
          decision: "",
        });
      } else if (!last) localGroups.set(key, { val, ref });
    }
  }
  return findings.slice(0, 100);
}
export function detectQuestionCandidates(doc) {
  return parseDocumentBlocks(doc).questions;
}

export function computeCoverageReport(docs, configuration, templateReport = null) {
  const normQ = (s = "") => normText(s).replace(/ /g, "");

  const byForm = {};
  let totalBlocks = 0;
  let totalConfirmed = 0;
  let totalMatchedBlocks = 0;
  let totalUnmatchedBlocks = 0;
  let totalDescriptions = 0;
  let totalSections = 0;
  let totalPages = 0;
  let completePages = 0;

  for (const kind of kinds) {
    const formDocs = docs.filter((d) => d.role === kind);
    const extracted = configuration.forms?.[kind] || [];
    const answerable = extracted.filter((f) => f.type !== "section");
    const sections = extracted.filter((f) => f.type === "section");
    const parsedAll = formDocs.map((d) => ({
      doc: d,
      blocks: parseDocumentBlocks(d),
    }));
    const candidates = parsedAll.flatMap((x) => x.blocks.questions);
    const descriptionFragments = parsedAll.reduce(
      (n, x) => n + x.blocks.descriptionFragments.length,
      0,
    );
    const candidateBlocksTotal =
      candidates.length +
      parsedAll.reduce((n, x) => n + x.blocks.sections.length, 0) +
      descriptionFragments;

    const extractedNorms = answerable.map((f) => normQ(f.question));
    const unmatchedCandidates = candidates.filter((c) => {
      const n = normQ(c.text);
      if (!n || n.length < 3) return false;
      return !extractedNorms.some(
        (en) => en === n || en.includes(n) || n.includes(en),
      );
    });
    const matchedBlocks = candidates.length - unmatchedCandidates.length;

    const seen = new Map();
    const possibleDuplicates = [];
    for (const f of answerable) {
      const key = normQ(f.question);
      if (!key) continue;
      if (seen.has(key)) {
        possibleDuplicates.push({
          question: f.question,
          ids: [seen.get(key), f.id],
          pages: [f.page],
        });
      } else seen.set(key, f.id);
    }

    const pagesRequiringReview = [];
    let formCompletePages = 0;
    let formPages = 0;
    for (const { doc: d, blocks } of parsedAll) {
      for (const p of d.pages || []) {
        formPages++;
        const pageExt = answerable.filter(
          (f) => f.document === d.id && f.page === p.page,
        ).length;
        const pageCand = blocks.questions.filter((c) => c.page === p.page).length;
        const pageUnmatched = unmatchedCandidates.filter(
          (u) => u.document === d.id && u.page === p.page,
        ).length;
        if (pageExt === 0 || pageUnmatched > 0) {
          pagesRequiringReview.push({
            document: d.id,
            name: d.file?.name || d.id,
            page: p.page,
            detected: pageCand,
            extracted: pageExt,
            unmatched: pageUnmatched,
          });
        } else formCompletePages++;
      }
    }

    totalBlocks += candidateBlocksTotal;
    totalConfirmed += candidates.length;
    totalMatchedBlocks += matchedBlocks;
    totalUnmatchedBlocks += unmatchedCandidates.length;
    totalDescriptions += descriptionFragments;
    totalSections += sections.length;
    totalPages += formPages;
    completePages += formCompletePages;

    byForm[kind] = {
      documents: formDocs.length,
      pagesProcessed: formPages,
      pagesWithCompleteCoverage: formCompletePages,
      totalCandidateBlocks: candidateBlocksTotal,
      confirmedQuestionBlocks: candidates.length,
      matchedQuestionBlocks: matchedBlocks,
      unmatchedQuestionBlocks: unmatchedCandidates.length,
      candidateCount: candidates.length,
      extractedCount: answerable.length,
      sectionCount: sections.length,
      descriptionFragments,
      unmatchedCandidates,
      possibleDuplicates,
      pagesRequiringReview,
    };
  }

  const artifacts = configuration.requirements?.artifacts || [];
  const deliverables = configuration.requirements?.deliverables || [];
  const unmatchedDeliverables = deliverables.filter(
    (t) => !artifacts.some((a) => normQ(a.title) === normQ(t)),
  );
  const references = configuration.requirements?.references || [];
  const coveredPages = new Set(
    references.map((r) => `${r.document}:${r.page}`),
  );
  const missingSourcePages = [];
  for (const d of docs) {
    for (const p of d.pages || []) {
      if (!coveredPages.has(`${d.id}:${p.page}`)) {
        missingSourcePages.push({
          document: d.id,
          name: d.file?.name || d.id,
          role: d.role,
          page: p.page,
        });
      }
    }
  }

  return {
    forms: byForm,
    totalCandidateBlocks: totalBlocks,
    confirmedQuestionBlocks: totalConfirmed,
    matchedQuestionBlocks: totalMatchedBlocks,
    unmatchedQuestionBlocks: totalUnmatchedBlocks,
    totalCandidates: totalConfirmed,
    totalExtracted: Object.values(byForm).reduce(
      (n, x) => n + x.extractedCount,
      0,
    ),
    sectionHeadings: totalSections,
    descriptionFragments: totalDescriptions,
    pagesProcessed: totalPages,
    pagesWithCompleteCoverage: completePages,
    sourceReferencesCount: references.length,
    missingSourcePages,
    unmatchedDeliverables,
    artifactCount: artifacts.length,
    templateSummary: templateReport?.summary || null,
    documents: docs.map((d) => ({
      id: d.id,
      role: d.role,
      name: d.file?.name || d.id,
      pagesProcessed: d.pages?.length || 0,
      textChars: (d.pages || []).reduce(
        (n, p) => n + (p.text?.length || 0),
        0,
      ),
      status: d.status,
    })),
  };
}

export function prepare(
  raw,
  docs,
  { ai = false, legacy = false, approve = false } = {},
) {
  const out = analysis.parse(raw),
    r = out.requirements,
    warnings = new Set(),
    warn = (x) => warnings.add(x);
  const byId = new Map(),
    seen = new Set();
  function check(ref, kind) {
    if (legacy) return;
    if (
      !docs.some(
        (d) =>
          d.id === ref.document &&
          (!kind || d.role === kind) &&
          d.pages.some((p) => p.page === ref.page),
      )
    )
      problem(
        "Invalid document or page for " +
          (kind || "source") +
          " — " +
          ref.document +
          " p. " +
          ref.page,
      );
  }
  for (const ref of r.references) check(ref);
  for (const a of r.artifacts) {
    check(a);
    if (a.type === "PARTICIPANT_REFLECTION" || !a.required)
      r.deliverables = r.deliverables.filter((t) => t !== a.title);
    if (byId.has(a.id)) problem("Duplicate artifact ID " + a.id);
    byId.set(a.id, a);
    if (ai && a.review !== "REVIEW_REQUIRED") a.review = "PENDING";
    if (a.review === "REVIEW_REQUIRED") warn("Review artifact — " + a.title);
    if (a.type === "PARTICIPANT_REFLECTION")
      a.ownership = "Participant-confirmed only";
  }
  for (const kind of kinds) {
    const fields = out.forms[kind];
    for (const f of fields) {
      check(f, kind);
      if (!legacy && seen.has(f.id)) problem("Duplicate form field ID " + f.id);
      seen.add(f.id);
      if (
        f.rules.when &&
        !fields.some((x) => x.id === f.rules.when.field && x !== f)
      )
        problem("Invalid conditional question " + f.id);
      if (f.rules.min > f.rules.max) problem("Invalid scale " + f.id);
      const i = fieldTypes.indexOf(f.type);
      f.fieldType =
        i < 0
          ? f.type
          : f.type === "grid" && f.fieldType === "CHECKBOX_GRID"
            ? "CHECKBOX_GRID"
            : modernTypes[i];
      f.type = fieldTypes[modernTypes.indexOf(f.fieldType)] || "grid";
      if (f.rules.columns?.length && f.type === "grid")
        f.options = f.rules.columns;
      if (!legacy && f.type !== "section") {
        const detected = classify(f.question, f.source, f.section);
        if (
          ai ||
          detected === "PARTICIPANT_CONFIRMED_FEEDBACK" ||
          f.source === "GENERATED_ARTIFACT"
        )
          f.source = detected;
      }
      if (
        !legacy &&
        f.mapping &&
        (f.mapping in Object.prototype || !/^[a-zA-Z][\w-]*$/.test(f.mapping))
      )
        problem("Invalid source property for " + f.id);
      if (
        !legacy &&
        f.source === "EVENT_CONFIGURATION" &&
        f.mapping &&
        ![
          "name",
          "month",
          "date",
          "description",
          "instructions",
          "meetUrl",
          "preUrl",
          "feedbackUrl",
          "nominationUrl",
        ].includes(f.mapping)
      )
        problem("Unknown event field for " + f.id);
      if (f.artifactId && !byId.has(f.artifactId))
        problem("Unknown artifact " + f.artifactId);
      const matches = r.artifacts.filter((a) => a.fields.includes(f.id));
      if (
        f.artifactId === undefined &&
        matches.length === 1 &&
        f.source === "CREATIVE_ARTIFACT"
      )
        f.artifactId = matches[0].id;
      const a = byId.get(f.artifactId);
      if (
        a?.type === "PARTICIPANT_REFLECTION" &&
        f.source !== "PARTICIPANT_CONFIRMED_FEEDBACK"
      )
        problem("Reflections must be participant-confirmed.");
      if (
        a &&
        f.source !== "CREATIVE_ARTIFACT" &&
        !(
          a.type === "PARTICIPANT_REFLECTION" &&
          f.source === "PARTICIPANT_CONFIRMED_FEEDBACK"
        )
      )
        problem(
          "Remove the creative mapping from " +
            f.id +
            " or correct its source.",
        );
      if (a) f.artifact = a.title;
      else if (!legacy) f.artifact = "";
      const incomplete =
        (["radio", "checkbox", "dropdown", "grid"].includes(f.type) &&
          !f.options.length) ||
        (f.type === "grid" && !f.rules.rows?.length) ||
        (["scale", "rating"].includes(f.type) &&
          (f.rules.min == null || f.rules.max == null)) ||
        (f.type === "file" && !Object.keys(f.validation).length);
      if (
        f.type !== "section" &&
        (f.source === "MANUAL_REVIEW" ||
          f.uncertain ||
          incomplete ||
          f.confidence < 0.8 ||
          (!a && f.source === "CREATIVE_ARTIFACT") ||
          f.review === "REVIEW_REQUIRED")
      ) {
        f.review = "REVIEW_REQUIRED";
        warn(
          kind +
            " · " +
            f.id +
            " — " +
            (!a && f.source === "CREATIVE_ARTIFACT"
              ? "missing artifact mapping"
              : "check wording, required marker, options and rules"),
        );
      } else f.review = "PENDING";
    }
  }
  const all = Object.values(out.forms).flat();
  for (const a of r.artifacts) {
    if (
      ai &&
      a.fields.some(
        (id) =>
          !seen.has(id) ||
          !all.some((f) => f.id === id && f.artifactId === a.id),
      )
    )
      problem("Invalid reverse mapping for " + a.id);
    a.fields = all.filter((f) => f.artifactId === a.id).map((f) => f.id);
    if (!a.fields.length) warn("No form field linked to " + a.title);
    if (
      a.required &&
      a.type !== "PARTICIPANT_REFLECTION" &&
      !r.deliverables.includes(a.title)
    )
      r.deliverables.push(a.title);
  }
  for (const t of r.deliverables)
    if (!r.artifacts.some((a) => a.title === t))
      warn("Missing typed requirement for " + t);
  for (const role of Object.keys(roles).slice(0, 5)) {
    if (!docs.some((d) => d.role === role))
      warn("Missing document — " + roles[role]);
    else if (kinds.includes(role) && !out.forms[role].length)
      warn("No questions extracted for " + role);
  }
  for (const d of docs) {
    if (d.status && d.status !== "EXTRACTED")
      warn(d.file.name + " · " + d.status);
    if (kinds.includes(d.role))
      for (const p of d.pages) {
        const n = out.forms[d.role].filter(
          (f) => f.document === d.id && f.page === p.page,
        ).length;
        if (!n || n < (p.text.match(/[?*✱]\s*$/gm) || []).length)
          warn(
            d.file.name + " p. " + p.page + " — check for missing questions",
          );
      }
  }
  if (
    !r.references.length ||
    !r.artifacts.length ||
    !r.objective ||
    !r.tools.length ||
    !r.confidence
  )
    warn(
      "Incomplete analysis — review sources, objective, confidence, tools and typed requirements",
    );
  for (const x of r.missing) warn(x);
  r.issues = r.issues.filter((i) => isMeaningfulIssue(i.message));
  for (const issue of r.issues) {
    if (!issue.sources.length)
      warn("Missing conflict attribution — " + issue.message);
    issue.sources.forEach((x) => check(x));
    if (ai) issue.decision = "";
  }
  for (const issue of [
    ...compare(docs, out.forms),
    ...r.conflicts.map((message) => ({ message, sources: [], decision: "" })),
  ])
    if (!r.issues.some((i) => i.message === issue.message))
      r.issues.push(issue);
  for (const i of r.issues)
    if (!i.decision.trim()) {
      warn("Unresolved — " + i.message);
      if (approve && !legacy) problem("Record a decision for " + i.message);
    }
  if (approve)
    for (const item of [...all, ...r.artifacts]) item.review = "APPROVED";
  return { configuration: analysis.parse(out), warnings: [...warnings] };
}
// Preserve IDs across provider retries only for unambiguous, unchanged sources.
export function reconcile(out, previous) {
  if (!previous) return;
  function match(items, prior, key) {
    const ids = new Map(),
      reserved = new Set(items.map((x) => x.id));
    for (const item of items) {
      const candidates = prior.filter((x) => key(x) === key(item));
      if (candidates.length !== 1 || reserved.has(candidates[0].id)) continue;
      const id = candidates[0].id;
      reserved.add(id);
      ids.set(item.id, id);
      item.id = id;
    }
    return ids;
  }
  const source = (x) =>
    [x.document, x.page, (x.title || x.question).trim().toLowerCase()].join(
      "|",
    );
  const artifacts = out.requirements.artifacts;
  const aIds = match(
    artifacts,
    previous.requirements.artifacts || [],
    (a) => source(a) + "|" + a.type,
  );
  const fields = Object.values(out.forms).flat();
  const fIds = match(fields, Object.values(previous.forms).flat(), source);
  for (const f of fields) {
    if (aIds.has(f.artifactId)) f.artifactId = aIds.get(f.artifactId);
    if (fIds.has(f.rules.when?.field))
      f.rules.when.field = fIds.get(f.rules.when.field);
  }
  for (const a of artifacts)
    a.fields = a.fields.map((id) => fIds.get(id) || id);
}
