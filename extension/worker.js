importScripts("socket.js", "discovery.js", "close.js", "observe.js", "gemini-adapter.js", "gemini.js","forms.js");
const storage = chrome.storage.local;
storage.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
let socket, timer;
// Worker startup and a popup save can both request a connection on wake.
let connectionVersion = 0;
const status = (state) => storage.set({ state });
const key = (id) => "tab" + id;
async function connect() {
  const version = ++connectionVersion;
  clearInterval(timer);
  socket?.removeAllListeners();
  socket?.disconnect();
  const { config } = await storage.get("config");
  if (version !== connectionVersion) return;
  if (!config || config.paused) return status("Disconnected");
  await status("Connecting");
  if (version !== connectionVersion) return;
  const { port, ...auth } = config;
  const s = (socket = io("http://127.0.0.1:" + port, {
    auth: { ...auth, discovery: true, recheck: true, geminiWorkspace: true, geminiSessions: true, geminiCapture: true, forms:true },
    transports: ["websocket"],
    reconnectionDelay: 1500,
    reconnectionDelayMax: 30000,
    forceNew: true,
  }));
  s.on("formWorkspace",async(job,reply)=>{
    if(s!==socket||job?.ref?.instanceId!==config.instanceId||typeof reply!=="function")return;
    try{reply({...await globalThis.formWorkspace(job,()=>s===socket&&s.connected),ref:job.ref})}
    catch{reply({ref:job.ref,error:"Could not inspect the form. Check access and reload the extension."})}
  });
  s.on("discover", async (known, reply) => {
    if (!Array.isArray(known) || typeof reply !== "function") return;
    const result = await discoverAccounts(known);
    if (s === socket && s.connected) reply(result);
  });
  s.on("registered", () => {
    status("Connected");
 globalThis.observeGemini(s);
    clearInterval(timer);
    timer = setInterval(() => {
      if (s.connected) {s.emit("heartbeat");globalThis.observeGemini(s)}
    }, 20000);
  });
  s.on("connect_error", (e) =>
    status(
      e.message === "Pairing rejected" ? e.message : "Controller unavailable",
    ),
  );
  s.on("disconnect", (reason) => {
    if (reason !== "io server disconnect") status("Reconnecting");
  });
  s.on("problem", status);
  s.on("geminiCancelled",async ref=>{
 if(s!==socket||ref.browserInstanceId!==config.instanceId)return
 const key="gemini-session:"+ref.session,row=(await chrome.storage.session.get(key))[key]
 if(row&&Object.entries(ref).every(([k,v])=>row.ref[k]===v))await chrome.storage.session.remove(key)
 })
  s.on("geminiWorkspace", async (job, reply) => {
    if(typeof reply!=="function")return;
    if(job.ref?.browserInstanceId!==config.instanceId||job.ref.session!==job.session||job.ref.action!==job.action)return reply({error:"Wrong profile or session."})
 try { reply({...await globalThis.geminiWorkspace(job),ref:job.ref}); }
    catch { reply({ref:job.ref,error:"Gemini tab unavailable. Reopen it or import a shared chat."}); }
  });
  s.on("closeTabs", async (jobs, reply) => {
    if (
      !Array.isArray(jobs) ||
      jobs.length > 200 ||
      typeof reply !== "function"
    )
      return;
    reply(await closeAssignedTabs(jobs).catch(() => []));
  });
  s.on("recheck", async (job, reply) => {
    const result = await recheck(job).catch(() => "unavailable");
    if (s === socket && s.connected) reply(result);
  });
  s.on("stop", async (meeting) => {
    for (const [k, j] of Object.entries(await storage.get(null)))
      if (k.startsWith("tab") && j.meeting === meeting && j.stage !== "JOINED")
        await storage.set({
          [k]: {
            ...j,
            stage: "ENDED",
            originalExpires: j.originalExpires ?? j.expires,
            expires: 0,
          },
        });
  });
  s.on("focusTask", async ({ key: task, attempt }, reply) => {
    try {
      const entry = Object.entries(await storage.get(null)).find(
        ([k, j]) =>
          k.startsWith("tab") && j.key === task && j.attempt === attempt,
      );
      if (!entry) return reply(false);
      const tab = await chrome.tabs.update(Number(entry[0].slice(3)), {
        active: true,
      });
      await chrome.windows.update(tab.windowId, { focused: true });
      reply(true);
    } catch {
      reply(false);
    }
  });
  s.on("command", async (job) => {
    if (job.expires <= Date.now()) return;
    const email = encodeURIComponent(job.email);
    const url =
      job.action === "login"
        ? "https://accounts.google.com/AccountChooser?Email=" + email
        : "https://myaccount.google.com/?authuser=" + email;
    try {
      for (const [k, j] of Object.entries(await storage.get(null)))
        if (k.startsWith("tab") && j.key === job.key) await storage.remove(k);
      if (job.meeting) {
        const match = await verifyIdentity(job.email);
        if (s !== socket || !s.connected || Date.now() >= job.expires) return;
        if (match === false) return await send(job, "LOGIN_REQUIRED");
        if (match === true) {
          await send(job, "OPENING_MEETING");
          const existing =
            job.retry &&
            (
              await chrome.tabs.query({ url: "https://meet.google.com/*" })
            ).find((t) => {
              if (!t.url) return false;
              const u = new URL(t.url);
              return (
                u.origin + u.pathname === job.url &&
                u.searchParams.get("authuser")?.toLowerCase() === job.email
              );
            });
          const tab =
            existing ||
            (await chrome.tabs.create({
              url: job.url + "?authuser=" + email,
              active: !!job.retry,
            }));
          await storage.set({ [key(tab.id)]: { ...job, stage: "READY" } });
          await send(job, "READY_FOR_CONFIRMATION");
          if (existing) {
            const resumed = await chrome.tabs
              .sendMessage(tab.id, "resumeObservation")
              .catch(() => false);
            // Existing Meet pages do not receive updated content scripts on extension reload.
            if (!resumed) {
              const current = await chrome.tabs.get(tab.id);
              if (current.url === existing.url)
                await chrome.scripting
                  .executeScript({
                    target: { tabId: tab.id },
                    files: ["observe.js", "prejoin.js"],
                  })
                  .catch(() => {});
            }
            await chrome.tabs.update(tab.id, { active: true });
          }
          if (job.retry)
            await chrome.windows
              .update(tab.windowId, { focused: true })
              .catch(() => {});
          return;
        }
        await send(job, "VERIFY_IDENTITY");
      }
      const tab = await chrome.tabs.create({ url, active: !job.meeting });
      await storage.set({ [key(tab.id)]: { ...job, stage: "CHECK" } });
    } catch {
      if (job.meeting)
        await send(job, "FAILED", "Unable to open tab").catch(() => {});
      else await send(job, "VERIFICATION_REQUIRED").catch(() => {});
    }
  });
}
async function send(j, status, reason, observation) {
  if (!socket?.connected) throw Error("Reconnect the extension first");
  const ok = await socket.timeout(5000).emitWithAck("result", {
    key: j.key,
    email: j.email,
    attempt: j.attempt,
    status,
    reason,
    observation,
  });
  if (!ok) throw Error("Request expired or replaced. Check the dashboard.");
}
async function act({ tabId, action, email, manual }) {
  const k = key(tabId),
    j = (await storage.get(k))[k];
  if (!j || (j.stage !== "JOINED" && j.expires < Date.now()))
    throw Error("Task expired");
  const save = (stage) => storage.set({ [k]: { ...j, stage } });
  if (action === "confirm") {
    if (email.trim().toLowerCase() !== j.email)
      throw Error("Email does not match. Switch accounts in Google.");
    if (j.stage === "CHECK") {
      if (!j.meeting) {
        await send(j, "LOGGED_IN");
        return storage.remove(k);
      }
      await send(j, "OPENING_MEETING");
      try {
        await chrome.tabs.update(tabId, {
          url: j.url + "?authuser=" + encodeURIComponent(j.email),
        });
      } catch {
        await send(j, "FAILED", "Unable to open tab");
        return storage.remove(k);
      }
      await send(j, "READY_FOR_CONFIRMATION");
      return save("READY");
    }
    const page = await chrome.tabs
      .sendMessage(tabId, "observe")
      .catch(async () => {
        const tab = await chrome.tabs.get(tabId);
        if (!tab.url) return null;
        const u = new URL(tab.url);
        return { url: u.origin + u.pathname, inCall: false };
      });
    if (page?.url !== j.url) throw Error("Open the assigned meeting first");
    if (!page.inCall && !manual)
      throw Error(
        "Leave call control not detected. Confirm manually only if inside the call.",
      );
    await send(j, "JOINED", undefined, "manual-in-call");
    return save("JOINED");
  }
  if (action === "waiting") {
    await send(j, "WAITING_FOR_ADMISSION");
    return save("WAITING");
  }
  if (action === "login") await send(j, "LOGIN_REQUIRED");
  if (action === "denied") await send(j, "FAILED", "Admission denied");
  if (action === "wrong")
    await send(
      j,
      j.meeting ? "FAILED" : "VERIFICATION_REQUIRED",
      "Identity mismatch",
    );
  if (action === "left") await send(j, "DISCONNECTED");
  await storage.remove(k);
}
async function recheck(job) {
  const matches = (j) =>
    j?.meeting === job.meeting &&
    j.key === job.key &&
    j.attempt === job.attempt &&
    j.email === job.email &&
    j.url === job.url;
  const entries = Object.entries(await storage.get(null)).filter(
    ([k, j]) => /^tab\d+$/.test(k) && matches(j),
  );
  if (entries.length !== 1) return "unavailable";
  const [[k, assigned]] = entries;
  const tabId = Number(k.slice(3));
  // Sample from the worker so background page timer throttling cannot stall the check.
  const sample = async () => {
    const tab = await chrome.tabs.get(tabId);
    if (
      tab.pendingUrl ||
      !tab.url ||
      tab.discarded ||
      new URL(tab.url).origin + new URL(tab.url).pathname !== assigned.url
    )
      return null;
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId },
      func: meetEvidence,
      args: [
        {
          email: assigned.email,
          url: assigned.url,
          expires: assigned.originalExpires ?? assigned.expires,
        },
      ],
    });
    return frame;
  };
  const first = await sample();
  if (!first?.documentId) return "unavailable";
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const second = await sample();
  const current = (await storage.get(k))[k];
  if (!matches(current) || second?.documentId !== first.documentId)
    return "unavailable";
  if (first.result !== second.result) return "outside";
  if (second.result === "confirmed-meet-controls")
    await storage.set({ [k]: { ...current, stage: "JOINED" } });
  return second.result;
}
async function fromMeet(m, s) {
  const k = key(s.tab.id),
    job = (await storage.get(k))[k];
  if (
    !job?.meeting ||
    !["READY", "WAITING", "CONFIRM"].includes(job.stage) ||
    job.expires <= Date.now() ||
    !socket?.connected
  )
    return null;
  const url = new URL(s.url);
  if (
    url.origin !== "https://meet.google.com" ||
    url.origin + url.pathname !== job.url ||
    job.url !== m.page
  )
    return null;
  if (m.action === "prejoin") return { email: job.email, expires: job.expires };
  if (m.action === "observedWaiting") {
    if (job.stage === "WAITING") return { ok: true };
    await send(job, "WAITING_FOR_ADMISSION");
    await storage.set({ [k]: { ...job, stage: "WAITING" } });
  } else if (m.action === "needsIdentity") {
    if (job.stage === "CONFIRM") return { ok: true };
    await send(job, "IN_CALL_UNVERIFIED");
    await storage.set({ [k]: { ...job, stage: "CONFIRM" } });
  } else if (m.action === "observedInside") {
    await send(job, "JOINED", undefined, "confirmed-meet-controls");
    await storage.set({ [k]: { ...job, stage: "JOINED" } });
  } else return null;
  return { ok: true };
}
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (
    s.tab &&
    s.frameId === 0 &&
    s.url?.startsWith("https://meet.google.com/")
  ) {
    fromMeet(m, s)
      .then(reply)
      .catch(() => reply(null));
    return true;
  }
  if (s.url !== chrome.runtime.getURL("popup.html")) return;
  if (m?.action === "captureActiveGemini") {
    (async () => {
      if (!socket?.connected) throw Error("Controller offline. Reconnect first.");
      const data = await chrome.storage.session.get(null);
      const entry = Object.entries(data).find(
        ([k, v]) => k.startsWith("gemini-session:") && v.verified && v.id === m.tabId,
      );
      if (!entry) throw Error("This tab is not associated with a response.");
      const row = entry[1];
      const ok = await socket.timeout(45000).emitWithAck("geminiCaptureRequest", {
        eventId: row.ref.eventId,
        session: row.session,
        entryId: row.ref.entryId,
        accountId: row.ref.accountId,
        requestId: row.ref.requestId,
      });
      if (!ok?.ok) throw Error(ok?.error || "Capture failed.");
      await chrome.storage.session.set({
        [entry[0]]: { ...row, captureStatus: ok.status },
      });
      return ok;
    })()
      .then((res) => reply(res))
      .catch((e) => reply({ error: e.message }));
    return true;
  }
  const promise = m === "connect" ? connect() : act(m);
  promise
    .then(() => reply({ ok: true }))
    .catch((e) => reply({ error: e.message }));
  return true;
});
chrome.tabs.onRemoved.addListener(async (id) => {
  if (acknowledgeClose(id)) {
    await storage.remove(key(id));
    return;
  }
  const k = key(id),
    j = (await storage.get(k))[k];
  if (!j) return;
  if (j.meeting && j.stage !== "ENDED")
    await send(
      j,
      j.stage === "JOINED" ? "DISCONNECTED" : "FAILED",
      "Tab closed",
    ).catch(() => {});
  await storage.remove(k);
});
chrome.alarms.onAlarm.addListener(async () => {
  if (
    !socket?.active &&
    (await storage.get("state")).state !== "Duplicate instance"
  )
    connect();
});
chrome.alarms.create("recover", { periodInMinutes: 1 });
connect();
chrome.tabs.onUpdated.addListener((id,change)=>{
 if(change.url||change.status==="complete")setTimeout(()=>globalThis.observeGemini(socket,id),750)
})
