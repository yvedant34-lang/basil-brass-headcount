import Link from "next/link";

const LINKS = [["/", "Upload"], ["/events", "Events"], ["/simulator", "Simulator"]] as const;
export function Nav({ here, bar = true }: { here: string; bar?: boolean }) {
  return (
    <nav className={bar ? "nav bar" : "nav"} aria-label="Main">
      <b>Basil &amp; Brass</b>
      {LINKS.map(([href, text]) => <Link key={href} href={href} aria-current={here === href ? "page" : undefined}>{text}</Link>)}
    </nav>
  );
}
export function Footer() {
  return (
    <footer><div className="wrap row small">
      <span>The desk writes to guests and the host only. The host forwards the count to the caterer.</span>
      <span className="row"><a className="link" href="/BasilBrass_Input_Template.xlsx" download>Roster template</a><a className="link" href="/api/health">System health</a></span>
    </div></footer>
  );
}
