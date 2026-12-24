import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { Participant } from "../backend/models.js";
import { resolve } from "node:path";
import { existsSync, readdirSync } from "node:fs";
import { fixture, port, waitFor, link } from "./mock.js";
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
test(
  "unpacked MV3 worker pairs and handles isolated mock tabs",
  { timeout: 60000 },
  async (t) => {
    const { api, state } = await fixture(t);
    const path = resolve("extension");
    const ctx = await chromium.launchPersistentContext("", {
      executablePath: executable(),
      chromiumSandbox: true,
      headless: true,
      args: [
        "--load-extension=" + path,
        "--disable-extensions-except=" + path,
        "--host-resolver-rules=MAP meet.google.com ~NOTFOUND, MAP myaccount.google.com ~NOTFOUND",
      ],
    });
    t.after(() => ctx.close());
    const worker =
      ctx.serviceWorkers()[0] ||
      (await ctx.waitForEvent("serviceworker", { timeout: 6000 }));
    const page = await ctx.newPage();
    page.on("pageerror", (e) => assert.fail(e.message));
    await page.goto(new URL("popup.html", worker.url()).href);
    await page.fill("#profileName", "Isolated");
    await page.fill("#port", String(port));
    await page.fill("#token", (await state()).token);
    await worker.evaluate(() => {
      // Let Playwright attach routing before the first request in each new tab.
      const create = chrome.tabs.create.bind(chrome.tabs);
      chrome.tabs.create = async ({ url, ...options }) => {
        const tab = await create({ ...options, url: "about:blank" });
        await new Promise((resolve) => setTimeout(resolve, 450));
        return chrome.tabs.update(tab.id, { url });
      };
      const html = ["Alice (alice@example.org)", null, "Bob (bob@example.org)"];
      globalThis.fetch = async (url) => {
        const slot = Number(url.match(/u\/(\d+)/)?.[1]);
        return new Response(
          html[slot]
            ? '<a aria-label="Google Account: ' + html[slot] + '"></a>'
            : "<div>Unknown</div>",
        );
      };
    });
    await page.click("form button");
    await page
      .locator("#identity")
      .filter({ hasText: "Isolated" })
      .waitFor({ timeout: 6000 });
    await page
      .getByText("Connected", { exact: true })
      .waitFor({ timeout: 6000 });
    await waitFor(async () => (await state()).browsers.length === 1);
    const b = (await state()).browsers[0];
    assert.equal(b.connectionStatus, "ONLINE");
    await waitFor(
      async () => (await state()).scans[b._id]?.status === "Checked",
    );
    assert.deepEqual((await state()).accounts.map((a) => a.email).sort(), [
      "alice@example.org",
      "bob@example.org",
    ]);
    await ctx.route("https://**/*", (r) =>
      r.fulfill({ contentType: "text/html", body: "<p>Offline mock page</p>" }),
    );
    const email = "simulated@example.org";
    await ctx.route("https://gemini.google.com/**", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: '<button aria-label="Google Account: Alice (alice@example.org)">Alice</button><div role="textbox" contenteditable="true"></div>',
      }),
    );
    const runGemini = (action) =>
      worker.evaluate(
        (action) =>
          globalThis.geminiWorkspace({
            action,
            session: "test",
            ref: { eventId: "test", accountId: "A", session: "test", action },
            email: "alice@example.org",
            prompt: "Test prompt",
            message: "Next",
          }),
        action,
      );
    assert.equal((await runGemini("open")).ready, true);
    const gem = ctx
      .pages()
      .find((p) => p.url().startsWith("https://gemini.google.com/"));
    assert.equal(await gem.getByRole("textbox").innerText(), "Test prompt");
    await gem.setContent(
      '<button aria-label="Google Account: Alice (alice@example.org)">Alice</button><div class="query-text">Test prompt</div><message-content>Plan: Test</message-content><div role="textbox" contenteditable="true"></div>',
    );
    await gem.evaluate(() => history.pushState({}, "", "/app/test"));
    assert.equal((await runGemini("next")).ready, true);
    assert.equal(await gem.getByRole("textbox").innerText(), "Next");
    assert.equal((await runGemini("capture")).turns.length, 2);
    await gem.close();
    const a = (
      await api("post", "/accounts", {
        browserId: b._id,
        email,
        displayName: "Mock",
        isActive: true,
      }).expect(200)
    ).body;
    await api("post", "/meetings", {
      meetingUrl: link,
      ids: [a._id],
      timeout: 30,
      concurrency: 1,
    }).expect(200);
    await waitFor(async () =>
      worker.evaluate(async () =>
        Object.keys(await chrome.storage.local.get(null)).some((k) =>
          k.startsWith("tab"),
        ),
      ),
    );
    const tabId = await worker.evaluate(async () =>
      Number(
        Object.keys(await chrome.storage.local.get(null))
          .find((k) => k.startsWith("tab"))
          .slice(3),
      ),
    );
    const act = (action, identity = email) =>
      page.evaluate((msg) => chrome.runtime.sendMessage(msg), {
        action,
        tabId,
        email: identity,
      });
    assert.equal((await state()).rows[0].status, "VERIFY_IDENTITY");
    assert.match((await act("confirm", "wrong@example.org")).error, /match/);
    assert((await act("confirm")).ok);
    await waitFor(async () =>
      ctx.pages().some((p) => p.url().startsWith(link)),
    );
    assert.equal((await state()).rows[0].status, "READY_FOR_CONFIRMATION");
    assert((await act("confirm")).error);
    assert.equal((await state()).rows[0].joinedAt, undefined);
    assert((await act("waiting")).ok);
    assert((await act("denied")).ok);
    assert.equal((await state()).rows[0].errorMessage, "Admission denied");
    await waitFor(
      async () => (await state()).meetings[0].status === "COMPLETED",
    );
    const batch = (await state()).accounts.filter((x) => x._id !== a._id);
    for (let i = 0; i < 10; i++) {
      batch.push(
        (
          await api("post", "/accounts", {
            browserId: b._id,
            email: "test" + i + "@example.org",
            displayName: "Tester " + i,
            isActive: true,
          }).expect(200)
        ).body,
      );
    }
    await worker.evaluate(() => {
      const previous = globalThis.fetch;
      globalThis.fetch = async (url) => {
        const email = new URL(url).searchParams.get("authuser");
        if (!email?.startsWith("test")) return previous(url);
        return new Response(
          '<a aria-label="Google Account: Example (' + email + ')"></a>',
        );
      };
    });
    const meeting = (
      await api("post", "/meetings", {
        meetingUrl: link,
        ids: batch.map((a) => a._id),
        concurrency: 3,
        timeout: 30,
      }).expect(200)
    ).body;
    const participants = async () =>
      (await state()).rows.filter((p) => p.meetingId === meeting._id);
    await waitFor(
      async () =>
        (await participants()).filter(
          (p) => p.status === "READY_FOR_CONFIRMATION",
        ).length === 12,
    );
    const rows = await participants();
    assert(rows.every((r) => !r.joinedAt));
    await waitFor(() =>
      batch.every((a) =>
        ctx
          .pages()
          .some(
            (p) =>
              p.url() === link + "?authuser=" + encodeURIComponent(a.email),
          ),
      ),
    );
    await api("post", "/focus/" + rows[0]._id).expect(200);
    assert.equal(
      await worker.evaluate(async () =>
        new URL(
          (await chrome.tabs.query({ active: true, currentWindow: true }))[0]
            .url,
        ).searchParams.get("authuser"),
      ),
      rows[0].email,
    );
    const target = ctx
      .pages()
      .find(
        (p) =>
          p.url() === link + "?authuser=" + encodeURIComponent(rows[0].email),
      );
    await target.route("https://meet.google.com/**", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: '<p id="isolated">Offline test lobby</p><button aria-label="Turn off microphone (ctrl + d)">Mic</button><button aria-label="Turn off camera">Camera</button><button hidden>Ask to join</button>',
      }),
    );
    await target.reload();
    assert.equal(
      await target.locator("#isolated").textContent({ timeout: 2000 }),
      "Offline test lobby",
    );
    await target.evaluate((email) => {
      document.querySelector("p").textContent = email;
      const [mic, cam, ask] = document.querySelectorAll("button");
      for (const button of [mic, cam])
        button.onclick = () =>
          (button.ariaLabel = button.ariaLabel.replace("off", "on"));
      ask.onclick = () => ask.replaceWith("Asking to join");
      ask.hidden = false;
    }, rows[0].email);
    await target.waitForSelector('[aria-label="Turn on camera"]', {
      timeout: 5500,
    });
    assert.equal(
      await target.locator('[aria-label^="Turn on microphone"]').count(),
      1,
    );
    assert.equal((await participants())[0].status, "READY_FOR_CONFIRMATION");
    await target
      .getByText("Ask to join", { exact: true })
      .click({ timeout: 3000 });
    await waitFor(
      async () => (await participants())[0].status === "WAITING_FOR_ADMISSION",
    );
    assert.equal((await participants())[0].joinedAt, undefined);
    await target.evaluate(() => {
      const leave = document.createElement("button"),
        mic = document.createElement("button");
      leave.ariaLabel = "Leave call";
      leave.textContent = "Leave";
      mic.ariaLabel = "Turn off microphone";
      mic.textContent = "Mic";
      mic.onclick = () => mic.remove();
      document.body.replaceChildren(leave, mic);
    });
    await waitFor(async () => (await participants())[0].status === "JOINED");
    assert.equal(
      await target.locator('[aria-label="Turn off microphone"]').count(),
      1,
    );
    assert((await participants()).slice(1).every((r) => !r.joinedAt));
    const tabFor = (r) =>
      ctx
        .pages()
        .filter(
          (p) => p.url() === link + "?authuser=" + encodeURIComponent(r.email),
        );
    const closed = rows[1];
    await tabFor(closed)[0].close();
    const lookup = async (r) =>
      (await participants()).find((p) => p._id === r._id);
    await waitFor(
      async () => (await lookup(closed)).errorMessage === "Tab closed",
    );
    await api("post", "/reopen/" + closed._id).expect(200);
    await waitFor(
      async () =>
        (await lookup(closed)).status === "READY_FOR_CONFIRMATION" &&
        tabFor(closed).length === 1,
    );
    assert.equal((await lookup(closed)).attemptCount, 2);
    assert.equal((await participants()).length, 12);
    assert.equal((await lookup(rows[0])).status, "JOINED");
    const closeRows = async (list) =>
      (
        await api("post", "/meetings/" + meeting._id + "/close-tabs", {
          rows: list.map((r) => ({ id: r._id, attempt: r.attemptCount })),
        }).expect(200)
      ).body;
    assert.equal((await closeRows([closed]))[closed._id], "stale");
    assert.equal(tabFor(closed).length, 1);
    const current = await lookup(closed);
    const subset = [rows[7], rows[8]];
    await api("post", "/meetings/" + meeting._id + "/recheck", {
      rows: subset.map((p) => ({ id: p._id, attempt: p.attemptCount })),
    }).expect(200, { scheduled: 2 });
    await waitFor(
      async () =>
        (await lookup(rows[8])).checkedAt && (await lookup(rows[7])).checkedAt,
    );
    assert.equal((await participants()).filter((p) => p.checkedAt).length, 2);
    assert.equal((await lookup(rows[8])).status, "READY_FOR_CONFIRMATION");
    assert.equal((await closeRows([current]))[current._id], "closed");
    assert.equal((await lookup(closed)).status, "CANCELLED");
    assert.equal(tabFor(closed).length, 0);
    assert.equal(tabFor(rows[0]).length, 1);
    const changed = tabFor(rows[4])[0];
    await changed.goto(link + "?authuser=other%40example.org");
    const mixed = await closeRows([rows[0], rows[3], rows[4]]);
    assert.equal(mixed[rows[0]._id], "closed");
    assert.equal(mixed[rows[3]._id], "closed");
    assert.equal(mixed[rows[4]._id], "changed");
    assert(!changed.isClosed());
    assert.equal((await lookup(rows[0])).status, "DISCONNECTED");
    assert((await lookup(rows[0])).leftAt);
    assert.equal(tabFor(rows[5]).length, 1);
    const reused = rows[2];
    const live = tabFor(reused)[0];
    await live.route("https://meet.google.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<button data-tooltip="Leave call (Ctrl+Alt+H)">End</button><button aria-label="Present now">Share</button>',
      }),
    );
    await live.reload();
    await waitFor(
      async () => (await lookup(reused)).status === "IN_CALL_UNVERIFIED",
    );
    assert(!(await lookup(reused)).joinedAt);
    await api("post", "/cancel/" + meeting._id).expect(200);
    assert.equal((await closeRows([rows[5]]))[rows[5]._id], "closed");
    assert.equal((await lookup(rows[5])).status, "CANCELLED");
    const older = rows[6];
    const olderId = await worker.evaluate(async (email) => {
      const [k] = Object.entries(await chrome.storage.local.get(null)).find(
        ([k, j]) => k.startsWith("tab") && j.email === email,
      );
      await chrome.storage.local.remove(k);
      return k;
    }, older.email);
    assert(olderId.startsWith("tab"));
    assert.equal((await closeRows([older]))[older._id], "untracked");
    assert.equal(tabFor(older).length, 1);
    const lookupOlder = async () =>
      (
        await api("post", "/meetings/" + meeting._id + "/close-tabs", {
          includeOlder: true,
          rows: [{ id: older._id, attempt: older.attemptCount }],
        }).expect(200)
      ).body[older._id];
    const duplicate = await ctx.newPage();
    await duplicate.goto(tabFor(older)[0].url());
    assert.equal(await lookupOlder(), "ambiguous");
    assert.equal(tabFor(older).length, 2);
    await duplicate.close();
    assert.equal(await lookupOlder(), "closed");
    assert.equal(tabFor(older).length, 0);
    await api("post", "/reopen/" + reused._id).expect(200);
    await waitFor(
      async () => (await lookup(reused)).status === "IN_CALL_UNVERIFIED",
    );
    assert.equal(tabFor(reused).length, 1);
    await Participant.updateOne(
      { _id: reused._id },
      { retryUntil: new Date(0) },
    );
    await waitFor(async () => (await lookup(reused)).status === "TIMEOUT");
    const timed = await lookup(reused);
    assert(
      Math.abs(
        Date.parse(timed.recheckAt) - Date.parse(timed.updatedAt) - 45000,
      ) < 1000,
    );
    await Participant.updateOne(
      { _id: reused._id },
      { recheckAt: new Date(0) },
    );
    await waitFor(async () => !!(await lookup(reused)).recheckNote);
    assert.equal((await lookup(reused)).status, "CALL_DETECTED");
    assert.match(
      (await lookup(reused)).recheckNote,
      /In-call controls detected/,
    );
    assert(!(await lookup(reused)).joinedAt);
    await live.evaluate((email) => {
      const avatar = document.createElement("button");
      avatar.ariaLabel = "Google Account: Tester (" + email + ")";
      avatar.textContent = "Account";
      document.body.append(avatar);
    }, reused.email);
    const checkPath = "/meetings/" + meeting._id + "/recheck";
    const selection = { id: reused._id, attempt: timed.attemptCount };
    await api("post", checkPath, { rows: [] }).expect(400);
    await api("post", checkPath, { rows: [selection, selection] }).expect(400);
    await api("post", checkPath, {
      rows: [{ ...selection, attempt: selection.attempt + 1 }],
    }).expect(400);
    await api("post", checkPath, { rows: [selection] }).expect(200, {
      scheduled: 1,
    });
    await waitFor(async () => (await lookup(reused)).status === "JOINED");
    const joined = await lookup(reused);
    assert(joined.checkedAt);
    await api("post", checkPath, { rows: [selection] }).expect(200, {
      scheduled: 1,
    });
    await waitFor(
      async () => (await lookup(reused)).checkedAt !== joined.checkedAt,
    );
    assert.equal((await lookup(reused)).joinedAt, joined.joinedAt);
    assert.equal(tabFor(reused).length, 1);
    await live.close();
    await waitFor(async () => (await lookup(reused)).status === "DISCONNECTED");
  },
);
