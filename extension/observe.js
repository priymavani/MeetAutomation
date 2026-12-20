function meetEvidence(job) {
  const all = [...document.querySelectorAll('button,[role="button"]')];
  const buttons = all.filter(
    (b) =>
      b.getClientRects().length &&
      getComputedStyle(b).visibility === "visible" &&
      !b.closest('[aria-hidden="true"]'),
  );
  const labelsFor = (controls) =>
    controls.flatMap((b) =>
      ["aria-label", "data-tooltip", "title"].map(
        (a) => b.getAttribute(a)?.trim() || "",
      ),
    );
  const labels = labelsFor(buttons);
  const leave = labels.some((s) =>
    /^leave (?:the )?(?:call|meeting)\b/i.test(s),
  );
  const other = labels.some((s) =>
    /^(?:turn (?:off|on) (?:your )?(?:microphone|camera)|mute microphone|unmute microphone|present now|share screen|show everyone|chat with everyone|raise hand|meeting details)\b/i.test(
      s,
    ),
  );
  const lobby = buttons.some((b) =>
    /^(?:join|ask to join|join now)$/i.test(
      (b.getAttribute("aria-label") || b.innerText || "").trim(),
    ),
  );
  const inCall = leave && other && !lobby;
  if (!job) return { leave, inCall };
  const hints = new URL(location.href).searchParams.getAll("authuser");
  if (
    location.origin + location.pathname !== job.url ||
    hints.length !== 1 ||
    hints[0].toLowerCase() !== job.email
  )
    return "unavailable";
  if (!inCall) {
    if (
      lobby ||
      /ready to join\?|you left the meeting|you.ve left the meeting|return to home screen/i.test(
        document.body.innerText,
      )
    )
      return "outside";
    // Hidden toolbars provide a hint only. Never confirm attendance from hidden controls.
    const controls = labelsFor(all.filter((b) => !b.disabled));
    if (
      !document.hidden ||
      !controls.some((s) => /^leave (?:the )?(?:call|meeting)\b/i.test(s)) ||
      !controls.some((s) =>
        /^(?:raise hand|lower hand|chat with everyone|show everyone|present now)\b/i.test(
          s,
        ),
      ) ||
      controls.some((s) => /^(?:join|ask to join|join now|rejoin)$/i.test(s))
    )
      return "outside";
    return "unverified";
  }
  const accountLabels = [
    ...document.querySelectorAll('[aria-label^="Google Account:"]'),
  ]
    .filter(
      (b) =>
        b.getClientRects().length &&
        getComputedStyle(b).visibility === "visible" &&
        !b.closest('[aria-hidden="true"]'),
    )
    .map((b) => b.getAttribute("aria-label"))
    .join(" ")
    .toLowerCase();
  const emails = new Set(
    accountLabels.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [],
  );
  const identity = accountLabels
    ? emails.size === 1 && emails.has(job.email)
    : globalThis.meetIdentity?.email === job.email &&
      globalThis.meetIdentity?.expires === job.expires;
  return identity ? "confirmed-meet-controls" : "unverified";
}
if (typeof document !== "undefined")
  chrome.runtime.onMessage.addListener((m, s, reply) => {
    if (m === "observe")
      reply({
        url: location.origin + location.pathname,
        inCall: meetEvidence().inCall,
      });
  });
