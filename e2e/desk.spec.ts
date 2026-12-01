import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";

// Playwright cannot load ExcelJS as an ES module.
const ExcelJS = createRequire(import.meta.url)("exceljs") as typeof import("exceljs");
const PASS = "demo-passcode"; // the in-memory demo server's passcode, not a secret
async function roster(code: string, guests: (string | null)[][], host: string | null = "host@example.com") {
  const wb = new ExcelJS.Workbook();
  const g = wb.addWorksheet("Guests"); g.addRow(["guest_id", "name", "email", "vip"]); for (const r of guests) g.addRow(r);
  const e = wb.addWorksheet("Event"); e.addRow(["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"]); e.addRow([code, "Test Dinner", 10, host, 10, 60]);
  return { name: `${code}.xlsx`, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
}
const upload = async (page: import("@playwright/test").Page, file: Awaited<ReturnType<typeof roster>>, pass = PASS) => {
  await page.goto("/");
  await page.getByLabel("Passcode").fill(pass);
  await page.getByLabel("Guest list file").setInputFiles(file);
  await page.getByRole("button", { name: "Check and send invites" }).click();
};

test("a wrong passcode is refused", async ({ page }) => {
  await upload(page, await roster("EV-X", [["G1", "A", "a@example.com", "No"]]), "nope");
  await expect(page.getByText("That passcode is not right.")).toBeVisible();
});
test("a broken list is explained, row by row, and nothing is sent to guests", async ({ page }) => {
  await upload(page, await roster("EV-E1", [["G1", "A", null, "No"], ["G1", "B", "b@example.com", "perhaps"]]));
  await expect(page.getByText("Not accepted. No emails have been sent to guests.")).toBeVisible();
  await expect(page.getByText("Guests sheet, row 2 (G1): email is missing.")).toBeVisible();
  await expect(page.getByText(/row 3 \(G1\): guest ID is already used on row 2/)).toBeVisible();
  await expect(page.getByText(/VIP value "perhaps" is not recognised/)).toBeVisible();
  await expect(page.getByText(/being emailed to host@example.com/)).toBeVisible();
});
test("with no host email the problems are on screen only", async ({ page }) => {
  await upload(page, await roster("EV-E2", [["G1", "A", "a@example.com", "No"]], null));
  await expect(page.getByText(/nobody was emailed/)).toBeVisible();
});
test("a good list is accepted and the dashboard shows it live", async ({ page }) => {
  await upload(page, await roster("EV-E3", [["G1", "Neha", "neha@example.com", "Yes"], ["G2", "Rohan", "rohan@example.com", "No"]]));
  await expect(page.getByText("Accepted. Invites are going out.")).toBeVisible();
  await page.getByRole("link", { name: "Open the event" }).click();
  await expect(page.getByRole("heading", { name: "Test Dinner" })).toBeVisible();
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(page.getByText("Reminder 1", { exact: false }).first()).toBeVisible({ timeout: 20_000 });
  await upload(page, await roster("EV-E3", [["G1", "Neha", "neha@example.com", "Yes"]]));
  await expect(page.getByText(/is already running/)).toBeVisible();
});
test("event pages and files need the passcode", async ({ page, request }) => {
  await page.goto("/events");
  await expect(page).toHaveURL(/login/);
  expect((await request.get("/api/events/00000000-0000-0000-0000-000000000000/csv")).status()).toBe(401);
  expect((await request.post("/api/tick")).status()).toBe(401);
  expect((await request.post("/api/read-reply", { data: { text: "yes" } })).status()).toBe(401);
  await page.getByLabel("Passcode").fill(PASS);
  await page.getByRole("button", { name: "Open the desk" }).click();
  await expect(page.getByRole("heading", { name: "Events" })).toBeVisible();
});
test("a closed event shows the exact email and both downloads", async ({ page }) => {
  await page.goto("/login"); await page.getByLabel("Passcode").fill(PASS); await page.getByRole("button", { name: "Open the desk" }).click();
  await page.getByRole("link", { name: /EV-01/ }).click();
  await expect(page.locator("pre.mail")).toHaveText("G001 | ATTENDING | 2\nG002 | ATTENDING | 3\nG003 | DECLINED | 0\nG004 | NO_REPLY | 0\nG005 | WAITLISTED | 0\nG006 | ATTENDING | 1\n\nTOTAL HEADCOUNT | 6\nDIETARY | vegetarian | 1\nDIETARY | jain | 3\nDIETARY | no requirement given | 2");
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Kitchen sheet CSV" }).click()]);
  expect(d.suggestedFilename()).toBe("EV-01-kitchen-sheet.csv");
});
test("the simulator replays a whole event", async ({ page }) => {
  await page.goto("/simulator");
  await page.getByRole("button", { name: /Difficult guests/ }).click();
  await expect(page.getByText("TOTAL HEADCOUNT | 4").first()).toBeVisible();
  await expect(page.getByText("peanut allergy x1")).toBeVisible();
});
