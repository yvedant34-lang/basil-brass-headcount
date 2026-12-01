import Link from "next/link";
import { Ribbon } from "./Stickers";
import type { DeskStatus } from "@/server/status";

const LINKS = [["/", "New event"], ["/events", "Events"], ["/simulator", "Simulator"]] as const;
export function Nav({ here, bar = true }: { here: string; bar?: boolean }) {
  return (
    <>
      <div className="marquee" aria-hidden><div>{[0, 1].map((n) => <span key={n}>{["One upload", "One headcount", "Every plus one counted", "Allergies on record", "Two reminders at most", "Basil & Brass, Pune"].map((t) => <i key={t}>{t}</i>)}</span>)}</div></div>
      <nav className={bar ? "nav bar" : "nav"} aria-label="Main">
        <Link href="/" className="brand" aria-label="Basil &amp; Brass, home">B&amp;B</Link>
        <span className="pills">{LINKS.map(([href, text]) => <Link key={href} className="pill" href={href} aria-current={here === href ? "page" : undefined}>{text}</Link>)}</span>
        <Link href="/#new" className="cta">Start an event</Link>
      </nav>
    </>
  );
}
export function StatusStrip({ s }: { s: DeskStatus }) {
  return (
    <dl className="strip" aria-label="Desk status">
      <div><dt className="label">System</dt><dd><span className={s.state === "Operational" ? "dot on" : "dot"} aria-hidden />{s.state}</dd></div>
      <div><dt className="label">Active events</dt><dd>{s.active}</dd></div>
      <div><dt className="label">Closed events</dt><dd>{s.closed}</dd></div>
      <div><dt className="label">Email allowance, 24 hours</dt><dd>{Math.max(0, s.limit - s.used)} of {s.limit} left</dd></div>
    </dl>
  );
}
export function Footer() {
  return (
    <footer><Ribbon name="wave" /><div className="wrap row small">
      <span>The desk writes to guests and the host only. The host forwards the count to the caterer.</span>
      <span className="row"><a className="link" href="/BasilBrass_Input_Template.xlsx" download>Roster template</a><a className="link" href="/api/health">System health</a></span>
    </div></footer>
  );
}
