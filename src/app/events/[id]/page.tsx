import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionButton, AutoRefresh, Countdown } from "@/components/Live";
import { Footer, Nav } from "@/components/Nav";
import { Ribbon, Sticker } from "@/components/Stickers";
import { isEventId } from "@/server/access";
import { liveStore } from "@/server/deps";
import { eventView, type EventView, type GuestView } from "@/server/view";

export const metadata: Metadata = { title: "Event", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
const WORDS: Record<string, string> = { running: "Open for replies", closing: "Closing", closed: "Closed" };

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isEventId(id)) notFound();
  const e = await eventView(liveStore(), id);
  if (!e || e.status === "rejected") notFound();
  const open = e.status === "running";
  return (
    <><Nav here="/events" />{e.status !== "closed" && <AutoRefresh seconds={10} />}
      <main id="main">
        <section className="wrap section"><Ribbon name="loop" /><p className="label tagpill">{e.code}, {WORDS[e.status]}</p><h1 style={{ margin: "14px 0 36px" }}>{e.name}</h1>
          <dl className="facts">
            <div><dt className="label">{open ? "Closes in" : "Closed"}</dt><dd>{open ? (e.closeAtIso ? <Countdown to={e.closeAtIso} /> : e.neverStarted ? "Not started" : "Sending") : e.closesAt}</dd></div>
            <div><dt className="label">Seats asked for</dt><dd>{e.requested} of {e.capacity}</dd></div>
            <div><dt className="label">{e.projection.label}</dt><dd>{e.projection.seated} seated</dd></div>
            <div><dt className="label">Host</dt><dd className="text">{e.hostEmail}</dd></div>
          </dl>
          <Meter requested={e.requested} capacity={e.capacity} open={open} />
          <dl className="facts" style={{ marginTop: 28 }} aria-label="Times from the roster">
            <div><dt className="label">First invite</dt><dd className="text">{e.opensAt || "Sending"}</dd></div>
            <div><dt className="label">Reminder gap</dt><dd className="text">{e.gap} minutes of silence</dd></div>
            <div><dt className="label">Reminders from</dt><dd className="text">{e.reminders}</dd></div>
            <div><dt className="label">Window</dt><dd className="text">{e.window} minutes, closes {e.closesAt || "after the first invite"}</dd></div>
          </dl>
          <Alerts e={e} />
        </section>
        {e.finalBody && <Final e={e} />}
        <Summary e={e} />
        <section className="wrap section"><div className="headrow" style={{ marginBottom: 36 }}><h2>Guests</h2><Sticker name="chair" /></div><div className="card listcard">
          <div className="ghead label" aria-hidden><span>ID</span><span>Guest</span><span>VIP</span><span>Status</span><span>Party</span><span>Next</span></div>
          {e.guests.map((g) => <Guest key={g.id} g={g} />)}</div>
        </section>
        {(e.status === "closed" || e.neverStarted) && !e.archived && <section className="wrap section split"><div className="headrow"><h2>Archive</h2><Sticker name="ticket" /></div><div><p className="lede" style={{ margin: "0 0 20px" }}>Archiving frees the event ID {e.code} so it can be used for a new upload. This page stays.</p><ActionButton eventId={e.id} action="archive" label="Archive this event" confirmText={`Yes, free ${e.code}`} /></div></section>}
      </main><Footer /></>
  );
}

function Meter({ requested, capacity, open }: { requested: number; capacity: number; open: boolean }) {
  const scale = Math.max(requested, capacity);
  const pct = (n: number) => `${(n / scale) * 100}%`;
  const over = Math.max(0, requested - capacity);
  return (
    <div role="img" aria-label={`${requested} seats asked for, ${capacity} available`}>
      <div className="meter"><i style={{ width: pct(Math.min(requested, capacity)) }} />{over > 0 && <i className="over" style={{ left: pct(capacity), width: pct(over) }} />}</div>
      <p className="small">{over > 0 ? `${over} more than the room holds.${open ? " The waitlist is decided at the close." : ""}` : `${capacity - requested} ${capacity - requested === 1 ? "seat" : "seats"} free.`}</p>
    </div>
  );
}

function Alerts({ e }: { e: EventView }) {
  const review = e.guests.filter((g) => g.review);
  return (
    <>
      {e.hold && <div className="note"><b>The Final headcount was not sent.</b><p>Reason: {e.hold}.</p></div>}
      {e.neverStarted && <div className="note"><b>No invite could be sent, so the window has not opened.</b> Fix the cause below and try again, or archive this event to free its ID.</div>}
      {e.waitingReplies > 0 && <div className="note">{e.waitingReplies} {e.waitingReplies === 1 ? "reply is" : "replies are"} saved and waiting for the reply reader. These guests are not being reminded.</div>}
      {review.map((g) => <div className="note" key={g.id}><b>{g.code} needs a look.</b> {g.review}</div>)}
      {e.failed.length > 0 && <div className="note"><b>{e.failed.length} {e.failed.length === 1 ? "email" : "emails"} failed.</b>{e.failed.map((f) => <p key={f.title + f.to}>{f.title} to {f.to}: {f.error}</p>)}<p style={{ marginTop: 12 }}><ActionButton eventId={e.id} action="retry" label="Try failed emails again" confirmText="Yes, try again" /></p></div>}
    </>
  );
}

function Final({ e }: { e: EventView }) {
  return (
    <section className="wrap section split"><div><div className="headrow"><h2>Final headcount</h2><Sticker name="check" /></div>
      <p className="lede">This is the exact email sent to the host. You forward the count to the caterer. The desk never does.</p>
      <ul className="list" style={{ margin: "24px 0" }}>{e.hostMail.map((m) => <li key={m.title}><span>{m.title}</span><span>{m.state} {m.at}</span></li>)}</ul>
      <div className="row noprint"><a className="btn slim" href={`/api/events/${e.id}/csv`}>Headcount CSV</a><a className="btn slim" href={`/api/events/${e.id}/csv?sheet=kitchen`}>Kitchen sheet CSV</a></div>
      <p className="small" style={{ marginTop: 14 }}>The kitchen sheet lists every seated person with their meal and allergies.</p></div>
      <div><p style={{ marginBottom: 10 }}>{e.finalSubject}</p><pre className="mail" tabIndex={0}>{e.finalBody}</pre></div>
    </section>
  );
}

function Summary({ e }: { e: EventView }) {
  const p = e.projection;
  return (
    <section className="wrap section split"><div><div className="headrow"><h2>{p.label}</h2><Sticker name="clock" /></div>
      <ul className="list card" style={{ marginTop: 28 }}>
        <li><span>Seated</span><span>{p.seated}</span></li><li><span>Parties on the waitlist</span><span>{p.waitlisted}</span></li><li><span>No reply</span><span>{p.noReply}</span></li>
        <li><span>Silent VIPs</span><span>{p.silentVips.join(", ") || "None"}</span></li>
        {p.diet.map(([l, n]) => <li key={l}><span>{l}</span><span>{n}</span></li>)}
      </ul></div>
      <div className="card lav"><Sticker name="cloche" className="corner" />
        <h3>Allergy watch</h3><p className="small" style={{ margin: "6px 0 14px" }}>Allergies are not in the Final headcount email. Forward the kitchen sheet as well.</p>
        {e.allergyWatch.length === 0 ? <p>No allergies reported.</p> : <ul className="list">{e.allergyWatch.map((a) => <li key={a.code + a.who}><span><b>{a.code}</b> {a.who}{a.words ? <><br /><span className="small">&ldquo;{a.words}&rdquo;</span></> : null}</span><span>{a.allergies.join(", ")}</span></li>)}</ul>}
        <h3 style={{ marginTop: 36, marginBottom: 10 }}>Guests by status</h3><ul className="list">{e.counts.map(([k, n]) => <li key={k}><span>{k}</span><span>{n}</span></li>)}</ul>
      </div>
    </section>
  );
}

function Guest({ g }: { g: GuestView }) {
  return (
    <details className="guest"><summary><span>{g.code}</span><span>{g.name || "No name"}</span><span>{g.vip ? "VIP" : ""}</span><span className={`status ${g.statusKey}`}>{g.status}</span><span>{g.party ? <><em className="m">Party of </em>{g.party}</> : ""}</span><span>{g.next}{g.nextAt ? `, ${g.nextAt}` : ""}</span></summary>
      <div className="body">
        <div><p className="label">Email</p><p style={{ marginBottom: 18, overflowWrap: "anywhere" }}>{g.email}</p>
          {g.food.length > 0 && <><p className="label">Food</p><ul className="list">{g.food.map((f) => <li key={f.who}><span>{f.who}</span><span>{f.diet}{f.allergies.length ? `. Allergy: ${f.allergies.join(", ")}` : ""}</span></li>)}</ul></>}</div>
        <div><p className="label" style={{ marginBottom: 8 }}>Timeline</p><ol className="tl">{g.timeline.map((t, i) => <li key={i} className={t.type}><span>{t.at}</span><span>{t.title}{t.detail ? <><br /><span className="small">{t.detail}</span></> : null}</span></li>)}</ol></div>
      </div>
    </details>
  );
}
