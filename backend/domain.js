import { z } from "zod";
export const names = ["Chrome", "Edge", "Opera", "Brave"];
export const login = [
  "UNKNOWN",
  "LOGGED_IN",
  "LOGIN_REQUIRED",
  "VERIFICATION_REQUIRED",
  "BROWSER_OFFLINE",
];
export const pending = [
  "QUEUED",
  "CHECKING_ACCOUNT",
  "VERIFY_IDENTITY",
  "OPENING_MEETING",
  "READY_FOR_CONFIRMATION",
  "WAITING_FOR_ADMISSION",
  "IN_CALL_UNVERIFIED",
];
export const states = [
  ...pending,
  "JOINED",
  "LOGIN_REQUIRED",
  "FAILED",
  "TIMEOUT",
  "CALL_DETECTED",
  "CANCELLED",
  "DISCONNECTED",
];
export const url = z
  .string()
  .regex(/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/)
  .transform((s) => s.slice(0, 36));
export const id = z.string().regex(/^[a-f0-9]{24}$/);
export const label = z
  .string()
  .trim()
  .min(1)
  .max(70)
  .regex(/^[^\x00-\x1f]+$/);
export const account = z.strictObject({
  browserId: id,
  email: z.email().max(254).toLowerCase(),
  displayName: label,
  isActive: z.boolean(),
});
export const limits = {
  timeout: z.int().min(5).max(86400),
  concurrency: z.int().min(1).max(30),
};
export function transition(from, to) {
  return (
    {
      CHECKING_ACCOUNT: [
        "VERIFY_IDENTITY",
        "OPENING_MEETING",
        "LOGIN_REQUIRED",
        "FAILED",
      ],
      VERIFY_IDENTITY: ["OPENING_MEETING", "LOGIN_REQUIRED", "FAILED"],
      OPENING_MEETING: ["READY_FOR_CONFIRMATION", "LOGIN_REQUIRED", "FAILED"],
      READY_FOR_CONFIRMATION: [
        "IN_CALL_UNVERIFIED",
        "WAITING_FOR_ADMISSION",
        "JOINED",
        "FAILED",
        "LOGIN_REQUIRED",
      ],
      WAITING_FOR_ADMISSION: ["JOINED", "FAILED", "IN_CALL_UNVERIFIED"],
      IN_CALL_UNVERIFIED: ["JOINED", "FAILED", "LOGIN_REQUIRED"],
      JOINED: ["DISCONNECTED"],
    }[from]?.includes(to) === true
  );
}
export const expired = (m, now = Date.now()) =>
  +m.startedAt + m.timeout * 1000 <= now;
export const duplicate = (rows, code) =>
  rows.some((m) => m.status === "RUNNING" && m.meetingCode === code);
export function report(rows) {
  return rows.map(
    ({ email, browser, profile, status, joinedAt, leftAt, errorMessage }) => ({
      email,
      browser,
      profile,
      status,
      joinedAt: joinedAt?.toISOString() || "",
      leftAt: leftAt?.toISOString() || "",
      errorMessage: errorMessage || "",
      manualActionRequired: !joinedAt,
    }),
  );
}
export function csv(rows) {
  const escape = (v) =>
    '"' +
    String(v)
      .replace(/^\s*[=+\-@]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  return [Object.keys(rows[0]), ...rows.map(Object.values)]
    .map((row) => row.map(escape).join(","))
    .join("\r\n");
}
