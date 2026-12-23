import mongoose from "mongoose";
const key = mongoose.Schema.Types.ObjectId,
  data = mongoose.Schema.Types.Mixed;
function record(collection, fields, unique) {
  const schema = new mongoose.Schema(fields, {
    timestamps: true,
    minimize: false,
    strict: "throw",
    collection,
    ...(collection === "conversationCaptures"
      ? { suppressReservedKeysWarning: true }
      : {}),
  });
  if (collection === "eventDocuments") {
    schema.index({ eventId: 1, role: 1, createdAt: -1 });
    schema.index({ eventId: 1, "file.hash": 1 });
  }
  if (collection === "participantEntries") {
    schema.index({ eventId: 1, kind: 1, verified: 1 });
    schema.index({ eventId: 1, participantId: 1 });
  }
  if (collection === "formResponses") {
    schema.index({ eventId: 1, kind: 1, status: 1 });
  }
  if (collection === "formSubmissions") {
    schema.index({ eventId: 1, status: 1 });
  }
  if (collection === "workflowLogs") {
    schema.index({ eventId: 1, createdAt: -1 });
  }
  if (collection === "eventParticipants") {
    schema.index({ eventId: 1, email: 1 });
    schema.index({ eventId: 1, archived: 1, consent: 1 });
  }
  if (collection === "geminiSessions") {
    schema.index({ eventId: 1, status: 1 });
    schema.index(
      { eventId: 1, responseNumber: 1 },
      {
        unique: true,
        partialFilterExpression: { responseNumber: { $type: "number" } },
      },
    );
    schema.index(
      { "conversation.conversationId": 1 },
      {
        unique: true,
        partialFilterExpression: {
          "conversation.conversationId": { $type: "string" },
        },
      },
    );
    schema.pre("save", function () {
      if (this.isModified("status"))
        this.statusHistory.push({
          status: this.status,
          at: new Date(),
          error: this.error || "",
        });
    });
  }
  if (collection === "conversationCaptures") {
    schema.index({ eventId: 1, sessionId: 1, version: 1 }, { unique: true });
    schema.index({ sessionId: 1, createdAt: -1 });
  }
  if (collection === "artifacts") {
    schema.index({ eventId: 1, sessionId: 1, requirementId: 1 });
    schema.index({ "file.hash": 1 }, { sparse: true });
    schema.index({ url: 1 }, { sparse: true });
    schema.pre("save", async function () {
      if (
        !this.sessionId ||
        (!this.isNew &&
          ![
            "text",
            "prompt",
            "url",
            "file",
            "sourceMessageIds",
            "accountId",
            "accountEmail",
            "entryId",
            "participantId",
            "captureId",
            "requirementId",
            "candidates",
            "isSelected",
            "selection",
          ].some((k) => this.isModified(k)))
      )
        return;
      if (this.review) {
        this.verified = false;
        this.reviewState = "CHANGED";
        this.review = undefined;
      }
      await invalidate(
        this.sessionId,
        "Evidence or candidate changed",
        this.requirementId,
      );
    });
  }
  if (collection === "geminiSessions") {
    schema.pre("save", async function () {
      if (
        !this.isNew &&
        [
          "accountId",
          "accountEmail",
          "analysisVersion",
          "promptChecksum",
          "conversation.url",
          "conversation.shareUrl",
          "conversation.conversationId",
        ].some((k) => this.isModified(k))
      ) {
        await invalidate(this._id, "Session association changed");
      }
    });
  }
  if (collection === "verifiedResponseSnapshots") {
    schema.index({ sessionId: 1, digest: 1 }, { unique: true });
    schema.pre("save", function () {
      if (!this.isNew) throw Error("Snapshots are immutable");
    });
    schema.pre(/^(update|replace|findOneAnd|delete)/, function () {
      throw Error("Snapshots are immutable");
    });
  }
  if (unique)
    schema.index(Object.fromEntries(unique.map((k) => [k, 1])), {
      unique: true,
    });
  return mongoose.model("Monthly_" + collection, schema);
}
export const Event = record("events", {
  name: String,
  month: String,
  date: String,
  description: String,
  instructions: String,
  meetUrl: String,
  meetingId: key,
  preUrl: String,
  feedbackUrl: String,
  nominationUrl: String,
  requirements: data,
  approved: Boolean,
  analysisStatus: { type: String, default: "DRAFT" },
  progress: data,
  stale: Boolean,
  approvedVersion: Number,
  analysisVersion: Number,
  ambassadorId: key,
  defaults: data,
  liveForms: data,
});
export const Document = record("eventDocuments", {
  eventId: key,
  role: String,
  file: data,
  pages: [data],
  classification: String,
  pageCount: Number,
  method: String,
  warnings: [String],
  error: String,
  status: String,
});
export const FormTemplate = record(
  "formTemplates",
  {
    key: { type: String, required: true },
    version: { type: Number, min: 1, required: true },
    name: { type: String, required: true },
    description: String,
    approved: Boolean,
    approvedAt: Date,
    active: Boolean,
    sourceEventId: key,
    fields: [data],
    history: [data],
  },
  ["key", "version"],
);
export const Analysis = record(
  "requirementAnalyses",
  {
    eventId: key,
    version: Number,
    inputs: [data],
    fingerprint: String,
    provider: String,
    model: String,
    configuration: data,
    coverage: data,
    templateReport: data,
    metrics: data,
    warnings: [String],
    approved: Boolean,
    approvedAt: Date,
    origin: String,
    parent: Number,
  },
  ["eventId", "version"],
);
export const Schema = record(
  "formSchemas",
  {
    eventId: key,
    kind: String,
    version: Number,
    fields: [data],
    approved: Boolean,
  },
  ["eventId", "kind", "version"],
);
export const Prompt = record(
  "masterPrompts",
  {
    eventId: { type: key, required: true },
    version: { type: Number, min: 1, required: true },
    text: { type: String, required: true, maxlength: 64000 },
    approved: Boolean,
    analysisVersion: Number,
    checksum: String,
    title: String,
    sections: [data],
    coverage: [data],
    provider: String,
    model: String,
    generatedAt: Date,
    warnings: [String],
    validationErrors: [String],
    approvedAt: Date,
    history: [data],
    mode: { type: String, enum: ["AI", "LOCAL", "MANUAL"] },
    status: {
      type: String,
      enum: [
        "DRAFT",
        "REVIEW_REQUIRED",
        "VALIDATION_FAILED",
        "APPROVED",
        "OUTDATED",
      ],
    },
  },
  ["eventId", "version"],
);
export const Person = record("participants", { email: String }, ["email"]);
export const Ambassador = record(
  "ambassadors",
  { email: String, name: String, gid: String },
  ["email"],
);
export const Member = record(
  "eventParticipants",
  {
    eventId: key,
    participantId: key,
    email: String,
    name: String,
    profile: data,
    consent: Boolean,
    archived: Boolean,
    snapshotId: key,
    provided: data,
    activity: [data],
  },
  ["eventId", "participantId"],
);
export const Entry = record("participantEntries", {
  eventId: key,
  participantId: key,
  author: String,
  kind: String,
  direction: String,
  responseNumber: Number,
  promptId: key,
  verified: Boolean,
});
export const Session = record(
  "geminiSessions",
  {
    eventId: key,
    entryId: key,
    accountId: key,
    status: String,
    prompt: String,
    output: String,
    browserChat: data,
    responseNumber: { type: Number, min: 1, validate: Number.isSafeInteger },
    entryType: { type: String, enum: ["DEMONSTRATION", "PARTICIPANT"] },
    promptId: key,
    analysisVersion: Number,
    promptChecksum: String,
    creativeDirection: String,
    browserId: key,
    browserInstanceId: String,
    browserProfile: String,
    accountEmail: String,
    statusHistory: [data],
    launchId: String,
    launchAction: String,
    startedAt: Date,
    conversation: {
      url: String,
      conversationId: String,
      shareUrl: String,
      linkedAt: Date,
      lastObservedAt: Date,
      identityVerifiedAt: Date,
      lastKnownTabId: Number,
      manual: Boolean,
      title: String,
    },
    captureStatus: { type: String, default: "NOT_STARTED" },
    captureProgress: data,
    lastCaptureId: key,
    lastCaptureAt: Date,
    captureSummary: data,
    verification: data,
    captureError: String,

    context: data,
    promptVersion: Number,
    messages: [
      { role: { type: String, enum: ["user", "assistant"] }, content: String },
    ],
    error: String,
  },
  ["entryId"],
);
export const Artifact = record("artifacts", {
  eventId: key,
  entryId: key,
  participantId: key,
  sessionId: key,
  requirementId: String,
  accountId: key,
  accountEmail: String,
  captureId: key,
  type: String,
  title: String,
  text: String,
  prompt: String,
  url: String,
  file: data,
  tool: String,
  verified: Boolean,
  history: [data],
  metadata: data,
  sourceMessageIds: [String],
  captureMethod: String,
  captureStatus: String,
  extractionConfidence: Number,
  candidates: [data],
  reviewState: { type: String, default: "PENDING" },
  isSelected: { type: Boolean, default: true },
  review: data,
  selection: String,
});
export const Capture = record("conversationCaptures", {
  eventId: { type: key, required: true },
  sessionId: { type: key, required: true },
  entryId: key,
  accountId: key,
  accountEmail: String,
  browserId: key,
  browserInstanceId: String,
  browserProfile: String,
  version: { type: Number, min: 1, required: true },
  promptChecksum: String,
  analysisVersion: Number,
  promptVersion: Number,
  conversation: data,
  messages: [data],
  observedLinks: [data],
  observedMedia: [data],
  prompts: data,
  completeness: {
    type: String,
    enum: ["COMPLETE", "PARTIAL", "EMPTY"],
    default: "COMPLETE",
  },
  partialReasons: [String],
  method: String,
  status: String,
  categories: [String],
  extraction: data,
  requirements: [data],
  diagnostics: data,
  errors: [String],
  warnings: [String],
  capturedAt: Date,
});
const scoped = {
  eventId: { type: key, required: true },
  sessionId: { type: key, required: true },
  version: { type: Number, required: true },
};
export const VerificationRun = record(
  "verificationRuns",
  {
    ...scoped,
    action: String,
    status: String,
    analysisVersion: Number,
    captureVersion: Number,
    startedAt: Date,
    completedAt: Date,
    summary: data,
    results: [data],
    error: String,
  },
  ["eventId", "sessionId", "version"],
);
export const Snapshot = record(
  "verifiedResponseSnapshots",
  {
    ...scoped,
    digest: { type: String, required: true },
    finalizedAt: Date,
    response: data,
  },
  ["eventId", "sessionId", "version"],
);
export async function invalidate(sessionId, reason, requirementId) {
  const s = await Session.findOneAndUpdate(
    { _id: sessionId, "verification.version": { $exists: true } },
    {
      $set: {
        "verification.status": "CHANGED",
        "verification.reason": reason,
        "verification.changedAt": new Date(),
        "verification.ready": false,
        ...(!requirementId ? { "verification.verifiedIds": [] } : {}),
      },
      ...(requirementId
        ? { $pull: { "verification.verifiedIds": requirementId } }
        : {}),
    },
  );
  if (s) await Entry.updateOne({ _id: s.entryId }, { verified: false });
}
export const Response = record(
  "formResponses",
  {
    entryId: key,
    eventId: key,
    participantId: key,
    email: String,
    kind: String,
    schemaId: key,
    answers: data,
    status: String,
    missing: [String],
    draftVersion: Number,
    mappingVersion: Number,
    snapshotId: key,
    fingerprint: String,
    prep: data,
    approvedAt: Date,
    confirmation: data,
  },
  ["eventId", "participantId", "kind"],
);
export const FormMap = record(
  "formMappings",
  {
    eventId: key,
    kind: String,
    version: Number,
    schemaId: key,
    analysisVersion: Number,
    configHash: String,
    fields: [data],
    approved: Boolean,
    approvedAt: Date,
  },
  ["eventId", "kind", "version"],
);
export const Decision = record(
  "nominationDecisions",
  { eventId: key, version: Number, action: String, payload: data },
  ["eventId", "version"],
);
export const Draft = record(
  "formDraftVersions",
  {
    nomination: data,
    eventId: key,
    participantId: key,
    kind: String,
    version: Number,
    analysisVersion: Number,
    schemaId: key,
    schemaVersion: Number,
    mappingVersion: Number,
    snapshotId: key,
    fingerprint: String,
    rows: [data],
    approvedAt: Date,
  },
  ["eventId", "participantId", "kind", "version"],
);
export const Submission = record(
  "formSubmissions",
  {
    responseId: key,
    eventId: key,
    participantId: key,
    status: String,
    receipt: String,
    source: String,
    draftVersion: Number,
    submittedAt: Date,
    verifiedAt: Date,
  },
  ["responseId"],
);
export const Nomination = record(
  "nominations",
  {
    eventId: key,
    entryId: key,
    reason: String,
    evaluation: String,
    evidence: [String],
    answers: data,
    schemaId: key,
    status: String,
  },
  ["eventId"],
);
export const Run = record(
  "workflowRuns",
  {
    eventId: key,
    stage: Number,
    paused: Boolean,
    status: String,
    attempts: Number,
    deadline: Date,
  },
  ["eventId"],
);
export const Log = record("workflowLogs", {
  eventId: key,
  action: String,
  stage: Number,
});
