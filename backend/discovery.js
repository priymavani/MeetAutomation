import { z } from "zod";
import { Account, Participant } from "./models.js";
import { label, pending } from "./domain.js";
const email = z.email().max(254).toLowerCase();
const response = z.strictObject({
  identities: z.array(z.strictObject({ email, displayName: label })).max(200),
  signedOut: z.array(email).max(200),
});
export function discovery(clients, serial, changed) {
  const scans = new Map(),
    summary = new Map();
  async function start(id) {
    const socket = clients.get(id);
    if (!socket || scans.has(id)) return;
    if (!socket.data.discovery) {
      summary.set(id, { status: "Reload extension" });
      return;
    }
    const known = await Account.find({ browserId: id }).lean();
    const run = { socket, known };
    scans.set(id, run);
    summary.set(id, { status: "Checking" });
    changed();
    socket.timeout(45000).emit(
      "discover",
      known.map((a) => a.email),
      (err, data) => {
        serial(async () => {
          if (scans.get(id) !== run || clients.get(id) !== socket) return;
          scans.delete(id);
          const parsed = response.safeParse(err ? null : data);
          const { identities, signedOut } = parsed.success
            ? parsed.data
            : { identities: [], signedOut: [] };
          const found = new Map(identities.map((a) => [a.email, a]));
          const busy = new Set(
            (
              await Participant.distinct("accountId", {
                browserId: id,
                status: { $in: pending },
              })
            ).map(String),
          );
          const now = new Date();
          let added = 0,
            uncertain = 0,
            skipped = 0,
            verified = 0;
          for (const a of known) {
            const match = found.delete(a.email);
            if (busy.has(String(a._id))) {
              skipped++;
              continue;
            }
            const loginStatus = match
              ? "LOGGED_IN"
              : signedOut.includes(a.email)
                ? "LOGIN_REQUIRED"
                : "VERIFICATION_REQUIRED";
            const update = { loginStatus };
            if (loginStatus !== "VERIFICATION_REQUIRED")
              update.lastVerifiedAt = now;
            const result = await Account.updateOne(
              {
                _id: a._id,
                browserId: id,
                email: a.email,
                updatedAt: a.updatedAt,
              },
              update,
            );
            if (!result.matchedCount) skipped++;
            else if (match) verified++;
            else uncertain++;
          }
          for (const identity of found.values()) {
            const r = await Account.updateOne(
              { browserId: id, email: identity.email },
              {
                $setOnInsert: {
                  ...identity,
                  browserId: id,
                  isActive: true,
                  loginStatus: "LOGGED_IN",
                  lastVerifiedAt: now,
                  createdAt: now,
                  updatedAt: now,
                },
              },
              { upsert: true, runValidators: true, timestamps: false },
            );
            added += r.upsertedCount;
          }
          summary.set(id, {
            status:
              !parsed.success || (!identities.length && !signedOut.length)
                ? "Could not verify"
                : "Checked",
            verified: verified + added,
            added,
            uncertain,
            skipped,
            at: now,
          });
          changed();
        }).catch(() => {
          summary.set(id, { status: "Check failed" });
          changed();
        });
      },
    );
  }
  return {
    start,
    summary,
    disconnect(id) {
      scans.delete(id);
      summary.delete(id);
    },
  };
}
