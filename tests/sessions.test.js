import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Event, Entry, Session, Prompt } from "../backend/monthly/models.js";
import {
  classifyURL,
  checksum,
  composeSession,
} from "../backend/monthly/sessions.js";
import { resolve } from "node:path";
import { existsSync, readdirSync } from "node:fs";
import { fixture, port, waitFor } from "./mock.js";
function executable() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  if (existsSync(chromium.executablePath())) return chromium.executablePath();
  const dir = process.env.LOCALAPPDATA + "/ms-playwright/";
  return (
    dir +
    readdirSync(dir).find((x) => /^chromium-\d+$/.test(x)) +
    "/chrome-win64/chrome.exe"
  );
}

test("Private, home and share routes and exact session composition", () => {
  const origin = "https://gemini.google.com";
  assert.equal(classifyURL(origin + "/u/1/app").kind, "home");
  assert.equal(
    classifyURL(origin + "/u/1/app/a-1?authuser=test").url,
    origin + "/app/a-1",
  );
  assert.equal(classifyURL(origin + "/share/demo").kind, "public");
  assert.equal(classifyURL("https://share.gemini.google/demo").kind, "public");
  for (const url of [
    origin + ".evil.org/app/a",
    origin + "/app/test/other",
    origin + "/app/../bad",
    "http://gemini.google.com/app/a",
  ])
    assert.equal(classifyURL(url), null);
  assert.equal(
    composeSession("Prompt", "Blue", { goals: "Design" }),
    "Prompt\nDirection: Blue\ngoals: Design",
  );
});
async function seed() {
  const e = await Event.create({
    name: "Mock event",
    approved: true,
    approvedVersion: 1,
    requirements: { deliverables: ["Plan"] },
  });
  const p = await Prompt.create({
    eventId: e.id,
    text: "Approved original",
    approved: true,
    version: 1,
    analysisVersion: 1,
  });
  return { e, p, base: "/monthly/" + e.id + "/sessions" };
}
test("Offline account, slots, stale socket, cancellation, ownership, migration", async (t) => {
  const { api, state, register, restart } = await fixture(t);
  const { p, e, base } = await seed();
  const legacy = await Entry.create({
    eventId: e.id,
    kind: "DEMONSTRATION",
    direction: "Old",
    promptId: p.id,
  });
  const original = await Session.create({
    eventId: e.id,
    entryId: legacy.id,
    prompt: "Original text",
    status: "QUEUED",
  });
  await restart();
  const migrated = await Session.findById(original.id);
  assert.equal(migrated.responseNumber, 1);
  assert.equal(migrated.prompt, "Original text");
  const c = await register({ geminiSessions: true });
  const a = (
    await api("post", "/accounts", {
      browserId: (await state()).browsers[0]._id,
      email: "a@example.org",
      displayName: "A",
      isActive: true,
    }).expect(200)
  ).body;
  const body = {
    promptId: p.id,
    direction: "Second",
    responseNumber: 2,
    accountId: a._id,
  };
  for (const responseNumber of [0, 1, 1.5, -5])
    await api("post", base, { ...body, responseNumber }).expect(400);
  const s = (await api("post", base, body).expect(200)).body;
  await api("post", base, body).expect(400);
  const path = base + "/" + s._id;
  const other = await seed();
  await api("get", other.base + "/" + s._id).expect(400);
  const call = (action, extra = {}) => api("post", path, { action, ...extra });
  const updated = (
    await call("direction", { direction: "Revised" }).expect(200)
  ).body;
  assert.equal(updated.promptChecksum, checksum(updated.prompt));
  c.once("geminiWorkspace", (job, reply) =>
    reply({ ref: { ...job.ref, session: original.id }, ready: true }),
  );
  await call("open").expect(400);
  await call("direction", { direction: "Cannot change" }).expect(400);
  await call("link", {
    url: "https://gemini.google.com/share/a",
    confirmed: true,
  }).expect(400);
  c.disconnect();
  await waitFor(
    async () => (await state()).browsers[0].connectionStatus === "OFFLINE",
  );
  await call("resume").expect(400);
  assert.equal((await api("get", path)).body.status, "BROWSER_OFFLINE");
  await call("cancel").expect(200);
  await call("open").expect(400);
  assert.equal(
    (await api("get", path)).body.statusHistory.at(-1).status,
    "CANCELLED",
  );
});
test(
  "Three real extension tabs on mocked Gemini, controller restart and recovery",
  { timeout: 90000 },
  async (t) => {
    const { api, state, restart } = await fixture(t);
    const { p, base } = await seed();
    const path = resolve("extension");
    const ctx = await chromium.launchPersistentContext("", {
      executablePath: executable(),
      chromiumSandbox: true,
      headless: true,
      args: [
        "--load-extension=" + path,
        "--disable-extensions-except=" + path,
        "--host-resolver-rules=MAP gemini.google.com ~NOTFOUND, MAP myaccount.google.com ~NOTFOUND",
      ],
    });
    t.after(() => ctx.close());
    const worker =
      ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
    const page = await ctx.newPage();
    await page.goto(new URL("popup.html", worker.url()).href);
    await worker.evaluate(() => {
      const create = chrome.tabs.create.bind(chrome.tabs);
      chrome.tabs.create = async ({ url, ...opts }) => {
        const tab = await create({ ...opts, url: "about:blank" });
        await new Promise((done) => setTimeout(done, 250));
        return chrome.tabs.update(tab.id, { url });
      };
      globalThis.fetch = async (url) => {
        const i = Number(url.match(/u\/(\d+)/)?.[1]);
        return new Response(
          i < 3
            ? '<a aria-label="Google Account: Test (' +
                ["a", "b", "c"][i] +
                '@example.org)"></a>'
            : "<p>Unknown</p>",
        );
      };
    });
    const email = (i) => ["a", "b", "c"][i] + "@example.org";
    const html = (account, draft = "") =>
      '<button aria-label="Google Account: Test (' +
      account +
      ')">Profile</button><div role="textbox" contenteditable="true">' +
      draft +
      "</div>";
    const sent = new Map();
    await ctx.route("https://gemini.google.com/**", (r) => {
      const url = new URL(r.request().url());
      const history = sent.get(url.pathname);
      return r.fulfill({
        contentType: "text/html",
        body:
          html(url.searchParams.get("authuser")) +
          (history ? '<pre class="query-text">' + history + "</pre>" : ""),
      });
    });
    await page.fill("#port", String(port));
    await page.fill("#token", (await state()).token);
    await page.click("form button");
    await waitFor(async () => (await state()).accounts.length === 3);
    const accounts = (await state()).accounts;
    const action = (s, action, extra = {}) =>
      api("post", base + "/" + s._id, { action, ...extra });
    const probe = await ctx.newPage();
    await probe.goto("https://gemini.google.com/app?authuser=a@example.org");
    const inspect = () =>
      worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        const [r] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: globalThis.inspectGemini,
          args: [
            {
              action: "open",
              prompt: "Do not overwrite",
              email: "a@example.org",
            },
          ],
        });
        return r.result;
      });
    await probe.bringToFront();
    await probe.setContent(html(email(0), "Original draft"));
    assert.match((await inspect()).error, /unsent/);
    assert.equal(
      await probe.getByRole("textbox").innerText(),
      "Original draft",
    );
    await probe.locator('[role="textbox"]').evaluate((el) => el.remove());
    assert((await inspect()) == null);
    await probe.setContent(html(email(0)));
    await probe.evaluate(() => history.pushState({}, "", "/app/unrelated"));
    assert.match((await inspect()).error, /different conversation/);
    await probe.close();
    const sessions = [],
      tabs = [];
    for (let i = 0; i < 3; i++) {
      const accountId = accounts.find((x) => x.email === email(i))._id;
      const s = (
        await api("post", base, {
          responseNumber: i + 1,
          direction: "Idea " + i,
          promptId: p.id,
          accountId,
        }).expect(200)
      ).body;
      sessions.push(s);
      const opening = action(s, "open")
        .expect((r) => assert.equal(r.status, 200, r.body.error))
        .then((r) => r.body);
      await waitFor(
        async () => (await Session.findById(s._id)).status === "OPENING_GEMINI",
      );
      await action(s, "open").expect(409);
      const ready = await opening;
      assert.equal(ready.status, "PROMPT_READY");
      const tab = ctx
        .pages()
        .find((x) => x.url().includes(encodeURIComponent(email(i))));
      tabs.push(tab);
      assert.equal(await tab.getByRole("textbox").innerText(), s.prompt);
      await action(s, "open").expect(200);
      assert.equal(
        ctx.pages().filter((x) => x.url().includes("gemini.google.com")).length,
        i + 1,
      );
      const route = "/app/story" + i;
      sent.set(route, s.prompt);
      await tab.evaluate(
        ({ route, prompt }) => {
          const q = document.createElement("pre");
          q.className = "query-text";
          q.innerText = prompt;
          document.body.append(q);
          document.querySelector('[role="textbox"]').innerText = "";
          history.pushState({}, "", route);
        },
        { route, prompt: s.prompt },
      );
      await waitFor(
        async () =>
          (await Session.findById(s._id)).conversation.conversationId ===
          "story" + i,
      );
    }
    await tabs[0].close();
    await worker.evaluate(() => chrome.storage.session.clear());
    await restart();
    await waitFor(
      async () => (await state()).browsers[0].connectionStatus === "ONLINE",
    );
    const restored = (await api("get", base).expect(200)).body;
    assert.deepEqual(
      restored.map((x) => x.conversation.conversationId),
      ["story0", "story1", "story2"],
    );
    const resumed = (
      await action(sessions[0], "resume").expect((r) =>
        assert.equal(r.status, 200, r.body.error),
      )
    ).body;
    assert.equal(resumed.conversation.conversationId, "story0");
    assert.equal(resumed.status, "CONVERSATION_LINKED");
    assert.equal(tabs[1].url().endsWith("story1"), true);
    assert.equal(tabs[2].url().endsWith("story2"), true);
    const active = ctx.pages().find((x) => x.url().includes("story0"));
    assert.equal(
      await active.locator(".query-text").innerText(),
      sessions[0].prompt,
    );
    await active.setContent(html(email(2), "Unsent"));
    await action(sessions[0], "resume").expect(400);
    assert.equal(await active.getByRole("textbox").innerText(), "Unsent");
    const metadata = (
      await api("get", base + "/" + sessions[1]._id + "/conversation")
    ).body;
    assert.equal(metadata.promptVersion, 1);
    assert.equal(
      metadata.conversation.url,
      "https://gemini.google.com/app/story1",
    );
    const orphan = (
      await api("post", base, {
        responseNumber: 5,
        direction: "Unsaved",
        accountId: sessions[1].accountId,
        promptId: p.id,
      })
    ).body;
    await action(orphan, "open").expect(200);
    await ctx
      .pages()
      .find((x) => x.url().includes("?authuser=b%40example.org"))
      .close();
    const before = ctx.pages().length;
    await action(orphan, "resume").expect(400);
    assert.equal(ctx.pages().length, before);
    const fourth = (
      await api("post", base, {
        responseNumber: 4,
        direction: "Existing",
        accountId: sessions[0].accountId,
        promptId: p.id,
      })
    ).body;
    await action(fourth, "link", {
      url: metadata.conversation.url,
      confirmed: true,
    }).expect(400);
    await action(fourth, "link", {
      url: "https://gemini.google.com/app/manual",
      confirmed: true,
    }).expect(200);
    assert.equal(
      (await Session.findById(fourth._id)).conversation.manual,
      true,
    );
  },
);
