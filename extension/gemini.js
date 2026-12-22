// Inject only into a session's requested tab, never a profile-wide content script.
function inspectGemini({ action, email, prompt, message }) {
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
  if (
    document.querySelector(
      'button[aria-label*="Stop response" i],button[aria-label*="Stop generating" i]',
    )
  )
    return { error: "Wait for Gemini to finish responding." };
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
  if (action !== "open" && !shared) {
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
  const editor = [
    ...document.querySelectorAll(
      'rich-textarea [contenteditable="true"], .ql-editor[contenteditable="true"], [role="textbox"][contenteditable="true"]',
    ),
  ].find(visible);
  if (!editor) return;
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
  return { ready: true };
}
globalThis.geminiWorkspace = async (job) => {
  const { email, session, action, source } = job;
  const key = "gemini:" + session + ":" + email;
  let id;
  if (action === "shared") {
    if (
      !/^https:\/\/(?:share\.gemini\.google\/|gemini\.google\.com\/share\/)[\w-]+\/?(?:\?[^#]*)?$/.test(
        source,
      )
    )
      throw Error();
    id = (await chrome.tabs.create({ url: source, active: false })).id;
  } else if (action === "open") {
    if ((await verifyIdentity(email)) !== true)
      return {
        error: "Sign in to the selected account in this profile first.",
      };
    id = (
      await chrome.tabs.create({
        url:
          "https://gemini.google.com/app?authuser=" + encodeURIComponent(email),
      })
    ).id;
    await chrome.storage.session.set({ [key]: id });
  } else {
    id = (await chrome.storage.session.get(key))[key];
    if (!id) throw Error();
    if (action === "next") {
      const tab = await chrome.tabs.update(id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    }
  }
  let last = "";
  for (let i = 0; i < 35; i++) {
    await new Promise((done) => setTimeout(done, 450));
    const tab = await chrome.tabs.get(id);
    if (
      tab.status !== "complete" ||
      !tab.url?.startsWith("https://gemini.google.com/")
    )
      continue;
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: inspectGemini,
      args: [job],
    });
    if (!result) continue;
    if (result.turns) {
      const snapshot = JSON.stringify(result.turns);
      if (last !== snapshot) {
        last = snapshot;
        continue;
      }
    }
    return result;
  }
  return {
    error:
      action === "shared"
        ? "Could not read the shared chat. Check access or paste its response."
        : "Check the Gemini account and page. If the editor is unavailable, use Copy session prompt.",
  };
};
