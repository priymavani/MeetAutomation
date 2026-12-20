// The worker authorizes only tabs assigned to an unexpired workflow.
let generation = 0;
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (m === "resumeObservation") {
    monitor();
    reply(true);
  }
});
async function monitor() {
  const version = ++generation;
  const page = location.origin + location.pathname;
  const ask = (action) =>
    chrome.runtime.sendMessage({ action, page }).catch(() => null);
  let job;
  for (let attempt = 0; attempt < 5 && !job; attempt++) {
    job = await ask("prejoin");
    if (!job) await new Promise((r) => setTimeout(r, 600));
  }
  if (!job) return;
  const visible = (b) =>
    b.getClientRects().length &&
    getComputedStyle(b).visibility === "visible" &&
    !b.closest('[aria-hidden="true"]');
  const controls = () =>
    [...document.querySelectorAll('button,[role="button"]')].filter(visible);
  const label = (b) =>
    (b.getAttribute("aria-label") || b.innerText || "").trim();
  const join = (b) => /^(?:ask to join|join now|join)$/i.test(label(b));
  const tried = new Set();
  let clicked = false,
    identified = false,
    waiting = false,
    stable = 0,
    done = false,
    busy = false,
    reported = false;
  function identify(lobby) {
    const labels = [
      ...document.querySelectorAll('[aria-label^="Google Account:"]'),
    ]
      .filter(visible)
      .map((b) => b.getAttribute("aria-label"));
    const text = labels.length
      ? labels.join(" ")
      : lobby
        ? document.body.innerText
        : "";
    const emails = new Set(
      text.toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [],
    );
    if (emails.size || labels.length) {
      identified = emails.size === 1 && emails.has(job.email);
      globalThis.meetIdentity = identified ? job : null;
    }
  }
  function manual(e) {
    if (!e.isTrusted || clicked || location.origin + location.pathname !== page)
      return;
    const b = e.target.closest?.('button,[role="button"]');
    if (!b || !visible(b) || !join(b)) return;
    clicked = true;
    identify(true);
  }
  document.addEventListener("click", manual, true);
  // Meet may hide its toolbar before a throttled one-second interval fires.
  // Respond to the live call controls without running the lobby actions.
  let lastScan = 0,
    firstSeen = 0,
    followup;
  function observeCall() {
    if (
      version !== generation ||
      done ||
      Date.now() >= job.expires ||
      location.origin + location.pathname !== page
    )
      return stop();
    const now = performance.now();
    if (busy || now - lastScan < 200) return;
    lastScan = now;
    const evidence = meetEvidence();
    if (!evidence.inCall) {
      firstSeen = 0;
      if (!evidence.leave && !clicked && !identified && controls().some(join))
        identify(true);
      return;
    }
    identify(false);
    if (!firstSeen) {
      firstSeen = now;
      clearTimeout(followup);
      followup = setTimeout(observeCall, 600);
      return;
    }
    if (now - firstSeen < 400 || (!identified && reported)) return;
    busy = true;
    const verified = identified;
    ask(verified ? "observedInside" : "needsIdentity")
      .then((result) => {
        if (result?.ok && verified) {
          done = true;
          stop();
        } else if (result?.ok) reported = true;
      })
      .finally(() => {
        busy = false;
      });
  }
  const observer = new MutationObserver(observeCall);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["aria-label", "data-tooltip", "aria-hidden"],
  });
  document.addEventListener("visibilitychange", observeCall);
  function stop() {
    clearInterval(timer);
    clearTimeout(followup);
    observer.disconnect();
    document.removeEventListener("visibilitychange", observeCall);
    document.removeEventListener("click", manual, true);
  }
  async function check() {
    if (busy) return;
    if (
      version !== generation ||
      done ||
      Date.now() >= job.expires ||
      location.origin + location.pathname !== page
    )
      return stop();
    busy = true;
    try {
      const buttons = controls();
      const lobby = buttons.some(join);
      const evidence = meetEvidence();
      const inside = evidence.leave;
      identify(lobby && !inside);
      if (!clicked && lobby && !inside && tried.size < 2) {
        if (!(await ask("prejoin"))) return stop();
        for (const device of ["microphone", "camera"]) {
          if (tried.has(device)) continue;
          const off = new RegExp("^turn off " + device + "(?:$| \\()", "i");
          const current = controls();
          if (clicked || meetEvidence().leave || !current.some(join)) return;
          const matches = current.filter((b) => off.test(label(b)));
          if (matches.length !== 1) continue;
          const b = matches[0];
          if (
            b.disabled ||
            b.getAttribute("aria-disabled") === "true" ||
            b.getAttribute("data-is-muted") === "true"
          )
            continue;
          tried.add(device);
          b.click();
        }
      }
      if (lobby) {
        stable = 0;
        return;
      }
      if (
        clicked &&
        !inside &&
        !waiting &&
        /asking to join|waiting for (?:someone|the host)|you.ll join (?:the call )?when/i.test(
          document.body.innerText,
        )
      ) {
        waiting = !!(await ask("observedWaiting"))?.ok;
      }
      stable = evidence.inCall ? stable + 1 : 0;
      if (stable >= 2 && identified) done = !!(await ask("observedInside"))?.ok;
      else if (stable >= 2 && !reported)
        reported = !!(await ask("needsIdentity"))?.ok;
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(check, 1000);
  check();
}
monitor();
