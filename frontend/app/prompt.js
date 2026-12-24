"use client";
import { useState } from "react";
import { Badge, Copy, when, human } from "./ui";
export default function Prompt({ d, post, view }) {
  const e = d.event,
    versions = d.Prompt;
  const [id, pick] = useState(""),
    [draft, edit] = useState(null),
    [other, compare] = useState(""),
    [busy, wait] = useState(""),
    [error, fail] = useState("");
  const p = versions.find((x) => x._id === id) || versions[0];
  const ready =
    e.approved &&
    !e.stale &&
    !!e.approvedVersion &&
    !!e.requirements?.artifacts?.length;
  const stale =
    p &&
    (p.status === "OUTDATED" ||
      e.stale ||
      (p.analysisVersion && p.analysisVersion !== e.approvedVersion));
  const text = draft ?? p?.text ?? "",
    dirty = p && text !== p.text;
  const progress = d.promptProgress?.step || busy;
  const status = progress
    ? "GENERATING"
    : error
      ? "FAILED"
      : dirty
        ? "DRAFT"
        : stale
          ? "OUTDATED"
          : p?.status || (p?.approved ? "APPROVED" : "DRAFT");
  function select(value) {
    if (dirty && !window.confirm("Discard your unsaved changes?")) return;
    pick(value);
    edit(null);
    fail("");
    compare("");
  }
  async function send(mode) {
    if (
      dirty &&
      mode !== "MANUAL" &&
      !window.confirm("Discard edits and generate another version?")
    )
      return;
    wait(
      mode === "APPROVE"
        ? "Checking approval"
        : "Preparing requirement context",
    );
    fail("");
    try {
      const result =
        mode === "APPROVE"
          ? await post("/prompts/" + p._id + "/approve", {})
          : await post("/prompts", {
              mode,
              baseVersion: e.approvedVersion,
              ...(mode === "MANUAL" ? { text, parent: p._id } : {}),
            });
      pick(result._id);
      edit(null);
      compare("");
    } catch (err) {
      fail(err.message);
    } finally {
      wait("");
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/markdown;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "master-v" + p.version + (dirty ? "-draft" : "") + ".md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  const previous = versions.find((x) => x._id === other);
  return (
    <>
      <section>
        <div className="row">
          <h2 className="grow">Master prompt</h2>
          <Badge value={status} />
        </div>
        <p>
          {e.name} ·{" "}
          {e.approvedVersion
            ? "Approved analysis v" + e.approvedVersion
            : "No versioned approval"}
        </p>
        {!ready && (
          <p className="warn">
            Approve current requirements with typed artifacts before generating.
            Existing versions remain readable.{" "}
            <button onClick={() => view("Requirements")}>
              Review requirements
            </button>
          </p>
        )}
        <div className="row">
          <button
            className="primary"
            disabled={!ready || !!progress}
            onClick={() => send("AI")}
          >
            {p ? "Regenerate with AI" : "Generate master prompt"}
          </button>
          <button disabled={!ready || !!progress} onClick={() => send("LOCAL")}>
            Use local template
          </button>
          {p && (
            <select
              aria-label="Prompt version"
              value={p._id}
              onChange={(x) => select(x.target.value)}
            >
              {versions.map((x) => (
                <option key={x._id} value={x._id}>
                  Version {x.version} · {x.mode || "Legacy"} ·{" "}
                  {human(x.status || (x.approved ? "Approved" : "Draft"))}
                </option>
              ))}
            </select>
          )}
        </div>
        <div role="status">{progress}</div>
        {error && <p role="alert">Generation or save failed · {error}</p>}
      </section>
      {p && (
        <div className="promptGrid">
          <section>
            <h2>
              {p.title || "Master prompt"} · v{p.version}
            </h2>
            <p>
              {p.provider} {p.model} · {when(p.generatedAt || p.createdAt)}{" "}
              {p.analysisVersion && "· Analysis v" + p.analysisVersion}
            </p>
            {p.approvedAt && <p>Approved {when(p.approvedAt)}</p>}
            <div className="row">
              <Copy value={text} label="Copy prompt" />
              <button onClick={download}>Download Markdown</button>
            </div>
            <label>
              Prompt editor
              <textarea
                aria-label="Prompt editor"
                rows={22}
                value={text}
                maxLength={64000}
                readOnly={!ready || !!stale || !p.analysisVersion || !!progress}
                onChange={(x) => edit(x.target.value)}
              />
            </label>
            {dirty && (
              <p className="warn">
                Coverage paused. Save a new version to recheck removed or
                changed instructions.
              </p>
            )}
            <div className="row">
              <button
                disabled={!dirty || !text.trim() || !!progress}
                onClick={() => send("MANUAL")}
              >
                Save and revalidate
              </button>
              <button
                className="primary"
                disabled={
                  !ready ||
                  !!stale ||
                  !!progress ||
                  dirty ||
                  p.approved ||
                  !p.analysisVersion ||
                  !!p.validationErrors?.length
                }
                onClick={() => send("APPROVE")}
              >
                Approve prompt
              </button>
            </div>
            <details>
              <summary>Preview complete prompt</summary>
              <pre>{text}</pre>
            </details>
            {versions.length > 1 && (
              <>
                <label>
                  Compare with
                  <select
                    value={other}
                    onChange={(x) => compare(x.target.value)}
                  >
                    <option value="">Choose version</option>
                    {versions
                      .filter((x) => x !== p)
                      .map((x) => (
                        <option key={x._id} value={x._id}>
                          Version {x.version} · {x.mode || "Legacy"}
                        </option>
                      ))}
                  </select>
                </label>
                {previous && (
                  <>
                    <h3>Changes from version {previous.version}</h3>
                    {[
                      ["Removed", previous.text, text],
                      ["Added", text, previous.text],
                    ].map(([label, a, b]) => (
                      <details open key={label}>
                        <summary>{label}</summary>
                        <pre>
                          {a
                            .split("\n")
                            .filter((l) => !b.split("\n").includes(l))
                            .join("\n") || "None"}
                        </pre>
                      </details>
                    ))}
                  </>
                )}
              </>
            )}
          </section>
          <section>
            <h2>Requirement coverage</h2>
            <p>
              Current tools ·{" "}
              {e.requirements?.tools?.join(", ") || "None listed"}
            </p>
            {dirty ? (
              <p>Revalidate this draft first.</p>
            ) : (
              <>
                {stale && (
                  <p className="warn">
                    Historical coverage only. Generate a current version.
                  </p>
                )}
                {[...(p.validationErrors || []), ...(p.warnings || [])].map(
                  (w, i) => (
                    <p className="warn" key={i}>
                      {w}
                    </p>
                  ),
                )}
                {!p.coverage?.length ? (
                  <p>No coverage report for this legacy version.</p>
                ) : (
                  <>
                    <p>
                      Coverage measures instructions. Files, links and personal
                      answers still require collection.
                    </p>
                    {p.coverage.map((a, i) => (
                      <details key={i}>
                        <summary>
                          {a.title} <Badge value={a.status} />
                        </summary>
                        <p>
                          {a.id} · {a.type} · {a.section || "No section"}
                        </p>
                        <p>{a.method}</p>
                        {Object.entries(a.validation || {}).map(([k, v]) => (
                          <p key={k}>
                            {k} · {String(v)}
                          </p>
                        ))}
                      </details>
                    ))}
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
