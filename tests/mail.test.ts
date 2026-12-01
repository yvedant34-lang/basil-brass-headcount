import { describe, expect, it } from "vitest";
import { isOwnInbox, replyAddress, tokenFrom } from "@/mail/address";
import { bounceClues, isAutoReply, isBounce } from "@/mail/detect";
import { parseInbound, sortSmtpError } from "@/mail/gmail";
import { stripReply } from "@/mail/strip";
import { MailProviderDown, MailRejected, MailUncertain, type InboundEmail } from "@/mail/types";

const m = (o: Partial<InboundEmail> = {}): InboundEmail => ({ uid: "1", messageId: "<1>", from: "a@example.com", recipients: [], subject: "Re: hi", text: "yes", inReplyTo: null, references: [], headers: {}, receivedAt: new Date(), ...o });

describe("stripReply keeps only the guest's words", () => {
  it.each([
    ["Gmail quote", "Yes, coming\n\nOn Tue, 1 Dec 2026 at 4:00 PM Team Basil & Brass <x@gmail.com> wrote:\n> Are you coming?\n> no", "Yes, coming"],
    ["wrapped Gmail intro", "Yes\n\nOn Tue, 1 Dec 2026 at 4:00 PM Team Basil & Brass <x@gmail.com>\nwrote:\n\n> Are you coming?", "Yes"],
    ["Outlook", "No, sorry\n\nFrom: Team <x@gmail.com>\nSent: Tuesday\nTo: A\nSubject: [EV-01]\n\nAre you coming?", "No, sorry"],
    ["Outlook divider", "ok yes\n________________________________\nFrom: Team", "ok yes"],
    ["original message", "Yes\n-----Original Message-----\nAre you coming?", "Yes"],
    ["signature", "Yes +1\n-- \nRohan Shah\nVP, Vegan Foods", "Yes +1"],
    ["phone signature", "haan aa raha hoon\n\nSent from my iPhone", "haan aa raha hoon"],
    ["sign off", "Yes, coming.\n\nRegards,\nMeera Nair\nNut Allergy Foundation", "Yes, coming."],
    ["reply under the quote", "On Tue, 1 Dec 2026 Team <x@gmail.com> wrote:\n> Are you coming?\n\nYes, with my wife", "Yes, with my wife"],
    ["inline answers", "> Are you coming?\nYes\n> Are you bringing anyone?\nMy wife", "Yes\nMy wife"],
    ["CRLF", "Yes\r\n\r\nOn Tue, A <x@y.z> wrote:\r\n> hi", "Yes"],
    ["nothing", "\n> quoted only", ""],
    ["a sentence about writing", "On Monday I wrote to you that yes I am coming", "On Monday I wrote to you that yes I am coming"],
    ["Devanagari", "हो, मी येतो\n\nOn Tue, A <x@y.z> wrote:\n> hi", "हो, मी येतो"],
  ])("%s", (_n, raw, want) => expect(stripReply(raw)).toBe(want));
});

describe("auto replies and bounces", () => {
  it.each([
    ["Auto-Submitted", { headers: { "auto-submitted": "auto-replied" } }, true], ["Auto-Submitted no", { headers: { "auto-submitted": "no" } }, false],
    ["X-Autoreply", { headers: { "x-autoreply": "yes" } }, true], ["Precedence", { headers: { precedence: "auto_reply" } }, true], ["bulk", { headers: { precedence: "bulk" } }, true],
    ["subject out of office", { subject: "Out of office: back Monday" }, true], ["subject automatic reply", { subject: "Automatic reply: [EV-01]" }, true], ["normal", {}, false], ["talks about the office", { subject: "Re: [EV-01] dinner near the office" }, false],
  ] as const)("auto reply: %s", (_n, o, want) => expect(isAutoReply(m(o as never))).toBe(want));
  it("a delivery failure is a bounce, a delay notice is not", () => {
    expect(isBounce(m({ from: "mailer-daemon@googlemail.com", subject: "Delivery Status Notification (Failure)" }))).toBe(true);
    expect(isBounce(m({ from: "mailer-daemon@googlemail.com", subject: "Delivery Status Notification (Delay)" }))).toBe(false);
    expect(isBounce(m({ subject: "delivery failed for my parcel" }))).toBe(false);
  });
  it("finds who bounced", () => expect(bounceClues(m({ headers: { "x-failed-recipients": "Neha@Example.com" }, text: "Final-Recipient: rfc822; rohan@example.com\nMessage-ID: <bb-1@x>" }))).toEqual({ addresses: ["neha@example.com", "rohan@example.com"], messageIds: ["<bb-1@x>"] }));
});

describe("reply addresses", () => {
  it("round trips the token and ignores Gmail dots and case", () => {
    expect(tokenFrom(replyAddress("rsvp.desk@gmail.com", "abc123"), "rsvp.desk@gmail.com")).toBe("abc123");
    expect(tokenFrom("RSVPdesk+abc123@gmail.com", "rsvp.desk@gmail.com")).toBe("abc123");
  });
  it.each(["other+abc@gmail.com", "rsvp.desk+abc@evil.com", "rsvp.desk@gmail.com", "rsvp.desk+a+b@gmail.com"])("ignores %s", (a) => expect(tokenFrom(a, "rsvp.desk@gmail.com")).toBeNull());
  it("recognises its own inbox in every spelling", () => { expect(isOwnInbox("RSVP.Desk+x@gmail.com", "rsvpdesk@gmail.com")).toBe(true); expect(isOwnInbox("rsvp@other.com", "rsvp@gmail.com")).toBe(false); });
});

it("parses a real MIME message", async () => {
  const src = ["From: Neha <neha@example.com>", "To: RSVP <rsvp.desk+tok1@gmail.com>", "Subject: =?UTF-8?Q?Re=3A_[EV-01]?=", "Message-ID: <m1@example.com>", "In-Reply-To: <bb-1@gmail.com>", "References: <bb-0@gmail.com> <bb-1@gmail.com>", "Auto-Submitted: auto-replied", "Content-Type: text/html; charset=utf-8", "", "<div>haan<br>aa raha hoon</div>"].join("\r\n");
  const p = await parseInbound("9", Buffer.from(src), new Date("2026-12-01T10:00:00Z"));
  expect(p).toMatchObject({ from: "neha@example.com", recipients: ["rsvp.desk+tok1@gmail.com"], subject: "Re: [EV-01]", messageId: "<m1@example.com>", inReplyTo: "<bb-1@gmail.com>", references: ["<bb-0@gmail.com>", "<bb-1@gmail.com>"] });
  expect(p.headers["auto-submitted"]).toBe("auto-replied");
  expect(stripReply(p.text)).toMatch(/haan\s+aa raha hoon/);
});

describe("SMTP errors", () => {
  it.each([
    ["bad login", { code: "EAUTH", responseCode: 535 }, MailProviderDown], ["daily limit", { responseCode: 550, response: "550 5.4.5 Daily user sending limit exceeded", command: "DATA" }, MailProviderDown],
    ["greylisted", { responseCode: 451, command: "RCPT TO" }, MailProviderDown], ["no such user", { responseCode: 550, response: "550 5.1.1 no such user", command: "RCPT TO" }, MailRejected],
    ["dns", { code: "EDNS", command: "CONN" }, MailProviderDown], ["refused", { code: "ESOCKET", message: "connect ECONNREFUSED", command: "CONN" }, MailProviderDown],
    ["never connected", { code: "ETIMEDOUT", message: "Connection timeout", command: "CONN" }, MailProviderDown],
    ["broke mid send", { code: "ETIMEDOUT", message: "Timeout", command: "CONN" }, MailUncertain], ["reset mid send", { code: "ESOCKET", message: "read ECONNRESET", command: "CONN" }, MailUncertain],
  ] as const)("%s", (_n, e, kind) => expect(sortSmtpError(e)).toBeInstanceOf(kind));
});
