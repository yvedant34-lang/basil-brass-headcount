import { MailProviderDown, MailRejected, MailUncertain, type DeliveryFailure, type Inbox, type InboundEmail, type Mailer } from "./types";
import { bareAddress, htmlToText } from "./text";

export interface ResendConfig { apiKey: string; from: string; inboundDomain: string }
const API = "https://api.resend.com";
/** The team-wide limit is 10 requests a second. This stays under half of it. */
const SPACING_MS = 220;
const TIMEOUT_MS = 10_000;

/** The system's mailbox. Every guest gets mailboxOf + their token. */
export const mailboxOf = (c: ResendConfig) => `rsvp@${c.inboundDomain.toLowerCase()}`;
export const isTestSender = (from: string) => /@resend\.dev$/i.test(bareAddress(from));

export class ResendError extends Error {
  constructor(readonly status: number, readonly errorName: string, message: string) { super(`${status} ${errorName}: ${message}`); }
}

let gate: Promise<unknown> = Promise.resolve();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
function turn(): Promise<void> {
  const mine = gate.then(() => {});
  gate = mine.then(() => sleep(SPACING_MS));
  return mine;
}

type Fetch = typeof fetch;
export function resendClient(apiKey: string, doFetch: Fetch = fetch) {
  return async function call<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
    for (let tries = 1; ; tries++) {
      await turn();
      const res = await doFetch(API + path, {
        method: init.method ?? "GET", signal: AbortSignal.timeout(TIMEOUT_MS), body: init.body === undefined ? undefined : JSON.stringify(init.body),
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...init.headers },
      });
      const body = (await res.json().catch(() => ({}))) as T & { name?: string; message?: string };
      if (res.ok) return body;
      const err = new ResendError(res.status, body.name ?? "unknown", (body.message ?? "").slice(0, 200));
      if (err.errorName !== "rate_limit_exceeded" || tries === 3) throw err;
      await sleep(Math.min(3, Number(res.headers.get("retry-after")) || 1) * 1000);
    }
  };
}

/** Sort a failure into: this address is bad, the provider is unavailable, or we cannot know whether it left. */
export function sortResendError(e: unknown): Error {
  if (!(e instanceof ResendError)) return new MailUncertain("no answer from the mail provider");
  if (e.status === 409) return new MailUncertain(e.message);
  if (e.status === 422) return new MailRejected(e.message);
  if (e.status === 429 || e.status === 401 || e.status >= 500) return new MailProviderDown(e.message);
  if (e.status === 403 && e.errorName !== "validation_error") return new MailProviderDown(e.message);
  return new Error(e.message);
}

export function resendMailer(c: ResendConfig, doFetch?: Fetch): Mailer {
  const call = resendClient(c.apiKey, doFetch);
  return {
    async send(mail) {
      let id: string;
      try {
        ({ id } = await call<{ id: string }>("/emails", {
          method: "POST",
          // Same key, same email: a retry after a dropped connection can never send it twice.
          headers: { "Idempotency-Key": mail.messageId.replace(/[<>]/g, "") },
          body: { from: c.from, to: [mail.to], subject: mail.subject, text: mail.text, ...(mail.replyTo ? { reply_to: mail.replyTo } : {}) },
        }));
      } catch (e) { throw sortResendError(e); }
      const sent = await call<{ message_id?: string }>(`/emails/${id}`).catch(() => null);
      return { messageId: sent?.message_id || `<${id}>` };
    },
  };
}

interface ListItem { id: string; to: string[]; from: string; created_at: string; subject: string | null; message_id?: string | null; last_event?: string }
interface Page { has_more: boolean; data: ListItem[] }
interface Received { headers: Record<string, string> | null; text: string | null; html: string | null; cc: string[] | null }
const date = (s: string) => new Date(s.includes("T") ? s : s.replace(" ", "T").replace(/\+00(:?00)?$/, "Z"));
const ids = (s: string | undefined) => (s ?? "").match(/<[^<>\s]+>/g) ?? [];
const BAD: Record<string, string> = { bounced: "the address bounced", suppressed: "the address is on the provider's suppression list", failed: "the email could not be sent", complained: "the guest marked it as spam" };

export function resendInbox(c: ResendConfig, doFetch?: Fetch): Inbox {
  const call = resendClient(c.apiKey, doFetch);
  const mine = (a: string) => { const [local = "", domain = ""] = bareAddress(a).toLowerCase().split("@"); return domain === c.inboundDomain.toLowerCase() && /^rsvp(\+|$)/.test(local); };

  async function pages(path: string, stop: (i: ListItem) => boolean): Promise<ListItem[]> {
    const out: ListItem[] = [];
    let after = "";
    for (let n = 0; n < 10; n++) {
      const p = await call<Page>(`${path}${path.includes("?") ? "&" : "?"}limit=100${after ? `&after=${after}` : ""}`);
      out.push(...p.data);
      const last = p.data.at(-1);
      if (!p.has_more || !last || stop(last)) break;
      after = last.id;
    }
    return out;
  }

  return {
    async fetchUnseen(limit, isKnown) {
      const since = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
      const all = (await pages(`/emails/receiving?start_date=${since}`, () => false)).filter((i) => i.to.some(mine));
      const mid = (i: ListItem) => i.message_id || `<${i.id}>`;
      const known = await isKnown(all.map(mid));
      const fresh = all.filter((i) => !known.has(mid(i))).sort((a, b) => date(a.created_at).getTime() - date(b.created_at).getTime()).slice(0, limit);
      const out: InboundEmail[] = [];
      for (const i of fresh) {
        let m: Received = { headers: {}, text: "", html: null, cc: [] };
        try { m = await call<Received>(`/emails/receiving/${i.id}`); } catch (e) {
          // Received over quota, so its words are gone for good. Empty text reads as unclear, which asks the guest once more.
          if (!(e instanceof ResendError && e.errorName === "email_above_quota")) throw e;
        }
        const headers = Object.fromEntries(Object.entries(m.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
        out.push({
          uid: i.id, messageId: mid(i), from: bareAddress(i.from), recipients: [...i.to, ...(m.cc ?? [])].map(bareAddress), subject: i.subject ?? "",
          text: m.text?.trim() ? m.text : htmlToText(m.html ?? ""), inReplyTo: ids(headers["in-reply-to"])[0] ?? null, references: ids(headers["references"]), headers, receivedAt: date(i.created_at),
        });
      }
      return out;
    },
    // Resend has no read flag. What has been saved is what has been seen.
    markSeen: async () => {},
    // Never needed: the idempotency key makes sending again safe.
    wasSent: async () => false,
    async failures(since) {
      const sent = await pages("/emails", (i) => date(i.created_at) < since);
      return sent.filter((i) => i.last_event && BAD[i.last_event] && date(i.created_at) >= since)
        .map((i): DeliveryFailure => ({ messageIds: [i.message_id, `<${i.id}>`].filter((x): x is string => !!x), reason: BAD[i.last_event!]! }));
    },
  };
}

interface Domain { name: string; status: string; capabilities?: { sending?: string; receiving?: string } }
async function domains(c: ResendConfig, doFetch?: Fetch) { return (await resendClient(c.apiKey, doFetch)<{ data: Domain[] }>("/domains")).data; }

/** Returns a note when it works but with a limit worth knowing. */
export async function checkResendSending(c: ResendConfig, doFetch?: Fetch): Promise<string> {
  const list = await domains(c, doFetch);
  if (isTestSender(c.from)) return "test sender: Resend delivers only to the account owner's own address";
  const name = bareAddress(c.from).split("@")[1]!.toLowerCase();
  const d = list.find((x) => x.name.toLowerCase() === name);
  if (!d) throw new ResendError(404, "domain_not_added", name);
  if (!["verified", "partially_verified", "partially_failed"].includes(d.status) || d.capabilities?.sending === "disabled") throw new ResendError(403, "domain_not_verified", name);
  return "ok";
}
export async function checkResendReceiving(c: ResendConfig, doFetch?: Fetch): Promise<string> {
  await resendClient(c.apiKey, doFetch)("/emails/receiving?limit=1");
  const name = c.inboundDomain.toLowerCase();
  if (/\.resend\.app$/.test(name)) return "ok";
  const d = (await domains(c, doFetch)).find((x) => x.name.toLowerCase() === name);
  if (d?.capabilities?.receiving !== "enabled") throw new ResendError(403, "receiving_not_enabled", name);
  return "ok";
}
