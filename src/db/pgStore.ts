import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { EventRow, GuestRow, MessageRow } from "@/domain/types";
import { markSentPatch, sendRank } from "@/engine/shared";
import { DuplicateEventError, type NewOutbound, type Store } from "@/engine/store";
import { appState, auditLog, classifications, events, guests, leases, messages, rateLimits, sendBudget } from "./schema";

type Db = PgDatabase<PgQueryResultHKT, Record<string, never>>;
const LIVE = ["running", "closing"] as const;

const uniqueViolation = (e: unknown): boolean => {
  for (let x = e as { code?: string; cause?: unknown } | undefined; x; x = x.cause as typeof x) if (x.code === "23505") return true;
  return false;
};
const outRow = (m: NewOutbound) => ({ ...m, direction: "out" as const, state: "queued" as const });
const rankSql = (kind: unknown) => sql`case ${kind} when 'escalation' then ${sql.raw(String(sendRank("escalation")))} when 'waitlist' then ${sql.raw(String(sendRank("waitlist")))} when 'final_headcount' then ${sql.raw(String(sendRank("final_headcount")))} else 0 end`;

export class PgStore implements Store {
  private db: Db;
  constructor(db: unknown) { this.db = db as Db; }

  async withLease<T>(name: string, ttlMs: number, now: Date, fn: () => Promise<T>): Promise<T | null> {
    const holder = randomUUID();
    const until = new Date(now.getTime() + ttlMs);
    const got = await this.db.insert(leases).values({ name, holder, until })
      .onConflictDoUpdate({ target: leases.name, set: { holder, until }, setWhere: lt(leases.until, now) }).returning({ holder: leases.holder });
    if (got[0]?.holder !== holder) return null;
    try { return await fn(); } finally { await this.db.delete(leases).where(and(eq(leases.name, name), eq(leases.holder, holder))); }
  }

  async createEvent(e: Parameters<Store["createEvent"]>[0], gs: Parameters<Store["createEvent"]>[1], firstEmails: Parameters<Store["createEvent"]>[2]): Promise<EventRow> {
    try {
      return await this.db.transaction(async (tx) => {
        const [row] = await tx.insert(events).values(e).returning();
        const saved = gs.length ? await tx.insert(guests).values(gs.map((g) => ({ ...g, eventId: row!.id }))).returning() : [];
        const first = firstEmails(row!, saved.sort((a, b) => a.position - b.position));
        if (first.length) await tx.insert(messages).values(first.map((m) => outRow({ ...m, createdAt: e.createdAt })));
        await tx.insert(auditLog).values({ eventId: row!.id, guestId: null, change: `roster ${e.status === "rejected" ? "rejected" : "accepted"}`, reason: `${gs.length} guests, capacity ${e.capacity}`, at: e.createdAt });
        return row!;
      });
    } catch (err) {
      if (uniqueViolation(err)) throw new DuplicateEventError(e.code);
      throw err;
    }
  }
  async getEvent(id: string) { return (await this.db.select().from(events).where(eq(events.id, id)))[0] ?? null; }
  async liveEvents() { return this.db.select().from(events).where(inArray(events.status, [...LIVE])).orderBy(asc(events.createdAt)); }
  async listEvents() { return this.db.select().from(events).orderBy(desc(events.createdAt)).limit(100); }
  async blockingEvent(code: string) {
    return (await this.db.select().from(events).where(and(sql`lower(${events.code}) = lower(${code})`, isNull(events.archivedAt), inArray(events.status, ["running", "closing", "closed"]))))[0] ?? null;
  }
  async setEvent(id: string, patch: Partial<EventRow>) { await this.db.update(events).set(patch).where(eq(events.id, id)); }
  async startWindow(id: string, t0: Date) {
    await this.db.update(events).set({ t0, closeAt: sql`${t0.toISOString()}::timestamptz + make_interval(mins => ${events.windowMinutes})` }).where(and(eq(events.id, id), isNull(events.t0)));
  }
  async closeEvent(id: string, now: Date, compute: Parameters<Store["closeEvent"]>[2]): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [e] = await tx.select().from(events).where(and(eq(events.id, id), eq(events.status, "running"))).for("update");
      if (!e) return false;
      const gs = await tx.select().from(guests).where(eq(guests.eventId, id)).orderBy(asc(guests.position)).for("update");
      const w = compute(e, gs);
      for (const g of w.guests) await tx.update(guests).set({ finalStatus: g.finalStatus, seats: g.seats }).where(eq(guests.id, g.id));
      if (w.messages.length) await tx.insert(messages).values(w.messages.map((m) => outRow({ ...m, createdAt: now }))).onConflictDoNothing();
      if (w.audit.length) await tx.insert(auditLog).values(w.audit.map((a) => ({ ...a, eventId: id, at: now })));
      await tx.update(events).set({ status: "closing", closedAt: now, holdReason: w.holdReason }).where(eq(events.id, id));
      return true;
    });
  }

  async guests(eventId: string) { return this.db.select().from(guests).where(eq(guests.eventId, eventId)).orderBy(asc(guests.position)); }
  async getGuest(id: string) { return (await this.db.select().from(guests).where(eq(guests.id, id)))[0] ?? null; }
  async guestByToken(token: string) { return (await this.db.select().from(guests).where(eq(guests.token, token)))[0] ?? null; }
  async liveGuestsByEmail(email: string): Promise<GuestRow[]> {
    const rows = await this.db.select({ g: guests }).from(guests).innerJoin(events, eq(events.id, guests.eventId))
      .where(and(sql`lower(${guests.email}) = lower(${email})`, inArray(events.status, [...LIVE])));
    return rows.map((r) => r.g);
  }
  async saveReply(x: Parameters<Store["saveReply"]>[0]) {
    await this.db.transaction(async (tx) => {
      const [g] = await tx.update(guests).set(x.patch).where(eq(guests.id, x.guestId)).returning({ eventId: guests.eventId });
      await tx.update(messages).set({ state: "processed" }).where(eq(messages.id, x.inboundId));
      await tx.insert(classifications).values(x.classification).onConflictDoNothing();
      await tx.insert(auditLog).values({ eventId: g!.eventId, guestId: x.guestId, ...x.audit, at: x.at });
      if (x.outbound) await tx.insert(messages).values(outRow(x.outbound)).onConflictDoNothing();
    });
  }
  async markUnreachable(id: string, reason: string, at: Date) {
    const [g] = await this.db.update(guests).set({ unreachable: true }).where(and(eq(guests.id, id), eq(guests.unreachable, false))).returning({ eventId: guests.eventId });
    if (g) await this.audit({ eventId: g.eventId, guestId: id, change: "address marked unreachable", reason, at });
  }

  async queue(m: NewOutbound) {
    return (await this.db.insert(messages).values(outRow(m)).onConflictDoNothing().returning({ id: messages.id })).length > 0;
  }
  async claim(limit: number, now: Date, tickStart: Date): Promise<MessageRow[]> {
    const rows = await this.db.transaction(async (tx) => {
      const picked = await tx.execute(sql`
        select m.id from basil.messages m
        where m.direction = 'out' and m.state = 'queued' and (m.claimed_at is null or m.claimed_at < ${tickStart.toISOString()}::timestamptz)
          and not exists (
            select 1 from basil.messages o
            where o.event_id = m.event_id and o.direction = 'out' and o.state in ('queued','sending')
              and ${rankSql(sql`o.kind`)} < ${rankSql(sql`m.kind`)})
        order by ${rankSql(sql`m.kind`)}, m.created_at
        limit ${limit} for update skip locked`);
      const list = (Array.isArray(picked) ? picked : (picked as { rows: unknown[] }).rows) as { id: string }[];
      if (!list.length) return [];
      return tx.update(messages).set({ state: "sending", claimedAt: now, attempts: sql`${messages.attempts} + 1` }).where(inArray(messages.id, list.map((r) => r.id))).returning();
    });
    return rows.sort((a, b) => sendRank(a.kind) - sendRank(b.kind) || a.createdAt.getTime() - b.createdAt.getTime());
  }
  async markSent(m: MessageRow, messageId: string, at: Date) {
    await this.db.transaction(async (tx) => {
      const [row] = await tx.update(messages).set({ state: "sent", messageId, sentAt: at, error: null }).where(and(eq(messages.id, m.id), eq(messages.state, "sending"))).returning();
      if (!row) return;
      await tx.insert(sendBudget).values({ eventId: m.eventId, sentAt: at });
      if (!m.guestId) return;
      const [g] = await tx.select().from(guests).where(eq(guests.id, m.guestId)).for("update");
      const patch = markSentPatch(g!, row.kind, at);
      if (Object.keys(patch).length) await tx.update(guests).set(patch).where(eq(guests.id, m.guestId));
    });
  }
  async setMessage(id: string, patch: { state: MessageRow["state"]; attempts?: number; error?: string | null }) { await this.db.update(messages).set(patch).where(eq(messages.id, id)); }
  async stuckSending(before: Date) { return this.db.select().from(messages).where(and(eq(messages.state, "sending"), lt(messages.claimedAt, before))); }
  async hasOpenOutbound(eventId: string) {
    return (await this.db.select({ id: messages.id }).from(messages).where(and(eq(messages.eventId, eventId), eq(messages.direction, "out"), inArray(messages.state, ["queued", "sending"]))).limit(1)).length > 0;
  }
  async retryFailed(eventId: string) {
    return (await this.db.update(messages).set({ state: "queued", attempts: 0, error: null, claimedAt: null }).where(and(eq(messages.eventId, eventId), eq(messages.direction, "out"), eq(messages.state, "failed"))).returning({ id: messages.id })).length;
  }
  async outboundByMessageIds(ids: string[]) {
    if (!ids.length) return null;
    return (await this.db.select().from(messages).where(and(eq(messages.direction, "out"), inArray(messages.messageId, ids))).limit(1))[0] ?? null;
  }
  async messages(eventId: string) { return this.db.select().from(messages).where(eq(messages.eventId, eventId)).orderBy(asc(messages.createdAt)); }
  async unmatched(limit: number) { return this.db.select().from(messages).where(eq(messages.kind, "unmatched")).orderBy(desc(messages.createdAt)).limit(limit); }
  async sentSince(since: Date) { return (await this.db.select({ n: count() }).from(sendBudget).where(gte(sendBudget.sentAt, since)))[0]!.n; }
  async sentForEvent(eventId: string) { return (await this.db.select({ n: count() }).from(sendBudget).where(eq(sendBudget.eventId, eventId)))[0]!.n; }

  async saveInbound(m: Parameters<Store["saveInbound"]>[0]) {
    const { receivedAt, note, ...rest } = m;
    return (await this.db.insert(messages).values({ ...rest, direction: "in", error: note, createdAt: receivedAt }).onConflictDoNothing().returning())[0] ?? null;
  }
  async inboundKnown(ids: string[]) {
    if (!ids.length) return new Set<string>();
    const rows = await this.db.select({ id: messages.messageId }).from(messages).where(and(eq(messages.direction, "in"), inArray(messages.messageId, ids)));
    return new Set(rows.map((r) => r.id!));
  }
  async receivedSince(since: Date) { return (await this.db.select({ n: count() }).from(messages).where(and(eq(messages.direction, "in"), gte(messages.createdAt, since))))[0]!.n; }
  async pendingReplies() { return this.db.select().from(messages).where(eq(messages.state, "pending")).orderBy(asc(messages.createdAt)); }
  async classifications(eventId: string) {
    const rows = await this.db.select().from(classifications).where(eq(classifications.eventId, eventId)).orderBy(asc(classifications.at));
    return rows.map((r) => ({ ...r, result: r.result ?? null }));
  }
  async audit(a: Parameters<Store["audit"]>[0]) { await this.db.insert(auditLog).values(a); }
  async auditLog(eventId: string) { return this.db.select().from(auditLog).where(eq(auditLog.eventId, eventId)).orderBy(asc(auditLog.at)); }

  async rateLimit(key: string, limit: number, windowMs: number, now: Date) {
    const resetAt = new Date(now.getTime() + windowMs);
    const iso = now.toISOString();
    const [r] = await this.db.insert(rateLimits).values({ key, count: 1, resetAt }).onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetAt} <= ${iso}::timestamptz then 1 else ${rateLimits.count} + 1 end`,
        resetAt: sql`case when ${rateLimits.resetAt} <= ${iso}::timestamptz then ${resetAt.toISOString()}::timestamptz else ${rateLimits.resetAt} end`,
      },
    }).returning();
    return r!.count <= limit;
  }
  async getState(key: string) { return (await this.db.select().from(appState).where(eq(appState.key, key)))[0]?.at ?? null; }
  async setState(key: string, at: Date) { await this.db.insert(appState).values({ key, at }).onConflictDoUpdate({ target: appState.key, set: { at } }); }
}
