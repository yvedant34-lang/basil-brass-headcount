import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

let cached: ReturnType<typeof open> | undefined;
function open(url: string) {
  // Supabase's transaction pooler supports neither prepared statements nor pipelining. With pipelining on,
  // a handful of simultaneous callers hang for ever (found in the live run of 1 Dec 2026; see scripts/db-check.ts).
  const client = postgres(url, { max: 4, prepare: false, max_pipeline: 1, ssl: "require", idle_timeout: 20, connect_timeout: 10 });
  return { db: drizzle({ client }), client };
}
export function getDb(url: string) { return (cached ??= open(url)); }
