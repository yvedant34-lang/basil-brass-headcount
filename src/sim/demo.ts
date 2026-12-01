import { systemClock } from "@/domain/clock";
import { MemoryStore } from "@/engine/memoryStore";
import { makeClassifier, type Classifier } from "@/llm/classify";
import { RECORDED } from "./fixtures";
import { MemoryMail } from "./memoryMail";
import { SCENARIOS } from "./scenarios";
import { simulate } from "./simulate";

interface World { store: MemoryStore; mail: MemoryMail; classify: Classifier; ready: Promise<unknown> }
const holder = globalThis as { __bbDemo?: World };

/** One closed event and one still open, so the dashboard has something to show. Development only. */
export function demoWorld(): World {
  if (holder.__bbDemo) return holder.__bbDemo;
  const store = new MemoryStore();
  const ago = (m: number) => new Date(Date.now() - m * 60_000);
  const ready = simulate(SCENARIOS[0]!, { store, start: ago(120) }).then(() => simulate(SCENARIOS[1]!, { store, start: ago(41), stopAt: 40 }));
  return (holder.__bbDemo = { store, mail: new MemoryMail(systemClock), classify: makeClassifier(async (t) => JSON.stringify(RECORDED[t] ?? null)), ready });
}
