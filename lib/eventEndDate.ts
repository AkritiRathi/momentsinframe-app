// ⭐ THE EVENT'S END DATE — one shared piece for every screen (2026-12-13,
// overnight list G2 #34, the user: "We need to find a universal fix so it does
// not matter which country a user is travelling to" → "Yes to both").
//
// The server saves the end as 11:59:59 pm India time on the date the Organiser
// picked (onealbum-trial src/app/api/native/events/route.ts, Date.UTC(…, 18, 29, 59)).
// Some screens used the phone's own clock and some India's, so east of India
// (Australia, Japan) they showed different dates. This reads the moment on
// India's clock — the date the Organiser picked — and says "IST", so every
// screen shows the same thing in every country: "31 Jan 2027, 11:59 pm IST".
// Worked out by hand (India is +5:30 all year, no summer time) so every phone
// shows exactly the same words. The website has the same piece:
// onealbum-trial src/lib/event-end-date.ts — change both together (M18).
//
// When the event really closes is decided by the server, not here.
// Photo dates never come through here (protected item P4).

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const INDIA_OFFSET_MS = 330 * 60 * 1000;

function onIndiaClock(iso: string): Date | null {
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? new Date(ms + INDIA_OFFSET_MS) : null;
}

/** "31 Jan 2027" — the date the Organiser picked. */
export function eventEndDay(iso: string): string {
  const t = onIndiaClock(iso);
  if (!t) return '';
  return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}`;
}

/** "31 Jan 2027, 11:59 pm IST" — the end, the same in every country. */
export function eventEndText(iso: string): string {
  const t = onIndiaClock(iso);
  if (!t) return '';
  const h24 = t.getUTCHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const mm = String(t.getUTCMinutes()).padStart(2, '0');
  return `${eventEndDay(iso)}, ${h12}:${mm} ${h24 < 12 ? 'am' : 'pm'} IST`;
}
/** "11:59 pm IST" — the time part of eventEndText, for a date shown on two
 *  lines (My Events cards, 2026-12-17, B4 point 21). */
export function eventEndTime(iso: string): string {
  const day = eventEndDay(iso);
  const full = eventEndText(iso);
  return day && full.startsWith(day + ', ') ? full.slice(day.length + 2) : '';
}
/** Any moment on India's clock, "16 Dec 2026, 6:52 pm IST" — the bell's
 *  notices and upload entries (2026-12-17, B3 point 16, the user: "Yes to
 *  all"): the same words on every phone, never the phone's own formatter.
 *  Not for photo dates (protected item P4). */
export function indiaTimeText(isoOrMs: string | number): string {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : new Date(isoOrMs).getTime();
  return Number.isFinite(ms) ? eventEndText(new Date(ms).toISOString()) : '';
}
