import mongoose from "mongoose";
import { names, login, states, url } from "./domain.js";
const req = (type, extra = {}) => ({ type, required: true, ...extra });
const choice = (values) => req(String, { enum: values });
const ref = (name) => req(mongoose.Schema.Types.ObjectId, { ref: name });
function model(name, fields, index, options = {}) {
  const schema = new mongoose.Schema(fields, { timestamps: true });
  if (index) schema.index(index, { unique: true, ...options });
  return mongoose.model(name, schema);
}
export const Browser = model("Browser", {
  instanceId: req(String, { unique: true }),
  name: choice(names),
  profileName: req(String),
  mode: choice(["MULTI_PROFILE", "MULTI_ACCOUNT"]),
  connectionStatus: choice(["ONLINE", "OFFLINE"]),
  lastConnectedAt: Date,
  lastHeartbeat: Date,
});
export const Account = model(
  "Account",
  {
    browserId: ref("Browser"),
    email: req(String, { lowercase: true, match: /^.+@.+[.].+$/ }),
    displayName: req(String),
    loginStatus: choice(login),
    lastVerifiedAt: Date,
    isActive: Boolean,
  },
  { browserId: 1, email: 1 },
);
export const Meeting = model(
  "Meeting",
  {
    meetingUrl: req(String, { validate: (v) => url.safeParse(v).success }),
    meetingCode: req(String),
    startedAt: req(Date, { index: true }),
    completedAt: Date,
    timeout: req(Number, { min: 5 }),
    concurrency: req(Number, { min: 1 }),
    status: choice(["RUNNING", "COMPLETED", "CANCELLED"]),
  },
  { meetingCode: 1 },
  { partialFilterExpression: { status: "RUNNING" } },
);
export const Participant = model(
  "MeetingParticipant",
  {
    meetingId: ref("Meeting"),
    accountId: ref("Account"),
    browserId: ref("Browser"),
    email: req(String),
    browser: req(String),
    profile: req(String),
    status: choice(states),
    joinedAt: Date,
    leftAt: Date,
    tabClosedAt: Date,
    attemptCount: { type: Number, default: 0 },
    retryUntil: Date,
    recheckAt: { type: Date, index: true },
    recheckNote: String,
    checkedAt: Date,
    priorAttempts: [
      {
        status: String,
        errorMessage: String,
        endedAt: Date,
        joinedAt: Date,
        leftAt: Date,
      },
    ],
    errorMessage: String,
  },
  { meetingId: 1, accountId: 1 },
);
export const Settings = model("Settings", {
  timeout: Number,
  concurrency: Number,
  paths: { type: Map, of: String },
});
