"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import Monthly from "./monthly";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import {
  Video,
  LayoutDashboard,
  Monitor,
  Users,
  History,
  Settings,
  Moon,
  Sun,
  ArrowRight,
  Play,
  Plus,
  CalendarDays,
  PanelLeft,
  ChevronRight,
  Layers,
  ClipboardList,
  FileText,
  MessagesSquare,
  Award,
  Activity,
  Menu,
  UserRound,
  Clock,
  Download,
  Trash2,
  Pencil,
} from "lucide-react";
import { useStore, notify, request, run, subscribe } from "./state";

import Overview from "./overview";
import SystemOps from "./system-ops";
import { useEvents, Modal, Logo, Badge, tabs, slug } from "./ui";
const pages = [
  ["", "Dashboard", LayoutDashboard, "Overview"],
  ["controller", "Meeting controller", Video, "Task 1 · Meetings"],
  ["browsers", "Browsers", Monitor],
  ["accounts", "Google accounts", UserRound],
  ["history", "Meeting history", History],
  ["monthly", "Monthly events", CalendarDays, "Task 2 · Events"],
  ["master-prompt", "Master prompts", FileText],
  ["responses", "Responses", MessagesSquare],
  ["participants", "Participants", Users],
  ["forms", "Forms", ClipboardList],
  ["nomination", "Nominations", Award],
  ["settings", "Settings", Settings, "System"],
  ["activity", "Activity logs", Activity],
];
const stamp = (s) => (s ? new Date(s).toLocaleString() : "—");
const profile = (b) => b.name + " / " + b.profileName;
const count = (rows, status) => rows.filter((p) => p.status === status).length;
const failed = (rows) => count(rows, "FAILED");
function Table({ heads, children }) {
  return (
    <div className="overflow-auto">
      <table>
        <thead>
          <tr>
            {heads.split("|").map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children.length ? (
            children
          ) : (
            <tr>
              <td colSpan={12}>No records to show</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
function Filter({ title, items, value, set }) {
  return (
    <select
      aria-label={title}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">{title}</option>
      {items.map((i) => (
        <option key={i._id || i} value={i._id || i}>
          {i._id ? profile(i) : i.replaceAll("_", " ")}
        </option>
      ))}
    </select>
  );
}
function action(path, body) {
  run(async () => {
    await request(path, "POST", body);
    notify("Request sent");
  });
}
function Port() {
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        localStorage.port = e.target.port.value;
        location.reload();
      }}
    >
      <label>
        Local controller port
        <input
          name="port"
          type="number"
          required
          min="1024"
          max="65535"
          defaultValue={
            typeof window === "undefined" ? 4100 : localStorage.port || 4100
          }
        />
      </label>
      <button>Connect</button>
    </form>
  );
}
export default function Workspace({ path }) {
  const [page = "", id] = path;
  const sub = usePathname().split("/")[3];
  const { data, message, connected } = useStore();
  const [dark, setDark] = useState(true),
    [mini, collapse] = useState(false),
    [drawer, open] = useState(false);
  const events = useEvents(data, !page || (page === "monthly" && !id));
  const event =
    events?.find((e) => e._id === id) ||
    events?.find((e) => e._id === localStorage.lastEvent) ||
    events?.[0];
  const current = pages.find(([p]) => p === page);
  const title = id
    ? page === "monthly"
      ? "Event workspace"
      : "Meeting details"
    : current?.[1] || "Dashboard";
  const active =
    page === "monthly" && id && pages.some(([p]) => p === sub)
      ? sub
      : sub === "artifacts"
        ? "responses"
        : page;
  const scans = Object.values(data?.scans || {}).some(
    (s) => s.status === "Checking",
  );
  useEffect(() => {
    if (page === "monthly" && id) localStorage.lastEvent = id;
  }, [page, id]);
  useEffect(() => {
    if (!connected || page !== "") return;
    const timer = setTimeout(
      () => run(() => request("/discover", "POST")),
      100,
    );
    return () => clearTimeout(timer);
  }, [connected, page]);
  useEffect(() => {
    setDark(localStorage.theme !== "light");
    collapse(localStorage.mini === "yes");
    return subscribe();
  }, []);

  const nav = (
    <>
      <div className="brand">
        <i>
          <Video />
        </i>
        <span>MeetAutomation</span>
      </div>
      <nav aria-label="Workspace">
        {pages.map(([p, name, Icon, group], i) => {
          const scoped = i > 5 && p !== "settings";
          if (scoped && !event) return null;
          const href = scoped ? "/monthly/" + event._id + "/" + p : "/" + p;
          return (
            <div key={p}>
              {group && <small>{group}</small>}
              <Link
                href={href}
                onClick={() => open(false)}
                aria-current={active === p ? "page" : undefined}
                title={name}
                aria-label={p === "accounts" ? "Accounts" : name}
              >
                <Icon />
                <span>{name}</span>
              </Link>
            </div>
          );
        })}
      </nav>
      <div className="bottom">
        <i>
          <Layers />
        </i>
        <div>
          Local controller
          <sub>
            <em className={connected ? "dot" : "dot muted"} />
            {connected ? "Online" : "Offline"}
          </sub>
        </div>
      </div>
    </>
  );
  return (
    <div className={"shell " + (dark ? "dark " : "") + (mini ? "mini" : "")}>
      <aside>{nav}</aside>
      {drawer && (
        <Modal title="Navigation" close={() => open(false)}>
          <div className="drawer">{nav}</div>
        </Modal>
      )}
      <main>
        <header>
          <button
            className="desktop bare"
            aria-label="Toggle sidebar"
            aria-expanded={!mini}
            onClick={() => {
              localStorage.mini = mini ? "no" : "yes";
              collapse(!mini);
            }}
          >
            <PanelLeft />
          </button>
          <button
            className="mobile bare"
            aria-label="Open navigation"
            onClick={() => open(true)}
          >
            <Menu />
          </button>
          <div className="crumb">
            <Link href="/">Workspace</Link>
            <ChevronRight />
            {id ? (
              <>
                <Link aria-label={"Back to " + current?.[1]} href={"/" + page}>
                  {current?.[1]}
                </Link>
                <ChevronRight />
                {tabs.find((t) => slug(t) === sub) || title}
              </>
            ) : (
              title
            )}
          </div>
          <span className="live ml-auto">
            <em className={connected ? "dot" : "dot muted"} />
            {connected ? "Live updates" : "Connecting…"}
          </span>
          <button
            className="bare"
            title={dark ? "Light theme" : "Dark theme"}
            aria-label={dark ? "Light theme" : "Dark theme"}
            onClick={() => {
              localStorage.theme = dark ? "light" : "dark";
              setDark(!dark);
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </header>
        <div className="canvas">
          <div className="row heading">
            <h1 className="grow">{title}</h1>
            {!page && (
              <>
                <Link className="btn" href="/monthly?create=1">
                  <Plus />
                  Create event
                </Link>
                <Link className="btn primary" href="/controller">
                  <Video />
                  New meeting
                </Link>
              </>
            )}
            {id && page === "monthly" && events?.length > 0 && (
              <select
                aria-label="Switch event"
                value={id}
                onChange={(e) =>
                  location.assign(
                    "/monthly/" + e.target.value + "/" + (sub || "overview"),
                  )
                }
              >
                {events.map((e) => (
                  <option key={e._id} value={e._id}>
                    {e.month} · {e.name}
                  </option>
                ))}
              </select>
            )}
            {page === "controller" && (
              <Link href="/history">
                <History />
                View history
              </Link>
            )}
          </div>
          {!connected && (
            <section role="status">
              <p>
                Waiting for the local controller. Check MongoDB and server
                settings.
              </p>
              <Port />
            </section>
          )}
          {data && !page && <Overview d={data} events={events} />}
          {data &&
            ["", "accounts", "browsers"].includes(page) &&
            data.browsers.length > 0 && (
              <section className="checks">
                <div className="row">
                  <details className="grow">
                    <summary>Google account checks</summary>
                    {data.browsers.map((b) => {
                      const s = data.scans?.[b._id];
                      return (
                        <p key={b._id} className="mt-2">
                          {profile(b)} ·{" "}
                          {b.connectionStatus === "OFFLINE"
                            ? "Offline"
                            : s?.status || "Ready"}
                          {s?.at && (
                            <>
                              {" "}
                              · {stamp(s.at)} · {s.verified} signed in ·{" "}
                              {s.added} new · {s.uncertain} need attention ·{" "}
                              {s.skipped} skipped
                            </>
                          )}
                        </p>
                      );
                    })}
                  </details>
                  <button
                    disabled={!connected || scans}
                    onClick={() => run(() => request("/discover", "POST"))}
                  >
                    {scans ? "Checking…" : "Check now"}
                  </button>
                </div>
              </section>
            )}
          {data && <Content {...{ page, id, data, events, sub }} />}
          {message && (
            <div className="toast" role="alert">
              {message}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
function Content({ page, id, data: d, events, sub }) {
  if (page === "monthly")
    return (
      <Monthly
        key={id || "events"}
        id={id}
        data={d}
        events={events}
        initialTab={tabs.find((t) => slug(t) === sub)}
      />
    );
  if (id) return <Details d={d} m={d.meetings.find((m) => m._id === id)} />;
  if (page === "accounts") return <Accounts d={d} />;
  if (page === "browsers") return <Browsers d={d} />;
  if (page === "settings")
    return (
      <div className="stack">
        <Preferences d={d} />
        <SystemOps />
      </div>
    );
  if (page === "history") return <Records d={d} />;
  return <Dashboard d={d} compact={!page} />;
}
function Dashboard({ d, compact }) {
  const router = useRouter();
  const [expand, reveal] = useState(!compact);
  const [browser, setBrowser] = useState(""),
    [ids, setIds] = useState([]);
  const accounts = d.accounts.filter(
    (a) => a.isActive && (!browser || a.browserId === browser),
  );
  const selected = accounts
    .filter((a) => ids.includes(a._id))
    .map((a) => a._id);
  return (
    <>
      <section>
        <h2>
          <Video />
          New meeting
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.target);
            run(async () => {
              const m = await (
                await request("/meetings", "POST", {
                  meetingUrl: f.get("url").trim(),
                  ids: selected,
                  timeout: +f.get("timeout"),
                  concurrency: +f.get("concurrency"),
                })
              ).json();
              router.push("/history/" + m._id);
            });
          }}
        >
          <div className="row">
            <label className="grow">
              Google Meet link
              <input
                type="url"
                name="url"
                onFocus={() => reveal(true)}
                required
                placeholder="https://meet.google.com/abc-defg-hij"
              />
            </label>
            {expand && <Limits settings={d.settings} />}
          </div>
          {expand && (
            <>
              <div className="row my-4">
                <h3 className="grow">
                  Choose accounts · {selected.length} selected
                </h3>
                <Filter
                  title="All browser profiles"
                  items={d.browsers}
                  value={browser}
                  set={(v) => {
                    setBrowser(v);
                    setIds([]);
                  }}
                />
                <button
                  type="button"
                  onClick={() =>
                    setIds(
                      selected.length === accounts.length
                        ? []
                        : accounts.map((a) => a._id),
                    )
                  }
                >
                  {selected.length && selected.length === accounts.length
                    ? "Clear selection"
                    : "Select all"}
                </button>
              </div>
              <div className="choices">
                {accounts.map((a) => (
                  <label key={a._id} className="line">
                    <input
                      type="checkbox"
                      checked={ids.includes(a._id)}
                      onChange={(e) =>
                        setIds(
                          e.target.checked
                            ? [...ids, a._id]
                            : ids.filter((i) => i !== a._id),
                        )
                      }
                    />
                    <span className="grow">
                      {a.email}
                      <sub>
                        {profile(d.browsers.find((b) => b._id === a.browserId))}
                      </sub>
                    </span>
                    <Badge value={a.loginStatus} />
                  </label>
                ))}
              </div>
              {!accounts.length && (
                <div className="empty">
                  <Users />
                  No active accounts here
                  <Link href={d.browsers.length ? "/accounts" : "/browsers"}>
                    {d.browsers.length
                      ? "Register an account"
                      : "Connect your first browser"}{" "}
                    <ArrowRight />
                  </Link>
                </div>
              )}
              <div className="row mt-5">
                <p className="grow">
                  Verified accounts open Meet in background tabs. Use Show tab,
                  check the email and join manually.
                </p>
                <button className="primary" disabled={!selected.length}>
                  <Play />
                  Start workflow
                </button>
              </div>
            </>
          )}
        </form>
      </section>
      {d.meetings
        .filter((m) => m.status === "RUNNING")
        .map((m) => (
          <Progress
            key={m._id}
            m={m}
            rows={d.rows.filter((p) => p.meetingId === m._id)}
          />
        ))}
      {!compact && <Records d={d} recent />}
    </>
  );
}
function Limits({ settings: s }) {
  return (
    <>
      <label>
        Timeout (sec)
        <input
          name="timeout"
          type="number"
          min="5"
          max="86400"
          required
          defaultValue={s.timeout}
        />
      </label>
      <label>
        Concurrency
        <input
          name="concurrency"
          type="number"
          min="1"
          max="30"
          required
          defaultValue={s.concurrency}
        />
      </label>
    </>
  );
}
function Pair({ d }) {
  return (
    <button
      onClick={() =>
        run(async () => {
          await navigator.clipboard.writeText(d.token);
          notify("Pairing key copied");
        })
      }
    >
      Copy pairing key
    </button>
  );
}
function Browsers({ d }) {
  const [browser, choose] = useState("Chrome");
  const [open, toggle] = useState(d.browsers.length === 0);
  const url = browser.toLowerCase() + "://extensions";
  function copy(value) {
    run(async () => {
      await navigator.clipboard.writeText(value);
      notify("Copied to clipboard");
    });
  }
  return (
    <>
      <section>
        <div className="row">
          <h2 className="grow">Browser setup</h2>
          <button
            className="primary"
            aria-expanded={open}
            onClick={() => toggle(!open)}
          >
            <Plus />
            {open ? "Hide setup" : "Add browser"}
          </button>
        </div>
        <p className="mt-2">
          Pair once per browser profile. MeetAutomation automatically adds its
          signed-in Google accounts.
        </p>
        <div className="row mt-4">
          <select
            aria-label="Choose browser"
            value={browser}
            onChange={(e) => choose(e.target.value)}
          >
            {["Chrome", "Edge", "Opera", "Brave"].map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <button onClick={() => action("/launch", { name: browser })}>
            Launch {browser}
          </button>
        </div>
        {open && (
          <ol className="mt-5 space-y-5">
            <li>
              <h3>1. Open Extensions in the intended {browser} profile</h3>
              <div className="row mt-2">
                <code>{url}</code>
                <button onClick={() => copy(url)}>Copy address</button>
              </div>
            </li>
            <li>
              <h3>2. Enable Developer mode and select Load unpacked</h3>
              <div className="row mt-2">
                <code className="break-all">{d.extensionPath}</code>
                <button onClick={() => copy(d.extensionPath)}>
                  Copy folder path
                </button>
              </div>
            </li>
            <li>
              <h3>3. Pair the extension</h3>
              <p>
                Open MeetAutomation from the extensions menu. Confirm the
                browser and profile, paste the key and click Save and connect.
                Keep the key private.
              </p>
              <div className="row mt-2">
                <Pair d={d} />
                <span>Controller port {localStorage.port || 4100}</span>
              </div>
            </li>
            <li>
              <h3>4. Review the detected accounts</h3>
              <p>
                Check the profile below. If you sign in to another Google
                account later, open Dashboard or click Check now.
              </p>
              <Link className="mt-3" href="/accounts">
                View accounts <ArrowRight />
              </Link>
            </li>
          </ol>
        )}
      </section>

      <div className="cards">
        {d.browsers.map((b) => (
          <section key={b._id}>
            <div className="row">
              <Logo name={b.name} />
              <h2 className="grow">{profile(b)}</h2>
              <Badge value={b.connectionStatus} />
            </div>
            <div className="listItem">
              <span className="grow">
                {b.mode.toLowerCase().replaceAll("_", " ")}
              </span>
              <Link href={"/accounts?browser=" + b._id}>
                {d.accounts.filter((a) => a.browserId === b._id).length}{" "}
                accounts <ArrowRight />
              </Link>
            </div>
            <p>Last connected · {stamp(b.lastConnectedAt)}</p>
            <p>Heartbeat · {stamp(b.lastHeartbeat)}</p>
          </section>
        ))}
      </div>
    </>
  );
}
function Accounts({ d }) {
  const query = useSearchParams();
  const [term, setTerm] = useState(""),
    [marked, mark] = useState([]);
  const [edit, set] = useState(null),
    [b, B] = useState(query.get("browser") || ""),
    [s, S] = useState(query.get("status") || "");
  const shown = d.accounts.filter(
    (a) =>
      (!b || a.browserId === b) &&
      (!s || a.loginStatus === s) &&
      (a.email + " " + a.displayName)
        .toLowerCase()
        .includes(term.toLowerCase()),
  );
  const selected = shown.filter((a) => marked.includes(a._id));
  function save(a) {
    const { _id, browserId, email, displayName, isActive } = a;
    run(async () => {
      await request(
        "/accounts" + (_id ? "/" + _id : ""),
        _id ? "PUT" : "POST",
        { browserId, email, displayName, isActive },
      );
      set(null);
      notify("Account saved");
    });
  }
  return (
    <section>
      <div className="row">
        <input
          type="search"
          aria-label="Search accounts"
          placeholder="Search name or email"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <Filter title="All profiles" items={d.browsers} value={b} set={B} />
        <Filter
          title="All statuses"
          items={[
            "UNKNOWN",
            "LOGGED_IN",
            "LOGIN_REQUIRED",
            "VERIFICATION_REQUIRED",
            "BROWSER_OFFLINE",
          ]}
          value={s}
          set={S}
        />
        <button
          className="primary ml-auto"
          disabled={!d.browsers.length}
          onClick={() =>
            set({
              email: "",
              displayName: "",
              browserId: b || d.browsers[0]._id,
              isActive: true,
            })
          }
        >
          <Plus />
          Add account
        </button>
      </div>
      {!d.browsers.length && (
        <Link href="/browsers">Connect a profile first</Link>
      )}
      {selected.length > 0 && (
        <button
          className="mt-4"
          onClick={() =>
            run(async () => {
              for (const a of selected)
                await request("/accounts/" + a._id + "/verify", "POST");
              mark([]);
              notify("Verification requested");
            })
          }
        >
          Verify selected ({selected.length})
        </button>
      )}
      {edit && (
        <Modal
          title={edit._id ? "Edit account" : "Add account"}
          close={() => set(null)}
        >
          <form
            className="row my-5"
            onSubmit={(e) => {
              e.preventDefault();
              save(edit);
            }}
          >
            {["displayName", "email"].map((k) => (
              <label key={k}>
                {k === "email" ? "Email" : "Display name"}
                <input
                  required
                  type={k === "email" ? "email" : "text"}
                  value={edit[k]}
                  onChange={(e) => set({ ...edit, [k]: e.target.value })}
                />
              </label>
            ))}
            <Filter
              title="Select profile"
              items={d.browsers}
              value={edit.browserId}
              set={(browserId) => set({ ...edit, browserId })}
            />
            <button className="primary">Save</button>
            <button type="button" onClick={() => set(null)}>
              Cancel
            </button>
          </form>
        </Modal>
      )}
      <Table heads="Account|Profile|Login / last check|Actions">
        {shown.map((a) => (
          <tr key={a._id}>
            <td>
              <input
                aria-label={"Select " + a.email}
                type="checkbox"
                checked={marked.includes(a._id)}
                onChange={(e) =>
                  mark(
                    e.target.checked
                      ? [...marked, a._id]
                      : marked.filter((id) => id !== a._id),
                  )
                }
              />{" "}
              {a.displayName}{" "}
              <Badge value={a.isActive ? "ACTIVE" : "INACTIVE"} />
              <sub>{a.email}</sub>
            </td>
            <td>{profile(d.browsers.find((x) => x._id === a.browserId))}</td>
            <td>
              <Badge value={a.loginStatus} />
              <sub>{stamp(a.lastVerifiedAt)}</sub>
            </td>
            <td>
              <div className="row">
                <button onClick={() => action("/accounts/" + a._id + "/login")}>
                  Sign in
                </button>
                <button
                  onClick={() => action("/accounts/" + a._id + "/verify")}
                >
                  Verify
                </button>
                <button
                  onClick={() => {
                    if (!a.isActive || confirm("Disable account?"))
                      save({ ...a, isActive: !a.isActive });
                  }}
                >
                  {a.isActive ? "Disable" : "Enable"}
                </button>
                <button
                  aria-label={"Edit " + a.email}
                  title="Edit account"
                  onClick={() => set(a)}
                >
                  <Pencil />
                </button>
                <button
                  aria-label={"Remove " + a.email}
                  title="Remove account"
                  onClick={() => {
                    if (confirm("Remove " + a.email + "? Reports will remain."))
                      run(async () => {
                        await request("/accounts/" + a._id, "DELETE");
                        notify("Account removed");
                      });
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
function Preferences({ d }) {
  return (
    <>
      <section>
        <h2>Connection</h2>
        <Port />
        <p className="my-3">
          Use the same port in the server .env file and extension popup. Keep
          the pairing key private.
        </p>
        <Pair d={d} />
      </section>
      <section>
        <h2>Workflow defaults</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const { timeout, concurrency, ...paths } = Object.fromEntries(
              new FormData(e.target),
            );
            run(async () => {
              await request("/settings", "PUT", {
                timeout: +timeout,
                concurrency: +concurrency,
                paths,
              });
              notify("Preferences saved");
            });
          }}
        >
          <div className="row">
            <Limits settings={d.settings} />
          </div>
          <h3 className="my-4">Browser executable paths</h3>
          {["Chrome", "Edge", "Opera", "Brave"].map((name) => (
            <label key={name} className="block mb-3">
              {name}
              <input
                name={name}
                defaultValue={d.settings.paths?.[name]}
                placeholder="Full Windows executable path"
              />
            </label>
          ))}
          <button className="primary">Save settings</button>
        </form>
      </section>
    </>
  );
}
function Records({ d, recent }) {
  const [status, filter] = useState("");
  const [q, Q] = useState(""),
    [date, D] = useState("");
  return (
    <section>
      <div className="row">
        <h2 className="grow">{recent ? "Recent meetings" : "All meetings"}</h2>
        {recent ? (
          <Link href="/history">
            View history <ArrowRight />
          </Link>
        ) : (
          <>
            <Filter
              title="All meeting statuses"
              items={[...new Set(d.meetings.map((m) => m.status))]}
              value={status}
              set={filter}
            />
            <input
              aria-label="Search meetings"
              placeholder="Search meeting code"
              value={q}
              onChange={(e) => Q(e.target.value)}
            />
            <input
              aria-label="Date"
              type="date"
              onChange={(e) => D(e.target.value)}
            />
          </>
        )}
      </div>
      <Table heads="Meeting|Started|Status|Joined / total|Timed out|Failed">
        {d.meetings
          .filter(
            (m) =>
              (!status || status === m.status) &&
              m.meetingUrl.includes(q) &&
              (!date ||
                new Date(m.startedAt).toDateString() ===
                  new Date(date + "T00:00").toDateString()),
          )
          .slice(0, recent ? 5 : Infinity)
          .map((m) => {
            const rows = d.rows.filter((p) => p.meetingId === m._id);
            return (
              <tr key={m._id}>
                <td>
                  <Link href={"/history/" + m._id}>{m.meetingCode}</Link>
                </td>
                <td>{stamp(m.startedAt)}</td>
                <td>
                  <Badge value={m.status} />
                </td>
                <td>
                  {rows.filter((p) => p.joinedAt).length} / {rows.length}
                </td>
                <td>{count(rows, "TIMEOUT")}</td>
                <td>{failed(rows)}</td>
              </tr>
            );
          })}
      </Table>
    </section>
  );
}
function Progress({ m, rows }) {
  const done = rows.filter((p) =>
    [
      "FAILED",
      "TIMEOUT",
      "CALL_DETECTED",
      "JOINED",
      "DISCONNECTED",
      "CANCELLED",
      "LOGIN_REQUIRED",
    ].includes(p.status),
  ).length;
  return (
    <section>
      <div className="row">
        <h2 className="grow">
          <Clock />
          {m.meetingCode}
        </h2>
        <Badge value={m.status} />
        {m.status === "RUNNING" && (
          <button
            onClick={() => {
              if (confirm("Cancel pending work? Open tabs will remain."))
                action("/cancel/" + m._id);
            }}
          >
            Cancel task
          </button>
        )}
      </div>
      <p>
        {stamp(m.startedAt)} · {m.timeout}s limit · {done} of {rows.length}{" "}
        resolved
      </p>
      <progress
        aria-label="Resolved accounts"
        className="w-full my-4"
        value={done}
        max={rows.length || 1}
      />
      <div className="row justify-between">
        <b>{rows.filter((p) => p.joinedAt).length} joined</b>
        <span>{count(rows, "WAITING_FOR_ADMISSION")} pending admission</span>
        <span>{count(rows, "LOGIN_REQUIRED")} login required</span>
        <span>{failed(rows)} failed</span>
        <span>{count(rows, "TIMEOUT")} timed out</span>
        <span>
          {count(rows, "IN_CALL_UNVERIFIED") + count(rows, "CALL_DETECTED")}{" "}
          need identity confirmation
        </span>
      </div>
    </section>
  );
}
function NextStep({ row }) {
  const [opening, setOpening] = useState(false);
  const retry = [
    "FAILED",
    "TIMEOUT",
    "CALL_DETECTED",
    "DISCONNECTED",
    "LOGIN_REQUIRED",
    "CANCELLED",
  ].includes(row.status);
  async function reopen() {
    setOpening(true);
    try {
      await request("/reopen/" + row._id, "POST");
      notify("Checking this account and opening its meeting tab");
    } finally {
      setOpening(false);
    }
  }
  const steps = {
    QUEUED: "Waiting for an opening slot or browser connection.",
    CHECKING_ACCOUNT: "Checking the signed-in Google email.",
    VERIFY_IDENTITY: "Open the extension and verify the displayed email.",
    OPENING_MEETING: "Opening a Meet tab.",
    READY_FOR_CONFIRMATION:
      "Check the email, mic and camera. Click Join or Ask to join in Meet.",
    WAITING_FOR_ADMISSION:
      "Wait for the host. If detection misses admission, confirm in the extension once inside.",
    JOINED: "Entry confirmed. Report leaving in the extension.",
    DISCONNECTED: "Participation ended.",
    TIMEOUT:
      "No confirmation before the deadline. Reopen to check this account again.",
    IN_CALL_UNVERIFIED:
      "Call detected. Open the MeetAutomation popup in this tab and confirm your email.",
  };
  return (
    <div className="min-w-48 max-w-72 whitespace-normal">
      <span>
        {["TIMEOUT", "CALL_DETECTED"].includes(row.status) &&
        row.attemptCount &&
        row.recheckAt &&
        !row.tabClosedAt
          ? Date.parse(row.recheckAt) > Date.now()
            ? "Automatic tab recheck at " + stamp(row.recheckAt)
            : "Recheck due. Keep the updated extension connected."
          : row.recheckNote ||
            (row.status === "TIMEOUT"
              ? steps.TIMEOUT
              : row.errorMessage || steps[row.status] || row.status)}
      </span>
      {retry && (
        <button className="mt-2" disabled={opening} onClick={() => run(reopen)}>
          {opening ? "Opening…" : "Reopen tab"}
        </button>
      )}
      {!!row.priorAttempts?.length && (
        <details className="mt-2">
          <summary>Previous attempts ({row.priorAttempts.length})</summary>
          {row.priorAttempts.map((a) => (
            <p key={a._id}>
              {stamp(a.endedAt)} · {a.status} {a.errorMessage}
            </p>
          ))}
        </details>
      )}
      {[
        "VERIFY_IDENTITY",
        "READY_FOR_CONFIRMATION",
        "WAITING_FOR_ADMISSION",
        "IN_CALL_UNVERIFIED",
        "CALL_DETECTED",
        "JOINED",
      ].includes(row.status) && (
        <button
          className="mt-2"
          onClick={() => run(() => request("/focus/" + row._id, "POST"))}
        >
          Show tab
        </button>
      )}
    </div>
  );
}
const closeMessage = {
  ambiguous: "Multiple matching tabs. Close the intended tab manually.",
  untracked: "No saved tab. Use Reopen tab to reconnect it.",
  changed: "Skipped. Tab is pinned, navigating or no longer matches.",
  stale: "The attempt changed. Refresh and try again.",
  busy: "Close already in progress.",
  unavailable: "Tab is unavailable.",
  unconfirmed: "Close not confirmed. Check the extension version and browser.",
  offline: "Profile offline.",
};
function Details({ d, m }) {
  const [selection, select] = useState([]),
    [olderMeeting, setOlder] = useState(null),
    [closing, setClosing] = useState(false),
    [results, setResults] = useState({});
  const [s, S] = useState(""),
    [b, B] = useState("");
  if (!m) return <section>Waiting for meeting record…</section>;
  const rows = d.rows.filter((p) => p.meetingId === m._id);
  const visible = rows.filter(
    (p) => (!s || p.status === s) && (!b || p.browser === b),
  );
  const eligible = visible.filter(
    (p) =>
      p.attemptCount > 0 &&
      !p.tabClosedAt &&
      ([
        "READY_FOR_CONFIRMATION",
        "WAITING_FOR_ADMISSION",
        "IN_CALL_UNVERIFIED",
        "CALL_DETECTED",
        "JOINED",
        "TIMEOUT",
      ].includes(p.status) ||
        (p.status === "CANCELLED" &&
          p.errorMessage === "Cancelled by operator")),
  );
  const token = (p) => p._id + "-" + p.attemptCount;
  const selected = eligible.filter((p) => selection.includes(token(p)));
  const checking = (p) => d.checking?.includes(p._id);
  const canCheck = (p) =>
    m.status !== "CANCELLED" &&
    eligible.includes(p) &&
    p.status !== "CANCELLED" &&
    !checking(p);
  const targets = selected.filter(canCheck);
  const remaining = rows.filter(checking).length;
  function recheck(list) {
    run(async () => {
      const response = await request(
        "/meetings/" + m._id + "/recheck",
        "POST",
        {
          rows: list.map((p) => ({ id: p._id, attempt: p.attemptCount })),
        },
      );
      const { scheduled } = await response.json();
      notify(
        "Queued " +
          scheduled +
          " of " +
          list.length +
          " checks." +
          (scheduled < list.length
            ? " Check offline profiles or pending requests."
            : ""),
      );
      select([]);
    });
  }
  const all = eligible.length > 0 && selected.length === eligible.length;
  const canLookup =
    eligible.some((p) => ["TIMEOUT", "CANCELLED"].includes(p.status)) &&
    !d.meetings.some(
      (other) =>
        other.meetingCode === m.meetingCode && other.startedAt > m.startedAt,
    );
  const includeOlder = canLookup && olderMeeting === m._id;
  function closeTabs(targets) {
    if (closing || !targets.length) return;
    const who =
      targets.length === 1
        ? targets[0].email
        : targets.length + " selected accounts";
    if (
      !confirm(
        "Close Meet tabs for " +
          who +
          " in " +
          m.meetingCode +
          "? Anyone in these tabs will leave the call." +
          (includeOlder
            ? " This includes untracked tabs matching the meeting and email, even if opened manually."
            : ""),
      )
    )
      return;
    setClosing(true);
    run(async () => {
      try {
        const response = await request(
          "/meetings/" + m._id + "/close-tabs",
          "POST",
          {
            rows: targets.map((p) => ({ id: p._id, attempt: p.attemptCount })),
            includeOlder,
          },
        );
        const outcomes = await response.json();
        const closed = targets.filter((p) => outcomes[p._id] === "closed");
        setResults((prev) => ({
          ...prev,
          ...Object.fromEntries(
            targets.map((p) => [token(p), outcomes[p._id]]),
          ),
        }));
        select((prev) =>
          prev.filter((k) => !closed.some((p) => token(p) === k)),
        );
        notify("Closed " + closed.length + " of " + targets.length + " tabs");
      } finally {
        setClosing(false);
      }
    });
  }
  function download(f) {
    run(async () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        await (await request("/report/" + m._id + "/" + f)).blob(),
      );
      a.download = m.meetingCode + "." + f;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }
  return (
    <>
      <Progress m={m} rows={rows} />
      <section>
        <p>
          {m.meetingUrl} · Join times reflect detected in-call controls or
          manual confirmation.
        </p>
        <p className="mt-2" role="status">
          {remaining ? remaining + " status checks remaining. " : ""}
          Recheck status brings unconfirmed Meet tabs forward one at a time. It
          never clicks Join or changes media.
        </p>
        {m.status === "RUNNING" && (
          <p className="mt-2">
            Opening up to {m.concurrency} tabs at a time. Use Show tab below to
            check each identity. Only confirm participation after you are inside
            the call.
          </p>
        )}
        <div className="row mt-4">
          <Filter
            title="All statuses"
            items={[...new Set(rows.map((p) => p.status))]}
            value={s}
            set={(v) => {
              S(v);
              select([]);
            }}
          />
          <Filter
            title="All browsers"
            items={[...new Set(rows.map((p) => p.browser))]}
            value={b}
            set={(v) => {
              B(v);
              select([]);
            }}
          />
          {["csv", "json"].map((f) => (
            <button key={f} onClick={() => download(f)}>
              <Download />
              {f.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="row mt-4">
          <label className="row">
            <input
              type="checkbox"
              checked={all}
              disabled={closing || !eligible.length}
              onChange={() => select(all ? [] : eligible.map(token))}
            />{" "}
            Select all{s || b ? " visible" : ""}
          </label>
          <span className="grow">
            {selected.length} of {eligible.length} selected
          </span>
          <button
            disabled={closing || !targets.length}
            onClick={() => recheck(targets)}
          >
            Recheck status{targets.length ? " (" + targets.length + ")" : ""}
          </button>
          <button
            className="closeTab"
            disabled={closing || !selected.length}
            onClick={() => closeTabs(selected)}
          >
            {closing ? "Closing…" : "Close selected tabs"}
          </button>
        </div>
        {canLookup && (
          <label className="row mt-3">
            <input
              type="checkbox"
              disabled={closing}
              checked={includeOlder}
              onChange={(e) => setOlder(e.target.checked ? m._id : null)}
            />{" "}
            Include older tabs matching this meeting and email, even if opened
            manually
          </label>
        )}
        <Table heads="Account|Tab|Browser / profile|Status|Joined|Left|Notes">
          {visible.map((p) => (
            <tr key={p._id}>
              <td>
                <label className="row">
                  <input
                    type="checkbox"
                    aria-label={"Select " + p.email}
                    checked={selected.includes(p)}
                    disabled={closing || !eligible.includes(p)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? [...selection, token(p)]
                          : selection.filter((k) => k !== token(p)),
                      )
                    }
                  />
                  {p.email}
                </label>
              </td>
              <td>
                {p.tabClosedAt || results[token(p)] === "closed" ? (
                  <span>Tab closed</span>
                ) : eligible.includes(p) ? (
                  <button
                    className="closeTab"
                    disabled={closing}
                    onClick={() => closeTabs([p])}
                  >
                    Close tab
                  </button>
                ) : (
                  "—"
                )}
                {closeMessage[results[token(p)]] && (
                  <p role="status" className="max-w-48 whitespace-normal">
                    {closeMessage[results[token(p)]]}
                  </p>
                )}
              </td>
              <td>
                {p.browser} / {p.profile}
              </td>
              <td>
                <Badge value={p.status} />
                {checking(p) ? (
                  <p role="status">Checking…</p>
                ) : (
                  canCheck(p) && (
                    <div className="mt-2">
                      <button disabled={closing} onClick={() => recheck([p])}>
                        Recheck status
                      </button>
                    </div>
                  )
                )}
                {p.checkedAt && (
                  <p className="mt-1">Checked {stamp(p.checkedAt)}</p>
                )}
              </td>
              <td>{stamp(p.joinedAt)}</td>
              <td>{stamp(p.leftAt)}</td>
              <td>
                <NextStep row={p} />
              </td>
            </tr>
          ))}
        </Table>
      </section>
    </>
  );
}
