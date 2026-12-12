import { useEffect, useRef, useState } from 'react';
import { View, ActivityIndicator, BackHandler, StyleSheet } from 'react-native';
import { askAndDeletePhotos, DeleteRequest } from './deletePrompt';
import { getReportMarks } from './api';
import { tripLine } from './tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip
import { notDeletedText } from './reports';
import { Colors } from '../constants/colors';

// ⭐ DELETING, WITH THE ORGANISER'S REVIEW. All four Delete buttons (Event
// screen and Guest Uploads, one photo and several) call `deletePhotos`.
// - Guests and Admins: today's question, unchanged.
// - The Organiser: the app first asks the server which of these photos are
//   waiting for a decision NOW. None → today's question.
// ⭐ 2026-12-04 (the user: "Yes to all"): reported photos are decided ONLY in
// Reported Photos — the new full screen — never in a second viewer here.
//   - ONE photo, and it waits → Reported Photos opens straight on it.
//   - Several, some wait → today's question for the others; the waiting ones
//     are left out, then "N reported photos were not deleted. Decide on them in
//     Reported Photos." with an "Open Reported Photos" button.
//   [Was 2026-11-30 → 2026-12-04: the Reported viewer (components/
//   ReportedViewer.tsx — Delete / Keep / ‹ Previous / Keep all reported), now
//   unused: marked for the pre-launch tidy-up, not deleted yet.]
// If it cannot find out, nothing is deleted. The server skips any waiting
// photo it was not told was reviewed, so a report at the last second is safe too.

export function useDeletePhotos(opts: {
  slug: string;
  isOrganiser: boolean;
  showAlert: DeleteRequest['showAlert'];
  /** After the server answered: the marks may have changed. */
  reloadMarks: () => void;
  /** Opens Reported Photos (on this photo, if given); the screen closes its full-screen photo first. */
  onOpenReported: (photoId?: string) => void;
}) {
  const { slug, isOrganiser, showAlert, reloadMarks, onOpenReported } = opts;
  const [checking, setChecking] = useState(false);
  // Each delete tap gets a number; a number that is no longer the newest (the
  // person went back, or the screen is gone) opens nothing.
  const run = useRef(0);
  const checkingRef = useRef(false);
  useEffect(() => () => { run.current = -1; }, []);

  async function deletePhotos(request: Omit<DeleteRequest, 'slug' | 'showAlert' | 'afterAnswer'>) {
    const full: DeleteRequest = { ...request, slug, showAlert, afterAnswer: reloadMarks };
    tripLine({ kind: 'button', op: 'delete', n: { n: request.photoIds.length } }); // ⏱ TRIP LOG (every screen's delete comes here)
    if (!isOrganiser) { askAndDeletePhotos(full); return; }
    if (checkingRef.current || full.photoIds.length === 0) return;

    const mine = ++run.current;
    const current = () => run.current === mine;
    checkingRef.current = true;
    setChecking(true);
    let waiting: string[] | null = null;
    try {
      waiting = await waitingOnes(slug, full.photoIds);
    } finally {
      if (current()) { checkingRef.current = false; setChecking(false); }
    }
    if (!current()) return;
    if (waiting === null) { showAlert('Something went wrong', 'Please try again.'); return; }
    if (waiting.length === 0) { askAndDeletePhotos(full); return; }

    // One reported photo: decide on it in Reported Photos, on that photo.
    if (full.photoIds.length === 1) { onOpenReported(full.photoIds[0]); return; }

    const open = { text: 'Open Reported Photos', onPress: () => onOpenReported() };
    const left = full.photoIds.filter(id => !waiting!.includes(id));
    if (left.length === 0) {
      showAlert(...notDeletedText(waiting.length), [open, { text: 'OK', style: 'cancel' }]);
      return;
    }
    askAndDeletePhotos({ ...full, photoIds: left, keptInReview: waiting.length, notDeletedButton: open });
  }

  function cancel() {
    run.current++;
    checkingRef.current = false;
    setChecking(false);
  }

  // On a page, Android's back button during the check leaves the check, not the page.
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  useEffect(() => {
    if (!checking) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { cancelRef.current(); return true; });
    return () => sub.remove();
  }, [checking]);

  return {
    deletePhotos,
    reviewOpen: checking,
    /** Android's back button: true = it closed the check. */
    backReview: (): boolean => {
      if (!checkingRef.current) return false;
      cancel();
      return true;
    },
    reviewOverlay: checking ? (
      <View style={styles.checking}><ActivityIndicator size="large" color={Colors.accent} /></View>
    ) : null,
  };
}

/** Which of these photos wait for the Organiser now. null = could not be read. */
async function waitingOnes(slug: string, photoIds: string[]): Promise<string[] | null> {
  const marks = await getReportMarks(slug);
  if (marks.kind !== 'ok') return null;
  return photoIds.filter(id => marks.marks[id]?.waiting);
}

const styles = StyleSheet.create({
  checking: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 280,
    backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center',
  },
});
