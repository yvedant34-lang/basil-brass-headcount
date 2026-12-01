import type { InboundEmail } from "./types";

export function isBounce(m: InboundEmail): boolean {
  const from = m.from.toLowerCase();
  const daemon = /^(mailer-daemon|postmaster)@/.test(from);
  const report = /multipart\/report/i.test(m.headers["content-type"] ?? "") && /delivery-status/i.test(m.headers["content-type"] ?? "");
  if (!daemon && !report) return false;
  const delayed = /\(delay\)|delayed|will (keep )?(re)?try/i.test(m.subject) || /^action:\s*delayed/im.test(m.text);
  return !delayed && (/fail|undeliver|returned|delivery status|not delivered|rejected/i.test(m.subject) || /^action:\s*failed/im.test(m.text) || "x-failed-recipients" in m.headers);
}

export function isAutoReply(m: InboundEmail): boolean {
  const h = m.headers;
  if (h["auto-submitted"] && !/^no\b/i.test(h["auto-submitted"])) return true;
  if ("x-autoreply" in h || "x-autorespond" in h || "x-auto-response-suppress" in h && /^(auto|out of office)/i.test(m.subject)) return true;
  if (/^(auto_reply|bulk|junk|list)$/i.test((h["precedence"] ?? "").trim())) return true;
  if (/^(mailer-daemon|postmaster)@/i.test(m.from)) return true;
  return /^\s*(automatic reply|auto(matic)?[- ]?(reply|response)|out of (the )?office|ooo\b|on (annual )?leave\b|vacation (reply|response))/i.test(m.subject);
}

/** Every address and message id a bounce might be about. */
export function bounceClues(m: InboundEmail): { addresses: string[]; messageIds: string[] } {
  const addresses = [m.headers["x-failed-recipients"] ?? "", ...[...m.text.matchAll(/^(?:final|original)-recipient:\s*[^;]*;\s*(\S+)/gim)].map((x) => x[1]!)]
    .flatMap((s) => s.split(",")).map((s) => s.trim().replace(/[<>]/g, "").toLowerCase()).filter(Boolean);
  const messageIds = [m.inReplyTo, ...m.references, ...[...m.text.matchAll(/^message-id:\s*(<[^>]+>)/gim)].map((x) => x[1]!)].filter((x): x is string => !!x);
  return { addresses: [...new Set(addresses)], messageIds: [...new Set(messageIds)] };
}
