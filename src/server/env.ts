import "server-only";
import { bareAddress } from "@/mail/text";

const KEYS = ["DATABASE_URL", "RESEND_API_KEY", "RESEND_FROM", "RESEND_INBOUND_DOMAIN", "GMAIL_USER", "GMAIL_APP_PASSWORD", "LLM_PROVIDER", "LLM_API_KEY", "LLM_MODEL", "CRON_SECRET", "UPLOAD_PASSCODE"] as const;
export type EnvKey = (typeof KEYS)[number];
export const mailProvider = (): "resend" | "gmail" => (process.env.MAIL_PROVIDER?.trim() === "gmail" ? "gmail" : "resend");
export const MAIL_KEYS = (): EnvKey[] => (mailProvider() === "gmail" ? ["GMAIL_USER", "GMAIL_APP_PASSWORD"] : ["RESEND_API_KEY", "RESEND_FROM", "RESEND_INBOUND_DOMAIN"]);
export const env = (k: EnvKey): string => (process.env[k] ?? "").trim();
export const missingEnv = (keys: readonly EnvKey[]): EnvKey[] => keys.filter((k) => !env(k));
export const dailySendLimit = () => { const n = Number(process.env.DAILY_SEND_LIMIT); return Number.isInteger(n) && n > 0 ? n : mailProvider() === "gmail" ? 500 : 100; };
export const timezone = () => process.env.APP_TIMEZONE || "Asia/Kolkata";
export const llmConfig = () => ({ provider: env("LLM_PROVIDER"), apiKey: env("LLM_API_KEY"), model: env("LLM_MODEL") });
export const resendConfig = () => ({ apiKey: env("RESEND_API_KEY"), from: `Team Basil & Brass <${bareAddress(env("RESEND_FROM"))}>`, inboundDomain: env("RESEND_INBOUND_DOMAIN").replace(/^.*@/, "") });
export const gmailConfig = () => ({ user: env("GMAIL_USER"), appPassword: env("GMAIL_APP_PASSWORD").replace(/\s+/g, "") });
