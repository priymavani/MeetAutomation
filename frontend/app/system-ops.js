"use client";
import { useState, useCallback, useEffect } from "react";
import { request, notify } from "./state";
import { Badge, when } from "./ui";

const fmtBytes = (n) =>
  !n
    ? "0 B"
    : n >= 1048576
      ? (n / 1048576).toFixed(2) + " MB"
      : n >= 1024
        ? Math.ceil(n / 1024) + " KB"
        : n + " B";

export default function SystemOps() {
  const [health, setHealth] = useState(null);
  const [storage, setStorage] = useState(null);
  const [integrity, setIntegrity] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const loadHealth = useCallback(async () => {
    const h = await (await request("/system/health")).json();
    setHealth(h);
    setError("");
  }, []);

  useEffect(() => {
    loadHealth().catch((e) => setError(e.message));
  }, [loadHealth]);

  async function inspect(kind) {
    setBusy(kind);
    setError("");
    try {
      const data = await (await request("/system/" + kind)).json();
      if (kind === "storage") setStorage(data);
      if (kind === "integrity") setIntegrity(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function download(path, method, filename) {
    setBusy(filename);
    setError("");
    try {
      const blob = await (
        await request(path, method, method === "POST" ? {} : undefined)
      ).blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      notify("Downloaded " + filename);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="glass stack systemOps">
      <div className="row">
        <h2 className="grow">System health, storage & backups</h2>
        {health && <Badge value={health.status} />}
        <button onClick={() => loadHealth().catch((e) => setError(e.message))}>
          Refresh health
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {health && (
        <div className="captureMetaGrid">
          <div>
            <sub>App / Extension</sub>
            <p>
              v{health.version} / v{health.extensionVersion}
            </p>
          </div>
          <div>
            <sub>MongoDB</sub>
            <p>
              {health.mongodb.connected ? "Connected" : "Disconnected"} ·{" "}
              {health.mongodb.name}
            </p>
          </div>
          <div>
            <sub>Connected browsers</sub>
            <p>
              {health.browsers.online}/{health.browsers.total} online ·{" "}
              {health.browsers.accounts} accounts
            </p>
          </div>
          <div>
            <sub>AI provider</sub>
            <p>
              {health.aiProvider.configured ? "Configured" : "Not configured"} ·{" "}
              {health.aiProvider.model}
              {health.aiProvider.rateLimited > 0
                ? ` · ${health.aiProvider.rateLimited} rate limit(s)`
                : ""}
            </p>
          </div>
          <div>
            <sub>Local storage</sub>
            <p>
              {fmtBytes(health.storage.totalBytes)} ·{" "}
              {health.storage.fileCount} file(s)
            </p>
          </div>
          <div>
            <sub>Failed operations</sub>
            <p>
              {health.failedOperations.sessions} sessions ·{" "}
              {health.failedOperations.meetingParticipants} meeting rows
            </p>
          </div>
        </div>
      )}
      {health?.aiProvider?.lastError && (
        <p className="warn">
          Last AI error ({when(health.aiProvider.lastErrorAt)}):{" "}
          {health.aiProvider.lastError}
        </p>
      )}
      <div className="row">
        <button disabled={!!busy} onClick={() => inspect("storage")}>
          {busy === "storage" ? "Scanning…" : "Inspect storage"}
        </button>
        <button disabled={!!busy} onClick={() => inspect("integrity")}>
          {busy === "integrity" ? "Checking…" : "Run integrity check"}
        </button>
        <button
          className="primary"
          disabled={!!busy}
          onClick={() =>
            download("/system/backup", "POST", "meetautomation-full-backup.zip")
          }
        >
          {busy === "meetautomation-full-backup.zip"
            ? "Creating backup…"
            : "Download full backup"}
        </button>
        <button
          disabled={!!busy}
          onClick={() =>
            download(
              "/system/diagnostics",
              "GET",
              "meetautomation-diagnostics.json",
            )
          }
        >
          Export redacted diagnostics
        </button>
      </div>
      {storage && (
        <details open>
          <summary>
            Storage breakdown · {fmtBytes(storage.totalBytes)} (
            {storage.fileCount} files)
          </summary>
          <p>
            Referenced: {storage.referencedCount} · Missing:{" "}
            {storage.missingFiles.length} · Unreferenced:{" "}
            {storage.unreferencedFiles.length} (
            {fmtBytes(storage.cleanupSafePreview.reclaimableBytes)})
          </p>
          <sub>{storage.cleanupSafePreview.note}</sub>
          {Object.entries(storage.byCategory).map(([k, v]) => (
            <p key={k}>
              {k}: {fmtBytes(v)}
            </p>
          ))}
        </details>
      )}
      {integrity && (
        <details open>
          <summary>
            Database integrity · {integrity.ok ? "OK" : "Issues found"}
          </summary>
          <p>
            {integrity.counts.events} events · {integrity.counts.participants ?? integrity.counts.members} memberships ·{" "}
            {integrity.counts.sessions} sessions · {integrity.counts.captures}{" "}
            captures · {integrity.counts.artifacts} artifacts ·{" "}
            {integrity.counts.snapshots} snapshots
          </p>
          {integrity.issues.length === 0 ? (
            <p>No integrity issues detected.</p>
          ) : (
            integrity.issues.map((iss, i) => (
              <p key={i} className="warn">
                [{iss.severity}] {iss.collection}: {iss.message} ({iss.count})
              </p>
            ))
          )}
        </details>
      )}
      <p>
        <sub>
          Full backups omit API keys, .env values, pairing secrets and cookies.
          Store backups privately because they contain event and participant
          records.
        </sub>
      </p>
    </section>
  );
}
