export interface OutgoingEmail { to: string; subject: string; text: string; replyTo?: string; messageId: string; inReplyTo?: string }
export interface InboundEmail {
  uid: string;
  messageId: string;
  from: string;
  recipients: string[];
  subject: string;
  text: string;
  inReplyTo: string | null;
  references: string[];
  headers: Record<string, string>;
  receivedAt: Date;
}
export interface Mailer {
  /** Throws MailProviderDown when the provider itself is unavailable, MailRejected when it refused this recipient. */
  send(mail: OutgoingEmail): Promise<{ messageId: string }>;
}
export interface DeliveryFailure { messageIds: string[]; reason: string }
export interface Inbox {
  /** isKnown says which Message-IDs are already saved, for providers that have no read flag. */
  fetchUnseen(limit: number, isKnown: (messageIds: string[]) => Promise<Set<string>>): Promise<InboundEmail[]>;
  markSeen(uids: string[]): Promise<void>;
  /** Was this message actually handed over before a crash? Looks in Sent. */
  wasSent(messageId: string): Promise<boolean>;
  /** Emails we sent since then that did not arrive, where the provider reports it instead of mailing a bounce. */
  failures?(since: Date): Promise<DeliveryFailure[]>;
}
/** Nothing is wrong with the message. Try everything again on the next tick. */
export class MailProviderDown extends Error {}
/** The connection broke after the message was handed over. It may or may not have left, so it must not be blindly retried. */
export class MailUncertain extends Error {}
/** The provider refused this recipient for good. */
export class MailRejected extends Error {}
