"use client";
import { useState, useEffect, useRef } from "react";
export default function Conversation({
  s,
  entry,
  data,
  d,
  post,
  visit,
  forms,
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
  const accounts = data.accounts.filter(
    (a) =>
      a.isActive &&
      (entry.kind === "DEMONSTRATION" || entry.author === a.email),
  );
  const list = d.event.requirements.deliverables;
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
      const result = await post("/sessions/" + s._id, {
        action,
        turn: s.messages?.length || 0,
        ...extra,
      });
      if (action === "reply") write("");
      if (["next", "open"].includes(action))
        setNotice("Prompt ready in Gemini. Review it and press Enter there.");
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
  return (
    <div className="conversation">
      <details>
        <summary>Session prompt</summary>
        <pre>{s.prompt}</pre>
      </details>
      <div className="row">
        <label>
          Browser account
          <select
            disabled={!!busy}
            value={s.accountId || ""}
            onChange={(e) => send("account", { accountId: e.target.value })}
          >
            <option disabled value="">
              Select a profile to open Gemini
            </option>
            {accounts.map((a) => {
              const b = data.browsers.find((b) => b._id === a.browserId);
              return (
                <option key={a._id} value={a._id}>
                  {a.email} · {b?.name} / {b?.profileName} ·{" "}
                  {b?.connectionStatus}
                </option>
              );
            })}
          </select>
        </label>
        <button disabled={!!busy || !s.accountId} onClick={() => send("open")}>
          Open Gemini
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
      <p>
        Open Gemini fills the master prompt. Press Enter in Gemini to send. Wait
        for each response before continuing.
      </p>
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
            Import saves visible messages and links locally as drafts. Check the
            author and source. Upload original media separately.
          </p>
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
      {notice && <p role="status">{notice}</p>}
      {s.browserChat && (
        <div>
          <h3>Imported chat · {s.browserChat.fields.length} matched fields</h3>
          <p>
            {s.browserChat.images} image responses · {s.browserChat.music} music
            responses
            {s.browserChat.duration
              ? " · " + Math.round(s.browserChat.duration) + " seconds"
              : ""}
          </p>
          {s.browserChat.duration > 30 &&
            list.includes("Original motivational track") && (
              <p role="alert">
                Check the event duration limit before uploading this track.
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
            {s.browserChat.turns.map((t, i) => (
              <article key={i}>
                <b>{t.role === "user" ? "You" : "Gemini"}</b>
                <pre>{t.content}</pre>
              </article>
            ))}
          </details>
        </div>
      )}
      <h3>Separate API conversation</h3>
      <p>
        Extract from conversation sends the conversation and any imported chat
        to the configured AI provider for additional extraction.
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
      {busy && <p role="status">Working…</p>}
      {(error || s.error) && <p role="alert">{error || s.error}</p>}
      <h3>
        {verified}/{list.length} verified ·{" "}
        {list.filter((t) => find(t) && !find(t).verified).length} awaiting
        review
      </h3>
      <progress value={verified} max={list.length || 1} />
      {list.map((t) => {
        const a = find(t);
        return a ? (
          <details key={t}>
            <summary>
              {t} · {a.verified ? "Verified" : "Review"}
            </summary>
            <pre>{a.text || a.url || a.file?.name}</pre>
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
        ) : (
          <p key={t}>{t} · Missing</p>
        );
      })}
      <div className="row">
        <button onClick={() => visit("Artifacts")}>Add files and links</button>
        {!entry.verified && (
          <button
            disabled={!!busy || verified !== list.length || !list.length}
            onClick={() => send("verify")}
          >
            Verify entry
          </button>
        )}
        {feedback && (
          <button onClick={() => visit("Forms")}>
            Review feedback · {feedback.status}
          </button>
        )}
      </div>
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
    </div>
  );
}
