"use client";
import { useState, useEffect, useCallback } from "react";
import { request, notify } from "./state";
import { Badge, Copy, human, when } from "./ui";

const allCategories = [
  ["transcript", "Transcript"],
  ["links", "Links"],
  ["images", "Images"],
  ["audio", "Audio"],
  ["video", "Video"],
  ["documents", "Documents"],
  ["extract", "Extraction"],
];

const fmtSize = (n) =>
  !n
    ? "—"
    : n >= 1048576
      ? (n / 1048576).toFixed(1) + " MB"
      : Math.ceil(n / 1024) + " KB";

function AuthMedia({ path, artifact, kind }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    let obj;
    request(path + "/files/artifact/" + artifact._id)
      .then((r) => r.blob())
      .then((blob) => {
        if (!active) return;
        obj = URL.createObjectURL(blob);
        setUrl(obj);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (obj) URL.revokeObjectURL(obj);
    };
  }, [path, artifact._id, artifact.file?.hash]);

  if (!url) return null;
  if (kind === "image")
    return <img className="capturePreview" src={url} alt={artifact.title} />;
  if (kind === "audio")
    return <audio className="captureMedia" controls src={url} />;
  if (kind === "video")
    return <video className="captureMedia" controls src={url} />;
  return null;
}

export async function uploadManualFile(path, sessionId, requirementId, file) {
  const res = await fetch(
    "http://127.0.0.1:" +
      (localStorage.port || 4100) +
      path +
      "/sessions/" +
      sessionId +
      "/artifacts/upload?requirementId=" +
      encodeURIComponent(requirementId) +
      "&name=" +
      encodeURIComponent(file.name),
    {
      method: "POST",
      headers: { "x-meet": "1", "Content-Type": "application/octet-stream" },
      body: file,
    },
  );
  if (!res.ok) throw Error((await res.json()).error || "Upload failed.");
  return res.json();
}

export default function CaptureResults({
  eventId,
  s,
  d,
  data,
  onChanged,
  initialSection = "overview",
}) {
  const basePath = "/monthly/" + eventId;
  const [captures, setCaptures] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [useAI, setUseAI] = useState(false);
  const [cats, setCats] = useState(allCategories.map(([k]) => k));
  const [pasted, setPasted] = useState("");
  const [shareSource, setShareSource] = useState(s.conversation?.shareUrl || "");
  const [section, setSection] = useState(initialSection);
  const [manualText, setManualText] = useState({});
  const [manualUrl, setManualUrl] = useState({});

  const load = useCallback(async () => {
    const list = await (
      await request(basePath + "/sessions/" + s._id + "/captures")
    ).json();
    setCaptures(list);
    setSelectedId((prev) =>
      prev && list.some((c) => c._id === prev) ? prev : list[0]?._id || "",
    );
  }, [basePath, s._id]);

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load, s.lastCaptureId]);

  const active = captures.find((c) => c._id === selectedId) || captures[0];
  const artifacts = (d.Artifact || []).filter((a) => a.sessionId === s._id);
  const browser = data.browsers.find((b) => b._id === s.browserId);

  const toggleCat = (k) =>
    setCats((prev) =>
      prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k],
    );

  async function runCapture(extra = {}) {
    setBusy("capture");
    setError("");
    try {
      await request(basePath + "/sessions/" + s._id + "/capture", "POST", {
        categories: cats,
        useAI,
        ...extra,
      });
      await load();
      if (onChanged) await onChanged();
      notify("Capture saved");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function runReextract() {
    if (!active) return;
    setBusy("reextract");
    setError("");
    try {
      await request(
        basePath +
          "/sessions/" +
          s._id +
          "/captures/" +
          active._id +
          "/reextract",
        "POST",
        { useAI },
      );
      await load();
      if (onChanged) await onChanged();
      notify("Extraction updated");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function selectCandidate(requirementId, payload) {
    setBusy(requirementId);
    setError("");
    try {
      await request(
        basePath + "/sessions/" + s._id + "/artifacts/select",
        "POST",
        { requirementId, ...payload },
      );
      await load();
      if (onChanged) await onChanged();
      notify("Artifact updated");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function exportTranscript(format) {
    if (!active) return;
    const blob = await (
      await request(
        basePath +
          "/sessions/" +
          s._id +
          "/captures/" +
          active._id +
          "/export?format=" +
          format,
      )
    ).blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `response-${s.responseNumber}-capture-v${active.version}.${format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function downloadFile(a) {
    const blob = await (
      await request(basePath + "/files/artifact/" + a._id)
    ).blob();
    const url = URL.createObjectURL(blob);
    const el = document.createElement("a");
    el.href = url;
    el.download = a.file.name;
    el.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  const navItems = [
    ["overview", "Overview"],
    ["transcript", "Transcript"],
    ["text", "Creative text"],
    ["prompts", "Prompts"],
    ["images", "Images"],
    ["media", "Audio & video"],
    ["links", "Docs & links"],
    ["missing", "Missing"],
  ];

  const reqs = active?.requirements || [];
  const textReqs = reqs.filter((r) =>
    ["TEXT", "PRESENTATION_SCRIPT", "OTHER", "PARTICIPANT_REFLECTION"].includes(
      r.type,
    ),
  );
  const missingReqs = reqs.filter((r) => r.status !== "CAPTURED");
  const imgArtifacts = artifacts.filter(
    (a) => a.type === "IMAGE" || a.file?.mime?.startsWith("image/"),
  );
  const avArtifacts = artifacts.filter(
    (a) =>
      ["AUDIO", "VIDEO"].includes(a.type) ||
      a.file?.mime?.startsWith("audio/") ||
      a.file?.mime?.startsWith("video/"),
  );
  const detectedAV = (active?.observedMedia || []).filter((m) =>
    ["audio", "video"].includes(m.kind),
  );
  const detectedImages = (active?.observedMedia || []).filter(
    (m) => m.kind === "image",
  );

  return (
    <div className="captureWorkspace stack">
      <section className="glass">
        <div className="row">
          <h2 className="grow">Capture results · Response {s.responseNumber}</h2>
          <Badge value={s.captureStatus || "NOT_STARTED"} />
        </div>
        {s.captureProgress?.step && (
          <p role="status">
            {s.captureProgress.step}
            {s.captureProgress.total
              ? ` (${s.captureProgress.completed}/${s.captureProgress.total})`
              : ""}
          </p>
        )}
        {error || s.captureError ? (
          <p role="alert">{error || s.captureError}</p>
        ) : null}
        <div className="row captureChips">
          {allCategories.map(([k, label]) => (
            <label key={k} className="chip">
              <input
                type="checkbox"
                checked={cats.includes(k)}
                onChange={() => toggleCat(k)}
              />
              {label}
            </label>
          ))}
        </div>
        <label className="row">
          <input
            type="checkbox"
            checked={useAI}
            onChange={(e) => setUseAI(e.target.checked)}
          />
          Use configured AI for semantic extraction of creative text only
        </label>
        <div className="row">
          <button
            className="primary"
            disabled={!!busy || !s.accountId || s.status === "CANCELLED"}
            onClick={() => runCapture()}
          >
            {busy === "capture"
              ? "Capturing…"
              : active
                ? "Recapture"
                : "Capture Response"}
          </button>
          {active && (
            <button disabled={!!busy} onClick={runReextract}>
              {busy === "reextract" ? "Extracting…" : "Re-extract saved chat"}
            </button>
          )}
          {captures.length > 0 && (
            <select
              aria-label="Capture version"
              value={active?._id || ""}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {captures.map((c) => (
                <option key={c._id} value={c._id}>
                  v{c.version} · {human(c.status)} · {when(c.capturedAt)}
                </option>
              ))}
            </select>
          )}
        </div>
        <details>
          <summary>Manual share link or paste fallback</summary>
          <div className="stack">
            <label>
              Shareable Gemini link
              <input
                type="url"
                placeholder="https://share.gemini.google/…"
                value={shareSource}
                onChange={(e) => setShareSource(e.target.value)}
              />
            </label>
            <button
              disabled={!!busy || !s.accountId || !shareSource.trim()}
              onClick={() => runCapture({ source: shareSource.trim() })}
            >
              Capture from share link
            </button>
            <label>
              Or paste conversation text / exported JSON
              <textarea
                rows={4}
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
              />
            </label>
            <button
              disabled={!!busy || !pasted.trim()}
              onClick={() =>
                runCapture({
                  pasted,
                  source: shareSource.trim() || undefined,
                })
              }
            >
              Capture pasted transcript
            </button>
          </div>
        </details>
      </section>

      <nav className="stages captureNav" aria-label="Capture sections">
        {navItems.map(([k, label]) => (
          <button
            key={k}
            aria-pressed={section === k}
            onClick={() => setSection(k)}
          >
            {label}
            {k === "missing" && missingReqs.length > 0
              ? ` (${missingReqs.length})`
              : ""}
          </button>
        ))}
      </nav>

      {section === "overview" && (
        <section className="glass">
          <h3>A · Response overview</h3>
          <div className="captureMetaGrid">
            <div>
              <sub>Account</sub>
              <p>{s.accountEmail || "—"}</p>
            </div>
            <div>
              <sub>Browser / profile</sub>
              <p>
                {browser
                  ? `${browser.name} / ${browser.profileName}`
                  : s.browserProfile || "Manual / API"}
              </p>
            </div>
            <div>
              <sub>Private conversation</sub>
              <p>{s.conversation?.url || "Not linked"}</p>
            </div>
            <div>
              <sub>Share link</sub>
              <p>{s.conversation?.shareUrl || "Not provided"}</p>
            </div>
            <div>
              <sub>Last capture</sub>
              <p>{when(active?.capturedAt || s.lastCaptureAt)}</p>
            </div>
            <div>
              <sub>Completeness</sub>
              <p>
                {active ? (
                  <Badge value={active.completeness} />
                ) : (
                  "No capture yet"
                )}
              </p>
            </div>
          </div>
          {s.captureSummary && (
            <div className="row justify-between my-3">
              {[
                [s.captureSummary.captured, "Captured"],
                [s.captureSummary.partial, "Partial"],
                [s.captureSummary.ambiguous, "Ambiguous"],
                [s.captureSummary.manual, "Manual action"],
                [s.captureSummary.missing, "Missing"],
              ].map(([n, label]) => (
                <div key={label}>
                  <b>{n ?? 0}</b>
                  <sub>{label}</sub>
                </div>
              ))}
            </div>
          )}
          {active?.warnings?.length > 0 && (
            <details open>
              <summary>Warnings ({active.warnings.length})</summary>
              {active.warnings.map((w, i) => (
                <p key={i} className="warn">
                  {w}
                </p>
              ))}
            </details>
          )}
        </section>
      )}

      {section === "transcript" && (
        <section className="glass">
          <div className="row">
            <h3 className="grow">B · Conversation transcript</h3>
            {active && (
              <>
                <Copy
                  value={JSON.stringify(active.messages || [], null, 2)}
                  label="Copy JSON"
                />
                <button onClick={() => exportTranscript("md")}>
                  Export Markdown
                </button>
                <button onClick={() => exportTranscript("json")}>
                  Export JSON
                </button>
              </>
            )}
          </div>
          {active?.completeness === "PARTIAL" && (
            <p className="warn">
              Partial capture: {active.partialReasons?.join(" · ")}
            </p>
          )}
          {!active?.messages?.length ? (
            <p>No transcript captured yet.</p>
          ) : (
            <div className="turns">
              {active.messages.map((m) => (
                <article key={m.id} className={m.role}>
                  <div className="row">
                    <b>
                      #{m.seq} · {m.role === "user" ? "User" : "Gemini"}
                    </b>
                    <sub>{m.id}</sub>
                    {m.media?.length > 0 && (
                      <sub>{m.media.length} media ref(s)</sub>
                    )}
                    {m.links?.length > 0 && <sub>{m.links.length} link(s)</sub>}
                  </div>
                  <pre>{m.text || "(media only)"}</pre>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {section === "text" && (
        <section className="glass">
          <h3>C · Creative text</h3>
          {!textReqs.length ? (
            <p>No textual requirements configured.</p>
          ) : (
            textReqs.map((r) => (
              <details key={r.requirementId} open={r.status !== "CAPTURED"}>
                <summary>
                  {r.title} <Badge value={r.status} />
                </summary>
                <p>
                  <code>{r.requirementId}</code> · {r.type} ·{" "}
                  {r.sourceMessageIds?.length
                    ? "Sources: " + r.sourceMessageIds.join(", ")
                    : "No source message"}
                </p>
                {r.value && (
                  <>
                    <pre>{r.value}</pre>
                    <Copy value={r.value} label="Copy text" />
                  </>
                )}
                {r.candidates?.length > 1 && (
                  <div className="stack my-2">
                    <sub>Review candidates ({r.candidates.length})</sub>
                    {r.candidates.map((c, i) => (
                      <div key={i} className="row">
                        <pre className="grow">{c.value || c.url}</pre>
                        <button
                          disabled={!!busy}
                          onClick={() =>
                            selectCandidate(r.requirementId, {
                              text: c.value,
                              sourceMessageIds: c.sourceMessageIds,
                            })
                          }
                        >
                          Use candidate
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <label>
                  Edit or supply manually
                  <textarea
                    rows={3}
                    value={manualText[r.requirementId] ?? r.value ?? ""}
                    onChange={(e) =>
                      setManualText((prev) => ({
                        ...prev,
                        [r.requirementId]: e.target.value,
                      }))
                    }
                  />
                </label>
                <button
                  disabled={!!busy}
                  onClick={() =>
                    selectCandidate(r.requirementId, {
                      text: manualText[r.requirementId] ?? r.value ?? "",
                    })
                  }
                >
                  Save value
                </button>
              </details>
            ))
          )}
        </section>
      )}

      {section === "prompts" && (
        <section className="glass stack">
          <h3>D · Prompts</h3>
          <details open>
            <summary>Original master prompt</summary>
            <pre>{active?.prompts?.master?.text || s.prompt}</pre>
            <sub>
              {active?.prompts?.master?.matchedMessageId
                ? "Matched message " + active.prompts.master.matchedMessageId
                : "Not matched in transcript yet"}
            </sub>
          </details>
          <details open>
            <summary>
              Actual generation prompts ({active?.prompts?.used?.length || 0})
            </summary>
            {!active?.prompts?.used?.length ? (
              <p>No actual user-submitted generation prompts observed.</p>
            ) : (
              active.prompts.used.map((p, i) => (
                <div key={i} className="listItem">
                  <sub>
                    {p.sourceMessageId} · {p.mediaKind}
                  </sub>
                  <pre>{p.text}</pre>
                </div>
              ))
            )}
          </details>
          <details open>
            <summary>
              Follow-up refinement prompts (
              {active?.prompts?.followUps?.length || 0})
            </summary>
            {!active?.prompts?.followUps?.length ? (
              <p>
                No genuine refinement prompts observed. Missing iterations are
                never fabricated.
              </p>
            ) : (
              active.prompts.followUps.map((p, i) => (
                <div key={i} className="listItem">
                  <sub>
                    {p.sourceMessageId} · {p.mediaKind} ({p.initialMessageId} →{" "}
                    {p.revisedMessageId})
                  </sub>
                  <pre>{p.text}</pre>
                </div>
              ))
            )}
          </details>
          <details>
            <summary>
              Gemini-suggested prompts (not confirmed used) (
              {active?.prompts?.suggested?.length || 0})
            </summary>
            {(active?.prompts?.suggested || []).map((p, i) => (
              <div key={i} className="listItem">
                <sub>
                  {p.label} · {p.sourceMessageId}
                </sub>
                <pre>{p.text}</pre>
              </div>
            ))}
          </details>
        </section>
      )}

      {section === "images" && (
        <section className="glass stack">
          <h3>E · Images</h3>
          {imgArtifacts.map((a) => (
            <div key={a._id} className="captureMediaCard">
              <div className="row">
                <b className="grow">{a.title}</b>
                <Badge value={a.captureStatus || (a.file ? "CAPTURED" : "MISSING")} />
              </div>
              {a.file && <AuthMedia path={basePath} artifact={a} kind="image" />}
              <p>
                {a.file
                  ? `${a.file.name} · ${fmtSize(a.file.size)} · ${a.file.mime}${a.file.width ? ` · ${a.file.width}×${a.file.height}` : ""}`
                  : "No file stored"}
              </p>
              {a.file?.hash && <sub>SHA-256: {a.file.hash.slice(0, 16)}…</sub>}
              {a.sourceMessageIds?.length > 0 && (
                <sub>Messages: {a.sourceMessageIds.join(", ")}</sub>
              )}
              {a.file && (
                <button onClick={() => downloadFile(a)}>Download image</button>
              )}
            </div>
          ))}
          {detectedImages
            .filter((m) => !m.storage)
            .map((m) => (
              <div key={m.id} className="listItem">
                <p className="warn">
                  {m.title} detected in {m.sourceMessageId}, but original file
                  was not downloaded. {m.warnings?.join(" ")}
                </p>
              </div>
            ))}
          {!imgArtifacts.length && !detectedImages.length && (
            <p>No images detected or uploaded yet.</p>
          )}
        </section>
      )}

      {section === "media" && (
        <section className="glass stack">
          <h3>F · Audio and video</h3>
          {avArtifacts.map((a) => (
            <div key={a._id} className="captureMediaCard">
              <div className="row">
                <b className="grow">{a.title}</b>
                <Badge value={a.captureStatus || (a.file ? "CAPTURED" : "MISSING")} />
              </div>
              {a.file && (
                <AuthMedia
                  path={basePath}
                  artifact={a}
                  kind={a.file.mime?.startsWith("video/") ? "video" : "audio"}
                />
              )}
              <p>
                {a.file
                  ? `${a.file.name} · ${fmtSize(a.file.size)} · ${a.file.mime}`
                  : "No file downloaded"}
                {Number.isFinite(a.metadata?.duration)
                  ? ` · ${Math.round(a.metadata.duration)}s`
                  : ""}
              </p>
              {a.url && (
                <div className="row">
                  <a href={a.url} target="_blank" rel="noreferrer">
                    Open share link
                  </a>
                  <Copy value={a.url} />
                </div>
              )}
              {a.file && (
                <button onClick={() => downloadFile(a)}>Download file</button>
              )}
            </div>
          ))}
          {detectedAV
            .filter((m) => !m.storage)
            .map((m) => (
              <div key={m.id} className="listItem">
                <Badge value={m.status} />
                <p>
                  {m.title} ({m.kind}) in {m.sourceMessageId}
                  {Number.isFinite(m.duration)
                    ? ` · ${Math.round(m.duration)}s`
                    : ""}
                </p>
                <p className="warn">{m.warnings?.join(" ")}</p>
              </div>
            ))}
          {!avArtifacts.length && !detectedAV.length && (
            <p>No audio or video detected or uploaded yet.</p>
          )}
        </section>
      )}

      {section === "links" && (
        <section className="glass stack">
          <h3>G · Documents and links</h3>
          <div className="listItem">
            <sub>Private Gemini conversation</sub>
            <p>{s.conversation?.url || "Not linked"}</p>
          </div>
          <div className="listItem">
            <sub>Public Gemini share URL</sub>
            <p>{s.conversation?.shareUrl || "Not captured"}</p>
          </div>
          {(active?.observedLinks || []).length === 0 ? (
            <p>No observed links captured yet.</p>
          ) : (
            active.observedLinks.map((l, i) => (
              <div key={i} className="listItem">
                <div className="row">
                  <Badge value={l.category} />
                  <sub>
                    {l.kind} · {l.sourceMessageId || "conversation"}
                  </sub>
                </div>
                <p>
                  {l.url.startsWith("https://") ? (
                    <a href={l.url} target="_blank" rel="noreferrer">
                      {l.url}
                    </a>
                  ) : (
                    <span>{l.url}</span>
                  )}
                </p>
                {l.warnings?.map((w, wi) => (
                  <p key={wi} className="warn">
                    {w}
                  </p>
                ))}
              </div>
            ))
          )}
        </section>
      )}

      {section === "missing" && (
        <section className="glass stack">
          <h3>H · Missing & review requirements</h3>
          {!missingReqs.length ? (
            <p>All approved requirements are captured.</p>
          ) : (
            missingReqs.map((r) => (
              <details key={r.requirementId} open>
                <summary>
                  {r.title} <Badge value={r.status} />
                </summary>
                <p>{r.reason}</p>
                {r.warnings?.map((w, i) => (
                  <p key={i} className="warn">
                    {w}
                  </p>
                ))}
                {r.candidates?.length > 1 &&
                  r.candidates.map((c, i) => (
                    <div key={i} className="row">
                      <span className="grow">{c.url || c.value}</span>
                      <button
                        disabled={!!busy}
                        onClick={() =>
                          selectCandidate(r.requirementId, {
                            url: c.url,
                            text: c.value,
                            sourceMessageIds: c.sourceMessageIds,
                          })
                        }
                      >
                        Select candidate
                      </button>
                    </div>
                  ))}
                {[
                  "IMAGE",
                  "AUDIO",
                  "VIDEO",
                  "DOCUMENT",
                  "PRESENTATION",
                  "PDF",
                  "FILE",
                ].includes(r.type) ? (
                  <label>
                    Upload file manually
                    <input
                      type="file"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setBusy(r.requirementId);
                        setError("");
                        try {
                          await uploadManualFile(
                            basePath,
                            s._id,
                            r.requirementId,
                            file,
                          );
                          await load();
                          if (onChanged) await onChanged();
                          notify("File uploaded");
                        } catch (err) {
                          setError(err.message);
                        } finally {
                          setBusy("");
                          e.target.value = "";
                        }
                      }}
                    />
                  </label>
                ) : r.type.endsWith("_LINK") ? (
                  <div className="row">
                    <input
                      className="grow"
                      type="url"
                      placeholder="https://…"
                      value={manualUrl[r.requirementId] || ""}
                      onChange={(e) =>
                        setManualUrl((prev) => ({
                          ...prev,
                          [r.requirementId]: e.target.value,
                        }))
                      }
                    />
                    <button
                      disabled={!!busy || !manualUrl[r.requirementId]?.trim()}
                      onClick={() =>
                        selectCandidate(r.requirementId, {
                          url: manualUrl[r.requirementId].trim(),
                        })
                      }
                    >
                      Save link
                    </button>
                  </div>
                ) : (
                  <div className="stack">
                    <textarea
                      rows={3}
                      placeholder="Enter value manually…"
                      value={manualText[r.requirementId] || ""}
                      onChange={(e) =>
                        setManualText((prev) => ({
                          ...prev,
                          [r.requirementId]: e.target.value,
                        }))
                      }
                    />
                    <button
                      disabled={!!busy || !manualText[r.requirementId]?.trim()}
                      onClick={() =>
                        selectCandidate(r.requirementId, {
                          text: manualText[r.requirementId].trim(),
                        })
                      }
                    >
                      Save text
                    </button>
                  </div>
                )}
              </details>
            ))
          )}
        </section>
      )}
    </div>
  );
}
