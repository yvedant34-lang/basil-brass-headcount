import "server-only";

const REQUIRED = ["DATABASE_URL", "GMAIL_USER", "GMAIL_APP_PASSWORD", "LLM_PROVIDER", "LLM_API_KEY", "LLM_MODEL", "CRON_SECRET", "UPLOAD_PASSCODE"] as const;
export type EnvKey = (typeof REQUIRED)[number];
export const env = (k: EnvKey): string => (process.env[k] ?? "").trim();
export const missingEnv = (keys: readonly EnvKey[] = REQUIRED): EnvKey[] => keys.filter((k) => !env(k));
export const dailySendLimit = () => { const n = Number(process.env.DAILY_SEND_LIMIT ?? 500); return Number.isInteger(n) && n > 0 ? n : 500; };
export const timezone = () => process.env.APP_TIMEZONE || "Asia/Kolkata";
export const llmConfig = () => ({ provider: env("LLM_PROVIDER"), apiKey: env("LLM_API_KEY"), model: env("LLM_MODEL") });
export const gmailConfig = () => ({ user: env("GMAIL_USER"), appPassword: env("GMAIL_APP_PASSWORD").replace(/\s+/g, "") });
