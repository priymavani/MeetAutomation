const MAX_LOGS = 250;
const entries = [];

const secretPattern =
  /(?:api[_-]?key|token|secret|password|authorization|cookie|pairing|bearer\s+[A-Za-z0-9._-]+|AIza[0-9A-Za-z\-_]{12,})/i;

export function redactValue(value, key = "") {
  if (key && secretPattern.test(key)) return "[redacted]";
  if (value == null) return value;
  if (typeof value === "string") {
    return value
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
      .replace(/AIza[0-9A-Za-z\-_]{12,}/g, "[redacted-key]")
      .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]")
      .replace(/\b[a-f0-9]{64}\b/gi, "[hash]")
      .slice(0, 400);
  }
  if (Array.isArray(value)) return value.slice(0, 20).map((x) => redactValue(x));
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 25)) {
      out[k] = redactValue(v, k);
    }
    return out;
  }
  return value;
}

export function logEvent({
  module = "system",
  severity = "info",
  operationId = "",
  code = "",
  message = "",
  context = {},
}) {
  const row = {
    timestamp: new Date().toISOString(),
    module: String(module).slice(0, 60),
    severity: ["debug", "info", "warn", "error"].includes(severity)
      ? severity
      : "info",
    operationId: String(operationId || "").slice(0, 80),
    code: String(code || "").slice(0, 60),
    message: redactValue(String(message || "")),
    context: redactValue(context || {}),
  };
  entries.push(row);
  if (entries.length > MAX_LOGS) entries.shift();
  return row;
}

export function getLogs({ limit = 100, severity = "" } = {}) {
  const filtered = severity
    ? entries.filter((e) => e.severity === severity)
    : entries;
  return filtered.slice(-Math.max(1, Math.min(MAX_LOGS, limit))).reverse();
}

export function exportDiagnostics(extra = {}) {
  return {
    exportedAt: new Date().toISOString(),
    redacted: true,
    ...redactValue(extra),
    logs: getLogs({ limit: MAX_LOGS }),
  };
}
