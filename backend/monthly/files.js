import { mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve, basename } from "node:path";
import { createHash } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import { parse } from "csv-parse/sync";
import { readSheet } from "read-excel-file/node";
import { z } from "zod";
import { line, id } from "./domain.js";
export function problem(message) {
  throw Object.assign(Error(message), { public: true });
}
const allowed = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "video/mp4",
  "video/webm",
];
export async function saveFile(eventId, bytes, name, doc = false) {
  id.parse(String(eventId));
  if (
    !Buffer.isBuffer(bytes) ||
    !bytes.length ||
    bytes.length > 24 * 1024 * 1024
  )
    problem("File exceeds the 24 MB limit or is empty.");
  const type = await fileTypeFromBuffer(bytes);
  if (
    !allowed.includes(type?.mime) ||
    (doc && !allowed.slice(0, 4).includes(type.mime))
  )
    problem("Unsupported file contents.");
  const hash = createHash("sha256").update(bytes).digest("hex");
  const dir = resolve(
    process.env.MONTHLY_STORAGE || ".local-monthly",
    String(eventId),
  );
  await mkdir(dir, { recursive: true });
  const path = resolve(dir, hash);
  try {
    await writeFile(path, bytes, { flag: "wx" });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  return {
    hash,
    mime: type.mime,
    name: basename(name || "upload")
      .replace(/[^\w. -]/g, "_")
      .slice(-120),
    size: bytes.length,
  };
}
export function bytesFor(eventId, file) {
  id.parse(String(eventId));
  z.string()
    .regex(/^[a-f0-9]{64}$/)
    .parse(file.hash);
  return readFile(
    resolve(
      process.env.MONTHLY_STORAGE || ".local-monthly",
      String(eventId),
      file.hash,
    ),
  );
}
let ocrChain = Promise.resolve();
async function recognize(bytes) {
  const task = ocrChain.then(async () => {
    const { createWorker } = await import("tesseract.js");
    const { default: lang } = await import("@tesseract.js-data/eng");
    const worker = await createWorker("eng", 1, {
      langPath: lang.langPath,
      cacheMethod: "none",
      gzip: lang.gzip,
    });
    try {
      const { data } = await worker.recognize(bytes);
      return {
        text: data.text.slice(0, 30000),
        confidence: data.confidence / 100,
        method: "ocr",
      };
    } finally {
      await worker.terminate();
    }
  });
  ocrChain = task.catch(() => {});
  return task;
}
export async function extract(bytes, mime) {
  if (mime !== "application/pdf")
    return [{ page: 1, ...(await recognize(bytes)) }];
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    useSystemFonts: true,
  });
  const doc = await task.promise;
  try {
    if (doc.numPages > 80) problem("Split documents longer than 80 pages.");
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const text = content.items
        .map((i) => (i.str || "") + (i.hasEOL ? "\n" : " "))
        .join("")
        .trim();
      if (text.length >= 40)
        pages.push({
          page: n,
          text: text.slice(0, 30000),
          confidence: 0.98,
          method: "text",
        });
      else {
        const { createCanvas } = await import("@napi-rs/canvas");
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: Math.min(
            3.5,
            4000 / Math.max(base.width, base.height),
            Math.sqrt(10000000 / (base.width * base.height)),
          ),
        });
        const canvas = createCanvas(
          Math.ceil(viewport.width),
          Math.ceil(viewport.height),
        );
        await page.render({
          canvas,
          canvasContext: canvas.getContext("2d"),
          viewport,
        }).promise;
        pages.push({
          page: n,
          ...(await recognize(canvas.toBuffer("image/png"))),
        });
      }
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
export const person = z
  .object({
    name: line,
    email: z.email().toLowerCase(),
    phone: z
      .string()
      .regex(/^(?:[+\d][\d ()-]{5,22})?$/)
      .optional(),
    consent: z
      .union([z.boolean(), z.enum(["true", "false", "yes", "no", ""])])
      .transform((v) => [true, "true", "yes"].includes(v))
      .default(false),
  })
  .catchall(z.union([z.string().max(500), z.number(), z.boolean()]));
export async function importPeople(bytes, format) {
  let rows;
  if (format === "json") rows = JSON.parse(bytes.toString());
  else if (format === "csv")
    rows = parse(bytes, {
      columns: true,
      bom: true,
      trim: true,
      skip_empty_lines: true,
    });
  else if (format === "xlsx") {
    const [head, ...rest] = await readSheet(bytes);
    if (!head || rest.length > 2000 || head.some((k) => typeof k !== "string"))
      problem("Check column headers and import up to 2,000 people.");
    rows = rest.map((row) =>
      Object.fromEntries(head.map((k, i) => [k, row[i] ?? ""])),
    );
  } else problem("Choose CSV, XLSX or JSON.");
  return z
    .array(person)
    .min(1)
    .max(2000)
    .refine(
      (a) => new Set(a.map((p) => p.email)).size === a.length,
      "Duplicate email in import",
    )
    .parse(rows);
}
