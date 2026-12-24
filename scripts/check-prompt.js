import "dotenv/config";
import { compose } from "../backend/monthly/prompt-generator.js";
import { sampleContext } from "../tests/prompt-fixture.js";
const r = await compose(sampleContext(), "AI");
console.log(
  r.title,
  r.coverage.map((x) => x.status),
  r.errors,
);
if (r.errors.length) process.exitCode = 1;
