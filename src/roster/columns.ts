/** Sheet names and headers exactly as they are in template/BasilBrass_Input_Template.xlsx. Nothing else in the code names a column. */
export const GUEST_SHEET = "Guests";
export const EVENT_SHEET = "Event";
export const GUEST_COLUMNS = { id: "guest_id", name: "name", email: "email", vip: "vip" } as const;
export const EVENT_COLUMNS = {
  id: "event_id", name: "event_name", capacity: "venue_capacity", host: "host_email",
  gap: "reminder_gap_minutes", window: "rsvp_window_minutes",
} as const;
