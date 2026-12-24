import { bestAudit } from "./best-visual.mjs";
import test from "node:test";
import { participantAudit } from "./participant-visual.mjs";
import assert from "node:assert/strict";
import { readFile, mkdir, mkdtemp } from "node:fs/promises";
import { readdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { createCanvas } from "@napi-rs/canvas";
import { fixture, origin, waitFor, port } from "./mock.js";
import { Meeting, Participant, Account } from "../backend/models.js";
test(
  "Phase 1 layout audit with isolated profiles and event",
  { timeout: 280000 },
  async (t) => {
    const { api, register, state } = await fixture(t);
    process.env.MONTHLY_STORAGE = await mkdtemp(join(tmpdir(), "visual-"));
    const out = process.env.VISUAL_DIR || "docs/phase1";
    await mkdir(out, { recursive: true });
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
      { windowsHide: true, stdio: "inherit" },
    );
    t.after(() => server.kill());
    const profiles = [
      ["Chrome", "Studio"],
      ["Brave", "Personal"],
      ["Edge", "Campus"],
      ["Opera", "Community"],
    ];
    let people = [];
    const clients = [];
    for (const [name, profileName] of profiles) {
      const client = await register({
        name,
        profileName,
        instanceId: randomUUID(),
        geminiSessions: true,
      });
      clients.push(client);
      client.on("geminiWorkspace", (job, ack) =>
        ack({
          ref: job.ref,
          ready: true,
          verified: true,
          email: job.email,
          tabId: 101,
          url: "https://gemini.google.com/app/mock" + job.responseNumber,
        }),
      );
      const browserId = (await state()).browsers.find(
        (b) => b.name === name,
      )._id;
      for (const i of [1, 2, 3])
        people.push(
          await Account.create({
            browserId,
            email: profileName.toLowerCase() + i + "@example.org",
            displayName: profileName + " " + i,
            isActive: true,
            loginStatus:
              i === 3 && name === "Brave" ? "LOGIN_REQUIRED" : "LOGGED_IN",
            lastVerifiedAt: new Date(),
          }),
        );
    }
    let report;
    for (const [i, n] of [2, 6, 4, 8, 3, 9, 7].entries()) {
      const meetingCode = [
          "abc-defg-hij",
          "qwe-rtyu-iop",
          "asd-fghj-klm",
          "mno-pqrs-tuv",
          "ccd-aaba-tte",
          "try-gett-was",
          "wev-ytqr-fds",
        ][i],
        startedAt = new Date(Date.now() - (6 - i) * 86400000);
      const m = await Meeting.create({
        meetingCode,
        meetingUrl: "https://meet.google.com/" + meetingCode,
        startedAt,
        timeout: 300,
        concurrency: 3,
        status: "COMPLETED",
      });
      report = m.id;
      await Participant.insertMany(
        people.slice(0, n).map((a) => ({
          meetingId: m.id,
          accountId: a.id,
          browserId: a.browserId,
          browser: "Chrome",
          profile: "Studio",
          email: a.email,
          joinedAt: startedAt,
          status: "JOINED",
        })),
      );
    }
    const base =
      "/monthly/" +
      (
        await api("post", "/monthly", {
          month: "2026-12",
          name: "My 2027: Make It Happen Night",
          date: "2026-12-21",
          description:
            "Plan the year with a vision board and a short motivational track.",
          meetingId: report,
        }).expect(200)
      ).body._id;
    const post = async (p, b) =>
      (await api("post", base + p, b).expect(200)).body;
    const spec = JSON.parse(await readFile("fixtures/monthly/december.json"));
    const definition = {
      requirements: spec.requirements,
      forms: Object.fromEntries(
        ["pre", "feedback", "nomination"].map((k) => [
          k,
          [
            {
              id: "rating",
              question: "How useful was the session?",
              type: "rating",
              required: true,
              source: "PARTICIPANT_CONFIRMED_FEEDBACK",
              document: "brief",
              page: 1,
              confidence: 1,
              rules: { min: 1, max: 5 },
            },
          ],
        ]),
      ),
    };
    await post("/requirements", definition);
    const prompt = await post("/prompts", { approved: true });
    const member = await post("/participants", {
      name: "Studio One",
      email: people[0].email,
      consent: true,
    });
    let session;
    for (const direction of [
      "Build a portfolio of campus projects",
      "Creative coding and music",
    ]) {
      const s = await post("/sessions", {
        direction,
        promptId: prompt._id,
        accountId: people[session ? 3 : 0].id,
        ...(!session ? { memberId: member._id } : {}),
      });
      if (!session) {
        session = s._id;
        await post("/sessions/" + session, {
          action: "paste",
          output:
            "Vision board title: Make it happen\n2027 focus area: Design and engineering\nOne-line motto: Learn by building",
        });
      }
    }
    await waitFor(() =>
      fetch(origin)
        .then((r) => r.ok)
        .catch(() => false),
    );
    const dir = process.env.LOCALAPPDATA + "/ms-playwright/";
    const executablePath =
      process.env.CHROMIUM_PATH ||
      (existsSync(chromium.executablePath())
        ? chromium.executablePath()
        : dir +
          readdirSync(dir).find((x) => /^chromium-\d+$/.test(x)) +
          "/chrome-win64/chrome.exe");
    const path = resolve("extension");
    const ctx = await chromium.launchPersistentContext("", {
      executablePath,
      headless: true,
      chromiumSandbox: true,
      args: ["--load-extension=" + path, "--disable-extensions-except=" + path],
    });
    t.after(() => ctx.close());
    const worker =
      ctx.serviceWorkers()[0] ||
      (await ctx.waitForEvent("serviceworker", { timeout: 8000 }));
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    const issues = [];
    page.on("pageerror", (e) => issues.push(e.message));
    await page.setViewportSize({ width: 400, height: 600 });
    await page.goto(new URL("popup.html", worker.url()).href);
    await page.locator("#settings[open]").waitFor();
    await page.screenshot({ path: out + "/popup.png", fullPage: true });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= 400),
    );
    await page.addInitScript((p) => (localStorage.port = p), String(port));
    if (process.env.PHASE8_ONLY) {
      await bestAudit(page, api, out);
      assert.deepEqual(issues, []);
      return;
    }
    if (process.env.PHASE7_ONLY) {
      await participantAudit(page, api, out);
      assert.deepEqual(issues, []);
      return;
    }
    const sizes = [
      [1440, 900],
      [1366, 768],
      [1920, 1080],
      [1024, 768],
      [768, 1024],
      [390, 844],
    ];
    const pages = {
      dashboard: "/",
      controller: "/controller",
      profiles: "/browsers",
      accounts: "/accounts",
      history: "/history",
      report: "/history/" + report,
      settings: "/settings",
      events: "/monthly",
      overview: base,
      setup: base + "/event-setup",
      requirements: base + "/requirements",
      prompt: base + "/master-prompt",
      responses: base + "/responses",
      detail: base + "/responses?session=" + session,
      verification: base + "/responses?session=" + session + "&panel=verify",
      artifacts: base + "/artifacts",
      participants: base + "/participants",
      forms: base + "/forms",
      nomination: base + "/nomination",
      activity: base + "/activity",
    };
    for (const [name, url] of Object.entries(pages)) {
      console.log(name);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(
        origin + (name === "verification" ? pages.verification : url),
      );
      await page.getByText("Live updates", { exact: true }).waitFor();
      await page
        .locator(
          url.startsWith(base)
            ? ".stage"
            : name === "events"
              ? ".eventCard"
              : name === "dashboard"
                ? ".eventCard,.chart"
                : "main section",
        )
        .first()
        .waitFor();
      await page.evaluate(() => document.fonts.ready);
      if (name === "dashboard") {
        await page.getByLabel("Toggle sidebar").click();
        await page.locator(".mini aside").waitFor();
        await page.getByLabel("Toggle sidebar").click();
        await page.getByLabel("Activity period").selectOption("30");
        await page.getByLabel("Activity period").selectOption("7");
      }
      if (name === "requirements") {
        await page
          .getByRole("button", { name: "Extract draft questions locally" })
          .click();
        await page
          .getByText("Building an OCR review draft")
          .waitFor({ state: "hidden" });
        await page.locator("select").filter({ hasText: "v3" }).waitFor();
        await page
          .getByText("Edit event requirements", { exact: true })
          .click();
        await page
          .getByRole("textbox", { name: /Objective/ })
          .fill("Create original work");
        await page
          .getByRole("button", { name: "Add artifact requirement" })
          .click();
        await page
          .locator("summary")
          .filter({ hasText: "New requirement" })
          .click();
        await page.getByLabel("Title", { exact: true }).fill("Poster");
        await page
          .getByRole("textbox", { name: /Description/ })
          .fill("Original illustration");
        await page.getByRole("button", { name: "Save corrections" }).click();
        await page.locator("select").filter({ hasText: "v4" }).waitFor();
        await page.getByLabel(/I reviewed the original/).check();
        await page
          .getByRole("button", { name: "Approve requirements" })
          .click();
        await page.getByText(/Active approval · v5/).waitFor({ timeout: 5000 });
      }
      if (name === "prompt") {
        await page.getByRole("button", { name: "Use local template" }).click();
        const editor = page.getByLabel("Prompt editor", { exact: true });
        await page.waitForFunction(() =>
          document
            .querySelector('textarea[aria-label="Prompt editor"]')
            ?.value.includes("PENDING"),
        );
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          page.getByText("Download Markdown", { exact: true }).click(),
        ]);
        assert.equal(
          await readFile(await download.path(), "utf8"),
          await editor.inputValue(),
        );
        await page.getByRole("button", { name: "Approve prompt" }).click();
        await page
          .getByText(/^Approved \d/)
          .first()
          .waitFor();
      }
      if (name === "responses") {
        const third = page.getByRole("button", { name: "Create response 3" });
        await third.waitFor();
        await page.screenshot({ path: out + "/empty-slot.png" });
        await third.click();
        const modal = page.locator("dialog");
        await modal.getByLabel("Google account").selectOption(people[6].id);
        await modal
          .getByLabel("Creative direction")
          .fill("Explore sustainable travel");
        await modal.getByRole("button", { name: "Create response 3" }).click();
        await page.locator(".conversation").waitFor();
        await page
          .getByRole("button", { name: "Open Gemini", exact: true })
          .click();
        await page
          .getByRole("button", { name: "Resume Gemini", exact: true })
          .waitFor();
        await page
          .getByRole("button", { name: "Resume Gemini", exact: true })
          .click();
        await page.getByText(/Private conversation ·/).waitFor();
        pages.verification =
          new URL(page.url()).pathname +
          new URL(page.url()).search +
          "&panel=verify";
        await page.goto(origin + url);
        await page.locator(".responseCard").first().waitFor();
        await page.evaluate(() => document.fonts.ready);
      }
      if (name === "verification") {
        await page
          .getByRole("button", { name: "Verify artifacts", exact: true })
          .click();
        await page.locator(".checkRow").first().waitFor();
        await page.locator(".checkRow summary").first().click();
        assert.ok(
          await page
            .getByRole("button", { name: "Finalize response" })
            .isDisabled(),
        );
      }
      if (name === "forms")
        await page
          .getByRole("combobox", { name: "Form", exact: true })
          .selectOption("feedback");
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(230);
        const extra = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        if (extra > 0) issues.push([name, width, extra]);
        if (
          width === 1440 ||
          (width === 390 &&
            [
              "dashboard",
              "detail",
              "verification",
              "setup",
              "accounts",
              "prompt",
              "responses",
            ].includes(name))
        )
          await page.screenshot({
            path: out + "/" + name + (width === 390 ? "-mobile" : "") + ".png",
          });
      }
      if (name === "verification") {
        await page
          .getByText("Supply or replace evidence", { exact: true })
          .click();
        await page
          .getByLabel("Evidence for Poster")
          .fill("Take the night train through the Western Ghats");
        await page.getByRole("button", { name: "Save evidence" }).click();
        const approve = page.getByRole("button", {
          name: "Confirm ownership and evidence",
        });
        await approve.waitFor({ timeout: 8000 });
        page.once("dialog", (dialog) => dialog.accept());
        await approve.click();
        await page
          .getByRole("button", { name: "Finalize response" })
          .click({ timeout: 8000 });
        await page
          .getByRole("button", { name: "Close preview" })
          .waitFor({ timeout: 8000 });
        await page
          .getByText("Saved", { exact: true })
          .first()
          .waitFor({ state: "hidden", timeout: 8000 });
        for (const width of [390, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForTimeout(350);
          await page.screenshot({
            path: out + "/verified" + (width === 390 ? "-mobile" : "") + ".png",
            fullPage: true,
          });
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
        }
      }
      if (name === "dashboard") {
        await page.getByLabel("Open navigation").click();
        await page.locator("dialog").waitFor();
        await page.keyboard.press("Escape");
        await page.locator("dialog").waitFor({ state: "hidden" });
      }
      if (name === "responses") {
        await page.getByText("New response", { exact: true }).click();
        await page.locator("dialog").waitFor();
        assert(
          await page.evaluate(
            () => document.querySelector("dialog").scrollWidth <= innerWidth,
          ),
        );
        await page.keyboard.press("Escape");
      }
      if (name === "setup") {
        const canvas = createCanvas(500, 100),
          c = canvas.getContext("2d");
        c.fillStyle = "white";
        c.fillRect(0, 0, 500, 100);
        c.fillStyle = "black";
        c.font = "32px Arial";
        c.fillText("Vision board", 30, 60);
        await page.getByLabel("Upload Theme documents").setInputFiles({
          name: "theme.png",
          mimeType: "image/png",
          buffer: canvas.toBuffer("image/png"),
        });
        await page
          .getByText(/theme.png/)
          .first()
          .waitFor({ timeout: 15000 });
        await page
          .locator("summary")
          .filter({ hasText: "theme.png" })
          .click({ timeout: 15000 });
        await page.getByText("Preview", { exact: true }).click();
        await page.locator("dialog img").waitFor();
        await page.keyboard.press("Escape");
        await post("/requirements", definition);
      }
    }
    clients[2].disconnect();
    await page.goto(origin + pages.responses);
    const third = page
      .locator(".responseCard")
      .filter({ hasText: "Explore sustainable travel" });
    await third.getByRole("button", { name: "Resume Gemini" }).click();
    await page
      .getByText(/Open the selected browser profile/)
      .first()
      .waitFor();
    await participantAudit(page, api, out);
    await bestAudit(page, api, out);
    assert.deepEqual(issues, []);
  },
);
