import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { Account, Browser } from "../models.js";
import {
  Session,
  Entry,
  Member,
  Prompt,
  Analysis,
  invalidate,
} from "./models.js";
import { id, line, prose } from "./domain.js";
import { shareUrl, importBrowserChat } from "./browser.js";
import { problem } from "./files.js";

export const checksum = (text) =>
  createHash("sha256").update(text).digest("hex");
export function composeSession(prompt, direction, context = {}) {
  const extra = Object.entries(context)
    .filter(([k, v]) => k !== "direction" && v.trim())
    .map(([k, v]) => k + ": " + v);
  return [prompt, "Direction: " + line.parse(direction), ...extra].join("\n");
}
export function classifyURL(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  if (shareUrl.safeParse(value).success) return { kind: "public", url: value };
  const m = value.match(
    /^https:\/\/gemini\.google\.com\/(?:u\/\d+\/)?app(?:\/([\w-]+))?\/?(?:\?[^#\s]*)?$/,
  );
  if (!m) return null;
  return m[1]
    ? {
        kind: "private",
        url: "https://gemini.google.com/app/" + m[1],
        conversationId: m[1],
      }
    : { kind: "home" };
}
export async function captureReference(s) {
  const v =
    s.analysisVersion &&
    (await Analysis.findOne({
      eventId: s.eventId,
      version: s.analysisVersion,
      approved: true,
    }));
  return {
    artifacts: v?.configuration?.requirements?.artifacts || [],
    eventId: s.eventId,
    session: s.id,
    entryId: s.entryId,
    accountId: s.accountId,
    browserId: s.browserId,
    browserInstanceId: s.browserInstanceId,
    conversation: s.conversation,
    analysisVersion: s.analysisVersion,
    promptId: s.promptId,
    promptVersion: s.promptVersion,
    captureStatus: s.captureStatus || "NOT_STARTED",
    captureSummary: s.captureSummary,
    lastCaptureId: s.lastCaptureId,
    lastCaptureAt: s.lastCaptureAt,
    browserProfile: s.browserProfile,
    promptChecksum: s.promptChecksum,
  };
}
export async function slot(eventId, number) {
  const used = new Set(await Session.distinct("responseNumber", { eventId }));
  if (number !== undefined) {
    if (!z.int().min(1).max(1000).safeParse(number).success)
      problem("Select a response number from 1 to 1000.");
    if (used.has(number)) problem("This response slot is already in use.");
    return number;
  }
  let n = 1;
  while (used.has(n)) n++;
  return n;
}
export async function accountInfo(accountId, author) {
  const a = await Account.findById(id.parse(String(accountId)));
  if (!a?.isActive || (author && author !== a.email))
    problem("Choose the author's active registered account.");
  const b = await Browser.findById(a.browserId);
  if (!b) problem("Browser profile unavailable.");
  return {
    accountId: a.id,
    browserId: b.id,
    browserInstanceId: b.instanceId,
    browserProfile: b.profileName,
    accountEmail: a.email,
  };
}
export async function restoreSessions() {
  await Session.init();
  const cursor = Session.find({ responseNumber: { $exists: false } })
    .sort({ createdAt: 1, _id: 1 })
    .cursor();
  for await (const s of cursor) {
    const entry = await Entry.findOne({ _id: s.entryId, eventId: s.eventId });
    if (!entry) continue;
    const p = await Prompt.findOne({ _id: entry.promptId, eventId: s.eventId });
    const responseNumber = await slot(s.eventId);
    const account = s.accountId
      ? await accountInfo(
          s.accountId,
          entry.participantId && entry.author,
        ).catch(() => ({}))
      : {};
    s.set({
      ...account,
      responseNumber,
      entryType: entry.kind,
      creativeDirection: entry.direction,
      promptId: entry.promptId,
      promptVersion: s.promptVersion || p?.version,
      analysisVersion: p?.analysisVersion,
      promptChecksum: checksum(s.prompt || ""),
    });
    if (
      s.browserChat?.source &&
      shareUrl.safeParse(s.browserChat.source).success
    )
      s.conversation.shareUrl = s.browserChat.source;
    if (s.browserChat || s.output || s.messages.length || s.status !== "QUEUED")
      s.startedAt = s.createdAt;
    s.statusHistory.push({ at: s.createdAt, status: s.status });
    entry.responseNumber = responseNumber;
    await entry.save();
    await s.save();
  }
  await disconnected();
}
export async function disconnected(browserId) {
  await Session.updateMany(
    {
      ...(browserId ? { browserId } : {}),
      status: {
        $in: [
          "PROMPT_READY",
          "CONVERSATION_LINKED",
          "OPENING_GEMINI",
          "IN_PROGRESS",
        ],
      },
    },
    {
      $set: {
        status: "BROWSER_OFFLINE",
        error: "Reconnect the paired profile and resume.",
      },
      $push: { statusHistory: { at: new Date(), status: "BROWSER_OFFLINE" } },
    },
  );
}
const correlation = z.strictObject({
  eventId: id,
  session: id,
  entryId: id,
  accountId: id,
  browserInstanceId: z.uuid(),
  requestId: z.uuid(),
  action: z.enum([
    "open",
    "resume",
    "link",
    "next",
    "capture",
    "captureResponse",
    "shared",
  ]),
});
const report = z.object({
  ref: correlation,
  email: z.email(),
  url: z.string().max(2048),
  tabId: z.int().nonnegative(),
  verified: z.literal(true),
});
function association(s, m, manual = false) {
  const info = classifyURL(m.url);
  if (!info || info.kind === "public" || m.email !== s.accountEmail)
    problem("Gemini account or conversation unavailable.");
  if (
    s.conversation.conversationId &&
    info.conversationId !== s.conversation.conversationId
  )
    problem("Conversation changed. Resume the original session.");
  const now = new Date();
  if (info.kind === "private") {
    s.conversation.url = info.url;
    s.conversation.conversationId = info.conversationId;
    s.conversation.linkedAt ??= now;
    if (manual) s.conversation.manual = true;
  }
  s.conversation.lastObservedAt = now;
  s.conversation.identityVerifiedAt = now;
  s.conversation.lastKnownTabId = m.tabId;
}
export async function observe(browser, m) {
  const parsed = report.safeParse(m);
  if (!parsed.success) return false;
  const msg = parsed.data,
    r = msg.ref;
  if (
    !["open", "resume", "link"].includes(r.action) ||
    r.browserInstanceId !== browser.instanceId ||
    classifyURL(msg.url)?.kind !== "private"
  )
    return false;
  const filter = {
    _id: r.session,
    eventId: r.eventId,
    entryId: r.entryId,
    accountId: r.accountId,
    launchId: r.requestId,
    launchAction: r.action,
    browserId: browser.id,
    browserInstanceId: r.browserInstanceId,
    accountEmail: msg.email,
    "conversation.lastKnownTabId": msg.tabId,
    status: { $nin: ["CANCELLED", "COMPLETED", "OPENING_GEMINI"] },
  };
  const s = await Session.findOne(filter);
  if (
    !s ||
    !(await Account.exists({
      _id: s.accountId,
      email: msg.email,
      browserId: browser.id,
      isActive: true,
    }))
  )
    return false;
  if (s.entryType === "PARTICIPANT") {
    const entry = await Entry.findOne({ _id: s.entryId, eventId: s.eventId });
    if (
      !entry ||
      !(await Member.exists({
        eventId: s.eventId,
        participantId: entry.participantId,
        email: msg.email,
        consent: true,
      }))
    )
      return false;
  }
  const before = s.conversation.conversationId;
  association(s, msg);
  const update = { $set: { conversation: s.conversation } };
  if (["PROMPT_READY", "IN_PROGRESS", "BROWSER_OFFLINE"].includes(s.status)) {
    update.$set.status = "CONVERSATION_LINKED";
    update.$set.error = "";
    update.$push = {
      statusHistory: { status: "CONVERSATION_LINKED", at: new Date() },
    };
  }
  const saved = !!(
    await Session.updateOne({ ...filter, status: s.status }, update)
  ).matchedCount;
  if (saved && before !== s.conversation.conversationId)
    await invalidate(s.id, "Private conversation changed");
  return saved;
}
export async function dispatch(e, s, entry, body, clientFor, changed) {
  const action = body.action === "open" && s.launchId ? "resume" : body.action;
  const launch = ["open", "link", "resume"].includes(action);
  const info = await accountInfo(
    s.accountId,
    entry.kind === "PARTICIPANT" ? entry.author : null,
  );
  if (
    (s.browserInstanceId && s.browserInstanceId !== info.browserInstanceId) ||
    (s.accountEmail && s.accountEmail !== info.accountEmail)
  )
    problem("Account association changed. Check the selected profile.");
  s.set(info);
  const c = clientFor(s.browserId);
  const fail = async (message, status = "FAILED") => {
    s.status = status;
    s.error = message;
    await s.save();
    changed();
    problem(message);
  };
  if (!c)
    return fail(
      "Open the selected browser profile to reconnect.",
      "BROWSER_OFFLINE",
    );
  const modern = c.handshake.auth.geminiSessions === true;
  if (!modern && !(action === "shared" && c.handshake.auth.geminiWorkspace))
    return fail("Reload MeetAutomation in the paired browser profile.");
  const source = action === "shared" ? shareUrl.parse(body.source) : "";
  const message = action === "next" ? prose.min(1).parse(body.message) : "";
  const link = action === "link" ? classifyURL(body.url) : null;
  if (
    action === "link" &&
    (link?.kind !== "private" || body.confirmed !== true)
  )
    problem(
      "Confirm ownership and provide a private Gemini /app/ conversation URL.",
    );
  if (
    link &&
    s.conversation.conversationId &&
    link.conversationId !== s.conversation.conversationId
  )
    problem("This response is already linked to another conversation.");
  if (
    link &&
    (await Session.exists({
      _id: { $ne: s.id },
      "conversation.conversationId": link.conversationId,
    }))
  )
    problem("This conversation already belongs to another response.");
  const ref = correlation.parse({
    eventId: e.id,
    session: s.id,
    entryId: String(s.entryId),
    accountId: info.accountId,
    browserInstanceId: info.browserInstanceId,
    action,
    requestId: randomUUID(),
  });
  if (launch) {
    s.status = "OPENING_GEMINI";
    s.error = "";
    s.startedAt ??= new Date();
    await s.save();
    changed();
  }
  const job = {
    ref,
    session: s.id,
    action,
    email: info.accountEmail,
    source,
    message,
    prompt: source ? "" : s.prompt,
    captureStatus: s.captureStatus || "NOT_STARTED",
    captureSummary: s.captureSummary,
    lastCaptureId: s.lastCaptureId,
    lastCaptureAt: s.lastCaptureAt,
    browserProfile: s.browserProfile,
    promptChecksum: s.promptChecksum,
    eventName: e.name,
    responseNumber: s.responseNumber,
    url: link?.url || s.conversation.url || "",
    manual: !!(link || s.conversation.manual),
    categories: body.categories,
    authorizeShare: body.authorizeShare === true,
    includeMedia: body.includeMedia !== false,
  };
  const result = await c
    .timeout(action === "captureResponse" ? 45000 : 30000)
    .emitWithAck("geminiWorkspace", job)
    .catch(() => null);
  if (clientFor(s.browserId) !== c)
    return fail(
      "Profile disconnected. Reconnect and retry.",
      "BROWSER_OFFLINE",
    );
  if (
    !result ||
    (modern && Object.entries(ref).some(([k, v]) => result.ref?.[k] !== v))
  )
    return fail("No matching acknowledgement. Reload the extension and retry.");
  if (result.error)
    return fail(
      String(result.error).slice(0, 320),
      result.login ? "LOGIN_REQUIRED" : "REVIEW_REQUIRED",
    );
  if (action === "captureResponse") {
    return result;
  }
  if (source || action === "capture") {
    await importBrowserChat(e, s, entry, result.turns, source);
    if (source) s.conversation.shareUrl = source;
    return;
  }
  if (!result.ready) return fail("The extension did not confirm readiness.");
  if (launch) {
    try {
      const m = report.parse(result);
      if (job.url && classifyURL(m.url)?.url !== job.url)
        problem("Wrong conversation.");
      if (action === "link" && classifyURL(m.url)?.kind !== "private")
        problem("Private conversation unavailable.");
      association(s, m, action === "link");
      s.launchId = ref.requestId;
      s.launchAction = action;
      s.status = s.conversation.url ? "CONVERSATION_LINKED" : "PROMPT_READY";
      s.error = "";
    } catch {
      return fail(
        "Could not verify the account and private Gemini route.",
        "REVIEW_REQUIRED",
      );
    }
  }
}
