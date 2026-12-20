import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import mongoose from "mongoose";
import { fixture, result, link, waitFor } from "./mock.js";
test("unavailable MongoDB fails fast", async () => {
  await assert.rejects(
    mongoose
      .createConnection("mongodb://127.0.0.1:1/test", {
        serverSelectionTimeoutMS: 250,
      })
      .asPromise(),
    /ECONNREFUSED|timed out/,
  );
});
test(
  "isolated MongoDB / API / mock extension lifecycle",
  { timeout: 45000 },
  async (t) => {
    const { api, state, mock, register, restart } = await fixture(t);
    await api("get", "/state")
      .set("Origin", "https://untrusted.invalid")
      .expect(403);
    const bad = await mock({ token: "bad" });
    assert.match((await once(bad, "connect_error"))[0].message, /rejected/);
    let s = await register();
    const dup = await mock();
    assert.match((await once(dup, "problem"))[0], /Duplicate/);
    const browserId = (await state()).browsers[0]._id;
    const data = {
      browserId,
      email: "test@example.org",
      displayName: "Tester",
      isActive: true,
    };
    const a = (await api("post", "/accounts", data).expect(200)).body;
    await api("post", "/accounts", data).expect(409);
    const path = "/accounts/" + a._id;
    await api("put", path, { ...data, isActive: false }).expect(200);
    const body = {
      ids: [a._id],
      meetingUrl: link,
      timeout: 20,
      concurrency: 1,
    };
    await api("post", "/meetings", body).expect(400);
    await api("put", path, data).expect(200);
    await api("post", "/meetings", {
      ...body,
      meetingUrl: "https://invalid.com",
    }).expect(400);
    let command = once(s, "command");
    await api("post", path + "/verify").expect(200);
    const [check] = await command;
    assert.equal(
      await result(s, check, "LOGGED_IN", { email: "wrong@example.org" }),
      false,
    );
    assert(await result(s, check, "LOGGED_IN"));
    assert.equal((await state()).accounts[0].loginStatus, "LOGGED_IN");
    command = once(s, "command");
    const m = (await api("post", "/meetings", body).expect(200)).body;
    await api("post", "/meetings", body).expect(400);
    const [first] = await command;
    assert.equal(await result(s, first, "JOINED"), false);
    s.disconnect();
    await waitFor(
      async () => (await state()).accounts[0].loginStatus === "BROWSER_OFFLINE",
    );
    s = await mock();
    const [retry] = await once(s, "command");
    assert(retry.attempt > first.attempt);
    assert.equal(await result(s, first, "OPENING_MEETING"), false);
    assert(await result(s, retry, "OPENING_MEETING"));
    assert.equal(await result(s, retry, "OPENING_MEETING"), false);
    assert(await result(s, retry, "READY_FOR_CONFIRMATION"));
    assert(await result(s, retry, "WAITING_FOR_ADMISSION"));
    assert.equal(await result(s, retry, "JOINED"), false);
    assert(await result(s, retry, "FAILED", { reason: "Admission denied" }));
    await waitFor(
      async () => (await state()).meetings[0].status === "COMPLETED",
    );
    await api("delete", path).expect(200);
    await restart();
    const report = "/report/" + m._id + "/";
    assert.equal(
      (await api("get", report + "json").expect(200)).body[0].email,
      data.email,
    );
    assert.match(
      (await api("get", report + "csv").expect(200)).text,
      /Admission denied/,
    );
    const next = (await api("post", "/accounts", data)).body;
    await api("post", "/meetings", {
      ...body,
      ids: [next._id],
      timeout: 5,
    }).expect(200);
    await waitFor(async () =>
      (await state()).rows.some((p) => p.status === "TIMEOUT"),
    );
    const timed = (await state()).rows.find((p) => p.status === "TIMEOUT");
    await api("post", "/reopen/" + timed._id).expect(400);
    s = await register();
    command = once(s, "command");
    await api("post", "/reopen/" + timed._id).expect(200);
    await api("post", "/reopen/" + timed._id).expect(400);
    const [again] = await command;
    assert.equal(again.email, timed.email);
    assert.equal(again.key, timed._id);
    assert(again.expires > Date.now());
    assert(again.retry);
    assert(await result(s, again, "OPENING_MEETING"));
    assert(await result(s, again, "READY_FOR_CONFIRMATION"));
    assert(await result(s, again, "IN_CALL_UNVERIFIED"));
    const current = (await state()).rows.find((p) => p._id === timed._id);
    assert(!current.joinedAt);
    assert.equal(current.priorAttempts[0].status, "TIMEOUT");
    assert(await result(s, again, "FAILED", { reason: "Tab closed" }));
    await waitFor(
      async () => (await state()).meetings[0].status === "COMPLETED",
    );
    await api("post", "/reopen/" + timed._id).expect(200);
    assert.equal(
      (await state()).rows.find((p) => p._id === timed._id).priorAttempts[1]
        .errorMessage,
      "Tab closed",
    );
  },
);
