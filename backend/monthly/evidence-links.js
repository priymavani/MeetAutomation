import { request } from "node:https";
import { resolve4 } from "node:dns/promises";
import ipaddr from "ipaddr.js";
import { classifyLink } from "./links.js";

const publicTypes = {
  "docs.google.com": "GOOGLE_DOC",
  "drive.google.com": "GOOGLE_DRIVE_FILE",
  "share.gemini.google": "PUBLIC_GEMINI_SHARE",
  "gemini.google.com": "PUBLIC_GEMINI_SHARE",
};
export function evidenceURL(raw) {
  try {
    const u = new URL(raw);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      raw.length > 2048 ||
      /[\\\s]/.test(raw) ||
      !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname) ||
      /(?:^|\.)(?:localhost|internal|local|lan|home|arpa|invalid|test|nip\.io|sslip\.io|localtest\.me)$/.test(
        u.hostname,
      )
    )
      return null;
    const link = classifyLink(u.href);
    if (!link?.valid || link.temporary || link.url !== u.href) return null;
    if (
      u.hostname === "drive.google.com" &&
      !(
        /^\/file\/d\/[\w-]+(?:\/|$)/.test(u.pathname) ||
        (u.pathname === "/open" &&
          /^[\w-]+$/.test(u.searchParams.get("id") || ""))
      )
    )
      return null;
    if (
      u.hostname === "docs.google.com" &&
      !/^\/document\/(?:u\/\d+\/)?d\/[\w-]+(?:\/|$)/.test(u.pathname)
    )
      return null;
    if (
      publicTypes[u.hostname] &&
      link.category !== publicTypes[u.hostname] &&
      link.category !== "PRIVATE_GEMINI_CHAT"
    )
      return null;
    return link;
  } catch {
    return null;
  }
}
export function publicTarget(raw) {
  const link = evidenceURL(raw);
  if (!link) return null;
  const u = new URL(link.url);
  if (
    publicTypes[u.hostname] !== link.category ||
    [...u.searchParams.keys()].some((k) => !["id", "usp"].includes(k))
  )
    return null;
  return u;
}
export const publicAddress = (ip) =>
  ipaddr.isValid(ip) &&
  ipaddr.parse(ip).kind() === "ipv4" &&
  ipaddr.parse(ip).range() === "unicast";
async function head(url, signal) {
  const addresses = await resolve4(url.hostname);
  if (!addresses.length || !addresses.every(publicAddress)) throw Error();
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: "HEAD",
        agent: false,
        family: 4,
        signal,
        maxHeaderSize: 16384,
        lookup: (_host, _opts, done) => done(null, addresses[0], 4),
      },
      (res) => {
        resolve({ code: res.statusCode, location: res.headers.location });
        res.destroy();
      },
    );
    req.on("error", reject);
    req.end();
  });
}
// Only a user-requested public probe. DNS results are pinned per hop and no body is downloaded.
export async function accessCheck(raw, fetchHead = head) {
  const signal = AbortSignal.timeout(4500);
  try {
    for (let i = 0; i < 4; i++) {
      const url = publicTarget(raw);
      if (!url) return "UNKNOWN";
      const { code, location } = await Promise.race([
        fetchHead(url, signal),
        new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(Error()), {
            once: true,
          }),
        ),
      ]);
      if ([401, 403].includes(code)) return "RESTRICTED";
      if ([404, 410].includes(code)) return "INACCESSIBLE";
      if (code >= 200 && code < 300) return "HTTP_SUCCESS";
      if (!location || code < 300 || code >= 400) return "UNKNOWN";
      const next = new URL(location, url);
      if (next.origin === "https://accounts.google.com") return "RESTRICTED";
      if (!publicTarget(next.href)) return "BLOCKED_REDIRECT";
      raw = next.href;
    }
  } catch {
    /* Some providers block HEAD. Human review is still required. */
  }
  return "UNKNOWN";
}
