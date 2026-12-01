import { NextResponse } from "next/server";
import { hasSession } from "@/server/auth";
import { liveStore } from "@/server/deps";

/** The two things a host can do to an event. Neither can email anyone new. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await hasSession())) return NextResponse.json({ message: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const { action } = (await req.json().catch(() => ({}))) as { action?: unknown };
  const store = liveStore();
  const event = /^[0-9a-f-]{36}$/.test(id) ? await store.getEvent(id) : null;
  if (!event) return NextResponse.json({ message: "not found" }, { status: 404 });
  const now = new Date();
  if (action === "archive") {
    if (event.status !== "closed") return NextResponse.json({ message: "Only a closed event can be archived." }, { status: 409 });
    await store.setEvent(id, { archivedAt: now });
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
