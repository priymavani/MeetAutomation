import * as db from "./models.js";
import { extract, bytesFor, problem } from "./files.js";
import {
  prepare,
  digest,
  roles,
  reconcile,
  computeCoverageReport,
  isMeaningfulIssue,
} from "./analysis.js";
import {
  getActiveTemplate,
  matchFieldsToTemplate,
} from "./templates.js";
import { kinds } from "./domain.js";
import { analyze, model, endpoint, vision } from "./ai.js";
import { localAnalysis } from "./local-analysis.js";
import { logEvent, redactValue } from "./logger.js";

function safeProvider() {
  try {
    return endpoint();
  } catch {
    return "Invalid endpoint";
  }
}
const documents = (e) => db.Document.find({ eventId: e.id }).sort({ _id: 1 });
function snapshot(e, docs) {
  const inputs = docs.map((d) => ({
    document: d.id,
    role: d.role,
    checksum: d.file.hash,
    content: digest(d.pages),
    status: d.status,
  }));
  return {
    inputs,
    fingerprint: digest([e.name, e.description, e.instructions, inputs]),
  };
}
async function checkpoint(e, status, step, changed, extra = {}) {
  const docs = await documents(e);
  const remaining = docs.filter((d) =>
    ["UPLOADED", "PROCESSING"].includes(d.status),
  ).length;
  e.analysisStatus = status;
  e.progress = {
    step,
    processed: docs.length - remaining,
    remaining,
    ...extra,
  };
  await e.save();
  changed();
}
export async function processDocument(e, d, changed) {
  d.status = "PROCESSING";
  d.error = "";
  d.classification = roles[d.role];
  await d.save();
  e.stale = !!(e.analysisVersion || e.requirements);
  await checkpoint(
    e,
    "PROCESSING_DOCUMENTS",
    "Extracting " + d.file.name,
    changed,
  );
  try {
    const bytes = await bytesFor(e.id, d.file);
    d.pages = await extract(bytes, d.file.mime);
    d.pageCount = d.pages.length;
    d.method = [...new Set(d.pages.map((p) => p.method))].join(", ");
    d.warnings = d.pages.flatMap((p) =>
      p.warnings.map((w) => "Page " + p.page + " · " + w),
    );
    d.status = d.warnings.length ? "REVIEW_REQUIRED" : "EXTRACTED";
  } catch (err) {
    d.status = "FAILED";
    d.pages = [];
    d.warnings = [];
    d.pageCount = 0;
    d.method = "";
    d.error = err.public
      ? err.message
      : "Extraction failed. Check the file format, encryption and readability, then retry.";
  }
  await d.save();
  if (e.analysisVersion) {
    const last = await db.Analysis.findOne({
      eventId: e.id,
      version: e.analysisVersion,
    });
    e.stale = last?.fingerprint !== snapshot(e, await documents(e)).fingerprint;
  }
  if (e.stale)
    await db.Prompt.updateMany(
      { eventId: e.id, analysisVersion: { $exists: true } },
      { $set: { status: "OUTDATED" } },
    );
  await checkpoint(
    e,
    d.status === "FAILED" ? "FAILED" : "DOCUMENTS_UPLOADED",
    d.error || "Ready to analyze",
    changed,
  );
  return d;
}
export async function preserveLegacy(e) {
  if (!e.approved || !e.requirements || e.analysisVersion) return;
  const forms = {};
  for (const kind of kinds)
    forms[kind] =
      (
        await db.Schema.findOne({ eventId: e.id, kind, approved: true }).sort({
          version: -1,
        })
      )?.fields || [];
  await db.Analysis.updateOne(
    { eventId: e.id, version: 1 },
    {
      $setOnInsert: {
        origin: "legacy",
        approved: true,
        approvedAt: e.updatedAt,
        configuration: { requirements: e.requirements, forms },
        ...snapshot(e, await documents(e)),
      },
    },
    { upsert: true },
  );
  e.analysisVersion = e.approvedVersion = 1;
  await e.save();
}
export async function runAnalysis(e, body, mode, changed) {
  await preserveLegacy(e);
  const docs = await documents(e),
    base = snapshot(e, docs);
  const last = await db.Analysis.findOne({ eventId: e.id }).sort({
    version: -1,
  });
  const automatic = ["ai", "local"].includes(mode),
    approved = mode === "approve";
  const { baseVersion, reviewed, images, authorized, fullMultiPass, ...payload } = body;
  if (!automatic && baseVersion != null && baseVersion !== (last?.version || 0))
    problem("A newer analysis exists. Reload before editing.");
  if (
    !automatic &&
    last &&
    last.fingerprint !== base.fingerprint &&
    baseVersion != null
  )
    problem("Sources changed. Analyze again before saving.");
  if (mode === "ai" && authorized !== true)
    problem(
      "Confirm these materials contain no personal data before sending them.",
    );
  if (images !== undefined && typeof images !== "boolean")
    problem("Specify image consent.");
  if (images && mode === "ai" && !vision())
    problem("Enable MONTHLY_AI_VISION only after testing image support.");
  if (automatic && !docs.length && !e.instructions)
    problem("Upload documents or add instructions first.");
  if (automatic)
    await checkpoint(
      e,
      "ANALYZING",
      mode === "ai"
        ? "Comparing event sources with AI"
        : "Building an OCR review draft",
      changed,
    );
  let origin = mode,
    raw = payload,
    note = "",
    aiMetrics = null;
  const activeTpl = await getActiveTemplate().catch(() => null);
  try {
    if (mode === "local") raw = localAnalysis(e, docs);
    if (mode === "ai") {
      try {
        raw = await analyze(
          e,
          docs,
          undefined,
          images,
          (m) => {
            aiMetrics = m;
          },
          { template: activeTpl, fullMultiPass: fullMultiPass === true },
        );
        reconcile(raw, last?.configuration);
      } catch (err) {
        origin = "fallback";
        let reason = "AI unavailable or response failed validation.";
        if (err.public) reason = err.message;
        else if (err.name === "TimeoutError")
          reason = "AI request timed out before returning a valid response.";
        else if (err instanceof SyntaxError)
          reason = "AI returned invalid JSON.";
        else if (err.issues?.length)
          reason =
            "AI response failed schema validation: " +
            err.issues
              .slice(0, 5)
              .map((x) => `${x.path.join(".")} (${x.code})`)
              .join(", ")
              .slice(0, 260);
        else if (err.message)
          reason = redactValue(String(err.message)).slice(0, 240);
        reason = redactValue(reason);
        logEvent({
          module: "analysis",
          severity: "error",
          code: err.name === "TimeoutError" ? "AI_TIMEOUT" : err.issues ? "SCHEMA_INVALID" : "AI_FALLBACK",
          message: reason,
          context: { eventId: e.id, model: model() },
        });
        note = reason + " Local draft only. Review every source or retry AI.";
        raw = localAnalysis(e, docs);
      }
    }
    const legacy =
      (!last || ["approve", "legacy"].includes(last.origin)) &&
      !automatic &&
      baseVersion == null &&
      !raw.requirements?.artifacts &&
      !last?.configuration?.requirements?.artifacts?.length;
    if (!automatic && !legacy && last && baseVersion == null)
      problem("Specify the analysis version you reviewed.");
    const { configuration, warnings } = prepare(raw, docs, {
      legacy,
      approve: approved,
      ai: origin === "ai",
    });
    const r = configuration.requirements;
    if (note) warnings.unshift(note);
    if (!automatic && !legacy && last) {
      for (const issue of last.configuration.requirements.issues || [])
        if (!r.issues.some((x) => x.message === issue.message))
          problem("Keep existing conflicts and record your decision.");
    }
    if (approved && !legacy) {
      if (reviewed !== true)
        problem("Confirm review of the original sources and all warnings.");
      if (!r.objective.trim() || !r.artifacts.length || !r.references.length)
        problem(
          "Add the objective, typed requirements and source references before approval.",
        );
      for (const issue of last?.configuration.requirements.issues || [])
        if (
          !r.issues.some(
            (i) => i.message === issue.message && i.decision.trim(),
          )
        )
          problem("Resolve every previous conflict before approval.");
      if (
        Object.values(configuration.forms)
          .flat()
          .some((f) => f.source === "CREATIVE_ARTIFACT" && !f.artifactId)
      )
        problem("Resolve missing creative mappings first.");
    }
    if (Buffer.byteLength(JSON.stringify(configuration)) > 900000)
      problem("Reduce the analysis to 900 KB before saving.");
    const version = (last?.version || 0) + 1;
    // Match extracted form fields against active approved reusable monthly template.
    const byFormTpl = {};
    const totals = { matched: 0, modified: 0, new: 0, ambiguous: 0, notPresent: 0 };
    if (activeTpl) {
      for (const kind of kinds) {
        const res = matchFieldsToTemplate(
          kind,
          configuration.forms[kind],
          activeTpl,
        );
        byFormTpl[kind] = res;
        totals.matched += res.summary.matched;
        totals.modified += res.summary.modified;
        totals.new += res.summary.new;
        totals.ambiguous += res.summary.ambiguous;
        totals.notPresent += res.summary.notPresent;
        for (const m of res.modified || []) {
          if (m.status === "REVIEW_REQUIRED" && m.knownInconsistency) {
            const target = configuration.forms[kind].find((x) => x.id === m.fieldId);
            if (target) target.review = "REVIEW_REQUIRED";
            warnings.push(`${kind} · ${m.templateLabel} — ${m.knownInconsistency}`);
          }
        }
      }
    }
    const templateReport = activeTpl
      ? {
          templateKey: activeTpl.key,
          templateVersion: activeTpl.version,
          templateName: activeTpl.name,
          forms: byFormTpl,
          summary: totals,
        }
      : null;
    const coverage = computeCoverageReport(docs, configuration, templateReport);
    configuration.requirements.issues = (
      configuration.requirements.issues || []
    ).filter((i) => isMeaningfulIssue(i.message));
    const metrics = {
      mode: origin,
      aiRequests: aiMetrics?.requests || 0,
      promptTokens: aiMetrics?.promptTokens || 0,
      completionTokens: aiMetrics?.completionTokens || 0,
      totalTokens: aiMetrics?.totalTokens || 0,
      durationMs: aiMetrics?.durationMs || 0,
      aiPages: aiMetrics?.aiPages || 0,
      skippedPages: aiMetrics?.skippedPages || 0,
      deterministicFields: aiMetrics?.deterministicFields || 0,
      fullMultiPass: !!aiMetrics?.fullMultiPass,
      knownMatchedFields: totals.matched,
      modifiedFields: totals.modified,
      newOrAiFields: totals.new,
    };
    if (coverage.unmatchedDeliverables.length)
      warnings.push(
        "Unmatched deliverables needing typed artifact mapping: " +
          coverage.unmatchedDeliverables.join(", "),
      );
    for (const [k, fcov] of Object.entries(coverage.forms)) {
      if (fcov.unmatchedCandidates.length)
        warnings.push(
          `${k} · ${fcov.unmatchedCandidates.length} detected question block(s) unmatched in extracted output`,
        );
    }
    const revision = await db.Analysis.create({
      eventId: e.id,
      version,
      parent: last?.version,
      origin,
      approved,
      approvedAt: approved ? new Date() : undefined,
      ...base,
      configuration,
      coverage,
      templateReport,
      metrics,
      warnings,
      provider:
        mode === "ai"
          ? safeProvider()
          : automatic
            ? "local"
            : last?.provider || "manual",
      model: mode === "ai" ? model() : automatic ? "OCR" : last?.model,
    });
    for (const kind of kinds) {
      const prev = await db.Schema.findOne({ eventId: e.id, kind }).sort({
        version: -1,
      });
      await db.Schema.create({
        eventId: e.id,
        kind,
        version: (prev?.version || 0) + 1,
        approved,
        fields: configuration.forms[kind].map((f) => ({
          ...f,
          source:
            f.source === "CREATIVE_ARTIFACT" ? "GENERATED_ARTIFACT" : f.source,
        })),
      });
    }
    if (approved || !e.approved) {
      e.requirements = r;
      e.approved = approved;
    }
    if (approved) {
      e.approvedVersion = version;
      await db.Prompt.updateMany(
        { eventId: e.id, analysisVersion: { $ne: version } },
        { $set: { status: "OUTDATED" } },
      );
    }
    e.analysisVersion = version;
    e.stale = false;
    await checkpoint(
      e,
      approved ? "APPROVED" : "REVIEW_REQUIRED",
      note || (approved ? "Approved" : "Review extracted requirements"),
      changed,
      {
        questions: Object.values(configuration.forms).flat().length,
        artifacts: r.artifacts.length,
        warnings: warnings.length,
      },
    );
    return revision;
  } catch (err) {
    if (automatic)
      await checkpoint(
        e,
        "FAILED",
        "Analysis failed. Check the source documents and retry.",
        changed,
      );
    if (err.issues)
      problem(
        "Check " +
          err.issues
            .slice(0, 3)
            .map((x) => x.path.join(".") + " — " + x.message)
            .join(" / ")
            .slice(0, 400),
      );
    throw err;
  }
}
