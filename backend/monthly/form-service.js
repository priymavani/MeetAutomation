import { randomUUID } from "node:crypto";
import { z } from "zod";
import * as db from "./models.js";
import { Account } from "../models.js";
import { id } from "./domain.js";
import { digest } from "./analysis.js";
import { problem, bytesFor } from "./files.js";
import { checksum } from "./sessions.js";
import { log } from "./roster.js";
import {
  compare,
  buildRows,
  suggest,
  typeOf,
  liveSchema,
  formURL,
} from "./form-engine.js";

export const urlOf = (e, k) =>
  k === "nomination" ? e.nominationUrl : k === "pre" ? e.preUrl : e.feedbackUrl;
export const configHash = (e, k) =>
  digest([
    ...(k === "nomination" ? [e.$locals.selection] : []),
    e.approvedVersion,
    urlOf(e, k),
    e.liveForms?.[k]?.structure,
    e.liveForms?.[k]?.title,
    e.liveForms?.[k]?.account,
    e.liveForms?.[k]?.status === "CHANGED",
  ]);
export async function configuration(e, k) {
  const filter = { eventId: e.id, kind: k };
  const schema = await db.Schema.findOne({ ...filter, approved: true }).sort({
    version: -1,
  });
  if (!e.approved || e.stale || !schema?.fields?.length)
    problem("Approve current " + k + " questions in Requirements first.");
  const latest = await db.FormMap.findOne(filter).sort({ version: -1 });
  const approved = await db.FormMap.findOne({ ...filter, approved: true }).sort(
    { version: -1 },
  );
  const config = e.liveForms?.[k] || {},
    reqs = e.requirements?.artifacts || [];
  const hash = configHash(e, k);
  const suggestions = schema.fields
    .filter((f) => typeOf(f) !== "section")
    .map((f) => suggest(f, config.structure, reqs));
  return {
    schema,
    config,
    suggestions,
    latest,
    approved:
      approved?.configHash === hash && String(approved.schemaId) === schema.id
        ? approved
        : null,
    hash,
    reqs,
  };
}
export async function saveMap(e, k, body) {
  const { schema, config, latest, hash, reqs } = await configuration(e, k);
  if (
    body.schemaId !== schema.id ||
    body.hash !== hash ||
    body.baseVersion !== (latest?.version || 0)
  )
    problem("Configuration changed. Reload mappings.");
  const maps = body.fields;
  if (
    maps.some(
      (m) =>
        !schema.fields.some(
          (f) => f.id === m.formFieldId && typeOf(f) !== "section",
        ),
    )
  )
    problem("Unknown form field.");
  const result = compare(schema.fields, maps, config.structure, reqs, k);
  if (
    body.approve &&
    (result.errors.length || (result.diff.length && !body.reviewed))
  )
    problem(
      result.errors[0] || "Confirm the differences with the live form first.",
    );
  if (body.validateOnly) return result;
  const record = await db.FormMap.create({
    eventId: e.id,
    kind: k,
    version: body.baseVersion + 1,
    schemaId: schema.id,
    analysisVersion: e.approvedVersion,
    configHash: hash,
    fields: maps,
    approved: body.approve,
    approvedAt: body.approve ? new Date() : undefined,
  });
  if (body.approve) await stale({ eventId: e.id, kind: k });
  return record;
}
export async function stale(filter) {
  await db.Response.updateMany(
    {
      ...filter,
      draftVersion: { $exists: true },
      status: { $nin: ["SUBMITTED_CONFIRMED", "VERIFIED", "SUBMITTED"] },
    },
    { $set: { status: "STALE" } },
  );
}
export async function evidence(e, m, key, checkFiles = true) {
  if (!key) return null;
  const doc = await db.Snapshot.findOne({ _id: key, eventId: e.id }).lean();
  const x = doc?.response;
  if (
    !x ||
    x.entryType !== "PARTICIPANT" ||
    String(x.participantId) !== String(m.participantId) ||
    x.author !== m.email ||
    !m.consent ||
    m.archived ||
    x.analysisVersion !== e.approvedVersion ||
    !x.summary?.ready
  )
    problem("Choose this participant’s current verified snapshot.");
  const s = await db.Session.findOne({
    _id: doc.sessionId,
    eventId: e.id,
    entryId: x.entryId,
    "verification.status": "FINALIZED",
    "verification.snapshotId": doc._id,
  });
  const entry = await db.Entry.exists({
    _id: x.entryId,
    eventId: e.id,
    participantId: m.participantId,
    kind: "PARTICIPANT",
    author: m.email,
    verified: true,
  });
  if (
    !s ||
    !entry ||
    s.status === "CANCELLED" ||
    (s.accountEmail && s.accountEmail !== m.email) ||
    String(x.accountId) !== String(s.accountId) ||
    x.promptChecksum !== s.promptChecksum ||
    !!s.lastCaptureId !== !!x.captureVersion ||
    (x.captureVersion &&
      !(await db.Capture.exists({
        _id: s.lastCaptureId,
        sessionId: s.id,
        version: x.captureVersion,
      })))
  )
    problem("Evidence changed. Verify and reassign a current snapshot.");
  if (checkFiles)
    for (const a of x.verified) {
      if (
        !(await db.Artifact.exists({
          _id: a.artifactId,
          eventId: e.id,
          sessionId: s.id,
          entryId: x.entryId,
          participantId: m.participantId,
          verified: true,
          "review.fingerprint": a.fingerprint,
        }))
      )
        problem("A reviewed artifact changed.");
      const file = a.value.file;
      if (
        file &&
        checksum(await bytesFor(e.id, file).catch(() => Buffer.alloc(0))) !==
          file.hash
      )
        problem("Evidence file unavailable or changed.");
    }
  return doc;
}
export async function browserJob(e, k, accountId, clientFor, job, m) {
  const account = await Account.findOne({
    _id: id.parse(accountId),
    isActive: true,
  });
  if (!account || (m && account.email !== m.email))
    problem("Select the participant’s registered account.");
  const c = clientFor(account.browserId);
  if (!c?.handshake.auth.forms)
    problem(
      "Open the paired profile and reload the extension with Forms access.",
    );
  const url = formURL.safeParse(urlOf(e, k));
  if (!url.success) problem("Save the full Google Forms viewform URL.");
  const ref = {
    requestId: randomUUID(),
    instanceId: c.handshake.auth.instanceId,
    eventId: e.id,
    kind: k,
    accountId,
    memberId: m?.id,
    action: job.action,
  };
  const reply = await c
    .timeout(30000)
    .emitWithAck("formWorkspace", {
      ...job,
      url: url.data,
      ref,
      email: account.email,
    })
    .catch(() => null);
  if (
    !reply ||
    clientFor(account.browserId) !== c ||
    Object.entries(ref).some(([k, v]) => reply.ref?.[k] !== v)
  )
    problem("Profile unavailable or request expired. Inspect again.");
  if (reply.error || reply.email !== account.email)
    problem(
      [
        "Wrong Google account.",
        "Sign in and verify the active account.",
        "Form unavailable or restricted.",
        "Form changed. Inspect again.",
      ].includes(reply.error)
        ? reply.error
        : "Cannot verify this form and identity. Check the browser manually.",
    );
  return {
    structure: liveSchema.parse(reply.structure),
    manual: z
      .array(z.string().max(160))
      .max(200)
      .parse(reply.manual || []),
    count: z
      .int()
      .min(0)
      .max(180)
      .parse(reply.count || 0),
  };
}
export async function storeConfig(e, k, input, live = false) {
  const old = configHash(e, k);
  const config = {
    ...input,
    lastInspected: live ? new Date() : undefined,
    status: live ? "INSPECTED" : "MANUAL",
  };
  e.set(
    k === "nomination"
      ? "nominationUrl"
      : k === "pre"
        ? "preUrl"
        : "feedbackUrl",
    input.url,
  );
  e.liveForms = { ...e.liveForms, [k]: config };
  if (configHash(e, k) !== old || !config.version) {
    config.version = (input.version || 0) + 1;
    e.liveForms[k].version = config.version;
    await stale({ eventId: e.id, kind: k });
  }
  await e.save();
  return config;
}
export async function prepareRows(e, k, m, custom) {
  const { schema, approved, hash } = await configuration(e, k);
  if (!custom && !approved)
    problem("Approve the current " + k + " mapping first.");
  const maps = custom || approved.fields;
  const doc =
    k === "feedback" && m.snapshotId
      ? await evidence(e, m, m.snapshotId)
      : null;
  const ambassador = e.ambassadorId
    ? await db.Ambassador.findById(e.ambassadorId)
    : null;
  const supplied = Object.fromEntries(
    Object.entries(m.provided?.[k] || {}).filter(
      ([, a]) => a.schemaId === schema.id,
    ),
  );
  const rows = buildRows(
    schema.fields,
    maps,
    {
      profile: m.profile,
      name: m.name,
      email: m.email,
      provided: { [k]: supplied },
    },
    e,
    doc,
    ambassador,
    k,
  );
  const fingerprint = digest([
    schema.id,
    approved?.version,
    hash,
    doc?._id,
    rows,
  ]);
  return { schema, approved, rows, doc, fingerprint };
}
export async function draft(e, k, m, b, { changed, clientFor }) {
  if (!m.consent || m.archived)
    problem("Confirm participant consent before preparing a draft.");
  const filter = { eventId: e.id, kind: k, participantId: m.participantId };
  let current = await db.Response.findOne(filter);
  if (
    ["SUBMITTED_CONFIRMED", "SUBMITTED", "VERIFIED"].includes(current?.status)
  )
    problem("A submission is already recorded.");
  if (b.version !== undefined && b.version !== (current?.draftVersion || 0))
    problem("Draft changed. Refresh before continuing.");
  let prepared;
  try {
    prepared = await prepareRows(e, k, m);
  } catch (err) {
    await stale(filter);
    throw err;
  }
  const { schema, approved, rows, doc, fingerprint } = prepared;
  const missing = rows.filter((r) => r.error).map((r) => r.question);
  const status = missing.length ? "MISSING_INFORMATION" : "READY_FOR_REVIEW";
  const action = b.action;
  if (action === "generate") {
    if (current?.fingerprint === fingerprint && current.status !== "STALE")
      return current;
    if (current?.draftVersion && !b.replace)
      problem("Review the changed data and explicitly regenerate this draft.");
    const latest = await db.Draft.findOne(filter).sort({ version: -1 });
    const revision = await db.Draft.create({
      ...filter,
      schemaId: schema.id,
      schemaVersion: schema.version,
      analysisVersion: e.approvedVersion,
      mappingVersion: approved.version,
      version: (latest?.version || 0) + 1,
      snapshotId: doc?._id,
      rows,
      fingerprint,
    });
    const answers = Object.fromEntries(
      rows
        .filter((r) => !r.hidden && !r.error && r.value !== undefined)
        .map((r) => [r.id, r.value]),
    );
    current = await db.Response.findOneAndUpdate(
      filter,
      {
        $set: {
          email: m.email,
          entryId: doc?.response.entryId || null,
          schemaId: schema.id,
          draftVersion: revision.version,
          mappingVersion: approved.version,
          snapshotId: doc?._id || null,
          fingerprint,
          answers,
          missing,
          status,
          prep: null,
          approvedAt: null,
        },
      },
      { upsert: true, returnDocument: "after" },
    );
  } else {
    if (
      !current?.draftVersion ||
      current.fingerprint !== fingerprint ||
      current.status === "STALE"
    ) {
      await stale(filter);
      problem("Generate a current draft after reviewing changes.");
    }
    if (action === "validate") return current;
    if (missing.length) problem("Resolve all missing or invalid fields first.");
    if (action === "approve") {
      if (
        !b.confirmed ||
        !["READY_FOR_REVIEW", "APPROVED"].includes(current.status)
      )
        problem("Confirm review of the current draft.");
      current.status = "APPROVED";
      current.approvedAt = new Date();
      await db.Draft.updateOne(
        { ...filter, version: current.draftVersion },
        { $set: { approvedAt: current.approvedAt } },
      );
    } else {
      if (!current.approvedAt) problem("Approve this draft first.");
      if (action === "confirm") {
        if (!b.confirmed || !b.receipt?.trim())
          problem(
            "Record participant confirmation and a genuine receipt reference.",
          );
        current.status = "SUBMITTED_CONFIRMED";
        current.confirmation = {
          source: "MANUAL_PARTICIPANT_CONFIRMATION",
          at: new Date(),
        };
        await db.Submission.updateOne(
          { responseId: current._id },
          {
            $set: {
              eventId: e.id,
              participantId: m.participantId,
              status: current.status,
              source: current.confirmation.source,
              receipt: b.receipt,
              submittedAt: new Date(),
              draftVersion: current.draftVersion,
            },
          },
          { upsert: true },
        );
      } else if (action === "prepare") {
        const structure = e.liveForms?.[k]?.structure;
        if (!structure?.questions.length)
          problem("Inspect or configure live questions before preparation.");
        current.status = "PREPARING";
        current.prep = { at: new Date(), stage: "Checking account and form" };
        await current.save();
        changed();
        try {
          const fields = rows
            .filter(
              (x) =>
                !x.hidden &&
                x.type !== "section" &&
                x.value != null &&
                !x.error &&
                x.liveIndex >= 0 &&
                !x.manual,
            )
            .map((x) => ({
              index: x.liveIndex,
              value: x.value,
              type: x.type,
              prefill:
                x.sourceType === "EVENT" &&
                ["name", "month", "date"].includes(x.sourcePath) &&
                e.liveForms[k].status === "INSPECTED",
            }));
          const result = await browserJob(
            e,
            k,
            b.accountId,
            clientFor,
            { action: "prepare", structure, fields },
            m,
          );
          if (digest(result.structure) !== digest(structure))
            problem("Form changed. Inspect again.");
          const manual = [
            ...new Set([
              ...result.manual,
              ...rows
                .filter(
                  (r) =>
                    !r.hidden &&
                    r.type !== "section" &&
                    r.manual &&
                    (r.required || r.value != null),
                )
                .map((r) => r.question),
            ]),
          ];
          current.prep = {
            count: result.count,
            manual,
            at: new Date(),
            stage: "Review in the browser",
          };
          current.status =
            manual.length || result.count !== fields.length || !fields.length
              ? "MANUAL_ACTION_REQUIRED"
              : "PREPARED";
        } catch (err) {
          current.prep = {
            at: new Date(),
            stage: err.public ? err.message : "Check the form manually.",
          };
          current.status = "MANUAL_ACTION_REQUIRED";
          if (err.message === "Form changed. Inspect again.") {
            await stale({ eventId: e.id, kind: k });
            current.status = "STALE";
            e.liveForms = {
              ...e.liveForms,
              [k]: {
                ...e.liveForms[k],
                status: "CHANGED",
                structure: undefined,
              },
            };
            await e.save();
          }
        }
      }
    }
    await current.save();
  }
  log(m, k + " · " + current.status + " · v" + current.draftVersion);
  await m.save();
  return current;
}
