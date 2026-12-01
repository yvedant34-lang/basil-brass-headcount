import { expect, it } from "vitest";
import { handleUpload } from "@/engine/upload";
import { MemoryStore } from "@/engine/memoryStore";
import { drainQueue } from "@/engine/tick";
import { HOST, MAILBOX, START, uploadDeps, xlsx } from "./helpers";
import { VirtualClock } from "@/domain/clock";
import { MemoryMail } from "@/sim/memoryMail";

const full = (store: MemoryStore) => { const clock = new VirtualClock(START); const mail = new MemoryMail(clock); return { mail, deps: { ...uploadDeps(store), clock, mailer: mail, inbox: mail, classify: async () => ({ result: null, raw: "", attempts: 1 }), elapsed: () => 0 } }; };

it("rule 11: a rejected file emails the host and sends nothing to guests", async () => {
  const store = new MemoryStore(); const { mail, deps } = full(store);
  const r = await handleUpload(deps, await xlsx({ guests: [["G006", "X", null, "No"]] }));
  expect(r).toMatchObject({ status: "rejected", hostEmailed: true });
  await drainQueue(deps, { sent: 0, problems: [] });
  expect(mail.sent.map((m) => [m.to, m.subject])).toEqual([[HOST, "[EV-01] Guest list rejected: action needed"]]);
  expect(mail.sent[0]!.text).toBe("Your guest list for EV-01 was not accepted. No emails have been sent to guests.\n\nProblems found:\n1. Guests sheet, row 2 (G006): email is missing.\n\nFix these and upload the file again.");
});
it("rule 11: a missing event ID still reaches the host, as [NO EVENT ID]", async () => {
  const store = new MemoryStore(); const { mail, deps } = full(store);
  await handleUpload(deps, await xlsx({ event: [[null, "Dinner", 60, HOST, 15, 45]] }));
  await drainQueue(deps, { sent: 0, problems: [] });
  expect(mail.sent[0]!.subject).toBe("[NO EVENT ID] Guest list rejected: action needed");
});
it("rule 11: with no host email nobody is emailed and the screen says so", async () => {
  const store = new MemoryStore(); const { mail, deps } = full(store);
  const r = await handleUpload(deps, await xlsx({ event: [["EV-01", "Dinner", 60, null, 15, 45]] }));
  expect(r).toMatchObject({ status: "rejected", hostEmailed: false });
  await drainQueue(deps, { sent: 0, problems: [] });
  expect(mail.sent).toEqual([]);
});
it("send budget preflight: a file that cannot finish is refused before anything is sent", async () => {
  const store = new MemoryStore(); const { mail, deps } = full(store);
  const guests = Array.from({ length: 120 }, (_, i) => [`G${i}`, "N", `g${i}@example.com`, "No"]);
  expect(await handleUpload(deps, await xlsx({ guests }))).toMatchObject({ status: "over_budget", needed: 601, left: 500 });
  await drainQueue(deps, { sent: 0, problems: [] });
  expect(mail.sent).toEqual([]); expect(await store.listEvents()).toEqual([]);
});
it("send budget preflight counts what running events still need", async () => {
  const store = new MemoryStore();
  const g = (p: string, n: number) => Array.from({ length: n }, (_, i) => [`${p}${i}`, "N", `${p}${i}@example.com`, "No"]);
  expect((await handleUpload(uploadDeps(store), await xlsx({ guests: g("a", 60) }))).status).toBe("accepted");
  expect(await handleUpload(uploadDeps(store), await xlsx({ guests: g("b", 60), event: [["EV-02", "D", 60, HOST, 15, 45]] }))).toMatchObject({ status: "over_budget", needed: 301, left: 199 });
});
it("an event ID that is running cannot be uploaded again, whatever its case", async () => {
  const store = new MemoryStore();
  await handleUpload(uploadDeps(store), await xlsx());
  expect(await handleUpload(uploadDeps(store), await xlsx({ event: [["ev-01", "Again", 60, HOST, 15, 45]] }))).toMatchObject({ status: "rejected", errors: [expect.stringMatching(/already running/)] });
});
it("test mode refuses a list for more than one inbox, and accepts one inbox however it is written", async () => {
  const one = [["G1", "A", "me@gmail.com", "No"], ["G2", "B", "m.e+x@gmail.com", "Yes"]];
  const ev = (host: string) => [["EV-T", "D", 9, host, 3, 15]];
  const d = () => ({ ...uploadDeps(), testSender: true });
  expect((await handleUpload(d(), await xlsx({ guests: one, event: ev("me+host@gmail.com") }))).status).toBe("accepted");
  expect(await handleUpload(d(), await xlsx({ guests: one, event: ev("other@gmail.com") }))).toMatchObject({ status: "rejected", errors: [expect.stringMatching(/test mode/)] });
  expect(await handleUpload(d(), await xlsx({ guests: [...one, ["G3", "C", "c@gmail.com", "No"]], event: ev("me@gmail.com") }))).toMatchObject({ status: "rejected" });
});
it("the system's own inbox cannot be a guest or a host", async () => {
  const own = MAILBOX.replace("@", "+x@");
  expect(await handleUpload(uploadDeps(), await xlsx({ guests: [["G1", "A", own, "No"]] }))).toMatchObject({ status: "rejected" });
  expect(await handleUpload(uploadDeps(), await xlsx({ event: [["EV-9", "D", 9, MAILBOX, 5, 9]] }))).toMatchObject({ status: "rejected", hostEmailed: false });
});
