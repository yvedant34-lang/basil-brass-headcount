import { createHash, randomBytes } from "node:crypto";
import { addMinutes } from "@/domain/clock";
import { emailsLeft, worstCaseEmails } from "@/domain/budget";
import { guestBody, rejectionBody, subjectFor } from "@/domain/emails";
import { inboxOf, isOwnInbox } from "@/mail/address";
import { parseRoster, type ParseResult } from "@/roster/parse";
import type { Deps } from "./deps";
import { usedLast24h } from "./send";
import { DuplicateEventError } from "./store";

export type UploadOutcome =
  | { status: "accepted"; eventId: string; code: string; name: string; guests: number; capacity: number; gapMinutes: number; windowMinutes: number; hostEmail: string; warnings: string[] }
  | { status: "rejected"; errors: string[]; warnings: string[]; hostEmailed: boolean; hostNote: string }
  | { status: "over_budget"; needed: number; left: number; limit: number; warnings: string[] };

type UploadDeps = Pick<Deps, "store" | "clock" | "mailboxUser" | "dailySendLimit" | "receivedCounts" | "testSender">;

export async function handleUpload(deps: UploadDeps, file: Uint8Array): Promise<UploadOutcome> {
  const { store, clock } = deps;
  const now = clock.now();
  const fileHash = createHash("sha256").update(file).digest("hex");
  const parsed = await parseRoster(file);

  for (const g of parsed.roster?.guests ?? []) if (isOwnInbox(g.email, deps.mailboxUser)) parsed.errors.push(`Guests sheet (${g.code}): this is the system's own inbox, so it cannot be a guest.`);
  if (parsed.roster && isOwnInbox(parsed.roster.event.hostEmail, deps.mailboxUser)) { parsed.errors.push("Event sheet: the host email is the system's own inbox."); parsed.hostEmail = null; }
  if (deps.testSender && parsed.roster && new Set([parsed.roster.event.hostEmail, ...parsed.roster.guests.map((g) => g.email)].map(inboxOf)).size > 1)
    parsed.errors.push("The desk is in test mode: Resend's test sender only reaches the Resend account owner's inbox. Put that one address on every guest and the host, or verify a sending domain.");
  const blocking = parsed.eventCode ? await store.blockingEvent(parsed.eventCode) : null;
  if (blocking) parsed.errors.push(`Event sheet: event ID "${parsed.eventCode}" is already ${blocking.status === "closed" ? "used by a closed event. Use a new event ID, or archive the old event first" : "running. Guests have been invited, so it cannot be uploaded again"}.`);
  if (parsed.errors.length || !parsed.roster) return reject(deps, parsed, fileHash);

  const { event, guests } = parsed.roster;
  const vips = guests.filter((g) => g.vip).length;
  const live = await store.liveEvents();
  const running = await Promise.all(live.map(async (e) => {
    const gs = await store.guests(e.id);
    return { guests: gs.length, vips: gs.filter((g) => g.vip).length, alreadySent: (await store.sentForEvent(e.id)) + (deps.receivedCounts ? (await store.messages(e.id)).filter((m) => m.direction === "in").length : 0) };
  }));
  const left = emailsLeft({ limit: deps.dailySendLimit, usedLast24h: await usedLast24h(deps), receivedCounts: deps.receivedCounts, running });
  const needed = worstCaseEmails(guests.length, vips, deps.receivedCounts);
  if (needed > left) return { status: "over_budget", needed, left: Math.max(0, left), limit: deps.dailySendLimit, warnings: parsed.warnings };

  try {
    const row = await store.createEvent({ ...event, status: "running", fileHash, createdAt: now },
      guests.map((g, position) => ({ ...g, position, token: randomBytes(8).toString("hex") })),
      (ev, gs) => gs.map((g) => ({ eventId: ev.id, guestId: g.id, kind: "invite", recipient: g.email, subject: subjectFor("invite", ev), body: guestBody("invite", ev, g) })));
    return { status: "accepted", eventId: row.id, code: row.code, name: row.name, guests: guests.length, capacity: row.capacity, gapMinutes: row.gapMinutes, windowMinutes: row.windowMinutes, hostEmail: row.hostEmail, warnings: parsed.warnings };
  } catch (e) {
    if (!(e instanceof DuplicateEventError)) throw e;
    parsed.errors.push(`Event sheet: event ID "${parsed.eventCode}" was uploaded a moment ago and is already running.`);
    return reject(deps, parsed, fileHash);
  }
}

async function reject(deps: UploadDeps, p: ParseResult, fileHash: string): Promise<UploadOutcome> {
  const base = { status: "rejected" as const, errors: p.errors, warnings: p.warnings };
  if (!p.hostEmail) return { ...base, hostEmailed: false, hostNote: "The host email is missing or not valid, so nobody was emailed. The problems are shown here only." };
  const now = deps.clock.now();
  await deps.store.createEvent({ code: p.eventCode, name: p.eventName, capacity: 0, hostEmail: p.hostEmail, gapMinutes: 0, windowMinutes: 0, status: "rejected", fileHash, createdAt: now }, [],
    (ev) => [{ eventId: ev.id, guestId: null, kind: "rejection", recipient: ev.hostEmail, subject: subjectFor("rejection", ev), body: rejectionBody(p.eventCode, p.errors) }]);
  return { ...base, hostEmailed: true, hostNote: `The same list is being emailed to ${p.hostEmail}.` };
}
