import * as db from "./models.js";

const latestTime = (items, field = "updatedAt") => {
  let max = 0;
  for (const x of items || []) {
    const t = x?.[field] ? new Date(x[field]).getTime() : 0;
    if (t > max) max = t;
  }
  return max ? new Date(max).toISOString() : null;
};

export async function computeWorkflowStatus(event) {
  const scope = { eventId: event.id };
  const [
    docs,
    analyses,
    prompts,
    sessions,
    captures,
    artifacts,
    snapshots,
    members,
    formMaps,
    responses,
    submissions,
    decisions,
    drafts,
    runs,
  ] = await Promise.all([
    db.Document.find(scope).select("role status updatedAt warnings error").lean(),
    db.Analysis.find(scope).select("version approved approvedAt origin updatedAt").sort({ version: -1 }).lean(),
    db.Prompt.find(scope).select("version approved status analysisVersion updatedAt").sort({ version: -1 }).lean(),
    db.Session.find(scope).select("responseNumber status captureStatus verification conversation accountId lastCaptureAt updatedAt").lean(),
    db.Capture.find(scope).select("sessionId version status completeness capturedAt").lean(),
    db.Artifact.find(scope).select("sessionId requirementId verified reviewState captureStatus updatedAt").lean(),
    db.Snapshot.find(scope).select("sessionId version finalizedAt").lean(),
    db.Member.find(scope).select("participantId email consent archived snapshotId updatedAt").lean(),
    db.FormMap.find(scope).select("kind version approved analysisVersion schemaId updatedAt").sort({ version: -1 }).lean(),
    db.Response.find(scope).select("participantId kind status draftVersion mappingVersion updatedAt").lean(),
    db.Submission.find(scope).select("responseId status receipt submittedAt").lean(),
    db.Decision.find(scope).select("version action payload createdAt").sort({ version: -1 }).lean(),
    db.Draft.find(scope).select("kind version approvedAt updatedAt").sort({ version: -1 }).lean(),
    db.Run.find(scope).select("status paused stage deadline updatedAt").lean(),
  ]);

  const approvedPrompt = prompts.find(
    (p) =>
      p.approved &&
      p.status !== "OUTDATED" &&
      !event.stale &&
      (!p.analysisVersion || p.analysisVersion === event.approvedVersion),
  );
  const outdatedPrompts = prompts.filter((p) => p.status === "OUTDATED").length;
  const activeMembers = members.filter((m) => m.consent && !m.archived);
  const linkedSessions = sessions.filter((s) => s.conversation?.url);
  const capturedSessions = sessions.filter(
    (s) => s.lastCaptureAt || captures.some((c) => String(c.sessionId) === String(s._id)),
  );
  const finalizedSessions = sessions.filter(
    (s) => s.verification?.status === "FINALIZED" && s.verification?.snapshotId,
  );
  const changedArtifacts = artifacts.filter((a) => a.reviewState === "CHANGED");
  const verifiedArtifacts = artifacts.filter((a) => a.verified);

  const preMapApproved = formMaps.find(
    (m) => m.kind === "pre" && m.approved && m.analysisVersion === event.approvedVersion,
  );
  const fbMapApproved = formMaps.find(
    (m) => m.kind === "feedback" && m.approved && m.analysisVersion === event.approvedVersion,
  );
  const staleDrafts = responses.filter((r) => r.status === "STALE");
  const confirmedSubmissions = submissions.filter(
    (s) => ["VERIFIED", "SUBMITTED_CONFIRMED"].includes(s.status) && s.receipt,
  );

  const rubric = decisions.find(
    (d) =>
      d.action === "rubric" &&
      d.payload?.approve &&
      d.payload?.analysis === event.approvedVersion,
  );
  const selection = decisions.find((d) => d.action === "selection");
  const nomDraft = drafts.find((d) => d.kind === "nomination");
  const nomSubmitted = decisions.find(
    (d) => d.action === "submit" || d.payload?.submitted === true,
  );

  const invalidations = [];
  if (event.stale)
    invalidations.push({
      from: "Requirements",
      affects: ["Master prompt", "Form mappings", "Drafts"],
      reason: "Event instructions or source documents changed since approval.",
    });
  if (outdatedPrompts > 0 && !approvedPrompt)
    invalidations.push({
      from: "Master prompt",
      affects: ["Gemini responses"],
      reason: `${outdatedPrompts} prompt version(s) outdated; approve a current version.`,
    });
  if (changedArtifacts.length > 0)
    invalidations.push({
      from: "Artifact capture",
      affects: ["Artifact verification", "Response snapshots"],
      reason: `${changedArtifacts.length} artifact(s) changed after prior review.`,
    });
  if (staleDrafts.length > 0)
    invalidations.push({
      from: "Form schemas / evidence",
      affects: ["Participants and forms"],
      reason: `${staleDrafts.length} participant draft(s) marked stale and need regeneration.`,
    });

  const stage = (
    number,
    title,
    tab,
    status,
    completed,
    total,
    blockers,
    warnings,
    updatedAt,
    actionLabel,
  ) => ({
    number,
    title,
    tab,
    status,
    completed,
    total,
    percent: total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0,
    blockers,
    warnings,
    updatedAt,
    actionLabel,
  });

  const s1Blockers = [];
  if (!docs.length) s1Blockers.push("Upload at least one event brief or form PDF.");
  const docFails = docs.filter((d) => d.status === "FAILED").length;
  const s1Warnings = docFails ? [`${docFails} document(s) failed extraction.`] : [];
  const stage1 = stage(
    1,
    "Event setup",
    "Event setup",
    docs.length && !docFails ? "COMPLETED" : docs.length ? "REVIEW_REQUIRED" : "NOT_STARTED",
    (event.date ? 1 : 0) + (docs.length ? 1 : 0) + (event.meetingId ? 1 : 0),
    3,
    s1Blockers,
    s1Warnings,
    latestTime(docs) || event.updatedAt?.toISOString() || null,
    "Open setup",
  );

  const s2Blockers = [];
  if (!analyses.length) s2Blockers.push("Run requirement analysis on uploaded sources.");
  else if (!event.approved || event.stale)
    s2Blockers.push(event.stale ? "Re-analyze and approve updated requirements." : "Approve extracted requirements.");
  const stage2 = stage(
    2,
    "Requirements analysis",
    "Requirements",
    event.approved && !event.stale ? "COMPLETED" : analyses.length ? "REVIEW_REQUIRED" : "NOT_STARTED",
    (analyses.length ? 1 : 0) + (event.approved && !event.stale ? 1 : 0),
    2,
    s2Blockers,
    event.stale ? ["Upstream source change invalidated active approval."] : [],
    latestTime(analyses, "approvedAt") || latestTime(analyses),
    "Review requirements",
  );

  const s3Blockers = [];
  if (!approvedPrompt) s3Blockers.push("Generate and approve a current master prompt.");
  const stage3 = stage(
    3,
    "Master prompt",
    "Master prompt",
    approvedPrompt ? "COMPLETED" : prompts.length ? "REVIEW_REQUIRED" : "NOT_STARTED",
    (prompts.length ? 1 : 0) + (approvedPrompt ? 1 : 0),
    2,
    s3Blockers,
    outdatedPrompts ? [`${outdatedPrompts} older prompt version(s) marked outdated.`] : [],
    latestTime(prompts),
    "Open master prompt",
  );

  const s4Blockers = [];
  if (!sessions.length) s4Blockers.push("Create at least one response session.");
  const stage4 = stage(
    4,
    "Gemini responses",
    "Responses",
    finalizedSessions.length === sessions.length && sessions.length > 0
      ? "COMPLETED"
      : linkedSessions.length > 0
        ? "IN_PROGRESS"
        : sessions.length > 0
          ? "REVIEW_REQUIRED"
          : "NOT_STARTED",
    linkedSessions.length,
    Math.max(1, sessions.length),
    s4Blockers,
    sessions.filter((s) => !s.accountId).length
      ? ["One or more sessions lack an assigned Google account."]
      : [],
    latestTime(sessions),
    "Open responses",
  );

  const s5Blockers = [];
  if (sessions.length && !capturedSessions.length)
    s5Blockers.push("Capture at least one associated Gemini conversation.");
  if (capturedSessions.length && !finalizedSessions.length)
    s5Blockers.push("Verify artifacts and finalize at least one response snapshot.");
  const stage5 = stage(
    5,
    "Artifact capture and verification",
    "Responses",
    sessions.length > 0 && finalizedSessions.length === sessions.length && !changedArtifacts.length
      ? "COMPLETED"
      : capturedSessions.length > 0
        ? "IN_PROGRESS"
        : "NOT_STARTED",
    finalizedSessions.length,
    Math.max(1, sessions.length),
    s5Blockers,
    changedArtifacts.length
      ? [`${changedArtifacts.length} artifact(s) changed and need re-verification.`]
      : [],
    latestTime(snapshots, "finalizedAt") || latestTime(captures, "capturedAt"),
    "Verify responses",
  );

  const s6Blockers = [];
  if (!activeMembers.length) s6Blockers.push("Import or add consenting participants.");
  if (!preMapApproved || !fbMapApproved)
    s6Blockers.push("Approve live form mappings for pre-survey and feedback.");
  const stage6 = stage(
    6,
    "Participants and forms",
    "Participants",
    activeMembers.length > 0 && preMapApproved && fbMapApproved && confirmedSubmissions.length > 0
      ? "COMPLETED"
      : activeMembers.length > 0 || preMapApproved || fbMapApproved
        ? "IN_PROGRESS"
        : "NOT_STARTED",
    (activeMembers.length ? 1 : 0) +
      (preMapApproved ? 1 : 0) +
      (fbMapApproved ? 1 : 0) +
      (confirmedSubmissions.length ? 1 : 0),
    4,
    s6Blockers,
    staleDrafts.length ? [`${staleDrafts.length} draft(s) are stale.`] : [],
    latestTime(responses) || latestTime(members),
    !activeMembers.length ? "Manage participants" : "Open forms",
  );

  const s7Blockers = [];
  if (!rubric) s7Blockers.push("Approve evaluation criteria rubric.");
  if (!selection?.payload?.confirmed) s7Blockers.push("Confirm the selected best entry.");
  if (!nomDraft) s7Blockers.push("Generate a nomination draft.");
  const stage7 = stage(
    7,
    "Best entry and nomination",
    "Nomination",
    nomSubmitted
      ? "COMPLETED"
      : selection?.payload?.confirmed && nomDraft
        ? "REVIEW_REQUIRED"
        : rubric || selection
          ? "IN_PROGRESS"
          : "NOT_STARTED",
    (rubric ? 1 : 0) +
      (selection?.payload?.confirmed ? 1 : 0) +
      (nomDraft ? 1 : 0) +
      (nomSubmitted ? 1 : 0),
    4,
    s7Blockers,
    nomDraft && !nomSubmitted ? ["External nomination submission requires manual confirmation."] : [],
    latestTime(decisions, "createdAt"),
    "Open nomination",
  );

  const stage8 = stage(
    8,
    "Review, export and archive",
    "Activity",
    nomSubmitted && runs[0]?.status === "COMPLETED"
      ? "COMPLETED"
      : nomDraft?.approvedAt
        ? "READY"
        : "NOT_STARTED",
    (nomDraft?.approvedAt ? 1 : 0) + (runs[0]?.status === "COMPLETED" ? 1 : 0),
    2,
    nomDraft?.approvedAt ? [] : ["Approve a nomination draft before final export."],
    ["Back up MongoDB and local storage together when archiving."],
    runs[0]?.updatedAt?.toISOString() || null,
    "Open activity & export",
  );

  const stages = [stage1, stage2, stage3, stage4, stage5, stage6, stage7, stage8];
  const next =
    stages.find((s) => s.status !== "COMPLETED") || stages[stages.length - 1];

  return {
    eventId: event.id,
    name: event.name,
    workflowStatus: runs[0]?.status || "CREATED",
    paused: !!runs[0]?.paused,
    stages,
    completedStages: stages.filter((s) => s.status === "COMPLETED").length,
    totalStages: stages.length,
    counts: {
      documents: docs.length,
      analyses: analyses.length,
      prompts: prompts.length,
      sessions: sessions.length,
      captures: captures.length,
      artifacts: artifacts.length,
      verifiedArtifacts: verifiedArtifacts.length,
      snapshots: snapshots.length,
      participants: activeMembers.length,
      submissions: confirmedSubmissions.length,
    },
    invalidations,
    continueAction: {
      stage: next.number,
      title: next.title,
      tab: next.tab,
      label: next.actionLabel,
      reason: next.blockers[0] || next.warnings[0] || "Continue reviewing this stage.",
    },
  };
}
