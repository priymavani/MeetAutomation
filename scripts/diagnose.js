import "dotenv/config";
import mongoose from "mongoose";
import { getSystemHealth } from "../backend/monthly/ops.js";

const uri =
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/meet_automation";
try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 4000 });
  const health = await getSystemHealth();
  console.log(JSON.stringify(health, null, 2));
  process.exitCode = health.status === "HEALTHY" ? 0 : 1;
} catch (err) {
  console.error("Diagnostic failed:", err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect().catch(() => {});
}
