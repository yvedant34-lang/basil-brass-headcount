import { randomUUID } from "node:crypto";
import { normEmail } from "@/mail/address";
import type { AuditRow, EventRow, GuestRow, MessageRow } from "@/domain/types";
import { DuplicateEventError, type ClassificationRow, type Store } from "./store";
import { markSentPatch, newGuestDefaults, sendRank } from "./shared";

/** In-memory store for the simulator and unit tests. Same contract as Postgres. */
export class MemoryStore implements Store {
  private ev = new Map<string, EventRow>();
  private gu = new Map<string, GuestRow>();
  private ms: MessageRow[] = [];
  private cl: ClassificationRow[] = [];
  private au: AuditRow[] = [];
  private sends: { eventId: string; at: Date }[] = [];
  private leases = new Map<string, number>();
  private rates = new Map<string, number[]>();
  private state = new Map<string, Date>();

  async withLease<T>(name: string, ttlMs: number, now: Date, fn: () => Promise<T>) {
    if ((this.leases.get(name) ?? 0) > now.getTime()) return null;
    this.leases.set(name, now.getTime() + ttlMs);
    try { return await fn(); } finally { this.leases.delete(name); }
  }
  async createEvent(e: Parameters<Store["createEvent"]>[0], guests: Parameters<Store["createEvent"]>[1], firstEmails: Parameters<Store["createEvent"]>[2]) {
    if (e.status === "running" && (await this.blockingEvent(e.code))) throw new DuplicateEventError(e.code);
    const row: EventRow = { ...e, id: randomUUID(), t0: null, closeAt: null, closedAt: null, archivedAt: null, holdReason: null };
    this.ev.set(row.id, row);
    for (const g of guests) { const id = randomUUID(); this.gu.set(id, { ...g, ...newGuestDefaults(), id, eventId: row.id }); }
    for (const m of firstEmails(row, await this.guests(row.id))) await this.queue({ ...m, createdAt: e.createdAt });
    await this.audit({ eventId: row.id, guestId: null, change: `roster ${e.status === "rejected" ? "rejected" : "accepted"}`, reason: `${guests.length} guests, capacity ${e.capacity}`, at: e.createdAt });
    return { ...row };
  }
  async getEvent(id: string) { const e = this.ev.get(id); return e ? { ...e } : null; }
  async liveEvents() { return [...this.ev.values()].filter((e) => e.status === "running" || e.status === "closing").map((e) => ({ ...e })); }
  async listEvents() { return [...this.ev.values()].map((e) => ({ ...e })).reverse(); }
  async blockingEvent(code: string) {
    return [...this.ev.values()].find((e) => e.code.toLowerCase() === code.toLowerCase() && !e.archivedAt && ["running", "closing", "closed"].includes(e.status)) ?? null;
  }
  async setEvent(id: string, patch: Partial<EventRow>) { Object.assign(this.ev.get(id)!, patch); }
  async startWindow(id: string, t0: Date) {
    const e = this.ev.get(id)!;
    if (!e.t0) { e.t0 = t0; e.closeAt = new Date(t0.getTime() + e.windowMinutes * 60_000); }
  }
  async closeEvent(id: string, now: Date, compute: Parameters<Store["closeEvent"]>[2]) {
    const e = this.ev.get(id);
    if (!e || e.status !== "running") return false;
    e.status = "closing";
    const w = compute({ ...e, status: "running" }, await this.guests(id));
    for (const g of w.guests) Object.assign(this.gu.get(g.id)!, { finalStatus: g.finalStatus, seats: g.seats });
    for (const m of w.messages) await this.queue({ ...m, createdAt: now });
    for (const a of w.audit) await this.audit({ eventId: id, ...a, at: now });
    Object.assign(e, { status: "closing", closedAt: now, holdReason: w.holdReason });
    return true;
  }
  async guests(eventId: string) { return [...this.gu.values()].filter((g) => g.eventId === eventId).sort((a, b) => a.position - b.position).map((g) => ({ ...g })); }
  async getGuest(id: string) { const g = this.gu.get(id); return g ? { ...g } : null; }
  async guestByToken(token: string) { const g = [...this.gu.values()].find((x) => x.token === token); return g ? { ...g } : null; }
  async liveGuestsByEmail(email: string) {
    return [...this.gu.values()].filter((g) => normEmail(g.email) === normEmail(email) && ["running", "closing"].includes(this.ev.get(g.eventId)!.status)).map((g) => ({ ...g }));
  }
  async saveReply(x: Parameters<Store["saveReply"]>[0]) {
    const g = this.gu.get(x.guestId)!;
    Object.assign(g, x.patch);
    this.ms.find((m) => m.id === x.inboundId)!.state = "processed";
    this.cl.push({ ...x.classification, id: randomUUID() });
    await this.audit({ eventId: g.eventId, guestId: g.id, ...x.audit, at: x.at });
    if (x.outbound) await this.queue(x.outbound);
  }
  async markUnreachable(id: string, reason: string, at: Date) {
    const g = this.gu.get(id)!;
    if (g.unreachable) return;
    g.unreachable = true;
    await this.audit({ eventId: g.eventId, guestId: id, change: "address marked unreachable", reason, at });
  }
  async queue(m: Parameters<Store["queue"]>[0]) {
    const dup = this.ms.some((x) => x.direction === "out" && x.eventId === m.eventId && x.kind === m.kind && x.guestId === m.guestId);
    if (dup) return false;
    this.ms.push({ ...m, id: randomUUID(), direction: "out", sender: "", messageId: null, state: "queued", attempts: 0, error: null, claimedAt: null, sentAt: null });
    return true;
  }
  async claim(limit: number, now: Date, tickStart: Date) {
    const open = this.ms.filter((m) => m.direction === "out" && m.state === "queued");
    const ready = open.filter((m) => !(m.claimedAt && m.claimedAt >= tickStart) && !this.ms.some((o) => o.direction === "out" && o.eventId === m.eventId && (o.state === "queued" || o.state === "sending") && sendRank(o.kind) < sendRank(m.kind)));
    const taken = ready.sort((a, b) => sendRank(a.kind) - sendRank(b.kind) || a.createdAt.getTime() - b.createdAt.getTime()).slice(0, limit);
    for (const m of taken) { m.state = "sending"; m.claimedAt = now; m.attempts += 1; }
    return taken.map((m) => ({ ...m }));
  }
  async markSent(m: MessageRow, messageId: string, at: Date) {
    const row = this.ms.find((x) => x.id === m.id)!;
    Object.assign(row, { state: "sent", messageId, sentAt: at, error: null });
    this.sends.push({ eventId: m.eventId!, at });
    if (m.guestId) { const g = this.gu.get(m.guestId)!; Object.assign(g, markSentPatch(g, row.kind, at)); }
  }
  async setMessage(id: string, patch: Partial<MessageRow>) { Object.assign(this.ms.find((m) => m.id === id)!, patch); }
  async stuckSending(before: Date) { return this.ms.filter((m) => m.state === "sending" && m.claimedAt! < before).map((m) => ({ ...m })); }
  async hasOpenOutbound(eventId: string) { return this.ms.some((m) => m.eventId === eventId && m.direction === "out" && (m.state === "queued" || m.state === "sending")); }
  async retryFailed(eventId: string) {
    const failed = this.ms.filter((m) => m.eventId === eventId && m.state === "failed");
    for (const m of failed) Object.assign(m, { state: "queued", attempts: 0, error: null, claimedAt: null });
    return failed.length;
  }
  async outboundByMessageIds(ids: string[]) { return this.ms.find((m) => m.direction === "out" && m.messageId && ids.includes(m.messageId)) ?? null; }
  async messages(eventId: string) { return this.ms.filter((m) => m.eventId === eventId).map((m) => ({ ...m })); }
  async unmatched(limit: number) { return this.ms.filter((m) => m.kind === "unmatched").slice(-limit); }
  async sentSince(since: Date) { return this.sends.filter((s) => s.at >= since).length; }
  async sentForEvent(eventId: string) { return this.sends.filter((s) => s.eventId === eventId).length; }
  async saveInbound(m: Parameters<Store["saveInbound"]>[0]) {
    if (this.ms.some((x) => x.direction === "in" && x.messageId === m.messageId)) return null;
    const { receivedAt, note, ...rest } = m;
    const row: MessageRow = { ...rest, id: randomUUID(), direction: "in", attempts: 0, error: note, createdAt: receivedAt, claimedAt: null, sentAt: null };
    this.ms.push(row);
    return { ...row };
  }
  async inboundKnown(ids: string[]) { return new Set(this.ms.filter((m) => m.direction === "in" && m.messageId && ids.includes(m.messageId)).map((m) => m.messageId!)); }
  async receivedSince(since: Date) { return this.ms.filter((m) => m.direction === "in" && m.createdAt >= since).length; }
  async pendingReplies() { return this.ms.filter((m) => m.state === "pending").sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((m) => ({ ...m })); }
  async classifications(eventId: string) { return this.cl.filter((c) => c.eventId === eventId); }
  async audit(a: Omit<AuditRow, "id">) { this.au.push({ ...a, id: randomUUID() }); }
  async auditLog(eventId: string) { return this.au.filter((a) => a.eventId === eventId); }
  async rateLimit(key: string, limit: number, windowMs: number, now: Date) {
    const hits = (this.rates.get(key) ?? []).filter((t) => t > now.getTime() - windowMs);
    hits.push(now.getTime());
    this.rates.set(key, hits);
    return hits.length <= limit;
  }
  async getState(key: string) { return this.state.get(key) ?? null; }
  async setState(key: string, at: Date) { this.state.set(key, at); }
}
