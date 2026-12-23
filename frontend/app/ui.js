"use client";
import { useRef, useEffect, useState } from "react";
import {
  X,
  Copy as CopySvg,
  Globe,
  CalendarDays,
  ArrowUpRight,
  ChevronRight,
} from "lucide-react";
import Link from "next/link";
import { request, run, notify } from "./state";
export const when = (t) =>
  t
    ? new Date(t).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
export const human = (v) =>
  String(v || "Unknown")
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
export function Badge({ value }) {
  return <span className={"badge " + value}>{human(value)}</span>;
}
export function Copy({ value, label = "Copy link" }) {
  return (
    <button
      type="button"
      onClick={() =>
        run(async () => {
          await navigator.clipboard.writeText(value);
          notify("Copied to clipboard");
        })
      }
    >
      <CopySvg />
      {label}
    </button>
  );
}

export function Modal({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dlg = ref.current;
    dlg.showModal();
    return () => dlg.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modalBody">
        <div className="row">
          <h2 className="grow">{title}</h2>
          <button type="button" aria-label="Close dialog" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}
export function Logo({ name }) {
  return (
    <i className="logo">
      {name === "Chrome" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <circle cx="12" cy="12" r="10" />
          <circle cx="12" cy="12" r="4" />
          <path d="M12 8h9M8.6 14 4 6M15.5 14l-4.6 8" />
        </svg>
      ) : name === "Brave" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <path d="M4 3l4 1 4-1 4 1 4-1 2 6-3 9-7 4-7-4-3-9zM6 8l4 1v4l-2 2 4 2 4-2-2-2V9l4-1" />
        </svg>
      ) : name === "Opera" ? (
        <b>O</b>
      ) : name === "Edge" ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeLinejoin="round"
        >
          <path d="M2 12a10 10 0 0 1 20 0q0 5-8 4c4 2 6 1 7 0A10 10 0 0 1 2 12Zm0 0c4-5 12-5 13 0H8c0 5 3 8 10 8" />
        </svg>
      ) : (
        <Globe />
      )}
    </i>
  );
}
export function Stats({ items }) {
  return (
    <div className="stats">
      {items.map(([Icon, name, n, url, sub]) => {
        const Card = url ? Link : "div";
        return (
          <Card key={name} href={url} className="glass metric">
            <div className="row">
              <Icon />
              <span className="grow">{name}</span>
              {url && <ArrowUpRight />}
            </div>
            <strong>{n}</strong>
            {sub && <p>{sub}</p>}
          </Card>
        );
      })}
    </div>
  );
}
export const tabs = [
  "Overview",
  "Event setup",
  "Requirements",
  "Master prompt",
  "Responses",
  "Participants",
  "Forms",
  "Nomination",
  "Activity",
  "Artifacts",
];
export const slug = (t) => t.toLowerCase().replaceAll(" ", "-");
export function useEvents(data, full) {
  const [events, set] = useState(null);
  useEffect(() => {
    if (!data) return;
    let stop = false;
    async function load() {
      const list = await (await request("/monthly")).json();
      if (stop) return;
      if (!full) {
        set(list);
        return;
      }
      const rows = [];
      for (let i = 0; i < list.length && !stop; i += 4)
        rows.push(
          ...(await Promise.all(
            list.slice(i, i + 4).map(async (e) => {
              try {
                const d = await (await request("/monthly/" + e._id)).json();
                return {
                  ...e,
                  stage: d.Run[0]?.status,
                  docs: d.Document.length,
                  sessions: d.Session.map((s) => ({
                    id: s._id,
                    status: s.status,
                    at: s.updatedAt,
                    dir: d.Entry.find((a) => a._id === s.entryId)?.direction,
                    verified: d.Entry.some(
                      (a) => a._id === s.entryId && a.verified,
                    ),
                  })),
                  updated: [e.updatedAt, d.Log[0]?.createdAt]
                    .filter(Boolean)
                    .sort()
                    .pop(),
                };
              } catch {
                return e;
              }
            }),
          )),
        );
      if (!stop) set(rows);
    }
    load().catch(() => {
      if (!stop) set([]);
    });
    return () => {
      stop = true;
    };
  }, [data, full]);
  return events;
}
export function EventCards({ items }) {
  return (
    <div className="cards">
      {items.map((e) => (
        <Link
          className="glass eventCard"
          href={"/monthly/" + e._id}
          aria-label={e.month + " · " + e.name}
          key={e._id}
        >
          <div className="row">
            <CalendarDays />
            <span className="grow">
              {new Date(e.month + "-01T12:00").toLocaleDateString("en", {
                month: "long",
                year: "numeric",
              })}
            </span>
            <Badge value={e.stage} />
          </div>
          <h2>{e.name}</h2>
          {e.sessions ? (
            <>
              <p>
                {e.docs} documents ·{" "}
                {e.sessions.filter((s) => s.verified).length} of{" "}
                {e.sessions.length} responses verified
              </p>
              <progress
                aria-label="Verified responses"
                value={e.sessions.filter((s) => s.verified).length}
                max={e.sessions.length || 1}
              />
            </>
          ) : (
            <p>Details unavailable</p>
          )}
          <div className="row foot">
            <p className="grow">Updated {when(e.updated || e.updatedAt)}</p>Open
            event <ChevronRight />
          </div>
        </Link>
      ))}
    </div>
  );
}
