"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError("");
    const passcode = new FormData(e.currentTarget).get("passcode");
    const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passcode }) }).catch(() => null);
    if (res?.ok) { router.replace(next); router.refresh(); return; }
    setBusy(false);
    setError(res ? ((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? "Something went wrong. Try again." : "Could not reach the desk. Try again.");
  }
  return (
    <form onSubmit={submit}>
      <div className="field"><label className="label" htmlFor="passcode">Passcode</label><input className="input" id="passcode" name="passcode" type="password" autoComplete="current-password" required autoFocus /></div>
      <button className="btn" disabled={busy}>{busy ? "Checking" : "Open the desk"}</button>
      <p role="alert" style={{ marginTop: 16 }}>{error}</p>
    </form>
  );
}
