import { z } from "zod";
import mongoose from "mongoose";
import { parse } from "csv-parse/sync";
import { readSheet } from "read-excel-file/node";
import { unzipSync } from "fflate";
import { Member, Person, Entry, Response } from "./models.js";
import { problem } from "./files.js";
export const columns = [
  "name",
  "email",
  "phone",
  "college",
  "department",
  "year",
  "ambassadorName",
  "ambassadorEmail",
  "gid",
  "campus",
  "city",
  "state",
  "consent",
];
export const safeKey = z
  .string()
  .regex(/^[\p{L}_][\p{L}\p{N}_ -]{0,79}$/u)
  .refine(
    (k) =>
      !(k in Object.prototype) &&
      !k.startsWith("_") &&
      !["prototype", "schema", "model", "save"].includes(k),
  );
const scalar = z.union([z.string().max(2000), z.boolean(), z.number()]);
export const profile = z
  .record(safeKey, scalar)
  .refine((x) => Object.keys(x).length <= 100);
export function suggestKey(label) {
  const k = label.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (/ambassador|^gsa/.test(k))
    return /email/.test(k)
      ? "ambassadorEmail"
      : /id/.test(k)
        ? "gid"
        : "ambassadorName";
  if (/email/.test(k)) return "email";
  if (/college|university|institute/.test(k)) return "college";
  if (/phone|mobile|contactnumber/.test(k)) return "phone";
  if (/department|branch/.test(k)) return "department";
  if (/year/.test(k)) return "year";
  if (/^(?:student|participant|full|your|registered)?name$/.test(k))
    return "name";
  return (
    columns.find((x) => x.toLowerCase() === k) ||
    label
      .replace(/[^\p{L}\p{N} _-]/gu, "")
      .trim()
      .slice(0, 80)
  );
}
export function normalize(input) {
  const p = Object.fromEntries(
    Object.entries(profile.parse(input)).map(([k, v]) => [k, String(v).trim()]),
  );
  for (const key of ["email", "ambassadorEmail"])
    if (p[key]) p[key] = p[key].toLowerCase();
  if ("consent" in p) p.consent = /^(true|yes|1)$/i.test(p.consent);
  return p;
}
export function issues(p) {
  const out = [];
  for (const k of ["email", "ambassadorEmail"])
    if (p[k] && !z.email().safeParse(p[k]).success) out.push("Invalid " + k);
  if (
    p.phone &&
    (!/^\+?[\d ()-]+$/.test(p.phone) ||
      !/^\d{7,15}$/.test(p.phone.replace(/\D/g, "")))
  )
    out.push("Invalid mobile number");
  if (!Object.keys(p).some((k) => k !== "consent" && p[k]))
    out.push("Empty profile");
  return out;
}
export function csv(matrix) {
  return (
    "\ufeff" +
    matrix
      .map((row) =>
        row
          .map((v) => {
            let t = String(v ?? "");
            if (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(t)) t = "'" + t;
            return '"' + t.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n")
  );
}
export async function spreadsheet(bytes, format) {
  if (
    !Buffer.isBuffer(bytes) ||
    !bytes.length ||
    bytes.length > 2 * 1024 * 1024
  )
    problem("Choose a file up to 2 MB.");
  let table;
  try {
    if (format === "xlsx") {
      let total = 0,
        count = 0;
      // Inspect central directory before decompression. Refuse macros and oversized archives.
      unzipSync(bytes, {
        filter: (f) => {
          total += f.originalSize;
          if (
            ++count > 256 ||
            total > 12 * 1024 * 1024 ||
            /vbaProject|externalLinks|embeddings|(?:^|\/)\.\.\//i.test(f.name)
          )
            throw Error();
          return false;
        },
      });
      if (!count) throw Error();
      table = await readSheet(bytes);
    } else if (["csv", "paste"].includes(format)) {
      const text = new TextDecoder("utf8", { fatal: true }).decode(bytes);
      if (text.includes("\0")) throw Error();
      table = parse(text, {
        delimiter: format === "paste" && text.includes("\t") ? "\t" : ",",
        trim: true,
        skip_empty_lines: true,
        max_record_size: 65536,
        relax_column_count: true,
      });
    } else if (format === "json") {
      const data = z
        .array(profile)
        .max(2000)
        .parse(JSON.parse(bytes.toString()));
      const keys = [...new Set(data.flatMap((x) => Object.keys(x)))];
      table = [keys, ...data.map((row) => keys.map((k) => row[k]))];
    } else throw Error();
  } catch {
    problem(
      "Unreadable or unsafe spreadsheet. Check the format, headers and file limits.",
    );
  }
  const [head, ...rest] = table;
  if (
    !head?.length ||
    head.length > 100 ||
    !rest.length ||
    rest.length > 2000 ||
    head.some((x) => typeof x !== "string" || !x.trim() || x.length > 120)
  )
    problem("Use a header row, up to 100 columns and 1–2,000 records.");
  const rows = rest.map((row) =>
    row.map((v) =>
      v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").trim(),
    ),
  );
  return { headers: head, keys: head.map(suggestKey), rows };
}
export function preview(rows, keys, existing, missing = () => []) {
  const names = keys.filter(Boolean);
  if (
    !names.length ||
    new Set(names).size !== names.length ||
    names.some((k) => !safeKey.safeParse(k).success)
  )
    problem("Choose distinct safe column names or clear a column to skip.");
  const seen = new Set(existing.filter(Boolean));
  return rows.map((row, index) => {
    const parsed = profile.safeParse(
      Object.fromEntries(
        keys.flatMap((k, i) => (k ? [[k, row[i] ?? ""]] : [])),
      ),
    );
    if (!parsed.success || row.length > keys.length)
      return {
        index,
        errors: ["Check column count or value length."],
        missing: [],
      };
    const p = normalize(parsed.data),
      errors = issues(p);
    if (p.email && seen.has(p.email)) errors.push("Duplicate email");
    if (p.email) seen.add(p.email);
    return { index, profile: p, missing: missing(p), errors };
  });
}
export function log(m, action) {
  m.activity.push({ action, at: new Date() });
}
async function identity(email) {
  if (!email) return new mongoose.Types.ObjectId();
  return (
    await Person.findOneAndUpdate(
      { email },
      { $setOnInsert: { email } },
      { upsert: true, returnDocument: "after" },
    )
  )._id;
}
export async function saveProfile(e, changes, m) {
  const p = normalize({ ...m?.profile, ...changes }),
    errors = issues(p);
  if (errors.length) problem(errors.join(", "));
  if (
    p.email &&
    (await Member.exists({
      eventId: e.id,
      email: p.email,
      ...(m ? { _id: { $ne: m.id } } : {}),
    }))
  )
    problem("Email already registered. Edit the existing profile.");
  if (!m)
    m = new Member({ eventId: e.id, participantId: await identity(p.email) });
  else if ((m.email || "") !== (p.email || "")) {
    const where = { eventId: e.id, participantId: m.participantId };
    if (
      m.snapshotId ||
      (await Entry.exists(where)) ||
      (await Response.exists(where))
    )
      problem(
        "This identity has linked evidence or drafts. Archive it and create a separate participant.",
      );
    m.participantId = await identity(p.email);
    m.provided = {};
    p.consent = false;
  }
  log(m, m.isNew ? "Registered" : "Profile updated");
  m.set({
    email: p.email || "",
    name: p.name || "",
    consent: !!p.consent,
    profile: p,
  });
  return m.save();
}
