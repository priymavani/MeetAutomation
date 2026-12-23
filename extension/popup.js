const el = (id) => document.getElementById(id),
  storage = chrome.storage.local;
async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const data = await storage.get(null),
    job = data["tab" + tab.id],
    config = data.config || {};
  el("version").textContent = "v" + chrome.runtime.getManifest().version;
  el("dashboard").onclick = () =>
    chrome.tabs.create({ url: "http://127.0.0.1:3000/" });
  el("pause").hidden = !config.token || config.paused;
  const tasks = Object.entries(data)
    .filter(([k, v]) => /^tab\d+$/.test(k) && v.stage !== "ENDED")
    .map(([, v]) => v);
  const gemini = Object.entries(await chrome.storage.session.get(null)).filter(
    ([key, v]) => key.startsWith("gemini-session:") && v.verified,
  );
  const linked = gemini.find(([, v]) => v.id === tab.id)?.[1];
  for (const [, v] of gemini)
    if (await chrome.tabs.get(v.id).catch(() => null)) tasks.push(v);
  el("tabs").textContent = tasks.length;
  el("accounts").textContent = new Set(
    tasks.map((t) => t.email).filter(Boolean),
  ).size;
  el("address").textContent = "127.0.0.1:" + (config.port || 4100);
  el("hint").textContent = !config.token
    ? "Enter your pairing key to connect."
    : !tasks.length
      ? "No active tasks."
      : !job || job.stage === "ENDED"
        ? "Open a tracked tab to view its task."
        : "";
  if (
    linked &&
    tab.url?.startsWith("https://gemini.google.com/") &&
    (!linked.url ||
      new URL(tab.url).pathname.endsWith(new URL(linked.url).pathname))
  ) {
    el("hint").textContent = [
      linked.eventName,
      "Response " + linked.responseNumber,
      linked.email,
      linked.status.replaceAll("_", " "),
      linked.captureStatus
        ? "Capture: " + linked.captureStatus.replaceAll("_", " ")
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
    el("dashboard").textContent = "Open response workspace";
    el("dashboard").onclick = () =>
      chrome.tabs.create({
        url:
          "http://127.0.0.1:3000/monthly/" +
          linked.ref.eventId +
          "/responses?session=" +
          linked.session,
      });
    let captureBtn = el("captureResponse");
    if (!captureBtn) {
      captureBtn = document.createElement("button");
      captureBtn.id = "captureResponse";
      captureBtn.textContent = "Capture Response";
      el("dashboard").insertAdjacentElement("afterend", captureBtn);
    }
    captureBtn.onclick = async () => {
      captureBtn.disabled = true;
      captureBtn.textContent = "Capturing…";
      el("error").textContent = "";
      const res = await chrome.runtime
        .sendMessage({ action: "captureActiveGemini", tabId: tab.id })
        .catch((e) => ({ error: e.message }));
      if (res?.error) {
        el("error").textContent = res.error;
        captureBtn.disabled = false;
        captureBtn.textContent = "Capture Response";
      } else {
        location.reload();
      }
    };
  }
  const show = (state) => {
    el("state").className =
      state === "Connected"
        ? "online"
        : /error|unavailable|invalid|duplicate|fail|reject/i.test(state)
          ? "error"
          : "";
    el("state").textContent = state;
    el("identity").textContent = [config.name, config.profileName]
      .filter(Boolean)
      .join(" · ");
  };
  // Registration may finish while the popup is awaiting tab and session lookups.
  let observed = false;
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.state) {
      observed = true;
      show(changes.state.newValue);
    }
    if (changes["tab" + tab.id]) location.reload();
  });
  const latest = await storage.get("state");
  if (!observed) show(latest.state || "Not paired");
  const fields = ["name", "profileName", "port", "token"];
  if (!config.name) {
    const ua = navigator.userAgent;
    el("name").value = /Edg\//.test(ua)
      ? "Edge"
      : /OPR\//.test(ua)
        ? "Opera"
        : (await navigator.brave?.isBrave?.().catch(() => false))
          ? "Brave"
          : "Chrome";
    el("profileName").value = "Profile " + crypto.randomUUID().slice(0, 6);
  }
  for (const f of fields) if (config[f]) el(f).value = config[f];
  if (!config.name)
    el("identity").textContent =
      el("name").value + " · " + el("profileName").value;
  el("save").textContent = config.token
    ? "Save and reconnect"
    : "Save and connect";
  el("settings").open = !config.token || !!config.paused;
  async function save(paused) {
    await storage.set({
      config: {
        ...Object.fromEntries(fields.map((f) => [f, el(f).value.trim()])),
        instanceId: config.instanceId || crypto.randomUUID(),
        paused,
      },
    });
    await chrome.runtime.sendMessage("connect");
    location.reload();
  }
  document.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    save(false).catch((e) => (el("error").textContent = e.message));
  };
  el("pause").onclick = () =>
    save(true).catch((e) => (el("error").textContent = e.message));
  if (!job || job.stage === "ENDED") return;
  el("task").hidden = false;
  const check = job.stage === "CHECK",
    joined = job.stage === "JOINED";
  el("info").textContent =
    job.email +
    " · " +
    job.stage +
    (job.stage === "CONFIRM"
      ? " · Call detected. Verify the email you are using in Meet."
      : check
        ? " · Switch to this account manually if needed."
        : " · Join yourself in Meet. Confirm only when inside.");
  el("manualLabel").hidden = check || joined;
  el("email").parentElement.hidden = joined;
  el("confirm").textContent = check
    ? "Verify displayed account"
    : "I am inside this meeting";
  for (const btn of document.querySelectorAll("#task button")) {
    const action = btn.id;
    btn.hidden = joined
      ? action !== "left"
      : action === "left" ||
        (action === "waiting" && job.stage !== "READY") ||
        (action === "denied" && check) ||
        (["login", "wrong"].includes(action) && job.stage === "WAITING");
    btn.onclick = async () => {
      btn.disabled = true;
      const res = await chrome.runtime
        .sendMessage({
          tabId: tab.id,
          action,
          email: el("email").value,
          manual: el("manual").checked,
        })
        .catch((e) => ({ error: e.message }));
      if (res.error) {
        el("error").textContent = res.error;
        btn.disabled = false;
      } else location.reload();
    };
  }
}
init().catch((e) => (el("error").textContent = e.message));
