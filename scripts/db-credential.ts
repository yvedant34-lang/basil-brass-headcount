/** Makes a database password, keeps it in .env.local, and prints only the SCRAM verifier Postgres stores. */
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, readFileSync } from "node:fs";

const [ref, host] = process.argv.slice(2);
if (!ref || !host) { console.error("Usage: tsx scripts/db-credential.ts <project ref> <pooler host>"); process.exit(1); }
if (existsSync(".env.local") && /^DATABASE_URL=/m.test(readFileSync(".env.local", "utf8"))) { console.error("DATABASE_URL is already in .env.local"); process.exit(1); }

const password = randomBytes(30).toString("base64url");
const salt = randomBytes(16);
const salted = pbkdf2Sync(password, salt, 4096, 32, "sha256");
const hmac = (k: Buffer, s: string) => createHmac("sha256", k).update(s).digest();
const stored = createHash("sha256").update(hmac(salted, "Client Key")).digest("base64");
appendFileSync(".env.local", `DATABASE_URL=postgresql://basil_app.${ref}:${password}@${host}:6543/postgres\n`);
chmodSync(".env.local", 0o600);
console.log(`SCRAM-SHA-256$4096:${salt.toString("base64")}$${stored}:${hmac(salted, "Server Key").toString("base64")}`);
