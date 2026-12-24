import assert from "node:assert/strict";
import { origin } from "./mock.js";
import { nominateFixture, scoreFixture, mapFixture } from "./event-fixture.js";
export async function bestAudit(page, api, out) {
  page.setDefaultTimeout(9000);
  const area = page.locator(".best");
  const button = (name) =>
    area.getByRole("button", { name, exact: true }).first();
  const open = async (f) => {
    await page.goto(origin + f.base + "/nomination");
    await button("Compare entries").waitFor();
  };
  const capture = async (name) => {
    console.log("best entry audit", name);
    await page
      .getByText("Review updated", { exact: true })
      .first()
      .waitFor({ state: "hidden", timeout: 8000 });
    for (const width of [360, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(125);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        name + " overflow " + width,
      );
      if ([390, 1440].includes(width))
        await page.screenshot({
          path: out + "/p8-" + name + (width === 390 ? "-mobile" : "") + ".png",
          fullPage: true,
        });
    }
  };
  const empty = await nominateFixture(api, true, true);
  await open(empty);
  await capture("empty");
  const f = await nominateFixture(api, true);
  await open(f);
  await button("Criteria").click();
  await capture("rubric");
  await area.getByLabel("Weight (%)").first().fill("10");
  await button("Save rubric version").click();
  await area.getByRole("alert").waitFor();
  await capture("error");
  await scoreFixture(f);
  await f.cmd("link", {
    category: "Report",
    description: "Campus screening report",
    url: "https://example.org/report",
  });
  await f.cmd("proof", {
    action: "verify",
    proofId: (await f.get()).proofs[0]._id,
    confirmed: true,
  });
  await mapFixture(api, f);
  const draft = (action) => f.cmd("draft", { action, confirmed: true });
  await draft("generate");
  await open(f);
  await button("Select as best entry").waitFor();
  await capture("compare");
  await area
    .locator("summary")
    .filter({ hasText: "Manual scoring" })
    .first()
    .click();
  await capture("scores");
  await button("Selection").click();
  await capture("selection");
  await button("Event evidence").click();
  await capture("gallery");
  await button("Form mapping").click();
  await button("Validate and preview").click();
  await area.getByText("Required answer missing").first().waitFor();
  await capture("mapping");
  await button("Draft").click();
  await capture("readiness");
  await area
    .locator("textarea")
    .first()
    .fill("The screening made the story easy to follow.");
  page.once("dialog", (d) => d.accept());
  await button("Save confirmed answers").click();
  await area.getByText("Stale", { exact: true }).first().waitFor();
  await button("Regenerate draft").click();
  await page.waitForFunction(
    () =>
      !document.querySelector(".best button.primary:not([aria-pressed])")
        ?.disabled,
  );
  await area.getByText("Draft created", { exact: true }).first().waitFor();
  await capture("draft");
  page.once("dialog", (d) => d.accept());
  await button("Approve draft").click();
  await area.getByText("Approved", { exact: true }).first().waitFor();
  await button("Final review").click();
  await capture("final");
  await area.locator("summary").filter({ hasText: /flow/i }).first().click();
  await capture("history");
}
