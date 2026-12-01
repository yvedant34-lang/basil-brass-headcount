import { describe, expect, it } from "vitest";
import { worstCaseEmails } from "@/domain/budget";
import { handleUpload } from "@/engine/upload";
import { checkResendReceiving, checkResendSending, isTestSender, mailboxOf, resendInbox, resendMailer, ResendError, sortResendError } from "@/mail/resend";
import { replyAddress, tokenFrom } from "@/mail/address";
import { stripReply } from "@/mail/strip";
import { MailProviderDown, MailRejected, MailUncertain } from "@/mail/types";
import { uploadDeps, world, xlsx } from "./helpers";

const C = { apiKey: "test-key", from: "Team <rsvp@events.example.in>", inboundDomain: "abc123.resend.app" };
interface Call { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> | null }
function fake(handler: (c: Call) => [number, unknown]) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const c: Call = { url: String(url).replace("https://api.resend.com", ""), method: init.method!, headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : null };
    calls.push(c);
    const [status, body] = handler(c);
    return new Response(JSON.stringify(body), { status, headers: { "retry-after": "0" } });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const mail = { to: "neha@example.org", subject: "[EV-01] Hi", text: "Hello", messageId: "<bb-row1@abc123.resend.app>", replyTo: "rsvp+tok1@abc123.resend.app" };

describe("sending through Resend", () => {
  it("sends plain text to one recipient, with the reply address and an idempotency key tied to the row", async () => {
    const { f, calls } = fake((c) => (c.method === "POST" ? [200, { id: "r1" }] : [200, { message_id: "<real@resend>" }]));
    expect(await resendMailer(C, f).send(mail)).toEqual({ messageId: "<real@resend>" });
    expect(calls[0]).toMatchObject({ url: "/emails", method: "POST", body: { from: C.from, to: ["neha@example.org"], subject: "[EV-01] Hi", text: "Hello", reply_to: "rsvp+tok1@abc123.resend.app" } });
    expect(calls[0]!.headers["Idempotency-Key"]).toBe("bb-row1@abc123.resend.app");
    expect(Object.keys(calls[0]!.body!).sort()).toEqual(["from", "reply_to", "subject", "text", "to"]);
    expect(calls[1]!.url).toBe("/emails/r1");
  });
  it("is still sent when only the follow-up lookup fails", async () => {
    const { f } = fake((c) => (c.method === "POST" ? [200, { id: "r1" }] : [500, {}]));
    expect(await resendMailer(C, f).send(mail)).toEqual({ messageId: "<r1>" });
  });
  it("waits and retries when it goes too fast", async () => {
    let n = 0;
    const { f, calls } = fake((c) => (c.method === "POST" && n++ === 0 ? [429, { name: "rate_limit_exceeded" }] : [200, { id: "r1", message_id: "<m>" }]));
    await resendMailer(C, f).send(mail);
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(2);
  });
  it.each([
    [429, "daily_quota_exceeded", MailProviderDown], [429, "monthly_quota_exceeded", MailProviderDown], [500, "application_error", MailProviderDown], [503, "service_unavailable", MailProviderDown],
    [401, "validation_error", MailProviderDown], [403, "suspended_api_key", MailProviderDown], [422, "validation_error", MailRejected], [409, "concurrent_idempotent_requests", MailUncertain],
  ] as const)("%s %s", (s, n, kind) => expect(sortResendError(new ResendError(s, n, ""))).toBeInstanceOf(kind));
  it("a dropped connection is uncertain, never a plain failure", () => expect(sortResendError(new TypeError("fetch failed"))).toBeInstanceOf(MailUncertain));
  it("an unverified domain is an ordinary failure, shown on the dashboard, and does not blame the guest", () => {
    const e = sortResendError(new ResendError(403, "validation_error", "domain not verified"));
    expect(e).not.toBeInstanceOf(MailRejected); expect(e.message).toMatch(/not verified/);
  });
});

describe("receiving through Resend", () => {
  const item = (id: string, at: string, to = `rsvp+tok1@${C.inboundDomain}`) => ({ id, to: [to], from: "Neha <neha@example.org>", created_at: at, subject: "Re: hi", message_id: `<${id}@x>` });
  it("reads new mail for this mailbox only, oldest first, skipping what is saved", async () => {
    const { f, calls } = fake((c) => c.url.startsWith("/emails/receiving?")
      ? [200, { has_more: false, data: [item("c", "2026-12-01T10:03:00.000Z"), item("b", "2026-12-01 10:02:00.5+00"), item("a", "2026-12-01T10:01:00Z"), item("x", "2026-12-01T10:00:00Z", `other@${C.inboundDomain}`), item("y", "2026-12-01T10:00:00Z", "rsvp+tok1@elsewhere.com")] }]
      : [200, { text: "Yes", html: null, cc: [], headers: { "In-Reply-To": "<o1@resend>", References: "<o0@resend> <o1@resend>", "Auto-Submitted": "auto-replied" } }]);
    const got = await resendInbox(C, f).fetchUnseen(25, async () => new Set(["<a@x>"]));
    expect(got.map((m) => m.messageId)).toEqual(["<b@x>", "<c@x>"]);
    expect(got[0]).toMatchObject({ from: "neha@example.org", recipients: [`rsvp+tok1@${C.inboundDomain}`], text: "Yes", inReplyTo: "<o1@resend>", references: ["<o0@resend>", "<o1@resend>"], receivedAt: new Date("2026-12-01T10:02:00.500Z") });
    expect(got[0]!.headers["auto-submitted"]).toBe("auto-replied");
    expect(calls.filter((c) => /receiving\/(x|y|a)$/.test(c.url))).toEqual([]);
  });
  it("follows pages", async () => {
    const { f } = fake((c) => c.url.includes("after=p1") ? [200, { has_more: false, data: [item("p2", "2026-12-01T10:00:00Z")] }] : c.url.startsWith("/emails/receiving?") ? [200, { has_more: true, data: [item("p1", "2026-12-01T10:01:00Z")] }] : [200, { text: "ok", html: null, headers: {}, cc: null }]);
    expect((await resendInbox(C, f).fetchUnseen(25, async () => new Set())).map((m) => m.uid)).toEqual(["p2", "p1"]);
  });
  it("an HTML-only reply becomes text without the quoted invite", async () => {
    const { f } = fake((c) => c.url.startsWith("/emails/receiving?") ? [200, { has_more: false, data: [item("h", "2026-12-01T10:00:00Z")] }] : [200, { text: null, html: "<div>haan &amp; wife bhi</div><blockquote>Are you coming?</blockquote>", headers: {}, cc: [] }]);
    expect(stripReply((await resendInbox(C, f).fetchUnseen(25, async () => new Set()))[0]!.text)).toBe("haan & wife bhi");
  });
  it("a reply whose words were lost to the quota is kept as an empty reply, so the guest is asked once more", async () => {
    const { f } = fake((c) => c.url.startsWith("/emails/receiving?") ? [200, { has_more: false, data: [item("q", "2026-12-01T10:00:00Z")] }] : [403, { name: "email_above_quota" }]);
    expect((await resendInbox(C, f).fetchUnseen(25, async () => new Set()))[0]!.text).toBe("");
  });
  it("any other failure stops the read, so nothing is lost", async () => {
    const { f } = fake(() => [500, {}]);
    await expect(resendInbox(C, f).fetchUnseen(25, async () => new Set())).rejects.toBeInstanceOf(ResendError);
  });
  it("reports bounces, suppressions, failures and spam complaints, not delays", async () => {
    const at = "2026-12-01T10:00:00Z";
    const { f } = fake(() => [200, { has_more: false, data: ["bounced", "suppressed", "failed", "complained", "delivery_delayed", "delivered"].map((last_event, i) => ({ ...item(`e${i}`, at), last_event })) }]);
    expect((await resendInbox(C, f).failures!(new Date("2026-12-01T09:00:00Z"))).map((x) => x.messageIds[0])).toEqual(["<e0@x>", "<e1@x>", "<e2@x>", "<e3@x>"]);
  });
  it("reply tokens survive the round trip", () => expect(tokenFrom(replyAddress(mailboxOf(C), "0a1b2c"), mailboxOf(C))).toBe("0a1b2c"));
});

describe("health", () => {
  const domain = (o: object) => fake(() => [200, { data: [{ name: "events.example.in", status: "verified", capabilities: { sending: "enabled", receiving: "enabled" }, ...o }] }]).f;
  it("passes a verified domain", async () => expect(await checkResendSending(C, domain({}))).toBe("ok"));
  it("fails an unverified or missing domain", async () => {
    await expect(checkResendSending(C, domain({ status: "pending" }))).rejects.toThrow(/domain_not_verified/);
    await expect(checkResendSending(C, domain({ name: "other.in" }))).rejects.toThrow(/domain_not_added/);
  });
  it("says plainly that the test sender reaches one person", async () => {
    expect(isTestSender("Team <onboarding@resend.dev>")).toBe(true);
    expect(await checkResendSending({ ...C, from: "onboarding@resend.dev" }, domain({}))).toMatch(/only to the account owner/);
  });
  it("checks receiving", async () => {
    expect(await checkResendReceiving(C, fake(() => [200, { data: [] }]).f)).toBe("ok");
    await expect(checkResendReceiving({ ...C, inboundDomain: "events.example.in" }, domain({ capabilities: { receiving: "disabled" } }))).rejects.toThrow(/receiving_not_enabled/);
    await expect(checkResendReceiving(C, fake(() => [401, { name: "restricted_api_key" }]).f)).rejects.toThrow(/restricted_api_key/);
  });
});

describe("in the engine", () => {
  it("a bounce report stops email to the guest and a silent VIP is still escalated", async () => {
    const x = await world([{ code: "G001", vip: true }, { code: "G002" }], { gap: 10 });
    await x.tick();
    const sent = (await x.store.messages(x.event.id)).find((m) => m.recipient === "g001@example.com")!;
    x.mail.failures = async () => [{ messageIds: [sent.messageId!], reason: "the address bounced" }];
    await x.tick(100);
    expect(x.sentTo("G001")).toHaveLength(1);
    expect(x.mail.sent.map((m) => m.subject)).toContain("[EV-01] ESCALATION [G001]");
  });
  it("a bounced host email is shown as failed, not silently lost", async () => {
    const x = await world([{ code: "G001", vip: true }], { window: 10 });
    await x.tick(); await x.tick(10);
    const ev = (await x.store.messages(x.event.id)).find((m) => m.kind === "escalation")!;
    await x.store.setEvent(x.event.id, { status: "closing" });
    x.mail.failures = async () => [{ messageIds: [ev.messageId!], reason: "the address bounced" }];
    await x.tick();
    expect((await x.store.messages(x.event.id)).find((m) => m.kind === "escalation")).toMatchObject({ state: "failed", error: "the address bounced" });
    expect((await x.guest("G001")).unreachable).toBe(false);
  });
  it("the budget reserves replies, because Resend counts them", async () => {
    expect(worstCaseEmails(14, 1, true)).toBe(100);
    const guests = (n: number) => Array.from({ length: n }, (_, i) => [`G${i}`, "N", `g${i}@example.com`, "No"]);
    expect((await handleUpload({ ...uploadDeps(undefined, 100), receivedCounts: true }, await xlsx({ guests: guests(14) }))).status).toBe("accepted");
    expect((await handleUpload({ ...uploadDeps(undefined, 100), receivedCounts: true }, await xlsx({ guests: guests(15) }))).status).toBe("over_budget");
  });
  it("received mail uses up the daily allowance", async () => {
    const x = await world([{ code: "G001" }], { limit: 3, gap: 5 });
    x.deps.receivedCounts = true;
    await x.tick(); x.mail.deliver({ from: "s@example.com", text: "a" }); x.mail.deliver({ from: "s@example.com", text: "b" }); await x.tick(20);
    expect(x.mail.sent).toHaveLength(1);
  });
});
