"use client";
import Link from "next/link";
import { useState } from "react";
import {
  Monitor,
  Users,
  CalendarDays,
  UserRoundX,
  ArrowRight,
  Video,
  MessagesSquare,
  Activity,
  ListChecks,
  Clock3,
} from "lucide-react";
import { Stats, Logo, Empty, Badge, when } from "./ui";
function Chart({ d }) {
  const [days, range] = useState(7);
  const labels = Array.from({ length: days }, (_, i) => {
    const t = new Date();
    t.setDate(t.getDate() - days + i + 1);
    return t;
  });
  const series = labels.map((t) => {
    const meetings = d.meetings.filter(
      (m) => new Date(m.startedAt).toDateString() === t.toDateString(),
    );
    return [
      meetings.length,
      d.rows.filter(
        (r) => r.joinedAt && meetings.some((m) => m._id === r.meetingId),
      ).length,
    ];
  });
  const step = Math.max(1, Math.ceil(Math.max(...series.flat()) / 4));
  const X = (i) => (i * 600) / (days - 1),
    Y = (v) => 144 - (36 * v) / step;
  return (
    <section className="chart">
      <div className="row">
        <h2 className="grow">
          <Activity />
          Meeting activity
        </h2>
        <select
          aria-label="Activity period"
          value={days}
          onChange={(e) => range(+e.target.value)}
        >
          {[7, 14, 30].map((x) => (
            <option key={x} value={x}>
              Last {x} days
            </option>
          ))}
        </select>
      </div>
      <div className="row legend">
        {["Meetings", "Confirmed joins"].map((t, i) => (
          <span key={t}>
            {t} <b>{series.reduce((n, r) => n + r[i], 0)}</b>
          </span>
        ))}
      </div>
      <div className="plot">
        <div className="axis">
          {[4, 3, 2, 1, 0].map((n) => (
            <span key={n}>{n * step}</span>
          ))}
        </div>
        <svg
          viewBox="0 0 600 144"
          preserveAspectRatio="none"
          role="img"
          aria-label="Daily meeting and confirmed join totals"
        >
          <defs>
            <linearGradient id="fill" x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".21" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 36, 72, 108, 144].map((y) => (
            <path
              key={y}
              d={"M0 " + y + "H600"}
              stroke="var(--line)"
              strokeDasharray="4 4"
            />
          ))}
          {[1, 0].map((k) => {
            const path = series
              .map((r, i) => (i ? "L" : "M") + X(i) + " " + Y(r[k]))
              .join(" ");
            return (
              <g key={k}>
                {k === 1 && (
                  <path d={path + " L600 144 H0Z"} fill="url(#fill)" />
                )}
                <path
                  d={path}
                  stroke={k ? "currentColor" : "var(--sub)"}
                  fill="none"
                  strokeDasharray={k ? undefined : "5 5"}
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
        </svg>
        {labels.map((t, i) => (
          <div
            key={i}
            className="point"
            style={{ left: X(i) / 6 + "%", top: Y(series[i][1]) / 1.44 + "%" }}
            title={
              t.toDateString() +
              " · " +
              series[i][0] +
              " meetings · " +
              series[i][1] +
              " joins"
            }
          >
            {(i === 0 ||
              i === days - 1 ||
              (i % Math.ceil(days / 7) === 0 &&
                days - i - 1 >= Math.ceil(days / 7) * 0.65)) && (
              <span style={{ top: 154 - Y(series[i][1]) }}>
                {t.toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "short",
                })}
              </span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
export default function Overview({ d, events }) {
  const online = d.browsers.filter(
    (b) => b.connectionStatus === "ONLINE",
  ).length;
  const recent = (events || [])
    .flatMap((e) => (e.sessions || []).map((s) => ({ ...s, event: e })))
    .sort((a, b) => b.at.localeCompare(a.at));
  const tasks = [
    ...d.meetings
      .filter((m) => m.status === "RUNNING")
      .map((m) => [m.meetingCode, "RUNNING", "/history/" + m._id]),
    ...recent
      .filter((s) => !s.verified && s.status !== "CANCELLED")
      .map((s) => [
        s.dir,
        s.status,
        "/monthly/" + s.event._id + "/responses?session=" + s.id,
      ]),
  ];
  return (
    <>
      <Stats
        items={[
          [
            Monitor,
            "Connected profiles",
            online,
            "/browsers",
            d.browsers.length + " registered",
          ],
          [
            Users,
            "Google accounts",
            d.accounts.length,
            "/accounts",
            d.accounts.filter((a) => a.loginStatus === "LOGGED_IN").length +
              " signed in",
          ],
          [
            UserRoundX,
            "Login required",
            d.accounts.filter((a) => a.loginStatus === "LOGIN_REQUIRED").length,
            "/accounts?status=LOGIN_REQUIRED",
            "Account sign-in",
          ],
          [
            CalendarDays,
            "Monthly events",
            events?.length ?? "…",
            "/monthly",
            events ? recent.length + " responses" : "Loading events…",
          ],
        ]}
      />
      <div className="split">
        <Chart d={d} />
        <section>
          <div className="row">
            <h2 className="grow">
              <Monitor />
              Browser profiles
            </h2>
            <Link href="/browsers">
              Manage <ArrowRight />
            </Link>
          </div>
          <div className="shortList">
            {d.browsers.map((b) => (
              <Link
                href={"/accounts?browser=" + b._id}
                className="listItem"
                key={b._id}
              >
                <Logo name={b.name} />
                <div className="grow">
                  {b.name} · {b.profileName}
                  <sub>
                    {d.accounts.filter((a) => a.browserId === b._id).length}{" "}
                    accounts
                  </sub>
                </div>
                <Badge value={b.connectionStatus} />
              </Link>
            ))}
            {!d.browsers.length && (
              <Empty>
                <Link href="/browsers">Connect a browser</Link>
              </Empty>
            )}
          </div>
        </section>
      </div>
      <div className="split">
        <section>
          <div className="row">
            <h2 className="grow">
              <Clock3 />
              Recent meetings
            </h2>
            <Link href="/history">
              View history <ArrowRight />
            </Link>
          </div>
          {d.meetings.slice(0, 4).map((m) => {
            const rows = d.rows.filter((p) => p.meetingId === m._id);
            return (
              <Link key={m._id} href={"/history/" + m._id} className="listItem">
                <i>
                  <Video />
                </i>
                <div className="grow">
                  {m.meetingCode}
                  <sub>{when(m.startedAt)}</sub>
                </div>
                <p>
                  {rows.filter((p) => p.joinedAt).length}/{rows.length} joined
                </p>
                <Badge value={m.status} />
              </Link>
            );
          })}
          {!d.meetings.length && <Empty>No meetings recorded</Empty>}
        </section>
        <section>
          <h2>
            <ListChecks />
            Pending tasks <span className="counter">{tasks.length}</span>
          </h2>
          <div className="shortList">
            {tasks.map(([label, status, url]) => (
              <Link className="listItem" href={url} key={url}>
                <span className="grow">{label}</span>
                <Badge value={status} />
              </Link>
            ))}
            {!tasks.length && (
              <Empty>No running meetings or open responses</Empty>
            )}
          </div>
        </section>
      </div>
      <section>
        <div className="row">
          <h2 className="grow">
            <MessagesSquare />
            Recent responses
          </h2>
          {events?.length > 0 && (
            <Link href={"/monthly/" + events[0]._id}>
              Continue {events[0].name} <ArrowRight />
            </Link>
          )}
        </div>
        {recent.slice(0, 4).map((s) => (
          <Link
            key={s.id}
            className="listItem"
            href={"/monthly/" + s.event._id + "/responses?session=" + s.id}
          >
            <div className="grow">
              {s.dir}
              <sub>
                {s.event.name} · {when(s.at)}
              </sub>
            </div>
            <Badge value={s.status} />
            <ArrowRight />
          </Link>
        ))}
        {!recent.length && <Empty>No responses recorded</Empty>}
      </section>
    </>
  );
}
