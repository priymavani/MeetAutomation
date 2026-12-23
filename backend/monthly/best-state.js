import * as db from "./models.js";
import { proposed } from "./jury.js";
import { configuration, evidence } from "./form-service.js";
import { buildRows, typeOf } from "./form-engine.js";
import { digest } from "./analysis.js";
import { bytesFor } from "./files.js";
import { checksum } from "./sessions.js";
import { Account, Participant as Attendance } from "../models.js";

export const K = "nomination";
export const same = (a, b) => !!a && String(a) === String(b);
export async function intact(e, file) {
  return (
    file &&
    checksum(await bytesFor(e.id, file).catch(() => Buffer.alloc(0))) ===
      file.hash
  );
}
export async function context(e, clientFor) {
  const scope = { eventId: e.id };
  const [
    history,
    members,
    entries,
    sessions,
    responses,
    receipts,
    versions,
    ambassador,
    attendance,
  ] = await Promise.all([
    db.Decision.find(scope)
      .sort({ version: -1 })
      .lean()
      .then((rows) => rows.map(({ payload, ...r }) => ({ ...payload, ...r }))),
    db.Member.find(scope).lean(),
    db.Entry.find(scope).lean(),
    db.Session.find(scope).lean(),
    db.Response.find(scope).lean(),
    db.Submission.find(scope).lean(),
    db.Draft.find({ ...scope, kind: K })
      .sort({ version: -1 })
      .lean(),
    e.ambassadorId ? db.Ambassador.findById(e.ambassadorId).lean() : null,
    e.meetingId
      ? Attendance.find({
          meetingId: e.meetingId,
          joinedAt: { $ne: null },
        }).lean()
      : [],
  ]);
  const latest = (action, match = () => true) =>
    history.find((r) => r.action === action && match(r));
  const rule =
    latest("rubric", (r) => r.approve && r.analysis === e.approvedVersion) ||
    proposed(e.requirements);
  const selection = latest("selection"),
    seq = history[0]?.version || 0;
  const proofs = history.filter(
    (r) =>
      r.action === "proof" && latest("proof", (p) => p.group === r.group) === r,
  );
  for (const p of proofs)
    if (p.file && p.verified && !(await intact(e, p.file))) p.verified = false;
  const valid = proofs.filter((p) => p.verified && !p.archived);
  const confirmed = (m, k) =>
    responses.find(
      (r) =>
        same(m.participantId, r.participantId) &&
        r.kind === k &&
        ["VERIFIED", "SUBMITTED_CONFIRMED"].includes(r.status) &&
        receipts.some(
          (s) =>
            same(s.responseId, r._id) && s.receipt && s.status === r.status,
        ),
    );
  const attended = (m) =>
    latest("attendance", (r) => same(r.memberId, m._id))?.confirmed ??
    attendance.some((a) => a.email && a.email === m.email);
  const active = members.filter((m) => m.consent && !m.archived);
  const counts = {
    imported: members.length,
    registered: active.length,
    confirmed: active.filter((m) => confirmed(m, "feedback")).length,
    attended: active.filter(attended).length,
  };
  const list = [];
  for (const entry of entries) {
    const s = sessions.find((x) => same(x.entryId, entry._id)),
      m = members.find((x) => same(x.participantId, entry.participantId));
    const reasons = [],
      snapshotId = s?.verification?.snapshotId;
    let doc;
    if (entry.kind !== "PARTICIPANT") reasons.push("Demonstration only");
    else {
      if (!e.approved || e.stale)
        reasons.push("Review the current event requirements");
      if (!m?.consent || m.archived || m.email !== entry.author)
        reasons.push("Ownership or consent missing");
      if (!snapshotId || s.verification.status !== "FINALIZED")
        reasons.push(
          snapshotId
            ? "Outdated response snapshot"
            : "Finalize the participant response",
        );
      else if (m)
        try {
          doc = await evidence(e, m, snapshotId);
        } catch (err) {
          if (!err.public) throw err;
          reasons.push(err.message);
        }
      if (m) {
        if (m.snapshotId && !same(m.snapshotId, snapshotId))
          reasons.push("Participant assigned different evidence");
        if (rule.attendance && !attended(m))
          reasons.push("Participation confirmation required");
        for (const k of ["pre", "feedback"])
          if (rule[k] && !confirmed(m, k))
            reasons.push("Missing " + k + " confirmation");
      }
      for (const a of e.requirements?.artifacts || [])
        if (
          a.required &&
          a.type !== "PARTICIPANT_REFLECTION" &&
          !doc?.response.verified.some(
            (x) =>
              x.requirementId === a.id &&
              x.status === "VERIFIED" &&
              x.review?.confirmedAt,
          )
        )
          reasons.push("Missing verified " + a.title);
    }
    const score = latest(
      "evaluation",
      (x) => same(x.snapshotId, snapshotId) && x.rubricVersion === rule.version,
    );
    list.push({
      entryId: String(entry._id),
      title: entry.direction || s?.creativeDirection || "Untitled entry",
      number: s?.responseNumber,
      sessionId: s?._id,
      memberId: m?._id,
      name: m?.name,
      email: m?.email,
      participantId: m?.participantId,
      snapshotId,
      snapshotVersion: doc?.version,
      artifacts: doc?.response.verified || [],
      reasons,
      score,
      attended: m && attended(m),
      eligible: !reasons.length,
      category:
        entry.kind !== "PARTICIPANT"
          ? "Demonstration"
          : !doc
            ? "Draft or stale"
            : reasons.length
              ? "Ineligible"
              : "Eligible",
      doc,
      member: m,
    });
  }
  let config;
  try {
    config = await configuration(e, K);
  } catch (err) {
    if (!err.public) throw err;
  }
  if (config)
    for (const f of config.schema.fields)
      if (f.required && !f.rules?.when && f.source === "PARTICIPANT_PROFILE") {
        const m = config.suggestions.find((x) => x.formFieldId === f.id);
        if (m?.sourceType === "PROFILE")
          for (const entry of list) {
            const row = buildRows(
              [f],
              [m],
              entry.member || {},
              e,
              null,
              ambassador,
              K,
            )[0];
            if (row.error) {
              entry.reasons.push("Missing " + f.question);
              entry.eligible = false;
              if (entry.category === "Eligible") entry.category = "Ineligible";
            }
          }
      }

  const pick = list.find(
    (x) =>
      same(x.entryId, selection?.entryId) && selection.state !== "WITHDRAWN",
  );
  const current = !!(
    pick?.eligible &&
    pick.score &&
    !pick.score.unmet.length &&
    same(pick.snapshotId, selection.snapshotId) &&
    pick.score.version === selection.evaluationVersion &&
    rule.version === selection.rubricVersion
  );
  const winner = current && selection.state === "CONFIRMED" ? pick : null;
  e.$locals.selection = winner ? selection.version : 0;
  const account = latest("account");
  const user =
    account &&
    (await Account.findOne({
      _id: account.accountId,
      isActive: true,
      email: account.email,
      browserId: account.browserId,
    }));
  const online = !!(user && clientFor(user.browserId)?.handshake.auth.forms);
  const manual = latest("answers", (r) => r.selection === selection?.version);
  if (config) config = await configuration(e, K);
  const supplied = {};
  if (winner)
    for (const k of ["pre", "feedback"]) {
      const schema = await db.Schema.findOne({
        ...scope,
        kind: k,
        approved: true,
      }).sort({ version: -1 });
      for (const [id, x] of Object.entries(winner.member.provided?.[k] || {}))
        if (x.state === "CONFIRMED" && x.schemaId === schema?.id)
          supplied[k + "." + id] = x;
    }
  const sources = {
    EVENT_PROOF: valid.map((p) => [
      p.group,
      p.category + " · " + p.description,
    ]),
    SELECTION: [["reason", "Confirmed reason"]],
    SCORE: [
      ["total", "Weighted score"],
      ["strengths", "Strengths"],
      ["recommendations", "Recommendations"],
    ],
    PARTICIPANT_ANSWER: Object.keys(supplied).map((k) => [k, k]),
    SUBMISSION: ["pre", "feedback"].map((k) => [k, k + " receipt"]),
    COUNT: Object.keys(counts).map((k) => [k, k]),
  };
  function resolve(f, t, k) {
    let value, ref;
    if (t === "EVENT_PROOF") {
      ref = valid.find((x) => x.group === k);
      value = typeOf(f) === "file" ? ref?.file : ref?.url;
    }
    if (t === "SELECTION") {
      ref = selection;
      value = selection.reason;
    }
    if (t === "SCORE") {
      ref = winner.score;
      value = k === "total" ? String(ref.total) : ref[k]?.join(", ");
    }
    if (t === "PARTICIPANT_ANSWER") {
      ref = supplied[k];
      value = ref?.value;
    }
    if (t === "SUBMISSION") {
      ref = receipts.find((s) =>
        same(s.responseId, confirmed(winner.member, k)?._id),
      );
      value = ref?.receipt;
    }
    if (t === "COUNT") {
      ref = { version: seq };
      value =
        k === "attended" && !counts.attended ? undefined : String(counts[k]);
    }
    return {
      value,
      proof: {
        id: ref?._id,
        sourceVersion:
          t === "COUNT" ? value : ref?.version || ref?.at || ref?.updatedAt,
        verified: !!ref,
      },
    };
  }
  function preview(fields) {
    if (!winner || !config) return [];
    const values = manual?.schemaId === config.schema.id ? manual.values : {};
    return buildRows(
      config.schema.fields,
      fields,
      { ...winner.member, provided: { nomination: values } },
      e,
      winner.doc,
      ambassador,
      K,
      resolve,
    );
  }
  const mapping = config?.approved;
  const rows = mapping ? preview(mapping.fields) : [];
  const selectedProofs = valid;
  const fingerprint = digest([
    selection?.version,
    config?.hash,
    config?.schema.id,
    mapping?.version,
    account?.version,
    manual?.version,
    rows,
    valid.map((x) => x.version),
  ]);
  const draft = versions[0],
    flow = latest("flow");
  const fresh = !!(
    draft &&
    winner &&
    mapping &&
    draft.fingerprint === fingerprint &&
    flow?.draft === draft.version
  );
  const submitted = latest("flow", (x) => x.state === "SUBMITTED_CONFIRMED");
  const status =
    submitted?.state ||
    (draft && !fresh ? "STALE" : flow?.state || "NOT_STARTED");
  const checks = [];
  function check(tab, title, done, applicable = true) {
    checks.push({
      tab,
      title,
      state: !applicable ? "Not applicable" : done ? "Complete" : "Blocking",
    });
  }
  check(1, "Approve evaluation criteria", rule.approve);
  check(2, "Confirm an eligible, current selection", winner);
  check(0, "Ownership and finalized work", pick?.doc, !!pick);
  for (const k of ["pre", "feedback"])
    check(
      0,
      k === "pre" ? "Pre-survey confirmation" : "Feedback confirmation",
      pick?.member && confirmed(pick.member, k),
      rule[k],
    );
  check(0, "Participation confirmation", pick?.attended, rule.attendance);
  for (const reason of pick?.reasons || []) check(0, reason, false);
  if (rule.deadline && rule.deadline < new Date().toLocaleDateString("sv-SE"))
    checks.push({
      tab: 1,
      title: "Nomination deadline has passed. Check with the organizer.",
      state: "Warning",
    });
  for (const category of rule.proof)
    check(
      3,
      "Verified " + category,
      valid.some((p) => p.category === category),
    );
  check(
    3,
    "Minimum verified event evidence (" +
      (e.requirements?.minimumEvidence || 0) +
      ")",
    valid.length >= e.requirements?.minimumEvidence,
    !!e.requirements?.minimumEvidence,
  );
  check(4, "Current nomination schema and approved mapping", mapping);
  check(
    4,
    "Responder URL and visible form structure",
    e.nominationUrl &&
      config?.config.structure?.questions?.length &&
      config.config.status !== "CHANGED",
  );
  check(4, "Authorized submitting profile connected", online);
  check(5, "Current draft", fresh);
  check(5, "Approved answers", fresh && flow?.approvedAt);
  for (const row of rows)
    if (row.error) check(5, row.question + " · " + row.error, false);
    else if (
      !row.hidden &&
      row.manual &&
      row.type !== "section" &&
      (row.required || row.value != null)
    )
      checks.push({ tab: 5, title: row.question, state: "Manual action" });
  if (config?.config.status === "MANUAL")
    checks.push({
      tab: 4,
      title: "Manually configured structure. Check the live form.",
      state: "Warning",
    });
  const result = {
    seq,
    history,
    rule,
    proofs,
    counts,
    selection,
    current,
    winner: winner?.entryId,
    list: list.map(({ member, doc, ...v }) => ({
      ...v,
      profile: member ? { college: member.profile?.college } : undefined,
    })),
    online,
    account,
    rows,
    versions,
    status,
    flow,
    checks,
    sources,
    config: config?.config,
    mapping: mapping?.version,
    schemaId: config?.schema.id,
    values: manual?.schemaId === config?.schema.id ? manual?.values : {},
    submitted: !!submitted,
  };
  return {
    result,
    list,
    winner,
    config,
    preview,
    fingerprint,
    valid,
    selectedProofs,
    fresh,
    draft,
    flow,
    latest,
    account,
    user,
    seq,
  };
}
