import type { Metadata } from "next";
import Link from "next/link";
import { MyEvents } from "@/components/MyEvents";
import { Footer, Nav, StatusStrip } from "@/components/Nav";
import { Ribbon, Sticker } from "@/components/Stickers";
import { listOpen } from "@/server/access";
import { liveStore } from "@/server/deps";
import { missingEnv } from "@/server/env";
import { dayTime } from "@/server/format";
import { deskStatus } from "@/server/status";

export const metadata: Metadata = { title: "Events", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
const WORDS: Record<string, string> = { running: "Open for replies", closing: "Closing", closed: "Closed", validating: "Checking", rejected: "Rejected" };

export default async function Events() {
  const open = listOpen();
  const ready = missingEnv(["DATABASE_URL"]).length === 0;
  const events = ready ? await liveStore().listEvents() : [];
  const unmatched = ready && open ? (await liveStore().unmatched(100)).length : 0;
  const shown = events.filter((e) => e.status !== "rejected");
  return (
    <><Nav here="/events" /><main id="main">
      <section className="wrap section"><Ribbon name="loop" /><div className="row" style={{ justifyContent: "space-between" }}><h1>Events</h1><Sticker name="ticket" className="inline" /><Link className="btn slim" href="/#new">New event</Link></div>
        <div style={{ margin: "36px 0 48px" }}><StatusStrip s={await deskStatus(events)} /></div>
        <div className="card listcard">{!open ? <MyEvents /> : shown.length === 0 ? <p>No events yet. Upload a guest list to start one.</p> : <>
          <div className="event-row head label" aria-hidden><span>Event ID</span><span>Event</span><span>Status</span><span>Time</span></div>
          {shown.map((e) => <Link className="event-row" href={`/events/${e.id}`} key={e.id}><b>{e.code}</b><span>{e.name}{e.archivedAt ? " (archived)" : ""}</span><span>{e.holdReason ? "Needs attention" : WORDS[e.status]}</span><span className="small">{e.status === "running" ? (e.closeAt ? `Closes ${dayTime(e.closeAt)}` : "Sending invites") : e.closedAt ? `Closed ${dayTime(e.closedAt)}` : `Uploaded ${dayTime(e.createdAt)}`}</span></Link>)}
        </>}</div>
        {unmatched > 0 && <p className="small" style={{ marginTop: 28 }}>{unmatched} received {unmatched === 1 ? "email" : "emails"} could not be matched to a guest and {unmatched === 1 ? "was" : "were"} left alone.</p>}
      </section>
    </main><Footer /></>
  );
}
