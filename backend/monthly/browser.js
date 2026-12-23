import { z } from "zod";
import * as db from "./models.js";
import { textDeliverable } from "./chat.js";
import { link } from "./domain.js";
import { problem } from "./files.js";
import { classifyLink } from "./links.js";

export const shareUrl = link.regex(
  /^https:\/\/(?:share\.gemini\.google\/|gemini\.google\.com\/share\/)[\w-]+\/?(?:\?[^#]*)?$/,
);
const transcript = z
  .array(
    z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string().max(60000),
      links: z.array(link).max(50).default([]),
      image: z.boolean().default(false),
      music: z.boolean().default(false),
      duration: z.number().nonnegative().optional(),
    }),
  )
  .min(1)
  .max(400);
function norm(s) {
  return s
    .toLowerCase()
    .replace(/colour/g, "color")
    .replace(/[^a-z0-9]/g, "");
}

export function parseBrowserChat(titles, input, source = "") {
  const turns = transcript.parse(input);
  if (source) shareUrl.parse(source);
  if (!turns.some((t) => t.role === "assistant" && t.content.trim()))
    problem("No readable Gemini responses found.");
  const values = new Map(),
    links = new Set();
  const labels = new Map(
    titles.filter(textDeliverable).map((t) => [norm(t), t]),
  );
  for (const t of turns) {
    for (const url of [
      ...t.links,
      ...(t.content.match(/https:\/\/[^\s<>"\]]+/g) || []).map((u) =>
        u.replace(/[.,;)]+$/, ""),
      ),
    ]) {
      if (link.safeParse(url).success) links.add(url);
    }
    if (t.role !== "assistant") continue;
    let current = "",
      parts = [];
    function finish() {
      const text = parts.join("\n").trim();
      if (
        current &&
        text &&
        !/^(pending|ready above|to be |paste |your |n\/a\b|\[insert)/i.test(
          text,
        ) &&
        !text.includes("https://")
      )
        values.set(current, { text });
      current = "";
      parts = [];
    }
    for (const raw of t.content.split("\n")) {
      const line = raw
        .trim()
        .replace(/^[#*•\s-]+/, "")
        .replaceAll("**", "");
      if (!line) continue;
      const clean = line.replace(/^\d+[.)]\s+/, "");
      const colon = clean
        .replace(/\([^)]*\)/g, (group) => " ".repeat(group.length))
        .indexOf(":");
      const heading = (colon < 0 ? clean : clean.slice(0, colon)).replace(
        /\s*\([^)]*\)\s*$/,
        "",
      );
      const title = labels.get(norm(heading));
      if (title && !line.includes("\t")) {
        finish();
        current = title;
        if (colon >= 0) parts.push(clean.slice(colon + 1).trim());
      } else if (
        /^\d+[.)]\s|^actual follow.up|^target duration|^follow.up \d|^artifact checklist|\t/i.test(
          line,
        )
      )
        finish();
      else if (current) {
        if (
          parts.join("").length &&
          !/plan|palette|script|lyrics|prompt/i.test(current)
        )
          finish();
        else parts.push(line);
      }
    }
    finish();
  }
  const record = (title, url) => {
    if (url && titles.includes(title)) values.set(title, { url });
  };
  const classified = [...links].map((u) => classifyLink(u)).filter(Boolean);
  record("Gemini planning conversation link", source);
  const docs = classified
    .filter((c) => c.category === "GOOGLE_DOC")
    .map((c) => c.url);
  if (docs.length === 1) record("Google Document link", docs[0]);
  const images = turns.filter((t) => t.image),
    music = turns.filter((t) => t.music);
  if (images.length) record("Actual Nano Banana session link", source);
  // Only user turns between two generated images count as observed image refinements.
  const edits = [];
  for (let i = 2; i < turns.length; i++) {
    if (
      turns[i].image &&
      turns[i - 1].role === "user" &&
      turns[i - 2].image
    ) {
      edits.push(turns[i - 1].content);
    }
  }
  if (edits.length && titles.includes("Actual follow-up prompts"))
    values.set("Actual follow-up prompts", { text: edits.join("\n") });
  for (const t of turns) {
    const match = t.content.match(
      /(?:lyria|track)\s+(?:share\s+)?link\s*:\s*(https:\/\/[^\s)]+)/i,
    );
    if (match && links.has(match[1]))
      record("Shareable Lyria track link", match[1]);
  }
  return {
    turns,
    source,
    links: [...links],
    images: images.length,
    music: music.length,
    duration: music.at(-1)?.duration,
    fields: Array.from(values, ([title, v]) => ({ title, ...v })),
  };
}

export async function importBrowserChat(e, s, entry, input, source) {
  const data = parseBrowserChat(e.requirements.deliverables, input, source);
  const existing = await db.Artifact.find({ sessionId: s.id });
  for (const field of data.fields) {
    const old = existing.find((a) => a.title === field.title);
    if (old && (old.verified || old.file || old.tool !== "Gemini browser"))
      continue;
    const a =
      old ||
      new db.Artifact({
        eventId: e.id,
        sessionId: s.id,
        entryId: entry.id,
        participantId: entry.participantId,
        tool: "Gemini browser",
        type: field.url ? "link" : "text",
        verified: false,
      });
    if (old && old.text === field.text && old.url === field.url) continue;
    if (old)
      a.history.push({
        text: a.text,
        url: a.url,
        source: a.prompt,
        at: a.updatedAt,
      });
    Object.assign(a, field, { prompt: source || "Linked Gemini tab" });
    await a.save();
  }
  s.browserChat = { ...data, at: new Date(), accountId: s.accountId };
  s.status = data.fields.length ? "REVIEW_REQUIRED" : "COLLECTING_ARTIFACTS";
  s.error = "";
}
