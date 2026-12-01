/** Flat cut-out stickers. Decoration only, so hidden from screen readers. */
const S = { stroke: "#000", strokeWidth: 1.4, strokeLinejoin: "round", strokeLinecap: "round" } as const;
const ART = {
  envelope: <><rect x="6" y="18" width="84" height="60" rx="14" fill="#ffd731" {...S} /><path d="M10 26l38 30 38-30" fill="none" {...S} /><circle cx="78" cy="22" r="13" fill="#fb4903" {...S} /><path d="M78 16v7M78 27.5v.5" {...S} strokeWidth={2.4} stroke="#fff" /></>,
  cloche: <><path d="M12 64a36 36 0 0172 0z" fill="#fb4903" {...S} /><circle cx="48" cy="22" r="6" fill="#ffd731" {...S} /><rect x="4" y="64" width="88" height="14" rx="7" fill="#fff" {...S} /><path d="M26 52a22 22 0 0114-14" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" /></>,
  check: <><rect x="10" y="10" width="76" height="76" rx="20" fill="#55db9c" {...S} /><path d="M29 49l14 14 25-29" fill="none" {...S} strokeWidth={8} /></>,
  chair: <><rect x="26" y="6" width="44" height="42" rx="16" fill="#5c4ade" {...S} /><rect x="18" y="46" width="60" height="18" rx="9" fill="#e9ccff" {...S} /><path d="M26 64v24M70 64v24" {...S} strokeWidth={5} /></>,
  ticket: <><path d="M6 28a8 8 0 018-8h68a8 8 0 018 8v10a10 10 0 000 20v10a8 8 0 01-8 8H14a8 8 0 01-8-8V58a10 10 0 000-20z" fill="#e9ccff" {...S} /><path d="M60 22v54" {...S} strokeDasharray="3 5" /><circle cx="34" cy="40" r="8" fill="#fff" {...S} /><path d="M20 64a14 12 0 0128 0z" fill="#fff" {...S} /><path d="M70 48h12M76 42v12" {...S} strokeWidth={3} /></>,
  clock: <><circle cx="48" cy="48" r="38" fill="#4da2ff" {...S} /><circle cx="48" cy="48" r="26" fill="#fff" {...S} /><path d="M48 32v17l11 7" fill="none" {...S} strokeWidth={4} /></>,
};
export type StickerName = keyof typeof ART;
export function Sticker({ name, className = "" }: { name: StickerName; className?: string }) {
  return <svg className={`sticker ${className}`} viewBox="0 0 96 96" aria-hidden focusable="false">{ART[name]}</svg>;
}
/** The signature ribbon. A static render, never animated. */
export function Ribbon({ name }: { name: "hero" | "loop" | "wave" }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={`ribbon r-${name}`} src={`/ribbon-${name}.webp`} alt="" aria-hidden fetchPriority={name === "hero" ? "high" : "auto"} />;
}
