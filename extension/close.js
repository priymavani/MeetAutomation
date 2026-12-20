// The controller never supplies a tab ID.
const closingTabs = new Map();
function matchesMeeting(tab, job) {
  if (!tab.url || tab.pendingUrl || tab.pinned) return false;
  const url = new URL(tab.url);
  const accounts = url.searchParams.getAll("authuser");
  return (
    url.origin === "https://meet.google.com" &&
    url.origin + url.pathname === job.url &&
    accounts.length === 1 &&
    accounts[0].toLowerCase() === job.email
  );
}
async function closeAssigned(job, entries, candidates) {
  const matches = entries.filter(
    ([k, j]) =>
      /^tab\d+$/.test(k) &&
      j.meeting === job.meeting &&
      j.url === job.url &&
      j.key === job.key &&
      j.attempt === job.attempt &&
      j.email === job.email,
  );
  const fallback = matches.length === 0 && job.lookup;
  let k = matches[0]?.[0];
  if (fallback) {
    const found = candidates.filter((t) => matchesMeeting(t, job));
    if (found.length !== 1) return found.length ? "ambiguous" : "unavailable";
    k = "tab" + found[0].id;
  } else if (matches.length !== 1) return "untracked";
  const id = Number(k.slice(3));
  if (closingTabs.has(id)) return "busy";
  let timer;
  try {
    const current = (await chrome.storage.local.get(k))[k];
    if (
      fallback
        ? !!current
        : current?.key !== job.key || current.attempt !== job.attempt
    )
      return "untracked";
    const tab = await chrome.tabs.get(id);
    if (!matchesMeeting(tab, job)) return "changed";
    if (closingTabs.has(id)) return "busy";
    return await new Promise((resolve) => {
      closingTabs.set(id, () => resolve("closed"));
      timer = setTimeout(() => resolve("unconfirmed"), 3500);
      chrome.tabs.remove(id).catch(() => resolve("unconfirmed"));
    });
  } catch {
    return "unavailable";
  } finally {
    clearTimeout(timer);
    if (timer) closingTabs.delete(id);
  }
}
globalThis.closeAssignedTabs = async (jobs) => {
  const entries = Object.entries(await chrome.storage.local.get(null));
  const candidates = jobs.some((j) => j.lookup)
    ? await chrome.tabs.query({ url: "https://meet.google.com/*" })
    : [];
  return Promise.all(
    jobs.map(async (job) => ({
      key: job.key,
      result: await closeAssigned(job, entries, candidates),
    })),
  );
};
globalThis.acknowledgeClose = (id) => {
  const notify = closingTabs.get(id);
  if (!notify) return false;
  notify();
  return true;
};
