import { nominateFixture, scoreFixture, mapFixture } from "./event-fixture.js";
import test from "node:test";
import assert from "node:assert/strict";
import { zipSync, strToU8 } from "fflate";
import { setup, field } from "./event-fixture.js";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { existsSync, readdirSync } from "node:fs";
import { fixture, port, waitFor } from "./mock.js";
import * as db from "../backend/monthly/models.js";
import { spreadsheet, preview, csv } from "../backend/monthly/roster.js";
import {
  validate,
  compare,
  suggest,
  formURL,
  buildRows,
} from "../backend/monthly/form-engine.js";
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

const address = "student@example.org",
  url = "https://docs.google.com/forms/d/e/mock/viewform";
async function approve(api, base, kind) {
  const { body: c } = await api("get", base + "/mapping/" + kind).expect(200);
  return api("post", base + "/mapping", {
    kind,
    approve: true,
    reviewed: true,
    fields: c.suggestions,
    schemaId: c.schema._id,
    hash: c.hash,
    baseVersion: c.latest?.version || 0,
  }).expect(200);
}
test("Spreadsheet review, duplicate normalization, injection, malformed and oversized inputs", async () => {
  const x = await spreadsheet(
    Buffer.from(
      "Student Name,Email ID,GID,Club\nAda,STUDENT@Example.org,9,Design\nBob,student@example.org,3,Music\nEve,bad,4,Photo",
    ),
    "csv",
  );
  assert.deepEqual(x.keys, ["name", "email", "gid", "Club"]);
  const rows = preview(x.rows, x.keys, []);
  assert.equal(rows[0].profile.email, address);
  assert.equal(rows[0].profile.Club, "Design");
  assert.match(rows[1].errors.join(), /Duplicate/);
  assert.match(rows[2].errors.join(), /Invalid/);
  assert.match(csv([[" =cmd", "+987", '"Eve"']]), /' =cmd/);
  assert.throws(() => preview([["a"]], ["__proto__"], []));
  await assert.rejects(spreadsheet(Buffer.alloc(2100000), "csv"));
  await assert.rejects(spreadsheet(Buffer.from("no"), "xlsx"));
  const paste = await spreadsheet(
    Buffer.from("Full Name\tMobile\nAda\t123"),
    "paste",
  );
  assert.match(preview(paste.rows, paste.keys, [])[0].errors.join(), /mobile/);
});
test("Valid XLSX import with custom columns", async () => {
  const sheet =
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    [
      ["Student Name", "Club"],
      ["Ada", "Cinema"],
    ]
      .map(
        (row, i) =>
          '<row r="' +
          (i + 1) +
          '">' +
          row
            .map(
              (x, j) =>
                '<c r="' +
                "AB"[j] +
                (i + 1) +
                '" t="inlineStr"><is><t>' +
                x +
                "</t></is></c>",
            )
            .join("") +
          "</row>",
      )
      .join("") +
    "</sheetData></worksheet>";
  const workbook = zipSync({
    "xl/workbook.xml": strToU8(
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Test" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    "xl/worksheets/sheet1.xml": strToU8(sheet),
  });
  assert.deepEqual((await spreadsheet(Buffer.from(workbook), "xlsx")).rows, [
    ["Ada", "Cinema"],
  ]);
});
test("Validation types, branches, conflicting mappings and unsafe URLs", () => {
  for (const [type, good, bad] of [
    ["date", "2026-12-10", "today"],
    ["time", "10:15", "26:90"],
    ["email", address, "user"],
    ["phone", "+12125550123", "abc"],
    ["number", "3", "x"],
    ["radio", "A", "X"],
    ["dropdown", "B", "X"],
    ["checkbox", ["B"], ["X"]],
    ["url", "https://example.org/", "javascript:1"],
    ["grid", { r: "A" }, { r: "C" }],
    ["CHECKBOX_GRID", { r: ["A"] }, { r: [] }],
  ]) {
    const f = {
      type,
      options: ["A", "B"],
      rules: { rows: ["r"] },
      required: true,
    };
    assert.equal(validate(f, good), "", type);
    assert.ok(validate(f, bad), type);
  }
  assert.ok(validate({ required: true, type: "unknown" }, "x"));
  assert.equal(validate({ type: "email" }, ""), "");
  const fs = [
    field("a", "Rating", "rating", "PARTICIPANT_CONFIRMED_FEEDBACK"),
    field("b", "Reason", "text", "PARTICIPANT_CONFIRMED_FEEDBACK", {
      rules: { when: { field: "a", equals: "1" } },
    }),
  ];
  const maps = fs.map((f) => suggest(f));
  assert.ok(buildRows(fs, maps, {}, {}, null, null, "pre")[1].hidden);
  assert.ok(
    compare(fs, [{ ...maps[0], sourceType: "CONSTANT" }, maps[1]], null).errors
      .length,
  );
  assert.ok(
    !formURL.safeParse("https://docs.google.com.evil.org/forms/d/x/viewform")
      .success,
  );
});
test("Import preview, selective save, edits, defaults, archival, pre and stale mappings", async (t) => {
  const { api } = await fixture(t),
    { base, e } = await setup(true);
  const send = (url, body) => api("post", base + url, body);
  const input = {
    keys: ["name", "email", "consent"],
    rows: [
      ["Ada", address, "yes"],
      ["Unknown", "bad", "no"],
    ],
  };
  const report = (await send("/roster/import", input).expect(200)).body;
  assert.deepEqual(report[0].missing, ["College"]);
  assert.ok(report[1].errors.length);
  await send("/roster/import", { ...input, selected: [0] }).expect(200);
  await send("/roster/import", { ...input, selected: [0] }).expect(400);
  const m = await db.Member.findOne({ eventId: e.id });
  const memberId = m.id;
  await send("/defaults", { college: "City College" }).expect(200);
  await approve(api, base, "pre");
  const draft = (action) => send("/drafts", { kind: "pre", memberId, action });
  const a = (await draft("generate").expect(200)).body;
  assert.equal(a.answers.school, "City College");
  assert.equal(a.status, "READY_FOR_REVIEW");
  assert.equal((await draft("generate").expect(200)).body.draftVersion, 1);
  await send("/roster", {
    action: "save",
    memberIds: [memberId],
    changes: { college: "Override" },
  }).expect(200);
  await draft("approve").expect(400);
  assert.equal(
    (
      await send("/drafts", {
        kind: "pre",
        memberId,
        action: "generate",
        replace: true,
      }).expect(200)
    ).body.answers.school,
    "Override",
  );
  await approve(api, base, "pre");
  await draft("validate").expect(400);
  await db.Schema.create({
    eventId: e.id,
    version: 2,
    kind: "pre",
    approved: true,
    fields: [field("t", "Time", "time", "PARTICIPANT_PROFILE")],
  });
  await draft("generate").expect(400);
  for (const action of ["archive", "restore"])
    await send("/roster", { action, memberIds: [memberId] }).expect(200);
  assert.equal((await db.Member.findById(memberId)).consent, false);
});
test("December and storytelling drafts accept only owned finalized immutable evidence", async (t) => {
  const { api, restart } = await fixture(t);
  for (const story of [false, true]) {
    const { base, e } = await setup(story);
    const send = (url, b) => api("post", base + url, b);
    const m = (
      await send("/participants", {
        email: address,
        name: "Ada",
        consent: true,
      }).expect(200)
    ).body;
    const other = (
      await send("/participants", {
        email: "other@example.org",
        name: "Bob",
        consent: true,
      }).expect(200)
    ).body;
    const prompt = await db.Prompt.create({
      eventId: e.id,
      version: 1,
      analysisVersion: 1,
      approved: true,
      text: "Master",
    });
    const s = (
      await send("/sessions", {
        direction: "Plan",
        promptId: prompt.id,
        memberId: m._id,
        manual: true,
      }).expect(200)
    ).body;
    const value = story ? "Trail of light" : "Learning design";
    await send("/sessions/" + s._id + "/artifacts/select", {
      requirementId: "creative",
      text: value,
    }).expect(200);
    const verify = (action, body = {}) =>
      send("/sessions/" + s._id + "/verification", { action, ...body });
    const row = (await verify("all").expect(200)).body.results[0];
    await verify("review", {
      requirementId: "creative",
      artifactId: row.artifactId,
      fingerprint: row.fingerprint,
      confirmed: true,
    }).expect(200);
    const snapshot = (await verify("finalize").expect(200)).body;
    const assign = (url, id) =>
      api("post", url + "/roster/" + id + "/evidence", {
        snapshotId: snapshot._id,
      });
    await assign(base, other._id).expect(400);
    const foreign = await setup(!story);
    await assign(foreign.base, m._id).expect(400);
    await assign(base, m._id).expect(200);
    await approve(api, base, "feedback");
    const cmd = { kind: "feedback", memberId: m._id };
    const draft = (action, b = {}) => send("/drafts", { ...cmd, action, ...b });
    const r = (await draft("generate").expect(200)).body;
    assert.equal(r.answers.work, value);
    assert.equal(r.status, "MISSING_INFORMATION");
    await draft("approve", { confirmed: true }).expect(400);
    await send("/answers", {
      ...cmd,
      confirmed: true,
      values: {
        opinion: { value: "4", state: "CONFIRMED", origin: "IMPORTED" },
      },
    }).expect(200);
    assert.equal(
      (await draft("generate", { replace: true }).expect(200)).body
        .draftVersion,
      2,
    );
    await draft("approve", { confirmed: true }).expect(200);
    await restart();
    assert.equal(
      (
        await api("get", base + "/drafts/" + m._id + "/feedback").expect(200)
      ).body.record.rows.find((x) => x.id === "work").proof.snapshotId,
      snapshot._id,
    );
    await send("/sessions/" + s._id + "/artifacts/select", {
      requirementId: "creative",
      text: "Edited",
    }).expect(200);
    await draft("validate").expect(400);
    assert.equal(
      (await db.Snapshot.findById(snapshot._id)).digest,
      snapshot.digest,
    );
    await assign(base, m._id).expect(400);
  }
});
test(
  "Unpacked extension checks identity and form structure, prepares supported controls and never submits",
  { timeout: 90000 },
  async (t) => {
    const { api, state, restart } = await fixture(t),
      { base } = await setup();
    const path = resolve("extension");
    const ctx = await chromium.launchPersistentContext("", {
      executablePath: executable(),
      headless: true,
      chromiumSandbox: true,
      args: [
        "--load-extension=" + path,
        "--disable-extensions-except=" + path,
        "--host-resolver-rules=MAP docs.google.com ~NOTFOUND, MAP myaccount.google.com ~NOTFOUND",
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
      globalThis.fetch = async (url) =>
        new Response(
          /u\/0\/|authuser=0|student/.test(url)
            ? '<a aria-label="Google Account: Student (student@example.org)"></a>'
            : "",
        );
    });
    let email = address,
      simple = false,
      changed = false;
    await ctx.route("https://docs.google.com/**", (route) => {
      const box = (title, control) =>
        '<div role="listitem"><div role="heading">' +
        title +
        "</div>" +
        control +
        "</div>";
      const option = (role) =>
        '<div role="' +
        role +
        '" aria-checked="false" data-value="A" onclick="this.setAttribute(\'aria-checked\',\'true\')">A</div>';
      return route.fulfill({
        contentType: "text/html",
        body:
          '<button aria-label="Google Account: A (' +
          email +
          ')">Account</button><form action="/forms/d/e/mock/formResponse" onsubmit="window.sent=true;return false"><h1>Demo</h1>' +
          box(changed ? "Other" : "Full name *", '<input name="entry.42">') +
          (simple
            ? ""
            : box("Choice", option("radio")) +
              box("Options", option("checkbox")) +
              box(
                "Course",
                '<select><option value="">Choose</option><option>A</option></select>',
              ) +
              box("Proof *", '<input type="file">') +
              box("Custom *", '<div role="group">Manual</div>')) +
          "<button>Submit</button></form>",
      });
    });
    await page.fill("#port", String(port));
    await page.fill("#token", (await state()).token);
    await page.click("form button");
    await waitFor(async () =>
      (await state()).accounts.some((x) => x.email === address),
    );
    const accountId = (await state()).accounts.find(
      (x) => x.email === address,
    )._id;
    const send = (url, b) => api("post", base + url, b);
    await send("/form-config", {
      kind: "pre",
      url,
      title: "Demo",
      account: "Required",
    }).expect(200);
    const inspect = () => send("/form-inspect", { kind: "pre", accountId });
    email = "other@example.org";
    await inspect().expect(400);
    email = "";
    await inspect().expect(400);
    email = address;
    const structure = (await inspect().expect(200)).body.structure;
    const prepare = () =>
      worker.evaluate(
        async ({ structure, url, email }) =>
          globalThis.formWorkspace(
            {
              action: "prepare",
              structure,
              url,
              email,
              fields: ["Ada", "A", ["A"], "A"].map((value, index) => ({
                index,
                value,
              })),
            },
            () => true,
          ),
        { structure, url, email: address },
      );
    const result = await prepare();
    assert.equal(result.count, 4, JSON.stringify(result));
    assert.equal(result.manual.length, 2);
    const tab = ctx.pages().at(-1);
    assert.equal(await tab.locator("input").first().inputValue(), "Ada");
    assert.ok(!(await tab.evaluate(() => window.sent)));
    changed = true;
    assert.match((await prepare()).error, /changed/);
    changed = false;
    await approve(api, base, "pre");
    const memberId = (
      await send("/participants", {
        name: "Ada",
        email: address,
        consent: true,
      }).expect(200)
    ).body._id;
    const task = (action, more) =>
      send("/drafts", { action, memberId, kind: "pre", ...more });
    await task("generate").expect(200);
    await task("approve", { confirmed: true }).expect(200);
    const prepared = (await task("prepare", { accountId }).expect(200)).body;
    assert.equal(prepared.status, "MANUAL_ACTION_REQUIRED");
    assert.equal(prepared.prep.count, 1);
    simple = true;
    await inspect().expect(200);
    assert.equal((await db.Response.findById(prepared._id)).status, "STALE");
    await approve(api, base, "pre");
    await task("generate", { replace: true }).expect(200);
    await task("approve", { confirmed: true }).expect(200);
    const ready = (await task("prepare", { accountId }).expect(200)).body;
    assert.equal(ready.status, "PREPARED");
    assert.equal(await db.Submission.countDocuments(), 0);
    // Exercise the nomination through the actual paired worker. The submitting
    // profile is the organizer, distinct from the author of the winning work.
    const f = await nominateFixture(api);
    await scoreFixture(f);
    await f.cmd("account", { accountId, confirmed: true });
    await f.cmd("form-config", { title: "Demo", account: "Organizer", url });
    await f.cmd("form-inspect", { accountId });
    const { createCanvas } = await import("@napi-rs/canvas");
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const dir = await mkdtemp(resolve(tmpdir(), "worker-best-"));
    process.env.MONTHLY_STORAGE = dir;
    t.after(() => rm(dir, { recursive: true, force: true }));
    const photo = await api(
      "post",
      f.base +
        "/best/upload?category=Photograph&name=mock.png&description=Fixture&seq=" +
        (await f.get()).seq,
      createCanvas(10, 11).toBuffer("image/png"),
    )
      .set("Content-Type", "application/octet-stream")
      .expect(200);
    await f.cmd("proof", {
      action: "verify",
      proofId: photo.body._id,
      confirmed: true,
    });
    await mapFixture(api, f);
    for (const action of ["generate", "approve", "prepare"])
      await f.cmd("draft", { action, accountId, confirmed: true });
    const before = ctx.pages().length;
    const nomination = ctx.pages().at(-1);
    assert.equal((await f.get()).status, "MANUAL_ACTION_REQUIRED");
    assert.equal(
      await nomination.locator("input").first().inputValue(),
      "Ada Singh",
    );
    await f.cmd("draft", { action: "prepare", accountId });
    assert.equal(ctx.pages().length, before);
    assert.ok(!(await nomination.evaluate(() => window.sent)));
    assert.equal((await f.get()).submitted, false);
    await nomination
      .locator("h1")
      .evaluate((n) => (n.textContent = "Changed title"));
    await f.cmd("draft", { action: "prepare", accountId });
    assert.equal((await f.get()).status, "STALE");
    await db.Response.updateOne(
      { _id: ready._id },
      { $set: { status: "PREPARING" } },
    );
    await restart();
    assert.equal(
      (await db.Response.findById(ready._id)).status,
      "MANUAL_ACTION_REQUIRED",
    );
    await task("confirm", { confirmed: true }).expect(400);
    assert.equal(
      (
        await task("confirm", {
          confirmed: true,
          receipt: "Mock fixture confirmation",
        }).expect(200)
      ).body.status,
      "SUBMITTED_CONFIRMED",
    );
  },
);
