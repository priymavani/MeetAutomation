import { z } from "zod";
import { link } from "./domain.js";

export const linkCategories = [
  "PRIVATE_GEMINI_CHAT",
  "PUBLIC_GEMINI_SHARE",
  "GOOGLE_DOC",
  "GOOGLE_DRIVE_FILE",
  "IMAGE_GENERATION_LINK",
  "AUDIO_GENERATION_LINK",
  "VIDEO_GENERATION_LINK",
  "TEMPORARY_MEDIA_URL",
  "EXTERNAL_EVIDENCE",
  "UNKNOWN",
];

const tempParamPattern =
  /[?&](?:signature|sig|expires|exp|token|access_token|auth|key|x-amz-signature|x-goog-signature)=/i;

export function isTemporaryUrl(raw) {
  if (typeof raw !== "string") return false;
  if (/^(?:blob|data):/i.test(raw)) return true;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (tempParamPattern.test(u.search)) return true;
  if (
    /(?:^|\.)googleusercontent\.com$/i.test(u.hostname) &&
    /(?:=s\d+|=w\d+|=d\b|\/rd-gg\/|\/gg\/)/i.test(u.pathname + u.search)
  )
    return true;
  return false;
}

export function classifyLink(raw, { context = "", sourceTool = "" } = {}) {
  if (typeof raw !== "string") return null;
  const trimmed = raw
    .trim()
    .replace(/[.,;)\]]+$/, "")
    .slice(0, 2048);
  if (!trimmed) return null;
  if (/^(?:blob|data):/i.test(trimmed)) {
    return {
      url: trimmed.slice(0, 128),
      category: "TEMPORARY_MEDIA_URL",
      temporary: true,
      valid: false,
      sourceTool: sourceTool || "Browser",
    };
  }
  if (!link.safeParse(trimmed).success) return null;
  let u;
  try {
    u = new URL(trimmed);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const path = u.pathname;
  const hint = (context + " " + sourceTool + " " + path).toLowerCase();

  let category = "EXTERNAL_EVIDENCE";
  let inferredTool = sourceTool || "";

  if (isTemporaryUrl(trimmed)) {
    category = "TEMPORARY_MEDIA_URL";
    inferredTool = inferredTool || "Google media";
  } else if (
    host === "gemini.google.com" &&
    /^\/(?:u\/\d+\/)?app\/[\w-]+\/?$/.test(path)
  ) {
    category = "PRIVATE_GEMINI_CHAT";
    inferredTool = inferredTool || "Gemini";
  } else if (
    (host === "share.gemini.google" && /^\/[\w-]+\/?$/.test(path)) ||
    (host === "gemini.google.com" && /^\/share\/[\w-]+\/?$/.test(path))
  ) {
    category = "PUBLIC_GEMINI_SHARE";
    inferredTool = inferredTool || "Gemini";
  } else if (
    host === "docs.google.com" &&
    /^\/document\/(?:u\/\d+\/)?d\/[\w-]+/.test(path)
  ) {
    category = "GOOGLE_DOC";
    inferredTool = inferredTool || "Google Docs";
  } else if (
    host === "drive.google.com" &&
    /^\/(?:file\/d\/[\w-]+|open\b|drive\/(?:u\/\d+\/)?folders\/[\w-]+)/.test(
      path,
    )
  ) {
    category = "GOOGLE_DRIVE_FILE";
    inferredTool = inferredTool || "Google Drive";
  } else if (
    /(?:lyria|musicfx|music\.youtube|suno|udio|soundraw|aiva)/i.test(host) ||
    (/(?:lyria|track|audio|music)\s*(?:share\s*)?link/i.test(hint) &&
      !/(?:gemini\.google\.com|docs\.google\.com)/i.test(host))
  ) {
    category = "AUDIO_GENERATION_LINK";
    inferredTool = inferredTool || (host.includes("lyria") ? "Lyria" : host);
  } else if (
    /(?:veo|videofx|labs\.google\/fx\/tools\/flow|runwayml|pika\.art|kling|sora)/i.test(
      host + path,
    ) ||
    /(?:video)\s*(?:generation|share\s*)?link/i.test(hint)
  ) {
    category = "VIDEO_GENERATION_LINK";
    inferredTool = inferredTool || host;
  } else if (
    /(?:nanobanana|nano-banana|imagefx|midjourney|ideogram|firefly|leonardo\.ai|labs\.google\/fx\/tools\/image-fx)/i.test(
      host + path,
    ) ||
    /(?:nano\s*banana|image\s*generation)\s*(?:session|share)?\s*link/i.test(
      hint,
    )
  ) {
    category = "IMAGE_GENERATION_LINK";
    inferredTool = inferredTool || host;
  } else if (/^(?:localhost|127\.0\.0\.1)$/i.test(host)) {
    category = "UNKNOWN";
  } else if (
    /(?:google\.com|youtube\.com|youtu\.be|github\.com|canva\.com|figma\.com|notion\.so|slides\.google\.com)/i.test(
      host,
    )
  ) {
    category = "EXTERNAL_EVIDENCE";
  } else {
    category = "EXTERNAL_EVIDENCE";
  }

  return {
    url: trimmed,
    category,
    temporary: category === "TEMPORARY_MEDIA_URL",
    valid: true,
    sourceTool: inferredTool || host,
  };
}

export function extractUrlsFromText(text) {
  if (typeof text !== "string" || !text) return [];
  const matches = text.match(/https:\/\/[^\s<>"'\]]+/g) || [];
  return [...new Set(matches.map((u) => u.replace(/[.,;)\]]+$/, "")))];
}

export function collectLinks(messages, { conversation = {}, at = new Date() } = {}) {
  const seen = new Map();
  const add = (raw, meta) => {
    const info = classifyLink(raw, {
      context: meta.text || "",
      sourceTool: meta.sourceTool || "",
    });
    if (!info) return;
    const key = info.category + "|" + info.url;
    const existing = seen.get(key);
    const priority = {
      user_supplied: 4,
      service_generated: 3,
      observed_anchor: 2,
      text_mention: 1,
    };
    if (existing) {
      if ((priority[meta.kind] || 0) > (priority[existing.kind] || 0)) {
        existing.kind = meta.kind;
        existing.text = meta.text || existing.text;
        existing.sourceMessageId =
          meta.sourceMessageId || existing.sourceMessageId;
      }
      return;
    }
    const warnings = [];
    if (info.temporary)
      warnings.push(
        "Temporary media URL expires; download the original file or upload manually.",
      );
    if (meta.kind === "text_mention")
      warnings.push(
        "Mentioned in message text only; confirm this is a real link.",
      );
    seen.set(key, {
      url: info.url,
      category: info.category,
      text: String(meta.text || "").slice(0, 240),
      sourceMessageId: meta.sourceMessageId || "",
      sourceTool: info.sourceTool,
      kind: meta.kind || "observed_anchor",
      temporary: info.temporary,
      verified: false,
      capturedAt: at,
      warnings,
    });
  };

  if (conversation.url)
    add(conversation.url, {
      kind: "service_generated",
      text: conversation.title || "Private Gemini conversation",
      sourceTool: "Gemini",
    });
  if (conversation.shareUrl)
    add(conversation.shareUrl, {
      kind: "user_supplied",
      text: "Gemini share link",
      sourceTool: "Gemini",
    });

  for (const m of messages || []) {
    const messageId = m.id || "";
    const text = m.text || m.content || "";
    for (const item of m.links || []) {
      const raw = typeof item === "string" ? item : item?.url;
      const label = typeof item === "string" ? "" : item?.text || "";
      const kind =
        typeof item === "object" && item?.kind
          ? item.kind
          : m.role === "user"
            ? "user_supplied"
            : "observed_anchor";
      add(raw, {
        kind,
        text: label,
        sourceMessageId: messageId,
      });
    }
    for (const raw of extractUrlsFromText(text)) {
      const lineMatch = text
        .split(/\r?\n/)
        .find((l) => l.includes(raw))
        ?.slice(0, 200);
      add(raw, {
        kind: m.role === "user" ? "user_supplied" : "text_mention",
        text: lineMatch || "",
        sourceMessageId: messageId,
      });
    }
  }

  return [...seen.values()];
}

export const observedLinkSchema = z.object({
  url: z.string().max(2048),
  category: z.enum(linkCategories),
  text: z.string().max(240).default(""),
  sourceMessageId: z.string().max(120).default(""),
  sourceTool: z.string().max(160).default(""),
  kind: z
    .enum([
      "user_supplied",
      "service_generated",
      "observed_anchor",
      "text_mention",
    ])
    .default("observed_anchor"),
  temporary: z.boolean().default(false),
  verified: z.boolean().default(false),
  warnings: z.array(z.string()).default([]),
});
