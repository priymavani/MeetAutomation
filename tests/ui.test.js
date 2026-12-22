import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { fixture, result, origin, link, port, waitFor } from "./mock.js";
const chrome =
  process.env.CHROME_PATH ||
  "C:/Program Files/Google/Chrome/Application/chrome.exe";
test(
  "production dashboard with simulated profile and offline meeting",
  { timeout: 85000 },
  async (t) => {
    const { register, state } = await fixture(t);
    const server = spawn(
      process.execPath,
      [
        "node_modules/next/dist/bin/next",
        "start",
        "frontend",
        "-H",
        "127.0.0.1",
        "-p",
        "3210",
      ],
      { stdio: "inherit", windowsHide: true },
    );
    t.after(() => {
      server.kill();
    });
    await waitFor(async () =>
      fetch(origin)
        .then((r) => r.ok)
        .catch(() => false),
    );
    const browser = await chromium.launch({
      executablePath: chrome,
      chromiumSandbox: true,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(8500);
    page.on("pageerror", (e) => console.error(e.message));
    await page.addInitScript((p) => (localStorage.port ||= p), String(port));
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const nav = (name) => page.getByRole("link", { name, exact: true }).click();
    const see = (text) =>
      page.getByText(text, { exact: true }).first().waitFor();
    await page.goto(origin);
    await see("Live updates");
    const deepLink = "/monthly?view=history#events";
    await page.goto(origin.replace("127.0.0.1", "localhost") + deepLink);
    await page.waitForURL(origin + deepLink);
    await see("Live updates");
    await nav("Dashboard");
    await nav("Monthly events");
    await page
      .getByLabel("Event name", { exact: true })
      .fill("Student film festival");
    await page.getByLabel("Month", { exact: true }).fill("2027-02");
    await click("Create event");
    await nav("2027-02 · Student film festival");
    await see("Event workspace");
    await click("Requirements");
    await see("Upload source documents");
    await click("Workflow logs");
    await click("pause");
    await see("Paused");
    await nav("Browsers");
    const s = await register({ recheck: true });
    await see("Edge / Test profile");
    const addBrowser = page.getByRole("button", {
      name: "Add browser",
      exact: true,
    });
    if (await addBrowser.isVisible()) await addBrowser.click();
    await page.getByLabel("Choose browser").selectOption("Opera");
    await see("opera://extensions");
    await see("Copy folder path");
    await see("Copy pairing key");
    await nav("Accounts");
    await click("Add account");
    await page.getByLabel("Display name").fill("Demo");
    await page.getByLabel("Email").fill("demo@example.org");
    await click("Save");
    await see("demo@example.org");
    await nav("Settings");
    await see("Workflow defaults");
    await nav("Dashboard");
    await see("Google account checks");
    await waitFor(async () =>
      Object.values((await state()).scans).some(
        (s) => s.status === "Reload extension",
      ),
    );
    async function submit() {
      await page
        .getByPlaceholder("https://meet.google.com/abc-defg-hij")
        .fill(link);
      await page.getByRole("checkbox").check();
      const cmd = once(s, "command");
      await click("Start workflow");
      await see("Meeting details");
      return (await cmd)[0];
    }
    const j = await submit();
    assert(await result(s, j, "LOGIN_REQUIRED"));
    await see("Sign in manually and retry");
    await see("Reopen tab");
    await waitFor(
      async () => (await state()).meetings[0].status === "COMPLETED",
    );
    await nav("Dashboard");
    const job = await submit();
    for (const status of ["OPENING_MEETING", "READY_FOR_CONFIRMATION"])
      assert(await result(s, job, status));
    const mock = await browser.newPage();
    await mock.setContent(readFileSync("tests/mock-meet.html", "utf8"));
    await mock.evaluate(() => {
      window.chrome.runtime = {
        onMessage: {
          addListener: (fn) => {
            window.observe = fn;
          },
        },
      };
    });
    await mock.addScriptTag({ path: "extension/observe.js" });
    assert.equal(
      await mock.evaluate(
        () =>
          new Promise((resolve) =>
            window.observe("observe", {}, (r) => resolve(r.inCall)),
          ),
      ),
      false,
    );
    await mock.click("#request");
    assert.equal(await mock.innerText("#status"), "Waiting");
    assert(await result(s, job, "WAITING_FOR_ADMISSION"));
    await see("1 pending admission");
    await see("Show tab");
    await page.getByLabel("All statuses").selectOption("WAITING_FOR_ADMISSION");
    await page.getByLabel("All browsers").selectOption("Edge");
    await see("demo@example.org");
    await page.getByLabel("All statuses").selectOption("");
    page.once("dialog", (d) => d.accept());
    await click("Cancel task");
    await see("Cancelled by operator");
    const reopened = once(s, "command");
    await click("Reopen tab");
    const [retry] = await reopened;
    assert.equal(retry.key, job.key);
    assert(retry.attempt > job.attempt);
    assert(await result(s, retry, "OPENING_MEETING"));
    assert(await result(s, retry, "READY_FOR_CONFIRMATION"));
    assert(await result(s, retry, "IN_CALL_UNVERIFIED"));
    await see(
      "Call detected. Open the MeetAutomation popup in this tab and confirm your email.",
    );
    page.once("dialog", (d) => d.dismiss());
    await click("Close tab");
    await see("Show tab");
    await page
      .getByRole("checkbox", { name: "Select demo@example.org" })
      .check();
    await see("1 of 1 selected");
    s.once("focusTask", (job, reply) => {
      assert.equal(job.key, retry.key);
      reply(true);
    });
    s.once("recheck", (job, reply) => {
      assert.equal(job.attempt, retry.attempt);
      reply("unverified");
    });
    await click("Recheck status (1)");
    await see("Call detected. Verify the email in this tab.");
    await page.getByLabel("All browsers").selectOption("");
    await see("0 of 1 selected");
    await page
      .getByRole("checkbox", { name: "Select all", exact: true })
      .check();
    s.once("closeTabs", (jobs, reply) => {
      assert.equal(jobs.length, 1);
      assert.equal(jobs[0].key, retry.key);
      reply([{ key: retry.key, result: "closed" }]);
    });
    page.once("dialog", (d) => d.accept());
    await click("Close selected tabs");
    await see("Tab closed from dashboard");
    await see("Reopen tab");
    await nav("Meeting history");
    await page.getByLabel("Search meetings").fill("abc-defg");
    await see("abc-defg-hij");
    assert.equal(
      await page.getByRole("link", { name: "abc-defg-hij" }).count(),
      2,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    s.disconnect();
    await page.evaluate(() => {
      localStorage.port = "4209";
    });
    await page.reload();
    await see("Connecting…");
    await page.getByRole("button", { name: "Connect", exact: true }).waitFor();
  },
);
