"use client";
import { useEffect, useState } from "react";
import { request, run, notify } from "./state";
import { Badge, Empty, when, Modal } from "./ui";
import { FormDesk, download } from "./forms";
const labels = {
  name: "Full name",
  email: "Email",
  phone: "Mobile number",
  college: "College or university",
  department: "Department",
  year: "Academic year",
  ambassadorName: "Ambassador name",
  ambassadorEmail: "Ambassador email",
  gid: "Ambassador GID",
  campus: "Campus",
  city: "City",
  state: "State",
};
const title = (k) => labels[k] || k;
function Profile({ m, post, close, defaults }) {
  const [values, set] = useState(defaults || m?.profile || {}),
    [custom, key] = useState("");
  const keys = [
    ...new Set([
      ...(defaults
        ? [
            "college",
            "ambassadorName",
            "ambassadorEmail",
            "gid",
            "location",
            "eventType",
            "campus",
            "city",
            "state",
          ]
        : Object.keys(labels)),
      ...Object.keys(values),
    ]),
  ].filter((k) => k !== "consent");
  return (
    <form
      className="stack"
      onSubmit={(ev) => {
        ev.preventDefault();
        run(async () => {
          const changes = Object.fromEntries(
            Object.entries(values).filter(([, v]) => v !== undefined),
          );
          await post(
            defaults ? "/defaults" : "/roster",
            defaults
              ? changes
              : { memberIds: m ? [m._id] : undefined, action: "save", changes },
          );
          close();
        });
      }}
    >
      <div className="pGrid">
        {keys.map((k) => (
          <label key={k}>
            {title(k)}
            <input
              type={/email/i.test(k) ? "email" : "text"}
              value={values[k] ?? ""}
              onChange={(e) => set({ ...values, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <div className="row">
        <input
          className="grow"
          placeholder="Custom field"
          aria-label="Custom field"
          value={custom}
          onChange={(e) => key(e.target.value)}
        />
        <button
          type="button"
          disabled={!custom.trim() || custom.trim() in values}
          onClick={() => {
            set({ ...values, [custom.trim()]: "" });
            key("");
          }}
        >
          Add field
        </button>
      </div>
      {!defaults && (
        <label className="row">
          <input
            type="checkbox"
            checked={!!values.consent}
            onChange={(e) => set({ ...values, consent: e.target.checked })}
          />
          Participant consent confirmed
        </label>
      )}
      <button className="primary">
        {defaults ? "Save event defaults" : "Save participant"}
      </button>
    </form>
  );
}
function Import({ path, binary, post, close }) {
  const [text, paste] = useState(""),
    [sheet, set] = useState(null),
    [keys, map] = useState([]),
    [preview, show] = useState([]),
    [selected, pick] = useState([]),
    [error, fail] = useState("");
  async function load(file, format) {
    try {
      fail("");
      show([]);
      set(null);
      const result = await binary(
        path + "/roster/parse?format=" + format,
        file,
      );
      set(result);
      map(result.keys);
    } catch (e) {
      fail(e.message);
    }
  }
  async function check(save) {
    try {
      fail("");
      const result = await post("/roster/import", {
        keys,
        rows: sheet.rows,
        selected: save ? selected : undefined,
      });
      if (save) {
        notify(result.count + " participants added");
        close();
      } else {
        show(result);
        pick(result.filter((x) => !x.errors.length).map((x) => x.index));
      }
    } catch (e) {
      fail(e.message);
    }
  }
  return (
    <section className="glass stack">
      <div className="row">
        <h3 className="grow">Import participants</h3>
        <button
          onClick={() =>
            download(path + "/roster/export?template=1", "participants.csv")
          }
        >
          Download template
        </button>
        <button onClick={close}>Close import</button>
      </div>
      <p>
        Include headers. Review consent and contact details before saving. Only
        selected rows will be added.
      </p>
      <label>
        CSV, XLSX or JSON · 2 MB maximum
        <input
          type="file"
          accept=".csv,.xlsx,.json"
          onChange={(e) => {
            const f = e.target.files[0];
            if (f) load(f, f.name.split(".").pop().toLowerCase());
          }}
        />
      </label>
      <textarea
        aria-label="Paste spreadsheet"
        placeholder="Paste spreadsheet rows including headers"
        value={text}
        onChange={(e) => paste(e.target.value)}
      />
      <button
        disabled={!text.trim()}
        onClick={() => load(new Blob([text]), "paste")}
      >
        Read pasted rows
      </button>
      {error && <p role="alert">{error}</p>}
      {sheet && (
        <>
          <h3>Column mapping</h3>
          <p>
            Edit a destination, enter a custom field or clear it to skip the
            column.
          </p>
          <datalist id="pKeys">
            {[...Object.keys(labels), "consent"].map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
          <div className="pGrid">
            {keys.map((k, i) => (
              <label key={i}>
                {sheet.headers[i]}
                <input
                  list="pKeys"
                  value={k}
                  onChange={(e) => {
                    map(keys.map((x, j) => (i === j ? e.target.value : x)));
                    show([]);
                  }}
                />
              </label>
            ))}
          </div>
          <button onClick={() => check(false)}>Preview import</button>
        </>
      )}
      {!!preview.length && (
        <>
          <h3>
            Import preview · {selected.length} of {preview.length} selected
          </h3>
          <div className="pList">
            {preview.map(({ index, profile, errors, missing }) => (
              <label className="pLine" key={index}>
                <input
                  type="checkbox"
                  disabled={!!errors.length}
                  checked={selected.includes(index)}
                  onChange={(e) =>
                    pick(
                      e.target.checked
                        ? [...selected, index]
                        : selected.filter((i) => i !== index),
                    )
                  }
                />
                <span>
                  Row {index + 2} · {Object.values(profile || {}).join(" · ")}
                  <sub>
                    {errors.join(" · ") ||
                      (missing.length
                        ? "Missing · " + missing.join(", ")
                        : "Ready")}
                  </sub>
                </span>
              </label>
            ))}
          </div>
          <button
            className="primary"
            disabled={!selected.length}
            onClick={() => check(true)}
          >
            Import selected rows
          </button>
        </>
      )}
    </section>
  );
}
function Evidence({ m, path, post, d }) {
  const [list, set] = useState([]);
  useEffect(() => {
    run(async () =>
      set(
        await (await request(path + "/roster/" + m._id + "/evidence")).json(),
      ),
    );
  }, [m._id, path, m.snapshotId]);
  const entries = d.Entry.filter((x) => x.participantId === m.participantId);
  return (
    <section className="stack">
      <h3>Creative evidence</h3>
      <p>
        Only the participant’s own finalized work can be assigned.
        Demonstrations remain in Responses.
      </p>
      {d.Session.filter((s) => entries.some((x) => x._id === s.entryId)).map(
        (s) => (
          <div key={s._id}>
            <b>
              Response {s.responseNumber} · {s.creativeDirection}
            </b>{" "}
            <Badge value={s.verification?.status || s.status} />
            <sub>
              {s.accountEmail} ·{" "}
              {s.verification?.unresolved?.join(", ") ||
                "Check verification in Responses"}
            </sub>
          </div>
        ),
      )}
      {!list.length && <Empty>No finalized participant evidence</Empty>}
      {list.map((x) => (
        <div className="glass stack" key={x.id}>
          <h3>
            {x.title} · v{x.version}
          </h3>
          <p>
            {x.account || "Manual"} · {when(x.at)} ·{" "}
            {x.eligible ? "Ownership confirmed" : "Review required"}
          </p>
          <p>{x.artifacts.join(" · ")}</p>
          <button
            disabled={!x.eligible && m.snapshotId !== x.id}
            onClick={() =>
              run(() =>
                post("/roster/" + m._id + "/evidence", {
                  snapshotId: m.snapshotId === x.id ? null : x.id,
                }),
              )
            }
          >
            {m.snapshotId === x.id ? "Detach evidence" : "Assign verified work"}
          </button>
        </div>
      ))}
    </section>
  );
}
export function People(props) {
  const { d, path, post } = props;
  const [search, find] = useState(""),
    [filter, choose] = useState("active"),
    [panel, open] = useState(""),
    [tab, show] = useState("Profile"),
    [sort, order] = useState("name"),
    [page, go] = useState(0),
    [ids, pick] = useState([]),
    [cols, columns] = useState(["email", "college"]),
    [bulk, setBulk] = useState("college"),
    [update, write] = useState("");
  const fields = [
    ...new Set([
      ...Object.keys(labels),
      ...d.Member.flatMap((m) => Object.keys(m.profile || {})),
    ]),
  ].filter((k) => k !== "consent");
  const selected = d.Member.find((m) => m._id === panel);
  const active = d.Member.filter((m) => !m.archived);
  const status = (m, k) =>
    d.Response.find((x) => x.participantId === m.participantId && x.kind === k)
      ?.status || "NOT_STARTED";
  const confirmed = ["SUBMITTED_CONFIRMED", "SUBMITTED", "VERIFIED"];
  const action = (m) =>
    !m.consent ||
    m.missing.length ||
    ["pre", "feedback"].some((k) => !confirmed.includes(status(m, k)));
  const value = (m, k) => m.profile?.[k] || d.event.defaults?.[k] || "";
  const list = d.Member.filter(
    (m) =>
      (filter === "archive" ? m.archived : !m.archived) &&
      (filter !== "action" || action(m)) &&
      (filter !== "attendance" ||
        d.attendance.some((a) => a.email === m.email)) &&
      Object.values(m.profile || {})
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
  ).sort((a, b) =>
    String(value(a, sort)).localeCompare(String(value(b, sort))),
  );
  const count = (k, done) =>
    active.filter((m) =>
      done
        ? confirmed.includes(status(m, k))
        : d.Response.some(
            (x) =>
              x.kind === k &&
              x.participantId === m.participantId &&
              x.draftVersion &&
              x.status !== "STALE",
          ),
    ).length;
  function close() {
    open("");
    show("Profile");
  }
  async function batch(kind, action) {
    let ok = 0,
      reason = "";
    for (const memberId of ids)
      try {
        await (
          await request(path + "/drafts", "POST", { memberId, kind, action })
        ).json();
        ok++;
      } catch (e) {
        reason = e.message;
      }
    await props.refresh();
    notify(ok + " of " + ids.length + " processed. " + reason);
  }
  if (selected)
    return (
      <div className="stack pSpace">
        <div className="row">
          <button onClick={close}>All participants</button>
          <h2 className="grow">
            {selected.name || selected.email || "Participant"}
          </h2>
          <button
            onClick={() =>
              run(async () => {
                await post("/roster", {
                  memberIds: [selected._id],
                  action: selected.archived ? "restore" : "archive",
                });
                close();
                pick([]);
              })
            }
          >
            {selected.archived ? "Restore" : "Archive"}
          </button>
        </div>
        <div className="row">
          {[
            "Profile",
            "Pre-survey",
            "Creative evidence",
            "Participant feedback",
            "Activity history",
          ].map((x) => (
            <button
              className={tab === x ? "primary" : ""}
              key={x}
              onClick={() => show(x)}
            >
              {x}
            </button>
          ))}
        </div>
        {tab === "Profile" ? (
          <section className="glass stack">
            <p>{selected.missing.join(" · ")}</p>
            <Profile m={selected} {...{ post, close }} />
          </section>
        ) : tab === "Creative evidence" ? (
          <Evidence m={selected} {...props} />
        ) : tab === "Activity history" ? (
          <section>
            {[...(selected.activity || [])].reverse().map((x, i) => (
              <p key={i}>
                {when(x.at)} · {x.action}
              </p>
            ))}
          </section>
        ) : (
          <FormDesk
            key={tab}
            {...props}
            member={selected}
            kind={tab === "Pre-survey" ? "pre" : "feedback"}
          />
        )}
      </div>
    );
  return (
    <div className="stack pSpace">
      <div className="row">
        <h2 className="grow">Participants</h2>
        <button onClick={() => open("defaults")}>Event defaults</button>
        <button onClick={() => open("import")}>Import participants</button>
        <button className="primary" onClick={() => open("add")}>
          Add participant
        </button>
      </div>
      {["add", "defaults"].includes(panel) && (
        <Modal
          title={panel === "add" ? "New participant" : "Event defaults"}
          close={close}
        >
          <Profile
            defaults={panel === "defaults" ? d.event.defaults || {} : null}
            {...{ post, close }}
          />
        </Modal>
      )}
      {panel === "import" && <Import {...props} close={close} />}
      <div className="pStats">
        {[
          ["Active", active.length],
          ["Profiles complete", active.filter((m) => !m.missing.length).length],
          ["Pre drafts", count("pre")],
          ["Pre confirmed", count("pre", true)],
          ["Feedback drafts", count("feedback")],
          ["Feedback confirmed", count("feedback", true)],
          ["Need action", active.filter(action).length],
        ].map(([k, n]) => (
          <div className="glass" key={k}>
            <sub>{k}</sub>
            <strong>{n}</strong>
          </div>
        ))}
      </div>
      <section className="glass stack">
        <div className="row">
          <input
            className="grow"
            type="search"
            placeholder="Search participants"
            aria-label="Search participants"
            value={search}
            onChange={(e) => {
              find(e.target.value);
              go(0);
            }}
          />
          <select
            aria-label="Filter participants"
            value={filter}
            onChange={(e) => {
              choose(e.target.value);
              go(0);
              pick([]);
            }}
          >
            <option value="active">Active</option>
            <option value="action">Need action</option>
            <option value="attendance">Attended</option>
            <option value="archive">Archived</option>
          </select>
          <select
            aria-label="Sort participants"
            value={sort}
            onChange={(e) => order(e.target.value)}
          >
            {fields.map((k) => (
              <option key={k} value={k}>
                Sort by {title(k)}
              </option>
            ))}
          </select>
          <button
            onClick={() =>
              download(
                path +
                  "/roster/export?columns=" +
                  encodeURIComponent(["name", ...cols].join(",")),
                "participants.csv",
              )
            }
          >
            Export active CSV
          </button>
        </div>
        <details>
          <summary>Choose columns</summary>
          <div className="row">
            {fields
              .filter((x) => x !== "name")
              .map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={cols.includes(k)}
                    onChange={(e) =>
                      columns(
                        e.target.checked
                          ? [...cols, k]
                          : cols.filter((x) => x !== k),
                      )
                    }
                  />{" "}
                  {title(k)}
                </label>
              ))}
          </div>
        </details>
        {ids.length > 0 && (
          <div className="stack">
            <div className="row">
              <b>{ids.length} selected</b>
              {["pre", "feedback"].map((k) => (
                <div key={k} className="row">
                  <button onClick={() => run(() => batch(k, "generate"))}>
                    Draft {k}
                  </button>
                  <button onClick={() => run(() => batch(k, "validate"))}>
                    Validate {k}
                  </button>
                </div>
              ))}
            </div>
            <div className="row">
              <select
                aria-label="Bulk field"
                value={bulk}
                onChange={(e) => setBulk(e.target.value)}
              >
                {fields
                  .filter((x) => !["email", "name", "phone"].includes(x))
                  .map((x) => (
                    <option key={x} value={x}>
                      {title(x)}
                    </option>
                  ))}
              </select>
              <input
                aria-label="Bulk value"
                value={update}
                onChange={(e) => write(e.target.value)}
              />
              <button
                onClick={() =>
                  run(async () => {
                    if (
                      confirm(
                        "Update " +
                          bulk +
                          " for " +
                          ids.length +
                          " selected participants?",
                      )
                    ) {
                      await post("/roster", {
                        action: "save",
                        memberIds: ids,
                        changes: { [bulk]: update },
                      });
                      pick([]);
                    }
                  })
                }
              >
                Apply edit
              </button>
            </div>
          </div>
        )}
        {!list.length ? (
          <Empty>No matching participants</Empty>
        ) : (
          <>
            <div className="pTable">
              <table>
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Select filtered participants"
                        checked={list.every((m) => ids.includes(m._id))}
                        onChange={(e) =>
                          pick(e.target.checked ? list.map((m) => m._id) : [])
                        }
                      />
                    </th>
                    {[
                      "Participant",
                      ...cols.map(title),
                      "Evidence",
                      "Pre-survey",
                      "Feedback",
                      "Information",
                      "Updated",
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {list.slice(page * 20, page * 20 + 20).map((m) => (
                    <tr key={m._id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={"Select " + m.name}
                          checked={ids.includes(m._id)}
                          onChange={(e) =>
                            pick(
                              e.target.checked
                                ? [...ids, m._id]
                                : ids.filter((x) => x !== m._id),
                            )
                          }
                        />
                      </td>
                      <td>
                        <button onClick={() => open(m._id)}>
                          {m.name || m.email || "View profile"}
                        </button>
                      </td>
                      {cols.map((k) => (
                        <td key={k}>{value(m, k) || "—"}</td>
                      ))}
                      <td>
                        {m.snapshotId
                          ? "Response " +
                            (d.Session.find(
                              (s) =>
                                s.verification?.snapshotId === m.snapshotId,
                            )?.responseNumber || "outdated")
                          : "—"}
                      </td>
                      <td>
                        <Badge value={status(m, "pre")} />
                      </td>
                      <td>
                        <Badge value={status(m, "feedback")} />
                      </td>
                      <td>
                        {!m.consent
                          ? "Consent pending"
                          : m.missing.join(", ") || "Complete"}
                      </td>
                      <td>{when(m.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row">
              <span className="grow">
                {list.length} records · Page {page + 1}
              </span>
              <button disabled={!page} onClick={() => go(page - 1)}>
                Previous
              </button>
              <button
                disabled={(page + 1) * 20 >= list.length}
                onClick={() => go(page + 1)}
              >
                Next
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
