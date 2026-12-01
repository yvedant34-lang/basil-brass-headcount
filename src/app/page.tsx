import Image from "next/image";
import { Footer, Nav } from "@/components/Nav";
import { UploadForm } from "@/components/UploadForm";

const STEPS = [
  ["Invite", "Every guest gets one email asking if they are coming, who they bring, what each person eats and any allergies."],
  ["Listen", "They answer in their own words, in English, Hindi, Marathi or a mix. Silence gets two reminders at most. A maybe gets one question."],
  ["Seat", "At the close, VIP parties are seated first, then the rest in reply order. A party is never split and the room is never over capacity."],
  ["Report", "You get one Final headcount email, and a separate note for each VIP who stayed silent. You decide what goes to the caterer."],
] as const;

export default function Home() {
  return (
    <>
      <header className="hero">
        <Image src="/hero.jpg" alt="" fill priority sizes="100vw" />
        <Nav here="/" bar={false} />
        <h1 className="wordmark">Basil &amp;<br />Brass</h1>
        <div className="flank"><span>Headcount desk</span><span>One upload, one number</span></div>
      </header>
      <main id="main">
        <section className="wrap section split" aria-labelledby="up">
          <div><h2 id="up">Upload the guest list</h2>
            <p className="lede">One Excel file per event, made from the <a href="/BasilBrass_Input_Template.xlsx" download style={{ textDecoration: "underline", textUnderlineOffset: 4 }}>roster template</a>. If anything is wrong, we tell you what and where, and nothing goes out to guests.</p></div>
          <div><UploadForm /></div>
        </section>
        <section className="wrap section split" aria-labelledby="how">
          <h2 id="how">What happens next</h2>
          <ol className="steps">{STEPS.map(([t, d], i) => <li key={t}><span className="n">{i + 1}</span><div><h3>{t}</h3><p>{d}</p></div></li>)}</ol>
        </section>
      </main>
      <Footer />
    </>
  );
}
