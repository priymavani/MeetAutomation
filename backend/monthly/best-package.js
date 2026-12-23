import { zipSync, strToU8 } from "fflate";
import { bytesFor, problem } from "./files.js";
import { checksum } from "./sessions.js";

export async function pack(e, c, details) {
  if (!c.fresh || !c.flow.approvedAt)
    problem("Approve a current draft before exporting.");
  const files = {},
    manifest = [];
  let size = 0;
  async function attach(group, index, a) {
    const f = a.file;
    const item = {
      group,
      index,
      hash: f?.hash,
      mime: f?.mime,
      url: details ? a.url : undefined,
      verified: true,
    };
    if (details && f) {
      if ((size += f.size) > 60 * 1024 * 1024)
        problem("Package exceeds 60 MiB.");
      const bytes = await bytesFor(e.id, f);
      if (checksum(bytes) !== f.hash) problem("Check the original evidence.");
      const ext =
        { "application/pdf": "pdf", "audio/mpeg": "mp3" }[f.mime] ||
        f.mime.split("/")[1];
      item.path =
        group +
        "/" +
        index +
        "-" +
        f.hash.slice(0, 12) +
        "." +
        ext.replace(/[^a-z0-9]/gi, "");
      files[item.path] = bytes;
    }
    manifest.push(item);
  }
  for (const [i, a] of c.winner.artifacts.entries())
    await attach("creative-artifacts", i, a.value);
  for (const [i, p] of c.valid.entries()) await attach("event-evidence", i, p);
  const json = (name, obj) =>
    (files[name + ".json"] = strToU8(JSON.stringify(obj, null, 2)));
  const { score, snapshotVersion, artifacts } = c.winner;
  json("event-summary", {
    month: e.month,
    theme: e.requirements.theme,
    draft: c.draft.version,
    status: c.result.status,
    manual: c.flow.manual,
  });
  json("selected-entry", {
    snapshotVersion,
    reason: details ? c.result.selection.reason : undefined,
    artifacts: details
      ? artifacts.map((x) => ({ title: x.title, text: x.value.text }))
      : undefined,
  });
  json(
    "evaluation-report",
    details
      ? score
      : {
          total: score.total,
          rubricVersion: score.rubricVersion,
          criteria: score.criteria.map(({ score, criterionId }) => ({
            score,
            criterionId,
          })),
        },
  );
  const rows = c.draft.rows
    .filter((x) => !x.hidden)
    .map((x) =>
      details
        ? x
        : {
            question: x.question,
            required: x.required,
            manual: x.manual,
            sourceType: x.sourceType,
            value: "[private]",
          },
    );
  json("nomination-answers", rows);
  json("evidence-manifest", manifest);
  files["nomination-answers.md"] = strToU8(
    rows
      .map(
        (x) =>
          "    " +
          (x.question + " — " + JSON.stringify(x.value ?? "")).replace(
            /[\r\n]+/g,
            " ",
          ),
      )
      .join("\n\n"),
  );
  return Buffer.from(zipSync(files, { level: 0 }));
}
