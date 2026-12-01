/** Writes live/live-run.xlsx: 5 guests at one inbox you control, 3 minute gap, 15 minute window. live/ is git-ignored. */
import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import ExcelJS from "exceljs";
import { EVENT_COLUMNS, EVENT_SHEET, GUEST_COLUMNS, GUEST_SHEET } from "../src/roster/columns";
import { isEmail } from "../src/roster/parse";

let [email = ""] = process.argv.slice(2);
const code = process.argv[3] ?? `LIVE-${new Date().toISOString().slice(5, 16).replace(/[-T:]/g, "")}`;
if (!email) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  email = (await rl.question("Email address of your Resend account: ")).trim();
  rl.close();
}
if (!isEmail(email)) { console.error("That is not a valid email address. Run it again."); process.exit(1); }
const wb = new ExcelJS.Workbook();
const g = wb.addWorksheet(GUEST_SHEET);
g.addRow(Object.values(GUEST_COLUMNS));
for (const [id, name, vip] of [["G001", "Yes plus one", "No"], ["G002", "Says no", "No"], ["G003", "Maybe then yes", "No"], ["G004", "Opts out last", "No"], ["G005", "Silent VIP", "Yes"]]) g.addRow([id, name, email, vip]);
const e = wb.addWorksheet(EVENT_SHEET);
e.addRow(Object.values(EVENT_COLUMNS));
e.addRow([code, "Live Run Dinner", 10, email, 3, 15]);
mkdirSync("live", { recursive: true });
await wb.xlsx.writeFile("live/live-run.xlsx");
console.log(`\nWrote live/live-run.xlsx for event ${code}. Upload it on the live site.`);
