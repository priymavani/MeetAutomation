// Inject only into a session's requested tab, never a profile-wide content script.
function inspectGemini({ action, email, prompt, message, url, manual, reuse }) {
  if (location.origin !== "https://gemini.google.com") return;
  const shared = action === "shared";
  if (
    !(
      shared ? /^\/share\/[\w-]+\/?$/ : /^\/(?:u\/\d+\/)?app(?:\/[\w-]+)?\/?$/
    ).test(location.pathname)
  )
    return;
  const visible = (n) => n.getClientRects().length > 0;
  if (!shared) {
    const account = [
      ...document.querySelectorAll("a[aria-label],button[aria-label]"),
    ].find(
      (n) =>
        visible(n) &&
        (/Google Account/i.test(n.getAttribute("aria-label")) ||
          n.href?.includes("accounts.google.com/SignOutOptions")),
    );
    const address = account
      ?.getAttribute("aria-label")
      .match(/[\w.+-]+@[\w.-]+\.[a-z]+/i)?.[0];
    if (!address) return;
    if (address.toLowerCase() !== email.toLowerCase())
      return {
        error: "Different Gemini account. Switch accounts and try again.",
      };
  }
  const route = location.pathname.match(
    /^\/(?:u\/\d+\/)?app(?:\/([\w-]+))?\/?$/,
  )?.[1];
  const target = url?.split("/").at(-1);
  const error = {
    error:
      "This is a different conversation. Resume the saved chat or link it manually.",
  };
  const ready = {
    ready: true,
    verified: true,
    email,
    url: location.origin + location.pathname,
  };
  const normalize = (t) => t.trim().replace(/\s+/g, " ");
  if (!shared) {
    if (target && route !== target) return route ? error : undefined;
    if (route && !target && !reuse) return error;
    if (route && !manual) {
      const first = document.querySelector(".query-text");
      if (!first) return;
      if (
        normalize(first.innerText.replace(/^You said[^\n]*\n+/i, "")) !==
        normalize(prompt)
      )
        return error;
    }
    if (route && ["open", "link", "resume", "observe"].includes(action))
      return ready;
    if (
      !route &&
      (action === "observe" ||
        action === "link" ||
        action === "next" ||
        action === "capture")
    )
      return;
  }
  if (
    document.querySelector(
      'button[aria-label*="Stop response" i],button[aria-label*="Stop generating" i]',
    )
  )
    return { error: "Wait for Gemini to finish responding." };
  if (
    !shared &&
    action !== "capture" &&
    action !== "next" &&
    document.querySelector(".query-text,message-content")
  )
    return error;
  const turns = [...document.querySelectorAll(".query-text, message-content")]
    .filter(visible)
    .map((n) => {
      const user = n.matches(".query-text");
      const content = (
        user ? n.innerText.replace(/^You said[^\n]*\n+/i, "") : n.innerText
      ).trim();
      return {
        role: user ? "user" : "assistant",
        content,
        links: [...n.querySelectorAll("a[href]")]
          .map((a) => a.href)
          .filter((x) => x.startsWith("https://") && x.length <= 2048)
          .slice(0, 50),
        image: !!n.querySelector("generated-image img"),
        music: !!n.querySelector("generated-music"),
        duration: [
          ...n.querySelectorAll("generated-music video,generated-music audio"),
        ]
          .map((x) => x.duration)
          .find(Number.isFinite),
      };
    })
    .filter((t) => t.content || t.image || t.music);
  if (["next", "capture"].includes(action) && !manual) {
    const compact = (t) => t.replace(/\s+/g, "").toLowerCase();
    if (!turns.length) return;
    if (
      turns[0].role !== "user" ||
      compact(turns[0].content) !== compact(prompt)
    )
      return {
        error:
          "This tab no longer matches the master prompt. Import its share link instead.",
      };
  }
  if (action === "shared" || action === "capture") {
    if (!turns.some((t) => t.role === "assistant")) return;
    if (JSON.stringify(turns).length > 180000)
      return { error: "Chat too long. Import the relevant response manually." };
    return { turns };
  }
  if (action === "open" && turns.length)
    return {
      error:
        "Gemini restored an existing conversation. Start a new chat and paste the copied prompt.",
    };
  const editors = [
    ...document.querySelectorAll(
      'rich-textarea [contenteditable="true"], .ql-editor[contenteditable="true"], [role="textbox"][contenteditable="true"]',
    ),
  ].filter(visible);
  if (editors.length !== 1) return;
  const editor = editors[0];
  if (
    reuse &&
    normalize(editor.innerText) === normalize(prompt) &&
    action !== "next"
  )
    return ready;
  if (action === "resume")
    return {
      error:
        "No saved conversation. Verify the original tab and link the private chat manually.",
    };
  if (editor.innerText.trim())
    return {
      error: "Your unsent text was left intact. Send or clear it first.",
    };
  editor.focus();
  if (
    !document.execCommand(
      "insertText",
      false,
      action === "open" ? prompt : message,
    ) ||
    !editor.innerText.trim()
  )
    return { error: "Paste failed. Use Copy session prompt." };
  if (
    editor.innerText.replace(/\r\n/g, "\n").trim() !==
    (action === "open" ? prompt : message).replace(/\r\n/g, "\n").trim()
  )
    return {
      error: "Check the prepared text. Gemini changed the pasted content.",
    };
  return ready;
}

// Phase 5 full conversation + media collector executed inside the explicitly associated tab.
async function collectGeminiConversation(job, adapter) {
  const S = adapter.selectors;
  if (location.origin !== adapter.origin)
    return { error: "Not a Gemini page." };
  const routeRe = new RegExp(adapter.privateRoute);
  const routeMatch = location.pathname.match(routeRe);
  if (!routeMatch)
    return { error: "Open the associated private Gemini conversation first." };
  const visible = (n) => n && n.getClientRects().length > 0;
  const inExcluded = (n) => !!n.closest(S.excludeContainers);

  const accountEl = [...document.querySelectorAll(S.account)].find(
    (n) =>
      visible(n) &&
      (/Google Account/i.test(n.getAttribute("aria-label") || "") ||
        n.href?.includes("accounts.google.com/SignOutOptions")),
  );
  const emailFound = accountEl
    ?.getAttribute("aria-label")
    ?.match(/[\w.+-]+@[\w.-]+\.[a-z]+/i)?.[0];
  if (!emailFound)
    return {
      error: "Could not verify the active Google account on Gemini.",
      diagnostics: { accountMatched: false },
    };
  if (emailFound.toLowerCase() !== String(job.email || "").toLowerCase())
    return {
      error: "Different Gemini account. Switch accounts and try again.",
      diagnostics: { accountMatched: false },
    };

  const routeId = routeMatch[1] || "";
  const targetId = job.url ? job.url.split("/").filter(Boolean).at(-1) : "";
  if (targetId && routeId !== targetId)
    return {
      error:
        "This is a different conversation. Resume the saved chat for this response.",
    };
  if (!routeId && !job.manual)
    return {
      error:
        "No private conversation ID yet. Send your prompt in Gemini and wait until the chat URL updates.",
    };

  if (document.querySelector(S.generating)) {
    return {
      pending: true,
      error:
        "Gemini is still generating a response. Wait for it to finish and click Capture Response again.",
      diagnostics: { generating: true },
    };
  }

  const root =
    [...document.querySelectorAll(S.main)].find((n) => !inExcluded(n)) ||
    document;

  // Bounded scroll-to-top probe for virtualized/lazy-loaded history.
  const scroller = [...document.querySelectorAll(S.scroller)].find(
    (n) => !inExcluded(n) && n.scrollHeight > n.clientHeight + 40,
  );
  const partialReasons = [];
  if (scroller && scroller.scrollTop > 0) {
    let lastCount = root.querySelectorAll(S.turns).length;
    for (let step = 0; step < 3; step++) {
      scroller.scrollTop = 0;
      await new Promise((done) => setTimeout(done, 250));
      const nextCount = root.querySelectorAll(S.turns).length;
      if (nextCount === lastCount) break;
      lastCount = nextCount;
      if (step === 2)
        partialReasons.push(
          "Conversation kept loading earlier turns after 3 scroll attempts; capture marked partial.",
        );
    }
  }
  if (root.querySelector(S.loadEarlier)) {
    partialReasons.push(
      "A 'load earlier' control is still present; earlier messages may not be rendered.",
    );
  }

  const nodes = [...root.querySelectorAll(S.turns)].filter(
    (n) => visible(n) && !inExcluded(n),
  );
  if (!nodes.length) {
    return {
      error: "No conversation messages found on this page.",
      diagnostics: {
        adapterVersion: adapter.version,
        accountMatched: true,
        turnsFound: 0,
      },
    };
  }

  const firstText = (nodes[0].innerText || "").replace(/^You said[^\n]*\n+/i, "");
  const compact = (t) => String(t || "").replace(/\s+/g, "").toLowerCase();
  if (!job.manual && job.prompt && compact(firstText) !== compact(job.prompt)) {
    return {
      error:
        "This conversation's opening prompt does not match this response. Link manually if intended.",
      diagnostics: {
        adapterVersion: adapter.version,
        accountMatched: true,
        promptMatched: false,
      },
    };
  }

  const titleEl = [...document.querySelectorAll(S.title)].find(
    (n) => visible(n) && !inExcluded(n),
  );
  const title = (titleEl?.innerText || document.title || "")
    .replace(/\s*[-|–]\s*Google Gemini\s*$/i, "")
    .trim()
    .slice(0, 200);

  const cats = Array.isArray(job.categories) ? job.categories : null;
  const wantMedia = (kind) => {
    if (!cats || !cats.length) return true;
    if (kind === "image") return cats.includes("images");
    if (kind === "audio") return cats.includes("audio");
    if (kind === "video") return cats.includes("video");
    return true;
  };

  async function tryFetchBytes(src, maxBytes = 6 * 1024 * 1024) {
    if (!src || typeof src !== "string")
      return { ok: false, reason: "No direct media URL exposed." };
    if (/^data:/i.test(src)) {
      const m = src.match(/^data:([^;]+);base64,(.+)$/);
      if (!m) return { ok: false, reason: "Unsupported data URL format." };
      return { ok: true, mime: m[1], base64: m[2] };
    }
    if (!/^blob:|^https:\/\//i.test(src))
      return { ok: false, reason: "Unsupported media URL scheme." };
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(src, {
        credentials: "omit",
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok)
        return {
          ok: false,
          reason: `Media request returned HTTP ${res.status}. Upload manually.`,
        };
      const blob = await res.blob();
      if (!blob.size || blob.size > maxBytes)
        return {
          ok: false,
          reason: "Media exceeds inline transfer cap (6 MB). Download and upload manually.",
        };
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const out = String(reader.result || "");
          resolve(out.includes(",") ? out.split(",")[1] : out);
        };
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(blob);
      });
      return { ok: true, mime: blob.type || "", size: blob.size, base64 };
    } catch {
      return {
        ok: false,
        reason:
          "Browser security/CORS prevented direct download. Download from Gemini and upload manually.",
      };
    }
  }

  function extractBlocks(el) {
    const blocks = [];
    for (const child of el.querySelectorAll("h1,h2,h3,h4,pre,ul,ol,p")) {
      if (child.closest("pre") && child.tagName !== "PRE") continue;
      const t = (child.innerText || "").trim();
      if (!t) continue;
      const tag = child.tagName.toLowerCase();
      if (/^h\d$/.test(tag))
        blocks.push({ type: "heading", level: Number(tag[1]), text: t.slice(0, 400) });
      else if (tag === "pre")
        blocks.push({ type: "code", text: t.slice(0, 8000) });
      else if (tag === "ul" || tag === "ol")
        blocks.push({ type: "list", ordered: tag === "ol", text: t.slice(0, 4000) });
      else blocks.push({ type: "paragraph", text: t.slice(0, 4000) });
      if (blocks.length >= 120) break;
    }
    return blocks;
  }

  const at = new Date().toISOString();
  const messages = [];
  const mediaPayloads = [];
  let mediaTotalBytes = 0;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const isUser = n.matches(S.userMatch) || n.getAttribute("data-message-role") === "user";
    const text = (
      isUser
        ? (n.innerText || "").replace(/^You said[^\n]*\n+/i, "")
        : n.innerText || ""
    ).trim();
    const id =
      n.getAttribute("data-message-id") ||
      n.id ||
      `m${i + 1}`;
    const links = [...n.querySelectorAll(S.anchors)]
      .map((a) => ({
        url: a.href,
        text: (a.innerText || a.getAttribute("aria-label") || "").trim().slice(0, 200),
        kind: isUser ? "user_supplied" : "observed_anchor",
      }))
      .filter((l) => /^https:\/\//i.test(l.url) && l.url.length <= 2048)
      .slice(0, 50);

    const mediaRefs = [];
    if (!isUser) {
      // Generated images (excluding icons, avatars, tiny UI thumbnails)
      const imgs = [...n.querySelectorAll(S.images)].filter((img) => {
        const w = img.naturalWidth || img.width || 0;
        const h = img.naturalHeight || img.height || 0;
        return (w === 0 && h === 0) || (w >= 120 && h >= 120);
      });
      for (let j = 0; j < imgs.length; j++) {
        const img = imgs[j];
        const mid = `${id}-img-${j + 1}`;
        const src = img.currentSrc || img.src || "";
        const ref = {
          id: mid,
          kind: "image",
          title: (img.alt || `Generated image ${j + 1}`).slice(0, 160),
          url: /^https:|^blob:/i.test(src) ? src.slice(0, 2048) : "",
          width: img.naturalWidth || undefined,
          height: img.naturalHeight || undefined,
          downloadAvailable: !!src,
          status: "detected",
        };
        if (wantMedia("image") && mediaTotalBytes < 12 * 1024 * 1024) {
          const got = await tryFetchBytes(src);
          if (got.ok) {
            mediaTotalBytes += got.size || Math.floor((got.base64.length * 3) / 4);
            mediaPayloads.push({
              ...ref,
              mime: got.mime,
              size: got.size,
              base64: got.base64,
              filename: `${mid}.${(got.mime || "image/png").split("/")[1]?.replace("jpeg", "jpg") || "png"}`,
              status: "downloaded",
            });
            ref.status = "downloaded";
          } else {
            ref.reason = got.reason;
          }
        }
        mediaRefs.push(ref);
      }

      // Generated audio / Lyria tracks
      const audNodes = [...n.querySelectorAll(S.audioContainers)];
      const seenAud = new Set();
      for (let j = 0; j < audNodes.length; j++) {
        const container = audNodes[j];
        if (seenAud.has(container) || container.closest(S.audioContainers) !== container)
          continue;
        seenAud.add(container);
        const mid = `${id}-aud-${j + 1}`;
        const audioEl =
          container.tagName === "AUDIO"
            ? container
            : container.querySelector("audio, video");
        const src = audioEl?.currentSrc || audioEl?.src || "";
        const duration = Number.isFinite(audioEl?.duration)
          ? audioEl.duration
          : undefined;
        const ref = {
          id: mid,
          kind: "audio",
          title: (
            container.getAttribute("data-title") ||
            container.getAttribute("aria-label") ||
            `Generated audio ${j + 1}`
          ).slice(0, 160),
          url: /^https:|^blob:/i.test(src) ? src.slice(0, 2048) : "",
          duration,
          downloadAvailable: !!src,
          status: "detected",
        };
        if (wantMedia("audio") && src && mediaTotalBytes < 12 * 1024 * 1024) {
          const got = await tryFetchBytes(src);
          if (got.ok) {
            mediaTotalBytes += got.size || Math.floor((got.base64.length * 3) / 4);
            mediaPayloads.push({
              ...ref,
              mime: got.mime,
              size: got.size,
              base64: got.base64,
              filename: `${mid}.${(got.mime || "audio/mpeg").split("/")[1]?.replace("mpeg", "mp3") || "mp3"}`,
              status: "downloaded",
            });
            ref.status = "downloaded";
          } else {
            ref.reason = got.reason;
          }
        } else if (!src) {
          ref.reason =
            "Audio player detected, but no direct downloadable audio file URL is exposed.";
        }
        mediaRefs.push(ref);
      }

      // Generated video
      const vidNodes = [...n.querySelectorAll(S.videoContainers)].filter(
        (v) => !v.closest(S.audioContainers),
      );
      for (let j = 0; j < vidNodes.length; j++) {
        const container = vidNodes[j];
        const vidEl =
          container.tagName === "VIDEO"
            ? container
            : container.querySelector("video");
        const src = vidEl?.currentSrc || vidEl?.src || "";
        const duration = Number.isFinite(vidEl?.duration)
          ? vidEl.duration
          : undefined;
        const mid = `${id}-vid-${j + 1}`;
        const ref = {
          id: mid,
          kind: "video",
          title: (
            container.getAttribute("aria-label") || `Generated video ${j + 1}`
          ).slice(0, 160),
          url: /^https:|^blob:/i.test(src) ? src.slice(0, 2048) : "",
          duration,
          downloadAvailable: !!src,
          status: "detected",
        };
        if (wantMedia("video") && src && mediaTotalBytes < 12 * 1024 * 1024) {
          const got = await tryFetchBytes(src);
          if (got.ok) {
            mediaTotalBytes += got.size || Math.floor((got.base64.length * 3) / 4);
            mediaPayloads.push({
              ...ref,
              mime: got.mime,
              size: got.size,
              base64: got.base64,
              filename: `${mid}.${(got.mime || "video/mp4").split("/")[1] || "mp4"}`,
              status: "downloaded",
            });
            ref.status = "downloaded";
          } else {
            ref.reason = got.reason;
          }
        } else if (!src) {
          ref.reason =
            "Video detected, but no direct downloadable file URL is exposed.";
        }
        mediaRefs.push(ref);
      }
    }

    if (!text && !mediaRefs.length && !links.length) continue;
    messages.push({
      id,
      seq: messages.length + 1,
      role: isUser ? "user" : "assistant",
      text,
      blocks: extractBlocks(n),
      links,
      media: mediaRefs,
      conversationId: routeId,
      capturedAt: at,
    });
  }

  // Detect any genuinely existing shareable link WITHOUT silently publishing.
  let existingShareUrl = "";
  const shareCandidate = [...document.querySelectorAll(S.shareLinks)].find((el) =>
    visible(el),
  );
  if (shareCandidate) {
    existingShareUrl = shareCandidate.href || shareCandidate.value || "";
  }

  const canonicalUrl = routeId
    ? `https://gemini.google.com/app/${routeId}`
    : "";

  return {
    ready: true,
    verified: true,
    email: emailFound,
    url: canonicalUrl || location.origin + location.pathname,
    conversation: {
      url: canonicalUrl,
      conversationId: routeId,
      shareUrl: existingShareUrl,
      title,
    },
    messages,
    media: mediaPayloads,
    completeness: partialReasons.length
      ? "PARTIAL"
      : messages.length
        ? "COMPLETE"
        : "EMPTY",
    partialReasons,
    diagnostics: {
      adapterVersion: adapter.version,
      accountMatched: true,
      promptMatched: job.manual ? null : true,
      turnsFound: messages.length,
      shareControlsFound: document.querySelectorAll(S.shareButtons).length,
      downloadControlsFound: document.querySelectorAll(S.downloadButtons).length,
      existingShareDetected: !!existingShareUrl,
    },
    capturedAt: at,
  };
}

const mapKey = (id) => "gemini-session:" + id;
const mappings = chrome.storage.session;
const running = new Map();
async function inspect(id, job) {
  const tab = await chrome.tabs.get(id);
  if (
    tab.status !== "complete" ||
    !tab.url?.startsWith("https://gemini.google.com/")
  )
    return;
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: id },
    func: inspectGemini,
    args: [job],
  });
  return result;
}
async function collect(id, job) {
  const tab = await chrome.tabs.get(id);
  if (
    tab.status !== "complete" ||
    !tab.url?.startsWith("https://gemini.google.com/")
  )
    return { error: "The Gemini tab is not ready yet. Wait for it to load." };
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: id },
    func: collectGeminiConversation,
    args: [job, globalThis.GEMINI_ADAPTER],
  });
  return result;
}
async function activate(id) {
  const tab = await chrome.tabs.update(id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}
async function runGemini(job) {
  const { action, email, session, source, ref } = job;
  const key = mapKey(session);
  const old = (await mappings.get(key))[key];
  const launch = ["open", "resume", "link"].includes(action);
  let id,
    reuse = false;
  if (action === "shared") {
    if (
      !/^https:\/\/(?:share\.gemini\.google\/|gemini\.google\.com\/share\/)[\w-]+\/?(?:\?[^#]*)?$/.test(
        source,
      )
    )
      throw Error();
    id = (await chrome.tabs.create({ url: source, active: false })).id;
  } else {
    if (
      old &&
      (old.email !== email ||
        old.ref.eventId !== ref.eventId ||
        old.ref.accountId !== ref.accountId ||
        old.promptChecksum !== job.promptChecksum)
    )
      return {
        error: "Account or session changed. Verify the original response.",
      };
    const tab = old && (await chrome.tabs.get(old.id).catch(() => null));
    const bound = job.url || old?.url || "";
    if (bound && !/^https:\/\/gemini\.google\.com\/app\/[\w-]+$/.test(bound))
      throw Error();
    const live = tab?.url?.match(
      /^https:\/\/gemini\.google\.com\/(?:u\/\d+\/)?app(?:\/([\w-]+))?\/?(?:\?.*)?$/,
    );
    if (live && (!bound || live[1] === bound.split("/").at(-1))) {
      id = old.id;
      reuse = true;
    } else if (action === "captureResponse" && bound) {
      // Allow recapturing a saved private conversation if its tab was closed.
      if ((await verifyIdentity(email)) !== true)
        return {
          error: "Sign in to the selected Google account and verify it first.",
          login: true,
        };
      id = (
        await chrome.tabs.create({
          url: bound + "?authuser=" + encodeURIComponent(email),
          active: false,
        })
      ).id;
    } else {
      if (!launch || (!bound && (action === "resume" || old?.verified)))
        return {
          error:
            "The original tab is unavailable. Link the existing private chat. No new chat was opened.",
        };
      if ((await verifyIdentity(email)) !== true)
        return {
          error: "Sign in to the selected Google account and verify it first.",
          login: true,
        };
      id = (
        await chrome.tabs.create({
          url:
            (bound || "https://gemini.google.com/app") +
            "?authuser=" +
            encodeURIComponent(email),
        })
      ).id;
    }
    job = {
      ...job,
      url: bound,
      reuse: reuse && !!old.verified,
      manual: !!(job.manual || old?.manual),
    };
    if (launch && !reuse && !old?.verified)
      await mappings.set({ [key]: { ...job, id, verified: false } });
  }

  if (action === "captureResponse") {
    for (let i = 0; i < 20; i++) {
      await new Promise((done) => setTimeout(done, 400));
      const t = await chrome.tabs.get(id).catch(() => null);
      if (!t) return { error: "Gemini tab was closed during capture." };
      if (t.status !== "complete") continue;
      const result = await collect(id, job);
      if (result) {
        if (result.ready) {
          await mappings.set({
            [key]: {
              ...job,
              id,
              url: result.conversation?.url || job.url,
              verified: true,
              status: result.conversation?.url
                ? "CONVERSATION_LINKED"
                : old?.status || "PROMPT_READY",
              captureStatus: result.completeness === "PARTIAL" ? "PARTIALLY_CAPTURED" : "CAPTURING_CONVERSATION",
            },
          });
        }
        return { ...result, tabId: id };
      }
    }
    return {
      error: "Timed out waiting for the Gemini conversation to finish loading.",
    };
  }

  let last = "";
  for (let i = 0; i < 32; i++) {
    await new Promise((done) => setTimeout(done, 350));
    const result = await inspect(id, job);
    if (!result) continue;
    if (result.error) return result;
    if (result.turns) {
      const snapshot = JSON.stringify(result.turns);
      if (last !== snapshot) {
        last = snapshot;
        continue;
      }
    }
    if (launch) {
      const match = result.url.match(/\/app\/([\w-]+)\/?$/);
      const url = match ? "https://gemini.google.com/app/" + match[1] : "";
      await mappings.set({
        [key]: {
          ...job,
          id,
          url,
          verified: true,
          status: url ? "CONVERSATION_LINKED" : "PROMPT_READY",
        },
      });
      await activate(id);
    } else if (action === "next") await activate(id);
    return { ...result, tabId: id };
  }
  return {
    error:
      action === "shared"
        ? "Check access to the shared chat."
        : "Could not confirm the account, conversation or editor. Check the Gemini tab manually.",
  };
}
globalThis.geminiWorkspace = async (job) => {
  if (running.has(job.session))
    return { error: "This response is already busy." };
  running.set(job.session, true);
  try {
    return await runGemini(job);
  } finally {
    running.delete(job.session);
  }
};
globalThis.observeGemini = async function (socket, tabId) {
  if (!socket?.connected) return;
  const data = await mappings.get(null);
  for (const [key, row] of Object.entries(data)) {
    if (
      !key.startsWith("gemini-session:") ||
      !row.verified ||
      row.url ||
      running.has(row.session) ||
      (tabId && row.id !== tabId)
    )
      continue;
    try {
      const found = await inspect(row.id, {
        ...row,
        action: "observe",
        reuse: true,
      });
      if (!found?.verified) continue;
      const ok = await socket
        .timeout(5000)
        .emitWithAck("geminiObserved", {
          ref: row.ref,
          tabId: row.id,
          email: row.email,
          url: found.url,
          verified: true,
        });
      if (
        ok &&
        (await mappings.get(key))[key]?.ref.requestId === row.ref.requestId
      ) {
        const url =
          "https://gemini.google.com/app/" +
          found.url.split("/").filter(Boolean).at(-1);
        await mappings.set({
          [key]: { ...row, url, status: "CONVERSATION_LINKED" },
        });
      }
    } catch {
      /* A closed tab or disconnected controller can be recovered on resume. */
    }
  }
};
