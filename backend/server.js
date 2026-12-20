import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { controller } from "./controller.js";
try {
  await mongoose.connect(
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/meet_automation",
    { serverSelectionTimeoutMS: 4000 },
  );
  const port = Number(process.env.PORT || 4100);
  const file = new URL("../.local-pairing", import.meta.url);
  try {
    await writeFile(file, randomBytes(32).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  const token = await readFile(file, "utf8");
  if (!/^[a-f0-9]{64}$/.test(token)) throw Error("Invalid key");
  const service = await controller(port, undefined, token);
  service.server.listen(port, "127.0.0.1", () =>
    console.log("Controller listening on 127.0.0.1", port),
  );
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, async () => {
      await service.close();
      await mongoose.disconnect();
    });
} catch {
  console.error("Startup failed. Check MongoDB availability and indexes.");
  process.exit(1);
}
