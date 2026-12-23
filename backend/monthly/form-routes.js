import { z } from "zod";
import { id } from "./domain.js";
import * as db from "./models.js";
import { problem } from "./files.js";
import {
  kind,
  mapping,
  answer,
  formURL,
  liveSchema,
  suggest,
  compare,
  buildRows,
} from "./form-engine.js";
import {
  profile,
  preview,
  spreadsheet,
  safeKey,
  columns,
  csv,
  log,
  saveProfile,
} from "./roster.js";
import {
  configuration,
  saveMap,
  urlOf,
  storeConfig,
  browserJob,
  evidence,
  draft,
  stale,
  prepareRows,
  configHash,
} from "./form-service.js";

const ids = z.array(id).min(1).max(2000);
const setup = z.object({
  kind,
  url: z.union([formURL, z.literal("")]),
  title: z.string().max(500),
  account: z.string().max(300),
  structure: liveSchema.optional(),
});
const maps = z.array(mapping).max(180);
const operation = z.object({
  kind,
  memberId: id,
  action: z.enum(["generate", "validate", "approve", "prepare", "confirm"]),
  accountId: id.optional(),
  receipt: z.string().trim().max(500).optional(),
  version: z.int().nonnegative().optional(),
  replace: z.boolean().optional(),
  confirmed: z.boolean().optional(),
});
const records = z.record(safeKey, answer);
export async function recoverForms() {
  await db.Response.updateMany(
    { status: "PREPARING" },
    {
      $set: {
        status: "MANUAL_ACTION_REQUIRED",
        prep: {
          stage: "Controller restarted. Check the browser before retrying.",
        },
      },
    },
  );
}
export async function decorate(e, sets, ambassador) {
  const { Member, Response, FormMap, Schema, Session } = sets;
  const selected = {};
  for (const k of ["pre", "feedback"]) {
    const schema = Schema.find((s) => s.kind === k && s.approved);
    const latest = FormMap.find((x) => x.approved && x.kind === k);
    selected[k] = {
      schema,
      map:
        latest?.configHash === configHash(e, k) &&
        String(latest.schemaId) === schema?.id
          ? latest
          : null,
    };
  }
  const members = Member.map((m) => ({
    ...m.toObject(),
    missing: missingProfile(m, e, selected, ambassador),
  }));
  const responses = Response.map((x) => {
    const out = x.toObject(),
      k = x.kind;
    const s =
      x.snapshotId &&
      Session.find(
        (s) => String(s.verification?.snapshotId) === String(x.snapshotId),
      );
    if (
      x.draftVersion &&
      !x.confirmation &&
      (e.stale ||
        !e.approved ||
        x.mappingVersion !== selected[k]?.map?.version ||
        (x.snapshotId &&
          (!s ||
            s.verification.status !== "FINALIZED" ||
            s.status === "CANCELLED")))
    )
      out.status = "STALE";
    return out;
  });
  return { Member: members, Response: responses };
}
function missingProfile(m, e, selected, ambassador) {
  const missing = [];
  for (const [k, { schema, map }] of Object.entries(selected)) {
    if (!schema) continue;
    const maps = map?.fields || schema.fields.map((f) => suggest(f));
    let rows;
    try {
      rows = buildRows(schema.fields, maps, m, e, null, ambassador, k);
    } catch (err) {
      if (!err.public) throw err;
      missing.push("Review conditional questions in " + k);
      continue;
    }
    for (const row of rows)
      if (
        row.required &&
        row.error &&
        ["PROFILE", "AMBASSADOR"].includes(row.sourceType)
      )
        missing.push(row.question);
  }
  return [...new Set(missing)];
}
export function installForms(route, owned, changed, clientFor) {
  const member = (e, key) => owned(db.Member, e.id, key);
  const post = (url, fn, raw = false) =>
    route("post", "/:event/" + url, (r, res, e) => fn(e, r.body, r), raw);
  const get = (url, fn) =>
    route("get", "/:event/" + url, (r, res, e) => fn(e, r, res));
  post("defaults", async (e, b) => {
    const p = profile.parse(b);
    if (["name", "email", "phone", "consent"].some((x) => x in p))
      problem("Use participant-specific contact information.");
    e.defaults = p;
    await e.save();
    await stale({ eventId: e.id });
    return p;
  });
  get("roster", (e) => db.Member.find({ eventId: e.id }));
  get("roster/export", (e, r, res) =>
    db.Member.find({ eventId: e.id, archived: { $ne: true } }).then((list) => {
      const keys = r.query.template
        ? columns
        : z
            .array(safeKey)
            .max(100)
            .parse(String(r.query.columns || "name,email,college").split(","));
      res
        .attachment("participants.csv")
        .type("text/csv")
        .send(
          csv([
            keys,
            ...(r.query.template
              ? []
              : list.map((m) => keys.map((k) => m.profile?.[k] ?? ""))),
          ]),
        );
    }),
  );
  post(
    "roster/parse",
    (e, bytes, r) => spreadsheet(bytes, r.query.format),
    true,
  );
  post("roster/import", async (e, b) => {
    const input = z
      .object({
        keys: z.array(z.string().max(80)).max(100),
        rows: z
          .array(z.array(z.string().max(2000)).max(101))
          .min(1)
          .max(2000),
        selected: z.array(z.int().nonnegative()).max(2000).optional(),
      })
      .parse(b);
    const selected = {};
    for (const k of ["pre", "feedback"]) {
      const schema = await db.Schema.findOne({
        eventId: e.id,
        kind: k,
        approved: true,
      }).sort({ version: -1 });
      if (schema)
        selected[k] = {
          schema,
          map: await db.FormMap.findOne({
            eventId: e.id,
            kind: k,
            schemaId: schema.id,
            approved: true,
          }).sort({ version: -1 }),
        };
    }
    const list = preview(
      input.rows,
      input.keys,
      await db.Member.distinct("email", { eventId: e.id }),
      (p) => missingProfile({ profile: p }, e, selected),
    );
    if (!input.selected) return list;
    if (
      !input.selected.length ||
      input.selected.some((i) => !list[i] || list[i].errors.length)
    )
      problem(
        "Review selected rows again. Resolve duplicate or invalid records.",
      );
    for (const i of new Set(input.selected))
      await saveProfile(e, list[i].profile);
    return { count: new Set(input.selected).size };
  });
  post("roster", async (e, b) => {
    const { memberIds, changes, action } = z
      .object({
        memberIds: ids.optional(),
        changes: profile.default({}),
        action: z.enum(["save", "archive", "restore"]),
      })
      .parse(b);
    if (!memberIds && action === "save") return saveProfile(e, changes);
    if (
      !memberIds ||
      (memberIds.length > 1 &&
        ["email", "name", "consent", "phone"].some((k) => k in changes))
    )
      problem("Edit personal identifiers individually.");
    const all = await db.Member.find({
      _id: { $in: memberIds },
      eventId: e.id,
    });
    if (all.length !== memberIds.length)
      problem("Review selected participants.");
    for (const m of all) {
      if (action === "save") await saveProfile(e, changes, m);
      else {
        m.archived = action === "archive";
        m.consent = false;
        m.profile = { ...m.profile, consent: false };
        log(m, action);
        await m.save();
      }
      await stale({ eventId: e.id, participantId: m.participantId });
    }
    return { count: all.length };
  });
  get("roster/:key/evidence", async (e, r) => {
    const m = await member(e, r.params.key);
    const docs = await db.Snapshot.find({
      eventId: e.id,
      "response.participantId": m.participantId,
      "response.entryType": "PARTICIPANT",
    }).sort({ createdAt: -1 });
    return Promise.all(
      docs.map(async (x) => {
        const s = await db.Session.findOne({ eventId: e.id, _id: x.sessionId });
        const eligible = !!(await evidence(e, m, x.id, false).catch(
          () => null,
        ));
        return {
          id: x.id,
          title: s?.creativeDirection,
          account: s?.accountEmail,
          number: s?.responseNumber,
          version: x.version,
          at: x.finalizedAt,
          eligible,
          missing: s?.verification?.unresolved,
          artifacts: x.response.verified.map((a) => a.title),
        };
      }),
    );
  });
  post("roster/:key/evidence", async (e, b, r) => {
    const m = await member(e, r.params.key),
      key = id.nullable().parse(b.snapshotId);
    await evidence(e, m, key);
    m.snapshotId = key;
    log(m, key ? "Assigned verified work" : "Detached evidence");
    await m.save();
    await stale({
      eventId: e.id,
      participantId: m.participantId,
      kind: "feedback",
    });
  });
  post("form-config", async (e, b) => {
    const x = setup.parse(b),
      k = x.kind;
    return storeConfig(e, k, { ...x, version: e.liveForms?.[k]?.version || 0 });
  });
  post("form-inspect", async (e, b) => {
    const k = kind.parse(b.kind);
    const { structure } = await browserJob(e, k, b.accountId, clientFor, {
      action: "inspect",
    });
    const old = e.liveForms?.[k];
    return storeConfig(
      e,
      k,
      {
        structure,
        url: urlOf(e, k),
        title: structure.title,
        account: old?.account || "Selected Google account",
        version: old?.version || 0,
      },
      true,
    );
  });
  get("mapping/:kind", async (e, r) => {
    const k = kind.parse(r.params.kind),
      ctx = await configuration(e, k);
    const fields =
      ctx.latest?.schemaId?.toString() === ctx.schema.id
        ? ctx.latest.fields
        : ctx.suggestions;
    return {
      ...ctx,
      fields,
      ...compare(ctx.schema.fields, fields, ctx.config.structure, ctx.reqs),
    };
  });
  post("mapping", async (e, b) => {
    const x = z
      .object({
        kind,
        schemaId: id,
        baseVersion: z.int().nonnegative(),
        hash: z.string().length(64),
        fields: maps,
        approve: z.boolean(),
        validateOnly: z.boolean().optional(),
        reviewed: z.boolean().optional(),
        memberId: id.optional(),
      })
      .parse(b);
    const result = await saveMap(e, x.kind, x);
    if (x.validateOnly)
      result.rows = x.memberId
        ? (await prepareRows(e, x.kind, await member(e, x.memberId), x.fields))
            .rows
        : [];
    return result;
  });
  post("answers", async (e, b) => {
    const {
      kind: k,
      memberId,
      values,
      confirmed,
    } = z
      .object({
        kind,
        memberId: id,
        values: records,
        confirmed: z.boolean().optional(),
      })
      .parse(b);
    const m = await member(e, memberId);
    if (m.archived || !m.consent)
      problem("Confirm participant consent before recording answers.");
    const { schema } = await configuration(e, k);
    const next = { ...(m.provided?.[k] || {}) };
    for (const [key, v] of Object.entries(values)) {
      const f = schema.fields.find((x) => x.id === key);
      if (
        !f ||
        (f.required && v.state === "NOT_APPLICABLE") ||
        (v.state === "CONFIRMED" &&
          (!confirmed || v.value == null || v.value === ""))
      )
        problem("Check question, answer and participant confirmation.");
      next[key] = { ...v, at: new Date(), schemaId: schema.id };
    }
    m.provided = { ...m.provided, [k]: next };
    log(m, k + " answers updated");
    await m.save();
    await stale({ eventId: e.id, participantId: m.participantId, kind: k });
  });
  post("drafts", async (e, b) => {
    const x = operation.parse(b);
    return draft(e, x.kind, await member(e, x.memberId), x, {
      clientFor,
      changed,
    });
  });
  get("drafts/:key/:kind", async (e, r, res) => {
    const m = await member(e, r.params.key),
      k = kind.parse(r.params.kind);
    const filter = { eventId: e.id, participantId: m.participantId, kind: k };
    const response = await db.Response.findOne(filter);
    const version = r.query.version
      ? z.coerce.number().int().positive().parse(r.query.version)
      : response?.draftVersion;
    const record = version
      ? await db.Draft.findOne({ ...filter, version })
      : null;
    const history = await db.Draft.find(filter)
      .sort({ version: -1 })
      .select("version createdAt approvedAt");
    if (r.query.export && record) {
      res.attachment(
        "draft-" +
          k +
          "-v" +
          version +
          "." +
          (r.query.export === "text" ? "txt" : "json"),
      );
      if (r.query.export === "text")
        return res.type("text/plain").send(
          record.rows
            .filter((x) => !x.hidden)
            .map(
              (x) =>
                x.question +
                "\n" +
                (typeof x.value === "object"
                  ? JSON.stringify(x.value)
                  : (x.value ?? "—")),
            )
            .join("\n\n"),
        );
      return record;
    }
    return { record, history, response };
  });
}
