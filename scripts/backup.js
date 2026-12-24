import "dotenv/config";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import mongoose from "mongoose";
import { createBackupArchive } from "../backend/monthly/backup.js";

const eventId = process.argv[2] && /^[a-f0-9]{24}$/.test(process.argv[2])
  ? process.argv[2]
  : null;
const outFile = resolve(
  process.argv[3] ||
    (eventId
      ? `backup-event-${eventId.slice(-6)}.zip`
      : `backup-full-${new Date().toISOString().slice(0, 10)}.zip`),
);
const uri =
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/meet_automation";
try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 4000 });
  const { buffer, manifest } = await createBackupArchive({ eventId });
  await writeFile(outFile, buffer);
  console.log(
    JSON.stringify({ outFile, backupId: manifest.backupId, fileCount: manifest.fileCount, recordCounts: manifest.recordCounts }, null, 2),
  );
} catch (err) {
  console.error("Backup failed:", err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}
