"use client";
import { useState } from "react";
import { human, when } from "./ui";
import { request } from "./state";

export function AccountPicker({
  data,
  author,
  accountId,
  select,
  disabled,
  manual = false,
}) {
  const account = data.accounts.find((a) => a._id === accountId);
  const browser = (a) => data.browsers.find((b) => b._id === a?.browserId);
  const unavailable = (a) =>
    !a.isActive
      ? "Inactive"
      : author && a.email !== author
        ? "Different participant"
        : !browser(a)
          ? "Profile missing"
          : "";
  const label = (a) =>
    [
      a.email,
      a.displayName,
      browser(a)?.name,
      browser(a)?.profileName,
      human(browser(a)?.connectionStatus),
      human(a.loginStatus),
      unavailable(a),
    ]
      .filter(Boolean)
      .join(" · ");
  const [note, set] = useState("");
  async function recover(action) {
    try {
      await request("/accounts/" + account._id + "/" + action, "POST");
      set(
        action === "login"
          ? "Sign in manually in the selected browser."
          : "Verification requested.",
      );
    } catch (err) {
      set(err.message);
    }
  }
  return (
    <div className="responseAccount">
      <label>
        Google account
        <select
          disabled={disabled}
          value={accountId || ""}
          onChange={(e) => select(e.target.value)}
        >
          <option value="" disabled>
            Choose a registered account
          </option>
          {manual && (
            <option value="manual">Advanced · API or manual collection</option>
          )}
          {data.accounts.map((a) => (
            <option key={a._id} value={a._id} disabled={!!unavailable(a)}>
              {label(a)}
            </option>
          ))}
        </select>
      </label>
      {account && (
        <>
          <p>{label(account)}</p>
          <sub>Last verified · {when(account.lastVerifiedAt)}</sub>
          {browser(account)?.connectionStatus !== "ONLINE" ? (
            <p className="warn">
              Open the paired browser profile and reconnect the extension.
            </p>
          ) : (
            account.loginStatus !== "LOGGED_IN" && (
              <div className="row">
                <button type="button" onClick={() => recover("login")}>
                  Open manual sign-in
                </button>
                <button type="button" onClick={() => recover("verify")}>
                  Verify account
                </button>
              </div>
            )
          )}
        </>
      )}
      {note && <p role="status">{note}</p>}
    </div>
  );
}
export function CreateResponse({ number, d, data, prompts, save }) {
  const [memberId, member] = useState(""),
    [accountId, select] = useState(""),
    [busy, set] = useState(false),
    [error, fail] = useState("");
  const people = d.Member.filter((m) => m.consent && m.email && !m.archived);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(e.currentTarget));
        set(true);
        fail("");
        try {
          await save({
            ...values,
            memberId,
            responseNumber: number,
            accountId: accountId === "manual" ? undefined : accountId,
            manual: accountId === "manual",
          });
        } catch (err) {
          fail(err.message);
        } finally {
          set(false);
        }
      }}
    >
      <h3>Response {number}</h3>
      <label>
        Approved prompt
        <select name="promptId" required>
          {prompts.map((p) => (
            <option key={p._id} value={p._id}>
              Version {p.version} · {p.title || d.event.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Author
        <select
          value={memberId}
          onChange={(e) => {
            member(e.target.value);
            select("");
          }}
        >
          <option value="">Administrator demonstration</option>
          {people.map((m) => (
            <option key={m._id} value={m._id}>
              {m.name} · {m.email}
            </option>
          ))}
        </select>
      </label>
      <AccountPicker
        {...{ data, accountId, select }}
        manual
        author={people.find((m) => m._id === memberId)?.email}
      />
      <label>
        Creative direction
        <textarea
          required
          name="direction"
          rows={3}
          maxLength={500}
          placeholder="Describe one original goal or theme."
        />
      </label>
      <p>
        Creating a response saves the prompt locally. Review and send it
        yourself in Gemini.
      </p>
      {error && <p role="alert">{error}</p>}
      <button
        className="primary"
        disabled={busy || !prompts.length || !accountId}
      >
        Create response {number}
      </button>
    </form>
  );
}
