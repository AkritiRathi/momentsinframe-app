// ⭐ THE DATE HEADING ABOVE PHOTOS — ONE place for the Event screen, Guest Uploads and
// Find My Photos (2026-12-18, the user: "Yes to all"). It was the same code three times.
//
// WORDS AND DAYS UNCHANGED (protected item 4: India time, display only): the very same
// two steps as before — "2 Dec" this year, "9 Oct 2008" another year (2026-12-02).
//
// WHAT IS NEW: each answer is REMEMBERED. The phone's date writer is slow, and the Event
// screen asks again for EVERY photo each time select mode, delete mode or My Uploads
// switches: 1,829 photos = 5,487 slow calls, about 1.6 s on the Samsung (the user:
// "Samsung is talking extra long"). Photos taken in the same minute share one answer —
// a minute never crosses midnight.
const remembered = new Map<string, string>();
let thisYear = '';
let thisYearAt = 0;

const yearOf = (x: Date) => x.toLocaleDateString('en-IN', { year: 'numeric', timeZone: 'Asia/Kolkata' });

export function photoDateLabel(iso: string): string {
  // This year, checked again once a minute; a new year starts the memory afresh.
  const now = Date.now();
  if (!thisYear || Math.abs(now - thisYearAt) > 60000) {
    const y = yearOf(new Date(now));
    if (y !== thisYear) remembered.clear();
    thisYear = y;
    thisYearAt = now;
  }
  // "2026-12-14T09:31:22+00:00" → without the seconds (the time zone part is kept).
  // Anything that is not such a text (no date at all) is written as it always was.
  const key = typeof iso !== 'string' ? String(iso) : iso.length > 19 ? iso.slice(0, 16) + iso.slice(19).replace(/^\.\d+/, '') : iso;
  const had = remembered.get(key);
  if (had !== undefined) return had;
  const d = new Date(iso);
  const label = d.toLocaleDateString('en-IN', yearOf(d) === thisYear
    ? { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }
    : { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  if (remembered.size > 20000) remembered.clear();
  remembered.set(key, label);
  return label;
}
