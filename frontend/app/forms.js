"use client";
import { useState, useEffect } from "react";
import { request, run } from "./state";
import { Badge, human, when, Empty } from "./ui";
export function download(url, name) {
  run(async () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await (await request(url)).blob());
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
}
const display = (v) =>
  typeof v === "object" ? JSON.stringify(v) : String(v ?? "—");
const parse = (v) => {
  try {
    return JSON.parse(v);
  } catch {
    throw Error("Check the JSON format.");
  }
};
export function Account({ data, email, account, set }) {
  return (
    <label>
      Registered Google account
      <select value={account} onChange={(e) => set(e.target.value)}>
        <option value="">Select an account</option>
        {data.accounts
          .filter((a) => !email || a.email === email)
          .map((a) => {
            const b = data.browsers.find((x) => x._id === a.browserId);
            return (
              <option key={a._id} disabled={!a.isActive} value={a._id}>
                {a.email} · {b?.name} / {b?.profileName} ·{" "}
                {human(a.loginStatus)}
              </option>
            );
          })}
      </select>
    </label>
  );
}
export function Setup({ d, kind, data, post, authorized }) {
  const old = d.event.liveForms?.[kind] || {};
  const [url, set] = useState(
      d.event[
        kind === "nomination"
          ? "nominationUrl"
          : kind === "pre"
            ? "preUrl"
            : "feedbackUrl"
      ] || "",
    ),
    [title, name] = useState(old.title || ""),
    [account, pick] = useState(authorized || ""),
    [rule, change] = useState(
      old.account ||
        (kind === "nomination"
          ? "Authorized organizer"
          : "Participant must verify the selected Google account"),
    ),
    [manual, write] = useState(
      old.structure ? JSON.stringify(old.structure, null, 2) : "",
    );
  return (
    <section className="glass stack">
      <div className="row">
        <h3 className="grow">Live form configuration</h3>
        <Badge value={old.status || "NOT_CONFIGURED"} />
      </div>
      <p>
        Version {old.version || "—"} · Last inspected {when(old.lastInspected)}{" "}
        · {old.structure?.questions?.length || 0} visible questions
      </p>
      <label>
        Full Google Forms responder URL
        <input
          type="url"
          placeholder="https://docs.google.com/forms/d/e/…/viewform"
          value={url}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <div className="pGrid">
        <label>
          Form title
          <input value={title} onChange={(e) => name(e.target.value)} />
        </label>
        <label>
          Account requirements
          <input value={rule} onChange={(e) => change(e.target.value)} />
        </label>
      </div>
      <details>
        <summary>Manual form structure</summary>
        <p>
          Paste the visible structure as JSON. Only use entry names observed on
          the live form. Leave blank for offline drafts.
        </p>
        <textarea
          aria-label="Live question JSON"
          value={manual}
          onChange={(e) => write(e.target.value)}
          placeholder={
            '{"title":"Survey","questions":[{"question":"College","type":"text","required":true}]}'
          }
        />
      </details>
      <button
        onClick={() =>
          run(() =>
            post("/form-config", {
              kind,
              url,
              title,
              account: rule,
              structure: manual ? parse(manual) : undefined,
            }),
          )
        }
      >
        Save configuration
      </button>
      {kind !== "nomination" && <Account {...{ data, account }} set={pick} />}
      <button
        disabled={
          !account ||
          !url ||
          url !==
            d.event[
              kind === "nomination"
                ? "nominationUrl"
                : kind === "pre"
                  ? "preUrl"
                  : "feedbackUrl"
            ]
        }
        onClick={() =>
          run(() => post("/form-inspect", { kind, accountId: account }))
        }
      >
        Inspect live form
      </button>
      {old.structure?.questions.map((q, i) => (
        <p key={i}>
          {q.section} · {q.question} · {q.type}{" "}
          {q.required ? " · Required" : ""} · {q.options.join(", ")}{" "}
          {q.constraints} {q.entry}
        </p>
      ))}
      {old.structure?.next && (
        <p className="warn">Additional sections require manual navigation.</p>
      )}
    </section>
  );
}
export function Mappings({ path, post, d, kind, member }) {
  const [ctx, set] = useState(),
    [rows, edit] = useState([]),
    [error, fail] = useState(""),
    [report, show] = useState(),
    [template, write] = useState("");
  useEffect(() => {
    let alive = true;
    request(path + "/mapping/" + kind)
      .then((x) => x.json())
      .then((x) => {
        if (alive) {
          set(x);
          edit(x.fields);
          show(x);
        }
      })
      .catch((e) => fail(e.message));
    return () => {
      alive = false;
    };
  }, [path, kind]);
  if (!ctx)
    return <p role="status">{error || "Loading approved questions…"}</p>;
  const payload = {
    kind,
    memberId: member?._id,
    fields: rows,
    schemaId: ctx.schema._id,
    baseVersion: ctx.latest?.version || 0,
    hash: ctx.hash,
  };
  const update = (i, patch) => {
    edit(rows.map((m, j) => (i === j ? { ...m, ...patch } : m)));
    show(null);
  };
  const version = ctx.approved?.version;
  const keys = [
    "name",
    "email",
    "phone",
    "college",
    "department",
    "year",
    "campus",
    "city",
    "state",
    "gid",
    "ambassadorName",
    "ambassadorEmail",
    "date",
    "month",
    "eventType",
    "location",
    ...Object.keys(member?.profile || {}),
    ...Object.keys(d.event.defaults || {}),
  ];
  return (
    <section className="glass stack">
      <div className="row">
        <h3 className="grow">Field mapping · Schema v{ctx.schema.version}</h3>
        <Badge value={version ? "Approved v" + version : "REVIEW_REQUIRED"} />
      </div>
      <div className="row">
        <button
          onClick={() => {
            edit(ctx.suggestions);
            show(null);
          }}
        >
          Use suggestions
        </button>
        <button
          onClick={() =>
            run(async () =>
              show(
                await post("/mapping", {
                  ...payload,
                  validateOnly: true,
                  approve: false,
                }),
              ),
            )
          }
        >
          Validate and preview
        </button>
        <button
          onClick={() =>
            run(() => post("/mapping", { ...payload, approve: false }))
          }
        >
          Save mapping version
        </button>
        <button
          className="primary"
          disabled={!report?.rows || report?.errors?.length > 0}
          onClick={() =>
            run(() => {
              if (
                confirm(
                  "I checked the approved questions, source mappings and all live differences. Approve this mapping?",
                )
              )
                return post("/mapping", {
                  ...payload,
                  approve: true,
                  reviewed: true,
                });
            })
          }
        >
          Approve mapping
        </button>
      </div>
      <details>
        <summary>Templates and version history</summary>
        {d.FormMap.filter((x) => x.kind === kind).map((x) => (
          <button
            key={x._id}
            onClick={() => write(JSON.stringify(x.fields, null, 2))}
          >
            v{x.version} · {x.approved ? "Approved" : "Draft"}
          </button>
        ))}
        <textarea
          aria-label="Mapping template"
          placeholder="Paste a JSON mapping array or select a version"
          value={template}
          onChange={(e) => write(e.target.value)}
        />
        <div className="row">
          <button onClick={() => write(JSON.stringify(rows, null, 2))}>
            Show current template
          </button>
          <button
            onClick={() =>
              run(() => {
                const list = parse(template);
                if (!Array.isArray(list)) throw Error("Use an array.");
                edit(
                  ctx.suggestions.map((x) => {
                    const y = list.find((y) => y.formFieldId === x.formFieldId);
                    return y
                      ? {
                          ...x,
                          sourceType: String(y.sourceType),
                          sourcePath: String(y.sourcePath),
                          liveIndex: -1,
                        }
                      : x;
                  }),
                );
                show(null);
              })
            }
          >
            Apply matching fields
          </button>
        </div>
      </details>
      {[...(report?.errors || []), ...(report?.diff || [])].map((x, i) => (
        <p className="warn" key={i}>
          {x}
        </p>
      ))}
      <datalist id="paths">
        {[...new Set(keys)].map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>
      {rows.map((m, i) => {
        const f = ctx.schema.fields.find((x) => x.id === m.formFieldId),
          r = report?.rows?.find((x) => x.id === m.formFieldId);
        const paths =
          ctx.sources?.[m.sourceType] ||
          (m.sourceType === "ARTIFACT"
            ? ctx.reqs.map((a) => [a.id, a.title])
            : m.sourceType === "CONVERSATION"
              ? ["title", "url", "shareUrl"].map((x) => [x, x])
              : null);
        return (
          <div key={m.formFieldId} className="mapRow">
            <div>
              <b>
                {i + 1}. {f.question}
              </b>
              <sub>
                {human(f.fieldType || f.type)} ·{" "}
                {f.required ? "Required" : "Optional"} ·{" "}
                {Math.round(m.confidence * 100)}% suggestion
              </sub>
              <p>{f.options?.join(" · ")}</p>
              {f.rules?.when && (
                <sub>
                  When {f.rules.when.field} = {f.rules.when.equals}
                </sub>
              )}
            </div>
            <div className="stack">
              <select
                aria-label={"Source for " + f.question}
                value={m.sourceType}
                onChange={(e) =>
                  update(i, {
                    sourceType: e.target.value,
                    sourcePath: e.target.value === "ANSWER" ? f.id : "",
                  })
                }
              >
                {[
                  "PROFILE",
                  "AMBASSADOR",
                  "EVENT",
                  "THEME",
                  "ARTIFACT",
                  "CONVERSATION",
                  "ANSWER",
                  ...(kind === "nomination"
                    ? Object.keys(ctx.sources || {})
                    : ["CONSTANT"]),
                  "UNMAPPED",
                ].map((x) => (
                  <option key={x} value={x}>
                    {x === "ANSWER"
                      ? kind === "nomination"
                        ? "Confirmed manual answer"
                        : "Participant answer"
                      : human(x)}
                  </option>
                ))}
              </select>
              {paths ? (
                <select
                  aria-label="Evidence source"
                  value={m.sourcePath}
                  onChange={(e) => update(i, { sourcePath: e.target.value })}
                >
                  <option value="">Select evidence</option>
                  {paths.map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              ) : (
                !["ANSWER", "THEME", "UNMAPPED"].includes(m.sourceType) && (
                  <input
                    aria-label="Field or constant"
                    placeholder="Field or non-sensitive constant"
                    list="paths"
                    value={m.sourcePath}
                    onChange={(e) => update(i, { sourcePath: e.target.value })}
                  />
                )
              )}
              <select
                aria-label={"Live match for " + f.question}
                value={m.liveIndex}
                onChange={(e) =>
                  update(i, { liveIndex: Number(e.target.value) })
                }
              >
                <option value={-1}>Manual · no live match</option>
                {ctx.config.structure?.questions.map((q, n) => (
                  <option key={n} value={n}>
                    {n + 1}. {q.question}
                  </option>
                ))}
              </select>
            </div>
            <div>
              {r ? (
                <>
                  <b>{r.hidden ? "Conditional · hidden" : display(r.value)}</b>
                  <sub>
                    {r.source} {r.manual ? " · Manual" : ""}
                  </sub>
                  <p className="warn">{r.error}</p>
                </>
              ) : (
                <sub>Validate to preview this participant’s answer.</sub>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
function Answers({ member, kind, post, d }) {
  const schema = d.Schema.find((s) => s.approved && s.kind === kind);
  const [values, set] = useState(() =>
      Object.fromEntries(
        Object.entries(member.provided?.[kind] || {}).filter(
          ([, v]) => v.schemaId === schema?._id,
        ),
      ),
    ),
    [paste, write] = useState("");
  const maps = d.FormMap.find(
    (x) => x.kind === kind && x.approved && x.schemaId === schema?._id,
  );
  const questions =
    schema?.fields.filter((f) =>
      maps?.fields.some(
        (x) => x.formFieldId === f.id && x.sourceType === "ANSWER",
      ),
    ) || [];
  function update(f, patch) {
    set({
      ...values,
      [f.id]: {
        ...values[f.id],
        state: "PROVIDED",
        origin: "PARTICIPANT",
        ...patch,
      },
    });
  }
  return (
    <section className="glass stack">
      <h3>Participant answers</h3>
      <p>
        Ask the participant to supply and confirm their answers. Required
        answers cannot be marked not applicable. Change mapped profile
        information under Profile.
      </p>
      {!questions.length && (
        <Empty>
          No participant questions mapped. Check the approved mapping.
        </Empty>
      )}
      {questions.map((f) => {
        const x = values[f.id] || {},
          v = x.value ?? "",
          many = f.type === "checkbox",
          grid = f.type === "grid",
          setValue = (value) => update(f, { value });
        return (
          <div key={f.id} className="mapRow">
            <div>
              <b>
                {f.question}
                {f.required ? " *" : ""}
              </b>
              <sub>
                {f.id} · {human(x.origin || "Missing")}
              </sub>
              {f.type === "file" && (
                <p>
                  Enter the filename only. Select the original file yourself in
                  Google Forms.
                </p>
              )}
            </div>
            <div>
              {grid ? (
                (f.rules.rows || []).map((k) => (
                  <label key={k}>
                    {k}
                    <select
                      multiple={f.fieldType === "CHECKBOX_GRID"}
                      value={
                        v[k] ?? (f.fieldType === "CHECKBOX_GRID" ? [] : "")
                      }
                      onChange={(e) =>
                        setValue({
                          ...v,
                          [k]: e.target.multiple
                            ? Array.from(
                                e.target.selectedOptions,
                                (o) => o.value,
                              )
                            : e.target.value,
                        })
                      }
                    >
                      <option value="">Choose</option>
                      {f.options.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  </label>
                ))
              ) : f.options?.length ? (
                <select
                  aria-label={f.question}
                  multiple={many}
                  value={v || (many ? [] : "")}
                  onChange={(e) =>
                    setValue(
                      many
                        ? Array.from(e.target.selectedOptions, (o) => o.value)
                        : e.target.value,
                    )
                  }
                >
                  {!many && <option value="">Choose</option>}
                  {f.options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              ) : f.type === "paragraph" ? (
                <textarea
                  aria-label={f.question}
                  value={v}
                  onChange={(e) => setValue(e.target.value)}
                />
              ) : (
                <input
                  type={
                    ["date", "time", "number", "email"].includes(f.type)
                      ? f.type
                      : "text"
                  }
                  aria-label={f.question}
                  value={v}
                  onChange={(e) => setValue(e.target.value)}
                />
              )}
            </div>
            <select
              aria-label={"Confirmation for " + f.question}
              value={x.state || "MISSING"}
              onChange={(e) =>
                update(f, {
                  origin: x.origin || "PARTICIPANT",
                  state: e.target.value,
                })
              }
            >
              {[
                "MISSING",
                "PROVIDED",
                "CONFIRMED",
                ...(!f.required ? ["NOT_APPLICABLE"] : []),
              ].map((t) => (
                <option key={t} value={t}>
                  {human(t)}
                </option>
              ))}
            </select>
          </div>
        );
      })}
      <details>
        <summary>Import collected answers</summary>
        <p>
          Paste this participant’s JSON object keyed by question ID. Imported
          answers require confirmation.
        </p>
        <textarea
          aria-label="Collected answers"
          value={paste}
          onChange={(e) => write(e.target.value)}
        />
        <button
          onClick={() =>
            run(() => {
              const obj = parse(paste);
              const next = { ...values };
              for (const f of questions)
                if (Object.hasOwn(obj, f.id))
                  next[f.id] = {
                    value: obj[f.id],
                    state: "PROVIDED",
                    origin: "IMPORTED",
                  };
              set(next);
            })
          }
        >
          Preview answers
        </button>
      </details>
      <button
        disabled={!questions.length}
        onClick={() =>
          run(() => {
            if (
              confirm(
                "These are this participant’s own answers. They personally confirmed every answer marked confirmed.",
              )
            )
              return post("/answers", {
                kind,
                memberId: member._id,
                values,
                confirmed: true,
              });
          })
        }
      >
        Save participant answers
      </button>
    </section>
  );
}
function Draft({ path, member, kind, d, post, data }) {
  const [record, set] = useState(),
    [history, list] = useState([]),
    [account, pick] = useState(""),
    [receipt, write] = useState(""),
    [busy, wait] = useState(false);
  const current = d.Response.find(
    (x) => x.participantId === member.participantId && x.kind === kind,
  );
  const url = path + "/drafts/" + member._id + "/" + kind;
  useEffect(() => {
    let active = true;
    run(async () => {
      const x = await (await request(url)).json();
      if (active) {
        set(x.record);
        list(x.history);
      }
    });
    return () => {
      active = false;
    };
  }, [url, current?.updatedAt]);
  function act(action, more = {}) {
    run(async () => {
      wait(true);
      try {
        await post("/drafts", {
          kind,
          memberId: member._id,
          action,
          version: current?.draftVersion || 0,
          ...more,
        });
      } finally {
        wait(false);
      }
    });
  }
  const locked = ["SUBMITTED_CONFIRMED", "VERIFIED", "SUBMITTED"].includes(
      current?.status,
    ),
    old = record && record.version !== current?.draftVersion;
  return (
    <section className="glass stack">
      <div className="row">
        <h3 className="grow">
          {kind === "pre" ? "Pre-survey" : "Feedback"} draft
        </h3>
        <Badge value={current?.status || "NOT_STARTED"} />
      </div>
      {kind === "pre" && (
        <p className="warn">
          Complete the pre-survey before the activity. Never reconstruct answers
          after the event.
        </p>
      )}
      {current?.status === "STALE" && (
        <p role="alert">
          Data or evidence changed. Review the sources and regenerate before
          approval.
        </p>
      )}
      {!member.consent && (
        <p className="warn">
          Confirm consent in Profile before preparing a draft.
        </p>
      )}
      {!locked && (
        <div className="row">
          <button
            className="primary"
            disabled={busy || !member.consent}
            onClick={() => {
              if (
                !record ||
                confirm(
                  "Generate a new revision with current mappings and evidence? Previous versions are retained.",
                )
              )
                act("generate", { replace: !!record });
            }}
          >
            {record ? "Regenerate draft" : "Generate draft"}
          </button>
          {record && !old && (
            <>
              <button disabled={busy} onClick={() => act("validate")}>
                Validate draft
              </button>
              <button
                disabled={busy || current.status !== "READY_FOR_REVIEW"}
                onClick={() => {
                  if (
                    confirm(
                      "I reviewed every source and the participant confirmed their answers.",
                    )
                  )
                    act("approve", { confirmed: true });
                }}
              >
                Approve draft
              </button>
            </>
          )}
        </div>
      )}
      {record ? (
        <>
          <div className="row">
            <select
              aria-label="Draft version"
              value={record.version}
              onChange={(e) =>
                run(async () =>
                  set(
                    (
                      await (
                        await request(url + "?version=" + e.target.value)
                      ).json()
                    ).record,
                  ),
                )
              }
            >
              {history.map((x) => (
                <option key={x.version} value={x.version}>
                  Draft v{x.version} · {when(x.createdAt)}
                </option>
              ))}
            </select>
            <sub>
              Schema v{record.schemaVersion} · Mapping v{record.mappingVersion}
            </sub>
            {["json", "text"].map((ext) => (
              <button
                key={ext}
                onClick={() =>
                  download(
                    url + "?version=" + record.version + "&export=" + ext,
                    kind + "-draft." + ext,
                  )
                }
              >
                Export {ext}
              </button>
            ))}
          </div>
          {record.rows.map((x) => (
            <div key={x.id} className="mapRow">
              <b>
                {x.question}
                {x.required ? " *" : ""}
              </b>
              <div>
                {x.hidden ? "Hidden by condition" : display(x.value)}
                <sub>
                  {x.source}
                  {x.sourcePath &&
                    !x.source?.endsWith(" · " + x.sourcePath) &&
                    " · " + x.sourcePath}
                </sub>
                {x.proof && (
                  <sub>
                    Artifact v{x.proof.artifactVersion} · {x.proof.verification}
                  </sub>
                )}
              </div>
              <div className={x.error ? "warn" : ""}>
                {x.error ||
                  (x.hidden ? "Skipped" : x.manual ? "Manual action" : "Valid")}
              </div>
            </div>
          ))}
          {current.prep && (
            <p>
              {current.prep.stage} · {current.prep.count ?? 0} fields prepared ·{" "}
              {current.prep.manual?.join(", ")}
            </p>
          )}
          {!locked &&
            current.approvedAt &&
            current.status !== "STALE" &&
            !old && (
              <>
                <Account
                  data={data}
                  email={member.email}
                  account={account}
                  set={pick}
                />
                <button
                  disabled={!account || busy || !member.email}
                  onClick={() => act("prepare", { accountId: account })}
                >
                  Open and prepare form
                </button>
                <p>
                  Review the account, conditional sections and uploads in Google
                  Forms. Only the participant can submit.
                </p>
                <details>
                  <summary>Record an observed submission</summary>
                  <label>
                    Receipt or confirmation reference
                    <input
                      value={receipt}
                      onChange={(e) => write(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={!receipt.trim() || busy}
                    onClick={() => {
                      if (
                        confirm(
                          "The participant submitted this exact form and I saw the confirmation.",
                        )
                      )
                        act("confirm", { receipt, confirmed: true });
                    }}
                  >
                    Record manual confirmation
                  </button>
                </details>
              </>
            )}
          {locked && (
            <p>
              {human(current.confirmation?.source || "Earlier confirmation")} ·{" "}
              {when(current.confirmation?.at)}
            </p>
          )}
        </>
      ) : current ? (
        <details>
          <summary>Earlier record · {human(current.status)}</summary>
          {Object.entries(current.answers || {}).map(([key, value]) => (
            <p key={key}>
              <b>{key}</b> · {display(value)}
            </p>
          ))}
        </details>
      ) : (
        <Empty>
          No saved draft. Review the mapping and participant answers first.
        </Empty>
      )}
    </section>
  );
}
export function FormDesk(props) {
  const [tab, select] = useState(props.member ? "Draft" : "Configuration");
  const { d, kind, member } = props;
  const id = member?._id + "-" + kind;
  return (
    <div className="stack pSpace">
      <div className="row">
        {["Configuration", "Mapping", "Answers", "Draft"].map((t) => (
          <button
            key={t}
            className={t === tab ? "primary" : ""}
            onClick={() => select(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Configuration" ? (
        <Setup
          key={kind + JSON.stringify(d.event.liveForms?.[kind])}
          {...props}
        />
      ) : tab === "Mapping" ? (
        <Mappings
          key={id + d.FormMap.length + d.event.approvedVersion}
          {...props}
        />
      ) : !member ? (
        <Empty>Register or select a participant.</Empty>
      ) : tab === "Answers" ? (
        <Answers key={id + member.updatedAt} {...props} />
      ) : (
        <Draft key={id} {...props} />
      )}
    </div>
  );
}
export function Forms(props) {
  const { d, member, chooseMember, formKind, chooseKind } = props;
  const members = d.Member.filter((m) => !m.archived),
    selected = members.find((m) => m._id === member) || members[0];
  return (
    <div className="stack pSpace">
      <h2>Participant forms</h2>
      <div className="pGrid">
        <label>
          Participant
          <select
            aria-label="Participant"
            value={selected?._id || ""}
            onChange={(e) => chooseMember(e.target.value)}
          >
            {members.map((m) => (
              <option key={m._id} value={m._id}>
                {m.name} · {m.email}
              </option>
            ))}
          </select>
        </label>
        <label>
          Form
          <select
            aria-label="Form"
            value={formKind}
            onChange={(e) => chooseKind(e.target.value)}
          >
            <option value="pre">Pre-survey</option>
            <option value="feedback">Feedback</option>
          </select>
        </label>
      </div>
      <FormDesk {...props} member={selected} kind={formKind} />
    </div>
  );
}
