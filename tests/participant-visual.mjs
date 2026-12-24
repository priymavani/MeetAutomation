import assert from "node:assert/strict";
import { Event, Schema, Run } from "../backend/monthly/models.js";
import { origin } from "./mock.js";
export async function participantAudit(page, api, out) {
  const e = await Event.create({
    name: "Pocket cinema",
    month: "2027-01",
    date: "2027-01-23",
    approved: true,
    approvedVersion: 1,
    analysisVersion: 1,
    requirements: {
      theme: "Stories on screen",
      artifacts: [],
      deliverables: [],
      tools: [],
      restrictions: [],
      criteria: [],
      participation: [],
      conflicts: [],
    },
  });
  const base = "/monthly/" + e.id;
  await Run.create({
    eventId: e.id,
    status: "REGISTERING_PARTICIPANTS",
    stage: 4,
  });
  const fields = [
    {
      id: "student",
      question: "Full name",
      type: "text",
      source: "PARTICIPANT_PROFILE",
      mapping: "name",
      required: true,
    },
    {
      id: "college",
      question: "College",
      type: "text",
      source: "PARTICIPANT_PROFILE",
      mapping: "college",
      required: true,
    },
    {
      id: "experience",
      question: "Have you made a short film before?",
      type: "radio",
      source: "PARTICIPANT_CONFIRMED_FEEDBACK",
      options: ["Yes", "No"],
      required: true,
    },
  ];
  await Schema.create({
    eventId: e.id,
    approved: true,
    kind: "pre",
    version: 1,
    fields,
  });
  const area = page.locator(".stage");
  const button = (name) =>
    area.getByRole("button", { name, exact: true }).first();
  const capture = async (name) => {
    console.log("participant audit", name);
    await page
      .getByText("Saved", { exact: true })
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
          path: out + "/p7-" + name + (width === 390 ? "-mobile" : "") + ".png",
          fullPage: true,
        });
    }
  };
  await page.goto(origin + base + "/participants");
  await button("Add participant").waitFor();
  await capture("empty");
  await button("Import participants").click();
  const text = page.getByLabel("Paste spreadsheet");
  await text.fill("Missing header");
  await button("Read pasted rows").click();
  await area.getByRole("alert").first().waitFor();
  await capture("error");
  await text.fill(
    "Student Name\tEmail ID\tCollege\tConsent\nAda Singh\tada@example.org\tCity College\tyes\nLin Smith\tlin@example.org\t\tyes\nAda\tada@example.org\tNew College\tno",
  );
  await button("Read pasted rows").click();
  await button("Preview import").click();
  await page
    .getByText(/Duplicate email/)
    .first()
    .waitFor();
  await capture("import");
  await button("Import selected rows").click();
  await button("Ada Singh").waitFor();
  await capture("roster");
  await button("Ada Singh").click();
  await page.getByLabel("Full name", { exact: true }).waitFor();
  await capture("profile");
  await page.goto(origin + base + "/forms");
  await page
    .getByRole("combobox", { name: "Participant", exact: true })
    .selectOption({ label: "Ada Singh · ada@example.org" });
  await button("Configuration").click();
  await page.getByLabel("Form title").waitFor();
  await capture("configuration");
  await button("Mapping").click();
  await button("Validate and preview").click();
  await button("Approve mapping").waitFor();
  await area.getByText("City College", { exact: true }).first().waitFor();
  await capture("mapping");
  page.once("dialog", (x) => x.accept());
  await button("Approve mapping").click();
  await page
    .getByText(/Approved v1/i)
    .first()
    .waitFor();
  await button("Draft").click();
  await button("Generate draft").click();
  await page.getByText("Required answer missing").first().waitFor();
  await capture("missing");
  await button("Answers").click();
  await page
    .getByLabel("Have you made a short film before?", { exact: true })
    .selectOption("Yes");
  await page.getByLabel(/Confirmation for Have/).selectOption("CONFIRMED");
  page.once("dialog", (x) => x.accept());
  await button("Save participant answers").click();
  await page.getByText("Saved", { exact: true }).first().waitFor();
  await capture("answers");
  await button("Draft").click();
  page.once("dialog", (x) => x.accept());
  await button("Regenerate draft").click();
  await page
    .getByText(/Ready for review/i)
    .first()
    .waitFor();
  await capture("draft");
  assert.equal((await api("get", base).expect(200)).body.Response.length, 1);
}
