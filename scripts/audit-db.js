import "dotenv/config";
import mongoose from "mongoose";
import { auditDatabaseIntegrity, auditStorage } from "../backend/monthly/ops.js";

const uri =
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/meet_automation";
try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 4000 });
  const [integrity, storage] = await Promise.all([
    auditDatabaseIntegrity(),
    auditStorage(),
  ]);
  console.log(JSON.stringify({ integrity, storage }, null, 2));
  if (!integrity.ok || storage.missingFiles.length) process.exitCode = 1;
} catch (err) {
  console.error("Audit failed:", err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}
