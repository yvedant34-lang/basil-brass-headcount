import type { FinalStatus } from "./types";

/** How a guest who was still unclear after the one clarification is reported. Change it here only. */
export const UNRESOLVED_STATUS: FinalStatus = "DECLINED";
export const MAX_REMINDERS = 2;
export const MIN_CONFIDENCE = 0.7;
/** A larger party than this is not believed without a clarification. */
export const MAX_PLUS_ONES = 20;
export const MAX_GUESTS = 200;
export const MAX_FILE_BYTES = 1_000_000;
export const EXPECTED_WINDOW_MINUTES = 120;
export const EMAILS_PER_GUEST_WORST_CASE = 5;
/** A reply and an answer to the clarification. Only counted where the provider counts received mail. */
export const REPLIES_PER_GUEST_RESERVED = 2;
export const MAX_SEND_ATTEMPTS = 3;
/** How long the close may wait for replies that arrived in time but could not be read yet. */
export const CLOSE_GRACE_MINUTES = 15;
export const NO_REQUIREMENT = "no requirement given";
export const NO_EVENT_ID = "NO EVENT ID";
export const TICK_BUDGET_MS = 20_000;
