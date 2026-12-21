import mongoose from "mongoose";
const key = mongoose.Schema.Types.ObjectId,
  data = mongoose.Schema.Types.Mixed;
function record(collection, fields, unique) {
  const schema = new mongoose.Schema(fields, {
    timestamps: true,
    strict: "throw",
    collection,
  });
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
  ambassadorId: key,
});
export const Document = record("eventDocuments", {
  eventId: key,
  role: String,
  file: data,
  pages: [data],
  status: String,
});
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
  { eventId: key, version: Number, text: String, approved: Boolean },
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
  },
  ["eventId", "participantId"],
);
export const Entry = record("participantEntries", {
  eventId: key,
  participantId: key,
  author: String,
  kind: String,
  direction: String,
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
  type: String,
  title: String,
  text: String,
  prompt: String,
  url: String,
  file: data,
  tool: String,
  verified: Boolean,
  history: [data],
});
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
  },
  ["eventId", "participantId", "kind"],
);
export const Submission = record(
  "formSubmissions",
  {
    responseId: key,
    eventId: key,
    participantId: key,
    status: String,
    receipt: String,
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
