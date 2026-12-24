import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";

import { resolve } from "node:path";
import { existsSync, readdirSync } from "node:fs";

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

import { mkdir } from "node:fs/promises";
test("Unpacked popup dimensions and states", async (t) => {
  const path = resolve("extension"),
    out = "docs/phase3";
  await mkdir(out, { recursive: true });
  const ctx = await chromium.launchPersistentContext("", {
    executablePath: executable(),
    chromiumSandbox: true,
    headless: true,
    args: ["--load-extension=" + path, "--disable-extensions-except=" + path],
  });
  t.after(() => ctx.close());
  const w =
    ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  const p = await ctx.newPage();
  await p.goto(new URL("popup.html", w.url()).href);
  const opened = await w.evaluate(async () => {
    try {
      await chrome.action.openPopup();
      return true;
    } catch {
      return false;
    }
  });
  if (opened) {
    await p.waitForTimeout(500);
    const actual = await p.evaluate(() =>
      chrome.extension
        .getViews({ type: "popup" })
        .map((win) => [
          win.innerWidth,
          win.innerHeight,
          win.document.body.scrollWidth,
          win.document.querySelector("h2").clientHeight,
        ]),
    );
    console.log("Native toolbar dimensions", actual);
    for (const [width, , content, height] of actual)
      assert(width >= 360 && width <= 420 && content <= width && height < 34);
  }
  const id = await p.evaluate(async () => (await chrome.tabs.getCurrent()).id);
  const config = {
    name: "Brave",
    profileName: "Ankit",
    port: "4100",
    token: "0".repeat(64),
  };
  for (const [label, data] of Object.entries({
    disconnected: { state: "Disconnected" },
    connected: { state: "Connected", config },
    error: { state: "Pairing rejected", config },
    tasks: {
      state: "Connected",
      config: {
        ...config,
        profileName: "Campus coordinator " + "X".repeat(49),
      },
      ["tab" + id]: {
        stage: "READY",
        email: "account" + "a".repeat(53) + "@example.org",
      },
      tab1888: { stage: "WAITING", email: "other@example.org" },
    },
  })) {
    await p.goto("about:blank");
    await w.evaluate(async (data) => {
      await chrome.storage.local.clear();
      await chrome.storage.local.set(data);
    }, data);
    await p.goto(new URL("popup.html", w.url()).href);
    await p.waitForFunction(
      (v) => document.getElementById("state").textContent === v,
      data.state,
    );
    if (label === "error") await p.locator("summary").click();
    if (label === "tasks")
      assert.equal(await p.locator("#tabs").innerText(), "2");
    for (const width of [360, 380, 420]) {
      await p.setViewportSize({ width, height: 600 });
      const metrics = await p.evaluate(() => [
        document.documentElement.scrollWidth,
        document.body.offsetWidth,
        ...["h2", "#version", "#dashboard"].map((q) => {
          const e = document.querySelector(q);
          return (
            e.clientWidth >= e.scrollWidth &&
            getComputedStyle(e).whiteSpace === "nowrap"
          );
        }),
      ]);
      assert.deepEqual(metrics, [
        width,
        Math.min(380, width),
        true,
        true,
        true,
      ]);
      if (width === 380)
        await p.screenshot({
          path: out + "/" + label + ".png",
          fullPage: true,
        });
    }
  }
});
