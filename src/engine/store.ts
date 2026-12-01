import type { AuditRow, EmailKind, EventRow, GuestRow, MessageRow } from "@/domain/types";
import type { ReplyResult } from "@/llm/schema";

export interface NewEvent extends Pick<EventRow, "code" | "name" | "capacity" | "hostEmail" | "gapMinutes" | "windowMinutes" | "status" | "fileHash" | "createdAt"> {}
export interface NewGuest extends Pick<GuestRow, "code" | "position" | "name" | "email" | "vip" | "token"> {}
export interface NewOutbound { eventId: string; guestId: string | null; kind: EmailKind; recipient: string; subject: string; body: string; createdAt: Date }
export interface NewInbound {
  eventId: string | null; guestId: string | null; kind: MessageRow["kind"]; sender: string; recipient: string; subject: string;
  body: string; messageId: string; state: "pending" | "processed"; receivedAt: Date; note: string | null;
}
export interface NewClassification { messageId: string; eventId: string; guestId: string; strippedText: string; raw: string; result: ReplyResult | null; confidence: number | null; rule: string; at: Date }
export interface ClassificationRow extends NewClassification { id: string }
export interface CloseWrite {
  guests: { id: string; finalStatus: NonNullable<GuestRow["finalStatus"]>; seats: number }[];
  messages: Omit<NewOutbound, "createdAt">[];
  audit: { guestId: string | null; change: string; reason: string }[];
  holdReason: string | null;
}
export class DuplicateEventError extends Error {}

/** Everything the engine needs from storage. Postgres in production, memory in the simulator. */
export interface Store {
  /** Runs fn only if no other holder has the lease. Returns null when someone else has it. */
  withLease<T>(name: string, ttlMs: number, now: Date, fn: () => Promise<T>): Promise<T | null>;

  /** Event, guests, their invites and the first audit line, all or nothing. */
  createEvent(e: NewEvent, guests: NewGuest[], firstEmails: (event: EventRow, guests: GuestRow[]) => Omit<NewOutbound, "createdAt">[]): Promise<EventRow>;
  getEvent(id: string): Promise<EventRow | null>;
  liveEvents(): Promise<EventRow[]>;
  listEvents(): Promise<EventRow[]>;
  blockingEvent(code: string): Promise<EventRow | null>;
  setEvent(id: string, patch: Partial<Pick<EventRow, "status" | "closedAt" | "archivedAt" | "holdReason">>): Promise<void>;
  /** Sets T0 and the close time once. Later calls change nothing. */
  startWindow(eventId: string, t0: Date): Promise<void>;
  /** In one transaction with the event row locked: only if still running, write the close. Returns false if already closed. */
  closeEvent(eventId: string, now: Date, compute: (event: EventRow, guests: GuestRow[]) => CloseWrite): Promise<boolean>;

  guests(eventId: string): Promise<GuestRow[]>;
  getGuest(id: string): Promise<GuestRow | null>;
  guestByToken(token: string): Promise<GuestRow | null>;
  liveGuestsByEmail(email: string): Promise<GuestRow[]>;
  /** Saves the outcome of one reply: guest change, classification, inbound state, audit and any clarification, together. */
  saveReply(x: { guestId: string; patch: Partial<GuestRow>; inboundId: string; classification: NewClassification; audit: { change: string; reason: string }; outbound: NewOutbound | null; at: Date }): Promise<void>;
  markUnreachable(guestId: string, reason: string, at: Date): Promise<void>;

  /** Returns false when this (event, guest, kind) already exists. */
  queue(m: NewOutbound): Promise<boolean>;
  /** Claims queued messages in the order they must go out, skipping any already tried in this tick. A claimed message belongs to this caller alone. */
  claim(limit: number, now: Date, tickStart: Date): Promise<MessageRow[]>;
  /** Marks sent, updates the guest counters and the send log, together. */
  markSent(m: MessageRow, messageId: string, at: Date): Promise<void>;
  setMessage(id: string, patch: { state: MessageRow["state"]; attempts?: number; error?: string | null }): Promise<void>;
  stuckSending(before: Date): Promise<MessageRow[]>;
  hasOpenOutbound(eventId: string): Promise<boolean>;
  retryFailed(eventId: string): Promise<number>;
  outboundByMessageIds(ids: string[]): Promise<MessageRow | null>;
  messages(eventId: string): Promise<MessageRow[]>;
  unmatched(limit: number): Promise<MessageRow[]>;
  sentSince(since: Date): Promise<number>;
  sentForEvent(eventId: string): Promise<number>;

  /** Returns null when this email was already saved. */
  saveInbound(m: NewInbound): Promise<MessageRow | null>;
  inboundKnown(messageIds: string[]): Promise<Set<string>>;
  receivedSince(since: Date): Promise<number>;
  pendingReplies(): Promise<MessageRow[]>;
  classifications(eventId: string): Promise<ClassificationRow[]>;

  audit(a: { eventId: string | null; guestId: string | null; change: string; reason: string; at: Date }): Promise<void>;
  auditLog(eventId: string): Promise<AuditRow[]>;

  /** Counts an attempt and says whether it is allowed. */
  rateLimit(key: string, limit: number, windowMs: number, now: Date): Promise<boolean>;
  getState(key: string): Promise<Date | null>;
  setState(key: string, at: Date): Promise<void>;
}
