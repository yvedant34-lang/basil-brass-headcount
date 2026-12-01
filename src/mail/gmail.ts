import { ImapFlow } from "imapflow";
import { simpleParser, type AddressObject } from "mailparser";
import nodemailer from "nodemailer";
import { MailProviderDown, MailRejected, MailUncertain, type Inbox, type InboundEmail, type Mailer } from "./types";

export interface GmailConfig { user: string; appPassword: string }

export function makeTransport({ user, appPassword }: GmailConfig) {
  return nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass: appPassword },
    pool: true, maxConnections: 3, connectionTimeout: 8_000, greetingTimeout: 8_000, socketTimeout: 12_000,
  });
}

/** Sort a Nodemailer error into: this address is bad, the provider is down, or we cannot know. */
export function sortSmtpError(e: unknown): Error {
  const err = e as { code?: string; command?: string; responseCode?: number; response?: string; message?: string };
  const text = `${err.code ?? ""} ${err.responseCode ?? ""} ${(err.response ?? err.message ?? "").slice(0, 160)}`.trim();
  const quota = /5\.4\.5|daily (user )?sending|rate limit|too many/i.test(text);
  if (err.code === "EAUTH" || quota || [421, 450, 451, 452, 454].includes(err.responseCode ?? 0)) return new MailProviderDown(text);
  if (err.responseCode && err.responseCode >= 500 && /^(RCPT|MAIL|DATA)/.test(err.command ?? "") && /5\.1\.|5\.2\.1|no such user|does not exist|unknown user|address/i.test(text)) return new MailRejected(text);
  if (err.responseCode && err.responseCode >= 500) return new Error(text);
  // These can only happen before a message is handed over.
  if (["EDNS", "ENOTFOUND", "ECONNREFUSED", "ETLS"].includes(err.code ?? "") || /connection timeout|greeting never received|ECONNREFUSED|ENOTFOUND|certificate/i.test(err.message ?? "")) return new MailProviderDown(text);
  // Nodemailer reports every other socket failure the same way whether or not the body had gone, so the outcome is unknown.
  if (["ETIMEDOUT", "ESOCKET", "ECONNECTION", "ECONNRESET", "EPROTOCOL"].includes(err.code ?? "")) return new MailUncertain(text);
  return new Error(text || "send failed");
}

export function gmailMailer(config: GmailConfig): Mailer {
  const transport = makeTransport(config);
  return {
    async send(mail) {
      try {
        const info = await transport.sendMail({
          from: { name: "Team Basil & Brass", address: config.user }, to: mail.to, subject: mail.subject, text: mail.text,
          messageId: mail.messageId, replyTo: mail.replyTo, disableFileAccess: true, disableUrlAccess: true,
        });
        return { messageId: info.messageId };
      } catch (e) { throw sortSmtpError(e); }
    },
  };
}

const list = (a: AddressObject | AddressObject[] | undefined) => (a ? [a].flat() : []).flatMap((x) => x.value).flatMap((v) => [v, ...(v.group ?? [])]).map((v) => v.address ?? "").filter(Boolean);

export async function parseInbound(uid: string, source: Buffer, internalDate: Date): Promise<InboundEmail> {
  const p = await simpleParser(source, { skipImageLinks: true });
  const headers: Record<string, string> = {};
  for (const l of p.headerLines) headers[l.key] = l.line.slice(l.line.indexOf(":") + 1).replace(/\r?\n\s+/g, " ").trim();
  const delivered = ["delivered-to", "x-original-to", "x-forwarded-to"].map((h) => headers[h]).filter((x): x is string => !!x);
  const report = p.attachments.filter((a) => /^(message|text)\//.test(a.contentType)).map((a) => a.content.toString("utf8")).join("\n");
  const html = p.html ? p.html.replace(/<(br|\/p|\/div)[^>]*>/gi, "\n").replace(/<[^>]+>/g, "") : "";
  const isReport = /multipart\/report/i.test(headers["content-type"] ?? "");
  return {
    uid, messageId: p.messageId ?? `<no-id-${uid}-${internalDate.getTime()}>`, from: list(p.from)[0] ?? "", recipients: [...list(p.to), ...list(p.cc), ...delivered],
    subject: p.subject ?? "", text: (p.text?.trim() ? p.text : html) + (isReport ? `\n${report}` : ""), inReplyTo: p.inReplyTo ?? null,
    references: p.references ? [p.references].flat() : [], headers, receivedAt: internalDate,
  };
}

async function withImap<T>({ user, appPassword }: GmailConfig, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
  const client = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user, pass: appPassword }, logger: false, connectionTimeout: 8_000, greetingTimeout: 8_000, socketTimeout: 15_000 });
  // An unhandled "error" event would take the whole function down.
  client.on("error", () => {});
  await client.connect();
  try { return await fn(client); } finally { await client.logout().catch(() => client.close()); }
}

export function gmailInbox(config: GmailConfig): Inbox {
  return {
    fetchUnseen: (limit) => withImap(config, async (c) => {
      const lock = await c.getMailboxLock("INBOX");
      try {
        const uids = (await c.search({ seen: false }, { uid: true })) || [];
        const out: InboundEmail[] = [];
        for (const uid of uids.slice(0, limit)) {
          // Without the Seen flag being touched: ImapFlow fetches with BODY.PEEK.
          const m = await c.fetchOne(String(uid), { source: { maxLength: 400_000 }, internalDate: true, uid: true }, { uid: true });
          if (m && m.source) out.push(await parseInbound(String(uid), m.source, new Date(m.internalDate ?? Date.now())));
        }
        return out;
      } finally { lock.release(); }
    }),
    markSeen: (uids) => withImap(config, async (c) => {
      const lock = await c.getMailboxLock("INBOX");
      try { await c.messageFlagsAdd(uids.join(","), ["\\Seen"], { uid: true }); } finally { lock.release(); }
    }),
    wasSent: (messageId) => withImap(config, async (c) => {
      const sent = (await c.list()).find((b) => b.specialUse === "\\Sent");
      if (!sent) throw new Error("no Sent folder");
      const lock = await c.getMailboxLock(sent.path);
      try { return ((await c.search({ header: { "message-id": messageId } }, { uid: true })) || []).length > 0; } finally { lock.release(); }
    }),
  };
}

export const checkSmtp = (c: GmailConfig) => makeTransport({ ...c }).verify();
export const checkImap = (c: GmailConfig) => withImap(c, async (x) => { await x.noop(); });
