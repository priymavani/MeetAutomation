import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { fixture, waitFor } from "./mock.js";

test("connected profile reconciliation preserves edits, handles signed-out and ambiguous results", async (t) => {
  const { state, api, mock } = await fixture(t);
  const s = await mock({ discovery: true });
  const initial = once(s, "discover");
  await once(s, "registered");
  const b = (await state()).browsers[0]._id;
  const alice = { email: "alice@example.org", displayName: "Alice" };
  const bob = { email: "bob@example.org", displayName: "Bob" };
  const scan = async (identities, signedOut = [], first = false) => {
    const work = first ? initial : once(s, "discover");
    if (!first) await api("post", "/discover").expect(200);
    const [known, reply] = await work;
    await api("post", "/discover").expect(200);
    reply({ identities, signedOut });
    await waitFor(async () => (await state()).scans[b]?.status !== "Checking");
    return known;
  };
  assert.deepEqual(await scan([alice, bob, alice], [], true), []);
  const a = (await state()).accounts.find((x) => x.email === alice.email);
  await api("put", "/accounts/" + a._id, {
    browserId: b,
    email: a.email,
    displayName: "Custom",
    isActive: false,
  }).expect(200);
  assert.deepEqual((await scan([bob, alice])).sort(), [alice.email, bob.email]);
  let rows = (await state()).accounts;
  assert.equal(rows.length, 2);
  assert(rows.every((x) => x.loginStatus === "LOGGED_IN" && x.lastVerifiedAt));
  assert(rows.some((x) => !x.isActive && x.displayName === "Custom"));
  await scan([], [alice.email]);
  rows = (await state()).accounts;
  assert.equal(
    rows.find((x) => x.email === alice.email).loginStatus,
    "LOGIN_REQUIRED",
  );
  assert.equal(
    rows.find((x) => x.email === bob.email).loginStatus,
    "VERIFICATION_REQUIRED",
  );
});
