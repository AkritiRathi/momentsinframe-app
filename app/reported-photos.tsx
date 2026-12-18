import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, ScrollView, PanResponder,
  TouchableWithoutFeedback, useWindowDimensions,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Image as ExpoImage } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../constants/colors';
import { SettingsHeader, SETTINGS_PAGE_MARGIN } from '../components/SettingsRows';
import NotePopup from '../components/NotePopup';
import PhotoLightbox from '../components/PhotoLightbox';
import LogoScreen from '../components/LogoScreen';
import { useAlert } from '../lib/useAlert';
import {
  decideReport, getReportedPhotos, withdrawReport,
  MyReport, MyReportedPhoto, OrganiserReport, ReportedPhotosData,
} from '../lib/api';
import { WaitLine } from '../components/WaitLine';
import { oneNoteForAll, reportedByText, reportedPhotosIntro, REPORT_TEXT, STATUS_TEXT, STATUS_SHORT } from '../lib/reports';
import { notePhotoRemoved } from '../lib/galleryRefresh';
import { ScaledSheet } from '../constants/scale';
import { perfView } from '../lib/perf'; // ⏱ TRIP LOG fix 4 (2026-12-12) — remove after the trip

// ⭐ REPORTED PHOTOS (2026-11-30, the user's yes; memory project_report_a_photo).
// The Organiser: every reported photo, waiting ones first, with Remove / Keep.
// Guests and Admins: the photos they reported (Withdraw report while waiting)
// and, under it, their own photos that were reported (status only).
// - The server decides who the person is, every time the list is read.
// - The pictures stay after a removal (from the hidden copy).
// Opened from My Settings, the bell, Manage Event and "Reported by {n}".
//
// ⭐ 2026-12-03 (the user: "Yes", "1. Yes.", "Yes to all"): the page is a grid,
// 2 bigger pictures per row, a short line under each. A tap opens the app's
// ONE full-screen photo (components/PhotoLightbox.tsx; swipe, zoom, swipe
// down to close — unchanged). On it: NO Download, Share, Delete or Report.
// Top: Remove · Keep (the Organiser, while waiting) or Withdraw report (the
// reporter, while waiting). Bottom left: Uploaded by / Taken on. Bottom right:
// "Reported by {n} ›" (the Organiser) or the status (the reporter, ›  when
// there is a note) — a tap slides up the details. Removed photos open too.
// Opened for one photo (the bell, "Reported by {n}"): that photo full screen.
// Only the Organiser ever sees who reported (decisions 4 + b).

type Item = {
  key: string;
  photoId: string;
  thumbUrl: string | null;
  bigUrl: string | null;
  takenAt: string | null;
  uploadedBy: string | null;
  tile: string;
  waiting: boolean;
  src:
    | { kind: 'organiser'; photo: OrganiserReport }
    | { kind: 'mine'; report: MyReport }
    | { kind: 'uploaded'; photo: MyReportedPhoto };
};

type Row =
  | { kind: 'intro'; key: string; text: string }
  | { kind: 'empty'; key: string; text: string }
  | { kind: 'heading'; key: string; text: string }
  | { kind: 'pair'; key: string; items: Item[] };

// The line under each picture (the user, 2026-12-03, "Yes to all" — C).
const ORGANISER_TILE: Record<'kept' | 'removed', string> = { removed: 'Removed', kept: 'Kept' };

function itemsOf(data: ReportedPhotosData): { reported: Item[]; uploaded: Item[] } {
  if (data.role === 'organiser') {
    return {
      reported: data.photos.map(photo => ({
        key: `o_${photo.photoId}`, photoId: photo.photoId,
        thumbUrl: photo.thumbUrl, bigUrl: photo.displayUrl ?? photo.thumbUrl, takenAt: photo.takenAt ?? null,
        uploadedBy: photo.uploaderName,
        tile: photo.status === 'waiting' ? reportedByText(photo.count) : ORGANISER_TILE[photo.status],
        waiting: photo.status === 'waiting',
        src: { kind: 'organiser', photo },
      })),
      uploaded: [],
    };
  }
  return {
    reported: data.reported.map(report => ({
      key: `m_${report.photoId}`, photoId: report.photoId,
      thumbUrl: report.thumbUrl, bigUrl: report.displayUrl ?? report.thumbUrl, takenAt: report.takenAt ?? null,
      uploadedBy: report.uploaderName ?? null,
      tile: STATUS_TEXT[report.status], waiting: report.status === 'waiting',
      src: { kind: 'mine', report },
    })),
    // Their own photo: no "Uploaded by" (the server sends no name here).
    uploaded: data.uploaded.map(photo => ({
      key: `u_${photo.photoId}`, photoId: photo.photoId,
      thumbUrl: photo.thumbUrl, bigUrl: photo.displayUrl ?? photo.thumbUrl, takenAt: photo.takenAt ?? null,
      uploadedBy: null,
      tile: STATUS_TEXT[photo.status], waiting: photo.status === 'waiting',
      src: { kind: 'uploaded', photo },
    })),
  };
}

const pairsOf = (items: Item[]): Row[] => {
  const rows: Row[] = [];
  for (let i = 0; i < items.length; i += 2) {
    const two = items.slice(i, i + 2);
    rows.push({ kind: 'pair', key: `p_${two[0].key}`, items: two });
  }
  return rows;
};

function rowsOf(data: ReportedPhotosData, items: { reported: Item[]; uploaded: Item[] }): Row[] {
  if (data.role === 'organiser') {
    return [
      { kind: 'intro', key: 'intro', text: reportedPhotosIntro('organiser', false, true) },
      ...(items.reported.length === 0 ? [{ kind: 'empty' as const, key: 'empty', text: REPORT_TEXT.emptyOrganiser }] : []),
      ...pairsOf(items.reported),
    ];
  }
  return [
    { kind: 'intro', key: 'intro', text: reportedPhotosIntro(data.role, data.findMyPhotos, data.photosShown) },
    // Also above "Your photos that were reported" (S12).
    ...(items.reported.length === 0 ? [{ kind: 'empty' as const, key: 'empty', text: REPORT_TEXT.emptyPerson }] : []),
    ...pairsOf(items.reported),
    ...(items.uploaded.length > 0 ? [{ kind: 'heading' as const, key: 'heading', text: REPORT_TEXT.yours }] : []),
    ...pairsOf(items.uploaded),
  ];
}

const TILE_GAP = 10;

export default function ReportedPhotosScreen() {
  const params = useLocalSearchParams<{ slug: string; photoId?: string }>();
  const slug = params.slug;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { showAlert, alertOverlay, isAlertVisible, backAlert } = useAlert();

  const [data, setData] = useState<ReportedPhotosData | null>(null);
  // null = fine. refused = no access any more: trying again cannot help.
  const [problem, setProblem] = useState<null | { kind: 'failed' } | { kind: 'refused'; error: string }>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [asking, setAsking] = useState<null | { what: 'keep' | 'remove'; photoId: string }>(null);
  // The photo open full screen (its item key), and the details panel on it.
  const [viewerKey, setViewerKey] = useState<string | null>(null);
  // ⭐ 2026-12-04 (the user: "Yes to all"): opened for ONE photo, the page shows
  // the app's logo screen (the loading picture) until that photo is open, never
  // the list first. The list shows once it is closed, or if it is not found.
  const [landing, setLanding] = useState(!!params.photoId);
  const mountedAt = useRef(Date.now());
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openedRef = useRef(false);
  const onScreenRef = useRef(false);
  useEffect(() => () => { if (openTimer.current) clearTimeout(openTimer.current); }, []);
  useEffect(() => {
    if (viewerKey !== null) openedRef.current = true;
    else if (openedRef.current) setLanding(false);
  }, [viewerKey]);
  const [panelOpen, setPanelOpen] = useState(false);
  // The Event screen's Delete button width, measured, given to Remove and
  // Keep (0 = not measured yet).
  const [deleteWidth, setDeleteWidth] = useState(0);

  // The newest read wins; a photo that turns out removed here also goes from
  // the screens behind (also when the answer to Remove itself was lost).
  const reads = useRef(0);
  const waitingBefore = useRef<Set<string>>(new Set());
  const load = useCallback(async (): Promise<ReportedPhotosData | null> => {
    const mine = ++reads.current;
    const answer = await getReportedPhotos(slug);
    if (mine !== reads.current) return null;
    if (answer.kind !== 'ok') {
      setProblem(answer.kind === 'refused' ? { kind: 'refused', error: answer.error } : { kind: 'failed' });
      setData(null); // never an old list: it could offer a decision already made
      return null;
    }
    if (answer.data.role === 'organiser') {
      for (const p of answer.data.photos) {
        if (p.status === 'removed' && waitingBefore.current.has(p.photoId)) notePhotoRemoved(slug, p.photoId);
      }
      waitingBefore.current = new Set(answer.data.photos.filter(p => p.status === 'waiting').map(p => p.photoId));
    }
    setProblem(null);
    setData(answer.data);
    return answer.data;
  }, [slug]);
  useEffect(() => { void load(); }, [load]);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/(auth)/home')); // ← and the wait's Cancel

  const items = useMemo(() => (data ? itemsOf(data) : { reported: [], uploaded: [] }), [data]);
  const allItems = useMemo(() => [...items.reported, ...items.uploaded], [items]);
  const rows = useMemo(() => (data ? rowsOf(data, items) : []), [data, items]);
  const viewerIndex = viewerKey === null ? -1 : allItems.findIndex(i => i.key === viewerKey);
  const current = viewerIndex >= 0 ? allItems[viewerIndex] : null;

  // One action at a time; the list is read again after every answer. `after`
  // gets the fresh list when the action succeeded (the full screen moves on).
  async function act(
    run: () => Promise<{ success?: boolean; error?: string }>,
    done?: () => void,
    after?: (fresh: ReportedPhotosData) => void,
  ) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    let ok = false;
    try {
      const answer = await run();
      ok = !!answer?.success;
      if (ok) done?.();
      else showAlert('Error', answer?.error ?? 'Please try again.');
      setAsking(null);
    } catch {
      // Saved or not? The list says. The note stays, to try again (below).
      showAlert('Something went wrong', 'Please try again.');
    }
    const fresh = await load();
    if (ok && fresh) after?.(fresh);
    busyRef.current = false;
    setBusy(false);
  }

  // After a decision in the full screen: the next photo still waiting, or
  // close after the last one (the plan, 2026-12-03). After a withdraw: the
  // photo in its place, or close. The place is taken when the button is
  // tapped (the list read afterwards no longer has it). Only when that photo
  // is still the one open full screen.
  const viewerKeyRef = useRef(viewerKey);
  viewerKeyRef.current = viewerKey;
  const allItemsRef = useRef(allItems);
  allItemsRef.current = allItems;
  const moveOnAfterDecision = (key: string) => {
    const pos = allItemsRef.current.filter(i => i.waiting).findIndex(i => i.key === key);
    return (fresh: ReportedPhotosData) => {
      if (viewerKeyRef.current !== key) return;
      const next = itemsOf(fresh).reported.filter(i => i.waiting && i.key !== key)[pos];
      setPanelOpen(false);
      setViewerKey(pos >= 0 && next ? next.key : null);
    };
  };
  const moveOnAfterWithdraw = (key: string) => {
    const pos = allItemsRef.current.findIndex(i => i.key === key);
    return (fresh: ReportedPhotosData) => {
      if (viewerKeyRef.current !== key) return;
      const now = itemsOf(fresh);
      const next = [...now.reported, ...now.uploaded].filter(i => i.key !== key)[pos];
      setPanelOpen(false);
      setViewerKey(pos >= 0 && next ? next.key : null);
    };
  };

  const keep = (photoId: string, note: string) => {
    const key = `o_${photoId}`;
    return act(() => decideReport(slug, photoId, { decision: 'keep' }, note), undefined, moveOnAfterDecision(key));
  };
  const remove = (photoId: string, how: 'bin' | 'delete', note: string) => {
    const key = `o_${photoId}`;
    return act(
      () => decideReport(slug, photoId, { decision: 'remove', how }, note),
      () => notePhotoRemoved(slug, photoId),
      moveOnAfterDecision(key),
    );
  };
  const askWithdraw = (photoId: string) => {
    const key = `m_${photoId}`;
    showAlert(REPORT_TEXT.withdrawTitle, REPORT_TEXT.withdrawMessage, [
      { text: 'Withdraw', onPress: () => { void act(() => withdrawReport(slug, photoId), undefined, moveOnAfterWithdraw(key)); } },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  // No answer, but the photo is decided after all: nothing left to ask.
  useEffect(() => {
    if (!asking || !data) return;
    const waiting = data.role === 'organiser' && data.photos.some(p => p.photoId === asking.photoId && p.status === 'waiting');
    if (!waiting) setAsking(null);
  }, [data, asking]);

  // The photo open full screen is no longer on the list (decided elsewhere,
  // the list could not be read): close it. Not in the middle of an action —
  // that one moves on by itself.
  useEffect(() => {
    if (viewerKey !== null && !busy && viewerIndex < 0) {
      setViewerKey(null);
      setPanelOpen(false);
    }
  }, [viewerKey, viewerIndex, busy]);

  // Opened for one photo (the bell, "Reported by {n}"): that photo full
  // screen, once (the user, 2026-12-03, "Yes to all" — D).
  const shownRef = useRef(false);
  useEffect(() => {
    if (shownRef.current || !params.photoId || !data) return;
    shownRef.current = true;
    const found = allItems.find(i => i.photoId === params.photoId);
    if (!found) { setLanding(false); return; }
    // Not while the full-screen photo of the screen before may still be
    // closing: an iPhone shows only one at a time.
    const wait = Math.max(0, 400 - (Date.now() - mountedAt.current));
    openTimer.current = setTimeout(() => {
      setViewerKey(found.key);
      // Safety: if the phone did not show it (the closing one was still in
      // the way), the list shows and the photo is opened once more — the
      // logo screen can never stay with no way out.
      openTimer.current = setTimeout(() => {
        if (onScreenRef.current) return;
        setViewerKey(null);
        openTimer.current = setTimeout(() => {
          setViewerKey(found.key);
          // Last limit: still not on screen → the list, no logo.
          openTimer.current = setTimeout(() => {
            if (onScreenRef.current) return;
            setViewerKey(null);
            setLanding(false);
          }, 1500);
        }, 150);
      }, 1500);
    }, wait);
  }, [data, allItems, params.photoId]);

  const tileSize = Math.floor((width - SETTINGS_PAGE_MARGIN * 2 - TILE_GAP) / 2);

  function renderRow({ item }: { item: Row }) {
    switch (item.kind) {
      case 'intro': return <Text style={styles.intro}>{item.text}</Text>;
      case 'empty': return <Text style={styles.empty}>{item.text}</Text>;
      case 'heading': return <Text style={styles.heading}>{item.text}</Text>;
      case 'pair': return (
        <View style={styles.pair}>
          {item.items.map(it => (
            <TouchableOpacity
              key={it.key}
              style={{ width: tileSize }}
              activeOpacity={0.8}
              disabled={busy}
              onPress={() => { setPanelOpen(false); setViewerKey(it.key); }}
            >
              <Picture uri={it.thumbUrl} id={it.photoId} size={tileSize} />
              <Text
                style={[styles.tileText, it.src.kind === 'organiser' && it.waiting && styles.tileCount]}
                numberOfLines={2}
              >
                {it.tile}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      );
    }
  }

  // ── The full-screen photo's own parts ────────────────────────────────────
  function topButtons() {
    if (!current || !current.waiting) return undefined;
    if (current.src.kind === 'organiser') {
      const photoId = current.photoId;
      return (
        <>
          {/* ⭐ Remove and Keep = EXACTLY the Event screen's Delete button,
              only filled red / yellow (the user, 2026-12-03: "Yes"). An
              invisible "Delete" button with the same style is measured, and
              both take its width — so they match it at any text size. */}
          <View style={styles.measure} pointerEvents="none">
            <View
              style={styles.lbBtn}
              onLayout={e => { const w = Math.round(e.nativeEvent.layout.width); if (w !== deleteWidth) setDeleteWidth(w); }}
            >
              <Text style={styles.lbBtnText}>Delete</Text>
            </View>
          </View>
          <TouchableOpacity
            style={[styles.lbBtn, styles.lbRemove, deleteWidth > 0 && styles.lbFixed, deleteWidth > 0 && { width: deleteWidth }, busy && styles.dim]}
            disabled={busy}
            onPress={() => setAsking({ what: 'remove', photoId })}
          >
            <Text style={[styles.lbBtnText, { color: '#fff' }]} numberOfLines={1}>Remove</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.lbBtn, styles.lbKeep, deleteWidth > 0 && styles.lbFixed, deleteWidth > 0 && { width: deleteWidth }, busy && styles.dim]}
            disabled={busy}
            onPress={() => setAsking({ what: 'keep', photoId })}
          >
            <Text style={[styles.lbBtnText, { color: Colors.background }]}>Keep</Text>
          </TouchableOpacity>
        </>
      );
    }
    if (current.src.kind === 'mine') {
      const photoId = current.photoId;
      return (
        <TouchableOpacity style={[styles.lbBtn, busy && styles.dim]} disabled={busy} onPress={() => askWithdraw(photoId)}>
          <Text style={styles.lbBtnText}>{REPORT_TEXT.withdraw}</Text>
        </TouchableOpacity>
      );
    }
    return undefined;
  }

  function bottomButton(): { label: string; greyed: boolean; onPress?: () => void } | null {
    if (!current) return null;
    const open = () => setPanelOpen(true);
    switch (current.src.kind) {
      case 'organiser': {
        const p = current.src.photo;
        const label = p.status === 'waiting' ? reportedByText(p.count) : STATUS_SHORT[p.status];
        return { label: `${label} ›`, greyed: false, onPress: open };
      }
      case 'mine': {
        const r = current.src.report;
        const details = !!r.note || !!r.organiserNote;
        return { label: STATUS_SHORT[r.status] + (details ? ' ›' : ''), greyed: false, onPress: details ? open : undefined };
      }
      case 'uploaded':
        return { label: STATUS_SHORT[current.src.photo.status], greyed: false };
    }
  }

  function panelContent() {
    if (!current) return null;
    if (current.src.kind === 'organiser') {
      const p = current.src.photo;
      const waiting = p.status === 'waiting';
      const shared = waiting ? null : oneNoteForAll(p.reports);
      return (
        <>
          {!waiting && <Text style={styles.status}>{STATUS_TEXT[p.status]}</Text>}
          <Text style={styles.count}>{reportedByText(p.count)}</Text>
          {p.reports.map((r, i) => (
            <View key={i} style={styles.reporter}>
              <Text style={styles.name}>{r.name}</Text>
              {!!r.note && <Text style={styles.note}>“{r.note}”</Text>}
              {!waiting && !shared && !!r.organiserNote && <OrganiserNote note={r.organiserNote} />}
            </View>
          ))}
          {!!shared && <OrganiserNote note={shared} />}
        </>
      );
    }
    if (current.src.kind === 'mine') {
      const r = current.src.report;
      return (
        <>
          <Text style={styles.status}>{STATUS_TEXT[r.status]}</Text>
          {!!r.note && <Text style={styles.note}>“{r.note}”</Text>}
          {!!r.organiserNote && <OrganiserNote note={r.organiserNote} />}
        </>
      );
    }
    return null;
  }

  const closeViewer = () => { setPanelOpen(false); setViewerKey(null); };
  const viewerOpen = current !== null;

  // The pop-ups: inside the full-screen photo while it is open (an iPhone
  // cannot show anything over it from outside), on the page otherwise.
  const popups = (
    <>
      {asking?.what === 'keep' && (
        <NotePopup
          title={REPORT_TEXT.keepTitle}
          hint={REPORT_TEXT.decisionHint}
          busy={busy}
          buttons={[{ text: 'Keep', onPress: note => { void keep(asking.photoId, note); } }]}
          onCancel={() => setAsking(null)}
        />
      )}
      {asking?.what === 'remove' && (
        <NotePopup
          title={REPORT_TEXT.removeTitle}
          message={REPORT_TEXT.removeMessage}
          hint={REPORT_TEXT.decisionHint}
          busy={busy}
          buttons={[
            { text: 'Move to Recycle bin', onPress: note => { void remove(asking.photoId, 'bin', note); } },
            // Asks again, like every permanent delete. The note stays open behind it.
            { text: 'Delete permanently', style: 'destructive', onPress: note => {
              showAlert('Delete permanently?', 'This cannot be undone.', [
                { text: 'Delete permanently', style: 'destructive', onPress: () => { void remove(asking.photoId, 'delete', note); } },
                { text: 'Cancel', style: 'cancel' },
              ]);
            } },
          ]}
          onCancel={() => setAsking(null)}
        />
      )}
      {busy && (
        <View style={styles.busy}><ActivityIndicator size="large" color={Colors.accent} /></View>
      )}
      {alertOverlay}
    </>
  );

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      {landing && !problem && <LogoScreen onCancel={data ? undefined : goBack} />}
      <View style={styles.header}>
        <SettingsHeader title="Reported Photos" onBack={goBack} />
      </View>

      {data ? (
        <FlashList
          data={rows}
          keyExtractor={row => row.key}
          getItemType={row => row.kind}
          renderItem={renderRow}
          extraData={`${busy}_${tileSize}`}
          contentContainerStyle={{ paddingHorizontal: SETTINGS_PAGE_MARGIN, paddingBottom: insets.bottom + 24 }}
        />
      ) : problem?.kind === 'refused' ? (
        <View style={styles.centre}><Text style={styles.problem}>{problem.error}</Text></View>
      ) : problem ? (
        <View style={styles.centre}>
          <Text style={styles.problem}>{"Couldn't load."}</Text>
          <TouchableOpacity style={styles.retry} onPress={() => { setProblem(null); void load(); }}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.centre}><WaitLine small onCancel={goBack} /></View>
      )}

      <PhotoLightbox
        visible={viewerOpen}
        onLoadingChange={l => perfView.fullLoading(l)} /* ⏱ TRIP LOG fix 4 */
        onClose={closeViewer}
        onShow={() => { onScreenRef.current = true; }}
        items={allItems}
        index={Math.max(viewerIndex, 0)}
        onIndexChange={i => { const it = allItems[i]; if (it) { setPanelOpen(false); setViewerKey(it.key); } }}
        getKey={it => it.key}
        getUri={it => it.bigUrl}
        busy={null}
        covered={busy || !!asking || panelOpen || isAlertVisible}
        topButtons={topButtons()}
        caption={{ uploadedBy: current?.uploadedBy, takenAt: current?.takenAt }}
        report={bottomButton()}
        onBack={() => {
          if (busyRef.current) return;
          if (backAlert()) return;
          if (asking) { setAsking(null); return; }
          if (panelOpen) { setPanelOpen(false); return; }
          closeViewer();
        }}
        overlays={viewerOpen ? (
          <>
            {panelOpen && (
              <DetailsPanel bottom={insets.bottom} onClose={() => setPanelOpen(false)}>
                {panelContent()}
              </DetailsPanel>
            )}
            {popups}
          </>
        ) : null}
      />
      {!viewerOpen && popups}
    </View>
  );
}

// The details, slid up over the lower part of the photo. A tap outside or a
// swipe down closes it.
function DetailsPanel({ children, onClose, bottom }: { children: ReactNode; onClose: () => void; bottom: number }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderRelease: (_e, g) => { if (g.dy > 50) closeRef.current(); },
  })).current;
  return (
    <View style={styles.panelLayer}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.panelBackdrop} />
      </TouchableWithoutFeedback>
      <View style={[styles.panel, { paddingBottom: bottom + 16 }]}>
        {/* The swipe-down strip: the text below scrolls, so the swipe lives
            here (a drag on scrolling text belongs to the scroll). */}
        <View style={styles.grabArea} {...pan.panHandlers}>
          <View style={styles.grab} />
        </View>
        <ScrollView bounces={false}>{children}</ScrollView>
      </View>
    </View>
  );
}

// The small picture. No file = a plain grey box with no words (S13) — never
// because the photo was removed: that keeps its picture.
function Picture({ uri, id, size }: { uri: string | null; id: string; size: number }) {
  const box = { width: size, height: size };
  return uri
    ? <ExpoImage source={{ uri }} style={[styles.picture, box]} contentFit="cover" recyclingKey={id} />
    : <View style={[styles.picture, box]} />;
}

function OrganiserNote({ note }: { note: string }) {
  return (
    <View style={styles.organiserNote}>
      <Text style={styles.noteLabel}>{REPORT_TEXT.organiserNote}</Text>
      <Text style={styles.noteText}>{note}</Text>
    </View>
  );
}

const styles = ScaledSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
  header: { paddingHorizontal: SETTINGS_PAGE_MARGIN },
  intro: { fontSize: 13, lineHeight: 19, color: '#BBB', textAlign: 'justify', marginBottom: 16 },
  empty: { fontSize: 14, color: Colors.textMuted, textAlign: 'center', paddingVertical: 24 },
  heading: { fontSize: 15, fontWeight: '700', color: Colors.white, marginTop: 12, marginBottom: 8 },
  pair: { flexDirection: 'row', gap: TILE_GAP, marginBottom: 14 },
  picture: { borderRadius: 8, backgroundColor: '#2A2A2A' },
  tileText: { fontSize: 13, fontWeight: '600', color: Colors.white, marginTop: 6 },
  tileCount: { color: Colors.accent },
  status: { fontSize: 14, fontWeight: '700', color: Colors.white, marginBottom: 4 },
  count: { fontSize: 14, fontWeight: '600', color: Colors.accent },
  reporter: { marginTop: 8 },
  name: { fontSize: 14, fontWeight: '600', color: Colors.white },
  note: { fontSize: 13, lineHeight: 19, color: '#ccc', marginTop: 2 },
  organiserNote: { marginTop: 8 },
  noteLabel: { fontSize: 12, color: Colors.textMuted },
  noteText: { fontSize: 13, lineHeight: 19, color: Colors.white, marginTop: 2 },
  // The full-screen photo's top buttons: the size and text of its Download /
  // Share (components/PhotoLightbox.tsx btn / btnText). Remove and Keep keep
  // their solid red / yellow (the user, 2026-12-03: "yes"); Withdraw report
  // looks exactly like Download.
  lbBtn: { borderWidth: 0.5, borderColor: '#2a2a2a', borderRadius: 7, paddingHorizontal: 12, paddingVertical: 6, alignItems: 'center' },
  lbRemove: { backgroundColor: Colors.danger, borderColor: Colors.danger },
  lbKeep: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  // A fixed width: the word sits in the middle ("Remove" is a little longer
  // than "Delete", so it uses some of the side space).
  lbFixed: { paddingHorizontal: 0 },
  measure: { position: 'absolute', opacity: 0, left: 0, top: 0 },
  lbBtnText: { fontSize: 13, fontWeight: '500', color: '#888', lineHeight: 18 },
  dim: { opacity: 0.4 },
  panelLayer: { ...StyleSheet.absoluteFillObject, zIndex: 280, justifyContent: 'flex-end' },
  panelBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  panel: { maxHeight: '55%', backgroundColor: '#1A1A1A', borderTopLeftRadius: 14, borderTopRightRadius: 14, borderWidth: 0.5, borderColor: '#2A2A2A', paddingHorizontal: 20 },
  grabArea: { alignItems: 'center', paddingTop: 10, paddingBottom: 18, marginHorizontal: -20 },
  grab: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#444' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36, gap: 14 },
  problem: { fontSize: 15, color: Colors.textMuted, textAlign: 'center' },
  retry: { borderWidth: 0.5, borderColor: Colors.accent, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 20 },
  retryText: { fontSize: 14, fontWeight: '600', color: Colors.accent },
  // Over the note pop-up (290), under the standard pop-ups (300).
  busy: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 295, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
// KEEP as written (2026-12-18, the size rule — constants/scale.ts): the page edge and tile gap are used in the tile-size maths (tileSize) and
// the list's inline padding — all kept together.
}, { header: true, pair: true });
