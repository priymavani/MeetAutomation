// Isolated world, only the requested responder page. Never navigate sections or submit.
async function inspectGoogleForm(job) {
  const visible = (n) => !!n?.getClientRects().length;
  const text = (n) => (n?.innerText || n?.textContent || "").trim();
  const active = () =>
    location.origin === "https://docs.google.com" &&
    location.pathname
      .replace(/\/forms\/u\/\d+\//, "/forms/")
      .replace(/\/$/, "") === new URL(job.url).pathname;
  if (!active()) return { error: "Form unavailable or restricted." };
  const form = document.querySelector('form[action*="/formResponse"]');
  if (
    !form ||
    document.querySelector('iframe[src*="recaptcha"][title*="challenge" i]')
  )
    return;
  const emails = () =>
    [
      ...document.querySelectorAll(
        '[aria-label*="Google Account" i],a[href*="accounts.google.com/AccountChooser"]',
      ),
    ]
      .filter((n) => visible(n) && !n.closest("[role=listitem]"))
      .map((n) => {
        const label = n.getAttribute("aria-label") || "";
        const value =
          label.match(/[\w.+-]+@[\w.-]+\.[a-z]+/i) ||
          (n.matches("a[href]") &&
            n.parentElement?.innerText.match(/[\w.+-]+@[\w.-]+\.[a-z]+/i));
        return value?.[0]?.toLowerCase();
      })
      .filter(Boolean);
  const verified = () => {
    const ids = emails();
    return ids.length && ids.every((x) => x === job.email);
  };
  if (!verified())
    return {
      error: emails().length
        ? "Wrong Google account."
        : "Sign in and verify the active account.",
    };
  const boxes = [...form.querySelectorAll('[role="listitem"]')].filter(visible);
  if (!boxes.length) return;
  const sections = [],
    items = [],
    questions = [];
  for (const box of boxes) {
    const title = box.querySelector('[role="heading"],legend');
    const question = text(title)
      .replace(/\s*\*$/, "")
      .trim();
    if (!question) continue;
    const input = box.querySelector("input:not([type=hidden]),textarea"),
      list = box.querySelector("[role=listbox],select");
    const type = box.querySelector("[role=grid],table")
      ? "grid"
      : list
        ? "dropdown"
        : box.querySelector("[role=radio]")
          ? "radio"
          : box.querySelector("[role=checkbox]")
            ? "checkbox"
            : box.querySelector("input[type=file]") ||
                /add file|upload file/i.test(text(box))
              ? "file"
              : input?.matches("textarea")
                ? "paragraph"
                : input
                  ? input.type
                  : "unsupported";
    if (
      type === "unsupported" &&
      !box.querySelector("[role=button],[role=group]")
    ) {
      sections.push(question);
      continue;
    }
    const options = [
      ...new Set(
        [
          ...box.querySelectorAll(
            "[role=radio],[role=checkbox],[role=option],option",
          ),
        ]
          .map(
            (n) =>
              n.getAttribute("data-value") ||
              text(n) ||
              n.getAttribute("aria-label"),
          )
          .filter(Boolean),
      ),
    ];
    const entry =
      [...box.querySelectorAll("[name]")]
        .map((n) => n.name)
        .find((x) => /^entry\.\d+$/.test(x)) || "";
    const constraints = [
      input?.getAttribute("accept"),
      input?.getAttribute("pattern"),
      input?.getAttribute("min"),
      input?.getAttribute("max"),
      input?.getAttribute("maxlength"),
      text(box.querySelector('[role="note"]')),
    ]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 1000);
    questions.push({
      question,
      type,
      required:
        !!box.querySelector("[aria-required=true],[required]") ||
        /\*\s*$/.test(text(title)),
      options,
      entry,
      constraints,
      section: sections.at(-1) || "",
    });
    items.push({ box, input, list });
  }
  const next = [...form.querySelectorAll("button,[role=button]")].some((n) =>
    /^next$/i.test(text(n)),
  );
  const structure = {
    title:
      text(form.querySelector('[role=heading][aria-level="1"],h1')) ||
      document.title,
    sections,
    next,
    questions,
  };
  const manual = [];
  let count = 0;
  if (job.action === "prepare") {
    const canonical = (x) =>
      JSON.stringify(x, (_, v) =>
        v && typeof v === "object" && !Array.isArray(v)
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((k) => [k, v[k]]),
            )
          : v,
      );
    if (canonical(structure) !== canonical(job.structure))
      return { error: "Form changed. Inspect again." };
    const fields = job.fields;
    for (const [i, q] of questions.entries()) {
      const field = fields.find((x) => x.index === i);
      const issue = () => manual.push(q.question.slice(0, 150));
      if (!field) {
        if (q.required) issue();
        continue;
      }
      const { box, input, list } = items[i];
      if (!active() || !verified() || !visible(box))
        return { error: "Wrong Google account." };
      const v = field.value;
      if (q.type === "file" || q.type === "grid" || q.type === "unsupported") {
        issue();
        continue;
      }
      if (
        [
          "text",
          "paragraph",
          "email",
          "number",
          "tel",
          "date",
          "time",
          "url",
        ].includes(q.type) &&
        input &&
        !input.disabled &&
        !input.readOnly &&
        typeof v !== "object"
      ) {
        if (input.value && input.value !== String(v)) {
          issue();
          continue;
        }
        if (!input.value) {
          Object.getOwnPropertyDescriptor(
            Object.getPrototypeOf(input),
            "value",
          ).set.call(input, String(v));
          for (const type of ["input", "change"])
            input.dispatchEvent(new Event(type, { bubbles: true }));
        }
        if (input.value === String(v) && input.validity.valid) count++;
        else issue();
      } else if (list?.matches("select") && !list.disabled) {
        const option = [...list.options].find((x) => text(x) === v);
        if (!option || (list.value && list.value !== option.value)) {
          issue();
          continue;
        }
        list.value = option.value;
        list.dispatchEvent(new Event("change", { bubbles: true }));
        if (list.value === option.value) count++;
        else issue();
      } else if (["checkbox", "radio", "dropdown"].includes(q.type)) {
        const selector =
          q.type === "dropdown" ? "[role=option]" : "[role=" + q.type + "]";
        const opts = () => [...box.querySelectorAll(selector)];
        const label = (n) =>
          n.getAttribute("data-value") ||
          text(n) ||
          n.getAttribute("aria-label");
        const wanted = (Array.isArray(v) ? v : [v]).map(String);
        const selected = () =>
          opts()
            .filter(
              (n) =>
                n.matches("[aria-checked=true],[aria-selected=true]") &&
                n.getAttribute("data-value") !== "",
            )
            .map(label);
        if (
          selected().some((x) => !wanted.includes(x)) ||
          wanted.some((x) => !opts().some((n) => label(n) === x))
        ) {
          issue();
          continue;
        }
        if (list && !selected().includes(String(v))) {
          list.click();
          await new Promise((done) => setTimeout(done, 150));
        }
        for (const x of wanted) {
          const el = opts().find((n) => label(n) === x && visible(n));
          if (
            el &&
            !selected().includes(x) &&
            el.matches("div,span,li") &&
            el.getAttribute("aria-disabled") !== "true" &&
            active() &&
            verified()
          )
            el.click();
        }
        if (wanted.every((x) => selected().includes(x))) count++;
        else issue();
      } else issue();
    }
    if (next) manual.push("Review additional sections and branching manually.");
  }
  return { structure, manual, count, email: job.email };
}
globalThis.formWorkspace = async (job, connected) => {
  if (
    !/^https:\/\/docs\.google\.com\/forms\/d\/(?:e\/)?[\w-]+\/viewform$/.test(
      job.url,
    ) ||
    !["inspect", "prepare"].includes(job.action)
  )
    throw Error();
  if ((await verifyIdentity(job.email)) !== true)
    return { error: "Sign in and verify the active account." };
  const url = new URL(job.url);
  url.searchParams.set("authuser", job.email);
  // authuser routes the account. Only public event metadata can be prefilled.
  for (const f of job.fields || []) {
    const name = job.structure?.questions[f.index]?.entry;
    if (
      f.prefill &&
      /^entry\.\d+$/.test(name) &&
      typeof f.value === "string" &&
      f.value.length <= 100 &&
      url.href.length < 1500
    )
      url.searchParams.set(name, f.value);
  }
  // Resume only a tab we opened for this event, organizer and draft.
  const ref = job.ref;
  const key =
    ref?.kind === "nomination" &&
    job.action === "prepare" &&
    Number.isSafeInteger(job.draftVersion)
      ? ["nomination", ref.eventId, ref.accountId, job.draftVersion].join(":")
      : null;
  let id;
  if (key && chrome.storage.session) {
    const saved = (await chrome.storage.session.get(key))[key];
    if (Number.isInteger(saved)) {
      const existing = await chrome.tabs.get(saved).catch(() => null);
      if (existing?.url) {
        const u = new URL(existing.url);
        if (
          u.origin === url.origin &&
          u.pathname
            .replace(/\/forms\/u\/\d+\//, "/forms/")
            .replace(/\/$/, "") === url.pathname
        ) {
          await chrome.tabs.update(saved, { active: true });
          id = saved;
        }
      }
    }
  }
  if (id === undefined) {
    ({ id } = await chrome.tabs.create({ url: url.href, active: true }));
    if (key && chrome.storage.session)
      await chrome.storage.session.set({ [key]: id });
  }
  for (let i = 0; i < 32 && connected(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 350));
    const tab = await chrome.tabs.get(id);
    if (tab.status !== "complete") continue;
    if (!tab.url?.startsWith("https://docs.google.com/forms/"))
      return { error: "Sign in and verify the active account." };
    const [r] = await chrome.scripting.executeScript({
      target: { tabId: id },
      func: inspectGoogleForm,
      args: [job],
    });
    if (r.result) return r.result;
  }
  return { error: "Form unavailable or restricted." };
};
