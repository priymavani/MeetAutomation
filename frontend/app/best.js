"use client";
import { useEffect, useState } from "react";
import { Account, Setup, Mappings } from "./forms";
import { request, notify, run } from "./state";
import { Badge, when, human, Empty } from "./ui";
const tabs = [
  "Compare entries",
  "Criteria",
  "Selection",
  "Event evidence",
  "Form mapping",
  "Draft",
  "Final review",
];
const read = (v) =>
  typeof v === "object" ? JSON.stringify(v) : String(v ?? "—");
const save = (filename, blob) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
const toText = (rows) =>
  rows
    .filter((r) => !r.hidden)
    .map((r) => r.question + "\n" + read(r.value))
    .join("\n\n");
const copy = (v) =>
  run(async () => {
    await navigator.clipboard.writeText(v);
    notify("Copied");
  });
function Rubric({ x, act, d, post }) {
  const [v, set] = useState(
    x.history.find(
      (r) => r.action === "rubric" && r.analysis === d.event.approvedVersion,
    ) || x.rule,
  );
  const change = (k, val) => set({ ...v, [k]: val });
  const edit = (i, p) =>
    change(
      "criteria",
      v.criteria.map((c, j) => (j === i ? { ...c, ...p } : c)),
    );
  const total = v.criteria.reduce((a, c) => a + c.weight, 0);
  return (
    <section className="glass stack">
      <h3>Evaluation criteria</h3>
      <details>
        <summary>Official criteria and version history</summary>
        {d.event.requirements?.criteria?.map((k, i) => (
          <p key={i}>{k}</p>
        ))}
        {x.history
          .filter((r) => ["suggestions", "rubric"].includes(r.action))
          .map((r) => (
            <button
              key={r.version}
              onClick={() => change("criteria", r.criteria)}
            >
              Load v{r.version} · {r.approve ? "Approved" : human(r.action)}
            </button>
          ))}
      </details>
      <button
        onClick={() =>
          run(async () => {
            if (
              confirm(
                "Send only the approved event theme to the AI provider? Confirm it contains no personal information. Suggestions replace the unsaved criteria for review.",
              )
            )
              change(
                "criteria",
                (await post("/suggest", { confirmed: true })).criteria,
              );
          })
        }
      >
        Suggest criteria with AI
      </button>
      <p>
        {x.rule.approve
          ? "Approved version " + x.rule.version
          : "Review these suggestions before scoring."}{" "}
        Scores use a ten-point scale.
      </p>
      {v.criteria.map((c, i) => (
        <div className="mapRow" key={c.id}>
          <label>
            {human(c.origin || "User")} criterion {i + 1}
            <textarea
              value={c.description}
              onChange={(e) =>
                edit(i, { description: e.target.value, origin: "USER" })
              }
            />
          </label>
          <div className="row">
            {["weight", "minimum"].map((k) => (
              <label key={k}>
                {k === "weight" ? "Weight (%)" : "Minimum"}
                <input
                  type="number"
                  min="0"
                  max={k === "weight" ? 100 : 10}
                  step=".01"
                  value={c[k]}
                  onChange={(e) => edit(i, { [k]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          <div>
            <label>
              <input
                type="checkbox"
                checked={c.mandatory}
                onChange={(e) => edit(i, { mandatory: e.target.checked })}
              />{" "}
              Enforce minimum
            </label>
            <button
              onClick={() =>
                change(
                  "criteria",
                  v.criteria.filter((_, j) => i !== j),
                )
              }
            >
              Remove
            </button>
          </div>
        </div>
      ))}
      <div className="row">
        <strong>Weight {Math.round(total * 100) / 100}% of 100%</strong>
        <button
          onClick={() =>
            change("criteria", [
              ...v.criteria,
              {
                id: "c" + Date.now(),
                description: "",
                weight: 1,
                minimum: 0,
                mandatory: false,
              },
            ])
          }
        >
          Add criterion
        </button>
        <button
          disabled={!v.criteria.length}
          onClick={() => {
            const w = Math.floor(10000 / v.criteria.length);
            change(
              "criteria",
              v.criteria.map((c, i) => ({
                ...c,
                weight: (i ? w : 10000 - w * (v.criteria.length - 1)) / 100,
              })),
            );
          }}
        >
          Equal weights
        </button>
      </div>
      <h3>Eligibility and event requirements</h3>
      {[
        ...(d.event.requirements?.participation || []),
        ...(d.event.requirements?.nomination || []),
      ].map((s, i) => (
        <p key={i}>{s}</p>
      ))}
      <div className="row">
        {["pre", "feedback", "attendance"].map((k, i) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={v[k]}
              onChange={(e) => change(k, e.target.checked)}
            />{" "}
            Require {["pre-survey", "feedback", "participation"][i]}{" "}
            confirmation
          </label>
        ))}
      </div>
      <label>
        Required event evidence categories, one per line
        <textarea
          value={v.proof.join("\n")}
          onChange={(e) => change("proof", e.target.value.split("\n"))}
        />
      </label>
      <label>
        Nomination deadline
        <input
          type="date"
          value={v.deadline}
          onChange={(e) => change("deadline", e.target.value)}
        />
      </label>
      <div className="row">
        {[false, true].map((approve) => (
          <button
            key={String(approve)}
            className={approve ? "primary" : ""}
            onClick={() => {
              if (
                !approve ||
                confirm(
                  "I checked the official criteria, eligibility and evidence rules. Approving a new version requires fresh scores. Continue?",
                )
              )
                act("rubric", {
                  criteria: v.criteria,
                  proof: v.proof.filter((t) => t.trim()),
                  deadline: v.deadline,
                  pre: v.pre,
                  feedback: v.feedback,
                  attendance: v.attendance,
                  approve,
                  confirmed: approve,
                });
            }}
          >
            {approve ? "Approve rubric" : "Save rubric version"}
          </button>
        ))}
      </div>
    </section>
  );
}
function Manual({ entry: a, x, act }) {
  const [form, set] = useState({
    entryId: a.entryId,
    rubricVersion: x.rule.version,
    confidence: a.score?.confidence || "MEDIUM",
    criteria: x.rule.criteria.map(
      (c) =>
        a.score?.criteria.find((r) => r.criterionId === c.id) || {
          criterionId: c.id,
          maxScore: 10,
          score: "",
          reason: "",
          evidenceReferences: [],
        },
    ),
    ...Object.fromEntries(
      ["strengths", "weaknesses", "missingEvidence", "recommendations"].map(
        (k) => [k, a.score?.[k]?.join("\n") || ""],
      ),
    ),
  });
  const update = (i, row) =>
    set({
      ...form,
      criteria: form.criteria.map((r, j) => (j === i ? { ...r, ...row } : r)),
    });
  return (
    <details>
      <summary>Manual scoring and corrections</summary>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          act("evaluate", {
            ids: [a.entryId],
            mode: "MANUAL",
            evaluation: Object.fromEntries(
              Object.entries(form).map(([k, v]) => [
                k,
                [
                  "strengths",
                  "weaknesses",
                  "missingEvidence",
                  "recommendations",
                ].includes(k)
                  ? v.split("\n").filter(Boolean)
                  : v,
              ]),
            ),
          });
        }}
      >
        {form.criteria.map((r, i) => (
          <fieldset key={r.criterionId}>
            <legend>{x.rule.criteria[i].description}</legend>
            <label>
              Score out of 10
              <input
                type="number"
                min="0"
                max="10"
                step=".1"
                required
                value={r.score}
                onChange={(e) => update(i, { score: Number(e.target.value) })}
              />
            </label>
            <label>
              Evidence-based reason
              <textarea
                required
                value={r.reason}
                onChange={(e) => update(i, { reason: e.target.value })}
              />
            </label>
            {a.artifacts.map((p) => (
              <label key={p.artifactId}>
                <input
                  type="checkbox"
                  checked={r.evidenceReferences.includes(p.requirementId)}
                  onChange={(e) =>
                    update(i, {
                      evidenceReferences: e.target.checked
                        ? [...r.evidenceReferences, p.requirementId]
                        : r.evidenceReferences.filter(
                            (k) => k !== p.requirementId,
                          ),
                    })
                  }
                />{" "}
                {p.title || p.requirementId}
              </label>
            ))}
          </fieldset>
        ))}
        {["strengths", "weaknesses", "missingEvidence", "recommendations"].map(
          (k) => (
            <label key={k}>
              {k === "missingEvidence" ? "Missing evidence" : human(k)} · one
              per line
              <textarea
                value={form[k]}
                onChange={(e) => set({ ...form, [k]: e.target.value })}
              />
            </label>
          ),
        )}
        <label>
          Confidence
          <select
            value={form.confidence}
            onChange={(e) => set({ ...form, confidence: e.target.value })}
          >
            {["LOW", "MEDIUM", "HIGH"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <button>Save evaluation</button>
      </form>
    </details>
  );
}
function Work({ a, storage }) {
  return (
    <div className="stack">
      {a.artifacts.map((p) => (
        <details key={p.artifactId}>
          <summary>
            {p.title || p.requirementId} · {p.status}
          </summary>
          <p>{p.value.text}</p>
          {p.value.url && (
            <a href={p.value.url} target="_blank" rel="noreferrer">
              Open verified link
            </a>
          )}
          {p.value.file &&
            storage("artifact", { file: p.value.file, _id: p.artifactId })}
        </details>
      ))}
    </div>
  );
}
function Score({ s, x }) {
  if (!s) return <p>Awaiting evaluation</p>;
  const rule = x.history.find((r) => r.version === s.rubricVersion);
  return (
    <div className="stack">
      <div className="row">
        <strong>{s.total} / 100</strong>
        <Badge value={s.mode} />
        <small>
          v{s.version} · {when(s.createdAt)} · {s.confidence}
        </small>
      </div>
      {s.criteria.map((r) => (
        <div key={r.criterionId}>
          <b>
            {rule?.criteria.find((c) => c.id === r.criterionId)?.description} ·{" "}
            {r.score}/10
          </b>
          <p>{r.reason}</p>
          <sub>{r.evidenceReferences.join(" · ")}</sub>
        </div>
      ))}
      {[
        "strengths",
        "weaknesses",
        "missingEvidence",
        "recommendations",
        "unmet",
      ].map(
        (k, i) =>
          s[k]?.length > 0 && (
            <p key={k}>
              <b>
                {
                  [
                    "Strengths",
                    "Weaknesses",
                    "Missing evidence",
                    "Recommendations",
                    "Below minimum",
                  ][i]
                }
              </b>{" "}
              · {s[k].join(" · ")}
            </p>
          ),
      )}
    </div>
  );
}
function Compare(props) {
  const { x, act, storage, go } = props;
  const [filter, set] = useState("All"),
    [order, sort] = useState("Score"),
    [ids, select] = useState([]);
  const list = x.list
    .filter(
      (a) =>
        filter === "All" ||
        (filter === "Eligible" && a.eligible) ||
        (filter === "Missing evidence" && a.reasons.length) ||
        (filter === "Selected" && ids.includes(a.entryId)),
    )
    .sort((a, b) =>
      order === "Score"
        ? (b.score?.total ?? -1) - (a.score?.total ?? -1) ||
          a.entryId.localeCompare(b.entryId)
        : a.title.localeCompare(b.title),
    );
  function ai(items) {
    if (
      confirm(
        "Send the approved theme, rubric and redacted creative text for these entries to your configured AI provider? Confirm authorization and check that no personal details remain in the source material.",
      )
    )
      act("evaluate", { ids: items, mode: "AI", confirmed: true });
  }
  return (
    <>
      <section className="glass row">
        <select
          aria-label="Filter entries"
          value={filter}
          onChange={(e) => set(e.target.value)}
        >
          {["All", "Eligible", "Missing evidence", "Selected"].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select
          aria-label="Order entries"
          value={order}
          onChange={(e) => sort(e.target.value)}
        >
          <option>Score</option>
          <option>Title</option>
        </select>
        <button disabled={!ids.length} onClick={() => set("Selected")}>
          Compare selected ({ids.length})
        </button>
        {x.rule.approve ? (
          <button
            disabled={!x.list.some((a) => a.eligible)}
            onClick={() =>
              ai(x.list.filter((a) => a.eligible).map((a) => a.entryId))
            }
          >
            Evaluate eligible entries with AI
          </button>
        ) : (
          <button onClick={() => go(1)}>Review criteria first</button>
        )}
      </section>
      {!list.length && (
        <Empty>
          No matching entries. Finalize participant work in Responses to begin.
        </Empty>
      )}
      <div className="bestGrid">
        {list.map((a) => (
          <section className="glass stack" key={a.entryId}>
            <div className="row">
              <label>
                <input
                  type="checkbox"
                  checked={ids.includes(a.entryId)}
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...ids, a.entryId]
                        : ids.filter((id) => a.entryId !== id),
                    )
                  }
                />{" "}
                Response {a.number || "—"}
              </label>
              <Badge value={a.category} />
            </div>
            <h3>{a.title}</h3>
            <p>
              {a.name} {a.email}
            </p>
            {a.snapshotVersion && <small>Snapshot v{a.snapshotVersion}</small>}
            {a.reasons.map((s, i) => (
              <p className="warn" key={i}>
                {s}
              </p>
            ))}
            {a.memberId && (
              <button
                onClick={() => {
                  const reference = prompt(
                    "Enter the genuine participation record or correction reference.",
                  );
                  if (reference)
                    act("attendance", {
                      memberId: a.memberId,
                      confirmed: !a.attended,
                      reference,
                    });
                }}
              >
                {a.attended
                  ? "Withdraw participation confirmation"
                  : "Confirm observed participation"}
              </button>
            )}
            <Work {...{ a, storage }} />
            <Score s={a.score} x={x} />
            {a.eligible && x.rule.approve && (
              <>
                <Manual
                  key={x.rule.version + "-" + a.score?.version}
                  entry={a}
                  {...props}
                />
                <div className="row">
                  <button onClick={() => ai([a.entryId])}>
                    {a.score ? "Re-evaluate" : "Evaluate"} with AI
                  </button>
                  <button
                    className="primary"
                    disabled={!a.score || a.score.unmet.length > 0}
                    onClick={() => {
                      const reason = prompt(
                        "Why is this your best entry? Changing entries invalidates the current nomination.",
                      );
                      if (reason)
                        act(
                          "selection",
                          { action: "select", entryId: a.entryId, reason },
                          2,
                        );
                    }}
                  >
                    Select as best entry
                  </button>
                </div>
              </>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
function Proofs({ x, act, path, reload, storage, d }) {
  const [category, set] = useState(x.rule.proof[0] || ""),
    [description, describe] = useState(""),
    [url, link] = useState(""),
    [group, pick] = useState(""),
    [requirements, relate] = useState(""),
    [busy, wait] = useState(false);
  const fields = {
    category,
    description,
    ...(group ? { group } : {}),
    requirements,
  };
  function upload(files) {
    run(async () => {
      if (group && files.length !== 1) throw Error("Choose one replacement.");
      wait(true);
      try {
        let seq = x.seq;
        for (const f of files) {
          const r = await fetch(
            "http://127.0.0.1:" +
              (localStorage.port || 4100) +
              path +
              "/upload?" +
              new URLSearchParams({ ...fields, name: f.name, seq }),
            {
              method: "POST",
              headers: {
                "x-meet": "1",
                "Content-Type": "application/octet-stream",
              },
              body: f,
            },
          );
          const v = await r.json();
          if (!r.ok) throw Error(v.error);
          seq = v.version;
        }
        pick("");
      } finally {
        wait(false);
        await reload();
      }
    });
  }
  return (
    <>
      <section className="glass stack">
        <h3>Event evidence</h3>
        <p>
          Minimum {d.event.requirements?.minimumEvidence || 0} ·{" "}
          {x.rule.proof.join(", ") || "Use the organizer’s requirements"}
        </p>
        <div className="bestGrid">
          <label>
            Category
            <input
              list="categories"
              value={category}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <datalist id="categories">
            {x.rule.proof.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </datalist>
          <label>
            Description
            <input
              value={description}
              onChange={(e) => describe(e.target.value)}
            />
          </label>
          <label>
            Related requirement IDs, comma separated
            <input
              value={requirements}
              onChange={(e) => relate(e.target.value)}
            />
          </label>
          <label>
            Version
            <select value={group} onChange={(e) => pick(e.target.value)}>
              <option value="">New evidence</option>
              {x.proofs.map((p) => (
                <option key={p.group} value={p.group}>
                  Replace {p.description}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label
          className="drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!busy) upload([...e.dataTransfer.files]);
          }}
        >
          Drop organizer files here · 24 MiB each
          <input
            type="file"
            multiple
            disabled={busy}
            onChange={(e) => upload([...e.target.files])}
          />
        </label>
        <label>
          Permanent HTTPS link
          <input
            type="url"
            value={url}
            onChange={(e) => link(e.target.value)}
          />
        </label>
        <button
          disabled={!url || busy}
          onClick={() => act("link", { ...fields, url })}
        >
          Attach link
        </button>
      </section>
      {!x.proofs.length && (
        <Empty>
          No event evidence yet. Add genuine files or links for this event.
        </Empty>
      )}
      <div className="bestGrid">
        {x.proofs.map((p) => {
          const update = (action, more) =>
            act("proof", { action, proofId: p._id, ...more });
          return (
            <section className="glass stack" key={p._id}>
              <div className="row">
                <h3>
                  {p.category} · v{p.revision}
                </h3>
                <Badge
                  value={
                    p.archived
                      ? "Archived"
                      : p.verified
                        ? "Verified"
                        : "Review required"
                  }
                />
              </div>
              <p>{p.description}</p>
              {p.file ? (
                storage("proof", p)
              ) : (
                <a href={p.url} target="_blank" rel="noreferrer">
                  Review link · {p.access || "Unchecked"}
                </a>
              )}
              <div className="row">
                {!p.archived && (
                  <>
                    {p.url && (
                      <button onClick={() => update("check")}>
                        Check access
                      </button>
                    )}
                    <button
                      onClick={() => {
                        const value = prompt("Evidence category", p.category);
                        if (value)
                          update("edit", {
                            category: value,
                            description: p.description,
                          });
                      }}
                    >
                      Change category
                    </button>
                    {!p.verified && (
                      <button
                        onClick={() =>
                          confirm(
                            "I checked this original item, its category, access and permission to use it for this event.",
                          ) && update("verify", { confirmed: true })
                        }
                      >
                        Verify evidence
                      </button>
                    )}
                  </>
                )}
                <button
                  onClick={() => update(p.archived ? "restore" : "archive")}
                >
                  {p.archived ? "Restore" : "Archive"}
                </button>
              </div>
              <details>
                <summary>Version history</summary>
                {x.history
                  .filter((r) => r.group === p.group)
                  .map((r) => (
                    <p key={r.version}>
                      v{r.revision} · {when(r.createdAt)} · {r.category} ·{" "}
                      {r.file?.hash || r.url}
                    </p>
                  ))}
              </details>
            </section>
          );
        })}
      </div>
    </>
  );
}
function Checklist({ x, go }) {
  const done = x.checks.filter((c) => c.state === "Complete").length;
  const total = x.checks.filter((c) =>
    ["Complete", "Blocking"].includes(c.state),
  ).length;
  return (
    <section className="glass stack">
      <h3>
        Readiness · {done} of {total} checks passed
      </h3>
      <progress max={total || 1} value={done} />
      {x.checks.map((c, i) => (
        <div className="row" key={i}>
          <Badge value={c.state} />
          <span className="grow">{c.title}</span>
          {c.state !== "Complete" && (
            <button onClick={() => go(c.tab)}>{tabs[c.tab]}</button>
          )}
        </div>
      ))}
    </section>
  );
}
function ManualAnswers({ x, act }) {
  const [values, set] = useState(x.values || {});
  const questions = x.rows.filter((r) => r.sourceType === "ANSWER");
  if (!questions.length) return null;
  return (
    <section className="glass stack">
      <h3>Manual answers</h3>
      <p>
        Use genuine responses only. For lists and grids enter JSON. For files
        enter the original filename.
      </p>
      {questions.map((r) => (
        <label key={r.id}>
          {r.question}
          <textarea
            value={read(values[r.id]?.value ?? "")}
            onChange={(e) =>
              set({
                ...values,
                [r.id]: {
                  value: e.target.value,
                  state: "CONFIRMED",
                  origin: "TRANSCRIBED",
                },
              })
            }
          />
        </label>
      ))}
      <button
        onClick={() =>
          run(() => {
            if (confirm("I checked these answers with their source."))
              return act("answers", {
                confirmed: true,
                values: Object.fromEntries(
                  questions
                    .filter((r) => values[r.id]?.value)
                    .map((r) => {
                      const a = values[r.id];
                      return [
                        r.id,
                        {
                          ...a,
                          value:
                            ["checkbox", "grid", "checkbox_grid"].includes(
                              r.type,
                            ) && typeof a.value === "string"
                              ? JSON.parse(a.value)
                              : a.value,
                        },
                      ];
                    }),
                ),
              });
          })
        }
      >
        Save confirmed answers
      </button>
    </section>
  );
}
function Draft(props) {
  const { x, act, tab, go, data, path, storage } = props;
  const [version, pick] = useState(""),
    [receipt, enter] = useState("");
  const current = x.versions[0],
    record = x.versions.find((r) => r.version === Number(version)) || current;
  const rows = record?.rows || x.rows,
    archived = record !== current,
    final = tab === 6;
  const draft = (action, more) => act("draft", { action, ...more });
  const winner = x.list.find((a) => a.entryId === x.winner);
  const pack = (details) =>
    run(async () => {
      if (
        details &&
        !confirm(
          "Include participant answers, selection notes, verified files and evidence links? Check authorization and every item below before exporting.",
        )
      )
        return;
      const res = await request(path + "/package", "POST", {
        seq: x.seq,
        details,
        confirmed: details,
      });
      save("nomination.zip", await res.blob());
    });
  return (
    <>
      <Checklist {...props} />
      {!final && (
        <ManualAnswers
          {...props}
          key={x.mapping + "-" + x.selection?.version}
        />
      )}
      <section className="glass stack">
        <div className="row">
          <h3 className="grow">
            {final ? "Final review" : "Nomination draft"}
          </h3>
          <Badge value={x.status} />
        </div>
        {x.status === "STALE" && (
          <p className="warn">
            Source data changed. This saved version is out of date. Check the
            selection and mapping before regenerating.
          </p>
        )}
        {final && (
          <>
            <p>
              Participant · {winner?.name} {winner?.email}
            </p>
            <p>
              Submitting account · {x.account?.email || "Choose an organizer"} ·{" "}
              {
                data.browsers.find((b) => b._id === x.account?.browserId)
                  ?.profileName
              }{" "}
              · {x.online ? "Connected" : "Offline"}
            </p>
            {winner && (
              <>
                <h3>{winner.title}</h3>
                <Work a={winner} storage={storage} />
              </>
            )}
            <h3>Verified event evidence</h3>
            {x.proofs
              .filter((p) => p.verified && !p.archived)
              .map((p) => (
                <div key={p._id}>
                  {p.category} · {p.description}
                  {p.file ? (
                    storage("proof", p)
                  ) : (
                    <a href={p.url} target="_blank" rel="noreferrer">
                      {" "}
                      View evidence
                    </a>
                  )}
                </div>
              ))}
          </>
        )}
        {!final && (
          <div className="row">
            <button
              onClick={() => draft("generate")}
              disabled={!x.mapping || !winner || x.submitted}
            >
              {current ? "Regenerate draft" : "Generate draft"}
            </button>
            <button disabled={!current} onClick={() => draft("validate")}>
              Revalidate draft
            </button>
            <button
              className="primary"
              disabled={archived || x.status !== "DRAFT_CREATED"}
              onClick={() =>
                confirm("Approve this current draft and its sources?") &&
                draft("approve", { confirmed: true })
              }
            >
              Approve draft
            </button>
            {current && (
              <select
                aria-label="Draft version"
                value={version}
                onChange={(e) => pick(e.target.value)}
              >
                <option value="">Current v{current.version}</option>
                {x.versions.slice(1).map((v) => (
                  <option key={v.version} value={v.version}>
                    Compare v{v.version} with current
                  </option>
                ))}
              </select>
            )}
            {archived && (
              <button
                onClick={() =>
                  confirm(
                    "Create a new revision using these manual answers and current verified sources?",
                  ) &&
                  draft("restore", { confirmed: true, version: record.version })
                }
              >
                Restore as new version
              </button>
            )}
          </div>
        )}
        {!rows.length && (
          <Empty>
            Confirm an eligible selection and approve the form mapping to
            prepare answers.
          </Empty>
        )}
        {record && (
          <div className="row">
            <small>
              v{record.version} · Schema {record.schemaVersion} · Mapping{" "}
              {record.mappingVersion} · {when(record.createdAt)}
            </small>
            {["json", "text"].map((k) => (
              <button
                key={k}
                onClick={() =>
                  confirm(
                    "This download contains participant answers. Confirm permission to export them.",
                  ) &&
                  save(
                    "answers." + (k === "text" ? "txt" : "json"),
                    new Blob([
                      k === "json"
                        ? JSON.stringify(record, null, 2)
                        : toText(rows),
                    ]),
                  )
                }
              >
                Export {k}
              </button>
            ))}
          </div>
        )}
        {rows.map((r) => (
          <div className="mapRow" key={r.id}>
            <b>
              {r.question}
              {r.required ? " *" : ""}
            </b>
            <div>
              {r.hidden ? "Skipped by condition" : read(r.value)}
              <sub>
                {r.source} · {r.sourcePath}{" "}
                {r.proof?.artifactVersion &&
                  "· Artifact v" + r.proof.artifactVersion}
              </sub>
              {archived && (
                <p>
                  Current ·{" "}
                  {read(current.rows.find((a) => a.id === r.id)?.value)}
                </p>
              )}
              {x.status === "STALE" && (
                <p>
                  New source · {read(x.rows.find((a) => a.id === r.id)?.value)}
                </p>
              )}
            </div>
            <div className={r.error ? "warn" : ""}>
              {r.error ||
                (r.hidden ? "Skipped" : r.manual ? "Manual action" : "Valid")}
              {!r.hidden && r.value != null && (
                <button onClick={() => copy(read(r.value))}>Copy</button>
              )}
            </div>
          </div>
        ))}
        {!final ? (
          <button onClick={() => go(6)}>Continue to final review</button>
        ) : (
          <>
            <p>
              Review uploads, additional sections and all answers in the
              browser. Submit personally only after checking the active account.
            </p>
            {x.status !== "STALE" && x.flow?.message && (
              <p role="status">{x.flow.message}</p>
            )}
            {x.flow?.manual?.map((m, i) => (
              <p key={i} className="warn">
                {m}
              </p>
            ))}
            <div className="row">
              <button
                onClick={() =>
                  act("form-inspect", { accountId: x.account?.accountId })
                }
                disabled={!x.online || x.submitted}
              >
                Open nomination form and inspect
              </button>
              <button
                className="primary"
                disabled={
                  !x.online ||
                  x.submitted ||
                  !x.flow?.approvedAt ||
                  x.status === "STALE" ||
                  x.status === "PREPARING" ||
                  x.status === "SUBMISSION_UNCONFIRMED"
                }
                onClick={() =>
                  confirm(
                    "Prepare this reviewed draft in its existing tab or a new tab? Google may save entered answers.",
                  ) && draft("prepare", { accountId: x.account.accountId })
                }
              >
                {x.status === "APPROVED"
                  ? "Prepare nomination form"
                  : "Resume preparation"}
              </button>
              <button
                onClick={() =>
                  copy(
                    toText(
                      rows.filter(
                        (r) => r.manual || x.flow?.manual?.includes(r.question),
                      ),
                    ),
                  )
                }
              >
                Copy remaining answers
              </button>
              <button onClick={() => draft("validate")}>
                Revalidate draft
              </button>
              <button onClick={() => pack(false)}>
                Export redacted package
              </button>
              <button onClick={() => pack(true)}>
                Export authorized files and answers
              </button>
              {["MANUAL_ACTION_REQUIRED", "READY_FOR_FINAL_REVIEW"].includes(
                x.status,
              ) && (
                <button
                  onClick={() =>
                    confirm(
                      "I checked all answers and completed required manual actions in the browser.",
                    ) && draft("review", { confirmed: true })
                  }
                >
                  Mark reviewed
                </button>
              )}
            </div>
            {x.status === "SUBMISSION_UNCONFIRMED" && (
              <>
                <label>
                  Actual receipt reference
                  <input
                    value={receipt}
                    onChange={(e) => enter(e.target.value)}
                  />
                </label>
                <button
                  disabled={!receipt.trim()}
                  onClick={() =>
                    confirm(
                      "I personally observed the actual submission confirmation and checked this receipt.",
                    ) && draft("submit", { confirmed: true, receipt })
                  }
                >
                  Record submission confirmation
                </button>
              </>
            )}
            {x.submitted && (
              <p>
                Organizer confirmed submission · {when(x.flow.submittedAt)} ·{" "}
                {x.flow.receipt}
              </p>
            )}
          </>
        )}
      </section>
      {final && (
        <section className="glass stack">
          <h3>Review history</h3>
          {x.history.map((r) => (
            <details key={r.version}>
              <summary>
                {r.version} · {human(r.action)} · {r.state || r.mode || ""} ·{" "}
                {when(r.createdAt)}
              </summary>
              {r.action === "evaluation" ? (
                <Score x={x} s={r} />
              ) : (
                <pre>{JSON.stringify(r, null, 2)}</pre>
              )}
            </details>
          ))}
        </section>
      )}
    </>
  );
}
export function Best(props) {
  const { path: base, d, data, refresh, storage } = props,
    path = base + "/best";
  const [x, set] = useState(),
    [tab, go] = useState(0),
    [error, fail] = useState(""),
    [account, pick] = useState("");
  useEffect(() => {
    let active = true;
    request(path)
      .then((r) => r.json())
      .then((v) => {
        if (active) set(v);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [path, d]);
  async function reload() {
    await refresh();
    set(await (await request(path)).json());
  }
  if (!x)
    return <p role="status">{error || "Checking entries and evidence…"}</p>;
  async function post(route, b) {
    try {
      fail("");
      const result = await (
        await request(path + route, "POST", {
          ...b,
          seq: x.seq,
          selection: x.selection?._id,
        })
      ).json();
      await reload();
      notify(result.payload?.message || "Review updated");
      return result;
    } catch (e) {
      fail(e.message);
      throw e;
    }
  }
  const act = (action, b, next) =>
    run(async () => {
      await post("/" + action, b);
      if (next !== undefined) go(next);
    });
  const shared = {
    ...props,
    x,
    path,
    tab,
    act,
    post,
    go,
    reload,
    kind: "nomination",
  };
  const selected = x.list.find(
    (a) =>
      a.entryId === x.selection?.entryId && x.selection.state !== "WITHDRAWN",
  );
  const eligible = x.list.filter((a) => a.eligible).length;
  return (
    <div className="best stack">
      <section className="glass stack">
        <div className="row">
          <h2 className="grow">Best entry</h2>
          <Badge value={x.status} />
        </div>
        <p>
          {d.event.requirements?.theme}
          {x.rule.deadline && " · Deadline " + x.rule.deadline}
        </p>
        <div className="bestStats">
          {[
            [eligible, "Eligible"],
            [
              x.list.filter(
                (a) => a.reasons.length && a.category !== "Demonstration",
              ).length,
              "Need evidence",
            ],
            [selected?.name || "None", "Selected entry"],
            [
              x.checks.filter((c) => c.state === "Blocking").length,
              "Open checks",
            ],
          ].map(([v, k]) => (
            <div key={k}>
              <strong>{v}</strong>
              <sub>{k}</sub>
            </div>
          ))}
        </div>
        <div className="row">
          {tabs.map((name, i) => (
            <button
              className={tab === i ? "primary" : ""}
              key={name}
              aria-pressed={tab === i}
              onClick={() => {
                go(i);
                fail("");
              }}
            >
              {name}
            </button>
          ))}
        </div>
      </section>
      {error && (
        <section role="alert" className="warn">
          {error}
        </section>
      )}
      {tab === 0 && <Compare {...shared} />}
      {tab === 1 && <Rubric {...shared} key={x.rule.version} />}
      {tab === 2 && (
        <section className="glass stack">
          <h3>Selected entry</h3>
          {selected ? (
            <>
              <h3>
                {selected.title} · {selected.name}
              </h3>
              <Badge value={x.current ? x.selection.state : "STALE"} />
              <p>{x.selection.reason}</p>
              <p>
                Snapshot v{selected.snapshotVersion} · Rubric v
                {x.selection.rubricVersion}
              </p>
              <Work a={selected} storage={storage} />
              <Score x={x} s={selected.score} />
              {[...selected.reasons, ...(selected.score?.unmet || [])].map(
                (k) => (
                  <p key={k} className="warn">
                    {k}
                  </p>
                ),
              )}
              <div className="row">
                {x.selection.state === "SELECTED" && (
                  <button
                    className="primary"
                    disabled={!x.current}
                    onClick={() =>
                      confirm(
                        "I checked ownership, eligibility, evidence and evaluation. Confirm this winner?",
                      ) &&
                      act("selection", { action: "confirm", confirmed: true })
                    }
                  >
                    Confirm selected entry
                  </button>
                )}
                <button
                  onClick={() =>
                    confirm(
                      "Withdraw this selection and invalidate its draft?",
                    ) &&
                    act("selection", { action: "withdraw", confirmed: true })
                  }
                >
                  Withdraw selection
                </button>
              </div>
            </>
          ) : (
            <Empty>
              No current winner. Compare eligible work and record a reason.
            </Empty>
          )}
          <button onClick={() => go(0)}>Compare or change entry</button>
          <h3>Selection history</h3>
          {x.history
            .filter((r) => r.action === "selection")
            .map((r) => (
              <p key={r.version}>
                {when(r.createdAt)} · {r.state} ·{" "}
                {x.list.find((a) => a.entryId === r.entryId)?.title} ·{" "}
                {r.reason}
              </p>
            ))}
        </section>
      )}
      {tab === 3 && <Proofs {...shared} />}
      {tab === 4 && (
        <>
          <section className="glass stack">
            <h3>Submitting account</h3>
            <p>
              {x.account?.email || "Choose an authorized organizer"} ·{" "}
              {x.online ? "Connected" : "Offline"}
            </p>
            <Account data={data} account={account} set={pick} />
            <button
              disabled={!account}
              onClick={() =>
                confirm(
                  "I have permission to use this account for the nomination.",
                ) && act("account", { accountId: account, confirmed: true })
              }
            >
              Authorize submitting account
            </button>
          </section>
          <Setup
            {...shared}
            authorized={x.account?.accountId}
            key={"setup" + x.config?.version + "-" + x.account?.accountId}
          />
          <Mappings
            {...shared}
            key={
              "map" +
              x.config?.version +
              "-" +
              x.history.find((r) => r.action === "mapping")?.version
            }
          />
        </>
      )}
      {tab >= 5 && <Draft {...shared} key={tab} />}
    </div>
  );
}
