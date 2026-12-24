import "dotenv/config";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { analyze, model } from "../backend/monthly/ai.js";
import { saveFile } from "../backend/monthly/files.js";
const event = {
  id: "a".repeat(24),
  name: "Story lab",
  instructions:
    "Create a story title and original illustration in Sketch. Judges select by creativity.",
};
process.env.MONTHLY_STORAGE = await mkdtemp(join(tmpdir(), "synthetic-event-"));
const canvas = createCanvas(740, 120),
  ctx = canvas.getContext("2d");
ctx.fillStyle = "white";
ctx.fillRect(0, 0, 740, 120);
ctx.fillStyle = "black";
ctx.font = "32px Arial";
ctx.fillText("Use the tool PaperCanvas for lettering", 10, 80);
const file = await saveFile(
  event.id,
  canvas.toBuffer("image/png"),
  "test.png",
  true,
);
const docs = ["theme", "pre", "feedback", "nomination"].map((role, i) => ({
  id: String(i + 1).repeat(24),
  role,
  file: i ? {} : file,
  pages: [
    {
      page: 1,
      text: [
        event.instructions,
        "Full name *",
        "Story title *\nUpload your illustration *\nRate the event from 1 to 5 *",
        "Ambassador GID *",
      ][i],
    },
  ],
}));
for (const images of [false, true]) {
  process.env.MONTHLY_AI_VISION = String(images);
  try {
    const { requirements: r, forms: f } = await analyze(
      event,
      docs,
      undefined,
      images,
    );
    console.log(model(), {
      images,
      tools: r.tools,
      artifacts: r.artifacts.length,
      questions: Object.values(f).map((a) => a.length),
    });
    if (
      !r.artifacts.length ||
      !f.feedback.length ||
      (images && !r.tools.join().includes("PaperCanvas"))
    )
      process.exitCode = 1;
  } catch (e) {
    console.log(
      e.public
        ? e.message
        : e.issues?.slice(0, 3).map((x) => [x.path, x.code]) || e.name,
    );
    process.exitCode = 1;
  }
}
