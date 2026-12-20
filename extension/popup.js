const el = (id) => document.getElementById(id),
  storage = chrome.storage.local;
async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const data = await storage.get(null),
    job = data["tab" + tab.id],
    config = data.config || {};
  const show = (state) =>
    (el("state").textContent = [config.name, config.profileName, state]
      .filter(Boolean)
      .join(" · "));
  show(data.state);
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.state) show(changes.state.newValue);
    if (changes["tab" + tab.id]) location.reload();
  });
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
  el("settings").open = !config.token;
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
    save(false);
  };
  el("pause").onclick = () => save(true);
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
      const res = await chrome.runtime.sendMessage({
        tabId: tab.id,
        action,
        email: el("email").value,
        manual: el("manual").checked,
      });
      if (res.error) {
        el("error").textContent = res.error;
        btn.disabled = false;
      } else location.reload();
    };
  }
}
init();
