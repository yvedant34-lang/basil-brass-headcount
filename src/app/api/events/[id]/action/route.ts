import { NextResponse } from "next/server";
import { callerKey, isEventId, sameSite } from "@/server/access";
import { liveStore } from "@/server/deps";

/** The two things a host can do to an event. Neither can email anyone new. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameSite(req)) return NextResponse.json({ message: "refused" }, { status: 403 });
  const { id } = await params;
  const { action } = (await req.json().catch(() => ({}))) as { action?: unknown };
  const store = liveStore();
  if (!(await store.rateLimit(callerKey(req, "action"), 20, 10 * 60_000, new Date()))) return NextResponse.json({ message: "Too many tries. Wait ten minutes." }, { status: 429 });
  const event = isEventId(id) ? await store.getEvent(id) : null;
  if (!event) return NextResponse.json({ message: "not found" }, { status: 404 });
  const now = new Date();
  if (action === "archive") {
    // An event whose invites all failed never opens its window, so it would hold its ID for ever.
    const neverStarted = event.status === "running" && !event.t0 && !(await store.hasOpenOutbound(id));
    if (event.status !== "closed" && !neverStarted) return NextResponse.json({ message: "Only a closed event, or one whose invites all failed, can be archived." }, { status: 409 });
    await store.setEvent(id, { status: "closed", archivedAt: now, ...(neverStarted ? { holdReason: "no invite could be sent, so the window never opened" } : {}) });
    await store.audit({ eventId: id, guestId: null, change: "event archived", reason: "the host released the event ID", at: now });
    return NextResponse.json({ ok: true });
  }
  if (action === "retry") {
    const n = await store.retryFailed(id);
    // A closed event with unsent mail is opened just far enough for the queue to drain.
    if (n && event.status === "closed") await store.setEvent(id, { status: "closing" });
    await store.audit({ eventId: id, guestId: null, change: `${n} failed emails queued again`, reason: "the host asked for a retry", at: now });
    return NextResponse.json({ ok: true, retried: n });
  }
  return NextResponse.json({ message: "unknown action" }, { status: 400 });
}
