import { chromium } from "playwright";
import { resolve } from "node:path";
const path = resolve("extension");
const paths = {
  Chrome: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  Edge: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  Brave: "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe",
  Opera: process.env.LOCALAPPDATA + "/Programs/Opera/opera.exe",
};
for (const [name, file] of Object.entries(paths)) {
  let ctx;
  try {
    ctx = await chromium.launchPersistentContext("", {
      executablePath: process.env[name.toUpperCase() + "_PATH"] || file,
      chromiumSandbox: true,
      headless: true,
      timeout: 10000,
      args: ["--load-extension=" + path, "--disable-extensions-except=" + path],
    });
    const page = await ctx.newPage();
    await page.goto("http://127.0.0.1:3000", { timeout: 6000 });
    await page
      .getByText("Live updates", { exact: true })
      .waitFor({ timeout: 5000 });
    console.log(
      name,
      "Dashboard connected",
      ctx.serviceWorkers().some((w) => w.url().endsWith("/worker.js"))
        ? "worker detected"
        : "worker unverified",
    );
  } catch (e) {
    console.log(name, e.message.split("\n")[0]);
    process.exitCode = 1;
  } finally {
    await ctx?.close();
  }
}
