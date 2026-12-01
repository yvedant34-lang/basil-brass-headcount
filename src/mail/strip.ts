const QUOTE_INTRO = [
  /^\s*On\b.{0,200}\bwrote:\s*$/i,
  /^\s*(Le|El|Am)\b.{0,200}:\s*$/,
  /^.{0,120}<[^>]+@[^>]+>.{0,40}(wrote|लिखा|लिहिले).{0,10}:?\s*$/i,
  /को.{0,80}(लिखा|लिहिले)/,
  /^\s*-{2,}\s*(Original|Forwarded) Message\s*-{2,}/i,
  /^\s*_{10,}\s*$/,
  /^\s*From:\s.+$/i,
  /^\s*Begin forwarded message:/i,
];
const SIGNATURE = [/^--\s*$/, /^\s*Sent from (my )?(iPhone|iPad|Android|Samsung|Galaxy|Outlook|Mail|Yahoo|OnePlus|Xiaomi|Redmi)/i, /^\s*Get Outlook for/i];
const SIGN_OFF = /^\s*(regards|best regards|warm regards|kind regards|best|cheers|sincerely|yours (truly|sincerely|faithfully)|dhanyavaad|धन्यवाद)[,.!]?\s*$/i;

/** Keep only what the guest wrote: no quoted invite, no signature. */
export function stripReply(raw: string): string {
  const lines = raw.replace(/\r\n?/g, "\n").replace(/ /g, " ").split("\n");
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    // Mail clients wrap "On Tue, ... <a@b>" and "wrote:" over two lines.
    const joined = `${line} ${lines[i + 1] ?? ""}`;
    const isIntro = QUOTE_INTRO.some((re) => re.test(line)) || /^\s*On\b.{0,200}\bwrote:\s*$/i.test(joined.trim());
    const rest = lines.slice(i + 1).join("\n");
    const isFromHeader = /^\s*From:\s/i.test(line) && !/\n?\s*(Sent|Date|To|Subject):/i.test(rest.slice(0, 400));
    if (isIntro && !isFromHeader) {
      // Anything after the quoted block means the guest answered below it, so keep looking.
      const after = lines.slice(i + 1).filter((l) => l.trim() && !/^\s*>/.test(l) && !/wrote:\s*$/i.test(l));
      const quotedWithMarkers = lines.slice(i + 1).some((l) => /^\s*>/.test(l));
      if (!(quotedWithMarkers && after.length && kept.join("").trim() === "")) break;
      continue;
    }
    if (SIGNATURE.some((re) => re.test(line))) break;
    if (/^\s*>/.test(line)) continue;
    kept.push(line);
  }
  const firstText = kept.findIndex((l) => l.trim() !== "");
  const signOff = kept.findIndex((l, i) => i > firstText && SIGN_OFF.test(l));
  return (signOff === -1 ? kept : kept.slice(0, signOff)).join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
}
