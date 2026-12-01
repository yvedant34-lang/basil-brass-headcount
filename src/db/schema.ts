import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgSchema, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { EventStatus, FinalStatus, GuestStatus, MessageRow, Person } from "@/domain/types";
import type { ReplyResult } from "@/llm/schema";

/** Own schema, so Supabase's public REST API never exposes it. */
export const basil = pgSchema("basil");
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const id = () => uuid("id").primaryKey().defaultRandom();

export const events = basil.table("events", {
  id: id(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  capacity: integer("capacity").notNull(),
  hostEmail: text("host_email").notNull(),
  gapMinutes: integer("gap_minutes").notNull(),
  windowMinutes: integer("window_minutes").notNull(),
  t0: ts("t0"),
  closeAt: ts("close_at"),
  status: text("status").$type<EventStatus>().notNull(),
  fileHash: text("file_hash").notNull(),
  createdAt: ts("created_at").notNull(),
  closedAt: ts("closed_at"),
  archivedAt: ts("archived_at"),
  holdReason: text("hold_reason"),
}, (t) => [
  uniqueIndex("one_live_event_per_code").on(sql`lower(${t.code})`).where(sql`${t.archivedAt} is null and ${t.status} in ('running','closing','closed')`),
]);

export const guests = basil.table("guests", {
  id: id(),
  eventId: uuid("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  position: integer("position").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  vip: boolean("vip").notNull(),
  token: text("token").notNull(),
  status: text("status").$type<GuestStatus>().notNull().default("INVITED"),
  people: jsonb("people").$type<Person[]>().notNull().default([]),
  optedOut: boolean("opted_out").notNull().default(false),
  unreachable: boolean("unreachable").notNull().default(false),
  remindersSent: integer("reminders_sent").notNull().default(0),
  clarificationSent: boolean("clarification_sent").notNull().default(false),
  invitedAt: ts("invited_at"),
  lastEmailedAt: ts("last_emailed_at"),
  lastReplyAt: ts("last_reply_at"),
  attendingSince: ts("attending_since"),
  finalStatus: text("final_status").$type<FinalStatus>(),
  seats: integer("seats").notNull().default(0),
  reviewNote: text("review_note"),
}, (t) => [
  uniqueIndex("guest_code_per_event").on(t.eventId, t.code),
  uniqueIndex("guest_token").on(t.token),
  index("guest_email").on(sql`lower(${t.email})`),
]);

export const messages = basil.table("messages", {
  id: id(),
  eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
  guestId: uuid("guest_id").references(() => guests.id, { onDelete: "cascade" }),
  direction: text("direction").$type<"in" | "out">().notNull(),
  kind: text("kind").$type<MessageRow["kind"]>().notNull(),
  recipient: text("recipient").notNull(),
  sender: text("sender").notNull().default(""),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  messageId: text("message_id"),
  state: text("state").$type<MessageRow["state"]>().notNull(),
  attempts: integer("attempts").notNull().default(0),
  error: text("error"),
  createdAt: ts("created_at").notNull(),
  claimedAt: ts("claimed_at"),
  sentAt: ts("sent_at"),
}, (t) => [
  uniqueIndex("one_email_per_guest_and_kind").on(t.eventId, t.guestId, t.kind).where(sql`${t.direction} = 'out' and ${t.guestId} is not null`),
  uniqueIndex("one_host_email_per_kind").on(t.eventId, t.kind).where(sql`${t.direction} = 'out' and ${t.guestId} is null`),
  uniqueIndex("inbound_once").on(t.messageId).where(sql`${t.direction} = 'in'`),
  index("outbound_message_id").on(t.messageId),
  index("messages_by_event").on(t.eventId),
  index("open_messages").on(t.state).where(sql`${t.state} in ('queued','sending','pending')`),
]);

export const classifications = basil.table("classifications", {
  id: id(),
  messageId: uuid("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
  eventId: uuid("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  guestId: uuid("guest_id").notNull().references(() => guests.id, { onDelete: "cascade" }),
  strippedText: text("stripped_text").notNull(),
  raw: text("raw").notNull(),
  result: jsonb("result").$type<ReplyResult | null>(),
  confidence: real("confidence"),
  rule: text("rule").notNull(),
  at: ts("at").notNull(),
}, (t) => [uniqueIndex("one_classification_per_message").on(t.messageId), index("classifications_by_event").on(t.eventId)]);

export const auditLog = basil.table("audit_log", {
  id: id(),
  eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
  guestId: uuid("guest_id").references(() => guests.id, { onDelete: "cascade" }),
  change: text("change").notNull(),
  reason: text("reason").notNull(),
  at: ts("at").notNull(),
}, (t) => [index("audit_by_event").on(t.eventId)]);

/** One row per email handed to the provider. Counting the last 24 hours gives the send budget. */
export const sendBudget = basil.table("send_budget", {
  id: id(),
  eventId: uuid("event_id").references(() => events.id, { onDelete: "set null" }),
  sentAt: ts("sent_at").notNull(),
}, (t) => [index("send_budget_by_time").on(t.sentAt)]);

export const leases = basil.table("leases", { name: text("name").primaryKey(), holder: text("holder").notNull(), until: ts("until").notNull() });
export const rateLimits = basil.table("rate_limits", { key: text("key").primaryKey(), count: integer("count").notNull(), resetAt: ts("reset_at").notNull() });
export const appState = basil.table("app_state", { key: text("key").primaryKey(), at: ts("at").notNull() });
