import "server-only";
import { timezone } from "./env";
const f = (o: Intl.DateTimeFormatOptions) => (d: Date | null) => (d ? new Intl.DateTimeFormat("en-IN", { timeZone: timezone(), ...o }).format(d) : "");
export const clockTime = f({ hour: "2-digit", minute: "2-digit", hour12: false });
export const dayTime = f({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
