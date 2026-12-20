import { z } from "zod";
import { Meeting, Participant } from "./models.js";
import { id, pending } from "./domain.js";
const selection = z.strictObject({
  includeOlder: z.boolean().default(false),
  rows: z
    .array(z.strictObject({ id, attempt: z.int().positive() }))
    .min(1)
    .max(200),
});
const replies = z
  .array(
    z.strictObject({
      key: id,
      result: z.enum([
        "closed",
        "untracked",
        "ambiguous",
        "changed",
        "unavailable",
        "busy",
        "unconfirmed",
      ]),
    }),
  )
  .max(200);
export async function closeSelected(r, clients, assert) {
  const { rows, includeOlder } = selection.parse(r.body);
  const meeting = await Meeting.findById(id.parse(r.params.id));
  assert(meeting, "Meeting not found");
  const allowLookup =
    includeOlder &&
    !(await Meeting.exists({
      meetingCode: meeting.meetingCode,
      startedAt: { $gt: meeting.startedAt },
    }));
  const participants = await Participant.find({
    meetingId: meeting.id,
    _id: { $in: rows.map((p) => p.id) },
  });
  assert(participants.length === rows.length, "Invalid or duplicate selection");
  const outcomes = {};
  const groups = new Map();
  for (const p of participants) {
    if (
      p.attemptCount !== rows.find((row) => row.id === p.id).attempt ||
      p.tabClosedAt ||
      [
        "QUEUED",
        "CHECKING_ACCOUNT",
        "VERIFY_IDENTITY",
        "OPENING_MEETING",
        "DISCONNECTED",
      ].includes(p.status)
    ) {
      outcomes[p.id] = "stale";
      continue;
    }
    const client = clients.get(String(p.browserId));
    if (!client) {
      outcomes[p.id] = "offline";
      continue;
    }
    if (!groups.has(client)) groups.set(client, []);
    groups.get(client).push(p);
  }
  await Promise.all(
    [...groups].map(async ([client, group]) => {
      const jobs = group.map((p) => ({
        key: p.id,
        attempt: p.attemptCount,
        email: p.email,
        meeting: meeting.id,
        url: meeting.meetingUrl,
        lookup: allowLookup && ["TIMEOUT", "CANCELLED"].includes(p.status),
      }));
      const result = replies.safeParse(
        await client
          .timeout(5500)
          .emitWithAck("closeTabs", jobs)
          .catch(() => null),
      );
      for (const p of group) {
        const code = result.success
          ? result.data.find((a) => a.key === p.id)?.result
          : null;
        outcomes[p.id] = code || "unconfirmed";
        if (code !== "closed") continue;
        p.tabClosedAt = new Date();
        p.recheckAt = null;
        p.recheckNote = "";
        if (p.status === "JOINED") {
          p.status = "DISCONNECTED";
          p.leftAt = p.tabClosedAt;
        } else if (pending.includes(p.status)) {
          p.status = "CANCELLED";
          p.errorMessage = "Tab closed from dashboard";
        }
        await p.save();
      }
    }),
  );
  return outcomes;
}
