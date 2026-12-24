"use client";
import { useState, useEffect, useCallback } from "react";
import {
  FileText,
  Music,
  Image as Picture,
  Link2,
  Film,
  CheckCircle2,
} from "lucide-react";
import { Badge, human, when } from "./ui";
import { request, run } from "./state";
import { uploadManualFile } from "./capture";

function FilePreview({ path, file }) {
  const [url, set] = useState("");
  useEffect(() => {
    let active = true,
      obj;
    request(path)
      .then((res) => res.blob())
      .then((blob) => {
        if (active) {
          obj = URL.createObjectURL(blob);
          set(obj);
        }
      })
      .catch(() => {
        if (active) set("error");
      });
    return () => {
      active = false;
      if (obj) URL.revokeObjectURL(obj);
    };
  }, [path]);
  if (!url || url === "error")
    return (
      <p>{url ? "File unavailable. Recheck integrity." : "Loading preview…"}</p>
    );
  return (
    <div>
      {file.mime.startsWith("image/") ? (
        <img src={url} alt={file.name} />
      ) : file.mime.startsWith("audio/") ? (
        <audio controls src={url} />
      ) : file.mime.startsWith("video/") ? (
        <video controls src={url} />
      ) : null}
      <a href={url} download={file.name}>
        Download {file.name}
      </a>
    </div>
  );
}
function Evidence({ row, record, path }) {
  const { value, source, meta = {} } = row;
  if (!value) return null;
  const f = value.file;
  return (
    <div className="proof">
      {value.text && <pre>{value.text}</pre>}
      {value.url && (
        <>
          <p>
            {meta.category && row.technical === "VALID" ? (
              <a href={value.url} rel="noreferrer" target="_blank">
                {value.url}
              </a>
            ) : (
              value.url
            )}
          </p>
          <sub>
            {human(meta.category || "INVALID")} · Source{" "}
            {meta.observed ? "observed" : "unconfirmed"} · Access{" "}
            {human(meta.access || "UNKNOWN")}
          </sub>
        </>
      )}
      {f && (
        <>
          <p>
            {f.name} · {f.size.toLocaleString()} bytes · {f.mime}
            {meta.width ? " · " + meta.width + " × " + meta.height : ""}
            {meta.duration ? " · " + meta.duration.toFixed(2) + " s" : ""}
          </p>
          {row.technical === "VALID" && (
            <FilePreview
              key={f.hash}
              path={path + "/file/" + record + "/" + f.hash}
              file={f}
            />
          )}
        </>
      )}
      {source && (
        <sub>
          {human(source.method || "Manual")}{" "}
          {source.captureVersion ? " · Capture v" + source.captureVersion : ""}{" "}
          {source.messageIds?.join(", ")}
        </sub>
      )}
    </div>
  );
}
function ReviewRow({ row, busy, perform, path, record, edit }) {
  const [note, set] = useState(""),
    [value, write] = useState("");
  const Icon =
    { IMAGE: Picture, AUDIO: Music, VIDEO: Film }[row.type] ||
    (row.type.endsWith("LINK") ? Link2 : FileText);
  const target = {
    requirementId: row.requirementId,
    artifactId: row.artifactId,
    fingerprint: row.fingerprint,
  };
  const file = [
    "IMAGE",
    "VIDEO",
    "AUDIO",
    "PDF",
    "DOCUMENT",
    "PRESENTATION",
    "FILE",
  ].includes(row.type);
  const link = row.type.endsWith("LINK");
  return (
    <details className="glass checkRow">
      <summary>
        <span className="row">
          <Icon />
          <b className="grow">
            {row.title}
            {row.required ? "" : " · Optional"}
          </b>
          <Badge value={row.status} />
        </span>
      </summary>
      <sub>
        Technical check · {human(row.technical)} · Ownership ·{" "}
        {human(row.ownership || "Unconfirmed")} · {when(row.checkedAt)}
      </sub>
      <Evidence {...{ row, path, record }} />
      {row.failed.map((x) => (
        <p className="issue" key={x}>
          {x}
        </p>
      ))}
      {row.warnings.map((x) => (
        <p className="warn" key={x}>
          {x}
        </p>
      ))}
      {!!row.passed.length && (
        <details>
          <summary>{row.passed.length} checks passed</summary>
          {row.passed.map((x) => (
            <p key={x}>✓ {x}</p>
          ))}
        </details>
      )}
      {row.candidates?.map((c) => (
        <details key={c.index}>
          <summary>
            Candidate {c.index + 1} ·{" "}
            {c.selected ? "Selected" : human(c.technical)} · {when(c.at)}
          </summary>
          <Evidence row={c} {...{ record, path }} />
          {c.failed.map((x) => (
            <p key={x}>{x}</p>
          ))}
          <button
            disabled={busy || c.selected || c.technical !== "VALID"}
            onClick={() =>
              perform("select", {
                ...target,
                candidate: c.index,
                fingerprint: c.fingerprint,
              })
            }
          >
            Select candidate
          </button>
        </details>
      ))}
      <div className="row">
        <button
          disabled={busy}
          onClick={() => perform("one", { requirementId: row.requirementId })}
        >
          Check again
        </button>
        {row.value?.url && (
          <button
            disabled={busy}
            onClick={() =>
              perform("access", { requirementId: row.requirementId })
            }
          >
            Check public access
          </button>
        )}
      </div>
      <details>
        <summary>Supply or replace evidence</summary>
        {file && (
          <label>
            Upload original file
            <input
              type="file"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files[0];
                if (f) edit(row, { file: f });
              }}
            />
          </label>
        )}
        {(!file || row.type === "DOCUMENT") && (
          <>
            <textarea
              aria-label={"Evidence for " + row.title}
              value={value}
              onChange={(e) => write(e.target.value)}
              placeholder={
                link || file ? "Permanent HTTPS link" : "Original text"
              }
            />
            <button
              disabled={busy || !value.trim()}
              onClick={() =>
                edit(row, link || file ? { url: value } : { text: value })
              }
            >
              Save evidence
            </button>
          </>
        )}
        {row.type.startsWith("PROMPT") && (
          <p>
            Capture the actual generation turns to verify prompt attribution.
          </p>
        )}
      </details>
      {row.review ? (
        <p>
          Confirmed {when(row.review.confirmedAt)} · {row.review.note}
        </p>
      ) : (
        row.technical === "VALID" && (
          <>
            <label>
              Review note
              <input
                value={note}
                maxLength={500}
                placeholder="How you checked the source or resolved warnings"
                onChange={(e) => set(e.target.value)}
              />
            </label>
            <button
              className="primary"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    "I checked the original evidence, its owner, source and correct use for this requirement. I checked access, formatting and warnings where applicable.",
                  )
                )
                  perform("review", { ...target, note, confirmed: true });
              }}
            >
              Confirm ownership and evidence
            </button>
          </>
        )
      )}
    </details>
  );
}
export default function Verification({ s, d, post, refresh, back, capture }) {
  const [state, set] = useState(null),
    [busy, wait] = useState(""),
    [error, fail] = useState(""),
    [filter, select] = useState("ALL"),
    [snapshot, show] = useState(null);
  const base = "/monthly/" + d.event._id,
    session = "/sessions/" + s._id,
    path = base + session + "/verification";
  const load = useCallback(async () => {
    const result = await (await request(path)).json();
    set(result);
  }, [path]);
  useEffect(() => {
    load().catch((e) => fail(e.message));
  }, [load, s.verification?.version, s.verification?.status]);
  async function perform(action, extra = {}, before) {
    wait(action);
    fail("");
    try {
      if (before) await before();
      const result = await post(session + "/verification", {
        action,
        ...extra,
      });
      if (action === "finalize") show(result);
    } catch (e) {
      fail(e.message);
      await refresh();
    } finally {
      await load().catch((e) => fail(e.message));
      wait("");
    }
  }
  function edit(row, data) {
    perform("all", {}, () =>
      data.file
        ? uploadManualFile(base, s._id, row.requirementId, data.file)
        : post(session + "/artifacts/select", {
            requirementId: row.requirementId,
            ...data,
          }),
    );
  }
  function download(kind, id) {
    run(async () => {
      const blob = await (
          await request(path + "/" + kind + "/" + id + "?export=json")
        ).blob(),
        a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = kind + "-" + id + ".json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    });
  }
  const report = state?.report,
    stats = report?.summary,
    stale = s.verification?.status === "CHANGED";
  const preview = snapshot?.response;
  return (
    <div className="stack verifySpace">
      <div className="row">
        <button onClick={back}>Back to session</button>
        <h2 className="grow">Artifact verification</h2>
        <button onClick={capture}>Review capture</button>
      </div>
      <section className="glass stack">
        <div className="row">
          <b className="grow">
            {human(s.entryType)} · {s.accountEmail || "Manual"} · Requirements v
            {s.analysisVersion} · Prompt v{s.promptVersion}
          </b>
          <Badge value={s.verification?.status || "NOT_CHECKED"} />
        </div>
        {s.analysisVersion !== d.event.approvedVersion && (
          <p className="warn">
            Current event approval is v{d.event.approvedVersion}. This response
            stays on v{s.analysisVersion}.
          </p>
        )}
        {stale && (
          <p className="warn">
            Evidence changed. Recheck before using the previous report below.
          </p>
        )}
        {stats && (
          <>
            <progress
              max={stats.required || 1}
              value={stats.verified}
              aria-label="Required items verified"
            />
            <p>
              {stats.verified} of {stats.required} verified · {stats.pending}{" "}
              need review · {stats.missing} missing · {stats.invalid} invalid ·{" "}
              {when(report.completedAt)}
            </p>
          </>
        )}
        <div className="row">
          <button
            className="primary"
            disabled={!!busy}
            onClick={() => perform("all")}
          >
            Verify artifacts
          </button>
          {report && (
            <>
              <button disabled={!!busy} onClick={() => perform("recheck")}>
                Recheck issues
              </button>
              <button onClick={() => download("reports", report._id)}>
                Export report
              </button>
            </>
          )}
          {["all", "recheck", "one", "access"].includes(busy) && (
            <button
              onClick={() => run(() => request(path + "/cancel", "POST", {}))}
            >
              Cancel check
            </button>
          )}
          <button
            disabled={
              !stats?.ready || stale || !!busy || s.status === "CANCELLED"
            }
            onClick={() => perform("finalize")}
          >
            <CheckCircle2 />
            Finalize response
          </button>
        </div>
        {busy && <p role="status">Checking evidence…</p>}
        {error && <p role="alert">{error}</p>}
        <sub>
          Review original sources and confirm ownership for each required item.
          Participant feedback stays separate.
        </sub>
      </section>
      {state?.snapshots.map((x) => (
        <div className="row" key={x._id}>
          <button
            onClick={() =>
              run(async () =>
                show(
                  await (await request(path + "/snapshots/" + x._id)).json(),
                ),
              )
            }
          >
            View verified response v{x.version}
          </button>
          <span className="grow">{when(x.finalizedAt)}</span>
          <button onClick={() => download("snapshots", x._id)}>
            Export JSON
          </button>
        </div>
      ))}
      {preview && (
        <section className="glass stack">
          <div className="row">
            <h2 className="grow">
              {human(preview.entryType)} · Snapshot v{snapshot.version}
            </h2>
            <button onClick={() => show(null)}>Close preview</button>
          </div>
          <p>
            {preview.author} · {when(snapshot.finalizedAt)}
          </p>
          <details>
            <summary>Original session prompt</summary>
            <pre>{preview.composedPrompt}</pre>
          </details>
          {preview.verified.map((row) => (
            <div key={row.requirementId}>
              <b>{row.title}</b>
              <Evidence row={row} path={path} record={snapshot._id} />
            </div>
          ))}
          <h3>Participant confirmation still needed</h3>
          {[
            ...preview.participantFacts,
            ...preview.feedback,
            ...preview.unmapped,
          ].map((f, i) => (
            <p key={i}>{f.question}</p>
          ))}
        </section>
      )}
      {report && (
        <>
          <div className="row">
            <h3 className="grow">Requirements</h3>
            <select
              aria-label="Check status"
              value={filter}
              onChange={(e) => select(e.target.value)}
            >
              {[
                "ALL",
                "MISSING",
                "INVALID",
                "REVIEW_REQUIRED",
                "CHANGED",
                "VERIFIED",
              ].map((x) => (
                <option key={x} value={x}>
                  {human(x)}
                </option>
              ))}
            </select>
          </div>
          {report.results
            .filter((r) => filter === "ALL" || filter === r.status)
            .map((row) => (
              <ReviewRow
                key={row.requirementId}
                {...{ row, path, perform, edit }}
                busy={!!busy}
                record={report._id}
              />
            ))}
        </>
      )}
      <details className="glass">
        <summary>Verification history</summary>
        {state?.history.map((x) => (
          <div className="row" key={x._id}>
            <span className="grow">
              v{x.version} · {human(x.action)} · {human(x.status)} ·{" "}
              {when(x.startedAt)} {x.error}
            </span>
            <button onClick={() => download("reports", x._id)}>JSON</button>
          </div>
        ))}
      </details>
    </div>
  );
}
