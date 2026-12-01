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
      <div><h3 style={{ marginBottom: 12 }}>Every email, in order</h3>
        {r.entries.map((e, i) => <details className="simrow" key={i}><summary><span>{e.minute} min</span><span className="label">{e.direction === "out" ? "Sent" : e.direction === "in" ? "Received" : "Decision"}</span><span>{e.title}</span></summary>
          <p className="small">{e.direction === "out" ? `To ${e.to}` : ""}</p><pre className="mail wrapText" style={{ marginBottom: 16 }}>{e.body}</pre></details>)}
      </div>
    </div>
  );
}

interface Reading { read: string; outcome: string; rule: string; evidence: string; confidence: number | null; party: number; food: { diet: string; allergies: string[] }[] }
const OUTCOMES: Record<string, string> = { yes: "Attending", no: "Declined", unclear: "Unclear, one clarification", opt_out: "Opted out", food_details: "Food details only", acknowledgement: "Courtesy only" };
export function ReplyLab({ signedIn }: { signedIn: boolean }) {
  const [r, setR] = useState<Reading | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setMsg(""); setR(null);
    const text = new FormData(e.currentTarget).get("text");
    const res = await fetch("/api/read-reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (res?.ok) setR(body as Reading); else setMsg((body as { message?: string } | null)?.message ?? "Could not reach the reader. Try again.");
    setBusy(false);
  }
  if (!signedIn) return <p>The lab calls the real model, so it needs the passcode. <a href="/login?next=/simulator" style={{ textDecoration: "underline", textUnderlineOffset: 4 }}>Enter it</a>.</p>;
  return (
    <>
      <form onSubmit={submit}><div className="field"><label className="label" htmlFor="text">A guest reply, in any words</label><textarea className="input" id="text" name="text" rows={4} maxLength={2000} placeholder="Haan aa rahe hain, wife bhi. She is Jain and allergic to cashews." required /></div>
        <button className="btn" disabled={busy}>{busy ? "Reading" : "Read this reply"}</button></form>
      <div role="status" aria-live="polite">{msg && <p style={{ marginTop: 16 }}>{msg}</p>}
        {r && <ul className="list" style={{ marginTop: 28 }}><li><span>Outcome</span><span>{OUTCOMES[r.outcome] ?? r.outcome}</span></li><li><span>Deciding rule</span><span>{r.rule}</span></li>{r.evidence && <li><span>Deciding words</span><span>&ldquo;{r.evidence}&rdquo;</span></li>}{r.confidence !== null && <li><span>Confidence</span><span>{r.confidence.toFixed(2)}</span></li>}{r.party > 0 && <li><span>Party</span><span>{r.party}</span></li>}
          {r.food.map((f, i) => <li key={i}><span>{i === 0 ? "Guest" : `Companion ${i}`}</span><span>{f.diet}{f.allergies.length ? `. Allergy: ${f.allergies.join(", ")}` : ""}</span></li>)}</ul>}</div>
    </>
  );
}
