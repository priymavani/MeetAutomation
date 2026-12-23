import { fileTypeFromBuffer } from "file-type";
import {
  Input,
  BufferSource,
  ALL_FORMATS,
  EncodedPacketSink,
} from "mediabunny";
import { bytesFor, imageDimensions } from "./files.js";
import { checksum } from "./sessions.js";
import { evidenceURL } from "./evidence-links.js";
import { isTemporaryUrl } from "./links.js";

const fileTypes = {
  IMAGE: "image/",
  AUDIO: "audio/",
  VIDEO: "video/",
  PDF: "application/pdf",
  PRESENTATION: "application/pdf",
  DOCUMENT: "application/pdf",
  FILE: "",
};
const allowed = {
  CHAT_LINK: ["PUBLIC_GEMINI_SHARE", "PRIVATE_GEMINI_CHAT"],
  DOCUMENT_LINK: ["GOOGLE_DOC", "GOOGLE_DRIVE_FILE"],
  DOCUMENT: ["GOOGLE_DOC", "GOOGLE_DRIVE_FILE"],
};

async function media(bytes, video) {
  const input = new Input({
    source: new BufferSource(bytes),
    formats: ALL_FORMATS,
  });
  try {
    const track = video
      ? await input.getPrimaryVideoTrack()
      : await input.getPrimaryAudioTrack();
    if (
      !track ||
      !(await new EncodedPacketSink(track).getFirstPacket())?.data.length
    )
      throw Error();
    const duration = await track.computeDuration();
    if (!(duration > 0 && Number.isFinite(duration))) throw Error();
    return {
      duration,
      ...(video
        ? {
            width: await track.getDisplayWidth(),
            height: await track.getDisplayHeight(),
          }
        : {}),
    };
  } finally {
    input.dispose();
  }
}
async function inspectFile(a, s, r, check, meta) {
  const file = a.file,
    v = r.validation || {};
  if (!file)
    return check(false, r.type + " file missing. Upload the actual file.");
  if (file.storagePath) {
    if (
      !file.storagePath.startsWith(
        "events/" + s.eventId + "/responses/" + s._id + "/",
      )
    )
      return check(false, "File belongs to another response.");
  }
  let bytes;
  try {
    bytes = await bytesFor(s.eventId, file);
  } catch {
    return check(false, "Stored file is inaccessible. Upload it again.");
  }
  check(
    bytes.length > 0 &&
      bytes.length === file.size &&
      bytes.length <= Math.min(24 * 1024 * 1024, v.maxBytes ?? Infinity),
    "File size and configured limit",
  );
  check(checksum(bytes) === file.hash, "SHA-256 matches stored bytes");
  const mime = (await fileTypeFromBuffer(bytes).catch(() => null))?.mime;
  if (
    !check(
      mime && mime === file.mime && mime.startsWith(fileTypes[r.type]),
      "File format matches recorded MIME and required type",
    )
  )
    return;
  check(
    !v.mimeTypes?.length ||
      v.mimeTypes.some((t) =>
        t.endsWith("/*") ? mime.startsWith(t.slice(0, -1)) : t === mime,
      ),
    "Allowed format",
  );
  if (mime.startsWith("image/")) {
    const dims = await imageDimensions(bytes);
    if (
      check(dims?.width > 0 && dims.height > 0, "Image decodes with dimensions")
    )
      Object.assign(meta, dims);
  } else if (/^(audio|video)\//.test(mime)) {
    try {
      if (mime === "audio/wav" && bytes.readUInt32LE(4) + 8 > bytes.length)
        throw Error();
      const info = await media(bytes, mime.startsWith("video/"));
      Object.assign(meta, info, { observedDuration: a.metadata?.duration });
      check(true, "Readable media track and independent duration");
      if (v.minDuration != null || v.maxDuration != null)
        check(
          info.duration >= (v.minDuration ?? 0) &&
            info.duration <= (v.maxDuration ?? Infinity),
          "Duration within " +
            (v.minDuration ?? 0) +
            "–" +
            (v.maxDuration ?? "unlimited") +
            " seconds",
        );
    } catch {
      check(
        false,
        "Media corrupt or unsupported. Independent duration unavailable.",
      );
    }
  } else if (mime === "application/pdf") {
    try {
      const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const doc = await pdf.getDocument({
        data: Uint8Array.from(bytes),
        isEvalSupported: false,
        stopAtErrors: true,
      }).promise;
      try {
        check(doc.numPages > 0, "Readable PDF pages");
        meta.pages = doc.numPages;
        const sections = v.sections || [];
        if (sections.length) {
          let content = "";
          for (let i = 1; i <= Math.min(doc.numPages, 80); i++)
            content += (await (await doc.getPage(i)).getTextContent()).items
              .map((x) => x.str)
              .join(" ");
          for (const section of sections)
            check(
              content.toLowerCase().includes(section.toLowerCase()),
              "Required section " + section,
            );
        }
      } finally {
        await doc.destroy();
      }
    } catch {
      check(false, "PDF unreadable or encrypted");
    }
  }
  for (const k of ["Width", "Height"])
    if (v["min" + k] != null || v["max" + k] != null) {
      const n = meta[k.toLowerCase()];
      check(
        n >= (v["min" + k] ?? 0) && n <= (v["max" + k] ?? Infinity),
        "Configured " + k.toLowerCase() + " range",
      );
    }
}

export async function validateEvidence(r, a, s, cap, access = "UNKNOWN") {
  const passed = [],
    failed = [],
    warnings = [],
    meta = {},
    v = r.validation || {};
  function check(ok, label) {
    (ok ? passed : failed).push(label);
    return !!ok;
  }
  const ids = a.sourceMessageIds || [],
    messages = cap?.messages || [],
    refs = ids.map((id) => messages.find((m) => m.id === id));
  const source = ids.length && refs.every(Boolean) ? "OBSERVED" : "UNCONFIRMED";
  if (ids.length)
    check(
      !!cap &&
        refs.every(
          (m) =>
            m &&
            (!m.conversationId ||
              !s.conversation?.conversationId ||
              m.conversationId === s.conversation.conversationId),
        ) &&
        new Set(ids).size === ids.length,
      "Source messages match the conversation",
    );
  if (!ids.length || cap?.method !== "EXTENSION_LIVE")
    warnings.push("Check original source and authorship.");
  if (cap?.completeness === "PARTIAL")
    warnings.push(
      "Partial transcript. Compare against the original conversation.",
    );
  if (a.extractionConfidence < 0.75 || a.captureStatus === "AMBIGUOUS")
    warnings.push(
      "Low confidence or ambiguous extraction. Compare candidates.",
    );
  if (a.reviewState === "CHANGED")
    warnings.push("Evidence changed. Review the selection again.");
  if (
    v.formatting?.length ||
    r.type.startsWith("DOCUMENT") ||
    r.type === "PRESENTATION"
  ) {
    meta.formatting = "UNKNOWN";
    warnings.push(
      "Inspect the document and required sections manually. " +
        [...(v.formatting || []), ...(v.sections || [])].join(", "),
    );
  }
  if (
    r.type.endsWith("_LINK") ||
    (r.type === "DOCUMENT" && a.url && !v.fileUpload) ||
    (!Object.hasOwn(fileTypes, r.type) && a.url && v.domain)
  ) {
    const link = evidenceURL(a.url);
    meta.access = access;
    if (
      check(
        link,
        isTemporaryUrl(a.url)
          ? "Temporary or expired URL. Supply permanent evidence."
          : "Valid permanent HTTPS evidence URL",
      )
    ) {
      const u = new URL(a.url);
      meta.category = link.category;
      if (v.domain)
        check(
          u.hostname === v.domain.toLowerCase(),
          "Required domain " + v.domain,
        );
      const kinds = allowed[r.type] || [
        r.type,
        "PUBLIC_GEMINI_SHARE",
        "GOOGLE_DRIVE_FILE",
        ...(v.domain ? ["EXTERNAL_EVIDENCE"] : []),
      ];
      check(kinds.includes(link.category), "Correct link type for " + r.title);
      if (link.category === "PRIVATE_GEMINI_CHAT")
        check(
          !v.shareableLink &&
            u.pathname.split("/").filter(Boolean).at(-1) ===
              s.conversation?.conversationId,
          "Matching private conversation permitted",
        );
      meta.observed = !!(
        cap?.observedLinks?.some((l) => l.url === a.url) ||
        [cap?.conversation?.url, cap?.conversation?.shareUrl].includes(a.url)
      );
      check(
        !["BLOCKED_REDIRECT", "INACCESSIBLE", "RESTRICTED"].includes(access),
        "No known access failure",
      );
      warnings.push(
        "Check access and intended content manually. HTTP status cannot establish ownership.",
      );
    }
  } else if (Object.hasOwn(fileTypes, r.type)) {
    await inspectFile(a, s, r, check, meta);
    if (["AUDIO", "IMAGE", "VIDEO"].includes(r.type)) {
      const observed = cap?.observedMedia?.find(
        (m) => a.file && m.storage?.hash === a.file.hash,
      );
      const index = messages.findIndex(
        (m) => m.id === observed?.sourceMessageId,
      );
      meta.generationPrompt =
        index > 0 && messages[index - 1].role === "user"
          ? messages[index - 1].id
          : null;
      if (!meta.generationPrompt)
        warnings.push(
          "Confirm the generation prompt and original media source.",
        );
    }
  } else {
    const raw = a.text || a.prompt || "",
      t = raw.trim();
    check(
      t &&
        !/^(?:tbd|todo|n\/a|none|null|placeholder|coming soon|lorem ipsum.*|insert .+|your .+ here|\[.+\]|<.+>|\{\{.+\}\}|\.{3,})[.!]?$/i.test(
          t,
        ) &&
        !/^https?:\/\//i.test(t),
      "Actual text without placeholder",
    );
    const length = Array.from(t).length;
    check(
      length >= (v.minLength ?? 1) && length <= (v.maxLength ?? Infinity),
      "Length " +
        (v.minLength ?? 1) +
        "–" +
        (v.maxLength ?? "unlimited") +
        " characters",
    );
    const range = (v.notes || [])
      .join(" ")
      .match(/(\d+)\s*(?:to|[-–])\s*(\d+)\s+words/i);
    if (range || v.minWords != null || v.maxWords != null) {
      const count = t
          .split(/\s+/u)
          .filter((w) => /[\p{L}\p{N}]/u.test(w)).length,
        min = v.minWords ?? Number(range?.[1] || 0),
        max = v.maxWords ?? Number(range?.[2] || Infinity);
      check(
        count >= min && count <= max,
        min + "–" + max + " words (" + count + " found)",
      );
    }
    let items = t.split(/\n+/).filter((x) => x.trim()).length;
    if (r.type === "PROMPT_LIST" || r.type === "PROMPT") {
      const list = r.type === "PROMPT_LIST",
        bucket = list
          ? "followUps"
          : /master/i.test(r.title)
            ? "master"
            : /suggest/i.test(r.title)
              ? "suggested"
              : /approved/i.test(r.title)
                ? "approved"
                : "used";
      const p = cap?.prompts || {};
      const records =
        bucket === "master"
          ? [{ text: s.prompt, sourceMessageId: p.master?.matchedMessageId }]
          : p[bucket] || [];
      const matched = ids.map((id) =>
        records.find((x) => x.sourceMessageId === id),
      );
      items = matched.length;
      const kind = /nano banana|image/i.test(r.tool + " " + r.title)
        ? "image"
        : /lyria|audio|music/i.test(r.tool + " " + r.title)
          ? "audio"
          : /video|veo/i.test(r.tool + " " + r.title)
            ? "video"
            : null;
      check(
        items > 0 &&
          (list || items === 1) &&
          matched.every(
            (x, i) =>
              x &&
              refs[i] &&
              (!kind || !x.mediaKind || x.mediaKind === kind) &&
              (bucket === "suggested"
                ? refs[i].role === "assistant" && refs[i].text.includes(x.text)
                : refs[i].role === "user" && refs[i].text === x.text) &&
              (!i || messages.indexOf(refs[i - 1]) < messages.indexOf(refs[i])),
          ) &&
          matched.map((x) => x.text).join("\n---\n") === raw,
        "Exact " +
          bucket +
          " prompt attribution in order. Select the original captured messages.",
      );
    } else if (ids.length && !refs.some((m) => m?.text.includes(t)))
      warnings.push("Compare edited text against the original messages.");
    if (v.minItems != null || v.maxItems != null)
      check(
        items >= (v.minItems ?? 0) && items <= (v.maxItems ?? Infinity),
        "Required item count (" + items + " found)",
      );
  }
  return {
    passed,
    failed,
    warnings,
    meta,
    source,
    technical: failed.length ? "INVALID" : "VALID",
  };
}
