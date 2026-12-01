import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { cronOk, isEventId, listOpen, sameSite, testMode, uploadsOpen } from "@/server/access";

afterEach(() => vi.unstubAllEnvs());
const set = (o: Record<string, string>) => { for (const [k, v] of Object.entries(o)) vi.stubEnv(k, v); };

it("test sender: list and uploads are open", () => {
  set({ MAIL_PROVIDER: "resend", RESEND_FROM: "onboarding@resend.dev", PUBLIC_UPLOADS: "" });
  expect([testMode(), listOpen(), uploadsOpen()]).toEqual([true, true, true]);
});
it.each([{ MAIL_PROVIDER: "resend", RESEND_FROM: "rsvp@basilbrass.in" }, { MAIL_PROVIDER: "gmail", RESEND_FROM: "" }, { MAIL_PROVIDER: "gmail", RESEND_FROM: "onboarding@resend.dev" }])("a sender that reaches real guests closes the list and uploads: %j", (o) => {
  set({ ...o, PUBLIC_UPLOADS: "" });
  expect([testMode(), listOpen(), uploadsOpen()]).toEqual([false, false, false]);
});
it("opening uploads with a real sender is deliberate, and never opens the list", () => {
  set({ MAIL_PROVIDER: "resend", RESEND_FROM: "rsvp@basilbrass.in", PUBLIC_UPLOADS: "yes" });
  expect([uploadsOpen(), listOpen()]).toEqual([true, false]);
  set({ PUBLIC_UPLOADS: "true" }); expect(uploadsOpen()).toBe(false);
});
it("the tick needs the exact secret", () => {
  set({ CRON_SECRET: "a-long-enough-secret-value" });
  const r = (h?: string) => new Request("https://x.test", { headers: h ? { authorization: h } : {} });
  expect([cronOk(r("Bearer a-long-enough-secret-value")), cronOk(r("Bearer no")), cronOk(r())]).toEqual([true, false, false]);
  set({ CRON_SECRET: "" }); expect(cronOk(r("Bearer "))).toBe(false);
});
it("forms from other websites are refused", () => {
  const r = (origin?: string) => new Request("https://desk.test/api", { headers: { host: "desk.test", ...(origin ? { origin } : {}) } });
  expect([sameSite(r()), sameSite(r("https://desk.test")), sameSite(r("https://evil.test")), sameSite(r("null"))]).toEqual([true, true, false, false]);
});
it("only a full id opens an event", () => { expect(isEventId("c68a1d4f-ae41-4dee-8599-5447c5d5a5ae")).toBe(true); for (const x of ["c68a1d4f", "", "-".repeat(36), "c68a1d4f-ae41-4dee-8599-5447c5d5a5ae' or 1=1"]) expect(isEventId(x)).toBe(false); });
