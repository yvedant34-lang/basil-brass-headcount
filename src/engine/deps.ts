import type { Clock } from "@/domain/clock";
import type { Classifier } from "@/llm/classify";
import type { Inbox, Mailer } from "@/mail/types";
import type { Store } from "./store";

export interface Deps {
  store: Store;
  mailer: Mailer;
  inbox: Inbox;
  classify: Classifier;
  clock: Clock;
  /** The system's own mailbox address. */
  mailboxUser: string;
  dailySendLimit: number;
  /** Some providers count received emails against the same daily limit. */
  receivedCounts?: boolean;
  /** The sender can reach one inbox only (Resend's test sender). */
  testSender?: boolean;
  /** Real elapsed milliseconds, so a tick can stop itself. */
  elapsed(): number;
}
