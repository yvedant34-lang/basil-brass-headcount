import "server-only";
import { systemClock } from "@/domain/clock";
import { getDb } from "@/db/client";
import { PgStore } from "@/db/pgStore";
import type { Deps } from "@/engine/deps";
import type { Store } from "@/engine/store";
import { ProviderUnavailable, type Classifier } from "@/llm/classify";
import { makeProviderClassifier } from "@/llm/providers";
import { gmailInbox, gmailMailer } from "@/mail/gmail";
import { demoWorld } from "@/sim/demo";
import { isTestSender, mailboxOf, resendInbox, resendMailer } from "@/mail/resend";
import { dailySendLimit, env, gmailConfig, llmConfig, mailProvider, missingEnv, resendConfig } from "./env";

/** `npm run dev:demo`: in-memory store and mailbox, for development and the browser tests. The build removes it from production. */
const demo = () => (process.env.NODE_ENV === "development" && process.env.DESK_MODE === "demo" ? demoWorld() : null);

export const liveStore = (): Store => demo()?.store ?? new PgStore(getDb(env("DATABASE_URL")).db);

/** Without a model key, replies wait. They are never guessed at. */
function liveClassifier(): Classifier {
  if (missingEnv(["LLM_PROVIDER", "LLM_API_KEY", "LLM_MODEL"]).length) return async () => { throw new ProviderUnavailable("the reply reader is not configured"); };
  return makeProviderClassifier(llmConfig());
}

export function liveDeps(): Deps {
  const started = Date.now();
  const d = demo();
  if (d) return { store: d.store, mailer: d.mail, inbox: d.mail, classify: d.classify, clock: systemClock, mailboxUser: "desk@example.test", dailySendLimit: dailySendLimit(), elapsed: () => Date.now() - started };
  const common = { store: liveStore(), classify: liveClassifier(), clock: systemClock, dailySendLimit: dailySendLimit(), elapsed: () => Date.now() - started };
  if (mailProvider() === "gmail") {
    const gmail = gmailConfig();
    return { ...common, mailer: gmailMailer(gmail), inbox: gmailInbox(gmail), mailboxUser: gmail.user };
  }
  const resend = resendConfig();
  // Resend counts received emails against the same daily limit.
  return { ...common, mailer: resendMailer(resend), inbox: resendInbox(resend), mailboxUser: mailboxOf(resend), receivedCounts: true, testSender: isTestSender(resend.from) };
}
