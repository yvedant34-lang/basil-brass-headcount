import { Footer, Nav, StatusStrip } from "@/components/Nav";
import { Ribbon, Sticker, type StickerName } from "@/components/Stickers";
import { UploadForm } from "@/components/UploadForm";
import { EVENT_COLUMNS, EVENT_SHEET, GUEST_COLUMNS, GUEST_SHEET } from "@/roster/columns";
import { testMode, uploadsOpen } from "@/server/access";
import { deskStatus } from "@/server/status";

export const dynamic = "force-dynamic";
const STEPS = [
  ["Invite", "Every guest receives one email asking whether they are coming, who they are bringing, what each person eats and any allergies."],
  ["Follow up", "Guests reply in their own words, in English, Hindi, Marathi or a mix. Silent guests get two reminders at most. An unclear reply gets one question."],
  ["Allocate", "When the window closes, VIP parties are seated first, then the rest in reply order. Parties are never split and capacity is never exceeded."],
  ["Report", "The host receives one Final headcount and a separate note for each VIP who did not respond. The host decides what goes to the caterer."],
] as const;
const STEP_ART: StickerName[] = ["envelope", "clock", "chair", "check"];
const COLUMNS: [string, string, string][] = [
  [GUEST_SHEET, GUEST_COLUMNS.id, "Unique for each guest"], [GUEST_SHEET, GUEST_COLUMNS.name, "Used in the greeting"], [GUEST_SHEET, GUEST_COLUMNS.email, "One valid address"], [GUEST_SHEET, GUEST_COLUMNS.vip, "Yes or No"],
  [EVENT_SHEET, EVENT_COLUMNS.id, "Appears in every subject"], [EVENT_SHEET, EVENT_COLUMNS.name, "Appears in every email"], [EVENT_SHEET, EVENT_COLUMNS.capacity, "Seats, plus ones included"], [EVENT_SHEET, EVENT_COLUMNS.host, "Receives the report"],
  [EVENT_SHEET, EVENT_COLUMNS.gap, "Silence before a reminder"], [EVENT_SHEET, EVENT_COLUMNS.window, "From first invite to close"],
];

export default async function Home() {
  const status = await deskStatus();
  return (
    <>
      <header className="hero">
        <Nav here="/" bar={false} />
        <div className="stage">
          <Ribbon name="hero" />
          <Sticker name="envelope" className="s1" /><Sticker name="chair" className="s2" /><Sticker name="cloche" className="s3" /><Sticker name="check" className="s4" />
          <h1 className="wordmark">Headcount<br />Desk</h1>
        </div>
        <p className="tagline">Basil &amp; Brass Events, Pune</p>
        <div className="flank"><a className="btn" href="#new">Start an event</a><a className="btn" href="/simulator">Open the simulator</a></div>
      </header>
      <main id="main">
        <div className="wrap underhero"><StatusStrip s={status} /></div>
        <section className="wrap section split" aria-labelledby="new">
          <div><h2 id="new">New event</h2>
            <p className="lede">Upload one Excel guest list, made from the <a href="/BasilBrass_Input_Template.xlsx" download style={{ textDecoration: "underline", textUnderlineOffset: 4 }}>roster template</a>. It is checked first. If anything is wrong you are told what and where, and nothing goes out to guests.</p>
            {testMode() && <div className="note"><b>Test mode.</b> Email reaches the desk owner&rsquo;s inbox only, so every address in the list must be that inbox.</div>}<Sticker name="cloche" className="deco right" /></div>
          <div className="card big lav">{uploadsOpen() ? <UploadForm /> : <p>Uploads are closed on this desk. Ask its administrator to open them.</p>}</div>
          <a className="download" href="/BasilBrass_Input_Template.xlsx" download><Sticker name="ticket" /><span>Download the roster template</span></a>
        </section>
        <section className="wrap section split" aria-labelledby="how">
          <div><h2 id="how">How it runs</h2><Sticker name="clock" className="deco right" /></div>
          <ol className="steps">{STEPS.map(([t, d], i) => <li key={t} className={`c${i}`}><Sticker name={STEP_ART[i]!} /><span className="n">{i + 1}</span><div><h3>{t}</h3><p>{d}</p></div></li>)}</ol>
        </section>
        <section className="wrap section split" aria-labelledby="file">
          <div><h2 id="file">The roster file</h2><p className="lede">Two sheets. Column order and letter case do not matter. Up to 200 guests.</p><Sticker name="chair" className="deco" /></div>
          <div className="tablewrap card"><table><thead><tr><th scope="col">Sheet</th><th scope="col">Column</th><th scope="col">What it sets</th></tr></thead>
            <tbody>{COLUMNS.map(([s, c, d]) => <tr key={s + c}><td>{s}</td><td>{c}</td><td>{d}</td></tr>)}</tbody></table></div>
        </section>
      </main>
      <Footer />
    </>
  );
}
