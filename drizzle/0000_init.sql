CREATE SCHEMA "basil";
--> statement-breakpoint
CREATE TABLE "basil"."app_state" (
	"key" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "basil"."audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid,
	"guest_id" uuid,
	"change" text NOT NULL,
	"reason" text NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "basil"."classifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"guest_id" uuid NOT NULL,
	"stripped_text" text NOT NULL,
	"raw" text NOT NULL,
	"result" jsonb,
	"confidence" real,
	"rule" text NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "basil"."events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"capacity" integer NOT NULL,
	"host_email" text NOT NULL,
	"gap_minutes" integer NOT NULL,
	"window_minutes" integer NOT NULL,
	"t0" timestamp with time zone,
	"close_at" timestamp with time zone,
	"status" text NOT NULL,
	"file_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"hold_reason" text
);
--> statement-breakpoint
CREATE TABLE "basil"."guests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"code" text NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"vip" boolean NOT NULL,
	"token" text NOT NULL,
	"status" text DEFAULT 'INVITED' NOT NULL,
	"people" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"opted_out" boolean DEFAULT false NOT NULL,
	"unreachable" boolean DEFAULT false NOT NULL,
	"reminders_sent" integer DEFAULT 0 NOT NULL,
	"clarification_sent" boolean DEFAULT false NOT NULL,
	"invited_at" timestamp with time zone,
	"last_emailed_at" timestamp with time zone,
	"last_reply_at" timestamp with time zone,
	"attending_since" timestamp with time zone,
	"final_status" text,
	"seats" integer DEFAULT 0 NOT NULL,
	"review_note" text
);
--> statement-breakpoint
CREATE TABLE "basil"."leases" (
	"name" text PRIMARY KEY NOT NULL,
	"holder" text NOT NULL,
	"until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "basil"."messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid,
	"guest_id" uuid,
	"direction" text NOT NULL,
	"kind" text NOT NULL,
	"recipient" text NOT NULL,
	"sender" text DEFAULT '' NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"message_id" text,
	"state" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone NOT NULL,
	"claimed_at" timestamp with time zone,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "basil"."rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "basil"."send_budget" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid,
	"sent_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "basil"."audit_log" ADD CONSTRAINT "audit_log_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "basil"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basil"."audit_log" ADD CONSTRAINT "audit_log_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "basil"."guests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basil"."classifications" ADD CONSTRAINT "classifications_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "basil"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basil"."classifications" ADD CONSTRAINT "classifications_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "basil"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basil"."classifications" ADD CONSTRAINT "classifications_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "basil"."guests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basil"."guests" ADD CONSTRAINT "guests_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "basil"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basil"."messages" ADD CONSTRAINT "messages_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "basil"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basil"."messages" ADD CONSTRAINT "messages_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "basil"."guests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "basil"."send_budget" ADD CONSTRAINT "send_budget_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "basil"."events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_by_event" ON "basil"."audit_log" USING btree ("event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "one_classification_per_message" ON "basil"."classifications" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "classifications_by_event" ON "basil"."classifications" USING btree ("event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "one_live_event_per_code" ON "basil"."events" USING btree (lower("code")) WHERE "basil"."events"."archived_at" is null and "basil"."events"."status" in ('running','closing','closed');--> statement-breakpoint
CREATE UNIQUE INDEX "guest_code_per_event" ON "basil"."guests" USING btree ("event_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "guest_token" ON "basil"."guests" USING btree ("token");--> statement-breakpoint
CREATE INDEX "guest_email" ON "basil"."guests" USING btree (lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX "one_email_per_guest_and_kind" ON "basil"."messages" USING btree ("event_id","guest_id","kind") WHERE "basil"."messages"."direction" = 'out' and "basil"."messages"."guest_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "one_host_email_per_kind" ON "basil"."messages" USING btree ("event_id","kind") WHERE "basil"."messages"."direction" = 'out' and "basil"."messages"."guest_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "inbound_once" ON "basil"."messages" USING btree ("message_id") WHERE "basil"."messages"."direction" = 'in';--> statement-breakpoint
CREATE INDEX "outbound_message_id" ON "basil"."messages" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "messages_by_event" ON "basil"."messages" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "open_messages" ON "basil"."messages" USING btree ("state") WHERE "basil"."messages"."state" in ('queued','sending','pending');--> statement-breakpoint
CREATE INDEX "send_budget_by_time" ON "basil"."send_budget" USING btree ("sent_at");