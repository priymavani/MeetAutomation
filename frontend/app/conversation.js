"use client";
import { useState, useEffect, useRef } from "react";
import { AccountPicker } from "./response-settings";
import CaptureResults from "./capture";
import Verification from "./verification";
import { Badge, Copy, human, when } from "./ui";
function category(a) {
  const m = a.file?.mime || "";
  return m.startsWith("image/")
    ? "Images"
    : m.startsWith("audio/")
      ? "Audio"
      : m === "application/pdf" || /document/i.test(a.title)
        ? "Documents"
        : a.file
          ? "Other files"
          : a.url
            ? "Links"
            : /prompt/i.test(a.title)
              ? "Prompts"
              : "Text";
}
export default function Conversation({
  panel,
  s,
  entry,
  data,
  d,
  post,
  visit,
  forms,
  storage,
  refresh,
  children,
}) {
  const [message, write] = useState(""),
    [source, setSource] = useState(s.browserChat?.source || ""),
    [follow, setFollow] = useState("Next"),
    [pasted, setPasted] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  const history = s.messages?.length
    ? s.messages
    : s.output
      ? [{ role: "assistant", content: s.output }]
      : [];
  const chatWindow = useRef(null);
  useEffect(() => {
    const el = chatWindow.current;
    if (el && history.length > 1) el.scrollTop = el.scrollHeight;
  }, [history.length]);
  const [privateUrl, url] = useState(""),
    [confirmed, confirmChat] = useState(false),
    [direction, setDirection] = useState(entry.direction),
    [captureTab, setCaptureTab] = useState(panel || "");
  const cancelled = s.status === "CANCELLED",
    resume = !!(s.launchId || s.conversation?.url);
  const list =
    d.Analysis?.find((v) => v.approved && v.version === s.analysisVersion)
      ?.configuration?.requirements?.deliverables ||
    d.event.requirements.deliverables;
  const typedReqs =
    d.Analysis?.find((v) => v.approved && v.version === s.analysisVersion)
      ?.configuration?.requirements?.artifacts || [];
  const audioReq = typedReqs.find(
    (a) => a.type === "AUDIO" && a.validation?.maxDuration,
  );
  const artifacts = d.Artifact.filter((a) => a.sessionId === s._id);
  const find = (t) =>
    artifacts.find((a) => a.title === t && a.verified) ||
    artifacts.find((a) => a.title === t);
  const verified = list.filter((t) => find(t)?.verified).length;
  const feedback = d.Response.find(
    (r) => r.kind === "feedback" && r.entryId === entry._id,
  );
  async function send(action, extra = {}) {
    if (busy) return;
    setBusy(action);
    setError("");
    setNotice("");
    try {
      if (action === "captureResponse") {
        await post("/sessions/" + s._id + "/capture", extra);
        setNotice("Conversation captured. Review the extracted artifacts.");
        setCaptureTab("overview");
        return;
      }
      const result = await post("/sessions/" + s._id, {
        action,
        turn: s.messages?.length || 0,
        ...extra,
      });
      if (action === "reply") write("");
      if (action === "next" || result.status === "PROMPT_READY")
        setNotice("Prompt ready in Gemini. Review it and press Enter there.");
      if (result.status === "CONVERSATION_LINKED")
        setNotice("Private conversation linked. Capture is separate.");
      if (["shared", "capture", "paste"].includes(action))
        setNotice(
          "Read " +
            result.browserChat.fields.length +
            " matching fields. Review the checklist below.",
        );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  const missing = list.filter((t) => !find(t));
  if (captureTab === "verify")
    return (
      <Verification
        {...{ s, d, post, refresh }}
        back={() => setCaptureTab("")}
        capture={() => setCaptureTab("overview")}
      />
    );
  if (captureTab) {
    return (
      <div className="stack">
        <div className="row">
          <button onClick={() => setCaptureTab("")}>Back to session</button>
          {typedReqs.length > 0 && (
            <button onClick={() => setCaptureTab("verify")}>
              Verify artifacts
            </button>
          )}
          <Badge value={s.captureStatus || "NOT_STARTED"} />
        </div>
        <CaptureResults
          eventId={d.event._id}
          s={s}
          d={d}
          data={data}
          initialSection={captureTab}
          onChanged={refresh}
        />
      </div>
    );
  }
  return (
    <div className="conversation">
      <div className="stack">
        <section>
          <h2>Gemini session</h2>
          <p>
            {human(entry.kind)} · {entry.author} · Prompt v{s.promptVersion} ·{" "}
            {when(s.updatedAt)}
          </p>
          <AccountPicker
            data={data}
            author={entry.kind === "PARTICIPANT" ? entry.author : ""}
            disabled={
              !!busy ||
              cancelled ||
              !!(s.startedAt && s.accountId) ||
              entry.verified
            }
            accountId={s.accountId}
            select={(accountId) => send("account", { accountId })}
          />
          {!cancelled &&
            !s.startedAt &&
            !s.output &&
            !s.browserChat &&
            !s.messages.length &&
            !entry.verified && (
              <details>
                <summary>Edit creative direction</summary>
                <label>
                  Creative direction
                  <textarea
                    value={direction}
                    maxLength={500}
                    onChange={(e) => setDirection(e.target.value)}
                  />
                </label>
                <button
                  disabled={!!busy || !direction.trim()}
                  onClick={() => send("direction", { direction })}
                >
                  Update direction
                </button>
              </details>
            )}
          <div className="row">
            <button
              className="primary"
              disabled={!!busy || !s.accountId || cancelled}
              onClick={() => send(resume ? "resume" : "open")}
            >
              {resume ? "Resume Gemini" : "Open Gemini"}
            </button>
            <button
              disabled={!!busy || !s.accountId || cancelled}
              onClick={() => send("captureResponse")}
            >
              {s.lastCaptureId ? "Recapture" : "Capture Response"}
            </button>
            <button onClick={() => setCaptureTab("overview")}>
              Review Extraction
            </button>
            <button onClick={() => setCaptureTab("transcript")}>
              View Transcript
            </button>
            <button onClick={() => setCaptureTab("missing")}>
              Add Missing Artifact
            </button>
            <button
              onClick={() =>
                navigator.clipboard
                  .writeText(s.prompt)
                  .catch(() => setError("Copy the session prompt manually."))
              }
            >
              Copy session prompt
            </button>
          </div>
          {s.conversation?.url ? (
            <p>
              Private conversation · {s.conversation.url}{" "}
              <Copy value={s.conversation.url} />
            </p>
          ) : (
            <p>
              Check the prepared prompt and press Enter in Gemini. Keep the tab
              open until the private chat is linked.
            </p>
          )}
          {s.conversation?.shareUrl && (
            <p>Provided share URL · {s.conversation.shareUrl}</p>
          )}
          {!cancelled && !s.conversation?.url && (
            <details>
              <summary>Link existing conversation</summary>
              <label>
                Private Gemini URL
                <input
                  type="url"
                  placeholder="https://gemini.google.com/app/…"
                  value={privateUrl}
                  onChange={(e) => {
                    url(e.target.value);
                    confirmChat(false);
                  }}
                />
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => confirmChat(e.target.checked)}
                />
                I confirm this chat belongs to Response {s.responseNumber} and
                the selected account.
              </label>
              <button
                disabled={!!busy || !s.accountId || !confirmed || !privateUrl}
                onClick={() =>
                  send("link", { url: privateUrl.trim(), confirmed })
                }
              >
                Verify and link
              </button>
            </details>
          )}
          <details>
            <summary>Session prompt · v{s.promptVersion}</summary>
            <pre>{s.prompt}</pre>
          </details>
          <details>
            <summary>Status history</summary>
            {s.statusHistory?.map((x, i) => (
              <p key={i}>
                {when(x.at)} · {human(x.status)} {x.error}
              </p>
            ))}
          </details>
          {!entry.verified && s.status !== "CANCELLED" && (
            <>
              <label>
                Next message in the same Gemini tab
                <textarea
                  rows={2}
                  value={follow}
                  onChange={(e) => setFollow(e.target.value)}
                />
              </label>
              <div className="row">
                <button
                  disabled={!!busy || !s.accountId || !follow.trim()}
                  onClick={() => send("next", { message: follow })}
                >
                  Next · paste in Gemini
                </button>
              </div>
            </>
          )}
        </section>
        <section>
          <h2>2 · Import conversation</h2>
          {!entry.verified && s.status !== "CANCELLED" && (
            <>
              <div className="row">
                {" "}
                <button
                  disabled={!!busy || !s.accountId}
                  onClick={() => send("capture")}
                >
                  Import linked tab
                </button>
              </div>
              <label>
                Gemini share link
                <input
                  type="url"
                  placeholder="https://share.gemini.google/…"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                />
              </label>
              <button
                className="primary"
                disabled={!!busy || !s.accountId || !source.trim()}
                onClick={() => send("shared", { source: source.trim() })}
              >
                Import shared chat
              </button>
              <p>
                Import saves visible messages and links locally as drafts. Check
                the author and source. Upload original media separately.
              </p>
            </>
          )}
          {s.browserChat && (
            <div>
              <h3>
                Imported chat · {s.browserChat.fields.length} matched fields
              </h3>
              <p>
                {s.browserChat.images} image responses · {s.browserChat.music}{" "}
                music responses
                {s.browserChat.duration
                  ? " · " + Math.round(s.browserChat.duration) + " seconds"
                  : ""}
              </p>
              {audioReq &&
                s.browserChat.duration > audioReq.validation.maxDuration && (
                  <p role="alert">
                    Observed duration ({Math.round(s.browserChat.duration)}s)
                    exceeds requirement limit ({audioReq.validation.maxDuration}
                    s). Flagged for review.
                  </p>
                )}
              <details>
                <summary>View messages and links</summary>
                <button
                  onClick={() =>
                    navigator.clipboard
                      .writeText(JSON.stringify(s.browserChat.turns))
                      .catch(() => setError("Could not copy messages."))
                  }
                >
                  Copy messages as JSON
                </button>
                {[...new Set([s.browserChat.source, ...s.browserChat.links])]
                  .filter(Boolean)
                  .map((url) => (
                    <p key={url}>
                      <a href={url} target="_blank" rel="noreferrer">
                        {url}
                      </a>
                    </p>
                  ))}
                <div className="turns">
                  {s.browserChat.turns.map((t, i) => (
                    <article key={i}>
                      <b>{t.role === "user" ? "You" : "Gemini"}</b>
                      <pre>{t.content}</pre>
                    </article>
                  ))}
                </div>
              </details>
            </div>
          )}
        </section>
        <section>
          <h2>3 · Review artifacts</h2>
          {!artifacts.length && (
            <p>Import a conversation or add files to begin review.</p>
          )}
          {[
            "Text",
            "Prompts",
            "Links",
            "Images",
            "Audio",
            "Documents",
            "Other files",
          ].map((group) => {
            const files = artifacts.filter((a) => category(a) === group);
            return files.length ? (
              <div className="artifactGroup" key={group}>
                <h3>
                  {group} · {files.length}
                </h3>
                {files.map((a) => {
                  const t = a.title;
                  return (
                    <details key={a._id}>
                      <summary>
                        {t} · {a.verified ? "Verified" : "Review"}
                      </summary>
                      <pre>{a.text || a.url || a.file?.name}</pre>
                      {a.url && (
                        <div className="row">
                          <a href={a.url} target="_blank" rel="noreferrer">
                            Open link
                          </a>
                          <Copy value={a.url} />
                        </div>
                      )}
                      {a.file && storage("artifact", a)}
                      {a.text && <Copy value={a.text} label="Copy text" />}{" "}
                      {a.text && /generation prompt/i.test(t) && (
                        <button
                          onClick={() => {
                            setFollow(a.text);
                            setNotice(
                              "Next message prepared. Click Next to paste it in Gemini.",
                            );
                          }}
                        >
                          Use as next message
                        </button>
                      )}
                      {!a.verified && (
                        <button
                          disabled={!!busy}
                          onClick={async () => {
                            setBusy("review");
                            try {
                              await post("/artifacts/" + a._id + "/verify", {});
                            } catch (e) {
                              setError(e.message);
                            } finally {
                              setBusy("");
                            }
                          }}
                        >
                          Confirm ownership and verify
                        </button>
                      )}
                    </details>
                  );
                })}
              </div>
            ) : null;
          })}
        </section>
        <details className="glass">
          <summary>Advanced tools</summary>{" "}
          {!entry.verified && s.status !== "CANCELLED" && (
            <>
              {" "}
              <details>
                <summary>Paste a response and extract locally</summary>
                <label>
                  Gemini response with headings and links or exported messages
                  (JSON)
                  <textarea
                    rows={5}
                    value={pasted}
                    onChange={(e) => setPasted(e.target.value)}
                  />
                </label>
                <button
                  disabled={!!busy || !pasted.trim()}
                  onClick={() =>
                    send("paste", { source: source.trim(), output: pasted })
                  }
                >
                  Import pasted text
                </button>
              </details>
            </>
          )}
          {children} <h3>Separate API conversation</h3>
          <p>
            Extract from conversation sends the conversation and any imported
            chat to the configured AI provider for additional extraction.
          </p>
          <div className="turns" ref={chatWindow}>
            {history.map((m, i) => (
              <article key={i} className={m.role}>
                <b>{m.role === "user" ? "You" : "Gemini"}</b>
                <pre>{m.content}</pre>
              </article>
            ))}
          </div>
          {!entry.verified && s.status !== "CANCELLED" && (
            <>
              <textarea
                aria-label="Reply to Gemini"
                placeholder="Answer Gemini’s questions or request a refinement…"
                rows={4}
                value={message}
                disabled={!!busy}
                onChange={(e) => write(e.target.value)}
              />
              <div className="row">
                <button
                  className="primary"
                  disabled={!!busy || !message.trim()}
                  onClick={() => send("reply", { message })}
                >
                  Send reply
                </button>
                {!history.length && !s.browserChat ? (
                  <button disabled={!!busy} onClick={() => send("generate")}>
                    Generate with API
                  </button>
                ) : (
                  <button disabled={!!busy} onClick={() => send("extract")}>
                    Extract from conversation
                  </button>
                )}
                <button disabled={!!busy} onClick={() => send("remaining")}>
                  Generate remaining content
                </button>
                <button
                  disabled={!!busy}
                  onClick={() => {
                    if (confirm("Cancel this session?")) send("cancel");
                  }}
                >
                  Cancel session
                </button>
              </div>
            </>
          )}
        </details>
      </div>
      <section className="context">
        <h2>Verification</h2> {notice && <p role="status">{notice}</p>}
        {busy && <p role="status">Working…</p>}
        {(error || s.error) && <p role="alert">{error || s.error}</p>}
        {typedReqs.length > 0 ? (
          <div className="stack">
            <p>
              {s.verification?.verifiedIds?.length || 0} verified ·{" "}
              {human(s.verification?.status || "NOT_CHECKED")}
            </p>
            <button className="primary" onClick={() => setCaptureTab("verify")}>
              Verify artifacts
            </button>
            {s.verification?.snapshotId && (
              <button onClick={() => setCaptureTab("verify")}>
                View verified response
              </button>
            )}
          </div>
        ) : (
          <>
            <h3>
              {verified}/{list.length} verified ·{" "}
              {list.filter((t) => find(t) && !find(t).verified).length} awaiting
              review
            </h3>
            <progress
              aria-label="Verification progress"
              value={verified}
              max={list.length || 1}
            />
            <h3>Missing requirements · {missing.length}</h3>
            {missing.map((t) => (
              <p key={t} className="missing">
                {t}
              </p>
            ))}
            <div className="row">
              <button onClick={() => visit("Artifacts")}>
                Add files and links
              </button>
              {!entry.verified && (
                <button
                  disabled={!!busy || verified !== list.length || !list.length}
                  onClick={() => send("verify")}
                >
                  Verify response
                </button>
              )}
              {feedback && (
                <button onClick={() => visit("Forms")}>
                  Review feedback · {feedback.status}
                </button>
              )}
            </div>
          </>
        )}
        {entry.kind === "DEMONSTRATION" && (
          <details>
            <summary>Demonstration feedback preview</summary>
            {forms.feedback.map((f) => (
              <p key={f.id}>
                <b>{f.question}</b> ·{" "}
                {find(f.artifact)?.url ||
                  find(f.artifact)?.text ||
                  "Awaiting input"}
              </p>
            ))}
          </details>
        )}
      </section>
    </div>
  );
}
