import { describe, expect, it } from "vitest";
import { canSend, type PolicyGuest } from "@/domain/policy";
import { GUEST_KINDS, type GuestEmailKind } from "@/domain/types";

const T = new Date("2026-12-01T10:00:00Z");
const at = (m: number) => new Date(T.getTime() + m * 60_000);
const g = (o: Partial<PolicyGuest> = {}): PolicyGuest => ({ status: "INVITED", optedOut: false, unreachable: false, remindersSent: 0, clarificationSent: false, invitedAt: T, lastEmailedAt: T, finalStatus: null, closeAt: at(90), gapMinutes: 20, addressSuppressed: false, hasUnreadReply: false, ...o });
const ok = (o: Partial<PolicyGuest>, k: GuestEmailKind, now = at(20)) => canSend(g(o), k, now).ok;

describe("canSend", () => {
  it.each(GUEST_KINDS)("never sends %s to someone who opted out, bounced, declined or is at a suppressed address", (k) => {
    const would = { invitedAt: k === "invite" ? null : T, status: k === "clarification" ? "UNCLEAR" : "INVITED", remindersSent: k === "reminder_2" ? 1 : 0, finalStatus: k === "waitlist" ? "WAITLISTED" : null } as Partial<PolicyGuest>;
    expect(ok(would, k)).toBe(true);
    expect(ok({ ...would, optedOut: true }, k)).toBe(false);
    expect(ok({ ...would, status: "OPTED_OUT" }, k)).toBe(false);
    expect(ok({ ...would, unreachable: true }, k)).toBe(false);
    expect(ok({ ...would, addressSuppressed: true }, k)).toBe(false);
    expect(ok({ ...would, status: "DECLINED" }, k)).toBe(false);
  });
  it.each(["invite", "reminder_1", "reminder_2", "clarification"] as const)("never sends %s once the window is closed", (k) => {
    const would = { invitedAt: k === "invite" ? null : T, status: k === "clarification" ? "UNCLEAR" : "INVITED", remindersSent: k === "reminder_2" ? 1 : 0 } as Partial<PolicyGuest>;
    expect(ok(would, k, at(89))).toBe(true);
    expect(ok(would, k, at(90))).toBe(false);
    expect(ok(would, k, at(500))).toBe(false);
  });
  it("invites once, including before T0 exists", () => {
    expect(ok({ invitedAt: null, closeAt: null }, "invite")).toBe(true);
    expect(ok({ invitedAt: T }, "invite")).toBe(false);
  });
  it("reminds only after the gap since the last email", () => {
    expect(ok({}, "reminder_1", at(19))).toBe(false);
    expect(ok({}, "reminder_1", at(20))).toBe(true);
    expect(ok({ remindersSent: 1, lastEmailedAt: at(20) }, "reminder_2", at(39))).toBe(false);
    expect(ok({ remindersSent: 1, lastEmailedAt: at(20) }, "reminder_2", at(40))).toBe(true);
  });
  it("never more than two reminders, never out of sequence", () => {
    expect(ok({ remindersSent: 2 }, "reminder_1")).toBe(false);
    expect(ok({ remindersSent: 2 }, "reminder_2")).toBe(false);
    expect(ok({ remindersSent: 1 }, "reminder_1")).toBe(false);
    expect(ok({ remindersSent: 0 }, "reminder_2")).toBe(false);
  });
  it("does not remind anyone who replied, has a reply waiting, or was never invited", () => {
    expect(ok({ status: "ATTENDING" }, "reminder_1")).toBe(false);
    expect(ok({ status: "UNCLEAR" }, "reminder_1")).toBe(false);
    expect(ok({ hasUnreadReply: true }, "reminder_1")).toBe(false);
    expect(ok({ invitedAt: null }, "reminder_1")).toBe(false);
    expect(ok({ lastEmailedAt: null }, "reminder_1")).toBe(false);
  });
  it("clarifies exactly once and only when unclear", () => {
    expect(ok({ status: "UNCLEAR" }, "clarification")).toBe(true);
    expect(ok({ status: "UNCLEAR", clarificationSent: true }, "clarification")).toBe(false);
    expect(ok({ status: "ATTENDING" }, "clarification")).toBe(false);
  });
  it("sends the waitlist notice only to waitlisted guests", () => {
    for (const s of ["ATTENDING", "DECLINED", "NO_REPLY", null] as const) expect(ok({ status: "ATTENDING", finalStatus: s }, "waitlist", at(91))).toBe(false);
    expect(ok({ status: "ATTENDING", finalStatus: "WAITLISTED" }, "waitlist", at(91))).toBe(true);
  });
});
