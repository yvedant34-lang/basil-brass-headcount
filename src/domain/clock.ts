export interface Clock { now(): Date }
export const systemClock: Clock = { now: () => new Date() };
export class VirtualClock implements Clock {
  constructor(private t: Date) {}
  now() { return new Date(this.t); }
  advanceMinutes(m: number) { this.t = new Date(this.t.getTime() + m * 60_000); }
}
export const addMinutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
