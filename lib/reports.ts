// ⭐ REPORT A PHOTO — the app's rules and words, in ONE place (2026-11-30, the
// user's yes). Every screen uses these; none decides for itself. Every rule:
// project memory project_report_a_photo.md (S1–S16 are the app's).
// The server checks every report, decision and delete again.
// ⛔ Plain code only (no React, no imports): it is tested on its own.

export type EventRole = 'organiser' | 'coadmin' | 'user';

/** What the server says about one photo, for the person asking only. */
export type ReportMark = {
  mark: boolean;         // show "Reported" on the small picture
  count: number | null;  // reports waiting (the Organiser only)
  reported: boolean;     // this person's own report is waiting
  waiting: boolean;      // the photo waits (the Organiser and Admins only)
  no_delete: boolean;    // this person may not delete it because of the reports
  no_report: boolean;    // it was this person's photo when it was reported
};
export type ReportMarks = Record<string, ReportMark>;

export type ReportButton =
  | { kind: 'none' }
  | { kind: 'report' }
  /** Greyed "Report": a tap shows A1 (an Admin on a waiting photo). */
  | { kind: 'report_waiting' }
  /** Greyed "Reported": a tap shows A1 only for an Admin. */
  | { kind: 'reported'; tells: boolean }
  /** "Reported by {n}": a tap opens Reported Photos (the Organiser). */
  | { kind: 'count'; count: number };

/**
 * The button at the bottom right of the full-screen photo. The first line that
 * fits wins (the approved table, plan 2.1).
 * ⛔ `role` and `mine` unknown = NO Report: the Organiser must never see it, and
 * a missing answer never means "not yours".
 */
export function reportButtonFor(
  role: EventRole | null,
  mine: boolean | undefined,
  mark: ReportMark | undefined,
): ReportButton {
  if (role === null) return { kind: 'none' };
  if (role === 'organiser') {
    return mark?.waiting && mark.count ? { kind: 'count', count: mark.count } : { kind: 'none' };
  }
  // Before "it is yours": they can still withdraw their own waiting report (S9).
  if (mark?.reported) return { kind: 'reported', tells: role === 'coadmin' };
  if (mine !== false || mark?.no_report) return { kind: 'none' };
  if (role === 'coadmin' && mark?.waiting) return { kind: 'report_waiting' };
  return { kind: 'report' };
}

/** N9 */
export function reportedByText(count: number): string {
  return count === 1 ? 'Reported by 1 person' : `Reported by ${count} people`;
}

/** V3, as a pop-up title and message. */
export function notDeletedText(n: number): [string, string] {
  return n === 1
    ? ['1 reported photo was not deleted.', 'Decide on it in Reported Photos.']
    : [`${n} reported photos were not deleted.`, 'Decide on them in Reported Photos.'];
}

/** T1 + N6 (S4), or T2: the text on top of Reported Photos. */
export function reportedPhotosIntro(role: EventRole, findMyPhotos: boolean, photosShown: boolean): string {
  if (role === 'organiser') {
    return 'Photos people in this event have reported for your review. Remove a photo or keep it. Whoever reported it is told what you decided.';
  }
  const where = !photosShown
    ? (findMyPhotos ? 'Find My Photos' : null)
    : role === 'coadmin'
      ? (findMyPhotos ? 'the Event screen, Guest Uploads or Find My Photos' : 'the Event screen or Guest Uploads')
      : (findMyPhotos ? 'the Event screen or Find My Photos' : 'the Event screen');
  return (where ? `From ${where}, you can report any photo for the Organiser to review. ` : '')
    + 'When you report a photo, it is shown here with what the Organiser decided — waiting, removed or kept. Only the Organiser is told who reported it. '
    + 'If one of your photos is reported, it is shown here too, with what the Organiser decided.';
}

export type ReportStatus = 'waiting' | 'kept' | 'removed';
/** T4 */
export const STATUS_TEXT: Record<ReportStatus, string> = {
  waiting: 'Waiting for the Organiser',
  removed: 'Removed by the Organiser',
  kept: 'Kept by the Organiser',
};

/** 2026-12-04 (the user: "Yes to all"): the full-screen photo's bottom-right
 *  button only — the long words went onto 2 lines. Tiles + details keep STATUS_TEXT. */
export const STATUS_SHORT: Record<ReportStatus, string> = {
  waiting: 'Waiting',
  removed: 'Removed',
  kept: 'Kept',
};

export const REPORT_TEXT = {
  mark: 'Reported',                                                                    // M1, T7
  report: 'Report',
  askTitle: 'Report this photo for review?',                                           // T5
  askMessage: 'Only the Organiser is told who reported it.',
  sentTitle: 'Thanks — the Organiser has been told.',                                  // T6
  sentMessage: 'You can follow it in Reported Photos.',
  adminWaiting: 'This photo has been reported to the Organiser for review.',           // A1
  adminWaitingTitle: 'Already reported', // 2026-12-14 (the user: "Yes to all"): the heading above A1
  noteHint: 'Add a note for the Organiser (optional)',                                 // N1
  decisionHint: 'Add a note for the people who reported it (optional)',                // N2
  organiserNote: 'Note from the Organiser:',                                           // N3
  yours: 'Your photos that were reported',                                             // N5
  emptyPerson: "You haven't reported any photos.",                                     // T3
  emptyOrganiser: 'No photos have been reported.',
  withdraw: 'Withdraw report',                                                         // W1
  withdrawTitle: 'Withdraw your report?',                                              // W2
  withdrawMessage: 'The Organiser will no longer review it.',
  keepAll: 'Keep all reported',                                                        // V2
  keepTitle: 'Keep this photo?',                                                       // S1
  removeTitle: 'Remove this photo?',
  removeMessage: 'Deleting permanently cannot be undone.',
  bellLink: 'Reported Photos ›',                                                       // S2
} as const;

export const NOTE_MAX = 200;

/** The notifications that open Reported Photos, never "View photos" (S2). */
export function isReportNotice(type: string): boolean {
  return type === 'photo_reported' || type === 'report_received'
    || type === 'report_outcome' || type === 'report_outcome_uploader';
}

/**
 * The Organiser's own notes on a decided photo (S8): one note when every
 * report has the same one, otherwise null = show each under its reporter.
 */
export function oneNoteForAll(reports: { organiserNote: string | null }[]): string | null {
  const first = reports[0]?.organiserNote ?? null;
  return first && reports.every(r => r.organiserNote === first) ? first : null;
}

/**
 * After the Reported viewer: what is still deleted, which of those are
 * reported photos the Organiser chose to delete, and how many are kept.
 */
/** ⏸ UNUSED SINCE 2026-12-04 (only the old Reported viewer used it) — pre-launch tidy-up. */
export function afterReview(
  photoIds: string[],
  choices: Record<string, 'delete' | 'keep'>,
): { photoIds: string[]; reviewed: string[]; kept: number } {
  const left = photoIds.filter(id => choices[id] !== 'keep');
  return {
    photoIds: left,
    reviewed: left.filter(id => choices[id] === 'delete'),
    kept: photoIds.length - left.length,
  };
}
