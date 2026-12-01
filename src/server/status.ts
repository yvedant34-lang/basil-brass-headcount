import "server-only";
import { addMinutes } from "@/domain/clock";
import type { EventRow } from "@/domain/types";
import { liveStore } from "./deps";
import { dailySendLimit, MAIL_KEYS, missingEnv } from "./env";

export interface DeskStatus { state: "Operational" | "Delayed" | "Not configured" | "Unavailable"; used: number; limit: number; active: number; closed: number; held: number }

/** What the status strip shows. Never throws: a page should still load when the database does not. */
export async function deskStatus(events?: EventRow[]): Promise<DeskStatus> {
  const limit = dailySendLimit();
  const none = { used: 0, limit, active: 0, closed: 0, held: 0 };
  if (missingEnv(["DATABASE_URL", ...MAIL_KEYS(), "LLM_API_KEY", "CRON_SECRET"]).filter((k) => process.env.DESK_MODE !== "demo" || k !== "LLM_API_KEY").length) return { state: "Not configured", ...none };
  try {
    const store = liveStore();
    const now = new Date();
    const since = addMinutes(now, -1440);
    const [list, sent, received, tick] = await Promise.all([events ?? store.listEvents(), store.sentSince(since), store.receivedSince(since), store.getState("last_tick")]);
    const shown = list.filter((e) => e.status !== "rejected" && !e.archivedAt);
    const fresh = process.env.DESK_MODE === "demo" || (!!tick && now.getTime() - tick.getTime() < 300_000);
    return { state: fresh ? "Operational" : "Delayed", used: sent + received, limit, active: shown.filter((e) => e.status === "running" || e.status === "closing").length, closed: shown.filter((e) => e.status === "closed").length, held: shown.filter((e) => e.holdReason).length };
  } catch { return { state: "Unavailable", ...none }; }
}
