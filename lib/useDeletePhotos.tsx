import { useEffect, useRef, useState } from 'react';
import { View, ActivityIndicator, BackHandler, StyleSheet } from 'react-native';
import ReportedViewer, { ReviewItem } from '../components/ReportedViewer';
import { askAndDeletePhotos, DeleteRequest } from './deletePrompt';
import { getReportMarks, getReportedPhotos } from './api';
import { afterReview, notDeletedText } from './reports';
import { Colors } from '../constants/colors';

// ⭐ DELETING, WITH THE ORGANISER'S REVIEW (2026-11-30, Report a photo; R9, S6,
// S7, S11). All four Delete buttons (Event screen and Guest Uploads, one photo
// and several) call `deletePhotos`.
// - Guests and Admins: today's question, unchanged.
// - The Organiser: the app first asks the server which of these photos are
//   waiting for a decision NOW. None → today's question. Any → the Reported
//   viewer, then today's question for what is left.
// If it cannot find out, nothing is deleted. The server skips any waiting
// photo that was not reviewed, so a report at the last second is safe too.

export function useDeletePhotos(opts: {
  slug: string;
  isOrganiser: boolean;
  showAlert: DeleteRequest['showAlert'];
  getUri: (id: string) => string | null;
  requestUrls: (ids: string[]) => void;
  /** After the server answered: the marks may have changed. */
  reloadMarks: () => void;
}) {
  const { slug, isOrganiser, showAlert, getUri, requestUrls, reloadMarks } = opts;
  const [checking, setChecking] = useState(false);
  const [review, setReview] = useState<{ items: ReviewItem[]; request: DeleteRequest } | null>(null);
  // Each delete tap gets a number; a number that is no longer the newest (the
  // person went back, or the screen is gone) opens nothing.
  const run = useRef(0);
  const checkingRef = useRef(false);
  useEffect(() => () => { run.current = -1; }, []);

  async function deletePhotos(request: Omit<DeleteRequest, 'slug' | 'showAlert' | 'afterAnswer'>) {
    const full: DeleteRequest = { ...request, slug, showAlert, afterAnswer: reloadMarks };
    if (!isOrganiser) { askAndDeletePhotos(full); return; }
    if (checkingRef.current || review || full.photoIds.length === 0) return;

    const mine = ++run.current;
    const current = () => run.current === mine;
    checkingRef.current = true;
    setChecking(true);
    let items: ReviewItem[] | null = null;
    try {
      items = await waitingOnes(slug, full.photoIds);
    } finally {
      if (current()) { checkingRef.current = false; setChecking(false); }
    }
    if (!current()) return;
    if (items === null) { showAlert('Something went wrong', 'Please try again.'); return; }
    if (items.length === 0) { askAndDeletePhotos(full); return; }
    setReview({ items, request: full });
  }

  function cancel() {
    run.current++;
    checkingRef.current = false;
    setChecking(false);
    setReview(null);
  }

  // On a page, Android's back button during the check leaves the check, not the
  // page. (Once the viewer is open, it listens itself.)
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  useEffect(() => {
    if (!checking) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { cancelRef.current(); return true; });
    return () => sub.remove();
  }, [checking]);

  return {
    deletePhotos,
    reviewOpen: checking || review !== null,
    /** Android's back button: true = it closed the viewer (or the check). */
    backReview: (): boolean => {
      if (!checkingRef.current && !review) return false;
      cancel();
      return true;
    },
    reviewOverlay: review ? (
      <ReportedViewer
        items={review.items}
        getUri={getUri}
        onNeedUri={requestUrls}
        onClose={cancel}
        onDone={choices => {
          const { request } = review;
          const left = afterReview(request.photoIds, choices);
          setReview(null);
          if (left.photoIds.length === 0) { showAlert(...notDeletedText(left.kept)); return; }
          askAndDeletePhotos({
            ...request, photoIds: left.photoIds, reviewed: left.reviewed, keptInReview: left.kept,
          });
        }}
      />
    ) : checking ? (
      <View style={styles.checking}><ActivityIndicator size="large" color={Colors.accent} /></View>
    ) : null,
  };
}

/** Which of these photos wait now, with their notes. null = could not be read. */
async function waitingOnes(slug: string, photoIds: string[]): Promise<ReviewItem[] | null> {
  const marks = await getReportMarks(slug);
  if (marks.kind !== 'ok') return null;
  const waiting = photoIds.filter(id => marks.marks[id]?.waiting);
  if (waiting.length === 0) return [];
  // The notes are only in the Organiser's list.
  const list = await getReportedPhotos(slug);
  if (list.kind !== 'ok' || list.data.role !== 'organiser') return null;
  const byId = new Map(list.data.photos.map(p => [p.photoId, p]));
  return waiting.flatMap(id => {
    const p = byId.get(id);
    // Decided or withdrawn in between: an ordinary photo again.
    if (!p || p.status !== 'waiting') return [];
    return [{ id, count: p.count, notes: p.reports.map(r => r.note).filter((n): n is string => !!n) }];
  });
}

const styles = StyleSheet.create({
  checking: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 280,
    backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center',
  },
});
