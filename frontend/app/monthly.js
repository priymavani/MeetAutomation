"use client";
import { AnalysisControls, Review } from "./review";

import { useState, useEffect, useCallback } from "react";
import { People } from "./participants";
import { Best } from "./best";
import { Forms } from "./forms";
import Conversation from "./conversation";

import { request, notify } from "./state";

import { usePathname, useSearchParams } from "next/navigation";
import { CreateResponse } from "./response-settings";
import Prompt from "./prompt";
import { Plus, ChevronLeft } from "lucide-react";
import {
  tabs as sections,
  slug,
  Badge,
  Modal,
  EventCards,
  Copy,
  Empty,
  human,
} from "./ui";
import { Summary, Documents, Responses, Thumb, size } from "./event-ui";
import EventGuide from "./event-guide";
const pretty = (x) => JSON.stringify(x, null, 2);
const item = (name, label, type = "text", options, initial = "") => ({
  name,
  label,
  type,
  options,
  initial,
});
function Editor({
  title,
  inputs = [],
  save,
  button = title,
  fields = [],
  disabled = false,
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <form
      className={"monthlyForm " + (title === "Edit prompt" ? "promptForm" : "")}
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        try {
          const out = {};
          for (const i of inputs) {
            const value = data.get(i.name);
            if (fields.find((f) => f.id === i.name)?.type === "section")
              continue;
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
      {title !== "Save event settings" && <h3>{title}</h3>}
      {inputs.map((i, index) =>
        fields[index]?.type === "section" ? (
          <h3 key={i.name} className="listItem">
            {i.label}
          </h3>
        ) : (
          <div key={i.name} className="fieldWrap">
            {fields[index] &&
              fields[index].page !== fields[index - 1]?.page && (
                <h3 className="listItem">Page {fields[index].page}</h3>
              )}
            <label
              className={
                ["json", "long", "files", "file"].includes(i.type) ? "wide" : ""
              }
              key={i.name}
            >
              {fields[index] && (
                <span className="mapping">{human(fields[index].source)}</span>
              )}
              {i.label}
              {i.type === "grid" ? (
                i.rows.map((row, n) => (
                  <span key={row}>
                    {row}
                    <select
                      aria-label={i.label + " " + row}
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
                      aria-label={i.label + " " + o}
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
                  list={i.suggest ? "deliverable-options" : undefined}
                  required={i.type === "file"}
                  multiple={i.type === "files"}
                  defaultValue={i.type === "check" ? undefined : i.initial}
                  defaultChecked={i.type === "check" && !!i.initial}
                />
              )}
              {i.suggest && (
                <datalist id="deliverable-options">
                  {i.suggest.map((x) => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
              )}
            </label>
          </div>
        ),
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy || disabled}>
        {busy ? "Working…" : button}
      </button>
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

export default function Monthly({ id, data, events, initialTab }) {
  const locationPath = usePathname(),
    query = useSearchParams(),
    tab =
      sections.find((t) => slug(t) === locationPath.split("/")[3]) ||
      initialTab ||
      sections[0];
  const [creating, create] = useState(query.has("create")),
    [newResponse, compose] = useState(false),
    [stage, filter] = useState("");
  const [d, set] = useState(null),
    [error, fail] = useState(""),
    [search, find] = useState(""),
    [formKind, chooseKind] = useState("pre"),
    [member, chooseMember] = useState(""),
    [session, chooseSession] = useState(""),
    [preview, show] = useState(null);
  const path = "/monthly" + (id ? "/" + id : "");

  function view(t, key = "") {
    window.history.pushState(
      null,
      "",
      path + "/" + slug(t) + (key ? "?session=" + key : ""),
    );
    window.scrollTo(0, 0);
  }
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

  if (!d)
    return (
      <section className="skeleton" role="status">
        Loading monthly events…
      </section>
    );
  if (!id) {
    const list = d.map((e) => events?.find((x) => x._id === e._id) || e);
    const filtered = list.filter(
      (e) =>
        (e.name + " " + e.month).toLowerCase().includes(search.toLowerCase()) &&
        (!stage || e.stage === stage),
    );
    return (
      <>
        <div className="row">
          <input
            type="search"
            aria-label="Search events"
            placeholder="Search events or month"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <select
            aria-label="Filter event stage"
            value={stage}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">All stages</option>
            {[...new Set(list.map((e) => e.stage).filter(Boolean))].map((x) => (
              <option key={x} value={x}>
                {human(x)}
              </option>
            ))}
          </select>
          {!creating && d.length > 0 && (
            <button className="primary ml-auto" onClick={() => create(true)}>
              <Plus />
              Create event
            </button>
          )}
        </div>
        {filtered.length ? (
          <EventCards items={filtered} />
        ) : list.length ? (
          <Empty>No events match these filters.</Empty>
        ) : null}
        {(creating || !d.length) && (
          <section>
            {d.length > 0 && (
              <button className="float-right" onClick={() => create(false)}>
                Cancel
              </button>
            )}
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
                create(false);
                find("");
                filter("");
              }}
            />
          </section>
        )}
      </>
    );
  }
  const e = d.event,
    req = e.requirements || blank.requirements,
    forms = Object.fromEntries(
      ["pre", "feedback", "nomination"].map((k) => [
        k,
        d.Schema.find((s) => s.kind === k && (!e.approved || s.approved))
          ?.fields || [],
      ]),
    );
  const select = (name, label, arr, fn) =>
    item(
      name,
      label,
      "select",
      arr.map((v) => [v._id, fn(v)]),
    );
  const prompts = d.Prompt.filter(
      (p) => p.approved && p.status !== "OUTDATED" && !e.stale,
    ),
    entryOf = (s) => d.Entry.find((x) => x._id === s.entryId),
    members = d.Member.filter((m) => !m.archived),
    active =
      d.Session.find((s) => s._id === (query.get("session") || session)) ||
      d.Session[0],
    entries = d.Entry.filter((x) => x.kind === "PARTICIPANT" && x.verified);
  const storage = (group, a) => (
    <div className="row my-2">
      {a.file.mime?.startsWith("image/") && <Thumb {...{ path, group, a }} />}
      <p>
        {a.file.name} · {size(a.file.size)}
      </p>
      {action("Preview", () => openFile(group, a, false))}{" "}
      {action("Download", () => openFile(group, a, true))}
    </div>
  );

  const selectedSession = d.Session.find((s) => s._id === query.get("session"));
  return (
    <>
      <section className="eventHead">
        <div className="row">
          <h2 className="grow">{e.name}</h2>
          <p>{e.date || e.month}</p>
          <Badge value={d.Run[0]?.status} />
        </div>
        <select
          aria-label="Event stage"
          className="mobileStage"
          value={tab === "Artifacts" ? "Responses" : tab}
          onChange={(e) => view(e.target.value)}
        >
          {sections.slice(0, 9).map((t, i) => (
            <option key={t} value={t}>
              {i + 1} · {t}
            </option>
          ))}
        </select>
        <nav className="stages" aria-label="Event navigation">
          {sections.slice(0, 9).map((t, i) => (
            <button
              key={t}
              aria-pressed={
                t === tab || (t === "Responses" && tab === "Artifacts")
              }
              aria-label={t === "Activity" ? "Workflow logs" : t}
              onClick={() => view(t)}
            >
              <span>{i + 1}</span>
              {t}
            </button>
          ))}
        </nav>
      </section>
      <div key={tab} className="stage">
        {tab === "Overview" && (
          <>
            <EventGuide eventId={id} data={data} view={view} />
            <Summary {...{ d, view }} />
            <section>
              <h2>Event brief</h2>
              <p>{e.description}</p>
              <p>{e.instructions}</p>
              <p>
                {members.length} registered ·{" "}
                {
                  members.filter((m) =>
                    d.attendance.some((a) => a.email === m.email),
                  ).length
                }{" "}
                with confirmed attendance · {entries.length} verified entries
              </p>
            </section>
            <section>
              {" "}
              <Editor
                title="Save ambassador"
                inputs={["name", "email", "gid"].map((k) =>
                  item(
                    k,
                    k === "gid" ? "Ambassador GID" : human(k),
                    "text",
                    null,
                    d.ambassador?.[k],
                  ),
                )}
                save={(v) => post("/ambassador", v)}
              />
            </section>
          </>
        )}
        {tab === "Event setup" && (
          <>
            <section>
              <h2>Event information</h2>{" "}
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
                  item("meetUrl", "Meet URL", "url", null, e.meetUrl || ""),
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
            </section>
            <AnalysisControls {...{ d, post, view }} />
            <h2>Upload source documents</h2>
            <Documents {...{ d, path, refresh, storage, post }} />
          </>
        )}
        {tab === "Requirements" && (
          <>
            <section>
              <AnalysisControls {...{ d, post, view }} />
            </section>
            <Review
              key={d.Analysis?.[0]?._id || id}
              {...{ d, post, req, forms }}
            />
          </>
        )}
        {tab === "Master prompt" && <Prompt {...{ d, post, view }} />}
        {tab === "Responses" && (
          <>
            {newResponse && (
              <Modal title="New response" close={() => compose(false)}>
                {!prompts.length && (
                  <button
                    className="mt-4"
                    onClick={() => {
                      compose(false);
                      view("Master prompt");
                    }}
                  >
                    Approve a master prompt first
                  </button>
                )}{" "}
                <CreateResponse
                  {...{ d, data, prompts }}
                  number={newResponse}
                  save={async (v) => {
                    const created = await post("/sessions", v);
                    compose(false);
                    view("Responses", created._id);
                  }}
                />
              </Modal>
            )}
            {!selectedSession ? (
              <Responses
                {...{ d, data }}
                create={compose}
                post={post}
                prompts={prompts}
                open={(id, panel) =>
                  view("Responses", id + (panel ? "&panel=" + panel : ""))
                }
              />
            ) : (
              [selectedSession].map((s) => (
                <div key={s._id}>
                  <div className="row mb-4">
                    <button onClick={() => view("Responses")}>
                      <ChevronLeft />
                      Responses
                    </button>
                    <h2 className="grow">
                      Response {s.responseNumber} · {entryOf(s)?.direction}
                    </h2>
                    <Badge value={s.status} />
                  </div>
                  {entryOf(s) && (
                    <Conversation
                      panel={query.get("panel")}
                      {...{ s, data, d, post, forms, storage, refresh }}
                      entry={entryOf(s)}
                      visit={(t) => {
                        chooseSession(s._id);
                        if (t === "Forms") {
                          chooseKind("feedback");
                          chooseMember(
                            members.find(
                              (m) =>
                                m.participantId === entryOf(s).participantId,
                            )?._id || "",
                          );
                        }
                        view(t, t === "Artifacts" ? s._id : "");
                      }}
                    >
                      {" "}
                      <details>
                        <summary>Import a browser response</summary>
                        <Editor
                          title="Collect actual output"
                          inputs={[item("output", "Output", "long")]}
                          save={(v) =>
                            post("/sessions/" + s._id, {
                              action: "collect",
                              ...v,
                            })
                          }
                        />
                      </details>
                    </Conversation>
                  )}
                </div>
              ))
            )}
          </>
        )}
        {tab === "Artifacts" && (
          <>
            <div className="row">
              <button onClick={() => view("Responses", active?._id)}>
                <ChevronLeft />
                Response details
              </button>
              <h2>Artifact library</h2>
            </div>
            <details className="glass" open>
              <summary>Add files and links</summary>
              <Editor
                key={active?._id}
                title="Register artifact"
                disabled={!active}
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
                  {
                    ...item("title", "Deliverable title"),
                    suggest: req.deliverables,
                  },
                  item("type", "Media or content type"),
                  item("tool", "Source tool"),
                  item("text", "Content", "long"),
                  item("prompt", "Exact prompt", "long"),
                  item("url", "Actual share URL", "url"),
                ]}
                save={(v) => post("/artifacts", v)}
              />
            </details>
            <section>
              {" "}
              {d.Session.length > 0 && (
                <>
                  <select
                    aria-label="Current response"
                    value={active?._id}
                    onChange={(v) => view("Artifacts", v.target.value)}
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
              {d.Artifact.filter((a) => a.sessionId === active?._id).map(
                (a) => (
                  <details key={a._id}>
                    <summary>
                      {a.title} · {a.verified ? "Verified" : "Needs review"}
                    </summary>
                    <pre>{a.text}</pre>
                    {a.url && (
                      <div className="row">
                        <p>{a.url}</p>
                        <Copy value={a.url} />
                      </div>
                    )}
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
                ),
              )}
            </section>
          </>
        )}
        {tab === "Participants" && (
          <People key={e._id} {...{ d, data, path, post, refresh, binary }} />
        )}
        {tab === "Forms" && (
          <Forms
            key={e._id}
            {...{
              d,
              data,
              path,
              post,
              refresh,
              member,
              chooseMember,
              formKind,
              chooseKind,
            }}
          />
        )}
        {tab === "Nomination" && (
          <>
            <Best {...{ d, data, path, post, storage, refresh }} />
            <details>
              <summary>Earlier nomination reviews</summary>
              <section>
                <h2>Nomination review</h2>
                <p>
                  {entries.length} verified participant entries ·{" "}
                  {d.Nomination.length} nominations
                </p>
                {!entries.length && (
                  <p className="warn">
                    Verify a participant entry before preparing a nomination.
                  </p>
                )}
                <details>
                  <summary>Required artifacts and evidence</summary>
                  {[...req.deliverables, ...req.nomination].map((x, i) => (
                    <p key={i}>{x}</p>
                  ))}
                </details>{" "}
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
                    {d.Artifact.filter((a) => a.entryId === entry._id).map(
                      (a) => (
                        <p key={a._id}>
                          {a.title} · {a.url || a.text || a.file?.name}
                        </p>
                      ),
                    )}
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
              </section>
              <section>
                {" "}
                <Editor
                  title="Prepare nomination for review"
                  disabled={!entries.length}
                  inputs={[
                    select(
                      "entryId",
                      "Verified participant entry",
                      entries,
                      (x) => x.author + " · " + x.direction,
                    ),
                    item("reason", "Reason for selection"),
                    item("evaluation", "Actual evaluation or vote results"),
                    item(
                      "evidence",
                      "Event evidence URLs, one per line",
                      "long",
                    ),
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
              </section>
            </details>
          </>
        )}
        {tab === "Activity" && (
          <section>
            <h2>Workflow activity</h2>
            <div className="row">
              <Badge value={d.Run[0]?.status} />{" "}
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
            </div>{" "}
            {d.Log.map((l) => (
              <p className="listItem" key={l._id}>
                {new Date(l.createdAt).toLocaleString()} ·{" "}
                {l.action === ":key" ? "Record updated" : l.action}
              </p>
            ))}
          </section>
        )}
        {preview && (
          <Modal title="File preview" close={() => show(null)}>
            {" "}
            {preview.mime.startsWith("image/") ? (
              <img src={preview.url} alt="Artifact preview" />
            ) : preview.mime.startsWith("audio/") ? (
              <audio controls src={preview.url} />
            ) : preview.mime.startsWith("video/") ? (
              <video controls src={preview.url} />
            ) : (
              <iframe title="Document preview" src={preview.url} />
            )}
          </Modal>
        )}
      </div>
    </>
  );
}
