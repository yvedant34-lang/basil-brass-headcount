"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Refreshes the server data while the tab is visible. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
export function Countdown({ to }: { to: string }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.round((Date.parse(to) - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [to]);
  if (left === null) return <>--:--</>;
  if (left === 0) return <>Closing</>;
  const p = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(left / 3600);
  return <span role="timer">{h ? `${h}:` : ""}{p(Math.floor((left % 3600) / 60))}:{p(left % 60)}</span>;
}
export function ActionButton({ eventId, action, label, confirmText }: { eventId: string; action: "archive" | "retry"; label: string; confirmText: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "sure" | "busy">("idle");
  const [error, setError] = useState("");
  async function go() {
    if (state === "idle") { setState("sure"); return; }
    setState("busy");
    const res = await fetch(`/api/events/${eventId}/action`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }).catch(() => null);
    setError(res?.ok ? "" : "That did not work. Try again.");
    setState("idle");
    router.refresh();
  }
  return <span className="row"><button className="btn slim" onClick={go} disabled={state === "busy"}>{state === "sure" ? confirmText : label}</button>{state === "sure" && <button className="btn slim" onClick={() => setState("idle")}>Cancel</button>}<span role="alert">{error}</span></span>;
}
