// ⭐ ZIP FILE NAMES — ONE PIECE FOR THE THREE SCREENS (2026-12-07, the user:
// "The zip folder to have the <Event Name> … along with the time that button
// was pressed so it has a unique name" + "Yes" to the format — memory
// project_email_download_link.md [zip-part-order]). The SAME names as the
// emailed ZIP (onealbum-trial src/lib/email-zip.ts partFileName) and the
// website's "Download now" ZIP:
//   one ZIP:  "Name Change before - 2026-12-07 15.05.12.zip"
//   several:  "Name Change before - 2026-12-07 15.05.12 - Part 1 of 7.zip"
//             ("Part 01 of 12" only with 10 or more, so Part 10 never sorts before Part 2)
// The time = when Save as ZIP was tapped, in India time (+5:30 all year), the
// same on every ZIP of one download; year-month-day and a 24-hour clock so
// names sorted by name line up oldest first; dots, as a colon is not allowed
// in a Windows file name. [Was: "<event code>-photos-part1of3.zip".]

/** "2026-12-07 15.05.12 IST" — India time. */
export function zipTimeText(at: Date): string {
  const t = new Date(at.getTime() + 330 * 60 * 1000);
  const two = (v: number) => String(v).padStart(2, '0');
  // " IST" (G2 #32, 2026-12-13, the user: "Yes"): the time is India's — said so,
  // for anyone downloading abroad. Same ending on every name, so they still sort
  // oldest first. The website's zip-name.ts says the same (change both together).
  return `${t.getUTCFullYear()}-${two(t.getUTCMonth() + 1)}-${two(t.getUTCDate())} `
    + `${two(t.getUTCHours())}.${two(t.getUTCMinutes())}.${two(t.getUTCSeconds())} IST`;
}

/**
 * Plain characters only — the same rule as the server's safeName (email-zip.ts).
 * "#" and "%" too (review, 2026-12-07): the name becomes part of a file address
 * on the phone, where "#" cuts it short and "%" is read as a code.
 */
function safeName(name: string): string {
  const s = (name || '').replace(/[^\x20-\x7E]|[\\/:*?"<>|;#%]/g, '_').replace(/\s+/g, ' ').trim();
  return s || 'MomentsInFrame';
}

/** The name of ZIP `n` of `of` for this event, tapped at `at`. */
export function zipFileName(eventName: string, n: number, of: number, at: Date): string {
  const base = `${safeName(eventName)} - ${zipTimeText(at)}`;
  if (of <= 1) return `${base}.zip`;
  const num = of >= 10 ? String(n).padStart(String(of).length, '0') : String(n);
  return `${base} - Part ${num} of ${of}.zip`;
}
