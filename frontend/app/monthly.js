"use client";
import { useState, useEffect, useCallback } from "react";
import Conversation from "./conversation";
import Link from "next/link";
import { request, notify } from "./state";
const sections = [
  "Overview",
  "Requirements",
  "Master prompt",
  "Gemini workspace",
  "Artifacts",
  "Participants",
  "Forms",
  "Nomination",
  "Workflow logs",
];
const pretty = (x) => JSON.stringify(x, null, 2);
const item = (name, label, type = "text", options, initial = "") => ({
  name,
  label,
  type,
  options,
  initial,
});
function Editor({ title, inputs = [], save, button = title }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <form
      className="monthlyForm"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        try {
          const out = {};
          for (const i of inputs) {
            const value = data.get(i.name);
            if (i.type === "grid")
              out[i.name] = Object.fromEntries(
                i.rows.map((row, n) => [row, data.get(i.name + "." + n)]),
              );
            else if (i.type === "multi") out[i.name] = data.getAll(i.name);
            else if (i.type === "files")
              out[i.name] = data.getAll(i.name).filter((f) => f.size);
            else if (i.type === "check") out[i.name] = value === "on";
            else if (i.type === "json") out[i.name] = JSON.parse(value || "{}");
            else out[i.name] = value;
          }
          await save(out);
        } catch (err) {
          setError(err.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>{title}</h3>
      {inputs.map((i) => (
        <label key={i.name}>
          {i.label}
          {i.type === "grid" ? (
            i.rows.map((row, n) => (
              <span key={row}>
                {row}
                <select
                  name={i.name + "." + n}
                  defaultValue={i.initial?.[row] || ""}
                >
                  <option value="">Choose</option>
                  {i.options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </span>
            ))
          ) : i.type === "multi" ? (
            i.options.map((o) => (
              <span key={o}>
                <input
                  type="checkbox"
                  name={i.name}
                  value={o}
                  defaultChecked={i.initial?.includes(o)}
                />
                {o}
              </span>
            ))
          ) : i.options ? (
            <select name={i.name} defaultValue={i.initial}>
              {i.options.map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          ) : ["long", "json"].includes(i.type) ? (
            <textarea
              name={i.name}
              placeholder={i.placeholder}
              defaultValue={i.initial}
              rows={i.type === "json" ? 9 : 4}
            />
          ) : (
            <input
              name={i.name}
              type={
                i.type === "files"
                  ? "file"
                  : i.type === "check"
                    ? "checkbox"
                    : i.type
              }
              multiple={i.type === "files"}
              defaultValue={i.type === "check" ? undefined : i.initial}
              defaultChecked={i.type === "check" && !!i.initial}
            />
          )}
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>{busy ? "Working…" : button}</button>
    </form>
  );
}
async function binary(path, file) {
  const response = await fetch(
    "http://127.0.0.1:" + (localStorage.port || 4100) + path,
    {
      method: "POST",
      headers: { "x-meet": "1", "Content-Type": "application/octet-stream" },
      body: file,
    },
  );
  if (!response.ok) throw Error((await response.json()).error);
  return response.json();
}
const blank = {
  requirements: {
    theme: "",
    objective: "",
    tools: [],
    deliverables: [],
    restrictions: [],
    criteria: [],
    participation: [],
    nomination: [],
    conflicts: [],
  },
  forms: { pre: [], feedback: [], nomination: [] },
};
export default function Monthly({ id, data }) {
  const [d, set] = useState(null),
    [tab, view] = useState(sections[0]),
    [error, fail] = useState(""),
    [search, find] = useState(""),
    [formKind, chooseKind] = useState("pre"),
    [member, chooseMember] = useState(""),
    [session, chooseSession] = useState(""),
    [preview, show] = useState(null);
  const path = "/monthly" + (id ? "/" + id : "");
  const refresh = useCallback(async () => {
    set(await (await request(path)).json());
    fail("");
  }, [path]);
  useEffect(() => {
    refresh().catch((e) => fail(e.message));
  }, [refresh, data]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );
  async function post(t, body) {
    const result = await (await request(path + t, "POST", body)).json();
    await refresh();
    notify("Saved");
    return result;
  }
  async function openFile(group, a, download) {
    const blob = await (
      await request(path + "/files/" + group + "/" + a._id)
    ).blob();
    const url = URL.createObjectURL(blob);
    if (download) {
      const link = document.createElement("a");
      link.href = url;
      link.download = a.file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } else show({ url, mime: a.file.mime });
  }
  const action = (label, fn) => (
    <button
      type="button"
      onClick={() =>
        Promise.resolve()
          .then(fn)
          .catch((e) => notify(e.message))
      }
    >
      {label}
    </button>
  );
  if (error)
    return (
      <section role="alert">
        {error} {action("Retry", refresh)}
      </section>
    );
  if (!d) return <section>Loading monthly events…</section>;
  if (!id)
    return (
      <>
        <section>
          <h2>Monthly history</h2>
          {d.length ? (
            d.map((e) => (
              <p key={e._id}>
                <Link href={"/monthly/" + e._id}>
                  {e.month} · {e.name}
                </Link>
              </p>
            ))
          ) : (
            <p>Create your first event below.</p>
          )}
        </section>
        <section>
          <Editor
            title="Create event"
            inputs={[
              item("name", "Event name"),
              item("month", "Month", "month"),
              item("date", "Event date", "date"),
              item("description", "Description", "long"),
              item("instructions", "Theme instructions", "long"),
              item("meetingId", "Meeting record", "select", [
                ["", "Choose later"],
                ...data.meetings.map((m) => [
                  m._id,
                  m.meetingCode +
                    " · " +
                    new Date(m.startedAt).toLocaleString(),
                ]),
              ]),
              ...["meetUrl", "preUrl", "feedbackUrl", "nominationUrl"].map(
                (k, i) =>
                  item(
                    k,
                    [
                      "Google Meet URL",
                      "Pre-survey URL",
                      "Feedback URL",
                      "Nomination URL",
                    ][i],
                    "url",
                  ),
              ),
            ]}
            save={async (v) => {
              if (!v.meetingId) delete v.meetingId;
              await post("", v);
            }}
          />
        </section>
      </>
    );
  const e = d.event,
    req = e.requirements || blank.requirements,
    forms = Object.fromEntries(
      ["pre", "feedback", "nomination"].map((k) => [
        k,
        d.Schema.find((s) => s.kind === k)?.fields || [],
      ]),
    );
  const select = (name, label, arr, fn) =>
    item(
      name,
      label,
      "select",
      arr.map((v) => [v._id, fn(v)]),
    );
  const prompts = d.Prompt.filter((p) => p.approved),
    entryOf = (s) => d.Entry.find((x) => x._id === s.entryId),
    members = d.Member,
    selected = members.find((p) => p._id === member) || members[0],
    active = d.Session.find((s) => s._id === session) || d.Session[0],
    entries = d.Entry.filter((x) => x.kind === "PARTICIPANT" && x.verified);
  const response = d.Response.find(
    (r) => r.participantId === selected?.participantId && r.kind === formKind,
  );
  const schema =
    (response
      ? d.Schema.find((s) => s._id === response.schemaId)
      : d.Schema.find((s) => s.kind === formKind && s.approved)
    )?.fields || [];
  const storage = (group, a) => (
    <>
      {action("Preview", () => openFile(group, a, false))}{" "}
      {action("Download", () => openFile(group, a, true))}
    </>
  );
  return (
    <>
      <section>
        <h2>{e.name}</h2>
        <p>
          {e.month} · {e.date} · {d.Run[0]?.status}
        </p>
        <nav className="row mt-4">
          {sections.map((t) => (
            <button aria-pressed={tab === t} key={t} onClick={() => view(t)}>
              {t}
            </button>
          ))}
        </nav>
      </section>
      <section key={tab}>
        {tab === "Overview" && (
          <>
            <p>{e.description}</p>
            <p>{e.instructions}</p>
            <details>
              <summary>Edit event settings</summary>
              <Editor
                title="Save event settings"
                inputs={[
                  item("date", "Event date", "date", null, e.date),
                  item(
                    "meetingId",
                    "Attendance record",
                    "select",
                    [
                      ["", "Choose a meeting"],
                      ...data.meetings.map((m) => [
                        m._id,
                        m.meetingCode +
                          " · " +
                          new Date(m.startedAt).toLocaleString(),
                      ]),
                    ],
                    e.meetingId || "",
                  ),
                  ...["meetUrl", "preUrl", "feedbackUrl", "nominationUrl"].map(
                    (k, i) =>
                      item(
                        k,
                        [
                          "Meet URL",
                          "Pre-survey URL",
                          "Feedback URL",
                          "Nomination URL",
                        ][i],
                        "url",
                        null,
                        e[k],
                      ),
                  ),
                  item(
                    "instructions",
                    "Activity instructions",
                    "long",
                    null,
                    e.instructions,
                  ),
                ]}
                save={(v) => {
                  if (!v.meetingId) delete v.meetingId;
                  return post("/configuration", v);
                }}
              />
            </details>
            <p>
              {members.length} registered ·{" "}
              {
                members.filter((m) =>
                  d.attendance.some((a) => a.email === m.email),
                ).length
              }{" "}
              with confirmed attendance · {entries.length} verified entries
            </p>
            <Editor
              title="Save ambassador"
              inputs={["name", "email", "gid"].map((k) =>
                item(k, k, "text", null, d.ambassador?.[k]),
              )}
              save={(v) => post("/ambassador", v)}
            />
          </>
        )}
        {tab === "Requirements" && (
          <>
            <Editor
              title="Upload source documents"
              inputs={[
                item(
                  "role",
                  "Document purpose",
                  "select",
                  ["theme", "activity", "pre", "feedback", "nomination"].map(
                    (x) => [x, x],
                  ),
                ),
                item("files", "PDF or images", "files"),
              ]}
              save={async (v) => {
                for (const f of v.files)
                  await binary(
                    path +
                      "/documents?role=" +
                      v.role +
                      "&name=" +
                      encodeURIComponent(f.name),
                    f,
                  );
                await refresh();
              }}
            />
            {d.Document.map((a) => (
              <details key={a._id}>
                <summary>
                  {a.file.name} · {a.role} · {a.status}
                </summary>
                {storage("document", a)}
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
            {action("Analyze with configured AI", () => post("/analyze", {}))}
            {action("Extract draft questions locally", () =>
              post("/local-analysis", {}),
            )}
            <Editor
              key={d.Schema[0]?._id}
              title="Review requirements and form fields"
              button="Approve requirements"
              inputs={[
                item(
                  "analysis",
                  "Event requirements and schemas",
                  "json",
                  null,
                  pretty({ requirements: req, forms }),
                ),
              ]}
              save={(v) => post("/requirements", v.analysis)}
            />
          </>
        )}
        {tab === "Master prompt" && (
          <>
            {action("Generate new version", () => post("/prompts", {}))}
            {d.Prompt.map((p) => (
              <details key={p._id} open={p === d.Prompt[0]}>
                <summary>
                  Version {p.version} · {p.approved ? "Approved" : "Draft"}
                </summary>
                <Editor
                  title="Edit prompt"
                  button="Save approved version"
                  inputs={[item("text", "Prompt", "long", null, p.text)]}
                  save={(v) => post("/prompts", { ...v, approved: true })}
                />
                {action("Copy prompt", () =>
                  navigator.clipboard.writeText(p.text),
                )}
              </details>
            ))}
          </>
        )}
        {tab === "Gemini workspace" && (
          <>
            <Editor
              title="Create generation session"
              inputs={[
                select(
                  "promptId",
                  "Approved prompt",
                  prompts,
                  (p) => "Version " + p.version,
                ),
                item("memberId", "Author", "select", [
                  ["", "Administrator demonstration"],
                  ...members
                    .filter((m) => m.consent)
                    .map((m) => [m._id, m.email]),
                ]),
                item("accountId", "Google account", "select", [
                  ["", "API or manual collection"],
                  ...data.accounts
                    .filter((a) => a.isActive)
                    .map((a) => [a._id, a.email]),
                ]),
                {
                  ...item(
                    "direction",
                    "Creative direction (1–500 characters)",
                    "long",
                  ),
                  placeholder:
                    "Describe one goal or theme. The approved prompt is included automatically.",
                },
              ]}
              save={(v) => {
                if (!v.promptId)
                  throw Error("Select an approved master prompt first.");
                const direction = v.direction.trim();
                if (!direction || direction.length > 500)
                  throw Error(
                    "Enter a creative direction of 1–500 characters. The approved prompt is included automatically.",
                  );
                return post("/sessions", { ...v, direction });
              }}
            />
            {d.Session.map((s) => (
              <details key={s._id}>
                <summary>
                  {entryOf(s)?.direction} · {entryOf(s)?.kind} · {s.status}
                </summary>
                <p>{entryOf(s)?.author}</p>
                {entryOf(s) && (
                  <Conversation
                    {...{ s, data, d, post, forms }}
                    entry={entryOf(s)}
                    visit={(t) => {
                      chooseSession(s._id);
                      if (t === "Forms") {
                        chooseKind("feedback");
                        chooseMember(
                          members.find(
                            (m) => m.participantId === entryOf(s).participantId,
                          )?._id || "",
                        );
                      }
                      view(t);
                    }}
                  />
                )}
                <details>
                  <summary>Import a browser response</summary>
                  <Editor
                    title="Collect actual output"
                    inputs={[item("output", "Output", "long")]}
                    save={(v) =>
                      post("/sessions/" + s._id, { action: "collect", ...v })
                    }
                  />
                </details>
              </details>
            ))}
          </>
        )}
        {tab === "Artifacts" && (
          <>
            <Editor
              title="Register artifact"
              inputs={[
                {
                  ...select(
                    "sessionId",
                    "Session",
                    d.Session,
                    (s) => entryOf(s)?.direction,
                  ),
                  initial: active?._id,
                },
                item("title", "Deliverable title (match requirement)"),
                item("type", "Media or content type"),
                item("tool", "Source tool"),
                item("text", "Content", "long"),
                item("prompt", "Exact prompt", "long"),
                item("url", "Actual share URL", "url"),
              ]}
              save={(v) => post("/artifacts", v)}
            />
            {d.Session.length > 0 && (
              <>
                <select
                  value={active?._id}
                  onChange={(v) => chooseSession(v.target.value)}
                >
                  {d.Session.map((s) => (
                    <option key={s._id} value={s._id}>
                      {entryOf(s)?.direction}
                    </option>
                  ))}
                </select>
                <p>
                  Missing verified deliverables ·{" "}
                  {req.deliverables
                    .filter(
                      (t) =>
                        !d.Artifact.some(
                          (a) =>
                            a.sessionId === active?._id &&
                            a.title === t &&
                            a.verified,
                        ),
                    )
                    .join(", ") || "None"}
                </p>
              </>
            )}
            {d.Artifact.filter((a) => a.sessionId === active?._id).map((a) => (
              <details key={a._id}>
                <summary>
                  {a.title} · {a.verified ? "Verified" : "Needs review"}
                </summary>
                <pre>{a.text}</pre>
                <p>{a.url}</p>
                {a.file && storage("artifact", a)}
                <Editor
                  title="Upload or replace file"
                  inputs={[item("file", "Actual file", "file")]}
                  save={async (v) => {
                    await binary(
                      path +
                        "/artifacts/" +
                        a._id +
                        "/file?name=" +
                        encodeURIComponent(v.file.name),
                      v.file,
                    );
                    await refresh();
                  }}
                />
                {action("Confirm ownership and verify artifact", () =>
                  post("/artifacts/" + a._id + "/verify", {}),
                )}
              </details>
            ))}
          </>
        )}
        {tab === "Participants" && (
          <>
            <Editor
              title="Add or update participant"
              inputs={[
                item("name", "Full name"),
                item("email", "Registered email", "email"),
                ...["phone", "college", "year", "branch", "state", "city"].map(
                  (k) => item(k, k),
                ),
                item("consent", "Participant consent confirmed", "check"),
              ]}
              save={(v) => post("/participants", v)}
            />
            <Editor
              title="Import participants"
              inputs={[item("file", "CSV, XLSX or JSON", "file")]}
              save={async (v) => {
                const endpoint =
                  path +
                  "/import?format=" +
                  v.file.name.split(".").pop().toLowerCase();
                const preview = await binary(endpoint + "&preview=1", v.file);
                if (
                  !confirm(
                    preview.people
                      .slice(0, 20)
                      .map((p) => p.name + " · " + p.email)
                      .join("\n") +
                      "\nImport " +
                      preview.people.length +
                      " people, including " +
                      preview.existing.length +
                      " existing records?",
                  )
                )
                  return;
                await binary(endpoint, v.file);
                await refresh();
              }}
            />
            <input
              placeholder="Search participants"
              value={search}
              onChange={(v) => find(v.target.value)}
            />
            {members
              .filter((m) =>
                (m.name + " " + m.email)
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .map((m) => (
                <p key={m._id}>
                  {m.name} · {m.email} ·{" "}
                  {m.consent ? "Consented" : "Consent pending"} ·{" "}
                  {d.attendance.some((a) => a.email === m.email)
                    ? "Attendance confirmed"
                    : "Attendance unconfirmed"}
                </p>
              ))}
          </>
        )}
        {tab === "Forms" && (
          <>
            <label>
              Participant
              <select
                value={selected?._id || ""}
                onChange={(v) => chooseMember(v.target.value)}
              >
                {members.map((m) => (
                  <option key={m._id} value={m._id}>
                    {m.email}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Form
              <select
                value={formKind}
                onChange={(v) => chooseKind(v.target.value)}
              >
                <option>pre</option>
                <option>feedback</option>
              </select>
            </label>
            {(formKind === "pre" ? e.preUrl : e.feedbackUrl) && (
              <a
                href={formKind === "pre" ? e.preUrl : e.feedbackUrl}
                target="_blank"
                rel="noreferrer"
              >
                Open official form
              </a>
            )}
            <p>
              {response?.status || "NOT_STARTED"} ·{" "}
              {response?.missing?.join(", ")}
            </p>
            {selected && schema.length > 0 ? (
              <Editor
                key={[selected._id, formKind, response?.updatedAt].join("/")}
                title="Prepare participant response"
                inputs={[
                  ...schema.map((f) =>
                    ["grid", "checkbox"].includes(f.type)
                      ? {
                          name: f.id,
                          label: f.question,
                          type: f.type === "grid" ? "grid" : "multi",
                          options: f.options,
                          rows: f.rules.rows || [],
                          initial: response?.answers?.[f.id],
                        }
                      : item(
                          f.id,
                          f.question + (f.required ? " *" : ""),
                          ["checkbox", "grid"].includes(f.type)
                            ? "json"
                            : f.type === "paragraph"
                              ? "long"
                              : "text",
                          ["radio", "dropdown"].includes(f.type)
                            ? [["", "Choose"], ...f.options.map((o) => [o, o])]
                            : null,
                          ["checkbox", "grid"].includes(f.type)
                            ? pretty(
                                response?.answers?.[f.id] ||
                                  (f.type === "grid" ? {} : []),
                              )
                            : response?.answers?.[f.id] || "",
                        ),
                  ),
                  item(
                    "_action",
                    "Record action",
                    "select",
                    ["draft", "confirm", "submitted", "verified"].map((x) => [
                      x,
                      x,
                    ]),
                  ),
                  item(
                    "_receipt",
                    "Submission or independent verification evidence",
                  ),
                ]}
                save={({ _action, _receipt, ...values }) =>
                  post("/forms", {
                    kind: formKind,
                    memberId: selected._id,
                    values,
                    action: _action,
                    receipt: _receipt,
                  })
                }
              />
            ) : (
              <p>
                Register a participant and approve the form fields to prepare a
                draft.
              </p>
            )}
          </>
        )}
        {tab === "Nomination" && (
          <>
            {entries.map((entry) => (
              <details key={entry._id}>
                <summary>
                  {entry.author} · {entry.direction}
                </summary>
                <p>
                  {d.attendance.some((a) => a.email === entry.author)
                    ? "Attendance confirmed"
                    : "Attendance missing"}
                </p>
                {d.Response.filter(
                  (r) => r.participantId === entry.participantId,
                ).map((r) => (
                  <p key={r._id}>
                    {r.kind} · {r.status}
                  </p>
                ))}
                {d.Artifact.filter((a) => a.entryId === entry._id).map((a) => (
                  <p key={a._id}>
                    {a.title} · {a.url || a.text || a.file?.name}
                  </p>
                ))}
              </details>
            ))}
            {d.Nomination.map((n) => (
              <details key={n._id}>
                <summary>Review nomination</summary>
                <pre>{pretty(n.answers)}</pre>
                <p>{n.evaluation}</p>
                <p>{n.evidence.join(" · ")}</p>
              </details>
            ))}
            {d.Nomination.map((n) => (
              <p key={n._id}>
                {n.status} · {n.reason}
              </p>
            ))}
            {e.nominationUrl && (
              <a href={e.nominationUrl} target="_blank" rel="noreferrer">
                Open official nomination form
              </a>
            )}
            <Editor
              title="Prepare nomination for review"
              inputs={[
                select(
                  "entryId",
                  "Verified participant entry",
                  entries,
                  (x) => x.author + " · " + x.direction,
                ),
                item("reason", "Reason for selection"),
                item("evaluation", "Actual evaluation or vote results"),
                item("evidence", "Event evidence URLs, one per line", "long"),
                ...forms.nomination
                  .filter(
                    (f) =>
                      ![
                        "GENERATED_ARTIFACT",
                        "AMBASSADOR_PROFILE",
                        "PARTICIPANT_PROFILE",
                      ].includes(f.source) && f.type !== "section",
                  )
                  .map((f) => item("field-" + f.id, f.question)),
              ]}
              save={({ entryId, reason, evaluation, evidence, ...rest }) =>
                post("/nomination", {
                  entryId,
                  reason,
                  evaluation,
                  evidence: evidence.split(/\s+/).filter(Boolean),
                  answers: Object.fromEntries(
                    Object.entries(rest).map(([k, v]) => [k.slice(6), v]),
                  ),
                })
              }
            />
          </>
        )}
        {tab === "Workflow logs" && (
          <>
            <h2>{d.Run[0]?.status}</h2>
            <p>{d.Run[0]?.paused ? "Paused" : "Active"}</p>
            {["advance", "pause", "resume", "retry", "cancel"].map((a) => (
              <span key={a}>
                {action(a, () =>
                  a !== "cancel" || confirm("Cancel this monthly workflow?")
                    ? post("/workflow", { action: a })
                    : undefined,
                )}
              </span>
            ))}
            {d.Log.map((l) => (
              <p key={l._id}>
                {new Date(l.createdAt).toLocaleString()} · {l.action}
              </p>
            ))}
          </>
        )}
        {preview && (
          <section>
            {action("Close preview", () => show(null))}
            {preview.mime.startsWith("image/") ? (
              <img src={preview.url} alt="Artifact preview" />
            ) : preview.mime.startsWith("audio/") ? (
              <audio controls src={preview.url} />
            ) : preview.mime.startsWith("video/") ? (
              <video controls src={preview.url} />
            ) : (
              <iframe title="Document preview" src={preview.url} />
            )}
          </section>
        )}
      </section>
    </>
  );
}
