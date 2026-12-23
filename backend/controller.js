import {recoverBest} from "./monthly/best.js";
import { getSystemHealth, auditStorage, auditDatabaseIntegrity } from "./monthly/ops.js";
import { createBackupArchive } from "./monthly/backup.js";
import { logEvent, exportDiagnostics } from "./monthly/logger.js";
import {restoreSessions,observe,disconnected} from "./monthly/sessions.js"
import express from "express";
import {monthlyRouter} from "./monthly/router.js";
import {recoverVerification} from "./monthly/verification.js";
import {recoverForms} from "./monthly/form-routes.js";
import { closeSelected } from "./close.js";
import { fileURLToPath } from "node:url";
import { discovery } from "./discovery.js";
import { Server } from "socket.io";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { win32 } from "node:path";
import { z } from "zod";
import mongoose from "mongoose";
import {
  Browser as B,
  Account as A,
  Meeting as M,
  Participant as P,
  Settings as S,
} from "./models.js";
import {
  names,
  account,
  id,
  label,
  url,
  limits,
  pending,
  transition,
  report,
  csv,
} from "./domain.js";
const assert = (condition, message) => {
  if (!condition) throw Object.assign(Error(message), { public: true });
};
const online = "ONLINE",
  active = { status: { $in: pending } };
export async function controller(
  port = 4100,
  ui = "http://127.0.0.1:3000",
  token = randomBytes(32).toString("hex"),
) {
  const app = express(),
    server = createServer(app),
    host = "127.0.0.1:" + port;
  const clients = new Map();
  const io = new Server(server, {
    transports: ["websocket"],
    allowRequest: (r, cb) =>
      cb(
        null,
        r.headers.host === host &&
          (r.headers.origin === ui ||
            /^chrome-extension:\/\/[a-p]{32}$/.test(r.headers.origin)),
      ),
  });
  let notice;
  const changed = () => {
    if (!notice)
      notice = setTimeout(() => {
        notice = null;
        io.of("/ui").emit("change");
      }, 60);
  };
  let chain = Promise.resolve();
  function serial(fn) {
    const p = chain.then(fn);
    chain = p.catch(() => {});
    return p;
  }
  await Promise.all([B, A, M, P, S].map((model) => model.init()));
  await restoreSessions()
  await recoverVerification()
  await recoverForms()
  await recoverBest()
  await B.updateMany({}, { connectionStatus: "OFFLINE" });
  await A.updateMany({}, { loginStatus: "BROWSER_OFFLINE" });
  await P.updateMany(
    { status: { $in: pending.slice(1) } },
    { status: "QUEUED" },
  );
  let settings =
    (await S.findOne()) ||
    (await S.create({ timeout: 300, concurrency: 3, paths: {} }));
  const getClient = (b) => clients.get(String(b));
  const sync = discovery(clients, serial, changed);
  const checking = new Set();
  // Manual sweeps are deliberately transient. Never take focus after a restart.
  const sweep = new Map();
  const inspectable = [
    "TIMEOUT",
    "CALL_DETECTED",
    "JOINED",
    "READY_FOR_CONFIRMATION",
    "WAITING_FOR_ADMISSION",
    "IN_CALL_UNVERIFIED",
  ];
  let focusing = false;
  async function nextSelected() {
    if (focusing || !sweep.size) return;
    const [key, entry] = sweep.entries().next().value;
    if (checking.has(key)) return;
    const filter = {
      _id: key,
      attemptCount: entry.attempt,
      tabClosedAt: null,
      status: { $in: inspectable },
    };
    const p = await P.findOne(filter);
    const m = p && (await M.findById(p.meetingId));
    const valid = async () =>
      m &&
      m.status !== "CANCELLED" &&
      getClient(p.browserId) === entry.client &&
      !(await M.exists({
        meetingCode: m.meetingCode,
        startedAt: { $gt: m.startedAt },
      }));
    if (!(await valid())) {
      sweep.delete(key);
      changed();
      return;
    }
    focusing = true;
    checking.add(key);
    const job = {
      key,
      attempt: entry.attempt,
      email: p.email,
      meeting: m.id,
      url: m.meetingUrl,
    };
    const probe = async () => {
      const c = entry.client;
      if (p.status !== "JOINED") {
        const shown = await c.timeout(3500).emitWithAck("focusTask", job);
        if (!shown) return "unavailable";
        await new Promise((resolve) => setTimeout(resolve, 1400));
      }
      return c.timeout(12000).emitWithAck("recheck", job);
    };
    probe()
      .catch(() => "unavailable")
      .then((result) =>
        serial(async () => {
          if (!(await valid())) return;
          const current = await P.findOne(filter);
          if (!current) return;
          const late = ["TIMEOUT", "CALL_DETECTED"].includes(current.status);
          const confirmed = result === "confirmed-meet-controls";
          const inCall = result === "unverified";
          if (confirmed) {
            current.joinedAt ??= new Date();
            current.status = "JOINED";
            current.recheckAt = null;
            current.errorMessage = "";
            current.recheckNote = "In-call controls and account confirmed.";
          } else {
            const note = inCall
              ? "Call detected. Verify the email in this tab."
              : result === "outside"
                ? "Could not confirm in-call controls."
                : "Assigned tab unavailable or changed.";
            current.recheckNote = note;
            if (current.status === "JOINED")
              current.recheckNote += " Earlier join retained.";
            else if (late) {
              current.status = inCall ? "CALL_DETECTED" : "TIMEOUT";
              current.errorMessage = note;
            } else if (inCall) current.status = "IN_CALL_UNVERIFIED";
          }
          current.checkedAt = new Date();
          await current.save();
        }),
      )
      .catch(() => console.error("Selected tab check failed"))
      .finally(() => {
        sweep.delete(key);
        checking.delete(key);
        focusing = false;
        changed();
      });
  }
  const eligible = {
    status: { $in: ["TIMEOUT", "CALL_DETECTED"] },
    tabClosedAt: null,
    attemptCount: { $gt: 0 },
  };
  async function checkTimeouts() {
    const due = await P.find({
      ...eligible,
      recheckAt: { $ne: null, $lte: new Date() },
    });
    for (const p of due) {
      const c = getClient(p.browserId);
      if (!c?.data.recheck || checking.has(p.id)) continue;
      const m = await M.findById(p.meetingId);
      if (!m) continue;
      const filter = {
        ...eligible,
        _id: p.id,
        attemptCount: p.attemptCount,
        recheckAt: p.recheckAt,
      };
      if (
        m.status === "CANCELLED" ||
        (await M.exists({
          meetingCode: m.meetingCode,
          startedAt: { $gt: m.startedAt },
        }))
      ) {
        await P.updateOne(filter, {
          recheckAt: null,
          recheckNote: "Skipped because this run was cancelled or superseded.",
        });
        changed();
        continue;
      }
      checking.add(p.id);
      const job = {
        key: p.id,
        meeting: m.id,
        attempt: p.attemptCount,
        email: p.email,
        url: m.meetingUrl,
      };
      c.timeout(15000).emit("recheck", job, (err, result) => {
        serial(async () => {
          if (getClient(p.browserId) !== c) return;
          const joined = !err && result === "confirmed-meet-controls";
          const note = err
            ? "No response from the extension."
            : result === "unverified"
              ? "In-call controls detected. Reopen to confirm the account."
              : result === "outside"
                ? "In-call controls were not confirmed."
                : "The assigned meeting tab was unavailable or changed.";
          await P.updateOne(
            filter,
            joined
              ? {
                  recheckAt: null,
                  status: "JOINED",
                  joinedAt: new Date(),
                  errorMessage: "",
                  recheckNote: "Confirmed during the tab recheck.",
                }
              : {
                  recheckAt: null,
                  recheckNote: note,
                  errorMessage: note,
                  status:
                    !err && result === "unverified"
                      ? "CALL_DETECTED"
                      : "TIMEOUT",
                },
          );
          changed();
        })
          .catch(() => console.error("Tab recheck failed"))
          .finally(() => checking.delete(p.id));
      });
    }
  }
  const deadline = (m, p) =>
    p.retryUntil?.getTime() ?? +m.startedAt + m.timeout * 1000;
  async function finish(m, status, reason) {
    await P.updateMany(
      { meetingId: m.id, ...active },
      {
        status,
        errorMessage: reason,
        recheckAt: status === "TIMEOUT" ? new Date(Date.now() + 45000) : null,
      },
    );
    await m
      .set({
        status: status === "CANCELLED" ? "CANCELLED" : "COMPLETED",
        completedAt: new Date(),
      })
      .save();
    for (const c of clients.values()) c.emit("stop", m.id);
    changed();
  }
  async function tick() {
    await nextSelected();
    await checkTimeouts();
    for (const m of await M.find({ status: "RUNNING" })) {
      const pendingRows = await P.find({ meetingId: m.id, ...active });
      const now = Date.now();
      const rows = pendingRows.filter((p) => deadline(m, p) > now);
      if (!rows.length) {
        await finish(m, "TIMEOUT", "Deadline reached without confirmation");
        continue;
      }
      if (rows.length !== pendingRows.length) {
        await P.updateMany(
          {
            _id: {
              $in: pendingRows
                .filter((p) => deadline(m, p) <= now)
                .map((p) => p.id),
            },
          },
          {
            status: "TIMEOUT",
            recheckAt: new Date(now + 45000),
            errorMessage: "Deadline reached without confirmation",
          },
        );
        changed();
      }
      let slots =
        m.concurrency -
        rows.filter((p) =>
          ["CHECKING_ACCOUNT", "OPENING_MEETING"].includes(p.status),
        ).length;
      for (const p of rows) {
        if (slots <= 0) break;
        if (p.status !== "QUEUED") continue;
        const c = getClient(p.browserId);
        if (!c) {
          if (!p.errorMessage) {
            p.errorMessage = "Profile offline. Waiting for connection";
            await p.save();
            changed();
          }
          continue;
        }
        await p
          .set({
            status: "CHECKING_ACCOUNT",
            attemptCount: p.attemptCount + 1,
            errorMessage: "",
          })
          .save();
        c.emit("command", {
          action: "check",
          key: p.id,
          meeting: m.id,
          email: p.email,
          url: m.meetingUrl,
          attempt: p.attemptCount,
          expires: deadline(m, p),
          retry: !!p.retryUntil || p.attemptCount > 1,
        });
        slots--;
        changed();
      }
    }
  }
  let busy = false;
  const timer = setInterval(() => {
    if (!busy) {
      busy = true;
      serial(tick)
        .catch(() => console.error("Scheduler unavailable"))
        .finally(() => (busy = false));
    }
  }, 750);
  app.use(
    (r, res, next) => {
      if (r.headers.host !== host || r.headers.origin !== ui)
        return res.sendStatus(403);
      res.set({
        "Access-Control-Allow-Origin": ui,
        "Access-Control-Allow-Headers": "content-type,x-meet",
        "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE",
        "Cache-Control": "no-store",
      });
      if (r.method === "OPTIONS") return res.sendStatus(204);
      if (r.get("x-meet") !== "1") return res.sendStatus(403);
      next();
    },
  );
  const monthly = monthlyRouter(changed, getClient);
  app.use("/monthly", monthly);
  app.get("/system/health", async (_r, res, next) => {
    try {
      res.json(await getSystemHealth(clients));
    } catch (err) {
      next(err);
    }
  });
  app.get("/system/storage", async (_r, res, next) => {
    try {
      res.json(await auditStorage());
    } catch (err) {
      next(err);
    }
  });
  app.get("/system/integrity", async (_r, res, next) => {
    try {
      res.json(await auditDatabaseIntegrity());
    } catch (err) {
      next(err);
    }
  });
  app.get("/system/diagnostics", async (_r, res, next) => {
    try {
      const health = await getSystemHealth(clients);
      res
        .set("X-Content-Type-Options", "nosniff")
        .attachment("meetautomation-diagnostics.json")
        .type("application/json; charset=utf-8")
        .send(JSON.stringify(exportDiagnostics({ health }), null, 2));
    } catch (err) {
      next(err);
    }
  });
  app.post("/system/backup", async (_r, res, next) => {
    try {
      const { buffer, manifest } = await createBackupArchive();
      logEvent({
        module: "backup",
        severity: "info",
        code: "FULL_BACKUP_CREATED",
        message: "Created full application backup archive",
        context: { fileCount: manifest.fileCount },
      });
      res
        .set("X-Content-Type-Options", "nosniff")
        .attachment("meetautomation-full-backup.zip")
        .type("application/zip")
        .send(buffer);
    } catch (err) {
      next(err);
    }
  });
  logEvent({
    module: "controller",
    severity: "info",
    code: "STARTUP",
    message: "Controller initialized",
    context: { port },
  });
  app.use(express.json({limit:"32kb"}));
  function api(method, path, fn) {
    app[method](path, async (r, res) => {
      const result = await serial(async () => {
        assert(mongoose.connection.readyState === 1, "Database unavailable");
        return fn(r, res);
      });
      if (!res.headersSent) res.json(result ?? { ok: true });
      if (method !== "get") changed();
    });
  }
  api("get", "/state", async () => ({
    extensionPath: fileURLToPath(new URL("../extension", import.meta.url)),
    scans: Object.fromEntries(sync.summary),
    checking: [...sweep.keys()],
    browsers: await B.find(),
    accounts: await A.find(),
    meetings: await M.find().sort({ startedAt: -1 }),
    rows: await P.find(),
    settings,
    token,
  }));
  api("post", "/discover", async () => {
    for (const id of clients.keys()) await sync.start(id);
  });
  api("put", "/settings", async (r) => {
    const body = z
      .strictObject({
        ...limits,
        paths: z.partialRecord(z.enum(names), z.string().max(400)),
      })
      .parse(r.body);
    for (const [name, path] of Object.entries(body.paths))
      if (path)
        assert(
          !path.slice(2).includes(":") &&
            !path.includes("..") &&
            /^[a-z]:\\/i.test(path) &&
            win32.basename(path).toLowerCase() ===
              {
                Chrome: "chrome.exe",
                Edge: "msedge.exe",
                Brave: "brave.exe",
                Opera: "opera.exe",
              }[name],
          "Use the full path to the browser executable",
        );
    await settings.set(body).save();
  });
  api("post", "/launch", async (r) => {
    const path = settings.paths.get(z.enum(names).parse(r.body.name));
    assert(path, "Configure executable in Settings");
    await access(path).catch(() => assert(false, "Browser executable missing"));
    await new Promise((resolve, reject) => {
      const child = spawn(path, [], { stdio: "ignore", detached: true });
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
  });
  async function editable(r) {
    const a = await A.findById(id.parse(r.params.id));
    assert(a, "Unknown account");
    assert(
      !(await P.exists({ accountId: a.id, ...active })),
      "Finish or cancel the task first",
    );
    return a;
  }
  for (const method of ["post", "put"])
    api(
      method,
      method === "post" ? "/accounts" : "/accounts/:id",
      async (r) => {
        const data = account.parse(r.body);
        const b = await B.findById(data.browserId);
        assert(b, "Unknown profile");
        const a = method === "post" ? new A() : await editable(r);
        if (a.email !== data.email || String(a.browserId) !== data.browserId) {
          a.loginStatus = getClient(b.id) ? "UNKNOWN" : "BROWSER_OFFLINE";
          a.lastVerifiedAt = null;
        }
        return a.set(data).save();
      },
    );
  api("delete", "/accounts/:id", async (r) => {
    await (await editable(r)).deleteOne();
  });
  api("post", "/accounts/:id/:action", async (r) => {
    const a = await editable(r),
      c = getClient(a.browserId);
    assert(c, "Profile offline");
    const action = z.enum(["login", "verify"]).parse(r.params.action);
    a.loginStatus = "VERIFICATION_REQUIRED";
    await a.save();
    c.emit("command", {
      key: a.id,
      action,
      email: a.email,
      expires: Date.now() + 300000,
    });
  });
  api("post", "/meetings", async (r) => {
    const data = z
      .strictObject({
        meetingUrl: url,
        ids: z.array(id).min(1).max(200),
        ...limits,
      })
      .parse(r.body);
    const accounts = await A.find({
      _id: { $in: data.ids },
      isActive: true,
    }).populate("browserId");
    assert(
      accounts.length === data.ids.length &&
        new Set(accounts.map((a) => a.email)).size === accounts.length,
      "Select distinct active accounts",
    );
    assert(
      !(await P.exists({ accountId: { $in: data.ids }, ...active })),
      "Account already scheduled",
    );
    const m = await M.create({
      ...data,
      meetingCode: data.meetingUrl.split("/").pop(),
      startedAt: new Date(),
      status: "RUNNING",
    });
    try {
      await P.insertMany(
        accounts.map((a) => ({
          meetingId: m.id,
          accountId: a.id,
          email: a.email,
          browserId: a.browserId.id,
          browser: a.browserId.name,
          profile: a.browserId.profileName,
          status: "QUEUED",
        })),
      );
    } catch (e) {
      await P.deleteMany({ meetingId: m.id });
      await m.deleteOne();
      throw e;
    }
    return m;
  });
  api("post", "/meetings/:id/close-tabs", (r) =>
    closeSelected(r, clients, assert),
  );
  api("post", "/meetings/:id/recheck", async (r) => {
    const m = await M.findById(id.parse(r.params.id));
    assert(m && m.status !== "CANCELLED", "Meeting unavailable");
    if (r.body !== undefined && Object.keys(r.body ?? {}).length) {
      const { rows } = z
        .strictObject({
          rows: z
            .array(z.strictObject({ id, attempt: z.int().positive() }))
            .min(1)
            .max(200),
        })
        .parse(r.body);
      assert(
        !(await M.exists({
          meetingCode: m.meetingCode,
          startedAt: { $gt: m.startedAt },
        })),
        "Open the latest report for this link",
      );
      const found = await P.find({
        meetingId: m.id,
        tabClosedAt: null,
        status: { $in: inspectable },
        $or: rows.map((row) => ({ _id: row.id, attemptCount: row.attempt })),
      });
      assert(
        found.length === rows.length,
        "Selection changed. Refresh and select the accounts again.",
      );
      let scheduled = 0;
      for (const p of found) {
        const client = getClient(p.browserId);
        if (!client?.data.recheck || sweep.has(p.id)) continue;
        sweep.set(p.id, { client, attempt: p.attemptCount });
        scheduled++;
      }
      return { scheduled };
    }
    const result = await P.updateMany(
      { ...eligible, meetingId: m.id, recheckAt: null },
      { recheckAt: new Date(), recheckNote: "" },
    );
    return { scheduled: result.modifiedCount };
  });
  api("post", "/reopen/:id", async (r) => {
    const p = await P.findById(id.parse(r.params.id));
    assert(
      p &&
        [
          "FAILED",
          "TIMEOUT",
          "CALL_DETECTED",
          "DISCONNECTED",
          "LOGIN_REQUIRED",
          "CANCELLED",
        ].includes(p.status),
      "This account already has an active attempt",
    );
    const m = await M.findById(p.meetingId);
    assert(m, "Meeting not found");
    assert(getClient(p.browserId), "Open the paired browser profile first");
    assert(
      await A.exists({
        _id: p.accountId,
        browserId: p.browserId,
        email: p.email,
        isActive: true,
      }),
      "Original account is disabled, removed or changed",
    );
    assert(
      !(await P.exists({ accountId: p.accountId, ...active })),
      "Account already scheduled",
    );
    assert(
      !(await M.exists({
        _id: { $ne: m.id },
        meetingCode: m.meetingCode,
        status: "RUNNING",
      })),
      "Another workflow is running for this link",
    );
    assert(
      !(await P.exists({
        _id: { $ne: p.id },
        accountId: p.accountId,
        joinedAt: { $ne: null },
        leftAt: null,
        meetingId: {
          $in: await M.distinct("_id", { meetingCode: m.meetingCode }),
        },
      })),
      "Another report already shows this account in the call",
    );
    if (m.status !== "RUNNING")
      await m.set({ status: "RUNNING", completedAt: null }).save();
    p.priorAttempts.push({
      status: p.status,
      errorMessage: p.errorMessage,
      endedAt: p.updatedAt,
      joinedAt: p.joinedAt,
      leftAt: p.leftAt,
    });
    await p
      .set({
        retryUntil: new Date(Date.now() + m.timeout * 1000),
        recheckAt: null,
        recheckNote: "",
        checkedAt: null,
        tabClosedAt: null,
        status: "QUEUED",
        errorMessage: "",
        joinedAt: null,
        leftAt: null,
      })
      .save();
    return { ok: true };
  });
  api("post", "/focus/:id", async (r) => {
    const p = await P.findById(id.parse(r.params.id));
    assert(
      p &&
        [
          "VERIFY_IDENTITY",
          "READY_FOR_CONFIRMATION",
          "WAITING_FOR_ADMISSION",
          "IN_CALL_UNVERIFIED",
          "CALL_DETECTED",
          "JOINED",
        ].includes(p.status),
      "Tab is no longer pending",
    );
    const client = getClient(p.browserId);
    assert(client, "Profile is offline");
    const ok = await client
      .timeout(2500)
      .emitWithAck("focusTask", { key: p.id, attempt: p.attemptCount })
      .catch(() => false);
    assert(
      ok === true,
      "Could not focus the tab. Check that the tab is open and the extension is up to date.",
    );
  });
  api("post", "/cancel/:id", async (r) => {
    const m = await M.findById(id.parse(r.params.id));
    assert(m?.status === "RUNNING", "Task finished");
    await finish(m, "CANCELLED", "Cancelled by operator");
  });
  api("get", "/report/:id/:format", async (r, res) => {
    const rows = report(await P.find({ meetingId: id.parse(r.params.id) }));
    assert(rows.length, "No report");
    if (z.enum(["csv", "json"]).parse(r.params.format) === "csv")
      res.type("text/csv").send(csv(rows));
    else return rows;
  });
  app.use((e, r, res, next) => {
    res.status(e.code === 11000 ? 409 : 400).json({
      error: e.public
        ? e.message
        : e.code === 11000
          ? "Duplicate account or running meeting"
          : e instanceof z.ZodError
            ? "Check the supplied fields and Meet link"
            : "Request failed. Check database and configuration.",
    });
  });
  io.of("/ui").use((c, next) =>
    next(c.handshake.headers.origin === ui ? undefined : Error("Forbidden")),
  );
  io.use((c, next) => {
    const parsed = z
      .object({
        token: z.literal(token),
        discovery: z.boolean().optional(),
        recheck: z.boolean().optional(),
        instanceId: z.uuid(),
        name: z.enum(names),
        profileName: label,
      })
      .safeParse(c.handshake.auth);
    if (
      !parsed.success ||
      !c.handshake.headers.origin.startsWith("chrome-extension://")
    )
      return next(Error("Pairing rejected"));
    c.data = parsed.data;
    next();
  });
  io.on("connection", (c) => {
    let b;
    const queue = (fn) =>
      serial(fn).catch(() => c.emit("problem", "Invalid or stale request"));
    queue(async () => {
      const { name, instanceId, profileName } = c.data;
      b = await B.findOne({ instanceId });
      if (b && getClient(b.id)) {
        c.emit("problem", "Duplicate instance");
        c.disconnect();
        return;
      }
      const now = new Date();
      b = await B.findOneAndUpdate(
        { instanceId },
        {
          name,
          profileName,
          mode: name === "Chrome" ? "MULTI_PROFILE" : "MULTI_ACCOUNT",
          connectionStatus: online,
          lastConnectedAt: now,
          lastHeartbeat: now,
        },
        { upsert: true, returnDocument: "after" },
      );
      clients.set(b.id, c);
      await A.updateMany(
        { browserId: b.id, loginStatus: "BROWSER_OFFLINE" },
        { loginStatus: "UNKNOWN" },
      );
      c.emit("registered");
      await sync.start(b.id);
      changed();
    });
    c.on("geminiObserved",(m,ack)=>queue(async()=>{
 const ok=!!b&&getClient(b.id)===c&&await observe(b,m).catch(()=>false)
 if(ok)changed()
 if(typeof ack==="function")ack(ok)
 }))
    c.on("geminiCaptureRequest", (ref, ack) => {
      if (!b || getClient(b.id) !== c) {
        if (typeof ack === "function") ack({ error: "Profile not connected." });
        return;
      }
      monthly
        .captureFromExtension(b, ref)
        .then((res) => typeof ack === "function" && ack(res))
        .catch((err) => {
          if (typeof ack === "function")
            ack({
              error: err?.public ? err.message : "Capture failed.",
            });
        });
    });
    c.on("heartbeat", () =>
      queue(async () => {
        if (b && getClient(b.id) === c) {
          await B.updateOne({ _id: b.id }, { lastHeartbeat: new Date() });
          changed();
        }
      }),
    );
    c.on("disconnect", () =>
      queue(async () => {
        if (!b || getClient(b.id) !== c) return;
        clients.delete(b.id);
        sync.disconnect(b.id);
 await disconnected(b.id)
        await B.updateOne({ _id: b.id }, { connectionStatus: "OFFLINE" });
        await A.updateMany(
          { browserId: b.id },
          { loginStatus: "BROWSER_OFFLINE" },
        );
        await P.updateMany(
          { browserId: b.id, ...active },
          {
            status: "QUEUED",
            errorMessage: "Disconnected. Reconnect to verify again",
          },
        );
        changed();
      }),
    );
    c.on("result", (msg, ack) =>
      queue(async () => {
        const reply = (ok) => {
          if (typeof ack === "function") ack(ok);
        };
        if (!b || getClient(b.id) !== c) return reply(false);
        const { key, email, status, attempt } = z
          .object({
            key: id,
            email: z.email(),
            status: z.enum([
              "LOGGED_IN",
              "VERIFY_IDENTITY",
              "LOGIN_REQUIRED",
              "VERIFICATION_REQUIRED",
              "OPENING_MEETING",
              "READY_FOR_CONFIRMATION",
              "WAITING_FOR_ADMISSION",
              "IN_CALL_UNVERIFIED",
              "JOINED",
              "FAILED",
              "DISCONNECTED",
            ]),
            attempt: z.int().optional(),
          })
          .parse(msg);
        if (!attempt) {
          const a = await A.findOne({
            _id: key,
            browserId: b.id,
            email,
            loginStatus: "VERIFICATION_REQUIRED",
          });
          if (
            !a ||
            !["LOGGED_IN", "LOGIN_REQUIRED", "VERIFICATION_REQUIRED"].includes(
              status,
            )
          )
            return reply(false);
          await a
            .set({ loginStatus: status, lastVerifiedAt: new Date() })
            .save();
        } else {
          const p = await P.findOne({
            _id: key,
            browserId: b.id,
            email,
            attemptCount: attempt,
          });
          if (!p || !transition(p.status, status)) return reply(false);
          const m = await M.findById(p.meetingId);
          if (
            status !== "DISCONNECTED" &&
            (m.status !== "RUNNING" || deadline(m, p) <= Date.now())
          )
            return reply(false);
          if (
            status === "JOINED" &&
            !["manual-in-call", "confirmed-meet-controls"].includes(
              msg.observation,
            )
          )
            return reply(false);
          if (["OPENING_MEETING", "LOGIN_REQUIRED"].includes(status))
            await A.updateOne(
              { _id: p.accountId },
              {
                loginStatus: status === "LOGIN_REQUIRED" ? status : "LOGGED_IN",
                lastVerifiedAt: new Date(),
              },
            );
          if (
            status === "VERIFY_IDENTITY" ||
            (status === "FAILED" && msg.reason === "Identity mismatch")
          )
            await A.updateOne(
              { _id: p.accountId },
              { loginStatus: "VERIFICATION_REQUIRED" },
            );
          if (status === "FAILED")
            p.errorMessage = z
              .enum([
                "Identity mismatch",
                "Admission denied",
                "Tab closed",
                "Unable to open tab",
                "Unverified",
              ])
              .catch("Unverified")
              .parse(msg.reason);
          if (status === "LOGIN_REQUIRED")
            p.errorMessage = "Sign in manually and retry";
          p.recheckNote = "";
          if (status === "JOINED") p.joinedAt = new Date();
          if (status === "DISCONNECTED") p.leftAt = new Date();
          await p.set({ status }).save();
        }
        reply(true);
        changed();
      }),
    );
  });
  return {
    server,
    app,
    close: async () => {
      clearInterval(timer);
      await io.close();
      await chain;
      clearTimeout(notice);
    },
  };
}
