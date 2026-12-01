import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

let cached: ReturnType<typeof open> | undefined;
function open(url: string) {
  // Supabase's transaction pooler does not support prepared statements.
  const client = postgres(url, { max: 4, prepare: false, ssl: "require", idle_timeout: 20, connect_timeout: 10 });
  return { db: drizzle({ client }), client };
}
export function getDb(url: string) { return (cached ??= open(url)); }
