import { z } from "zod";
import * as db from "./models.js";
import { Account } from "../models.js";
import { checksum } from "./sessions.js";
import { problem } from "./files.js";
import { validateEvidence } from "./validators.js";
import { accessCheck } from "./evidence-links.js";
import { id } from "./domain.js";

const hash = (x) => checksum(JSON.stringify(x));
const same = (a, b) => String(a ?? "") === String(b ?? "");
const scope = (s) => ({ eventId: s.eventId, sessionId: s._id });
const actions = z.strictObject({
  action: z.enum([
    "all",
    "one",
    "recheck",
    "select",
    "review",
    "finalize",
    "access",
  ]),
  requirementId: z.string().min(1).max(64).optional(),
  artifactId: id.optional(),
  fingerprint: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  candidate: z.int().min(0).optional(),
  confirmed: z.literal(true).optional(),
  note: z.string().trim().max(500).optional(),
});
export async function recoverVerification() {
  await db.VerificationRun.updateMany(
    { status: "VALIDATING" },
    {
      $set: {
        status: "INTERRUPTED",
        completedAt: new Date(),
        error: "Controller restarted. Run verification again.",
      },
    },
  );
}
async function context(s) {
  const eventId = s.eventId;
  const [analysis, entry, prompt, account, artifacts, capture, previous] =
    await Promise.all([
      db.Analysis.findOne({
        eventId,
        version: s.analysisVersion,
        approved: true,
      }).lean(),
      db.Entry.findOne({ eventId, _id: s.entryId }).lean(),
      db.Prompt.findOne({
        eventId,
        _id: s.promptId,
        version: s.promptVersion,
      }).lean(),
      s.accountId ? Account.findById(s.accountId).lean() : null,
      db.Artifact.find(scope(s)),
      db.Capture.findOne(scope(s)).sort({ version: -1 }).lean(),
      db.VerificationRun.findOne({ ...scope(s), status: "COMPLETED" })
        .sort({ version: -1 })
        .lean(),
    ]);
  const config = analysis?.configuration,
    reqs = config?.requirements?.artifacts;
  if (!reqs?.length || !s.analysisVersion)
    problem(
      "Missing approved typed requirements for this response. Check its original analysis.",
    );
  if (
    !entry ||
    entry.kind !== s.entryType ||
    !same(entry.promptId, s.promptId) ||
    !prompt ||
    (!prompt.approved && prompt.status !== "OUTDATED") ||
    prompt.analysisVersion !== s.analysisVersion ||
    !s.prompt?.startsWith(prompt.text) ||
    checksum(s.prompt) !== s.promptChecksum
  )
    problem("Check original entry, analysis and prompt association.");
  if (
    s.accountId &&
    (!account ||
      !same(account.browserId, s.browserId) ||
      account.email !== s.accountEmail)
  )
    problem("Selected account association changed.");
  if (
    entry.kind === "PARTICIPANT" &&
    ((s.accountEmail && s.accountEmail !== entry.author) ||
      !(await db.Member.exists({
        eventId,
        participantId: entry.participantId,
        email: entry.author,
        consent: true,
      })))
  )
    problem("Verify author and consent before review.");
  const captures = new Map();
  async function getCap(key) {
    if (!key) return null;
    if (!captures.has(String(key)))
      captures.set(
        String(key),
        await db.Capture.findOne({ ...scope(s), _id: key }).lean(),
      );
    return captures.get(String(key));
  }
  return {
    s,
    entry,
    config,
    reqs,
    artifacts,
    capture,
    previous,
    getCap,
    prompt,
  };
}
function selected(a) {
  return {
    value: a.text,
    url: a.url,
    file: a.file,
    prompt: a.prompt,
    method: a.captureMethod,
    confidence: a.extractionConfidence,
    sourceMessageIds: a.sourceMessageIds,
    captureId: a.captureId,
    at: a.updatedAt,
  };
}
function applyCandidate(a, c) {
  const old = selected(a);
  a.history.push({ ...old, review: a.review });
  a.candidates.push(old);
  a.set({
    text: c.value ?? c.text ?? "",
    file: c.file,
    url: c.url || "",
    prompt: c.prompt || "",
    captureMethod: c.method || "MANUAL_ENTRY",
    captureId: c.captureId,
    sourceMessageIds: c.sourceMessageIds || [],
    extractionConfidence: c.confidence,
    metadata: c.file
      ? { checksum: c.file.hash, mime: c.file.mime, size: c.file.size }
      : {},
    verified: false,
    review: undefined,
    selection: hash(c),
    reviewState: "CHANGED",
    isSelected: true,
  });
}
function alternatives(a, cap, r) {
  const list = a.candidates.map((c) => ({
    ...c,
    captureId:
      c.captureId ||
      (!c.method?.startsWith("MANUAL") ? a.captureId : undefined),
  }));
  if (cap && ["PROMPT", "PROMPT_LIST"].includes(r.type)) {
    const p = cap.prompts || {};
    const groups =
      r.type === "PROMPT_LIST"
        ? [
            p.followUps || [],
            ...Array.from(
              new Set((p.followUps || []).map((x) => x.mediaKind)),
              (kind) => p.followUps.filter((x) => x.mediaKind === kind),
            ),
          ]
        : [
            ...(p.used || []),
            ...(p.approved || []),
            ...(p.suggested || []),
            ...(p.master?.matchedMessageId
              ? [
                  {
                    text: p.master.text,
                    sourceMessageId: p.master.matchedMessageId,
                    origin: "master",
                  },
                ]
              : []),
          ].map((x) => [x]);
    const seen = new Set();
    for (const items of groups)
      if (items.length && !seen.has(hash(items)) && seen.add(hash(items)))
        list.push({
          value: items.map((x) => x.text).join("\n---\n"),
          method: items[0].origin,
          captureId: cap._id,
          sourceMessageIds: items.map((x) => x.sourceMessageId),
          at: cap.capturedAt,
        });
  }
  return list;
}
async function evaluate(ctx, r, a, input, compare = false) {
  const { s, entry, getCap } = ctx;
  const cap = await getCap(a.captureId);
  const old = ctx.previous?.results.find((x) => x.requirementId === r.id);
  const access =
    !compare && input.action === "access" && input.requirementId === r.id
      ? await accessCheck(a.url)
      : old?.value?.url === a.url
        ? old?.meta?.access
        : "UNKNOWN";
  const v = await validateEvidence(r, a, s, cap, access);
  if (
    cap &&
    cap.observedMedia?.some(
      (m) => m.storage?.hash && m.storage.hash === a.file?.hash,
    ) &&
    a.captureMethod === "MEDIA_DOWNLOAD" &&
    !cap.observedMedia.some(
      (m) =>
        m.storage?.hash === a.file.hash &&
        a.sourceMessageIds.includes(m.sourceMessageId),
    )
  )
    v.failed.push("Media source message mismatch.");
  if (
    a.captureMethod === "MEDIA_DOWNLOAD" &&
    a.file &&
    !cap?.observedMedia?.some((m) => m.storage?.hash === a.file.hash)
  )
    v.failed.push("File does not match captured bytes.");
  const mismatch =
    !same(a.eventId, s.eventId) ||
    !same(a.entryId, s.entryId) ||
    !same(a.sessionId, s._id) ||
    !same(a.participantId, entry.participantId) ||
    !same(a.accountId, s.accountId) ||
    !same(a.accountEmail, s.accountEmail) ||
    a.isSelected === false ||
    a.requirementId !== r.id ||
    a.type !== r.type;
  if (mismatch)
    v.failed.push("Requirement, entry, account or response mismatch.");
  if (
    a.captureId &&
    (!cap ||
      !same(cap.entryId, s.entryId) ||
      !same(cap.accountId, s.accountId) ||
      !same(cap.accountEmail, s.accountEmail) ||
      cap.analysisVersion !== s.analysisVersion ||
      cap.promptVersion !== s.promptVersion ||
      cap.promptChecksum !== s.promptChecksum ||
      (cap.conversation?.conversationId &&
        cap.conversation.conversationId !== s.conversation?.conversationId))
  )
    v.failed.push("Capture association mismatch.");
  if (!compare) {
    const query = a.file?.hash
      ? { "file.hash": a.file.hash }
      : a.url
        ? { url: a.url }
        : a.text?.length >= 80
          ? { text: a.text }
          : null;
    if (query) {
      const others = await db.Artifact.find({ ...query, _id: { $ne: a._id } })
        .select("entryId participantId sessionId")
        .lean();
      if (others.length)
        v.warnings.push(
          others.some((o) => !same(o.entryId, a.entryId))
            ? "Also used in another entry. Check independent ownership."
            : "Repeated evidence within this response. Check reuse.",
        );
    }
  }
  // Export only the kind actually checked. A legacy row may contain stale extra fields.
  const asLink =
    r.type.endsWith("_LINK") ||
    (r.type === "DOCUMENT" && a.url && !r.validation?.fileUpload) ||
    (a.url && r.validation?.domain && !a.file);
  const asFile =
    !asLink &&
    [
      "FILE",
      "PDF",
      "IMAGE",
      "AUDIO",
      "VIDEO",
      "DOCUMENT",
      "PRESENTATION",
    ].includes(r.type);
  const value = {
    text: asFile || asLink ? "" : a.text || a.prompt || "",
    url: asLink ? a.url || "" : "",
    file: asFile ? a.file : undefined,
  };
  const source = {
    messageStatus: v.source,
    captureMethod: cap?.method,
    captureId: a.captureId,
    captureVersion: cap?.version,
    method: a.captureMethod,
    messageIds: a.sourceMessageIds,
    confidence: a.extractionConfidence,
    conversationId: cap?.conversation?.conversationId,
  };
  const fingerprint = hash([
    s._id,
    s.analysisVersion,
    s.promptChecksum,
    s.accountId,
    s.accountEmail,
    entry.author,
    entry.participantId,
    s.conversation?.conversationId,
    s.conversation?.url,
    s.conversation?.shareUrl,
    r,
    a._id,
    value,
    source,
    a.selection,
    a.candidates,
    v.meta,
    v.failed,
    v.warnings.filter((x) => !x.startsWith("Evidence changed")),
  ]);
  return {
    ...v,
    value,
    source,
    technical: v.failed.length ? "INVALID" : "VALID",
    fingerprint,
  };
}
function summarize(results) {
  const required = results.filter((x) => x.required);
  const count = (status) => required.filter((x) => x.status === status).length;
  return {
    required: required.length,
    verified: count("VERIFIED"),
    verifiedIds: results
      .filter((x) => x.status === "VERIFIED")
      .map((x) => x.requirementId),
    invalid: count("INVALID"),
    missing: count("MISSING"),
    pending: count("REVIEW_REQUIRED") + count("CHANGED"),
    ready: !!required.length && required.every((x) => x.status === "VERIFIED"),
    unresolved: required
      .filter((x) => x.status !== "VERIFIED")
      .map((x) => x.requirementId),
  };
}
async function verifyRow(ctx, r, input, run) {
  const { s, artifacts, previous } = ctx;
  const matches = artifacts.filter((a) => a.requirementId === r.id);
  const a = matches[0],
    prior = previous?.results.find((x) => x.requirementId === r.id);
  const target = input.requirementId === r.id;
  const base = {
    requirementId: r.id,
    type: r.type,
    title: r.title,
    required: r.required !== false,
    version: run.version,
    checkedAt: new Date(),
    rules: r.validation,
  };
  if (!a && target && ["select", "review"].includes(input.action))
    problem("Evidence no longer available for this response.");
  if (!a)
    return {
      ...base,
      status: "MISSING",
      technical: "MISSING",
      failed: ["Supply " + r.title + " or recapture."],
      warnings: [],
      passed: [],
    };
  const options = alternatives(a, ctx.capture, r);
  if (target && input.action === "select") {
    const c = options[input.candidate];
    if (
      !same(input.artifactId, a._id) ||
      !c ||
      !same(a.entryId, s.entryId) ||
      !same(a.participantId, ctx.entry.participantId)
    )
      problem("Candidate unavailable for this response.");
    const preview = {
      ...a.toObject(),
      ...c,
      text: c.value ?? c.text ?? "",
      url: c.url || "",
      file: c.file,
      sourceMessageIds: c.sourceMessageIds || [],
      captureId: c.captureId,
    };
    const result = await evaluate(ctx, r, preview, input, true);
    if (result.fingerprint !== input.fingerprint || result.failed.length)
      problem("Candidate changed or invalid. Check again.");
    applyCandidate(a, c);
    await a.save();
  }
  const v = await evaluate(ctx, r, a, input);
  if (matches.length > 1) {
    v.failed.push("Multiple records for one requirement.");
    v.technical = "INVALID";
  }
  const candidates = [];
  for (const [index, c] of alternatives(a, ctx.capture, r).entries()) {
    const preview = {
      ...a.toObject(),
      ...c,
      text: c.value ?? c.text ?? "",
      url: c.url || "",
      file: c.file,
      sourceMessageIds: c.sourceMessageIds || [],
      captureId: c.captureId,
    };
    const result = await evaluate(ctx, r, preview, input, true);
    candidates.push({
      ...result,
      index,
      at: c.at || (await ctx.getCap(c.captureId))?.capturedAt,
      selected: a.selection === hash(c),
    });
  }
  const invalid = v.failed.length > 0;
  if (target && input.action === "review") {
    if (
      !same(input.artifactId, a._id) ||
      invalid ||
      !input.confirmed ||
      v.fingerprint !== input.fingerprint
    )
      problem("Review the current valid evidence and confirm ownership.");
    a.review = {
      fingerprint: v.fingerprint,
      confirmedAt: new Date(),
      note: input.note,
      version: run.version,
    };
    a.verified = true;
    a.reviewState = "VERIFIED";
    await a.save();
  }
  const validReview = !invalid && a.review?.fingerprint === v.fingerprint;
  if (!validReview && a.review) {
    a.review = undefined;
    a.verified = false;
    a.reviewState = "CHANGED";
    await a.save();
  }
  const changed =
    !validReview &&
    !!prior &&
    (prior.fingerprint !== v.fingerprint || a.reviewState === "CHANGED");
  return {
    ...base,
    ...v,
    artifactId: a._id,
    artifactVersion:
      prior?.fingerprint === v.fingerprint
        ? prior.artifactVersion
        : run.version,
    candidates,
    review: validReview ? a.review : null,
    ownership: validReview ? "CONFIRMED" : "REVIEW_REQUIRED",
    status: invalid
      ? "INVALID"
      : validReview
        ? "VERIFIED"
        : changed
          ? "CHANGED"
          : "REVIEW_REQUIRED",
    ...(changed
      ? {
          changedAt: new Date(),
          reason: "Evidence, association or checks changed.",
        }
      : {}),
  };
}
async function finalize(ctx, run) {
  const { s, entry, config, capture, prompt } = ctx;
  const verified = run.results
    .filter((x) => x.status === "VERIFIED")
    .map((x) => ({ ...x, candidates: undefined }));
  const fields = [],
    participantFacts = [],
    feedback = [],
    unmapped = [];
  for (const [kind, items] of Object.entries(config.forms || {})) {
    const schemas = await db.Schema.find({
      eventId: s.eventId,
      approved: true,
      kind,
    }).lean();
    const schema =
      schemas.find(
        (x) =>
          x.version === s.analysisVersion && hash(x.fields) === hash(items),
      ) || schemas.find((x) => hash(x.fields) === hash(items));
    for (const f of items) {
      const ref = {
        kind,
        formSchemaVersion: schema?.version ?? s.analysisVersion,
        schemaOrigin: schema ? "FORM_SCHEMA" : "PINNED_ANALYSIS",
        fieldId: f.id,
        expectedType: f.fieldType || f.type,
        question: f.question,
        source: f.source,
      };
      const a = verified.find(
        (x) =>
          x.requirementId === f.artifactId ||
          (!f.artifactId && f.artifact === x.title) ||
          (!f.artifactId &&
            ctx.reqs
              .find((r) => r.id === x.requirementId)
              ?.fields?.includes(f.id)),
      );
      if (
        f.source === "PARTICIPANT_CONFIRMED_FEEDBACK" ||
        ["rating", "scale", "RATING", "LINEAR_SCALE"].includes(ref.expectedType)
      )
        feedback.push(ref);
      else if (
        f.source === "PARTICIPANT_PROFILE" ||
        (!a && f.source === "PARTICIPANT_ENTRY")
      )
        participantFacts.push(ref);
      else if (
        a &&
        [
          "CREATIVE_ARTIFACT",
          "GENERATED_ARTIFACT",
          "ACTUAL_EVENT_EVIDENCE",
          "PARTICIPANT_ENTRY",
        ].includes(f.source)
      )
        fields.push({
          ...ref,
          requirementId: a.requirementId,
          artifactId: a.artifactId,
          artifactVersion: a.artifactVersion,
          value: a.value.file || a.value.url || a.value.text,
          evidence: a.source,
        });
      else unmapped.push(ref);
    }
  }
  for (const r of config.requirements.artifacts)
    if (r.type === "PARTICIPANT_REFLECTION")
      feedback.push({ requirementId: r.id, question: r.title });
  const response = {
    ...scope(s),
    responseNumber: s.responseNumber,
    entryId: s.entryId,
    entryType: entry.kind,
    participantId: entry.participantId,
    author: entry.author,
    accountId: s.accountId,
    accountEmail: s.accountEmail,
    browserInstanceId: s.browserInstanceId,
    analysisVersion: s.analysisVersion,
    promptId: s.promptId,
    promptVersion: s.promptVersion,
    masterPrompt: prompt.text,
    composedPrompt: s.prompt,
    promptChecksum: s.promptChecksum,
    conversation: s.conversation,
    captureVersion: capture?.version,
    verificationVersion: run.version,
    summary: run.summary,
    verified,
    fields,
    participantFacts,
    feedback,
    unmapped,
    feedbackConfirmed: false,
  };
  const digest = hash([
    verified.map((x) => [x.fingerprint, x.review.version]),
    capture?.version,
    fields,
    participantFacts,
    feedback,
    unmapped,
  ]);
  const latest = await db.Snapshot.findOne(scope(s)).sort({ version: -1 });
  const snapshot =
    (await db.Snapshot.findOne({ ...scope(s), digest })) ||
    (await db.Snapshot.create({
      ...scope(s),
      version: (latest?.version || 0) + 1,
      finalizedAt: new Date(),
      digest,
      response,
    }));
  await db.Entry.updateOne({ _id: entry._id }, { verified: true });
  return snapshot;
}
export async function verify(s, body, cancelled) {
  const input = actions.parse(body);
  if (s.status === "CANCELLED") problem("Session cancelled.");
  const ctx = await context(s);
  const requirements = ctx.reqs.filter(
    (x) => x.type !== "PARTICIPANT_REFLECTION",
  );
  if (!requirements.some((x) => x.required !== false))
    problem("No required creative evidence configured.");
  if (
    !["all", "recheck", "finalize"].includes(input.action) &&
    !requirements.some((r) => r.id === input.requirementId)
  )
    problem("Choose a requirement in this response.");
  const last = await db.VerificationRun.findOne(scope(s))
    .sort({ version: -1 })
    .select("version");
  const run = await db.VerificationRun.create({
    ...scope(s),
    version: (last?.version || 0) + 1,
    status: "VALIDATING",
    startedAt: new Date(),
    action: input.action,
    analysisVersion: s.analysisVersion,
    captureVersion: ctx.capture?.version,
  });
  try {
    for (const r of requirements) {
      if (cancelled.aborted) break;
      const prior = ctx.previous?.results.find((x) => x.requirementId === r.id);
      const skip =
        (input.action === "one" && input.requirementId !== r.id) ||
        (input.action === "recheck" && prior?.status === "VERIFIED");
      if (skip && s.verification?.status !== "CHANGED" && prior) {
        run.results.push(prior);
        continue;
      }
      if (skip && !prior) {
        run.results.push({
          requirementId: r.id,
          type: r.type,
          title: r.title,
          required: r.required !== false,
          status: "REVIEW_REQUIRED",
          technical: "NOT_CHECKED",
          warnings: [],
          failed: [],
          passed: [],
        });
        continue;
      }
      run.results.push(await verifyRow(ctx, r, input, run));
    }
    run.status = cancelled.aborted ? "CANCELLED" : "COMPLETED";
    run.completedAt = new Date();
    run.summary = summarize(run.results);
    if (cancelled.aborted) run.summary.ready = false;
    await run.save();
    if (cancelled.aborted) return run;
    let snapshot;
    if (input.action === "finalize" && run.summary.ready)
      snapshot = await finalize(ctx, run);
    const intact =
      s.verification?.status === "FINALIZED" &&
      run.summary.ready &&
      ctx.previous?.results.every(
        (x) =>
          run.results.find((y) => x.requirementId === y.requirementId)
            ?.fingerprint === x.fingerprint,
      );
    if (!run.summary.ready)
      await db.Entry.updateOne({ _id: s.entryId }, { verified: false });
    await db.Session.updateOne(scopeFilter(s), {
      $set: {
        verification: {
          ...run.summary,
          status:
            snapshot || intact
              ? "FINALIZED"
              : run.summary.ready
                ? "READY"
                : "REVIEW_REQUIRED",
          version: run.version,
          at: run.completedAt,
          snapshotId: snapshot?._id || s.verification?.snapshotId,
        },
      },
    });
    if (input.action === "finalize" && !snapshot)
      problem("Mandatory evidence is missing, invalid or awaiting review.");
    return snapshot || run;
  } catch (err) {
    if (run.status === "VALIDATING") {
      run.status = "FAILED";
      run.error = err.public ? err.message : "Verification interrupted. Retry.";
      run.completedAt = new Date();
      await run.save();
    }
    throw err;
  }
}
const scopeFilter = (s) => ({ _id: s._id, eventId: s.eventId });
