import express from "express";
import { z } from "zod";
import * as db from "./models.js";
import { Meeting, Participant as Attendance, Account } from "../models.js";
import {
  id,
  line,
  prose,
  link,
  optionalLink,
  eventInput,
  analysis,
  master,
  kinds,
  invalidFields,
  completeness,
  stages,
} from "./domain.js";
import {
  saveFile,
  bytesFor,
  extract,
  importPeople,
  person,
  problem,
} from "./files.js";
import { analyze } from "./ai.js";
import { chat, syncFeedback } from "./chat.js";
import { importBrowserChat, shareUrl } from "./browser.js";
import { localAnalysis } from "./local-analysis.js";
const answers = z.record(
  z.string().regex(/^[A-Za-z][\w-]{0,63}$/),
  z.unknown(),
);
const role = z.enum(["theme", "activity", ...kinds]);
const raw = express.raw({ type: "application/octet-stream", limit: "24mb" });
async function owned(model, eventId, key) {
  return (
    (await model.findOne({ _id: id.parse(key), eventId })) ||
    problem("Record belongs to another event or is missing.")
  );
}
export function monthlyRouter(changed, clientFor) {
  const router = express.Router();
  router.use(express.json({ limit: "1mb" }));
  const locks = new Map();
  function route(method, path, fn, binary = false) {
    router[method](path, ...(binary ? [raw] : []), async (req, res, next) => {
      const key = req.params.event || "list";
      const execute = async () => {
        const event = req.params.event
          ? await db.Event.findById(id.parse(key))
          : null;
        if (req.params.event && !event) problem("Event unavailable.");
        const result = await fn(req, res, event);
        if (method !== "get") {
          if (event)
            await db.Log.create({
              eventId: event.id,
              action: path.endsWith("/sessions/:key")
                ? "Gemini · " + req.body.action
                : path.split("/").at(-1),
            });
          changed();
        }
        if (!res.headersSent) res.json(result ?? { ok: true });
      };
      try {
        if (method === "get") await execute();
        else {
          const task = (locks.get(key) || Promise.resolve())
            .catch(() => {})
            .then(execute);
          locks.set(key, task);
          try {
            await task;
          } finally {
            if (locks.get(key) === task) locks.delete(key);
          }
        }
      } catch (err) {
        next(err);
      }
    });
  }
  route("get", "/", () => db.Event.find().sort({ month: -1, createdAt: -1 }));
  route("post", "/", async (r) => {
    const input = eventInput.parse(r.body);
    if (input.meetingId) {
      const m = await Meeting.findById(input.meetingId);
      if (!m || (input.meetUrl && m.meetingUrl !== input.meetUrl))
        problem("Select the matching meeting.");
      input.meetUrl = m.meetingUrl;
    }
    const e = await db.Event.create(input);
    await db.Run.create({
      eventId: e.id,
      stage: 0,
      status: stages[0],
      paused: false,
      attempts: 0,
    });
    return e;
  });
  route("get", "/:event", async (r, res, e) => {
    const pairs = await Promise.all(
      Object.entries(db)
        .filter(([k]) => !["Event", "Person", "Ambassador"].includes(k))
        .map(async ([k, M]) => [
          k,
          await M.find({ eventId: e.id }).sort({ createdAt: -1 }),
        ]),
    );
    return {
      event: e,
      ...Object.fromEntries(pairs),
      ambassador: e.ambassadorId
        ? await db.Ambassador.findById(e.ambassadorId)
        : null,
      attendance: e.meetingId
        ? await Attendance.find({
            meetingId: e.meetingId,
            joinedAt: { $ne: null },
          }).select("email joinedAt leftAt")
        : [],
    };
  });
  route("post", "/:event/configuration", async (r, res, e) => {
    const config = eventInput
      .pick({
        date: true,
        meetUrl: true,
        meetingId: true,
        preUrl: true,
        feedbackUrl: true,
        nominationUrl: true,
        instructions: true,
      })
      .partial()
      .parse(r.body);
    if (config.meetingId) {
      const m = await Meeting.findById(config.meetingId);
      if (!m || (config.meetUrl && m.meetingUrl !== config.meetUrl))
        problem("Select the matching meeting.");
      config.meetUrl = m.meetingUrl;
    }
    if (
      e.meetingId &&
      !config.meetingId &&
      config.meetUrl &&
      e.meetUrl !== config.meetUrl
    )
      problem("Choose a matching meeting record.");
    if (
      config.instructions !== undefined &&
      config.instructions !== e.instructions
    )
      e.approved = false;
    return e.set(config).save();
  });
  route("post", "/:event/ambassador", async (r, res, e) => {
    const p = z
      .object({ name: line, email: z.email().toLowerCase(), gid: line })
      .parse(r.body);
    const a = await db.Ambassador.findOneAndUpdate(
      p,
      { $setOnInsert: p },
      { upsert: true, new: true },
    );
    e.ambassadorId = a.id;
    await e.save();
  });
  route(
    "post",
    "/:event/documents",
    async (r, res, e) => {
      const kind = role.parse(r.query.role);
      const file = await saveFile(e.id, r.body, r.query.name, true);
      const prev = await db.Document.findOne({
        eventId: e.id,
        role: kind,
        "file.hash": file.hash,
      });
      if (prev && prev.pages.length && r.query.reprocess !== "1") return prev;
      const d =
        prev ||
        (await db.Document.create({
          eventId: e.id,
          role: kind,
          file,
          status: "PROCESSING",
        }));
      try {
        d.pages = await extract(r.body, file.mime);
        d.status = d.pages.some((p) => !p.text.trim() || p.confidence < 0.8)
          ? "REVIEW_REQUIRED"
          : "EXTRACTED";
      } catch {
        d.status = "EXTRACTION_FAILED";
      }
      await d.save();
      e.approved = false;
      await e.save();
      return d;
    },
    true,
  );
  async function persistAnalysis(e, out, approved) {
    for (const kind of kinds) {
      const version =
        (await db.Schema.countDocuments({ eventId: e.id, kind })) + 1;
      await db.Schema.create({
        eventId: e.id,
        kind,
        version,
        fields: out.forms[kind].map((f) => ({
          ...f,
          review: approved ? "APPROVED" : "PENDING",
        })),
        approved,
      });
    }
    e.requirements = out.requirements;
    e.approved = approved;
    await e.save();
  }
  route("post", "/:event/analyze", async (r, res, e) =>
    persistAnalysis(
      e,
      await analyze(e, await db.Document.find({ eventId: e.id })),
      false,
    ),
  );
  route("post", "/:event/local-analysis", async (r, res, e) =>
    persistAnalysis(
      e,
      localAnalysis(e, await db.Document.find({ eventId: e.id })),
      false,
    ),
  );
  route("post", "/:event/requirements", async (r, res, e) =>
    persistAnalysis(e, analysis.parse(r.body), true),
  );
  route("post", "/:event/draft-requirements", async (r, res, e) =>
    persistAnalysis(e, analysis.parse(r.body), false),
  );
  route("post", "/:event/prompts", async (r, res, e) => {
    if (!e.approved) problem("Approve the event requirements first.");
    const fields = await db.Schema.findOne({
      eventId: e.id,
      kind: "feedback",
    }).sort({ version: -1 });
    const text = z
      .string()
      .trim()
      .min(1)
      .max(64000)
      .parse(
        r.body.text ||
          [
            master(e.requirements),
            "Feedback questions for personal review:",
            ...fields.fields.map((f) => f.question),
          ].join("\n"),
      );
    return db.Prompt.create({
      eventId: e.id,
      version: (await db.Prompt.countDocuments({ eventId: e.id })) + 1,
      text,
      approved: r.body.approved === true,
    });
  });
  async function enroll(e, p) {
    const identity = await db.Person.findOneAndUpdate(
      { email: p.email },
      { $setOnInsert: { email: p.email } },
      { upsert: true, new: true },
    );
    return db.Member.findOneAndUpdate(
      { eventId: e.id, participantId: identity.id },
      {
        $set: { email: p.email, name: p.name, consent: p.consent, profile: p },
      },
      { upsert: true, new: true },
    );
  }
  route("post", "/:event/participants", (r, res, e) =>
    enroll(e, person.parse(r.body)),
  );
  route(
    "post",
    "/:event/import",
    async (r, res, e) => {
      const people = await importPeople(r.body, r.query.format);
      const existing = await db.Member.find({
        eventId: e.id,
        email: { $in: people.map((p) => p.email) },
      }).select("email name");
      if (r.query.preview === "1")
        return { people, existing: existing.map((p) => p.email) };
      if (
        existing.some(
          (p) => people.find((row) => row.email === p.email)?.name !== p.name,
        )
      )
        problem(
          "Conflicting names for a registered email. Resolve the profile first.",
        );
      for (const p of people) await enroll(e, p);
      return { count: people.length };
    },
    true,
  );
  route("post", "/:event/sessions", async (r, res, e) => {
    const p = await owned(db.Prompt, e.id, r.body.promptId);
    if (!p.approved) problem("Select an approved prompt.");
    const parsed = line.safeParse(r.body.direction);
    if (!parsed.success)
      problem(
        "Enter a creative direction of 1–500 characters. The approved prompt is included automatically.",
      );
    const direction = parsed.data;
    let author, member;
    if (r.body.memberId) {
      member = await owned(db.Member, e.id, r.body.memberId);
      if (!member.consent) problem("Participant consent required.");
      author = member.email;
    } else author = "Administrator demonstration";
    let account;
    if (r.body.accountId) {
      account = await Account.findById(id.parse(r.body.accountId));
      if (!account?.isActive || (member && member.email !== account.email))
        problem("Authorized account mismatch.");
    }
    const entry = await db.Entry.create({
      eventId: e.id,
      participantId: member?.participantId,
      kind: member ? "PARTICIPANT" : "DEMONSTRATION",
      author,
      direction,
      promptId: p.id,
    });
    return db.Session.create({
      eventId: e.id,
      entryId: entry.id,
      accountId: account?.id,
      prompt: p.text + "\nDirection: " + direction,
      status: "QUEUED",
    });
  });
  route("post", "/:event/sessions/:key", async (r, res, e) => {
    const s = await owned(db.Session, e.id, r.params.key);
    const action = z
      .enum([
        "open",
        "next",
        "capture",
        "shared",
        "paste",
        "account",
        "generate",
        "reply",
        "remaining",
        "extract",
        "collect",
        "cancel",
        "verify",
      ])
      .parse(r.body.action);
    const entry = await owned(db.Entry, e.id, String(s.entryId));
    if (s.status === "CANCELLED") problem("This session was cancelled.");
    if (
      entry.kind === "PARTICIPANT" &&
      !(await db.Member.exists({
        eventId: e.id,
        participantId: entry.participantId,
        email: entry.author,
        consent: true,
      }))
    )
      problem("Check participant consent and email.");
    if (action === "account") {
      const account = await Account.findById(id.parse(r.body.accountId));
      if (
        !account?.isActive ||
        (entry.kind === "PARTICIPANT" && entry.author !== account.email)
      )
        problem("Select the author's active account.");
      s.accountId = account.id;
    }
    if (
      entry.verified &&
      ["shared", "capture", "paste", "next"].includes(action)
    )
      problem("This entry is verified.");
    if (action === "paste") {
      const source = r.body.source ? shareUrl.parse(r.body.source) : "";
      const content = z.string().trim().min(1).max(180000).parse(r.body.output);
      let turns = [{ role: "assistant", content }];
      if (content.startsWith("[")) {
        try {
          const parsed = JSON.parse(content);
          if (Array.isArray(parsed) && parsed[0]?.role) turns = parsed;
        } catch {
          /* A timestamped script can also begin with a bracket. */
        }
      }
      await importBrowserChat(e, s, entry, turns, source);
    }
    if (["open", "next", "capture", "shared"].includes(action)) {
      if (!s.accountId)
        problem("Choose a Google account in this session first.");
      const a = s.accountId && (await Account.findById(s.accountId));
      if (
        !a?.isActive ||
        (entry.kind === "PARTICIPANT" && entry.author !== a.email)
      )
        problem("Check the linked Google account.");
      const c = a?.isActive && clientFor(a.browserId);
      if (!c)
        problem("The selected profile is offline. Open its browser first.");
      if (!c.handshake?.auth?.geminiWorkspace)
        problem(
          "Reload MeetAutomation 2.1.0 in the selected profile and allow Gemini site access.",
        );
      const source = action === "shared" ? shareUrl.parse(r.body.source) : "";
      const message =
        action === "next" ? prose.min(1).parse(r.body.message) : "";
      const opened = await c
        .timeout(35000)
        .emitWithAck("geminiWorkspace", {
          email: a.email,
          session: s.id,
          action,
          source,
          message,
          prompt: source ? "" : s.prompt,
        })
        .catch(() => null);
      if (opened === null)
        problem(
          "No response. Reload MeetAutomation 2.1.0 in the selected profile.",
        );
      if (opened?.error) problem(String(opened.error).slice(0, 300));
      if (source || action === "capture")
        await importBrowserChat(e, s, entry, opened?.turns, source);
      else if (!opened?.ready)
        problem("Check the signed-in Google account and retry.");
      else if (!s.output && !s.browserChat) s.status = "WAITING_FOR_USER";
    }
    if (["generate", "reply", "remaining", "extract"].includes(action)) {
      if (entry.verified) problem("This entry is verified.");
      if (r.body.turn !== undefined && r.body.turn !== s.messages.length)
        problem("Conversation updated. Refresh before sending.");
      if (action === "reply" && !r.body.message?.trim())
        problem("Enter your reply.");
      s.status = "GENERATING";
      await s.save();
      changed();
      try {
        await chat(e, s, entry, action, r.body.message);
      } catch (err) {
        s.status = "FAILED";
        s.error = err.public ? err.message : "Generation failed";
        await s.save();
        throw err;
      }
    }
    if (action === "collect") {
      if (!s.messages.length && s.output)
        s.messages.push({ role: "assistant", content: s.output });
      s.output = z.string().min(1).max(60000).parse(r.body.output);
      s.messages.push({ role: "assistant", content: s.output });
      s.status = "COLLECTING_ARTIFACTS";
    }
    if (action === "cancel") s.status = "CANCELLED";
    if (action === "verify") {
      if (!e.approved || !e.requirements?.deliverables?.length)
        problem("Approve at least one required deliverable first.");
      const missing = completeness(
        e.requirements,
        await db.Artifact.find({ eventId: e.id, entryId: entry.id }),
      );
      if (missing.length)
        problem("Missing verified artifacts: " + missing.join(", "));
      entry.verified = true;
      await entry.save();
      s.status = "COMPLETED";
    }
    await s.save();
    if (!["open", "next", "account", "cancel"].includes(action))
      await syncFeedback(e, entry);
    return s;
  });
  route("post", "/:event/artifacts", async (r, res, e) => {
    const data = z
      .object({
        sessionId: id,
        title: line,
        type: line,
        tool: line,
        text: prose.default(""),
        prompt: prose.default(""),
        url: optionalLink,
      })
      .parse(r.body);
    const s = await owned(db.Session, e.id, data.sessionId);
    const entry = await owned(db.Entry, e.id, String(s.entryId));
    return db.Artifact.create({
      ...data,
      eventId: e.id,
      entryId: entry.id,
      participantId: entry.participantId,
      verified: false,
    });
  });
  route(
    "post",
    "/:event/artifacts/:key/file",
    async (r, res, e) => {
      const a = await owned(db.Artifact, e.id, r.params.key);
      const file = await saveFile(e.id, r.body, r.query.name);
      if (a.file?.hash === file.hash) return a;
      if (a.file) a.history.push(a.file);
      a.file = file;
      a.verified = false;
      await db.Entry.updateOne({ _id: a.entryId }, { verified: false });
      return a.save();
    },
    true,
  );
  route("post", "/:event/artifacts/:key/verify", async (r, res, e) => {
    const a = await owned(db.Artifact, e.id, r.params.key);
    if (!a.file && !a.text && !a.url) problem("Supply actual content first.");
    a.verified = true;
    await a.save();
    await syncFeedback(e, await owned(db.Entry, e.id, String(a.entryId)));
    return a;
  });
  route("get", "/:event/files/:group/:key", async (r, res, e) => {
    const model = r.params.group === "document" ? db.Document : db.Artifact;
    const a = await owned(model, e.id, r.params.key);
    if (!a.file) problem("File unavailable.");
    res
      .set("X-Content-Type-Options", "nosniff")
      .attachment(a.file.name)
      .type(a.file.mime)
      .send(await bytesFor(e.id, a.file));
  });
  route("post", "/:event/forms", async (r, res, e) => {
    const { memberId, kind, values, action, receipt } = z
      .object({
        memberId: id,
        kind: z.enum(["pre", "feedback"]),
        values: answers.default({}),
        action: z.enum(["draft", "confirm", "submitted", "verified"]),
        receipt: prose.default(""),
      })
      .parse(r.body);
    const member = await owned(db.Member, e.id, memberId);
    if (!member.consent) problem("Participant consent required.");
    const filter = { eventId: e.id, participantId: member.participantId, kind };
    const previous = await db.Response.findOne(filter);
    const schema = previous
      ? await db.Schema.findById(previous.schemaId)
      : await db.Schema.findOne({ eventId: e.id, kind, approved: true }).sort({
          version: -1,
        });
    if (!schema?.fields.length)
      problem("Approve a populated form schema first.");
    if (["submitted", "verified"].includes(action)) {
      if (
        !receipt.trim() ||
        previous?.status !==
          (action === "submitted" ? "PARTICIPANT_CONFIRMED" : "SUBMITTED")
      )
        problem("Record the preceding confirmation and supply evidence.");
      const status = action.toUpperCase();
      await db.Submission.findOneAndUpdate(
        { responseId: previous.id },
        {
          $set: {
            eventId: e.id,
            participantId: member.participantId,
            receipt,
            status,
            [action === "verified" ? "verifiedAt" : "submittedAt"]: new Date(),
          },
        },
        { upsert: true },
      );
      previous.status = status;
      return previous.save();
    }
    if (["SUBMITTED", "VERIFIED"].includes(previous?.status))
      problem("Submission already recorded.");
    const entry = await db.Entry.findOne({
      ...(kind === "feedback" && previous?.entryId
        ? { _id: previous.entryId }
        : {}),
      eventId: e.id,
      participantId: member.participantId,
      ...(action === "draft" && previous?.entryId ? {} : { verified: true }),
    });
    if (kind === "feedback" && !entry)
      problem("Verify this participant's entry first.");
    const artifacts = entry
      ? await db.Artifact.find({
          entryId: entry.id,
          ...(entry.verified ? { verified: true } : {}),
        })
      : [];
    const ambassador =
      e.ambassadorId && (await db.Ambassador.findById(e.ambassadorId));
    const mapped = {};
    for (const f of schema.fields) {
      let value = values[f.id] ?? previous?.answers?.[f.id];
      if (f.source === "PARTICIPANT_PROFILE") value = member.profile[f.mapping];
      if (f.source === "AMBASSADOR_PROFILE") value = ambassador?.[f.mapping];
      if (f.source === "EVENT_CONFIGURATION") value = e[f.mapping];
      if (f.source === "GENERATED_ARTIFACT") {
        const a = artifacts.find((a) => a.title === f.artifact);
        value = a?.url || a?.text;
      }
      if (value != null) mapped[f.id] = value;
    }
    const missing = invalidFields(schema.fields, mapped);
    if (action === "confirm" && missing.length)
      problem("Missing or invalid: " + missing.join(", "));
    return db.Response.findOneAndUpdate(
      filter,
      {
        $set: {
          schemaId: schema.id,
          entryId: kind === "feedback" ? entry.id : null,
          email: member.email,
          answers: mapped,
          missing,
          status: missing.length
            ? "MISSING_INFORMATION"
            : action === "confirm"
              ? "PARTICIPANT_CONFIRMED"
              : "READY_FOR_REVIEW",
        },
      },
      { upsert: true, new: true },
    );
  });
  route("post", "/:event/nomination", async (r, res, e) => {
    const data = z
      .object({
        entryId: id,
        reason: line,
        evaluation: line,
        evidence: z.array(link).min(1),
        answers,
      })
      .parse(r.body);
    const entry = await owned(db.Entry, e.id, data.entryId);
    if (new Set(data.evidence).size < (e.requirements?.minimumEvidence || 1))
      problem("Supply the required number of distinct event evidence links.");
    if (entry.kind !== "PARTICIPANT" || !entry.verified)
      problem("Select a verified participant entry.");
    const member = await db.Member.findOne({
      eventId: e.id,
      participantId: entry.participantId,
    });
    if (
      !member?.consent ||
      !e.meetingId ||
      !(await Attendance.exists({
        meetingId: e.meetingId,
        email: member.email,
        joinedAt: { $ne: null },
      }))
    )
      problem("Verified attendance and consent required.");
    if (
      (await db.Response.countDocuments({
        eventId: e.id,
        participantId: member.participantId,
        status: "VERIFIED",
      })) !== 2
    )
      problem("Verify both form submissions.");
    if (
      completeness(
        e.requirements,
        await db.Artifact.find({ entryId: entry.id }),
      ).length
    )
      problem("Incomplete artifact evidence.");
    const schema = await db.Schema.findOne({
      eventId: e.id,
      kind: "nomination",
      approved: true,
    }).sort({ version: -1 });
    if (
      !(await db.Response.exists({
        eventId: e.id,
        participantId: member.participantId,
        kind: "feedback",
        entryId: entry.id,
        status: "VERIFIED",
      }))
    )
      problem("Select the entry confirmed in this participant's feedback.");
    const ambassador =
      e.ambassadorId && (await db.Ambassador.findById(e.ambassadorId));
    const artifacts = await db.Artifact.find({
      eventId: e.id,
      entryId: entry.id,
      verified: true,
    });
    for (const f of schema?.fields || []) {
      if (f.source === "AMBASSADOR_PROFILE")
        data.answers[f.id] = ambassador?.[f.mapping];
      if (f.source === "PARTICIPANT_PROFILE")
        data.answers[f.id] = member.profile[f.mapping];
      if (f.source === "GENERATED_ARTIFACT") {
        const a = artifacts.find((a) => a.title === f.artifact);
        if (f.type === "file" && a?.file) {
          await bytesFor(e.id, a.file);
          data.answers[f.id] = "artifact:" + a.id;
        } else data.answers[f.id] = a?.url || a?.text;
      }
    }
    if (
      !schema?.fields.length ||
      invalidFields(
        schema.fields.filter(
          (f) =>
            !(
              f.type === "file" &&
              f.source === "GENERATED_ARTIFACT" &&
              artifacts.some(
                (a) => a.file && data.answers[f.id] === "artifact:" + a.id,
              )
            ),
        ),
        data.answers,
      ).length
    )
      problem("Complete the reviewed nomination fields.");
    return db.Nomination.findOneAndUpdate(
      { eventId: e.id },
      { ...data, schemaId: schema.id, status: "READY_FOR_REVIEW" },
      { upsert: true, new: true },
    );
  });
  route("post", "/:event/workflow", async (r, res, e) => {
    const w = await db.Run.findOne({ eventId: e.id });
    const action = z
      .enum(["advance", "pause", "resume", "cancel", "retry"])
      .parse(r.body.action);
    if (["CANCELLED", "COMPLETED"].includes(w.status))
      problem("Workflow ended.");
    if (action === "cancel") w.status = "CANCELLED";
    else if (action === "pause") w.paused = true;
    else if (action === "resume") w.paused = false;
    else if (action === "retry") {
      if (w.attempts >= 3) problem("Review this checkpoint.");
      w.attempts++;
      w.deadline = new Date(Date.now() + 86400000);
    } else {
      if (w.paused || (w.deadline && w.deadline < Date.now()))
        problem("Resume or retry this checkpoint first.");
      const checks = [
        true,
        !!e.requirements,
        e.approved,
        await db.Prompt.exists({ eventId: e.id, approved: true }),
        await db.Entry.exists({ eventId: e.id, kind: "DEMONSTRATION" }),
        await db.Member.exists({ eventId: e.id }),
        await db.Entry.exists({
          eventId: e.id,
          kind: "PARTICIPANT",
          verified: true,
        }),
        await db.Response.exists({ eventId: e.id }),
        await db.Response.exists({ eventId: e.id, status: "VERIFIED" }),
        await db.Nomination.exists({ eventId: e.id }),
        await db.Nomination.exists({ eventId: e.id }),
      ];
      if (!checks[w.stage]) problem("Complete the current checkpoint first.");
      w.stage++;
      w.status = stages[w.stage];
      w.attempts = 0;
      w.deadline = new Date(Date.now() + 86400000);
    }
    return w.save();
  });
  return router;
}
