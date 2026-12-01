import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Footer, Nav } from "@/components/Nav";
import { addMinutes } from "@/domain/clock";
import { hasSession } from "@/server/auth";
import { liveStore } from "@/server/deps";
import { dailySendLimit } from "@/server/env";
import { dayTime } from "@/server/format";

export const metadata: Metadata = { title: "Events" };
export const dynamic = "force-dynamic";
const WORDS: Record<string, string> = { running: "Open for replies", closing: "Closing", closed: "Closed", rejected: "Rejected", validating: "Checking" };

export default async function Events() {
  if (!(await hasSession())) redirect("/login?next=/events");
  const store = liveStore();
  const now = new Date();
  const [events, unmatched, sent] = await Promise.all([store.listEvents(), store.unmatched(20), store.sentSince(addMinutes(now, -1440))]);
  return (
    <><Nav here="/events" /><main id="main">
      <section className="wrap section"><h1>Events</h1>
        <p className="lede">{Math.max(0, dailySendLimit() - sent)} of {dailySendLimit()} emails free in the current 24 hours.</p>
        <div style={{ marginTop: 48 }}>
          {events.length === 0 && <p>No events yet. <Link href="/" style={{ textDecoration: "underline" }}>Upload a guest list</Link> to start one.</p>}
          {events.map((e) => {
            const row = <><b>{e.code || "No event ID"}</b><span>{e.name || "Unnamed"}{e.archivedAt ? " (archived)" : ""}</span><span>{e.holdReason ? "Held for review" : WORDS[e.status]}</span><span className="small">{e.status === "running" && e.closeAt ? `Closes ${dayTime(e.closeAt)}` : `Uploaded ${dayTime(e.createdAt)}`}</span></>;
            return e.status === "rejected" ? <div className="event-row" key={e.id}>{row}</div> : <Link className="event-row" href={`/events/${e.id}`} key={e.id}>{row}</Link>;
          })}
        </div>
      </section>
      {unmatched.length > 0 && <section className="wrap section split"><div><h2>Unmatched mail</h2><p className="lede">These could not be tied to one guest, so nothing was done with them.</p></div>
        <ul className="tl">{unmatched.map((m) => <li key={m.id}><span>{dayTime(m.createdAt)}</span><span><b>{m.sender}</b>: {m.subject}</span></li>)}</ul></section>}
    </main><Footer /></>
  );
}
