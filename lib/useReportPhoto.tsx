import { useRef, useState } from 'react';
import NotePopup from '../components/NotePopup';
import { reportPhoto } from './api';
import { tripLine } from './tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip
import { REPORT_TEXT, reportButtonFor, reportedByText, EventRole, ReportMarks } from './reports';

// ⭐ REPORTING FROM THE FULL-SCREEN PHOTO (2026-11-30, the user's yes): the
// button for the photo shown, and the report pop-up. The Event screen, Guest
// Uploads and Find My Photos all use this, so they cannot drift apart.

type ShowAlert = (title: string, message?: string) => void;

export type LightboxReport = { label: string; greyed: boolean; onPress?: () => void };

export function useReportPhoto(opts: {
  slug: string;
  role: EventRole | null;
  marks: ReportMarks;
  showAlert: ShowAlert;
  /** The report was saved: show it at once. */
  onReported: (photoId: string) => void;
  /** The server refused: what is on screen may be old. */
  onRefused: () => void;
  /** "Reported by {n}" (the Organiser). */
  onOpenReported: (photoId: string) => void;
}) {
  const { slug, role, marks, showAlert, onReported, onRefused, onOpenReported } = opts;
  // ⛔ The photo is fixed when the pop-up opens: a swipe behind it can show
  // another photo, but never report another photo.
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);

  async function send(id: string, note: string) {
    if (sendingRef.current) return;
    tripLine({ kind: 'button', op: 'report-send', n: { noteLen: note.length } }); // ⏱ TRIP LOG (never the note)
    sendingRef.current = true;
    setSending(true);
    try {
      const answer = await reportPhoto(slug, id, note);
      setPhotoId(null);
      if (answer?.success) {
        onReported(id);
        showAlert(REPORT_TEXT.sentTitle, REPORT_TEXT.sentMessage);
      } else {
        onRefused();
        showAlert('Error', answer?.error ?? 'Please try again.');
      }
    } catch {
      // The report may or may not have been saved: keep the note, read the marks.
      onRefused();
      showAlert('Something went wrong', 'Please try again.');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  /** The button for one photo. `mine` unknown = undefined. null = no button. */
  function buttonFor(photo: { id: string; mine: boolean | undefined } | null | undefined): LightboxReport | null {
    if (!photo) return null;
    const b = reportButtonFor(role, photo.mine, marks[photo.id]);
    switch (b.kind) {
      case 'report': return { label: REPORT_TEXT.report, greyed: false, onPress: () => setPhotoId(photo.id) };
      case 'report_waiting': return { label: REPORT_TEXT.report, greyed: true, onPress: () => showAlert(REPORT_TEXT.adminWaitingTitle, REPORT_TEXT.adminWaiting) };
      case 'reported': return { label: REPORT_TEXT.mark, greyed: true, onPress: b.tells ? () => showAlert(REPORT_TEXT.adminWaitingTitle, REPORT_TEXT.adminWaiting) : undefined };
      case 'count': return { label: reportedByText(b.count), greyed: false, onPress: () => onOpenReported(photo.id) };
      default: return null;
    }
  }

  return {
    buttonFor,
    reportOpen: photoId !== null,
    /** Android's back button: true = it closed (or is holding) the pop-up. */
    backReport: (): boolean => {
      if (photoId === null) return false;
      if (!sendingRef.current) setPhotoId(null);
      return true;
    },
    reportOverlay: photoId !== null ? (
      <NotePopup
        key={photoId}
        title={REPORT_TEXT.askTitle}
        message={REPORT_TEXT.askMessage}
        hint={REPORT_TEXT.noteHint}
        busy={sending}
        buttons={[{ text: REPORT_TEXT.report, onPress: note => { void send(photoId, note); } }]}
        onCancel={() => setPhotoId(null)}
      />
    ) : null,
  };
}
