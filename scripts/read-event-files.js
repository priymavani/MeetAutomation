import { readFile } from "node:fs/promises";
import { extract } from "../backend/monthly/files.js";
for (const name of process.argv.slice(2)) {
  const pages = await extract(await readFile(name), "application/pdf");
  console.log(
    name,
    pages.map((p) => [p.page, p.method, p.text.slice(0, 120)]),
  );
}
