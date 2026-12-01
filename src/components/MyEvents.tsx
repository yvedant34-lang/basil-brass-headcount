"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

export interface Saved { id: string; code: string; name: string }
const KEY = "bb_events";
export function readSaved(): Saved[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown; return Array.isArray(v) ? (v as Saved[]).filter((e) => typeof e?.id === "string") : []; } catch { return []; }
}
export function remember(e: Saved) { try { localStorage.setItem(KEY, JSON.stringify([e, ...readSaved().filter((x) => x.id !== e.id)].slice(0, 50))); } catch { /* storage is off: the link still works */ } }

/** When the full list is private, the events started on this device. */
export function MyEvents() {
  const [list, setList] = useState<Saved[] | null>(null);
  useEffect(() => setList(readSaved()), []);
  if (!list) return null;
  if (!list.length) return <p>No events were started on this device. Open an event with the link shown after its upload.</p>;
  return <>{list.map((e) => <Link className="event-row" key={e.id} href={`/events/${e.id}`}><b>{e.code}</b><span>{e.name}</span></Link>)}</>;
}
