// ⭐ 2026-12-11 (the user: "Yes to both"): date limits for the iPhone date pickers.
// The iPhone reuses one date-picker view between screens and keeps the limits it last had
// until they change (datetimepicker 8.4.4, RNDateTimePickerComponentView.mm). A picker with a
// minimum date but NO maximum sends "1 Jan 1970" as its maximum, so after the Upload by date
// picker (maximum = now) New event's picker got minimum = today, maximum = 1970 → the
// iPhone threw "end before start" and the app crashed (crash record 2026-12-11 12:44 IST).
// Every iPhone picker therefore sets BOTH limits from here, so a reused picker's leftovers
// can never end before the next picker's start.

/** Latest date for an expiry picker (New event, Extend expiry): 10 years from today. */
export function pickerFarFuture(): Date {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  d.setFullYear(d.getFullYear() + 10);
  return d;
}

/** Latest date for a past-date picker (Upload by date): the END of today, never "now". */
export function pickerEndOfToday(): Date {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d;
}

/**
 * ⭐ 2026-12-11 (the user: "Yes" — h10): the chosen day as the phone shows it,
 * "YYYY-MM-DD" — what New event and Extend expiry send to the server (which makes
 * it the end of that day in India). NEVER `toISOString()` for this: that is world
 * time, and midnight on an Indian phone is still the DAY BEFORE in world time, so
 * Extend expiry used to save one day early for an expired event (the calendar
 * opens on tomorrow 00:00 there). Moved here unchanged from create-event.tsx.
 */
export function phoneDateString(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
