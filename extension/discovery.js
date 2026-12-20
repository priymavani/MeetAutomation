// Only use the active identity label on Google Account. Never inspect embedded
// account lists, sign-in forms, credentials, or the contents of scripts.
function readIdentity(html) {
  const labels = html.matchAll(
    /\baria-label="Google Account:\s*([^"]{1,420})"/gi,
  );
  for (const [, label] of labels) {
    const text = label
      .replace(/&#(?:x([a-f0-9]+)|([0-9]+));/gi, (_, hex, dec) =>
        String.fromCharCode(hex ? parseInt(hex, 16) : Number(dec)),
      )
      .replaceAll("&amp;", "&")
      .replaceAll("&quot;", '"')
      .trim();
    const match = text.match(/^(.*?)\s*\(([^()\s@]+@[^()\s@]+)\)$/s);
    if (!match) continue;
    const email = match[2].toLowerCase();
    return {
      email,
      displayName:
        match[1].replace(/\s+/g, " ").trim().slice(0, 70) ||
        email.split("@")[0].slice(0, 70),
    };
  }
  return null;
}
const accountPaths = new Map();
async function readAccount(path, deadline) {
  const r = await fetch("https://myaccount.google.com/" + path, {
    credentials: "include",
    cache: "no-store",
    redirect: "manual",
    signal: deadline,
  });
  if (r.type === "opaqueredirect") return null;
  if (!r.ok) throw Error("Account page unavailable");
  const html = await r.text();
  const identity = readIdentity(html);
  if (identity) return identity;
  if (
    /(?:>\s*Sign in to your Google Account\s*<|aria-label="Sign in to your Google Account")/i.test(
      html,
    )
  )
    return false;
  return null;
}
globalThis.verifyIdentity = async function (email) {
  const deadline = AbortSignal.timeout(12000);
  const hint = "?hl=en&authuser=" + encodeURIComponent(email);
  const cached = accountPaths.get(email);
  try {
    if (cached && cached !== hint) {
      const identity = await readAccount(cached, deadline);
      if (identity?.email === email) return true;
    }
    const identity = await readAccount(hint, deadline);
    return identity === false ? false : identity?.email === email ? true : null;
  } catch {
    return null;
  }
};
globalThis.discoverAccounts = async function (known) {
  const found = new Map(),
    signedOut = new Set();
  const deadline = AbortSignal.timeout(40000);
  async function check(path) {
    const identity = await readAccount(path, deadline);
    if (identity) accountPaths.set(identity.email, path);
    return identity;
  }
  try {
    // Slots are discovery hints only. Never assign an identity from its position.
    let misses = 0;
    for (let slot = 0; slot < 20 && misses < 3; slot++) {
      let identity = await check("u/" + slot + "/?hl=en");
      if (!identity || found.has(identity.email)) {
        identity = await check("?hl=en&authuser=" + slot);
      }
      if (!identity || found.has(identity.email)) {
        misses++;
        continue;
      }
      misses = 0;
      found.set(identity.email, identity);
    }
    if (!found.size) {
      const current = await check("?hl=en");
      if (current) found.set(current.email, current);
    }
    for (const email of known) {
      if (found.has(email)) continue;
      const identity = await check(
        "?hl=en&authuser=" + encodeURIComponent(email),
      );
      if (identity === false) signedOut.add(email);
      if (identity?.email === email) found.set(email, identity);
    }
  } catch {
    /* Preserve only positive matches. Missing evidence stays unverified. */
  }
  return { identities: [...found.values()], signedOut: [...signedOut] };
};
