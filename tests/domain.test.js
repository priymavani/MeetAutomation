import test from "node:test";
import assert from "node:assert/strict";
import {
  url,
  transition,
  duplicate,
  expired,
  csv,
  report,
} from "../backend/domain.js";
import { Account, Meeting } from "../backend/models.js";
const link = "https://meet.google.com/abc-defg-hij";
test("canonical Meet URLs only", () => {
  assert.equal(url.parse(link + "/"), link);
  for (const bad of [
    link + "?x",
    link + "#x",
    link.replace("https", "http"),
    link.replace(".com", ".com.evil"),
    link + "@x",
    link + "/abc",
  ])
    assert(!url.safeParse(bad).success);
});
test("admission and terminal transitions", () => {
  assert(transition("CHECKING_ACCOUNT", "VERIFY_IDENTITY"));
  assert(!transition("VERIFY_IDENTITY", "JOINED"));
  assert(transition("VERIFY_IDENTITY", "OPENING_MEETING"));
  assert(!transition("OPENING_MEETING", "JOINED"));
  assert(transition("WAITING_FOR_ADMISSION", "JOINED"));
  assert(!transition("TIMEOUT", "JOINED"));
  assert(transition("CHECKING_ACCOUNT", "LOGIN_REQUIRED"));
});
test("deadline boundary", () => {
  const m = { startedAt: new Date(1000), timeout: 5 };
  assert(!expired(m, 5999));
  assert(expired(m, 6000));
});
test("duplicate active code", () => {
  assert(duplicate([{ status: "RUNNING", meetingCode: "abc" }], "abc"));
  assert(!duplicate([{ status: "COMPLETED", meetingCode: "abc" }], "abc"));
});
test("reports neutralize spreadsheet formulas and preserve quotes", () => {
  const rows = report([{ email: "=x", browser: 'A"B', status: "FAILED" }]);
  assert(rows[0].manualActionRequired);
  assert(csv(rows).includes('"\'=x","A""B"'));
});
test("database validation", async () => {
  await assert.rejects(
    new Account({ loginStatus: "BAD" }).validate(),
    /loginStatus/,
  );
  await assert.rejects(
    new Meeting({ meetingUrl: "bad" }).validate(),
    /meetingUrl/,
  );
});
