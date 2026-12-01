import type { Metadata } from "next";
import { Footer, Nav } from "@/components/Nav";
import { Ribbon } from "@/components/Stickers";
import { Simulator } from "@/components/Simulator";
import { SCENARIOS } from "@/sim/scenarios";

export const metadata: Metadata = { title: "Simulator" };
export default function SimulatorPage() {
  return (
    <><Nav here="/simulator" /><main id="main">
      <section className="wrap section"><Ribbon name="loop" /><h1>Simulator</h1><p className="lede" style={{ marginBottom: 48 }}>Rehearse an event before you run one. Each scenario plays a full RSVP window through the live rules, in memory, without sending any email.</p>
        <Simulator choices={SCENARIOS.map(({ id, title, summary }) => ({ id, title, summary }))} /></section>
    </main><Footer /></>
  );
}
