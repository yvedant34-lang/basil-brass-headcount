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
  /** Real elapsed milliseconds, so a tick can stop itself. */
  elapsed(): number;
}
