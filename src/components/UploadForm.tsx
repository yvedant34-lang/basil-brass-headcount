"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import type { UploadOutcome } from "@/engine/upload";

type Shown = UploadOutcome | { status: "error"; message: string };

export function UploadForm() {
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Shown | null>(null);
  const out = useRef<HTMLDivElement>(null);

  const take = (f: File | undefined) => {
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) { setFile(null); setResult({ status: "error", message: "That is not an .xlsx file. Use the roster template." }); return; }
    setFile(f); setResult(null);
  };
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) { setResult({ status: "error", message: "Choose an .xlsx file first." }); return; }
    setBusy(true); setResult(null);
    const data = new FormData();
    data.set("passcode", String(new FormData(e.currentTarget).get("passcode") ?? ""));
    data.set("file", file);
    try {
      const res = await fetch("/api/upload", { method: "POST", body: data });
      setResult((await res.json()) as Shown);
    } catch { setResult({ status: "error", message: "The upload did not reach us. Check your connection and try again." }); }
    setBusy(false);
    requestAnimationFrame(() => out.current?.focus());
  }
  return (
    <>
      <form onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="passcode">Passcode</label>
          <input className="input" id="passcode" name="passcode" type="password" autoComplete="current-password" required />
        </div>
        <div className="field">
          <label className={over ? "drop over" : "drop"} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}>
            <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="Guest list file" onChange={(e) => take(e.target.files?.[0])} />
            <b>{file ? file.name : "Drop the guest list here"}</b>
            <span className="small">{file ? "Choose a different file" : "or choose an .xlsx file"}</span>
          </label>
        </div>
        <button className="btn" disabled={busy}>{busy ? "Checking the file" : "Check and send invites"}</button>
      </form>
      <div ref={out} tabIndex={-1} role="status" aria-live="polite">{result && <Result r={result} />}</div>
    </>
  );
}

function Warnings({ items }: { items: string[] }) {
  return items.length ? <div className="note"><b>Worth checking</b>{items.map((w) => <p key={w}>{w}</p>)}</div> : null;
}
function Result({ r }: { r: Shown }) {
  if (r.status === "error") return <div className="result"><h3>Not uploaded</h3><p>{r.message}</p></div>;
  if (r.status === "accepted") return (
    <div className="result"><h3>Accepted. Invites are going out.</h3>
      <p>{r.code}, {r.name}: {r.guests} {r.guests === 1 ? "guest" : "guests"}. You will get one Final headcount email when the window closes.</p>
      <ul className="list" style={{ margin: "16px 0" }}><li><span>Read from your file: venue capacity</span><span>{r.capacity} seats</span></li><li><span>Reminder after</span><span>{r.gapMinutes} minutes of silence, twice at most</span></li><li><span>Window closes</span><span>{r.windowMinutes} minutes after the first invite</span></li><li><span>Report goes to</span><span>{r.hostEmail}</span></li></ul>
      <Warnings items={r.warnings} /><p style={{ marginTop: 20 }}><Link className="btn" href={`/events/${r.eventId}`}>Open the event</Link></p></div>
  );
  if (r.status === "over_budget") return (
    <div className="result"><h3>Not accepted: not enough emails left today</h3>
      <p>In the worst case this event needs {r.needed} emails. {r.left} of the {r.limit} allowed in 24 hours are free, counting events already running. Nothing was sent. Try again later, use a smaller list, or raise the limit with a larger mail plan.</p></div>
  );
  return (
    <div className="result"><h3>Not accepted. No emails have been sent to guests.</h3>
      <ol>{r.errors.map((e, i) => <li key={e + i}><span>{i + 1}.</span><span>{e}</span></li>)}</ol>
      <p>{r.hostNote}</p><Warnings items={r.warnings} /></div>
  );
}
