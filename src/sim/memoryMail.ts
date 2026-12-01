import { randomUUID } from "node:crypto";
import type { Inbox, InboundEmail, Mailer, OutgoingEmail } from "@/mail/types";
import type { Clock } from "@/domain/clock";

export interface SentEmail extends OutgoingEmail { at: Date }

/** An in-memory mailbox. Cannot reach SMTP or IMAP: it imports neither. */
export class MemoryMail implements Mailer, Inbox {
  readonly sent: SentEmail[] = [];
  private unseen: InboundEmail[] = [];
  /** Tests set this to make the next sends or polls fail. */
  failSend: ((m: OutgoingEmail) => Error | null) | null = null;
  failPoll: (() => Error | null) | null = null;
  /** Set by tests that play a provider which reports bounces. */
  failures?: (since: Date) => Promise<import("@/mail/types").DeliveryFailure[]>;
  constructor(private clock: Clock) {}

  async send(mail: OutgoingEmail) {
    const err = this.failSend?.(mail);
    if (err) throw err;
    this.sent.push({ ...mail, at: this.clock.now() });
    return { messageId: mail.messageId };
  }
  async fetchUnseen(limit: number, _isKnown?: unknown) {
    const err = this.failPoll?.();
    if (err) throw err;
    return this.unseen.slice(0, limit);
  }
  async markSeen(uids: string[]) { this.unseen = this.unseen.filter((m) => !uids.includes(m.uid)); }
  async wasSent(messageId: string) { return this.sent.some((m) => m.messageId === messageId); }

  deliver(m: Partial<InboundEmail> & { from: string; text: string }): InboundEmail {
    const id = randomUUID();
    const full: InboundEmail = { uid: id, messageId: `<${id}@guest>`, recipients: [], subject: "Re:", inReplyTo: null, references: [], headers: {}, receivedAt: this.clock.now(), ...m };
    this.unseen.push(full);
    return full;
  }
}
