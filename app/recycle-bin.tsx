import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import {
  View, Text, TouchableOpacity, Pressable, StyleSheet, FlatList, Modal,
  ActivityIndicator, BackHandler,
} from 'react-native';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile): also imported here until then — Image, Dimensions
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView, Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused on this screen since the shared UI-thread scroller, lib/useUiDragAutoScroll.tsx):
// import { createDragAutoScroll, type DragAutoScroll } from '../lib/dragAutoScroll';
import { useUiDragAutoScroll } from '../lib/useUiDragAutoScroll';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
// import { LongPressPulse, type PulseHandle } from '../components/LongPressPulse';
import ScrollTopButton from '../components/ScrollTopButton';
import SelectBar from '../components/SelectBar';
import PhotoTile from '../components/PhotoTile';
import { GRID_GAP, GRID_THUMB_SIZE } from '../lib/photoGrid';
import { Colors } from '../constants/colors';
import PhotoLightbox, { type LightboxBusy } from '../components/PhotoLightbox';
import { useAlert } from '../lib/useAlert';
import { getRecycleBin, recycleBinRestore, recycleBinDeletePermanently, RecycleBinPhoto } from '../lib/api';
import { WaitLine } from '../components/WaitLine';
import { markGalleryRestored } from '../lib/galleryRefresh';
import AppIcon from '../components/AppIcons';
import { PAGE_BUTTON, PAGE_BUTTON_TEXT } from '../constants/buttons';
import { ScaledSheet, sz } from '../constants/scale';
import { perfView } from '../lib/perf'; // ⏱ TRIP LOG fix 4 (2026-12-12) — remove after the trip
import { tripLine } from '../lib/tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip

// ⭐ THE RECYCLE BIN (2026-10-30, the user's yes; every rule decided
// 2026-10-27 — memory project_recently_deleted).
// - Shows ONLY the photos THIS person moved to the bin in this event (the
//   server decides that from the login token). 30 days, then gone for good.
// - The ONLY actions: Restore and Delete permanently — from the grid (select
//   one or many) or from the photo opened full-screen. NO Share and NO
//   Download ("If a user wants to share or download he/she can restore").
// - Delete permanently always asks first.
// - Restore can be refused: after the event expired (only the Organiser may
//   restore), or for a photo that is already back in the event.
// The full-screen view uses the ONE shared photo viewer (components/
// PhotoViewer.tsx, 2026-11-05, the user's "Yes"): slides with the finger,
// neighbours already loaded, full-size photo, zoom and swipe-down to close.
// Until 2026-11-05 it was this screen's own simple pager — the approved plan
// (2026-10-27) had said to copy the event screen's lightbox, which the pager
// did not (no zoom, no swipe-down): memory project_recently_deleted.

const DAY_MS = 24 * 60 * 60 * 1000;
const COLS = 3;

function daysLeftLabel(goneAt: string): string {
  const ms = new Date(goneAt).getTime() - Date.now();
  if (ms <= DAY_MS) return 'Less than a day';
  const days = Math.ceil(ms / DAY_MS);
  return `${days} days left`;
}

export default function RecycleBinScreen() {
  const params = useLocalSearchParams<{ slug: string; eventName?: string }>();
  const slug = params.slug;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showAlert, alertOverlay } = useAlert();

  const [loading, setLoading] = useState(true);
  const [photos, setPhotos] = useState<RecycleBinPhoto[]>([]);
  const [canRestore, setCanRestore] = useState(true);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // Which action is running, for the full-screen cover ('Restoring…' / 'Deleting...') — 2026-11-08.
  const [busyKind, setBusyKind] = useState<LightboxBusy>(null);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  // ⭐ The ↑ Top button (2026-12-09, [top-button-all], the user: "Yes"): shown once the list
  // is scrolled down (over 300 points) — the shared components/ScrollTopButton.tsx.
  const [showScrollTop, setShowScrollTop] = useState(false);

  // ⭐ The Event screen's tile size and 2-px gaps since 2026-12-09 ([universal-grid] decision 1,
  // lib/photoGrid.ts). [Was: cell = Math.floor(screen width / 3), each photo padded by 1 px.]
  // ⛔ Protected item 5: the drag below finds the photo under the finger by steps of ONE
  // photo + ONE gap (each row starts with its gap above it), so `cell` is that step.
  const cell = GRID_THUMB_SIZE + GRID_GAP;

  // ⭐ DRAG-TO-SELECT + SCROLL WHILE DRAGGING (2026-12-08, [event-scroll-change]
  // point 5, the user's "Yes"; protected item 5 — memory project_drag_select_fix.md).
  // As on the Event screen: in select mode, drag sideways from a photo, then up or
  // down; every photo passed is selected (or unselected when the drag started on a
  // selected one). ONLY photos this person may act on (isMine) — the same ones
  // Select all picks. Near the top / bottom edge the grid scrolls by itself
  // (lib/dragAutoScroll.ts). The gesture is ALWAYS on (never switched on or off
  // mid-gesture) and does nothing outside select mode; it starts only on a
  // sideways move, so scrolling and tapping are unchanged.
  const listRef = useRef<FlatList<BinRow>>(null);
  const listLayoutRef = useRef({ x: 0, y: 0, h: 0 });
  const listContainerRef = useRef<View>(null);
  const scrollOffsetRef = useRef(0);
  const contentHeightRef = useRef(0);
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const selectModeRef = useRef(selectMode);
  selectModeRef.current = selectMode;
  const cellRef = useRef(cell);
  cellRef.current = cell;
  const dragAnchorRef = useRef<number | null>(null);
  // ⭐ The photo the drag last reached + where the finger is (2026-12-09, the user:
  // "Yes"; protected item 5) — as the Event screen.
  const lastDragIndexRef = useRef<number | null>(null);
  const lastFingerRef = useRef<{ x: number; y: number } | null>(null);
  const dragModeRef = useRef<'select' | 'deselect'>('select');
  const committedRef = useRef<Set<string>>(new Set());
  // Review fix 1 (2026-12-08): a drag flowing straight out of the long press that
  // opened select mode keeps SELECTING (as the Event screen's pressOpenedSelectRef);
  // without it the photo just ticked by the long press was unticked.
  const pressOpenedRef = useRef(false);
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // // Long-press pulse handles, one per photo tile (2026-12-08, components/LongPressPulse.tsx).
  // const pulseRefs = useRef(new Map<string, PulseHandle>());

  // The photo under the finger: 3 columns of equal squares.
  // ⛔ Protected item 5 — changed 2026-12-16 ONLY to allow for the two headings (the
  // user: "Yes to all", question 5): the list is "Deleted by you" (HEAD_H tall) + your
  // rows, then "Deleted by Organiser / Admin …" (HEAD_H) + their rows. Your photos are
  // first in `photos` (mineFirst), so an index counts through yours, then theirs. A
  // finger on a heading counts as the nearest row, as above the first row always did.
  // [Was: one plain grid — row = (y + scroll) / cell, index = row * 3 + column.]
  const indexAtPoint = (absX: number, absY: number): number | null => {
    const l = listLayoutRef.current;
    const c = cellRef.current;
    const list = photosRef.current;
    const n = list.length;
    if (!c || n === 0) return null;
    const nMine = list.filter(binMine).length;
    const col = Math.min(Math.max(Math.floor((absX - l.x) / c), 0), COLS - 1);
    let y = absY - l.y + scrollOffsetRef.current;
    if (nMine > 0) {
      // "Deleted by you" is drawn only when the other part is there too (2026-12-16).
      if (nMine < n) y -= HEAD_H;
      const rowsMine = Math.ceil(nMine / COLS);
      const row = Math.max(Math.floor(y / c), 0);
      if (row < rowsMine || nMine === n) return Math.min(row * COLS + col, nMine - 1);
      y -= rowsMine * c;
    }
    y -= HEAD_H;
    const row = Math.max(Math.floor(y / c), 0);
    return Math.min(nMine + row * COLS + col, n - 1);
  };
  const applyDragRange = (a: number, b: number) => {
    const next = new Set(committedRef.current);
    const list = photosRef.current;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
      const p = list[i];
      if (!p || !isMine(p)) continue; // never someone else's photo
      if (dragModeRef.current === 'select') next.add(p.id); else next.delete(p.id);
    }
    setSelected(next);
  };
  const onDragStart = useCallback((absX: number, absY: number) => {
    if (!selectModeRef.current) return;
    const i = indexAtPoint(absX, absY);
    if (i === null) return;
    committedRef.current = new Set(selectedRef.current);
    const p = photosRef.current[i];
    dragModeRef.current = pressOpenedRef.current ? 'select' : p && committedRef.current.has(p.id) ? 'deselect' : 'select';
    dragAnchorRef.current = i;
    lastDragIndexRef.current = i;
    lastFingerRef.current = { x: absX, y: absY };
    applyDragRange(i, i);
    autoScrollRef.current?.move(absX, absY);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const onDragUpdate = useCallback((absX: number, absY: number) => {
    if (!selectModeRef.current || dragAnchorRef.current === null) return;
    lastFingerRef.current = { x: absX, y: absY };
    autoScrollRef.current?.move(absX, absY);
    const i = indexAtPoint(absX, absY);
    if (i === null) return;
    if (i === lastDragIndexRef.current) return; // same photo as last time: nothing to redraw
    lastDragIndexRef.current = i;
    applyDragRange(dragAnchorRef.current, i);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const onDragEnd = useCallback(() => {
    dragAnchorRef.current = null;
    lastDragIndexRef.current = null;
    lastFingerRef.current = null;
    pressOpenedRef.current = false;
    autoScrollRef.current?.stop();
  }, []);
  const dragGesture = useMemo(() => Gesture.Pan()
    .enabled(true)
    .activeOffsetX([-8, 8])
    .onStart((e) => { 'worklet'; runOnJS(onDragStart)(e.absoluteX, e.absoluteY); })
    .onUpdate((e) => { 'worklet'; runOnJS(onDragUpdate)(e.absoluteX, e.absoluteY); })
    .onFinalize(() => { 'worklet'; runOnJS(onDragEnd)(); })
  , [onDragStart, onDragUpdate, onDragEnd]);
  // ⭐ 2026-12-09 ([drag-scroll-smooth], the user: "Yes"): scroll while dragging on the
  // phone's UI thread — the ONE shared piece, lib/useUiDragAutoScroll.tsx. [Was:
  // createDragAutoScroll stepping from the JavaScript thread, lib/dragAutoScroll.ts.]
  const uiAutoScroll = useUiDragAutoScroll({
    getArea: () => {
      const l = listLayoutRef.current;
      return l.h ? { top: l.y, bottom: l.y + l.h } : null;
    },
    getMaxOffset: () => contentHeightRef.current - listLayoutRef.current.h,
  });
  const autoScrollRef = useRef(uiAutoScroll);
  autoScrollRef.current = uiAutoScroll;
  // The older list type takes a function that builds its scroll view; it attaches its
  // own ref to it. The view itself is the shared one, made once.
  const UiScroll = uiAutoScroll.ScrollComponent;
  const renderBinScroll = useCallback((props: any) => <UiScroll {...props} />, [UiScroll]);
  useEffect(() => () => { autoScrollRef.current?.stop(); }, []);
  // Review fix 4 (2026-12-08): leaving select mode stops any scrolling at once,
  // even if a finger is still held at the edge.
  useEffect(() => { if (!selectMode) autoScrollRef.current?.stop(); }, [selectMode]);

  // ⛔ LOADS ONCE PER EVENT (fixed 2026-10-30, the user: "its stuck showing
  // this"). The app's showAlert is a NEW function on every render (lib/useAlert
  // does not memoise it), so making the load depend on it re-ran the load after
  // every render — an endless loop that kept the spinner up for good. The
  // effect now depends on the event only; showAlert is read through a ref.
  const showAlertRef = useRef(showAlert);
  showAlertRef.current = showAlert;
  // G2 #13 (2026-12-13, the user: "Yes"): the bin could not be read — say so
  // with Try again instead of "Your Recycle bin is empty" (a guest could think
  // their photos were gone). [Was: a pop-up, then the empty bin.]
  // The server's own reason when it gave one; else the connection line. A
  // refresh that fails while photos are already shown keeps them and says so
  // in a pop-up, as before (independent review, 2026-12-13).
  const [loadError, setLoadError] = useState<string | null>(null);
  const shownCountRef = useRef(0);
  shownCountRef.current = photos.length;
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const failed = (why: string) => {
      if (shownCountRef.current > 0) showAlertRef.current("Couldn't load", why);
      else setLoadError(why);
    };
    try {
      const data = await getRecycleBin(slug);
      if (data?.error || !Array.isArray(data?.photos)) { failed(typeof data?.error === 'string' && data.error ? data.error : "Couldn't load. Please check your connection."); return; }
      setPhotos(mineFirst(data.photos));
      setCanRestore(data?.canRestore !== false);
    } catch {
      failed("Couldn't load. Please check your connection.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => { load(); }, [load]);

  // ⭐ CANCEL: REFRESH ONLY IF PHOTOS CHANGED (2026-12-09, stage 2 — the user: "Yes" to
  // point 4, as the other photo screens since 2026-12-08). Cancel (also the phone's
  // back button and × while selecting) leaves select mode and stays in place, then
  // quietly reads the bin: a photo added or removed meanwhile (e.g. the Organiser
  // deleted another of your uploads) → the new list, from the top; nothing changed →
  // nothing moves. Never while selecting again / a photo is open full screen.
  const photosNowRef = useRef<RecycleBinPhoto[]>([]);
  photosNowRef.current = photos;
  const selectModeNowRef = useRef(false);
  selectModeNowRef.current = selectMode;
  const viewerOpenRef = useRef(false);
  viewerOpenRef.current = viewerIndex !== null;
  async function cancelWithCheck() {
    const shown = new Set(photosNowRef.current.map(p => p.id));
    setSelectMode(false);
    setSelected(new Set());
    try {
      const data = await getRecycleBin(slug);
      if (!data || data.error) return;
      const list: RecycleBinPhoto[] = data.photos ?? [];
      const changed = list.length !== shown.size || list.some(p => !shown.has(p.id));
      if (!changed || selectModeNowRef.current || viewerOpenRef.current) return;
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
      setPhotos(mineFirst(list));
      setCanRestore(data.canRestore !== false);
    } catch { /* no connection: stay as it is */ }
  }
  // Android back button while selecting: cancels select mode first; pressed again it
  // leaves (2026-12-09, the user: "Yes for all 5").
  useFocusEffect(useCallback(() => {
    if (!selectMode) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      void cancelWithCheck();
      return true;
    });
    return () => sub.remove();
  }, [selectMode])); // eslint-disable-line react-hooks/exhaustive-deps

  // ⛔ After a photo leaves the full-screen view (Delete permanently or
  // Restore) the view shows the photo now at the same position — the next one
  // — or the previous one when the last was removed (the user, 2026-11-01: it
  // once went BLANK). removeFromList keeps that index; the shared viewer draws
  // whatever photo is at its index, so no extra scrolling is needed any more.
  // An empty bin closes the view and shows "Your Recycle bin is empty".

  const removeFromList = (ids: string[]) => {
    const gone = new Set(ids);
    setPhotos(prev => {
      const next = prev.filter(p => !gone.has(p.id));
      setViewerIndex(i => (i === null ? null : next.length === 0 ? null : Math.min(i, next.length - 1)));
      return next;
    });
    setSelected(new Set());
  };

  async function restore(ids: string[]) {
    tripLine({ kind: 'button', op: 'restore', scr: 'recycle-bin', n: { n: ids.length } }); // ⏱ TRIP LOG
    if (ids.length === 0) return;
    if (!canRestore) {
      showAlert('Cannot restore', 'This event has expired. Only the Organiser can restore photos.');
      return;
    }
    setBusy(true);
    setBusyKind('restore');
    try {
      const result = await recycleBinRestore(slug, ids);
      const restored = result?.restored ?? [];
      const already = result?.alreadyInEvent ?? [];
      if (restored.length > 0) {
        markGalleryRestored(slug);
        removeFromList(restored);
      }
      if (result?.error) { showAlert('Error', result.error); return; }
      // 2026-12-16 (the user: "Yes to all"): say how many were restored too — some
      // restored + some already there: "Photos restored" with both counts; all
      // restored (from the grid): a short "n photos restored."; none: as before.
      const nPhotos = (n: number) => `${n} photo${n === 1 ? '' : 's'}`;
      if (already.length > 0 && restored.length > 0) {
        showAlert(
          'Photos restored',
          `${nPhotos(restored.length)} restored. ${nPhotos(already.length)} ${already.length === 1 ? 'is' : 'are'} already in the event, so ${already.length === 1 ? 'it stays' : 'they stay'} here.`,
        );
      } else if (already.length > 0) {
        showAlert(
          'Already in the event',
          already.length === 1
            ? 'This photo is already in the event.'
            : `${already.length} photos are already in the event.`,
        );
      } else if (restored.length > 0 && viewerIndex === null) {
        setSelectMode(false);
        showAlert('Photos restored', `${nPhotos(restored.length)} restored.`);
      }
    } catch {
      showAlert('Something went wrong', 'Please try again.');
    } finally {
      setBusy(false);
      setBusyKind(null);
    }
  }

  function deletePermanently(ids: string[]) {
    tripLine({ kind: 'button', op: 'delete-permanently', scr: 'recycle-bin', n: { n: ids.length } }); // ⏱ TRIP LOG
    if (ids.length === 0) return;
    showAlert(
      'Delete permanently?',
      'This cannot be undone.',
      [
        {
          text: 'Delete permanently', style: 'destructive', onPress: async () => {
            setBusy(true);
            setBusyKind('delete');
            try {
              const result = await recycleBinDeletePermanently(slug, ids);
              // ⭐ 2026-12-11 (the user: "Yes"): a long list stopped part-way —
              // the photos already deleted leave the list (like Restore's).
              if (result?.partial && Array.isArray(result.deleted) && result.deleted.length > 0) {
                removeFromList(result.deleted);
                showAlert('Not all photos were deleted', 'Some photos were deleted before something went wrong. Please try again for the rest.');
                return;
              }
              if (result?.failed) { showAlert('Something went wrong', 'Please try again.'); return; }
              if (result?.error) { showAlert('Error', result.error); return; }
              removeFromList(result?.deleted ?? ids);
              if (viewerIndex === null) setSelectMode(false);
            } catch {
              showAlert('Something went wrong', 'Please try again.');
            } finally {
              setBusy(false);
              setBusyKind(null);
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }

  function toggle(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // ⭐ READ-ONLY PHOTOS (2026-11-01, the user's yes): my uploads that the
  // Organiser or an Admin moved to the bin are shown with a tag, but only the
  // person who moved a photo there can Restore / Delete it — these cannot be
  // selected, and their full-screen view has no buttons.
  const isMine = (p: RecycleBinPhoto) => p.deletedBy !== 'organiser' && p.deletedBy !== 'admin';
  // "Deleted by Organiser" (no "the") so it fits one line (the user, 2026-11-01).
  const deletedByLabel = (p: RecycleBinPhoto) => (p.deletedBy === 'organiser' ? 'Deleted by Organiser' : 'Deleted by an Admin');
  // ⭐ WHO UPLOADED / WHO HANDED IT OVER (2026-11-01, the user's yes): the
  // full-screen info is always TWO lines (top may be empty), so the bottom
  // area keeps one height and the photo never moves when swiping.
  const viewerLines = (p: RecycleBinPhoto): [string, string] => {
    const days = daysLeftLabel(p.goneAt);
    if (!isMine(p)) return ['', `${deletedByLabel(p)} · ${days}`];
    if (p.handedOver) {
      const who = p.handedOverFromName ? `${p.handedOverFromName} (Admin)` : 'an Admin';
      return [p.uploaderName ? `Uploaded by ${p.uploaderName}` : '', `Deleted by ${who} · ${days}`];
    }
    if (p.uploaderName) return ['', `Uploaded by ${p.uploaderName} · ${days}`];
    return ['', days];
  };
  const mineIds = photos.filter(isMine).map(p => p.id);
  // The rows of the two parts, rebuilt only when the photos change (not on every drag tick).
  const binRowList = useMemo(() => binRows(photos), [photos]);
  const selectedIds = [...selected];
  const allSelected = mineIds.length > 0 && selected.size === mineIds.length;
  const current = viewerIndex !== null ? photos[viewerIndex] : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      {/* Full-screen card, as it has always looked (root Stack since 2026-11-01). */}
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.header}>
        <Text style={styles.title}>Recycle bin</Text>
        <TouchableOpacity onPress={() => { if (selectMode) { void cancelWithCheck(); return; } router.back(); }}>
          <Text style={styles.close}>×</Text>
        </TouchableOpacity>
      </View>
      {/* The user's wording, shortened 2026-10-31 ("everyone knows what
          Recycle bin is"). The event delete removes every photo, bin included. */}
      <Text style={styles.desc}>
        Deleted permanently after 30 days, or at once if the Organiser deletes the event.
      </Text>
      {/* ⭐ HOW MANY + WHO DELETED THEM (2026-12-09, the user: "it should also say how many
          photos are there in the bin and if deleted by Organiser/Admin/User" → "Yes for
          all 3"): e.g. "12 photos · 8 deleted by you · 3 by Organiser · 1 by an Admin";
          only the parts that are not 0, just "12 photos" when all are yours; none when
          the bin is empty. Counted from the list, so it follows Restore / Delete at once. */}
      {!loading && photos.length > 0 && <Text style={styles.countLine}>{binCountLine(photos)}</Text>}
      {!canRestore && (
        <Text style={styles.note}>This event has expired. Only the Organiser can restore photos.</Text>
      )}

      {loading ? (
        <View style={{ marginTop: sz(24) }}><WaitLine small onCancel={() => router.back()} /></View>
      ) : loadError && photos.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{loadError}</Text>
          <TouchableOpacity onPress={() => { void load(); }} style={{ marginTop: sz(12) }}>
            <Text style={{ color: Colors.accent, fontSize: sz(15), fontWeight: '600' }}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : photos.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>Your Recycle bin is empty</Text>
        </View>
      ) : (
        <>
          {/* ⭐ SELECT FIRST, DECIDE AFTER (the user, 2026-10-30): one Select
              button; in select mode the bar offers BOTH Restore and Delete
              permanently once photos are ticked. At the TOP, under the text,
              styled like Guest Uploads' select bar. */}
          {/* Select is ALWAYS shown, even when every photo here is read-only
              (the user, 2026-11-01: "The button should always be there"). */}
          {!selectMode ? (
            <View style={styles.btnRow}>
              <Pressable style={styles.selBtn} onPress={() => setSelectMode(true)}>
                <Text style={[styles.selBtnText, { color: Colors.white }]}>Select</Text>
              </Pressable>
            </View>
          ) : (
            // ⭐ The ONE select bar (components/SelectBar.tsx, 2026-12-09 stage 2), fixed at the
            // top as before. Delete before Restore (2026-11-10, the user); "Delete", not
            // "Delete permanently" (2026-10-30 — the long label wrapped the bar). Restore
            // after the event expired: dimmed but tappable, so its tap can say why.
            <SelectBar
              count={selected.size}
              allSelected={allSelected}
              onSelectAll={() => setSelected(allSelected ? new Set() : new Set(mineIds))}
              onCancel={() => { void cancelWithCheck(); }}
              actions={[
                { label: 'Delete', tone: 'danger', disabled: selected.size === 0 || busy, onPress: () => deletePermanently(selectedIds) },
                { label: 'Restore', tone: 'accent', disabled: selected.size === 0 || busy, dimmed: !canRestore, onPress: () => restore(selectedIds) },
              ]}
            />
          )}
          <View
            style={{ flex: 1 }}
            ref={listContainerRef}
            onLayout={() => {
              listContainerRef.current?.measure((_x, _y, _w, h, pageX, pageY) => {
                listLayoutRef.current = { x: pageX, y: pageY, h };
              });
            }}
          >
          <GestureDetector gesture={dragGesture}>
          {/* ⭐ TWO PARTS (2026-12-16, the user: "Yes to all"): "Deleted by you" + your
              photos, then "Deleted by Organiser / Admin (cannot be restored)" + theirs;
              a part with no photos shows nothing. Built as rows (binRows) so the headings
              can span the width; each row of 3 starts with the same 2-px gap above it. */}
          <FlatList
            ref={listRef}
            data={binRowList}
            keyExtractor={row => row.key}
            contentContainerStyle={{ paddingBottom: sz(16) }}
            renderScrollComponent={renderBinScroll} /* 2026-12-09: the shared UI-thread scroll view */
            onScroll={e => {
              scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
              setShowScrollTop(e.nativeEvent.contentOffset.y > 300);
              // While the UI thread scrolls under a still finger, tick what is under it now
              // (skipped while it is still the same photo) — as the Event screen (2026-12-09).
              if (autoScrollRef.current.isActive()) {
                const f = lastFingerRef.current;
                if (f) onDragUpdate(f.x, f.y);
              }
            }}
            scrollEventThrottle={16}
            onContentSizeChange={(_w, h) => { contentHeightRef.current = h; }}
            renderItem={({ item: row }) => {
              if (row.head) {
                return (
                  <View style={styles.partHead}>
                    <Text style={styles.partHeadText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{row.head}</Text>
                  </View>
                );
              }
              return (
                <View style={styles.gridRow}>
                  {(row.items ?? []).map(({ p: item, i: index }) => {
              const isSel = selected.has(item.id);
              const mine = isMine(item);
              return (
                <PhotoTile
                  key={item.id}
                  timed /* ⏱ TRIP LOG fix 4: viewing times */
                  photoId={item.id}
                  index={index}
                  thumbUrl={item.thumbUrl ?? item.displayUrl}
                  selecting={selectMode}
                  isSelected={isSel}
                  canSelect={mine}
                  // ⭐ The same tick and the same 0.35 s long press as the other three
                  // screens since 2026-12-09 (the user: "Yes for both"). [Was: its own larger
                  // gold tick and React Native's default 0.5 s long press.]
                  onPress={() => (selectMode ? (mine && toggle(item.id)) : setViewerIndex(index))}
                  onPressIn={() => { pressOpenedRef.current = false; }}
                  onLongPress={() => { if (!selectMode && mine) { pressOpenedRef.current = true; setSelectMode(true); toggle(item.id); } }}
                >
                  {/* The bin's own tags, moved unchanged into the shared tile (2026-12-09). */}
                  {/* Bottom-left, stacked: "Deleted by …" just above "N days
                      left" (the user, 2026-11-01). */}
                  <View style={styles.bottomTags}>
                    {!mine && (
                      <View style={styles.tagPill}>
                        <Text style={styles.byText} numberOfLines={1}>{deletedByLabel(item)}</Text>
                      </View>
                    )}
                    {/* Someone else's upload that I deleted: who uploaded it
                        (2026-11-01). Cut with … if long. */}
                    {mine && !!item.uploaderName && (
                      <View style={styles.tagPill}>
                        <Text style={styles.byText} numberOfLines={1}>By {item.uploaderName}</Text>
                      </View>
                    )}
                    <View style={styles.tagPill}>
                      <Text style={styles.daysText}>{daysLeftLabel(item.goneAt)}</Text>
                    </View>
                  </View>
                  {/* 🔒 ALWAYS on a read-only photo, in the tick circle's
                      corner (the user, 2026-11-01). NOT greyed out: dimmed
                      means BLOCKED and nothing else (convention 2026-10-21). */}
                  {!mine && (
                    <View style={styles.lock}>
                      <AppIcon name="lock" style={styles.lockText} />
                    </View>
                  )}
                  {/* Handed over to me (the Organiser) from an Admin's bin
                      (2026-11-01): top-left — top-right is the tick / lock. */}
                  {mine && item.handedOver && (
                    <View style={styles.fromAdmin}>
                      <Text style={styles.byText}>From Admin</Text>
                    </View>
                  )}
                </PhotoTile>
              );
                  })}
                </View>
              );
            }}
          />
          </GestureDetector>
          <ScrollTopButton
            visible={showScrollTop}
            bottom={4}
            onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
          />
          </View>
        </>
      )}

      {busy && (
        <View style={styles.busy}>
          <ActivityIndicator color={Colors.accent} size="large" />
        </View>
      )}

      {/* Full-screen photo — the ONE shared piece (components/PhotoLightbox.tsx,
          2026-11-08): the same top bar as the other screens, no top buttons;
          the bin's own two lines + Restore / Delete permanently below
          (decided 2026-11-01). Alerts drawn inside it so they are not hidden. */}
      <PhotoLightbox
        visible={viewerIndex !== null}
        onLoadingChange={l => perfView.fullLoading(l)} /* ⏱ TRIP LOG fix 4 */
        onClose={() => setViewerIndex(null)}
        items={photos}
        index={viewerIndex ?? 0}
        onIndexChange={setViewerIndex}
        getKey={p => p.id}
        getUri={p => p.displayUrl}
        busy={busy ? (busyKind ?? 'delete') : null}
        footer={current ? (
            <View style={[styles.viewerBar, { paddingBottom: 16 + insets.bottom }]}>
              {/* Always two lines (the top one may be blank) — one height for
                  every photo, so the photo does not move when swiping. */}
              <View style={{ gap: sz(2) }}>
                <Text style={styles.viewerDays} numberOfLines={1}>{viewerLines(current)[0] || ' '}</Text>
                <Text style={styles.viewerDays} numberOfLines={1}>{viewerLines(current)[1]}</Text>
              </View>
              {/* ⛔ The button row is ALWAYS laid out, so the bottom area is
                  one height for every photo and the photo never moves up or
                  down when swiping (the user, 2026-11-01). On a read-only
                  photo it is invisible and cannot be tapped. */}
              <View
                collapsable={false} /* Android: never rebuilt when its opacity switches (2026-12-18, as event.tsx) */
                style={[styles.barRow, !isMine(current) && { opacity: 0 }]}
                pointerEvents={isMine(current) ? 'auto' : 'none'}
              >
                {/* Delete on the LEFT, Restore on the RIGHT (2026-11-10, the user). */}
                <TouchableOpacity
                  style={[styles.deleteBtn, busy && { opacity: 0.4 }]}
                  disabled={busy || !isMine(current)}
                  onPress={() => deletePermanently([current.id])}
                >
                  <Text style={styles.deleteText}>Delete permanently</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.restoreBtn, (busy || !canRestore) && { opacity: 0.4 }]}
                  disabled={busy || !isMine(current)}
                  onPress={() => restore([current.id])}
                >
                  <Text style={styles.restoreText}>Restore</Text>
                </TouchableOpacity>
              </View>
            </View>
          
        ) : <View />}
        overlays={viewerIndex !== null ? alertOverlay : null}
      />

      {viewerIndex === null && alertOverlay}
    </View>
  );
}

// "12 photos · 8 deleted by you · 4 deleted by Organiser / Admin" (2026-12-16, the user:
// "Yes to all" — Organiser and Admin together; just "12 photos" when all are yours).
// [Was (2026-12-09): "12 photos · 8 deleted by you · 3 by Organiser · 1 by an Admin".]
function binCountLine(list: RecycleBinPhoto[]): string {
  const others = list.filter(p => !binMine(p)).length;
  const mine = list.length - others;
  const parts = [`${list.length} photo${list.length === 1 ? '' : 's'}`];
  if (others === 0) return parts[0];
  if (mine > 0) parts.push(`${mine} deleted by you`);
  parts.push(`${others} deleted by Organiser / Admin`);
  return parts.join(' · ');
}

// The same test as isMine on the screen: a photo the Organiser or an Admin moved
// here is read-only; everything else is this person's (incl. the Organiser's
// "From Admin" photos, which the Organiser can restore — the user, 2026-12-16).
function binMine(p: RecycleBinPhoto): boolean {
  return p.deletedBy !== 'organiser' && p.deletedBy !== 'admin';
}
// Your photos first, then the others, each in the order the server sent them.
function mineFirst(list: RecycleBinPhoto[]): RecycleBinPhoto[] {
  return [...list.filter(binMine), ...list.filter(p => !binMine(p))];
}
// The heading's fixed height — the drag maths above counts on it (protected item 5).
// 2026-12-16: 44 (was 34) for the bigger heading, the Event screen's date-heading style.
const HEAD_H = 44;
type BinRow = { key: string; head?: string; items?: { p: RecycleBinPhoto; i: number }[] };
// The rows the list draws: a heading per part that has photos, then rows of 3.
// `i` is the photo's place in `photos` (yours first), used by the viewer and the drag.
function binRows(list: RecycleBinPhoto[]): BinRow[] {
  const rows: BinRow[] = [];
  const nMine = list.filter(binMine).length;
  const part = (from: number, to: number, head: string, key: string) => {
    if (to <= from) return;
    if (head) rows.push({ key: `h-${key}`, head });
    for (let s = from; s < to; s += COLS) {
      rows.push({ key: `r-${key}-${s}`, items: list.slice(s, Math.min(s + COLS, to)).map((p, k) => ({ p, i: s + k })) });
    }
  };
  // "Deleted by you" only when the other part is there too (2026-12-16, the user: "Yes to
  // all" — the Organiser's bin never has another part: "why do we need a heading at all").
  if (nMine === list.length) part(0, nMine, '', 'mine'); else part(0, nMine, 'Deleted by you', 'mine');
  part(nMine, list.length, 'Deleted by Organiser / Admin (cannot be restored)', 'others');
  return rows;
}

const styles = ScaledSheet.create({
  partHead: { height: HEAD_H, justifyContent: 'flex-end', paddingHorizontal: 12, paddingBottom: 6 },
  // The Event screen's date-heading style (app/event.tsx dateHeaderText) — the user,
  // 2026-12-16: "a little bigger and bold". [Was: 13, '600', grey.]
  partHeadText: { fontSize: 15, fontWeight: '700', color: Colors.white },
  gridRow: { flexDirection: 'row', gap: GRID_GAP, marginTop: GRID_GAP },
  countLine: { fontSize: 12, color: '#666', paddingHorizontal: 16, paddingBottom: 8 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 0.5, borderBottomColor: '#222' },
  title: { fontSize: 18, fontWeight: '700', color: Colors.white },
  close: { fontSize: 28, color: Colors.textMuted, paddingHorizontal: 4 },
  desc: { fontSize: 13, color: Colors.textMuted, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, lineHeight: 19 },
  note: { fontSize: 13, color: Colors.accent, paddingHorizontal: 16, paddingBottom: 8, lineHeight: 19 },
  empty: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: Colors.white, marginBottom: 8 },
  emptyText: { fontSize: 14, color: Colors.textMuted, textAlign: 'center', lineHeight: 20 },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // thumb: { width: '100%', height: '100%', backgroundColor: '#1A1A1A' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // thumbSelected: { opacity: 0.6 },
  byText: { fontSize: 10, fontWeight: '600', color: Colors.white },
  bottomTags: { position: 'absolute', left: 5, right: 5, bottom: 5, alignItems: 'flex-start', gap: 3 },
  tagPill: { backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, maxWidth: '100%' },
  fromAdmin: { position: 'absolute', top: 6, left: 6, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  daysText: { fontSize: 10, color: Colors.white, fontWeight: '600' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // check: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: Colors.white, backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // checkOn: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  lock: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  lockText: { fontSize: 11 },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // checkMark: { fontSize: 13, fontWeight: '800', color: Colors.background },
  // Same sizes as Guest Uploads' select bar (app/guest-uploads.tsx styles).
  btnRow: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8 },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 2, the shared components/SelectBar.tsx): selectBar, selectCount, selectBarBtns. [selBtn + selBtnText stay: the "Select" button.]
  selectBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, backgroundColor: Colors.background, gap: 8 },
  selectCount: { fontSize: 22, fontWeight: '500', color: Colors.white, lineHeight: 24 },
  selectBarBtns: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' },
  selBtn: { borderWidth: 0.5, borderColor: '#333', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9 },
  selBtnText: { fontSize: 13, color: Colors.textMuted },
  barRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  restoreBtn: { flex: 1, backgroundColor: Colors.accent, borderRadius: 12, paddingVertical: 13, alignItems: 'center', borderColor: Colors.accent, ...PAGE_BUTTON },
  restoreText: { fontSize: 15, fontWeight: '700', color: Colors.background, ...PAGE_BUTTON_TEXT },
  // Solid red, bold white text (2026-11-10, the user's "Yes") — like Continue.
  deleteBtn: { flex: 1, backgroundColor: Colors.danger, borderRadius: 12, paddingVertical: 13, alignItems: 'center', borderColor: Colors.danger, ...PAGE_BUTTON },
  deleteText: { fontSize: 15, fontWeight: '800', color: '#fff', ...PAGE_BUTTON_TEXT },
  busy: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
  viewerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 8 },
  viewerCounter: { fontSize: 15, color: Colors.white, fontWeight: '600' },
  viewerBar: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  viewerDays: { fontSize: 13, color: Colors.textMuted, textAlign: 'center' },
// KEEP as written (2026-12-18, the size rule — constants/scale.ts): gridRow + partHead's height = drag-to-select maths (GRID_GAP, HEAD_H).
}, { gridRow: true, partHead: ['height'] });
