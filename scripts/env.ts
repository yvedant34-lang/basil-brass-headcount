import { existsSync, readFileSync } from "node:fs";
/** Loads .env.local for the command line scripts. Never prints it. */
if (existsSync(".env.local")) for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!;
}
