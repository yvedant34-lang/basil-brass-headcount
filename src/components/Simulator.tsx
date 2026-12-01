"use client";
import { useState } from "react";
import type { SimResult } from "@/sim/simulate";

interface Choice { id: string; title: string; summary: string }
export function Simulator({ choices }: { choices: Choice[] }) {
  const [id, setId] = useState("");
  const [run, setRun] = useState<SimResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function go(next: string) {
    setId(next); setBusy(true); setError("");
    const res = await fetch("/api/simulate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scenario: next }) }).catch(() => null);
    if (res?.ok) setRun((await res.json()) as SimResult); else setError("The simulation did not run. Try again.");
    setBusy(false);
  }
  return (
    <>
      <div className="cards">{choices.map((c) => <button key={c.id} className="pick" aria-pressed={id === c.id} onClick={() => go(c.id)} disabled={busy}><b>{c.title}</b><span>{c.summary}</span></button>)}</div>
      <p role="alert" style={{ marginTop: 16 }}>{error}</p>
      <div aria-live="polite">{run && <Run r={run} />}</div>
    </>
  );
}
function Run({ r }: { r: SimResult }) {
  return (
    <div className="split" style={{ marginTop: 56 }}>
      <div><p style={{ marginBottom: 10 }}>{r.finalSubject}</p><pre className="mail" tabIndex={0}>{r.finalBody}</pre>
        <ul className="list" style={{ marginTop: 24 }}><li><span>Seats used</span><span>{r.seatsUsed} of {r.capacity}</span></li><li><span>Emails sent</span><span>{r.emailsSent}</span></li>
          <li><span>Allergies, dashboard only</span><span>{r.allergies.map(([a, n]) => `${a} x${n}`).join(", ") || "None"}</span></li></ul></div>
      <div className="card"><h3 style={{ marginBottom: 12 }}>Every email, in order</h3>
        {r.entries.map((e, i) => <details className="simrow" key={i}><summary><span>{e.minute} min</span><span className="label">{e.direction === "out" ? "Sent" : e.direction === "in" ? "Received" : "Decision"}</span><span>{e.title}</span></summary>
          <p className="small">{e.direction === "out" ? `To ${e.to}` : ""}</p><pre className="mail wrapText" style={{ marginBottom: 16 }}>{e.body}</pre></details>)}
      </div>
    </div>
  );
}

