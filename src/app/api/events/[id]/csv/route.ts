import { finalCsv, kitchenCsv } from "@/domain/headcount";
import { hasSession } from "@/server/auth";
import { liveStore } from "@/server/deps";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await hasSession())) return new Response("unauthorized", { status: 401 });
  const { id } = await params;
  const store = liveStore();
  const event = /^[0-9a-f-]{36}$/.test(id) ? await store.getEvent(id) : null;
  if (!event) return new Response("not found", { status: 404 });
  if (event.status !== "closed" && event.status !== "closing") return new Response("The window is still open.", { status: 409 });
  const kitchen = new URL(req.url).searchParams.get("sheet") === "kitchen";
  const guests = await store.guests(id);
  const name = `${event.code.replace(/[^A-Za-z0-9_-]+/g, "_")}-${kitchen ? "kitchen-sheet" : "final-headcount"}.csv`;
  // The byte order mark makes Excel read Devanagari correctly.
  return new Response("﻿" + (kitchen ? kitchenCsv(guests) : finalCsv(guests)), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
