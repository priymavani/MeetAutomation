import { installBest } from "./best.js";
import {
  slot,
  accountInfo,
  composeSession,
  checksum,
  dispatch,
  captureReference,
} from "./sessions.js";
import {
  createPrompt,
  approvePrompt,
  current,
  sessionContext,
} from "./prompts.js";
import express from "express";
import { z } from "zod";
import * as db from "./models.js";
import { Meeting, Participant as Attendance } from "../models.js";
import {
  id,
  line,
  prose,
  link,
  optionalLink,
  eventInput,
  master,
  invalidFields,
  completeness,
  stages,
} from "./domain.js";
import {
  saveFile,
  saveResponseFile,
  bytesFor,
  importPeople,
  person,
  problem,
} from "./files.js";
import {
  captureCategories,
  runCaptureWorkflow,
  reextractCapture,
  exportCaptureMarkdown,
  loadRequirements,
} from "./capture.js";
import { classifyLink } from "./links.js";
import { computeWorkflowStatus } from "./workflow.js";
import { createBackupArchive } from "./backup.js";
import { logEvent } from "./logger.js";
import {
  ensureDefaultTemplate,
  saveTemplateVersion,
  approveTemplateById,
} from "./templates.js";
import { installForms, decorate } from "./form-routes.js";
import { saveProfile } from "./roster.js";
import { verify } from "./verification.js";
import { validateEvidence } from "./validators.js";
import { vision } from "./ai.js";
import { roles } from "./analysis.js";
import { processDocument, runAnalysis, preserveLegacy } from "./pipeline.js";
import { chat, syncFeedback } from "./chat.js";
import { importBrowserChat, shareUrl } from "./browser.js";

const answers = z.record(
  z.string().regex(/^[A-Za-z][\w-]{0,63}$/),
  z.unknown(),
);
const role = z.enum(Object.keys(roles));
const raw = express.raw({ type: "application/octet-stream", limit: "24mb" });
async function owned(model, eventId, key) {
  return (
    (await model.findOne({ _id: id.parse(key), eventId })) ||
    problem("Record belongs to another event or is missing.")
  );
}
export function monthlyRouter(changed, clientFor) {
  const router = express.Router();
  router.use("/:event/roster/import", express.json({ limit: "6mb" }));
  router.use(express.json({ limit: "1mb" }));
  const locks = new Map(),
    verifying = new Map(),
    generating = new Map();
  function route(method, path, fn, binary = false) {
    router[method](path, ...(binary ? [raw] : []), async (req, res, next) => {
      const key = req.params.event || "list";
      const lock = path.startsWith("/:event/sessions/:key")
        ? key + ":" + req.params.key
        : key;
      const parallel =
        path.endsWith("/verification/cancel") ||
        (method === "get" && path.includes("/verification"));
      if (!parallel && lock !== key && locks.has(lock))
        return res.status(409).json({
          error: "This response is busy. Wait for its current action.",
        });
      if (
        locks.has(key) &&
        [
          "/:event/analyze",
          "/:event/local-analysis",
          "/:event/prompts",
        ].includes(path)
      )
        return res.status(409).json({
          error: "This event is busy. Wait for processing to finish.",
        });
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
                : path.includes("/capture")
                  ? "Capture · " + path.split("/").at(-1)
                  : path.split("/").at(-1),
            });
          changed();
        }
        if (!res.headersSent) res.json(result ?? { ok: true });
      };
      try {
        if (method === "get" || parallel) await execute();
        else {
          const task = (locks.get(lock) || Promise.resolve())
            .catch(() => {})
            .then(execute);
          locks.set(lock, task);
          try {
            await task;
          } finally {
            if (locks.get(lock) === task) locks.delete(lock);
          }
        }
      } catch (err) {
        next(err);
      }
    });
  }
  installBest(route, changed, clientFor);
  installForms(route, owned, changed, clientFor);
  route("get", "/", () => db.Event.find().sort({ month: -1, createdAt: -1 }));
  route("get", "/templates", async () => {
    await ensureDefaultTemplate();
    return db.FormTemplate.find().sort({ key: 1, version: -1 });
  });
  route("post", "/templates", async (r) => {
    const input = z
      .object({
        key: z.string().min(2).max(80).optional(),
        name: z.string().min(2).max(160).optional(),
        description: z.string().max(500).optional(),
        fields: z.array(z.any()).min(1).max(200),
        approve: z.boolean().optional(),
        sourceEventId: id.optional(),
      })
      .parse(r.body);
    return saveTemplateVersion(input);
  });
  route("post", "/templates/:templateId/approve", async (r) => {
    const tpl = await approveTemplateById(id.parse(r.params.templateId));
    return tpl || problem("Template version not found.");
  });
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
        .filter(
          ([k, M]) =>
            M.find &&
            ![
              "Event",
              "Person",
              "Ambassador",
              "VerificationRun",
              "Snapshot",
              "Decision",
              "Draft",
            ].includes(k),
        )
        .map(async ([k, M]) => [
          k,
          await M.find({ eventId: e.id }).sort({ createdAt: -1 }),
        ]),
    );
    const sets = Object.fromEntries(pairs);
    const ambassador = e.ambassadorId
      ? await db.Ambassador.findById(e.ambassadorId)
      : null;
    return {
      event: e,
      promptProgress: generating.get(e.id),
      vision: vision(),
      ...sets,
      ...(await decorate(e, sets, ambassador)),
      ambassador,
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
    ) {
      await preserveLegacy(e);
      e.stale = !!e.requirements;
      await db.Prompt.updateMany(
        { eventId: e.id, analysisVersion: { $exists: true } },
        { $set: { status: "OUTDATED" } },
      );
      e.analysisStatus = "REVIEW_REQUIRED";
      e.progress = { step: "Instructions changed. Analyze again." };
    }
    for (const [key, kind] of [
      ["preUrl", "pre"],
      ["feedbackUrl", "feedback"],
    ]) {
      if (
        config[key] !== undefined &&
        config[key] !== e[key] &&
        e.liveForms?.[kind]
      ) {
        e.liveForms = {
          ...e.liveForms,
          [kind]: { version: e.liveForms[kind].version + 1, status: "CHANGED" },
        };
      }
    }
    if (config.date !== undefined && config.date !== e.date)
      await db.Response.updateMany(
        {
          eventId: e.id,
          draftVersion: { $exists: true },
          confirmation: { $exists: false },
        },
        { $set: { status: "STALE" } },
      );
    return e.set(config).save();
  });
  route("post", "/:event/ambassador", async (r, res, e) => {
    const p = z
      .object({ name: line, email: z.email().toLowerCase(), gid: line })
      .parse(r.body);
    const a = await db.Ambassador.findOneAndUpdate(
      p,
      { $setOnInsert: p },
      { upsert: true, returnDocument: "after" },
    );
    e.ambassadorId = a.id;
    await db.Response.updateMany(
      {
        eventId: e.id,
        draftVersion: { $exists: true },
        confirmation: { $exists: false },
      },
      { $set: { status: "STALE" } },
    );
    await e.save();
  });
  route(
    "post",
    "/:event/documents",
    async (r, res, e) => {
      const kind = role.parse(
        Object.keys(roles).find((k) => roles[k] === r.query.role) ||
          r.query.role,
      );
      const file = await saveFile(e.id, r.body, r.query.name, true);
      const prev = await db.Document.findOne({
        eventId: e.id,
        "file.hash": file.hash,
      });
      if (prev && prev.role !== kind)
        problem("Already uploaded under " + roles[prev.role]);
      if (prev && r.query.reprocess !== "1") return prev;
      await preserveLegacy(e);
      const d =
        prev ||
        (await db.Document.create({
          eventId: e.id,
          role: kind,
          file,
          status: "UPLOADED",
          classification: roles[kind],
        }));
      changed();
      return processDocument(e, d, changed);
    },
    true,
  );
  route("post", "/:event/documents/:key/retry", async (r, res, e) => {
    const d = await owned(db.Document, e.id, r.params.key);
    await preserveLegacy(e);
    return processDocument(e, d, changed);
  });
  for (const [suffix, mode] of Object.entries({
    analyze: "ai",
    "local-analysis": "local",
    requirements: "approve",
    "draft-requirements": "edit",
  })) {
    route("post", "/:event/" + suffix, (r, res, e) =>
      runAnalysis(e, r.body || {}, mode, changed),
    );
  }
  route("post", "/:event/prompts", async (r, res, e) => {
    if (!e.approved || e.stale)
      problem("Approve the current event requirements first.");
    if (r.body.mode || e.requirements?.artifacts?.length) {
      const progress = (step) => {
        generating.set(e.id, { status: "GENERATING", step });
        changed();
      };
      try {
        return await createPrompt(
          e,
          r.body.mode
            ? r.body
            : { mode: "LOCAL", baseVersion: e.approvedVersion },
          progress,
        );
      } finally {
        generating.delete(e.id);
        changed();
      }
    }
    // Pre-Phase 2 clients can still use approved legacy title lists.
    const fields = await db.Schema.findOne({
      eventId: e.id,
      kind: "feedback",
      approved: true,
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
  route("post", "/:event/prompts/:key/approve", async (r, res, e) =>
    approvePrompt(e, await owned(db.Prompt, e.id, r.params.key)),
  );
  async function enroll(e, p) {
    return saveProfile(e, p);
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
      if (existing.length)
        problem("Existing emails found. Review duplicates in Participants.");
      for (const p of people) await enroll(e, p);
      return { count: people.length };
    },
    true,
  );
  async function performCapture(e, s, entry, body = {}) {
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
    const parsed = z
      .object({
        categories: z.array(z.enum(captureCategories)).optional(),
        useAI: z.boolean().optional(),
        authorizeShare: z.boolean().optional(),
        source: z.string().max(2048).optional(),
        pasted: z.string().max(180000).optional(),
        turns: z.array(z.any()).max(500).optional(),
      })
      .parse(body || {});
    const onProgress = async (stage, step, completed, total) => {
      s.captureStatus = stage;
      s.captureProgress = { step, stage, completed, total, at: new Date() };
      s.captureError = "";
      await s.save();
      changed();
    };
    let payload,
      method = "EXTENSION_LIVE";
    try {
      if (parsed.pasted && parsed.pasted.trim()) {
        method = "MANUAL_PASTE";
        const content = parsed.pasted.trim();
        let turns = [{ role: "assistant", content }];
        if (content.startsWith("[")) {
          try {
            const arr = JSON.parse(content);
            if (Array.isArray(arr) && arr[0]?.role) turns = arr;
          } catch {
            /* Plain text may begin with a bracket. */
          }
        }
        payload = {
          conversation: {
            url: s.conversation?.url || "",
            conversationId: s.conversation?.conversationId || "",
            shareUrl: parsed.source ? shareUrl.parse(parsed.source) : "",
            title: s.conversation?.title || "",
          },
          turns,
          completeness: "PARTIAL",
          partialReasons: ["Captured from manually pasted transcript."],
        };
      } else if (parsed.source) {
        method = "SHARED_LINK";
        if (!s.accountId) problem("Choose an account first.");
        const source = shareUrl.parse(parsed.source);
        await onProgress(
          "CAPTURING_CONVERSATION",
          "Opening shared Gemini conversation",
          0,
          5,
        );
        await dispatch(
          e,
          s,
          entry,
          { action: "shared", source },
          clientFor,
          changed,
        );
        payload = {
          conversation: {
            url: s.conversation?.url || "",
            conversationId: s.conversation?.conversationId || "",
            shareUrl: source,
            title: s.conversation?.title || "",
          },
          turns: s.browserChat?.turns || [],
          completeness: "COMPLETE",
          partialReasons: [],
        };
      } else {
        if (!s.accountId) problem("Choose an account first.");
        await onProgress(
          "CAPTURING_CONVERSATION",
          "Collecting conversation from Gemini tab",
          0,
          5,
        );
        const raw = await dispatch(
          e,
          s,
          entry,
          {
            action: "captureResponse",
            categories: parsed.categories,
            authorizeShare: parsed.authorizeShare === true,
          },
          clientFor,
          changed,
        );
        if (!raw) problem("No capture data returned from the extension.");
        if (raw.pending) {
          s.captureStatus = "REVIEW_REQUIRED";
          s.captureError = raw.error || "Gemini is still generating.";
          await s.save();
          changed();
          problem(s.captureError);
        }
        payload = raw;
      }
      return await runCaptureWorkflow({
        event: e,
        session: s,
        entry,
        payload,
        method,
        categories: parsed.categories,
        useAI: parsed.useAI === true,
        onProgress,
      });
    } catch (err) {
      s.captureStatus = "FAILED";
      s.captureError = err.public ? err.message : "Capture failed.";
      s.captureProgress = {
        step: s.captureError,
        stage: "FAILED",
        completed: 0,
        total: 5,
        at: new Date(),
      };
      await s.save();
      changed();
      throw err;
    }
  }
  router.captureFromExtension = async (browser, ref) => {
    const e = await db.Event.findById(id.parse(ref.eventId));
    if (!e) problem("Event unavailable.");
    const s = await db.Session.findOne({
      _id: id.parse(ref.session),
      eventId: e.id,
      entryId: id.parse(ref.entryId),
      accountId: id.parse(ref.accountId),
      browserId: browser.id,
      browserInstanceId: browser.instanceId,
    });
    if (!s) problem("Session is not owned by this browser profile.");
    const entry = await owned(db.Entry, e.id, String(s.entryId));
    const lock = e.id + ":" + s.id;
    if (locks.has(lock)) problem("Response busy. Retry capture.");
    const task = performCapture(e, s, entry, {});
    locks.set(lock, task);
    let cap;
    try {
      cap = await task;
    } finally {
      locks.delete(lock);
    }
    await db.Log.create({
      eventId: e.id,
      action: "Capture · extension popup",
    });
    changed();
    return { ok: true, status: cap.status, captureId: cap.id };
  };
  const verifyPath = "/:event/sessions/:key/verification";
  route("post", verifyPath + "/cancel", async (r, res, e) => {
    const s = await owned(db.Session, e.id, r.params.key);
    const control = verifying.get(s.id);
    if (!control) problem("No active check.");
    control.abort();
  });
  route("post", verifyPath, async (r, res, e) => {
    const s = await owned(db.Session, e.id, r.params.key);
    const control = new AbortController();
    verifying.set(s.id, control);
    try {
      return await verify(s, r.body, control.signal);
    } finally {
      verifying.delete(s.id);
      changed();
    }
  });
  route("get", verifyPath, async (r, res, e) => {
    const s = await owned(db.Session, e.id, r.params.key);
    const filter = { eventId: e.id, sessionId: s.id };
    const history = await db.VerificationRun.find(filter)
      .select("-results")
      .sort({ version: -1 });
    const report = await db.VerificationRun.findOne({
      ...filter,
      status: "COMPLETED",
    }).sort({ version: -1 });
    const snapshots = await db.Snapshot.find(filter)
      .select("version finalizedAt")
      .sort({ version: -1 });
    return {
      history,
      report,
      snapshots,
      current: s.verification,
      analysisVersion: s.analysisVersion,
      currentVersion: e.approvedVersion,
    };
  });
  for (const [kind, model] of [
    ["reports", db.VerificationRun],
    ["snapshots", db.Snapshot],
  ]) {
    route("get", verifyPath + "/" + kind + "/:record", async (r, res, e) => {
      const s = await owned(db.Session, e.id, r.params.key);
      const doc = await model.findOne({
        _id: id.parse(r.params.record),
        sessionId: s.id,
        eventId: e.id,
      });
      if (!doc) problem("Record unavailable for this response.");
      if (r.query.export === "json")
        res.attachment(kind + "-" + doc.version + ".json");
      return doc;
    });
  }
  route("get", verifyPath + "/file/:record/:hash", async (r, res, e) => {
    const s = await owned(db.Session, e.id, r.params.key);
    const filter = {
      _id: id.parse(r.params.record),
      eventId: e.id,
      sessionId: s.id,
    };
    const doc =
      (await db.Snapshot.findOne(filter)) ||
      (await db.VerificationRun.findOne(filter));
    const rows = doc?.response?.verified || doc?.results || [];
    const file = rows
      .flatMap((x) => [x, ...(x.candidates || [])])
      .find(
        (x) => x.value?.file?.hash === r.params.hash && x.technical === "VALID",
      )?.value.file;
    if (!file) problem("File unavailable.");
    const bytes = await bytesFor(e.id, file);
    if (checksum(bytes) !== file.hash) problem("File integrity changed.");
    res
      .set("X-Content-Type-Options", "nosniff")
      .attachment(file.name)
      .type(file.mime)
      .send(bytes);
  });
  route("get", "/:event/sessions", (r, res, e) =>
    db.Session.find({ eventId: e.id }).sort({ responseNumber: 1 }),
  );
  route("post", "/:event/sessions/:key/capture", async (r, res, e) => {
    const s = await owned(db.Session, e.id, r.params.key);
    const entry = await owned(db.Entry, e.id, String(s.entryId));
    return performCapture(e, s, entry, r.body);
  });
  route("get", "/:event/sessions/:key/captures", async (r, res, e) => {
    const s = await owned(db.Session, e.id, r.params.key);
    return db.Capture.find({ eventId: e.id, sessionId: s.id }).sort({
      version: -1,
    });
  });
  route(
    "get",
    "/:event/sessions/:key/captures/:captureId",
    async (r, res, e) => {
      const s = await owned(db.Session, e.id, r.params.key);
      const cap = await db.Capture.findOne({
        _id: id.parse(r.params.captureId),
        eventId: e.id,
        sessionId: s.id,
      });
      return cap || problem("Capture not found for this response.");
    },
  );
  route(
    "get",
    "/:event/sessions/:key/captures/:captureId/export",
    async (r, res, e) => {
      const s = await owned(db.Session, e.id, r.params.key);
      const cap = await db.Capture.findOne({
        _id: id.parse(r.params.captureId),
        eventId: e.id,
        sessionId: s.id,
      });
      if (!cap) problem("Capture not found for this response.");
      const format = r.query.format === "md" ? "md" : "json";
      res.set("X-Content-Type-Options", "nosniff");
      if (format === "md") {
        res
          .attachment(`response-${s.responseNumber}-capture-v${cap.version}.md`)
          .type("text/markdown; charset=utf-8")
          .send(exportCaptureMarkdown(cap));
      } else {
        res
          .attachment(
            `response-${s.responseNumber}-capture-v${cap.version}.json`,
          )
          .type("application/json; charset=utf-8")
          .send(JSON.stringify(cap.toObject(), null, 2));
      }
    },
  );
  route(
    "post",
    "/:event/sessions/:key/captures/:captureId/reextract",
    async (r, res, e) => {
      const s = await owned(db.Session, e.id, r.params.key);
      const entry = await owned(db.Entry, e.id, String(s.entryId));
      const cap = await db.Capture.findOne({
        _id: id.parse(r.params.captureId),
        eventId: e.id,
        sessionId: s.id,
      });
      if (!cap) problem("Capture not found for this response.");
      const onProgress = async (stage, step, completed, total) => {
        s.captureStatus = stage;
        s.captureProgress = { step, stage, completed, total, at: new Date() };
        await s.save();
        changed();
      };
      return reextractCapture({
        event: e,
        session: s,
        entry,
        capture: cap,
        useAI: r.body?.useAI === true,
        onProgress,
      });
    },
  );
  route("post", "/:event/sessions/:key/artifacts/select", async (r, res, e) => {
    const s = await owned(db.Session, e.id, r.params.key);
    const entry = await owned(db.Entry, e.id, String(s.entryId));
    const input = z
      .object({
        requirementId: z.string().min(1).max(64),
        text: prose.optional(),
        url: optionalLink.optional(),
        sourceMessageIds: z.array(z.string().max(120)).max(30).optional(),
        prompt: prose.optional(),
      })
      .parse(r.body);
    const reqs = await loadRequirements(e, s);
    const req = reqs.find((x) => x.id === input.requirementId);
    if (!req) problem("Unknown requirement ID for this response.");
    if (input.url) {
      const classified = classifyLink(input.url);
      if (!classified?.valid) problem("Enter a valid HTTPS URL.");
    }
    let a = await db.Artifact.findOne({
      eventId: e.id,
      sessionId: s.id,
      requirementId: req.id,
    });
    if (a) {
      if (a.verified) {
        a.candidates.push({
          value: input.text,
          url: input.url,
          sourceMessageIds: input.sourceMessageIds || [],
          captureId: input.sourceMessageIds?.length
            ? s.lastCaptureId
            : undefined,
          at: new Date(),
          method: "MANUAL_ENTRY",
        });
        a.reviewState = "CHANGED";
        return a.save();
      }
      a.history.push({
        text: a.text,
        url: a.url,
        file: a.file,
        at: a.updatedAt,
      });
      if (input.text !== undefined) a.text = input.text;
      if (input.url !== undefined) a.url = input.url;
      if (input.prompt !== undefined) a.prompt = input.prompt;
      a.sourceMessageIds = input.sourceMessageIds || [];
      a.captureId = a.sourceMessageIds.length ? s.lastCaptureId : undefined;
      a.selection = undefined;
      a.extractionConfidence = undefined;
      if (input.url && a.file) a.file = undefined;
      a.captureStatus = "CAPTURED";
      a.captureMethod = "MANUAL_ENTRY";
      a.reviewState = "PENDING";
      return a.save();
    }
    return db.Artifact.create({
      eventId: e.id,
      sessionId: s.id,
      entryId: entry.id,
      participantId: entry.participantId,
      requirementId: req.id,
      accountId: s.accountId,
      accountEmail: s.accountEmail || "",
      title: req.title,
      type: req.type,
      tool: req.tool || "Manual",
      text: input.text || "",
      url: input.url || "",
      prompt: input.prompt || "",
      sourceMessageIds: input.sourceMessageIds || [],
      captureId: input.sourceMessageIds?.length ? s.lastCaptureId : undefined,
      verified: false,
      captureMethod: input.url ? "MANUAL_LINK" : "MANUAL_ENTRY",
      captureStatus: "CAPTURED",
      reviewState: "PENDING",
      isSelected: true,
    });
  });
  route(
    "post",
    "/:event/sessions/:key/artifacts/upload",
    async (r, res, e) => {
      const s = await owned(db.Session, e.id, r.params.key);
      const entry = await owned(db.Entry, e.id, String(s.entryId));
      const requirementId = String(r.query.requirementId || "");
      const reqs = await loadRequirements(e, s);
      const req = reqs.find((x) => x.id === requirementId);
      if (!req) problem("Select a valid requirement for this response.");
      const file = await saveResponseFile(
        e.id,
        s.id,
        r.query.category || undefined,
        r.body,
        r.query.name,
      );
      let a = await db.Artifact.findOne({
        eventId: e.id,
        sessionId: s.id,
        requirementId: req.id,
      });
      if (a) {
        if (a.file) a.history.push(a.file);
        if (a.file || a.url)
          a.candidates.push({
            value: a.text,
            url: a.url,
            file: a.file,
            sourceMessageIds: a.sourceMessageIds,
            captureId: a.captureId,
            method: a.captureMethod,
            at: a.updatedAt,
          });
        a.file = file;
        a.url = "";
        a.text = "";
        a.selection = undefined;
        a.sourceMessageIds = [];
        a.captureId = undefined;
        a.extractionConfidence = undefined;
        a.verified = false;
        a.captureMethod = "MANUAL_UPLOAD";
        a.captureStatus = "CAPTURED";
        a.reviewState = "CHANGED";
        a.metadata = {
          ...(a.metadata || {}),
          filename: file.name,
          mime: file.mime,
          size: file.size,
          checksum: file.hash,
          width: file.width,
          height: file.height,
        };
        await db.Entry.updateOne({ _id: a.entryId }, { verified: false });
        return a.save();
      }
      return db.Artifact.create({
        eventId: e.id,
        sessionId: s.id,
        entryId: entry.id,
        participantId: entry.participantId,
        requirementId: req.id,
        accountId: s.accountId,
        accountEmail: s.accountEmail || "",
        title: req.title,
        type: req.type,
        tool: req.tool || "Manual upload",
        file,
        verified: false,
        metadata: {
          filename: file.name,
          mime: file.mime,
          size: file.size,
          checksum: file.hash,
          width: file.width,
          height: file.height,
        },
        captureMethod: "MANUAL_UPLOAD",
        captureStatus: "CAPTURED",
        reviewState: "PENDING",
        isSelected: true,
      });
    },
    true,
  );
  route("get", "/:event/sessions/:key", (r, res, e) =>
    owned(db.Session, e.id, r.params.key),
  );
  route("get", "/:event/sessions/:key/conversation", async (r, res, e) =>
    captureReference(await owned(db.Session, e.id, r.params.key)),
  );
  route("post", "/:event/sessions", async (r, res, e) => {
    const p = await owned(db.Prompt, e.id, r.body.promptId);
    if (!p.approved || !current(e, p)) problem("Select an approved prompt.");
    const parsed = line.safeParse(r.body.direction);
    if (!parsed.success)
      problem(
        "Enter a creative direction of 1–500 characters. The approved prompt is included automatically.",
      );
    const direction = parsed.data;
    const context = sessionContext.parse(r.body.context || {});
    const responseNumber = await slot(e.id, r.body.responseNumber);
    const prompt = composeSession(p.text, direction, context);
    if (
      r.body.responseNumber !== undefined &&
      !r.body.accountId &&
      r.body.manual !== true
    )
      problem("Select an active Google account.");
    let author, member;
    if (r.body.memberId) {
      member = await owned(db.Member, e.id, r.body.memberId);
      if (!member.consent || member.archived || !member.email)
        problem(
          "Consent and a registered email are required to associate a creative entry.",
        );
      author = member.email;
    } else author = "Administrator demonstration";
    const account = r.body.accountId
      ? await accountInfo(id.parse(r.body.accountId), member?.email)
      : {};
    const entry = await db.Entry.create({
      responseNumber,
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
      ...account,
      prompt,
      promptId: p.id,
      analysisVersion: p.analysisVersion || e.approvedVersion,
      responseNumber,
      entryType: entry.kind,
      promptChecksum: checksum(prompt),
      creativeDirection: direction,
      promptVersion: p.version,
      context: { ...context, direction },
      status: account.accountId ? "ACCOUNT_SELECTED" : "QUEUED",
    });
  });
  route("post", "/:event/sessions/:key", async (r, res, e) => {
    const s = await owned(db.Session, e.id, r.params.key);
    const action = z
      .enum([
        "open",
        "resume",
        "link",
        "direction",
        "next",
        "capture",
        "captureResponse",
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
    if (action === "direction") {
      if (
        s.startedAt ||
        s.output ||
        s.browserChat ||
        s.messages.length ||
        entry.verified
      )
        problem("Creative direction is locked after launch.");
      const p = await owned(db.Prompt, e.id, String(s.promptId));
      if (!current(e, p) || !p.approved)
        problem("Use a current approved prompt.");
      entry.direction = line.parse(r.body.direction);
      s.creativeDirection = entry.direction;
      s.context = { ...s.context, direction: entry.direction };
      s.prompt = composeSession(p.text, entry.direction, s.context);
      s.promptChecksum = checksum(s.prompt);
      await entry.save();
    }
    if (action === "account") {
      if ((s.startedAt && s.accountId) || s.conversation.url || entry.verified)
        problem("This account is locked to the launched session.");
      s.set(
        await accountInfo(
          id.parse(r.body.accountId),
          entry.kind === "PARTICIPANT" ? entry.author : null,
        ),
      );
      s.status = "ACCOUNT_SELECTED";
      s.error = "";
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
      if (source) s.conversation.shareUrl = source;
    }
    if (action === "captureResponse") {
      return performCapture(e, s, entry, r.body);
    }
    if (
      ["open", "resume", "link", "next", "capture", "shared"].includes(action)
    ) {
      if (!s.accountId) problem("Choose an account first.");
      await dispatch(e, s, entry, r.body, clientFor, changed);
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
    if (action === "cancel") {
      s.status = "CANCELLED";
      s.captureStatus = "CANCELLED";
      s.error = "";
      if (s.browserId && s.launchId)
        clientFor(s.browserId)?.emit("geminiCancelled", {
          eventId: e.id,
          session: s.id,
          accountId: String(s.accountId),
          requestId: s.launchId,
          browserInstanceId: s.browserInstanceId,
        });
    }
    if (action === "verify") {
      const pinned = await db.Analysis.findOne({
        eventId: e.id,
        version: s.analysisVersion,
        approved: true,
      });
      if (pinned?.configuration?.requirements?.artifacts?.length)
        problem(
          "Use Verify artifacts and Finalize response for typed requirements.",
        );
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
    if (
      ![
        "open",
        "resume",
        "direction",
        "link",
        "next",
        "account",
        "cancel",
      ].includes(action)
    )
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
    if (a.requirementId) {
      const s = await owned(db.Session, e.id, String(a.sessionId));
      if (s.verification?.version)
        problem(
          "Use the response verification workspace to review this evidence.",
        );
      const typed = await db.Analysis.findOne({
        eventId: e.id,
        version: s.analysisVersion,
        approved: true,
      });
      const req = typed?.configuration?.requirements?.artifacts?.find(
        (x) => x.id === a.requirementId,
      );
      if (req) {
        const cap = a.captureId
          ? await db.Capture.findOne({
              _id: a.captureId,
              sessionId: s.id,
              eventId: e.id,
            })
          : null;
        const result = await validateEvidence(req, a, s, cap);
        if (result.failed.length || String(a.entryId) !== String(s.entryId))
          problem("Review the file, source or required format in Responses.");
      }
    }
    a.verified = true;
    await a.save();
    await syncFeedback(e, await owned(db.Entry, e.id, String(a.entryId)));
    return a;
  });
  route("get", "/:event/files/:group/:key", async (r, res, e) => {
    const model =
      r.params.group === "proof"
        ? db.Decision
        : r.params.group === "document"
          ? db.Document
          : db.Artifact;
    const record = await owned(model, e.id, r.params.key);
    const a = model === db.Decision ? record.payload : record;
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
    if (previous?.draftVersion || e.requirements?.artifacts?.length)
      problem("Use the versioned form workspace for this response.");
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
      { upsert: true, returnDocument: "after" },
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
      { upsert: true, returnDocument: "after" },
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
      const phase8 = await db.Decision.findOne({
        eventId: e.id,
        action: "flow",
      }).sort({ version: -1 });
      const checks = [
        true,
        !!e.requirements,
        e.approved,
        await db.Prompt.exists({
          eventId: e.id,
          approved: true,
          status: { $ne: "OUTDATED" },
        }),
        await db.Entry.exists({ eventId: e.id, kind: "DEMONSTRATION" }),
        await db.Member.exists({ eventId: e.id }),
        await db.Entry.exists({
          eventId: e.id,
          kind: "PARTICIPANT",
          verified: true,
        }),
        await db.Response.exists({ eventId: e.id }),
        await db.Response.exists({
          eventId: e.id,
          status: { $in: ["VERIFIED", "SUBMITTED_CONFIRMED"] },
        }),
        phase8
          ? !!phase8.payload.approvedAt
          : await db.Nomination.exists({ eventId: e.id }),
        phase8
          ? phase8.payload.state === "SUBMITTED_CONFIRMED"
          : await db.Nomination.exists({ eventId: e.id }),
      ];
      if (!checks[w.stage]) problem("Complete the current checkpoint first.");
      w.stage++;
      w.status = stages[w.stage];
      w.attempts = 0;
      w.deadline = new Date(Date.now() + 86400000);
    }
    return w.save();
  });
  route("get", "/:event/workflow-status", (r, res, e) =>
    computeWorkflowStatus(e),
  );
  route("post", "/:event/backup", async (r, res, e) => {
    const { buffer, manifest } = await createBackupArchive({ eventId: e.id });
    logEvent({
      module: "backup",
      severity: "info",
      code: "EVENT_BACKUP_CREATED",
      message: "Created event backup archive",
      context: { eventId: e.id, fileCount: manifest.fileCount },
    });
    res
      .set("X-Content-Type-Options", "nosniff")
      .attachment(`meetautomation-event-${e.month}-${e.id.slice(-6)}.zip`)
      .type("application/zip")
      .send(buffer);
  });
  return router;
}
