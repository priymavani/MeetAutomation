"use client";
import { useState, useEffect, useRef } from "react";
import {
  CloudUpload,
  Plus,
  ArrowRight,
  MessageSquare,
  FileText,
  FileCheck2,
  Users,
  ClipboardCheck,
  CalendarDays,
} from "lucide-react";
import { Logo, when, Badge, Stats, human } from "./ui";
import { request } from "./state";
export const size = (n) =>
  n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.ceil(n / 1024) + " KB";
const roles = {
  theme: "Theme documents",
  activity: "Activity instructions",
  pre: "Pre-survey",
  feedback: "Participant feedback",
  nomination: "Nomination form",
  additional: "Additional requirements",
};
function Upload({ role, path, refresh }) {
  const [busy, set] = useState(false),
    [progress, update] = useState(0),
    [note, say] = useState(""),
    [error, fail] = useState(""),
    [over, hover] = useState(false);
  const ref = useRef(null);
  async function upload(files) {
    if (busy || !files.length) return;
    set(true);
    fail("");
    update(0);
    try {
      for (const f of files) {
        if (
          !/\.(pdf|png|jpe?g|webp)$/i.test(f.name) ||
          !f.size ||
          f.size > 24 * 1024 * 1024
        )
          throw Error("Choose a non-empty PDF, JPG, PNG or WebP up to 24 MB.");
        say(f.name + " · " + size(f.size));
        update(0);
        await new Promise((ok, bad) => {
          const req = new XMLHttpRequest();
          req.open(
            "POST",
            "http://127.0.0.1:" +
              (localStorage.port || 4100) +
              path +
              "/documents?role=" +
              role +
              "&name=" +
              encodeURIComponent(f.name),
          );
          req.setRequestHeader("x-meet", "1");
          req.setRequestHeader("Content-Type", "application/octet-stream");
          req.upload.onprogress = (e) => {
            if (e.lengthComputable)
              update(Math.round((e.loaded / e.total) * 100));
          };
          req.responseType = "json";
          req.onload = () =>
            req.status >= 200 && req.status < 300
              ? ok()
              : bad(Error(req.response?.error || "Could not upload file."));
          req.onerror = () =>
            bad(Error("Connection lost. Check the controller."));
          req.send(f);
        });
        await refresh();
      }
      say("Upload complete");
    } catch (e) {
      fail(e.message);
      say("");
    } finally {
      set(false);
      ref.current.value = "";
    }
  }
  return (
    <div>
      <button
        type="button"
        className={"drop " + (over ? "over" : "")}
        disabled={busy}
        onDragOver={(e) => {
          e.preventDefault();
          hover(true);
        }}
        onDragLeave={() => hover(false)}
        onDrop={(e) => {
          e.preventDefault();
          hover(false);
          upload(Array.from(e.dataTransfer.files));
        }}
        onClick={() => ref.current.click()}
      >
        <CloudUpload />
        Drop files or browse<sub>PDF, JPG, PNG, WebP · 24 MB each</sub>
      </button>
      <input
        type="file"
        hidden
        multiple
        ref={ref}
        aria-label={"Upload " + roles[role]}
        accept=".pdf,.jpg,.jpeg,.png,.webp"
        onChange={(e) => upload(Array.from(e.target.files))}
      />
      {busy && (
        <progress value={progress} max="100" aria-label="Upload progress" />
      )}
      <p role="status">
        {note} {busy && (progress === 100 ? "Processing…" : progress + "%")}
      </p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function Documents({ d, path, refresh, storage, post }) {
  return (
    <div className="cards">
      {Object.entries(roles).map(([role, name]) => (
        <section key={role}>
          <h3>{name}</h3>
          {!["theme", "activity", "additional"].includes(role) && (
            <form
              className="row my-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const url = e.currentTarget.url;
                try {
                  await post("/configuration", { [role + "Url"]: url.value });
                } catch (err) {
                  url.setCustomValidity(err.message);
                  url.reportValidity();
                }
              }}
            >
              <input
                className="grow"
                aria-label={name + " URL"}
                type="url"
                name="url"
                defaultValue={d.event[role + "Url"]}
                onInput={(e) => e.target.setCustomValidity("")}
                placeholder="Live form URL"
              />
              <button>Save URL</button>
            </form>
          )}
          <Upload {...{ role, path, refresh }} />
          {d.Document.filter((a) => a.role === role).map((a) => (
            <details key={a._id}>
              <summary>
                {a.file.originalName || a.file.name} · {size(a.file.size)}{" "}
                <Badge value={a.status} />
              </summary>
              {storage("document", a)}
              <p>
                {a.pageCount || a.pages.length} pages · {a.method} ·{" "}
                {when(a.createdAt)}
              </p>
              {a.error && <p role="alert">{a.error}</p>}
              {a.warnings?.map((w) => (
                <p key={w} className="warn">
                  {w}
                </p>
              ))}
              <button
                onClick={() =>
                  post("/documents/" + a._id + "/retry", {}).catch((err) =>
                    window.alert(err.message),
                  )
                }
              >
                Retry processing
              </button>
              {a.pages.map((p) => (
                <div key={p.page}>
                  <b>
                    Page {p.page} · {p.method} ·{" "}
                    {Math.round(p.confidence * 100)}%
                  </b>
                  <pre>{p.text}</pre>
                </div>
              ))}
            </details>
          ))}
        </section>
      ))}
    </div>
  );
}
export function Thumb({ path, group, a }) {
  const [url, set] = useState("");
  useEffect(() => {
    let stopped = false,
      u;
    request(path + "/files/" + group + "/" + a._id)
      .then((r) => r.blob())
      .then((file) => {
        if (!stopped) {
          u = URL.createObjectURL(file);
          set(u);
        }
      })
      .catch(() => {});
    return () => {
      stopped = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [path, group, a._id, a.file.hash]);
  return url ? (
    <img loading="lazy" className="thumb" src={url} alt={a.file.name} />
  ) : null;
}
export function Summary({ d, view }) {
  return (
    <>
      <Stats
        items={[
          [FileText, "Documents", d.Document.length],
          [Users, "Participants", d.Member.length],
          [MessageSquare, "Responses", d.Session.length],
          [
            FileCheck2,
            "Verified entries",
            d.Entry.filter((x) => x.verified).length,
          ],
        ]}
      />
      <div className="cards">
        {[
          ["Event setup", CalendarDays, d.event.date || d.event.month],
          [
            "Requirements",
            ClipboardCheck,
            d.event.approved ? "Approved" : "Pending review",
          ],
          [
            "Responses",
            MessageSquare,
            d.Artifact.filter((a) => !a.verified).length +
              " artifacts awaiting review",
          ],
        ].map(([t, Icon, value]) => (
          <button className="glass listItem" key={t} onClick={() => view(t)}>
            <Icon />
            <span className="grow">
              {t}
              <sub>{value}</sub>
            </span>
            <ArrowRight />
          </button>
        ))}
      </div>
    </>
  );
}
export function Requirements({ e, req, forms }) {
  const groups = {
    Theme: req.theme,
    Objectives: req.objective,
    Description: req.description || "",
    Activities: req.activities || [],
    Formatting: req.formatting || [],
    Duration: req.duration || [],
    Submission: req.submission || [],
    "Missing information": req.missing || [],
    Tools: req.tools,
    "Deliverables & artifacts": req.deliverables,
    "Event rules": req.restrictions,
    Evaluation: req.criteria,
    Participation: req.participation,
    Nomination: req.nomination,
    "Conflicts & warnings": req.conflicts,
  };
  const missing = Object.keys(groups)
    .filter((k) =>
      ["Theme", "Objectives", "Tools", "Deliverables & artifacts"].includes(k),
    )
    .filter((k) => !groups[k]?.length);
  return (
    <>
      <div className="row">
        <h2>Requirement review</h2>
        <Badge
          value={
            missing.length ? "INCOMPLETE" : e.approved ? "APPROVED" : "PENDING"
          }
        />
      </div>
      {missing.length > 0 && (
        <p className="warn">Missing · {missing.join(", ")}</p>
      )}
      <div className="requirements">
        {Object.entries(groups).map(([name, val]) => (
          <details
            key={name}
            open={
              name === "Theme" ||
              name === "Objectives" ||
              (name.startsWith("Conflicts") && !!val?.length)
            }
          >
            <summary>
              {name}{" "}
              {Array.isArray(val) && (
                <span className="counter">{val.length}</span>
              )}
            </summary>
            {(Array.isArray(val) ? val : [val]).map((x, i) => (
              <p key={i}>{typeof x === "string" ? x : JSON.stringify(x)}</p>
            ))}
          </details>
        ))}
        {Object.entries(forms).map(([k, fs]) => (
          <details key={k}>
            <summary>
              {roles[k]} questions <span className="counter">{fs.length}</span>
            </summary>
            {fs.map((f) => (
              <p key={f.id}>
                {f.question} · {human(f.source)}
              </p>
            ))}
          </details>
        ))}
      </div>
    </>
  );
}
export function Responses({ d, data, open, create, post, prompts }) {
  const [error, fail] = useState(""),
    [busy, set] = useState({});
  const byNumber = new Map(d.Session.map((s) => [s.responseNumber, s]));
  let next = 1;
  while (byNumber.has(next)) next++;
  const numbers = [...new Set([1, 2, 3, ...byNumber.keys()])].sort(
    (a, b) => a - b,
  );
  async function launch(s, action) {
    set((x) => ({ ...x, [s._id]: true }));
    fail("");
    try {
      if (action === "capture")
        await post("/sessions/" + s._id + "/capture", {});
      else await post("/sessions/" + s._id, { action });
      open(s._id);
    } catch (err) {
      fail(err.message);
    } finally {
      set((x) => ({ ...x, [s._id]: false }));
    }
  }
  return (
    <>
      <div className="row">
        <h2 className="grow">Responses</h2>
        <button className="primary" onClick={() => create(next)}>
          <Plus />
          New response
        </button>
      </div>
      <p>
        {d.event.name} ·{" "}
        {prompts.length
          ? "Approved prompt v" + prompts[0].version
          : "No current approved prompt"}{" "}
        ·{" "}
        {d.event.stale
          ? "Requirements changed"
          : d.event.approved
            ? "Requirements approved"
            : "Review requirements"}{" "}
        · {d.Session.length} saved ·{" "}
        {d.Session.filter((s) => s.conversation?.url).length} linked
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="cards responses">
        {numbers.map((number) => {
          const s = byNumber.get(number),
            entry = d.Entry.find((e) => e._id === s?.entryId),
            a = data.accounts.find((x) => x._id === s?.accountId),
            b = data.browsers.find((x) => x._id === a?.browserId);
          if (!s)
            return (
              <button
                className="slot"
                key={number}
                onClick={() => create(number)}
              >
                <Plus />
                Create response {number}
              </button>
            );
          const titles =
            d.Analysis?.find(
              (v) => v.approved && v.version === s.analysisVersion,
            )?.configuration?.requirements?.deliverables ||
            d.event.requirements?.deliverables ||
            [];
          const typed = d.Analysis?.find(
            (v) => v.approved && v.version === s.analysisVersion,
          )?.configuration?.requirements?.artifacts;
          const stats = s.verification;
          const files = d.Artifact.filter((x) => x.sessionId === s._id),
            captured = titles.filter((t) =>
              files.some((f) => f.title === t),
            ).length,
            verified = titles.filter((t) =>
              files.some((f) => f.title === t && f.verified),
            ).length;
          return (
            <section className="glass responseCard" key={s._id}>
              <div className="row">
                <h3 className="grow">Response {number}</h3>
                <Badge value={s.status} />
              </div>
              <p>{entry?.direction}</p>
              <div className="row">
                <Logo name={b?.name} />
                <div className="grow">
                  {a?.email || entry?.author}
                  <sub>
                    {b ? b.name + " / " + b.profileName : "API or manual"} ·{" "}
                    {human(entry?.kind)}
                  </sub>
                </div>
              </div>
              <progress
                value={
                  typed?.length ? stats?.verifiedIds?.length || 0 : verified
                }
                max={typed?.length || titles.length || 1}
                aria-label="Verified artifacts"
              />
              <div className="row justify-between">
                {[
                  [s.captureSummary?.captured ?? captured, "Captured"],
                  [
                    stats && stats.status !== "CHANGED"
                      ? stats.missing
                      : s.captureSummary
                        ? (s.captureSummary.missing ?? 0) +
                          (s.captureSummary.manual ?? 0) +
                          (s.captureSummary.ambiguous ?? 0)
                        : Math.max(0, titles.length - captured),
                    "Missing",
                  ],
                  [files.length, "Artifacts"],
                ].map(([n, k]) => (
                  <div key={k}>
                    <b>{n}</b>
                    <sub>{k}</sub>
                  </div>
                ))}
              </div>
              <sub>
                Capture · <Badge value={s.captureStatus || "NOT_STARTED"} />
              </sub>
              <sub>
                Last capture · {when(s.lastCaptureAt || s.browserChat?.at)}
              </sub>
              {!!typed?.length && (
                <>
                  <sub>
                    {stats?.verifiedIds?.length || 0} verified ·{" "}
                    {stats?.invalid ?? "—"} invalid · {stats?.pending ?? "—"}{" "}
                    pending review
                  </sub>
                  <sub>
                    {human(stats?.status || "NOT_CHECKED")} · {when(stats?.at)}
                  </sub>
                  {s.analysisVersion !== d.event.approvedVersion && (
                    <p className="warn">
                      Pinned to requirements v{s.analysisVersion}
                    </p>
                  )}
                  <div className="row">
                    <button onClick={() => open(s._id, "verify")}>
                      {stats?.status === "FINALIZED"
                        ? "View verified response"
                        : stats?.ready
                          ? "Review and finalize"
                          : stats
                            ? "Resolve issues"
                            : "Verify artifacts"}
                    </button>
                    {s.lastCaptureId && (
                      <button onClick={() => open(s._id, "overview")}>
                        Review capture
                      </button>
                    )}
                  </div>
                </>
              )}
              <sub>
                Prompt v{s.promptVersion} · Updated {when(s.updatedAt)}
              </sub>
              <p>
                {s.conversation?.url
                  ? "Private chat linked"
                  : "No private chat linked"}
              </p>
              {s.error && <p className="warn">{s.error}</p>}
              <div className="row foot">
                <button onClick={() => open(s._id)}>
                  View details <ArrowRight />
                </button>
                {s.accountId && s.status !== "CANCELLED" && (
                  <>
                    <button
                      disabled={busy[s._id]}
                      onClick={() => launch(s, "capture")}
                    >
                      {busy[s._id]
                        ? "Checking…"
                        : s.lastCaptureId
                          ? "Recapture"
                          : "Capture Response"}
                    </button>
                    <button
                      disabled={busy[s._id]}
                      onClick={() =>
                        launch(
                          s,
                          s.conversation?.url || s.launchId ? "resume" : "open",
                        )
                      }
                    >
                      {busy[s._id]
                        ? "Checking…"
                        : s.conversation?.url || s.launchId
                          ? "Resume Gemini"
                          : "Open Gemini"}
                    </button>
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
