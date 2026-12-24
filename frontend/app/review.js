"use client";
import { useState } from "react";
import { Badge, human, when } from "./ui";
import { Requirements } from "./event-ui";
import { request } from "./state";
export function AnalysisControls({ d, post, view }) {
  const [authorized, allow] = useState(false),
    [images, include] = useState(false),
    [fullMultiPass, forceFull] = useState(false),
    [busy, set] = useState(false),
    [error, fail] = useState("");
  const e = d.event,
    p = e.progress;
  async function start(ai) {
    set(true);
    fail("");
    try {
      await post(
        ai ? "/analyze" : "/local-analysis",
        ai ? { authorized, images, fullMultiPass } : {},
      );
      view("Requirements");
    } catch (err) {
      fail(err.message);
    } finally {
      set(false);
    }
  }
  return (
    <div className="mb-4">
      <div className="row">
        <h2>Requirement analysis</h2>
        <Badge value={e.analysisStatus || "DRAFT"} />
        {e.approvedVersion && (
          <span>Active approval · v{e.approvedVersion}</span>
        )}
      </div>
      {e.stale && (
        <p className="warn">
          Sources changed. Analyze again to update the draft.
        </p>
      )}
      <p role="status">
        {p?.step}{" "}
        {p && (
          <>
            · {p.processed} processed · {p.remaining} remaining{" "}
            {p.questions != null && (
              <>
                · {p.questions} questions · {p.artifacts} artifacts ·{" "}
                {p.warnings} warnings
              </>
            )}
          </>
        )}
      </p>
      <label className="row my-3">
        <input
          type="checkbox"
          checked={authorized}
          onChange={(x) => allow(x.target.checked)}
        />
        I checked the materials for personal data and authorize sending the
        event brief and extracted text to the configured AI provider.
      </label>
      {d.vision && (
        <label className="row">
          <input
            type="checkbox"
            checked={images}
            onChange={(x) => include(x.target.checked)}
          />
          Also send original images. I confirmed they contain no personal data.
        </label>
      )}
      <label className="row">
        <input
          type="checkbox"
          checked={fullMultiPass}
          onChange={(x) => forceFull(x.target.checked)}
        />
        Force full multi-pass AI extraction (disable template-assisted page reuse)
      </label>
      <div className="row">
        <button
          className="primary"
          disabled={busy || !authorized}
          onClick={() => start(true)}
        >
          Analyze requirements
        </button>
        <button disabled={busy} onClick={() => start(false)}>
          Extract draft questions locally
        </button>
        <button onClick={() => view("Event setup")}>
          Upload source documents
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
const artifactTypes =
  "TEXT PROMPT PROMPT_LIST CHAT_LINK DOCUMENT DOCUMENT_LINK IMAGE IMAGE_GENERATION_LINK AUDIO AUDIO_GENERATION_LINK VIDEO VIDEO_GENERATION_LINK PRESENTATION PRESENTATION_SCRIPT PDF FILE PARTICIPANT_REFLECTION OTHER".split(
    " ",
  );
const sources =
  "PARTICIPANT_PROFILE AMBASSADOR_PROFILE EVENT_CONFIGURATION CREATIVE_ARTIFACT PARTICIPANT_CONFIRMED_FEEDBACK ACTUAL_EVENT_EVIDENCE ADMINISTRATOR_INPUT MANUAL_REVIEW".split(
    " ",
  );
const format = (x) => JSON.stringify(x, null, 2);
export function Review({ d, post, req, forms }) {
  const history = d.Analysis || [],
    [index, choose] = useState(0),
    revision = history[index];
  const initial = revision?.configuration || { requirements: req, forms };
  return (
    <section>
      <div className="row">
        <label>
          Analysis version{" "}
          <select
            value={index}
            disabled={!history.length}
            onChange={(e) => choose(Number(e.target.value))}
          >
            {history.length ? (
              history.map((a, i) => (
                <option key={a._id} value={i}>
                  v{a.version} · {a.approved ? "Approved" : "Draft"} ·{" "}
                  {a.origin} · {when(a.createdAt)}
                </option>
              ))
            ) : (
              <option>Current configuration</option>
            )}
          </select>
        </label>
        <span>
          {revision?.provider} {revision?.model}
        </span>
      </div>
      <ReviewBody
        key={index}
        {...{ initial, revision, d, post }}
        locked={index > 0 || d.event.stale}
      />
    </section>
  );
}
function ReviewBody({ initial, revision, d, post, locked }) {
  const [value, set] = useState(() => structuredClone(initial)),
    [error, fail] = useState(""),
    [notice, inform] = useState(""),
    [reviewed, confirm] = useState(false),
    [busy, wait] = useState(false),
    [json, edit] = useState(null);
  const r = value.requirements,
    items = r.artifacts || [];
  const tpl = revision?.templateReport || null;
  const metrics = revision?.metrics || null;
  const statusByFieldId = new Map();
  if (tpl?.forms) {
    for (const grp of Object.values(tpl.forms)) {
      for (const x of grp.matched || []) statusByFieldId.set(x.fieldId, x);
      for (const x of grp.modified || []) statusByFieldId.set(x.fieldId, x);
      for (const x of grp.newFields || []) statusByFieldId.set(x.fieldId, x);
      for (const x of grp.ambiguous || []) statusByFieldId.set(x.fieldId, x);
    }
  }
  function cite(ref) {
    return (
      (d.Document.find((x) => x._id === ref.document)?.file.name ||
        ref.document) +
      " · p. " +
      ref.page
    );
  }
  function change(obj, key, v) {
    obj[key] = v;
    set(structuredClone(value));
    confirm(false);
  }
  async function save(approve) {
    wait(true);
    fail("");
    inform("");
    try {
      await post(approve ? "/requirements" : "/draft-requirements", {
        ...value,
        reviewed,
        baseVersion: revision?.version || 0,
      });
    } catch (err) {
      fail(err.message);
    } finally {
      wait(false);
    }
  }
  async function saveAsTemplate(approve) {
    wait(true);
    fail("");
    inform("");
    try {
      const fields = [];
      for (const [kind, list] of Object.entries(value.forms || {})) {
        for (const f of list) {
          if (f.type === "section") continue;
          if (f.source === "CREATIVE_ARTIFACT") continue;
          const match = statusByFieldId.get(f.id);
          fields.push({
            canonicalId:
              match?.canonicalId ||
              `${kind}.${String(f.id || "field").replace(/[^A-Za-z0-9_]/g, "_")}`,
            kind,
            section: f.section || "",
            label: f.question,
            aliases: [f.question],
            fieldType: f.fieldType || f.type || "SHORT_TEXT",
            required: !!f.required,
            source: f.source || "MANUAL_REVIEW",
            mapping: f.mapping || "",
            options: Array.isArray(f.options) ? f.options : [],
            rules: f.rules || {},
            validation: f.validation || {},
            description: f.description || "",
            knownInconsistency: match?.knownInconsistency || "",
            toolSlot: match?.toolSlot || "",
            verified: !!approve,
          });
        }
      }
      const saved = await request("/api/monthly/templates", {
        method: "POST",
        body: JSON.stringify({
          key: tpl?.templateKey || "gsa-monthly-default",
          name: tpl?.templateName || "GSA Monthly Event Recurring Template",
          fields,
          approve: !!approve,
          sourceEventId: d.event._id,
        }),
      });
      inform(
        `Saved template v${saved.version} (${approve ? "approved & active" : "draft"}).`,
      );
    } catch (err) {
      fail(err.message);
    } finally {
      wait(false);
    }
  }
  const allFormRows = Object.entries(value.forms || {}).flatMap(([kind, list]) =>
    list.map((f) => ({ kind, f })),
  );
  const grouped = [
    {
      key: "profiles",
      title: "1. Participant and ambassador details",
      rows: allFormRows.filter(
        ({ f }) =>
          f.type !== "section" &&
          ["PARTICIPANT_PROFILE", "AMBASSADOR_PROFILE"].includes(f.source),
      ),
    },
    {
      key: "pre",
      title: "2. Pre-survey",
      rows: allFormRows.filter(
        ({ kind, f }) =>
          kind === "pre" &&
          f.type !== "section" &&
          !["PARTICIPANT_PROFILE", "AMBASSADOR_PROFILE"].includes(f.source) &&
          f.source !== "CREATIVE_ARTIFACT" &&
          !f.artifactId,
      ),
    },
    {
      key: "feedback",
      title: "3. Recurring feedback",
      rows: allFormRows.filter(
        ({ kind, f }) =>
          kind === "feedback" &&
          f.type !== "section" &&
          !["PARTICIPANT_PROFILE", "AMBASSADOR_PROFILE"].includes(f.source) &&
          f.source !== "CREATIVE_ARTIFACT",
      ),
    },
    {
      key: "creative",
      title: "4. Event-specific creative questions",
      rows: allFormRows.filter(
        ({ f }) => f.type !== "section" && f.source === "CREATIVE_ARTIFACT",
      ),
    },
    {
      key: "nomination",
      title: "5. Nomination",
      rows: allFormRows.filter(
        ({ kind, f }) =>
          kind === "nomination" &&
          f.type !== "section" &&
          !["PARTICIPANT_PROFILE", "AMBASSADOR_PROFILE"].includes(f.source) &&
          f.source !== "CREATIVE_ARTIFACT",
      ),
    },
  ];
  function renderFieldEditor(kind, f) {
    const match = statusByFieldId.get(f.id);
    return (
      <details key={kind + ":" + f.id}>
        <summary>
          {f.question} · <Badge value={match?.status || "NEW"} /> ·{" "}
          {human(kind)} · {human(f.fieldType || f.type)} ·{" "}
          {items.find((a) => a.id === f.artifactId)?.title || human(f.source)}
        </summary>
        <p>
          {f.id}
          {match?.canonicalId ? ` · canonical: ${match.canonicalId}` : ""} ·{" "}
          {cite(f)} · {Math.round(f.confidence * 100)}% ·{" "}
          {human(f.review || "PENDING")}
        </p>
        {match?.diffs?.length > 0 && (
          <p className="warn">Changes vs template: {match.diffs.join("; ")}</p>
        )}
        {match?.knownInconsistency && (
          <p className="warn">Source discrepancy: {match.knownInconsistency}</p>
        )}
        <label>
          Question
          <textarea
            value={f.question}
            onChange={(e) => change(f, "question", e.target.value)}
          />
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={f.required}
            onChange={(e) => change(f, "required", e.target.checked)}
          />
          Required
        </label>
        <label>
          Answer options, one per line
          <textarea
            value={(f.options || []).join("\n")}
            onChange={(e) =>
              change(
                f,
                "options",
                e.target.value ? e.target.value.split("\n") : [],
              )
            }
          />
        </label>
        <label>
          Source
          <select
            value={f.source}
            onChange={(e) => change(f, "source", e.target.value)}
          >
            {[...new Set([...sources, f.source])].map((t) => (
              <option key={t} value={t}>
                {human(t)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Related artifact
          <select
            value={f.artifactId || ""}
            onChange={(e) => {
              for (const a of items)
                a.fields = a.fields.filter((id) => id !== f.id);
              const a = items.find((x) => x.id === e.target.value);
              if (a) {
                a.fields.push(f.id);
                f.source =
                  a.type === "PARTICIPANT_REFLECTION"
                    ? "PARTICIPANT_CONFIRMED_FEEDBACK"
                    : "CREATIVE_ARTIFACT";
              } else f.source = "MANUAL_REVIEW";
              change(f, "artifactId", a?.id || null);
            }}
          >
            <option value="">No mapping</option>
            {items.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
        </label>
        <p>
          {f.section} {f.description}
        </p>
        <pre>{format({ rules: f.rules, validation: f.validation })}</pre>
      </details>
    );
  }
  return (
    <>
      <Requirements
        e={{ approved: revision?.approved ?? d.event.approved }}
        req={r}
        forms={value.forms}
      />
      {tpl && (
        <details open>
          <summary>
            Template coverage · {tpl.templateName} v{tpl.templateVersion} ·{" "}
            {tpl.summary.matched} matched · {tpl.summary.modified} modified ·{" "}
            {tpl.summary.new} new · {tpl.summary.notPresent} not present ·{" "}
            {tpl.summary.ambiguous} ambiguous
          </summary>
          <div className="guideGrid">
            {Object.entries(tpl.forms || {}).map(([kind, tf]) => (
              <div key={kind} className="guideCard">
                <b>{human(kind)}</b>
                <sub>
                  {tf.summary.matched} matched · {tf.summary.modified} modified
                  · {tf.summary.new} new · {tf.summary.notPresent} missing ·{" "}
                  {tf.summary.ambiguous} ambiguous
                </sub>
                {tf.notPresent?.length > 0 && (
                  <details>
                    <summary>
                      Missing recurring ({tf.notPresent.length})
                    </summary>
                    {tf.notPresent.map((x) => (
                      <p key={x.canonicalId}>
                        {x.label} ({x.canonicalId})
                      </p>
                    ))}
                  </details>
                )}
              </div>
            ))}
          </div>
          {metrics && (
            <p>
              <b>Analysis metrics:</b> {metrics.aiRequests || 0} AI request(s) ·{" "}
              {metrics.promptTokens || 0} prompt /{" "}
              {metrics.completionTokens || 0} completion tokens ·{" "}
              {((metrics.durationMs || 0) / 1000).toFixed(1)}s ·{" "}
              {metrics.aiPages || 0} AI page(s) / {metrics.skippedPages || 0}{" "}
              skipped · {metrics.deterministicFields || 0} deterministic /{" "}
              {metrics.knownMatchedFields || 0} matched ·{" "}
              {metrics.fullMultiPass ? "full multi-pass" : "template-assisted"}
            </p>
          )}
          <div className="row">
            <button disabled={busy} onClick={() => saveAsTemplate(false)}>
              Save template draft
            </button>
            <button disabled={busy} onClick={() => saveAsTemplate(true)}>
              Approve reusable template version
            </button>
          </div>
          {notice && <p role="status">{notice}</p>}
        </details>
      )}
      <details>
        <summary>
          Source references · {Math.round((r.confidence || 0) * 100)}%
          confidence
        </summary>
        {r.references?.map((ref, i) => (
          <p key={i}>
            {ref.topic} · {cite(ref)}
          </p>
        ))}
        {revision?.inputs?.map((x) => (
          <p key={x.document}>
            {x.role} · {x.document} · {x.checksum}
          </p>
        ))}
      </details>
      {revision?.coverage && (
        <details open>
          <summary>
            Extraction coverage ·{" "}
            {revision.coverage.matchedQuestionBlocks ??
              revision.coverage.totalExtracted}
            /
            {revision.coverage.confirmedQuestionBlocks ??
              revision.coverage.totalCandidates}{" "}
            question blocks matched ·{" "}
            {revision.coverage.unmatchedQuestionBlocks ?? 0} unmatched ·{" "}
            {revision.coverage.totalExtracted} answerable ·{" "}
            {revision.coverage.sectionHeadings ?? 0} sections ·{" "}
            {revision.coverage.descriptionFragments ?? 0} desc lines ·{" "}
            {revision.coverage.pagesWithCompleteCoverage ?? 0}/
            {revision.coverage.pagesProcessed ?? 0} pages complete ·{" "}
            {revision.coverage.artifactCount} artifacts ·{" "}
            {revision.coverage.sourceReferencesCount} source refs
          </summary>
          <div className="guideGrid">
            {Object.entries(revision.coverage.forms || {}).map(([kind, c]) => (
              <div key={kind} className="guideCard">
                <b>{human(kind)}</b>
                <sub>
                  {c.pagesWithCompleteCoverage ?? 0}/{c.pagesProcessed} page(s)
                  complete · {c.matchedQuestionBlocks ?? c.extractedCount}/
                  {c.confirmedQuestionBlocks ?? c.candidateCount} matched ·{" "}
                  {c.extractedCount} answerable · {c.sectionCount ?? 0} sections
                  · {c.descriptionFragments ?? 0} desc fragments
                </sub>
                {c.unmatchedCandidates?.length > 0 && (
                  <details>
                    <summary className="warn">
                      Unmatched question blocks ({c.unmatchedCandidates.length})
                    </summary>
                    {c.unmatchedCandidates.map((u, ui) => (
                      <p key={ui}>
                        p. {u.page} · {u.text}
                      </p>
                    ))}
                  </details>
                )}
                {c.possibleDuplicates?.length > 0 && (
                  <sub className="warn">
                    {c.possibleDuplicates.length} possible duplicate(s)
                  </sub>
                )}
                {c.pagesRequiringReview?.length > 0 && (
                  <sub className="warn">
                    Review pages:{" "}
                    {c.pagesRequiringReview
                      .map((p) => `p.${p.page} (${p.extracted}/${p.detected})`)
                      .join(", ")}
                  </sub>
                )}
              </div>
            ))}
          </div>
          {revision.coverage.unmatchedDeliverables?.length > 0 && (
            <p className="warn">
              Unmatched deliverables:{" "}
              {revision.coverage.unmatchedDeliverables.join(", ")}
            </p>
          )}
          {revision.coverage.missingSourcePages?.length > 0 && (
            <p className="warn">
              Pages missing source reference:{" "}
              {revision.coverage.missingSourcePages
                .map((p) => `${p.name} p.${p.page}`)
                .join(", ")}
            </p>
          )}
        </details>
      )}
      {!!revision?.warnings?.length && (
        <details>
          <summary>Validation warnings · {revision.warnings.length}</summary>
          {revision.warnings.map((x) => (
            <p className="warn" key={x}>
              {x}
            </p>
          ))}
        </details>
      )}
      <fieldset
        disabled={!!locked || busy || json !== null}
        className="min-w-0"
      >
        {r.issues?.map((issue, i) => (
          <label key={i}>
            {issue.message} · {issue.sources.map(cite).join(", ")}
            <textarea
              placeholder="Record your decision before approval"
              value={issue.decision}
              onChange={(e) => change(issue, "decision", e.target.value)}
            />
          </label>
        ))}
        <details>
          <summary>Edit event requirements</summary>
          <label>
            Theme
            <input
              value={r.theme}
              onChange={(e) => change(r, "theme", e.target.value)}
            />
          </label>
          <label>
            Objective
            <textarea
              value={r.objective}
              onChange={(e) => change(r, "objective", e.target.value)}
            />
          </label>
          <label>
            Tools, one per line
            <textarea
              value={r.tools.join("\n")}
              onChange={(e) => change(r, "tools", e.target.value.split("\n"))}
            />
          </label>
        </details>
        <h3>Artifact requirements · {items.length}</h3>
        <button
          disabled={!d.Document.some((doc) => doc.pages.length)}
          onClick={() => {
            const doc = d.Document.find((x) => x.pages.length);
            change(r, "artifacts", [
              ...items,
              {
                id: "a" + crypto.randomUUID(),
                type: "TEXT",
                title: "New requirement",
                description: "",
                required: true,
                tool: "",
                capture: "Manual",
                ownership: "Participant",
                fields: [],
                validation: {},
                document: doc._id,
                page: 1,
              },
            ]);
          }}
        >
          Add artifact requirement
        </button>
        {items.map((a) => (
          <details key={a.id}>
            <summary>
              {a.title} · {human(a.type)} ·{" "}
              {a.required ? "Required" : "Optional"}
            </summary>
            <p>
              {a.id} · {cite(a)} · {a.tool} · {a.capture} · {a.ownership}
            </p>
            <div className="row">
              <label>
                Type
                <select
                  value={a.type}
                  onChange={(e) => change(a, "type", e.target.value)}
                >
                  {artifactTypes.map((t) => (
                    <option key={t} value={t}>
                      {human(t)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Source
                <select
                  value={a.document}
                  onChange={(e) => {
                    a.page = 1;
                    change(a, "document", e.target.value);
                  }}
                >
                  {d.Document.filter((doc) => doc.pages.length).map((doc) => (
                    <option key={doc._id} value={doc._id}>
                      {doc.file.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Page
                <input
                  type="number"
                  min="1"
                  value={a.page}
                  onChange={(e) => change(a, "page", Number(e.target.value))}
                />
              </label>
              <label>
                Tool
                <input
                  value={a.tool}
                  onChange={(e) => change(a, "tool", e.target.value)}
                />
              </label>
            </div>
            <label>
              Title
              <input
                value={a.title}
                onChange={(e) => {
                  r.deliverables = r.deliverables.map((t) =>
                    t === a.title ? e.target.value : t,
                  );
                  change(a, "title", e.target.value);
                }}
              />
            </label>
            <label>
              Description
              <textarea
                value={a.description}
                onChange={(e) => change(a, "description", e.target.value)}
              />
            </label>
            <p>Linked fields · {a.fields.join(", ") || "None"}</p>
            <pre>{format(a.validation)}</pre>
          </details>
        ))}
        <h3>Questions and mappings</h3>
        {grouped.map((g) => (
          <details key={g.key} open={g.key === "creative"}>
            <summary>
              {g.title} · {g.rows.length}
            </summary>
            {g.rows.length ? (
              g.rows.map(({ kind, f }) => renderFieldEditor(kind, f))
            ) : (
              <p>No fields in this group.</p>
            )}
          </details>
        ))}
        <details open={!!(r.issues?.length)}>
          <summary>
            6. Source discrepancies ·{" "}
            {(r.issues?.length || 0) +
              (tpl
                ? Object.values(tpl.forms || {}).reduce(
                    (n, tf) => n + (tf.modified?.length || 0) + (tf.ambiguous?.length || 0),
                    0,
                  )
                : 0)}
          </summary>
          {!r.issues?.length && <p>No cross-document contradictions flagged.</p>}
          {tpl &&
            Object.entries(tpl.forms || {}).flatMap(([kind, tf]) =>
              [...(tf.modified || []), ...(tf.ambiguous || [])].map((m) => (
                <p className="warn" key={kind + ":" + m.fieldId}>
                  <b>{human(kind)}</b> · {m.question} ·{" "}
                  <Badge value={m.status} />{" "}
                  {m.knownInconsistency || m.diffs?.join("; ") || "Ambiguous match"}
                </p>
              )),
            )}
        </details>
      </fieldset>
      {locked ? (
        <p>
          Read-only version. Review the latest analysis to make corrections.
        </p>
      ) : (
        <>
          {json === null ? (
            <button onClick={() => edit(format(value))}>
              Edit all fields and rules as JSON
            </button>
          ) : (
            <>
              <label>
                Configuration JSON
                <textarea
                  rows={16}
                  value={json}
                  onChange={(e) => edit(e.target.value)}
                />
              </label>
              <button
                disabled={busy}
                onClick={async () => {
                  wait(true);
                  try {
                    await post("/draft-requirements", {
                      ...JSON.parse(json),
                      baseVersion: revision?.version || 0,
                    });
                  } catch (e) {
                    fail(e.message);
                  } finally {
                    wait(false);
                  }
                }}
              >
                Validate and save JSON draft
              </button>
              <button onClick={() => edit(null)}>Discard JSON changes</button>
            </>
          )}
          <label className="row my-3">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => confirm(e.target.checked)}
            />
            I reviewed the original documents, field mappings, warnings and
            conflict decisions.
          </label>
          <div className="row">
            <button
              disabled={busy || json !== null}
              onClick={() => save(false)}
            >
              Save corrections
            </button>
            <button
              className="primary"
              disabled={busy || !reviewed || json !== null}
              onClick={() => save(true)}
            >
              Approve requirements
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </>
  );
}
