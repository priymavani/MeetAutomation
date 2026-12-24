"use client";
import { useState, useEffect, useCallback } from "react";
import { ArrowRight, Download } from "lucide-react";
import { request, notify } from "./state";
import { Badge, when } from "./ui";

export default function EventGuide({ eventId, data, view }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await (
      await request("/monthly/" + eventId + "/workflow-status")
    ).json();
    setStatus(res);
    setError("");
  }, [eventId]);

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load, data]);

  async function downloadBackup() {
    setBusy(true);
    setError("");
    try {
      const blob = await (
        await request("/monthly/" + eventId + "/backup", "POST", {})
      ).blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `meetautomation-event-${eventId.slice(-6)}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      notify("Event backup downloaded");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p role="alert">{error}</p>;
  if (!status) return null;

  const next = status.continueAction;
  return (
    <section className="glass eventGuide stack">
      <div className="row">
        <div className="grow">
          <h2>Event workflow guide</h2>
          <p>
            {status.completedStages} of {status.totalStages} stages completed ·{" "}
            {next.reason}
          </p>
        </div>
        <button className="primary" onClick={() => view(next.tab)}>
          Continue Event <ArrowRight />
        </button>
        <button disabled={busy} onClick={downloadBackup}>
          <Download />
          {busy ? "Packing…" : "Backup event"}
        </button>
      </div>
      <progress
        aria-label="Workflow completion"
        value={status.completedStages}
        max={status.totalStages}
      />
      {status.invalidations?.length > 0 && (
        <div className="stack">
          {status.invalidations.map((inv, i) => (
            <p key={i} className="warn">
              {inv.from} changed → check {inv.affects.join(", ")}: {inv.reason}
            </p>
          ))}
        </div>
      )}
      <div className="guideGrid">
        {status.stages.map((st) => (
          <div key={st.number} className="guideCard">
            <div className="row">
              <b className="grow">
                {st.number}. {st.title}
              </b>
              <Badge value={st.status} />
            </div>
            <progress
              aria-label={st.title + " progress"}
              value={st.completed}
              max={st.total}
            />
            <sub>
              {st.completed}/{st.total} checks · Updated {when(st.updatedAt)}
            </sub>
            {st.blockers.map((b, i) => (
              <p key={i} className="warn">
                {b}
              </p>
            ))}
            {!st.blockers.length &&
              st.warnings.map((w, i) => <sub key={i}>{w}</sub>)}
            <button onClick={() => view(st.tab)}>{st.actionLabel}</button>
          </div>
        ))}
      </div>
    </section>
  );
}
