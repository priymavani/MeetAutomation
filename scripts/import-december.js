import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { decemberForms } from "../fixtures/monthly/december-forms.js";
const [theme, how, pre, feedback, nomination] = process.argv.slice(2);
if (!nomination)
  throw Error(
    "Supply two theme image paths and the pre-survey, feedback and nomination PDF paths.",
  );
const { requirements, ...fixture } = JSON.parse(
  await readFile(new URL("../fixtures/monthly/december.json", import.meta.url)),
);
const base = "http://127.0.0.1:4100/monthly";
async function call(path, options = {}) {
  const r = await fetch(base + path, {
    ...options,
    headers: {
      origin: "http://127.0.0.1:3000",
      "x-meet": "1",
      "content-type": "application/json",
      ...options.headers,
    },
  });
  if (!r.ok) throw Error("Local API returned " + r.status);
  return r.json();
}
const post = (path, data) =>
  call(path, { method: "POST", body: JSON.stringify(data) });
let event = (await call("")).find(
  (e) => e.month === fixture.month && e.name === fixture.name,
);
if (!event)
  event = await post("", {
    ...fixture,
    instructions:
      fixture.instructions +
      "\n" +
      [
        ...requirements.deliverables,
        ...requirements.restrictions,
        ...requirements.nomination,
      ].join("\n"),
  });
const root = "/" + event._id;
for (const [role, file] of [
  ["theme", theme],
  ["activity", how],
  ["pre", pre],
  ["feedback", feedback],
  ["nomination", nomination],
]) {
  const doc = await call(
    root +
      "/documents?role=" +
      role +
      (!event.approved && !event.requirements?.deliverables?.length
        ? "&reprocess=1"
        : "") +
      "&name=" +
      encodeURIComponent(basename(file)),
    {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: await readFile(file),
    },
  );
  console.log(role, doc.status, doc.pages.length);
}
const snapshot = await call(root);
if (!snapshot.Schema.length) {
  await post(root + "/local-analysis", {});
}
if (
  !snapshot.event.approved &&
  !snapshot.event.requirements?.deliverables?.length
) {
  const draft = await call(root);
  const forms = decemberForms(draft.Document);
  await post(root + "/draft-requirements", {
    requirements: {
      ...requirements,
      conflicts: [
        "Confirm voting labels. The activity uses Pin It or Rewind and the nomination uses Would Play or Wouldn't Play.",
        "Confirm the pre-survey confidence scale. The wording says 1–5 but OCR detected a longer scale.",
      ],
    },
    forms,
  });
}
console.log("Event workspace http://127.0.0.1:3000/monthly" + root);
