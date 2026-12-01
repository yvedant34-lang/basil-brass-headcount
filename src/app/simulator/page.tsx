import type { Metadata } from "next";
import { Footer, Nav } from "@/components/Nav";
import { ReplyLab, Simulator } from "@/components/Simulator";
import { hasSession } from "@/server/auth";
import { SCENARIOS } from "@/sim/scenarios";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Simulator" };
export default async function SimulatorPage() {
  const signedIn = await hasSession();
  return (
    <><Nav here="/simulator" /><main id="main">
      <section className="wrap section"><h1>Simulator</h1><p className="lede" style={{ marginBottom: 48 }}>A whole event in a second, through the same rules as a live one. It runs in memory and cannot send mail.</p>
        <Simulator choices={SCENARIOS.map(({ id, title, summary }) => ({ id, title, summary }))} /></section>
      <section className="wrap section split"><div><h2>Reply lab</h2><p className="lede">See how one reply is read by the live model and the rules around it. Nothing is saved or sent.</p></div><div><ReplyLab signedIn={signedIn} /></div></section>
    </main><Footer /></>
  );
}
