import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile): also imported here until then — memo, forwardRef
import {
  View, Text, TouchableOpacity, Pressable, StyleSheet,
  ActivityIndicator, Dimensions, Platform, Modal, Image, BackHandler,
} from 'react-native';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
// import { Image as ExpoImage } from 'expo-image';
import LogoScreen, { LogoWait, useLogoCover } from '../components/LogoScreen';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useSharedValue, useAnimatedStyle, withSpring, runOnJS } from 'react-native-reanimated';
import { FlashList, FlashListRef } from '@shopify/flash-list';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused on this screen since the shared UI-thread scroller, lib/useUiDragAutoScroll.tsx):
// import { createDragAutoScroll, type DragAutoScroll } from '../lib/dragAutoScroll';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
// import { LongPressPulse, type PulseHandle } from '../components/LongPressPulse';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import * as SecureStore from 'expo-secure-store';
import * as MediaLibrary from 'expo-media-library';
// ⏸ DEAD 2026-11-08 — review after 2027-01-08; delete ONLY after the user confirms
// (project_prelaunch_tidyup.md). Unused since the iPhone save chain moved to lib/photoSave.ts.
// let PhotoSaver: { saveToPhotos: (fileUri: string, dateTakenMs: number, albumName: string) => Promise<string | null> } | null = null;
// try { PhotoSaver = require('photo-saver').default; } catch {}
import { findMyPhotos, findMyPhotosOpen, describeSkippedPhotos, isPhotoGoneError, DownloadCancelled, isDownloadCancelled } from '../lib/api';
import { chooseZip } from '../lib/zipChoice';
import { downloadZips } from '../lib/zipDownload';
import { SkippedPhotosViewer } from '../components/SkippedPhotosViewer';
import { usePhotoUrls, idsAroundRows } from '../lib/usePhotoUrls';
import PhotoLightbox from '../components/PhotoLightbox';
import PhotoActionRow from '../components/PhotoActionRow';
import { savePhotoToPhone, sharePhoto, androidFolderName } from '../lib/photoSave';
import { useAppPermission } from '../lib/permissions';
import { API_BASE_URL } from '../constants/config';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import { useAlert } from '../lib/useAlert';
import { photosRemovedSince, photosRemovedSoFar } from '../lib/galleryRefresh';
import { useReportMarks } from '../lib/useReportMarks';
import { useReportPhoto } from '../lib/useReportPhoto';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
// import ReportedMark from '../components/ReportedMark';
import { useUiDragAutoScroll } from '../lib/useUiDragAutoScroll';
import ScrollTopButton from '../components/ScrollTopButton';
import DateCircle from '../components/DateCircle';
import SelectBar from '../components/SelectBar';
import GalleryCountLine from '../components/GalleryCountLine';
import PhotoTile from '../components/PhotoTile';
import { GRID_GAP, GRID_THUMB_SIZE } from '../lib/photoGrid';
import { readPhotoOrder, inPhotoOrder, orderWords, type PhotoOrder } from '../lib/photoOrder';
import { BackArrow } from '../components/NavIcons';
import { useBackDuringDownload, stopDownloadNow } from '../lib/downloadBack';
import { photoDateLabel } from '../lib/dateLabel';
import { PAGE_BUTTON, PAGE_BUTTON_TEXT, QUIET_BUTTON, QUIET_BUTTON_FILL } from '../constants/buttons';
import { ScaledSheet, sz } from '../constants/scale';
import { tripLine } from '../lib/tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip
import { reportPerf, perfView } from '../lib/perf'; // ⏱ TEMPORARY — remove before the launch

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const OVAL_W = SCREEN_WIDTH * 0.65;
const OVAL_H = SCREEN_WIDTH * 0.85;
const COLS = 3;
// The grid size: the ONE shared place since 2026-12-09 (lib/photoGrid.ts), the Event screen's
// numbers ([universal-grid] decision 1). Was: Math.floor((SCREEN_WIDTH - GAP * (COLS + 1)) / COLS)
// with padding at both sides — 2 px smaller, and the drag's column maths (which does not count
// that padding) could pick the next photo within 2 px of a column edge.
const GAP = GRID_GAP;
const THUMB_SIZE = GRID_THUMB_SIZE;
const JPG_LIMIT = 40;

// download_name: the ONE download name from the server (2026-11-08); missing → that photo's download fails.
// mine: this person uploaded it (from the server, 2026-11-30). ⛔ Missing =
// unknown, never "not yours": then there is no Report button.
type Photo = { id: string; taken_at: string; uploaded_by_name?: string; download_name?: string | null; mine?: boolean };
// Plan C: a row counts as "on screen" as soon as any of it shows.
const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 1, minimumViewTime: 100 };
// 'loading' = asking the server for this person's saved results; 'consent' =
// the Agree screen before the first selfie in an event (2026-11-10).
type Mode = 'loading' | 'consent' | 'camera' | 'searching' | 'results';

type ListItem =
  | { type: 'section_header'; label: string; count: number; sub: string; key: string }
  | { type: 'date_header'; date: string; ids: string[]; key: string }
  | { type: 'photo_row'; ids: string[]; startIndex: number; key: string };

// ⭐ 2026-12-02 (the user: "Yes to both"): the YEAR is shown when it is not
// this year (India time) — "9 Oct 2008"; this year's photos stay "2 Dec".
// [2026-12-18: moved, unchanged, to the shared lib/dateLabel.ts]
const formatDateLabel = (iso: string) => (iso ? photoDateLabel(iso) : '');

// The photo tile: since 2026-12-09 the ONE shared tile, components/PhotoTile.tsx
// ([universal-grid] stage 1). This screen's own Thumb was replaced by it.

export default function MyPhotosScreen() {
  const params = useLocalSearchParams<{
    slug: string; adminPhone: string; userMobile: string;
    eventName: string; totalPhotos: string; photographers?: string;
  }>();
  // ⭐ Photographer's photos event (2026-11-11, the user): results in the
  // photographer's order as the server sends them — one list, no date headings.
  const photographerOrder = params.photographers === '1';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showAlert, alertOverlay, isAlertVisible, backAlert } = useAlert();
  // Photo permission before a full-screen Download, as on the Event screen (2026-11-08).
  const { requestAppPermission, primingOverlay } = useAppPermission();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [cameraReady, setCameraReady] = useState(false);

  const [mode, setMode] = useState<Mode>('loading');
  // True once results have been shown, so the camera's ← goes back to them
  // (Search again) instead of leaving the screen.
  const hasResultsRef = useRef(false);

  const [photos, setPhotos] = useState<Photo[]>([]);
  // The Photo order chosen on the Event screen (lib/photoOrder.ts, 2026-12-10), read at each load.
  const [sortOrder, setSortOrder] = useState<PhotoOrder>('desc');
  const [otherPhotos, setOtherPhotos] = useState<Photo[]>([]);
  // Face search progress: the search runs in chunks; "found" drives the
  // "N found" line under "Searching…" (B4, face codes step 7).
  const [searchProgress, setSearchProgress] = useState<{ checked: number; total: number; found: number } | null>(null);
  // 2026-12-05 (fix 2): Cancel the running face search. The flag stops the
  // chunk loop; the controller aborts the chunk in flight at once.
  const cancelSearchRef = useRef(false);
  const searchAbortRef = useRef<AbortController | null>(null);
  // Point 49 (d) (2026-12-18, the user: "Yes to all"): ← on the opening spinner leaves
  // at once; a late answer then does nothing (no Agree pop-up, no second "back").
  const leftOpeningRef = useRef(false);
  // ⭐ 2026-12-11 (the user: "Yes to both" — overnight report low item #11):
  // leaving the screen mid-search (Android Back, an iPhone swipe back) stops
  // the search exactly as Cancel does, so no more face checks are asked for.
  // ⛔ A hook: it stays up here, above every early return (rule X29).
  useEffect(() => () => {
    cancelSearchRef.current = true;
    searchAbortRef.current?.abort();
  }, []);
  // B9 (2026-11-04, the user's yes): the search covers scanned photos only;
  // `preparing` = photos not searched yet (still being scanned), shown on the
  // results screen so the guest knows to search again in a few minutes.
  const [preparing, setPreparing] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [downloadMode, setDownloadMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [actionLoading, setActionLoading] = useState(false);
  // Download dialog, identical to the Event screen's: the pill spinner alone
  // gave no idea how far along a download was (user, 2026-10-08).
  const [downloadingBulk, setDownloadingBulk] = useState(false);
  // Named downloadKind: this screen already has a boolean `downloadMode`
  // for the selection mode, which is a different thing entirely.
  const [downloadKind, setDownloadKind] = useState<'jpg' | 'zip'>('jpg');
  const [downloadProgress, setDownloadProgress] = useState({ current: 0, total: 0 });
  // ZIP only: null while the server builds it (spinner), bytes once it downloads (bar).
  const [zipBytes, setZipBytes] = useState<{ received: number; total: number } | null>(null);
  const downloadCancelledRef = useRef(false);
  // ⛔ CANCELLING A ZIP NEEDS BOTH OF THESE, not just the flag above.
  // The flag is only read BETWEEN parts, so on its own it did nothing during
  // a part and nothing at all on the last one (reported 2026-10-18).
  // `zipAbortRef` stops the server call; `zipTaskRef` stops the transfer.
  // Mirrors event.tsx, the master — change all three together.
  const zipAbortRef = useRef<AbortController | null>(null);
  const zipTaskRef = useRef<{ cancelAsync: () => Promise<void> } | null>(null);
  // Android Back during a bulk download asks "Stop download?" (lib/downloadBack.ts, point 37).
  const { backDuringDownload, askStopDownload } = useBackDuringDownload(downloadingBulk, isAlertVisible, showAlert, () => stopDownloadNow(downloadCancelledRef, zipAbortRef, zipTaskRef));
  // The "Missing from download" viewer (components/SkippedPhotosViewer.tsx), opened
  // by View after a ZIP — 2026-12-07, [universal-zip] (a), the user's "Yes".
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [skippedViewerVisible, setSkippedViewerVisible] = useState(false);
  // Lightbox single-photo download/share. actionLoading only DISABLED the
  // buttons, which do not grey out — so a tap looked ignored (user,
  // 2026-10-08). This drives the same overlay the Event screen shows.
  const [lightboxBusy, setLightboxBusy] = useState<null | 'download' | 'share'>(null);

  // Same approach as the Event screen: one effect keyed on the busy flags, so
  // every long job is covered and the lock is always released. The two
  // download paths here never had keep-awake at all, which is why the screen
  // dimmed mid-download (user, 2026-10-08). 'searching' is the face search.
  useEffect(() => {
    if (downloadingBulk || mode === 'searching') {
      activateKeepAwakeAsync();
      return () => { deactivateKeepAwake(); };
    }
  }, [downloadingBulk, mode]);
  const [lightboxVisible, setLightboxVisible] = useState(false);
  // iPhone only: the logo over this screen while the full-screen photo closes
  // on the way to Reported Photos (components/LogoScreen.tsx).
  const [logoCover, showLogoCover] = useLogoCover();
  // Mirrors lightboxVisible for code that reads it AFTER an await — the state a
  // function captured when it started is always "open". See
  // handleLightboxShare, and the fuller note in event.tsx.
  const lightboxVisibleRef = useRef(false);
  useEffect(() => { lightboxVisibleRef.current = lightboxVisible; }, [lightboxVisible]);

  const [lightboxIndex, setLightboxIndex] = useState(0);

  // Drag select refs
  const photoRefsMap = useRef<Map<string, View>>(new Map());
  const longPressAnchorRef = useRef<{ anchorFlatIndex: number; anchorContentY: number } | null>(null);
  // ⭐ DRAG LIKE THE EVENT SCREEN (2026-12-08, the user's "Yes"; test 4: "I have to
  // select the first photo and then remove my finger and drag"): a drag works as soon
  // as select mode is on — no first tap needed — and a long press followed by a slide
  // in one motion keeps SELECTING. Same refs as app/event.tsx (selectionActiveRef,
  // pressOpenedSelectRef); the gesture stays ALWAYS on (protected item 5: never
  // switched on while a finger is down) and does nothing outside select mode.
  const selectionActiveRef = useRef(false);
  const pressOpenedSelectRef = useRef(false);
  const committedSelectionRef = useRef<Set<string>>(new Set());
  const dragAnchorIndexRef = useRef<number | null>(null);
  // ⭐ The photo the drag last reached + where the finger is (2026-12-09,
  // [drag-scroll-smooth], the user: "Yes"; protected item 5) — as the Event screen:
  // while the finger (or the list scrolling under it) stays on the SAME photo the
  // selection is not rebuilt; the list's scroll reports re-check the photo under it.
  const lastDragIndexRef = useRef<number | null>(null);
  const lastFingerRef = useRef<{ x: number; y: number } | null>(null);
  const dragModeRef = useRef<'select' | 'deselect' | null>(null);
  const flatListLayoutRef = useRef({ x: 0, y: 0, h: 0 });
  const contentHeightRef = useRef(0); // the list's full height (scroll while dragging)
  const flatListContainerRef = useRef<any>(null);
  const scrollOffsetRef = useRef(0);
  const accumulatedHeights = useRef<Record<string, number>>({});
  // ⭐ 2026-12-08 ([event-scroll-change] point 3, the user's "Yes"): the gallery
  // heading you are scrolling through stays pinned at the top of the photos
  // (Photo Gallery, then Other Photos Gallery) — the Event screen's way.
  const [pinnedHeaderKey, setPinnedHeaderKey] = useState<string | null>(null);
  const pinnedHeaderKeyRef = useRef<string | null>(null);

  // ⭐ The lightbox's swipe / zoom / swipe-down gestures moved to the ONE shared
  // viewer, components/PhotoViewer.tsx (2026-11-05, the user's "Yes" — memory
  // project_download_progress_ui, UNIVERSAL VIEWER). Same rules (protected
  // item 5): direction locked once (dragAxis), 50 px sideways, zoom gating,
  // swipe-down 100 px / flick, blocked while busy, reset on every photo change.
  const listDataRef = useRef<ListItem[]>([]);
  // Needed to bring the grid to the photo the lightbox closed on.
  const listRef = useRef<FlashListRef<ListItem>>(null);
  // ⭐ The ↑ Top button (2026-12-09, [top-button-all], the user: "Yes"): shown once the list
  // is scrolled down (over 300 points) — the shared components/ScrollTopButton.tsx.
  const [showScrollTop, setShowScrollTop] = useState(false);

  const slug = params.slug;
  const eventName = params.eventName || slug;
  const adminPhone = params.adminPhone || undefined;
  const userMobile = params.userMobile || undefined;
  // Logged-in number for downloads/links; the server decides the role
  const idPhone = userMobile ?? adminPhone;
  // ⛔ Image addresses load AS NEEDED (2026-10-29, plan C) — see lib/usePhotoUrls.ts.
  // Called here, below slug and idPhone, which it needs; above every early return.
  const { urls: photoUrls, request: requestUrls } = usePhotoUrls(slug, () => idPhone);
  const totalPhotos = parseInt(params.totalPhotos ?? '0', 10);

  // ⭐ REPORT A PHOTO (2026-11-30, the user's yes) — the same pieces as the
  // Event screen; the rules and words are in lib/reports.ts. ⛔ Every hook here
  // is above the early returns (reference_hook_order_check.py).
  const { role: reportRole, marks: reportMarks, reload: reloadReportMarks, noteReported } = useReportMarks(slug);
  const { buttonFor: reportButton, reportOverlay, reportOpen, backReport } = useReportPhoto({
    slug,
    role: reportRole,
    marks: reportMarks,
    showAlert,
    onReported: noteReported,
    onRefused: reloadReportMarks,
    onOpenReported: photoId => {
      // 2026-12-04 (the user: "Yes to all"): Reported Photos is opened FIRST and the
      // full-screen photo closed after, so its fade shows the logo screen there,
      // not this screen for a moment.
      if (lightboxVisibleRef.current) showLogoCover(); // current value: Delete calls this after a wait
      router.push({ pathname: '/reported-photos', params: { slug, photoId } });
      setLightboxVisible(false); // so nothing covers the new page
    },
  });
  // Android's back button closes only what is on top (S11).
  // An error on top of the report pop-up (its note is kept): back must not close
  // the pop-up hidden under it. Inside the full-screen photo the phone asks only
  // this rule. Every other pop-up works as before.
  const backTop = (): boolean => (isAlertVisible && reportOpen) || backReport();
  // Photos removed in Reported Photos: taken out (and unticked) once on return.
  const removedReadRef = useRef(photosRemovedSoFar());
  useFocusEffect(useCallback(() => {
    const gone = new Set(photosRemovedSince(slug, removedReadRef.current));
    removedReadRef.current = photosRemovedSoFar();
    if (gone.size === 0) return;
    setPhotos(prev => prev.filter(p => !gone.has(p.id)));
    setOtherPhotos(prev => prev.filter(p => !gone.has(p.id)));
    setSelected(prev => new Set([...prev].filter(id => !gone.has(id))));
  }, [slug]));
  // Android back button while selecting: cancels select mode first, with the same
  // check as Cancel; pressed again it leaves (2026-12-09, the user: "Yes for all 5").
  const backTopNowRef = useRef(backTop);
  backTopNowRef.current = backTop;
  const backAlertNowRef = useRef(backAlert); // the pop-up open NOW (one pop-up can replace another)
  backAlertNowRef.current = backAlert;
  useFocusEffect(useCallback(() => {
    if (!downloadMode) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (backTopNowRef.current()) return true; // a pop-up on top closes first (as event.tsx)
      if (isAlertVisible) { backAlertNowRef.current(); return true; } // Back = the pop-up's Cancel (this step is asked before the pop-up's own)
      if (backDuringDownload()) return true; // downloading: ask first (lib/downloadBack.ts)
      void cancelWithCheck();
      return true;
    });
    return () => sub.remove();
  }, [downloadMode, isAlertVisible])); // eslint-disable-line react-hooks/exhaustive-deps
  // The photos shown NOW — Cancel's check also runs after a download (2026-12-09),
  // from a ZIP's finish step set up before the download started.
  const photosNowRef = useRef<Photo[]>([]);
  photosNowRef.current = [...photos, ...otherPhotos];
  const listExtraData = useMemo(() => ({ photoUrls, reportMarks }), [photoUrls, reportMarks]);

  const allIds = useMemo(() => [
    ...photos.map(p => p.id),
    ...otherPhotos.map(p => p.id),
  ], [photos, otherPhotos]);

  const totalFound = allIds.length;

  const listItems = useMemo((): ListItem[] => {
    const items: ListItem[] = [];

    // Photographer's photos event: one list straight through, the server's order.
    if (photographerOrder) {
      const all = [...photos, ...otherPhotos].map(p => p.id);
      if (all.length > 0) {
        items.push({ type: 'section_header', label: 'Photo Gallery', count: all.length,
          sub: '(in file-name order)', key: 'header_main' });
        for (let i = 0; i < all.length; i += COLS) {
          items.push({ type: 'photo_row', ids: all.slice(i, i + COLS), startIndex: i, key: `row_pp_${i}` });
        }
      }
      listDataRef.current = items;
      return items;
    }

    if (photos.length > 0) {
      items.push({ type: 'section_header', label: 'Photo Gallery', count: photos.length,
        sub: `(grouped by date · ${orderWords(sortOrder)})`, key: 'header_main' });
      const groups: { date: string; ids: string[] }[] = [];
      for (const p of photos) {
        const d = formatDateLabel(p.taken_at);
        const last = groups[groups.length - 1];
        if (last && last.date === d) last.ids.push(p.id);
        else groups.push({ date: d, ids: [p.id] });
      }
      let globalIdx = 0;
      // ⭐ Keys (2026-12-02): two groups with the same heading shared a key and
      // the list drew a row blank (SR Test). The heading now has the year; a
      // heading that comes back a second time gets _2, _3 … (keys stay stable).
      const seenMain = new Map<string, number>();
      for (const g of groups) {
        const n = (seenMain.get(g.date) ?? 0) + 1; seenMain.set(g.date, n);
        const gk = n === 1 ? g.date : `${g.date}_${n}`;
        items.push({ type: 'date_header', date: g.date, ids: g.ids, key: `date_main_${gk}` });
        for (let i = 0; i < g.ids.length; i += COLS) {
          items.push({ type: 'photo_row', ids: g.ids.slice(i, i + COLS), startIndex: globalIdx + i, key: `row_main_${gk}_${i}` });
        }
        globalIdx += g.ids.length;
      }
    }

    if (otherPhotos.length > 0) {
      // ⚠ A DIFFERENT SUBTITLE ON PURPOSE. These photos are in this section
      // precisely because their date is not trustworthy, so claiming they are
      // "grouped by date" would be untrue. Same wording the Event screen uses.
      // Shown name "Other Photos" since 2026-12-10 (was "Other Photos Gallery"; code keeps `other`).
      items.push({ type: 'section_header', label: 'Other Photos', count: otherPhotos.length,
        sub: `(no camera date — sorted by the date\non the phone · ${orderWords(sortOrder)})`, key: 'header_other' });
      const groups: { date: string; ids: string[] }[] = [];
      const mainCount = photos.length;
      for (const p of otherPhotos) {
        const d = formatDateLabel(p.taken_at);
        const last = groups[groups.length - 1];
        if (last && last.date === d) last.ids.push(p.id);
        else groups.push({ date: d, ids: [p.id] });
      }
      let globalIdx = mainCount;
      const seenOther = new Map<string, number>();
      for (const g of groups) {
        const n = (seenOther.get(g.date) ?? 0) + 1; seenOther.set(g.date, n);
        const gk = n === 1 ? g.date : `${g.date}_${n}`;
        items.push({ type: 'date_header', date: g.date, ids: g.ids, key: `date_other_${gk}` });
        for (let i = 0; i < g.ids.length; i += COLS) {
          items.push({ type: 'photo_row', ids: g.ids.slice(i, i + COLS), startIndex: globalIdx + i, key: `row_other_${gk}_${i}` });
        }
        globalIdx += g.ids.length;
      }
    }

    listDataRef.current = items;
    return items;
  }, [photos, otherPhotos, photographerOrder, sortOrder]);

  // Which gallery heading has reached the top: the last one at or above the
  // scroll position, measured from the rows' real heights (as getPhotoIndexAtPosition).
  // ⭐ ONE HEIGHT RULE (2026-12-08, the user: "check for all screens so we do not have to
  // do this change again"): EVERY sum of list heights on this screen goes through
  // estimatedHeight — a piece not drawn yet is never 0. The memory audit fails if a
  // sum here reads the measured heights any other way (reference_memory_forensics.py).
  // Review fix 2 (2026-12-08): a heading not drawn yet (e.g. after closing the
  // full-screen photo jumped the list) is not 0 high — use the height of one of
  // its kind that was measured, else a typical height.
  function estimatedHeight(item: ListItem, measured: Record<string, number>): number {
    const h = accumulatedHeights.current[item.key];
    if (h !== undefined) return h;
    if (item.type === 'photo_row') return THUMB_SIZE + GAP;
    return measured[item.type] ?? (item.type === 'date_header' ? 40 : 64);
  }
  function measuredByType(items: ListItem[]): Record<string, number> {
    const m: Record<string, number> = {};
    for (const it of items) {
      const h = accumulatedHeights.current[it.key];
      if (h !== undefined && m[it.type] === undefined) m[it.type] = h;
    }
    return m;
  }

  // ⭐ ROW POSITIONS FROM THE LIST ITSELF (2026-12-08, the user's "Yes" after the
  // online check: the iPhone and Samsung galleries ask the grid which photo is under
  // the finger — UICollectionView indexPathForItem(at:), RecyclerView
  // findChildViewUnder — they never add up heights). FlashList 2 knows where it has
  // drawn, or will draw, every item (getLayout; position on the scroll = its y +
  // getFirstItemOffset, the same sum its own scrollToIndex uses), so the answer always
  // matches the screen — also after the list changed shape (Delete mode hiding
  // photos, My uploads, new photos). estimatedHeight is only the backup for a moment
  // the list has no position yet. Stops once past untilY.
  function listPositions(items: ListItem[], untilY = Infinity): { y: number; h: number }[] {
    const list = listRef.current as unknown as {
      getLayout?: (i: number) => { y: number; height: number } | undefined;
      getFirstItemOffset?: () => number;
    } | null;
    const first = list?.getFirstItemOffset?.() ?? 0;
    const measured = measuredByType(items);
    const out: { y: number; h: number }[] = [];
    let run = 0;
    for (let i = 0; i < items.length; i++) {
      let l: { y: number; height: number } | undefined;
      try { l = list?.getLayout?.(i); } catch { l = undefined; }
      const pos = l && Number.isFinite(l.y) && Number.isFinite(l.height) && l.height > 0
        ? { y: first + l.y, h: l.height }
        : { y: run, h: estimatedHeight(items[i], measured) };
      out.push(pos);
      run = pos.y + pos.h;
      if (pos.y > untilY) break;
    }
    return out;
  }
  function syncPinnedHeader() {
    const y = scrollOffsetRef.current;
    let key: string | null = null;
    // Where the list itself has drawn each heading (listPositions, 2026-12-08).
    const pos = listPositions(listItems, y);
    for (let i = 0; i < pos.length; i++) {
      if (pos[i].y > y) break;
      const item = listItems[i];
      if (item.type === 'section_header') key = item.key;
    }
    // At the very top the heading is in its own place: nothing pinned.
    if (y <= 0) key = null;
    if (pinnedHeaderKeyRef.current !== key) {
      pinnedHeaderKeyRef.current = key;
      setPinnedHeaderKey(key);
    }
  }
  // New results (a new search, Complete event photos order) → check again.
  useEffect(() => { syncPinnedHeader(); }, [listItems]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Image addresses for what is about to be shown (plan C) ──────────────
  const visibleRowsRef = useRef<{ first: number; last: number }>({ first: 0, last: 8 });
  const requestAroundVisible = useCallback(() => {
    const { first, last } = visibleRowsRef.current;
    requestUrls(idsAroundRows(listDataRef.current, first, last,
      row => (row.type === 'photo_row' ? row.ids : [])));
  }, [requestUrls]);
  const requestAroundVisibleRef = useRef(requestAroundVisible);
  useEffect(() => { requestAroundVisibleRef.current = requestAroundVisible; }, [requestAroundVisible]);
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: { index: number | null }[] }) => {
    const idx = viewableItems.map(v => v.index).filter((i): i is number => i !== null && i !== undefined);
    if (idx.length === 0) return;
    visibleRowsRef.current = { first: Math.min(...idx), last: Math.max(...idx) };
    requestAroundVisibleRef.current();
  }).current;
  useEffect(() => { requestAroundVisible(); }, [listItems, requestAroundVisible]);
  // The lightbox: the photo shown and two either side.
  useEffect(() => {
    if (!lightboxVisible) return;
    requestUrls([0, 1, -1, 2, -2]
      .map(d => allIds[lightboxIndex + d])
      .filter(Boolean) as string[]);
  }, [lightboxVisible, lightboxIndex, allIds, requestUrls]);

  // ── Drag select helpers ─────────────────────────────────────────────────────
  function getPhotoIdAtFlatIndex(index: number): string | null {
    let flatIndex = 0;
    for (const item of listDataRef.current) {
      if (item.type === 'photo_row') {
        if (index < flatIndex + item.ids.length) return item.ids[index - flatIndex];
        flatIndex += item.ids.length;
      }
    }
    return null;
  }

  function getPhotoIndexAtPosition(absX: number, absY: number): number | null {
    if (!selectionActiveRef.current) return null;
    const fingerContentY = absY - flatListLayoutRef.current.y + scrollOffsetRef.current;
    const contentX = absX - flatListLayoutRef.current.x;
    const col = Math.min(Math.max(Math.floor(contentX / (THUMB_SIZE + GAP)), 0), COLS - 1);
    let photoFlatIndex = 0;
    const items = listDataRef.current;
    // Where the list itself has drawn each row (listPositions, 2026-12-08).
    const pos = listPositions(items, fingerContentY);
    for (let i = 0; i < pos.length; i++) {
      const item = items[i];
      if (item.type === 'photo_row') {
        if (fingerContentY >= pos[i].y && fingerContentY < pos[i].y + pos[i].h) {
          return Math.min(photoFlatIndex + col, photoFlatIndex + item.ids.length - 1);
        }
        photoFlatIndex += item.ids.length;
      }
    }
    return null;
  }

  function applyDragRange(anchorIndex: number, currentIndex: number, mode: 'select' | 'deselect') {
    const lo = Math.min(anchorIndex, currentIndex);
    const hi = Math.max(anchorIndex, currentIndex);
    const next = new Set(committedSelectionRef.current);
    for (let i = lo; i <= hi; i++) {
      const id = getPhotoIdAtFlatIndex(i);
      if (id) { if (mode === 'select') next.add(id); else next.delete(id); }
    }
    setSelected(next);
  }

  function setAnchorForPhoto(photoId: string) {
    let flatIndex = 0;
    let found = false;
    for (const item of listDataRef.current) {
      if (item.type === 'photo_row') {
        const idx = item.ids.indexOf(photoId);
        if (idx >= 0) { flatIndex += idx; found = true; break; }
        flatIndex += item.ids.length;
      }
    }
    if (!found) return;
    const ref = photoRefsMap.current.get(photoId);
    if (!ref) return;
    (ref as any).measureInWindow((_x: number, y: number) => {
      const contentY = y - flatListLayoutRef.current.y + scrollOffsetRef.current;
      longPressAnchorRef.current = { anchorFlatIndex: flatIndex, anchorContentY: contentY };
    });
  }

  function handleThumbPress(id: string, globalIndex: number) {
    if (downloadMode) {
      if (!longPressAnchorRef.current) setAnchorForPhoto(id);
      setSelected(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        committedSelectionRef.current = next;
        return next;
      });
    } else {
      setLightboxIndex(globalIndex);
      setLightboxVisible(true);
    }
  }

  function handleThumbLongPress(id: string) {
    if (!downloadMode) {
      pressOpenedSelectRef.current = true;
      // Fix C (2026-12-08): a long press that flows straight into a drag must start
      // from THIS photo, never from an older saved selection — so the drag handlers
      // know at once that selecting has started and what is selected.
      selectionActiveRef.current = true;
      setDownloadMode(true);
      setAnchorForPhoto(id);
      setSelected(new Set([id]));
      committedSelectionRef.current = new Set([id]);
    }
  }

  const onDragStart = useCallback((absX: number, absY: number) => {
    if (!selectionActiveRef.current) return;
    committedSelectionRef.current = new Set(selected);
    const index = getPhotoIndexAtPosition(absX, absY);
    if (index === null) return;
    const anchorId = getPhotoIdAtFlatIndex(index);
    // A drag flowing straight out of the long press keeps selecting (as the Event screen).
    const mode = pressOpenedSelectRef.current
      ? 'select'
      : anchorId && committedSelectionRef.current.has(anchorId) ? 'deselect' : 'select';
    dragAnchorIndexRef.current = index;
    lastDragIndexRef.current = index;
    lastFingerRef.current = { x: absX, y: absY };
    dragModeRef.current = mode;
    applyDragRange(index, index, mode);
    autoScrollRef.current?.move(absX, absY);
  }, [selected]);

  const onDragUpdate = useCallback((absX: number, absY: number) => {
    if (!selectionActiveRef.current) return;
    lastFingerRef.current = { x: absX, y: absY };
    autoScrollRef.current?.move(absX, absY);
    const currentIndex = getPhotoIndexAtPosition(absX, absY);
    if (currentIndex === null) return;
    if (dragAnchorIndexRef.current === null) {
      const anchorId = getPhotoIdAtFlatIndex(currentIndex);
      dragAnchorIndexRef.current = currentIndex;
      dragModeRef.current = pressOpenedSelectRef.current
        ? 'select'
        : committedSelectionRef.current.has(anchorId ?? '') ? 'deselect' : 'select';
    }
    if (currentIndex === lastDragIndexRef.current) return; // same photo as last time: nothing to redraw
    lastDragIndexRef.current = currentIndex;
    applyDragRange(dragAnchorIndexRef.current, currentIndex, dragModeRef.current!);
  }, []);

  const onDragEnd = useCallback(() => {
    dragAnchorIndexRef.current = null;
    lastDragIndexRef.current = null;
    lastFingerRef.current = null;
    dragModeRef.current = null;
    pressOpenedSelectRef.current = false;
    autoScrollRef.current?.stop();
  }, []);

  // Keeps "is a selection in progress?" in step however select mode was entered
  // (long press or the button) — as the Event screen.
  useEffect(() => { selectionActiveRef.current = downloadMode; }, [downloadMode]);


  function navigateLightbox(dir: number) {
    setLightboxIndex(prev => {
      const next = prev + dir;
      if (next < 0 || next >= totalFound) return prev;
      return next;
    });
  }

  const dragGesture = useMemo(() => Gesture.Pan()
    // ALWAYS on (2026-12-08): was switched on only in select mode — switched on
    // while the finger that long-pressed was still down, so it could not drag.
    .enabled(true)
    .activeOffsetX([-8, 8])
    .onStart((e) => { 'worklet'; runOnJS(onDragStart)(e.absoluteX, e.absoluteY); })
    .onUpdate((e) => { 'worklet'; runOnJS(onDragUpdate)(e.absoluteX, e.absoluteY); })
    .onFinalize(() => { 'worklet'; runOnJS(onDragEnd)(); })
  , [onDragStart, onDragUpdate, onDragEnd]);
  // (the scroll-while-dragging stop for leaving download mode is below, with autoScrollRef)

  // ⭐ 2026-12-08 ([event-scroll-change] point 5, the user's "Yes"): scroll
  // while dragging — the ONE shared piece, lib/dragAutoScroll.ts. Started by the
  // drag handlers above, stopped when the drag ends; no gesture setting changes.
  // ⭐ 2026-12-09 ([drag-scroll-smooth], the user: "Yes"): scroll while dragging on the
  // phone's UI thread — the ONE shared piece, lib/useUiDragAutoScroll.tsx (tested on the
  // Event screen: smooth on both phones). [Was: createDragAutoScroll stepping from the
  // JavaScript thread, lib/dragAutoScroll.ts.]
  const uiAutoScroll = useUiDragAutoScroll({
    getArea: () => {
      const l = flatListLayoutRef.current;
      if (!l.h) return null;
      // Fix D (2026-12-08): the top zone starts BELOW the pinned gallery heading
      // (as the Event screen leaves out its pinned bar).
      // Its height comes from the screen's ONE height rule (estimatedHeight).
      const items = listDataRef.current;
      const head = pinnedHeaderKeyRef.current ? items.find(i => i.key === pinnedHeaderKeyRef.current) : undefined;
      const pinned = head ? estimatedHeight(head, measuredByType(items)) : 0;
      return { top: l.y + pinned, bottom: l.y + l.h };
    },
    getMaxOffset: () => contentHeightRef.current - flatListLayoutRef.current.h,
  });
  const autoScrollRef = useRef(uiAutoScroll);
  autoScrollRef.current = uiAutoScroll;
  useEffect(() => () => { autoScrollRef.current?.stop(); }, []);
  // Review fix 4 (2026-12-08): leaving select mode stops any scrolling at once,
  // even if a finger is still held at the edge.
  useEffect(() => { if (!downloadMode) autoScrollRef.current?.stop(); }, [downloadMode]);

  async function handleLightboxDownload() {
    tripLine({ kind: 'button', op: 'download-one', scr: 'my-photos' }); // ⏱ TRIP LOG
    const id = allIds[lightboxIndex];
    if (!id) return;
    showAlert('Download photo', Platform.OS === 'ios' ? 'Save this photo to your Photos?' : 'Save this photo to your Downloads folder?', [
      {
        text: 'Download', onPress: async () => {
          setActionLoading(true);
          setLightboxBusy('download');
          try {
            const photo = [...photos, ...otherPhotos].find(p => p.id === id);
            // ⭐ The one save step (lib/photoSave.ts, 2026-11-08); name from the server.
            const tPerf = Date.now(); // ⏱ PERF
            await savePhotoToPhone({
              photoId: id, fileName: photo?.download_name, eventSlug: slug, eventName, idPhone,
              dateTakenMs: photo?.taken_at ? new Date(photo.taken_at).getTime() : undefined,
            });
            reportPerf('fmp', { kind: 'download', op: 'full-jpg', ms: Date.now() - tPerf }); // ⏱ PERF
            const folderName = Platform.OS === 'android' ? await androidFolderName(slug, eventName) : '';
            showAlert('Downloaded', Platform.OS === 'ios' ? 'Photo saved to your Photos.' : `Photo saved to Downloads/${folderName}.`);
          } catch (e) {
            showAlert('Download failed', isPhotoGoneError(e) ? 'This photo is no longer in the event.' : "This photo couldn't be downloaded. Please try again.");
          } finally {
            setLightboxBusy(null);
            setActionLoading(false);
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function handleLightboxShare() {
    tripLine({ kind: 'button', op: 'share-one', scr: 'my-photos' }); // ⏱ TRIP LOG
    const id = allIds[lightboxIndex];
    if (!id) return;
    setActionLoading(true);
    setLightboxBusy('share');
    try {
      const photo = [...photos, ...otherPhotos].find(p => p.id === id);
      // ⭐ The one share step (lib/photoSave.ts): the date-stamped file.
      const tPerf = Date.now(); // ⏱ PERF
      await sharePhoto({ photoId: id, fileName: photo?.download_name, idPhone, stillOpen: () => lightboxVisibleRef.current });
      reportPerf('fmp', { kind: 'download', op: 'full-share', ms: Date.now() - tPerf }); // ⏱ PERF
    } catch (e) {
      showAlert('Share failed', isPhotoGoneError(e) ? 'This photo is no longer in the event.' : "This photo couldn't be shared. Please try again.");
    } finally {
      setLightboxBusy(null);
      setActionLoading(false);
    }
  }

  // ⭐ CANCEL: REFRESH ONLY IF PHOTOS CHANGED (2026-12-08). The user's reason for the
  // refresh: "photos might be uploaded or deleted between the select mode" → "Yes for
  // all 3 screens including the Event screen". Cancel leaves select mode and stays in
  // place, then quietly asks the server for the list: a photo added or removed → the
  // NORMAL refresh (back to the top — the decided design, project_event_refresh.md);
  // nothing changed → nothing moves. Never while selecting again / the full-screen
  // photo is open (the next refresh catches up). No connection → nothing happens.
  // Here the list is your saved results (reopening asks the server again; a new
  // face search runs only if new photos were scanned, and it is not counted in
  // the 20-an-hour limit — onealbum-trial find-my-photos route, `open`).
  async function cancelWithCheck() {
    const shown = new Set(photosNowRef.current.map(p => p.id));
    exitDownloadMode();
    try {
      const res = await findMyPhotosOpen(slug);
      if (!res || res.error || res.needsSelfie) return;
      let main = (res.photos ?? []) as Photo[];
      let other = (res.otherPhotos ?? []) as Photo[];
      const now = [...main, ...other].map(p => p.id);
      const changed = now.length !== shown.size || now.some(id => !shown.has(id));
      if (!changed || selectionActiveRef.current || lightboxVisibleRef.current) return;
      // The normal refresh: the new list, from the top.
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
      scrollOffsetRef.current = 0;
      // The order chosen on the Event screen (lib/photoOrder.ts, 2026-12-10); a Photographer's
      // photos event keeps the server's file-name order.
      { const order = await readPhotoOrder(); setSortOrder(order);
        if (!photographerOrder) { main = inPhotoOrder(main, order, p => p.taken_at); other = inPhotoOrder(other, order, p => p.taken_at); } }
      // Reading the order takes a moment: if a selection started or a photo opened meanwhile, leave the list as it is (review 2026-12-10).
      if (selectionActiveRef.current || lightboxVisibleRef.current) return;
      setPhotos(main);
      setOtherPhotos(other);
      if (now.length > 0) requestUrls(now.slice(0, 60));
    } catch { /* no connection: stay as it is */ }
  }

  function exitDownloadMode() {
    setDownloadMode(false);
    setSelected(new Set());
    committedSelectionRef.current = new Set();
    longPressAnchorRef.current = null;
    dragAnchorIndexRef.current = null;
    dragModeRef.current = null;
  }

  function selectAll() {
    const next = new Set(allIds);
    setSelected(next);
    committedSelectionRef.current = next;
  }

  function deselectAll() {
    setSelected(new Set());
    committedSelectionRef.current = new Set();
  }

  function selectGroup(ids: string[], on: boolean) {
    setSelected(prev => {
      const next = new Set(prev);
      ids.forEach(id => { if (on) next.add(id); else next.delete(id); });
      committedSelectionRef.current = next;
      return next;
    });
  }

  // ── Init ────────────────────────────────────────────────────────────────────
  // ⭐ FIND MY PHOTOS REMEMBERS YOU, PER EVENT (2026-11-10, the user's
  // decisions; RULES G56): opening the screen first asks the server. With a
  // kept face in this event → straight to the saved results (no camera). The
  // first time in an event → the Agree screen, then the camera.
  // (The one-time 'Your selfie is never saved' pop-up was removed 2026-11-04.)
  useEffect(() => {
    async function init() {
      const res = await findMyPhotosOpen(slug);
      if (leftOpeningRef.current) return;
      if (res.needsSelfie) {
        // The Agree screen is the app's standard pop-up card (the user,
        // 2026-11-10: "I do not like the Agree and cancel buttons. Fix it").
        setMode('consent');
        showAlert(
          'Find My Photos',
          'Your selfie will be used to find your photos in this event only. It is deleted when the event is deleted.',
          [
            { text: 'Agree', onPress: () => { openCamera(); } },
            { text: 'Cancel', style: 'cancel', onPress: () => router.back() },
          ],
        );
        return;
      }
      if (res.error) {
        showAlert('Find My Photos', res.error, [{ text: 'OK', onPress: () => router.back() }]);
        return;
      }
      let main = (res.photos ?? []) as Photo[];
      let other = (res.otherPhotos ?? []) as Photo[];
      // The order chosen on the Event screen (lib/photoOrder.ts, 2026-12-10); a Photographer's
      // photos event keeps the server's file-name order.
      { const order = await readPhotoOrder(); setSortOrder(order);
        if (!photographerOrder) { main = inPhotoOrder(main, order, p => p.taken_at); other = inPhotoOrder(other, order, p => p.taken_at); } }
      if (leftOpeningRef.current) return;
      setPhotos(main);
      setOtherPhotos(other);
      setPreparing(typeof res.preparing === 'number' ? res.preparing : 0);
      hasResultsRef.current = true;
      setMode('results');
      const ids = [...main.map(p => p.id), ...other.map(p => p.id)];
      if (ids.length > 0) requestUrls(ids.slice(0, 60));
    }
    init();
  }, []);

  // Agree (first time) and Search again: open the camera, asking for camera
  // access first if needed.
  async function openCamera() {
    tripLine({ kind: 'button', op: 'fmp-camera', scr: 'my-photos' }); // ⏱ TRIP LOG
    if (!permission?.granted) await requestPermission();
    setCameraReady(false);
    setMode('camera');
  }

  async function handleTakeSelfie() {
    tripLine({ kind: 'button', op: 'fmp-selfie', scr: 'my-photos' }); // ⏱ TRIP LOG
    if (capturing) return;
    setCapturing(true);
    try {
      // shutterSound is a real CameraPictureOptions flag in expo-camera 17
      // (default true). The selfie is a silent step in a flow, not a photo
      // the user is "taking", so the loud system click is wrong here.
      // iOS may still force it in regions where the law requires it.
      // ⭐ 2026-12-11 (the user: "Yes to both" — overnight report low item #12):
      // the camera not ready, or no picture back → quietly stay on the camera
      // (the person just taps again); no "Error" box.
      const camera = cameraRef.current;
      if (!camera) { setCapturing(false); return; }
      const photo = await camera.takePictureAsync({ quality: 0.9, shutterSound: false });
      if (!photo?.uri) { setCapturing(false); return; }
      const uri = photo.uri;
      // Normalize EXIF rotation first — Image.getSize returns raw file dims on Android
      // which can be landscape even for a portrait selfie, making crop coords wrong.
      const norm = await ImageManipulator.manipulateAsync(uri, [], {
        format: ImageManipulator.SaveFormat.JPEG,
      });
      const imgW = norm.width;
      const imgH = norm.height;
      const scaleX = imgW / SCREEN_WIDTH;
      const scaleY = imgH / SCREEN_HEIGHT;
      const originX = Math.max(0, Math.round(((SCREEN_WIDTH - OVAL_W) / 2) * scaleX));
      const originY = Math.max(0, Math.round(((SCREEN_HEIGHT - OVAL_H) / 2) * scaleY));
      const cropW = Math.min(Math.round(OVAL_W * scaleX), imgW - originX);
      const cropH = Math.min(Math.round(OVAL_H * scaleY), imgH - originY);
      const cropped = await ImageManipulator.manipulateAsync(
        norm.uri,
        [{ crop: { originX, originY, width: cropW, height: cropH } }],
        { base64: true, format: ImageManipulator.SaveFormat.JPEG }
      );
      try { await FileSystem.deleteAsync(uri, { idempotent: true }); } catch {}
      try { await FileSystem.deleteAsync(norm.uri, { idempotent: true }); } catch {}
      try { if (cropped.uri !== norm.uri) await FileSystem.deleteAsync(cropped.uri, { idempotent: true }); } catch {}
      const base64 = cropped.base64;
      if (!base64) { setCapturing(false); return; }
      setMode('searching');
      // ⭐ THE SEARCH RUNS IN CHUNKS (2026-11-01, the user's yes): the server
      // checks ~150 photos per request; we ask for the next chunk until the
      // whole event is covered (no 1,000-photo cap), showing progress.
      // Photos that could not be checked are counted and reported — never
      // silently treated as "not you". The selfie picture is never stored; since
      // 2026-11-10 the server keeps its FACE CODE for this event only (the
      // person agreed first — RULES G56).
      let total = totalPhotos;
      let checked = 0;
      let failedCount = 0;
      let stoppedEarly = false;
      let after: string | null = null;
      let main: Photo[] = [];
      let other: Photo[] = [];
      // A photo can come back in two answers (rare: upgraded while the search
      // ran) — keep each photo once.
      const seen = new Set<string>();
      const fresh = (list: Photo[]) => list.filter(p => !seen.has(p.id) && (seen.add(p.id), true));
      setPreparing(0);
      setSearchProgress({ checked: 0, total, found: 0 });
      cancelSearchRef.current = false;
      const ac = new AbortController();
      searchAbortRef.current = ac;
      const tPerfSearch = Date.now(); // ⏱ PERF
      do {
        const result = await findMyPhotos(slug, base64, adminPhone, userMobile, after, ac.signal);
        if (cancelSearchRef.current) {
          // Cancel pressed: drop what was found, back to the camera, no error.
          searchAbortRef.current = null;
          setSearchProgress(null);
          setCapturing(false);
          setMode('camera');
          return;
        }
        if (result.error) {
          if (checked === 0) {
            // First chunk failed (e.g. no face in the selfie): back to the camera.
            setCameraReady(false);
            // B9.5: "getting ready" is not an error — titled as the feature.
            // ⚠ LOAD-BEARING (RULES G28): matches the server's GETTING_READY text.
            // Case-insensitive so the 2026-11-10 rename ("Find My Photos") works
            // with the old and the new server wording.
            const title = result.error.toLowerCase().startsWith('find my photos is getting ready') ? 'Find My Photos' : 'Error';
            showAlert(title, result.error, [{ text: 'Try Again', onPress: () => setMode('camera') }]);
            setMode('camera');
            setCapturing(false);
            setSearchProgress(null);
            return;
          }
          // A later chunk failed: keep what was found, say the search stopped.
          stoppedEarly = true;
          break;
        }
        if (typeof result.total === 'number') total = result.total;
        if (typeof result.preparing === 'number') setPreparing(result.preparing);
        main.push(...fresh((result.photos ?? []) as Photo[]));
        other.push(...fresh((result.otherPhotos ?? []) as Photo[]));
        checked += result.checked ?? 0;
        failedCount += result.failed ?? 0;
        setSearchProgress({ checked, total, found: main.length + other.length });
        after = result.next ?? null;
      } while (after);
      // Each chunk comes back sorted; the whole list is put in the chosen order where it
      // is set below (inPhotoOrder). [Was: sorted oldest first here.]
      searchAbortRef.current = null;
      setSearchProgress(null);
      if (stoppedEarly) {
        showAlert('Search stopped part-way', `Checked ${checked} of ${total} photos. Try again to search the rest.`);
      } else if (failedCount > 0) {
        showAlert(
          'Some photos could not be checked',
          `${failedCount} photo${failedCount === 1 ? '' : 's'} could not be checked. Try again to search ${failedCount === 1 ? 'it' : 'them'}.`,
        );
      }
      // The order chosen on the Event screen (lib/photoOrder.ts, 2026-12-10); a Photographer's
      // photos event keeps the server's file-name order.
      { const order = await readPhotoOrder(); setSortOrder(order);
        if (!photographerOrder) { main = inPhotoOrder(main, order, p => p.taken_at); other = inPhotoOrder(other, order, p => p.taken_at); } }
      setPhotos(main);
      setOtherPhotos(other);
      hasResultsRef.current = true;
      setMode('results');
      reportPerf('fmp', { kind: 'search', op: 'app', matches: main.length + other.length, ms: Date.now() - tPerfSearch }); // ⏱ PERF
      perfView.open('fmp'); // ⏱ PERF
      const ids = [...main.map(p => p.id), ...other.map(p => p.id)];
      // The first screens straight away; the grid asks for the rest as it scrolls.
      if (ids.length > 0) requestUrls(ids.slice(0, 60));
      // ⛔ DO NOT CLEAR THE BREADCRUMB HERE. It was cleared on this line until
      // 2026-10-17, three lines after step 8 was written — so the delete and
      // the crash RACED. One run the crash won and we saw "8"; the next the
      // delete won and the evidence vanished, which read as the bug changing.
      // The run is NOT complete here: the screen has not drawn yet. Step 9
      // below is written once it has, and that is the only honest "finished".
    } catch (e: any) {
      // A JS error is caught here and shown. If the app DIES instead, this
      // never runs and the breadcrumb above is the only evidence.
      setCameraReady(false);
      // 2026-12-11 (the user: "Yes to both"): plain words, never the raw
      // technical text (it still goes to the log for us).
      console.warn('[my-photos] selfie step failed:', e?.message);
      showAlert('Something went wrong', 'Please try again.', [{ text: 'OK', onPress: () => setMode('camera') }]);
      setMode('camera');
    }
    setCapturing(false);
  }

  async function handleDownload() {
    tripLine({ kind: 'button', op: 'download-selected', scr: 'my-photos' }); // ⏱ TRIP LOG
    const ids = [...selected];
    if (ids.length === 0) return;
    // ⭐ Always a choice (2026-11-07) — same as the Event screen. Above
    // JPG_LIMIT, JPG asks once more; more than one ZIP → Save as ZIP asks
    // once more, naming how many.
    // 2026-12-14 (the user: "Yes to all"): heading + grey line, the same as the Event screen.
    showAlert(`Download ${ids.length} photo${ids.length > 1 ? 's' : ''}`, 'How would you like to download?', [
      {
        text: 'Save as JPG',
        onPress: () => {
          if (ids.length > JPG_LIMIT) {
            showAlert(
              `Save ${ids.length} photos one by one?`,
              `Saving more than ${JPG_LIMIT} photos as JPG can take a while. Keep this screen open until it finishes. A ZIP may be quicker for large downloads.`,
              [
                { text: 'Save as JPG', onPress: () => doDownloadJpgs(ids) },
                { text: 'Cancel', style: 'cancel' },
              ],
              undefined, false, true
            );
            return;
          }
          doDownloadJpgs(ids);
        },
      },
      {
        text: 'Save as ZIP',
        // Always asked, also for one ZIP (2026-11-12, the user's "Yes"); the
        // ZIP choice (2026-12-06) is lib/zipChoice.ts, shared by the three screens.
        onPress: () => { chooseZip({ ids, slug, showAlert, saveOnPhone: doDownloadZip, rows: listDataRef.current, onEmailed: () => { void cancelWithCheck(); } }); },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  // The ZIP download + save live in lib/zipDownload.ts since 2026-12-07 —
  // moved there word for word ([universal-zip]).

  // ⏱ TEMPORARY (2026-11-10, the user's "Yes"): one RUN_SUMMARY line per finished
  // multi-photo download. Remove before the launch (project_performance_tests.md).
  async function doDownloadJpgs(ids: string[]) {
    const tRun = Date.now(); // ⏱ PERF
    try { await doDownloadJpgsInner(ids); }
    finally { reportPerf('fmp', { kind: 'summary', op: 'select-jpg', n: ids.length, cancelled: downloadCancelledRef.current ? 1 : 0, ms: Date.now() - tRun }); } // ⏱ PERF
  }
  async function doDownloadJpgsInner(ids: string[]) {
    downloadCancelledRef.current = false;
    setDownloadKind('jpg');
    setDownloadProgress({ current: 0, total: ids.length });
    setDownloadingBulk(true);
    // Deliberately NOT setActionLoading: that spins the Download pill, which
    // now sits behind the progress dialog and just looks like a second,
    // contradictory indicator.
    // ⚠ Above the try so the catch can read it — as event.tsx does.
    let saved = 0;
    try {
      let folderName = await SecureStore.getItemAsync(`downloads_folder_name_${slug}`);
      if (!folderName) {
        folderName = eventName;
        await SecureStore.setItemAsync(`downloads_folder_name_${slug}`, folderName);
      }
      // ⛔ Kept apart: a photo deleted from the event answers 404 and can
      // never be fetched again, so it must not land in the retry list.
      const failedIds: string[] = [];
      const goneIds: string[] = [];
      let done = 0;
      for (const id of ids) {
        if (downloadCancelledRef.current) break;
        setDownloadProgress({ current: done, total: ids.length });
        try {
          const photo = [...photos, ...otherPhotos].find(p => p.id === id);
          // ⭐ The one save step (lib/photoSave.ts); no name → counted as failed.
          const tPerf = Date.now(); // ⏱ PERF
          await savePhotoToPhone({
            photoId: id, fileName: photo?.download_name, eventSlug: slug, eventName, idPhone,
            dateTakenMs: photo?.taken_at ? new Date(photo.taken_at).getTime() : undefined,
          });
          reportPerf('fmp', { kind: 'download', op: 'select-jpg', ms: Date.now() - tPerf }); // ⏱ PERF
          saved++;
        // ⛔ This used to be a bare `catch {}` — a photo could vanish from a
        // download and the alert still read "N photos saved". Nothing was
        // reported and nothing could be retried.
        } catch (e) { (isPhotoGoneError(e) ? goneIds : failedIds).push(id); }
        done++;
        setDownloadProgress({ current: done, total: ids.length });
      }
      setDownloadingBulk(false);
      void cancelWithCheck(); // after a download: stay + refresh only if changed (2026-12-09) [was: exitDownloadMode()]
      // ⛔ A CANCELLED run must not be reported as "Download complete".
      // The JPG loop does not throw on cancel — it breaks and falls through
      // to here — so the check belongs at the message, not in the catch.
      // Mirrors event.tsx, the master. [[feedback-event-screen-is-master]]
      if (downloadCancelledRef.current) {
        showAlert('Download cancelled',
          saved > 0
            ? `${saved} of ${ids.length} photo${ids.length === 1 ? '' : 's'} saved before you cancelled.`
            : 'Nothing was saved.');
        return;
      }
      const base = Platform.OS === 'ios'
        ? `${saved} JPG${saved !== 1 ? 's' : ''} saved to your Photos.`
        : `${saved} JPG${saved !== 1 ? 's' : ''} saved to Downloads/${folderName}.`;
      const { note, retryable: jpgRetry } = describeSkippedPhotos(goneIds, failedIds);
      if (jpgRetry.length > 0) {
        showAlert('Download complete', `${base} ${note}`, [
          { text: `Retry ${jpgRetry.length}`, onPress: async () => { await doDownloadJpgs(jpgRetry); } },
          { text: 'OK' },
        ]);
      } else {
        showAlert('Download complete', note ? `${base} ${note}` : base);
      }
    } catch (e: any) {
      // ⛔ A cancel is NOT a failure. Before this, pressing Cancel surfaced
      // "Download failed: Aborted" — telling the user something broke when
      // they had asked it to stop. Mirrors event.tsx, the master.
      if (isDownloadCancelled(e) || downloadCancelledRef.current) {
        showAlert('Download cancelled',
          saved > 0
            ? `${saved} of ${ids.length} photo${ids.length === 1 ? '' : 's'} saved before you cancelled.`
            : 'Nothing was saved.');
        return;
      }
      showAlert('Error', `Download failed: ${e?.message ?? 'unknown error'}`);
    } finally {
      setDownloadingBulk(false);
    }
  }

  // ⏱ TEMPORARY (2026-11-10, the user's "Yes"): one RUN_SUMMARY line per finished
  // multi-photo download. Remove before the launch (project_performance_tests.md).
  async function doDownloadZip(ids: string[]) {
    const tRun = Date.now(); // ⏱ PERF
    try { await doDownloadZipInner(ids); }
    finally { reportPerf('fmp', { kind: 'summary', op: 'zip', n: ids.length, cancelled: downloadCancelledRef.current ? 1 : 0, ms: Date.now() - tRun }); } // ⏱ PERF
  }
  async function doDownloadZipInner(ids: string[]) {
    // ⭐ The one shared ZIP step (lib/zipDownload.ts, 2026-12-07, [universal-zip]
    // — the user's "Yes" to steps 1–7): View + Retry, the background notification,
    // the Android folder in the message, plain failure reasons, a 2-minute build wait.
    await downloadZips({
      slug, eventName, adminPhone: idPhone, perfTag: 'fmp',
      cancelledRef: downloadCancelledRef, abortRef: zipAbortRef, taskRef: zipTaskRef,
      onStart: () => setDownloadKind('zip'),
      setBusy: setDownloadingBulk, setProgress: setDownloadProgress, setBytes: setZipBytes,
      showAlert,
      onFinished: () => { void cancelWithCheck(); }, // after a download: stay + refresh only if changed (2026-12-09) [was: exitDownloadMode]
      onView: (retryable) => { requestUrls(retryable); setSkippedIds(retryable); setSkippedViewerVisible(true); },
      retry: (retryable) => { doDownloadZip(retryable); },
    }, ids);
  }

  // ⛔ THESE TWO HOOKS MUST STAY ABOVE THE EARLY RETURNS BELOW.
  // They sat BELOW `if (mode === 'camera')` and `if (mode === 'searching')`
  // from 2026-10-14 until 2026-10-17. Those modes return early, so the hooks
  // did not run; the moment the screen became 'results' it fell through and
  // React saw TWO MORE HOOKS THAN THE PREVIOUS RENDER — a hard error, thrown
  // before any JSX. The screen went blank on Android and killed the app on
  // iOS, and Find My Photos was unusable for three days.
  // ⚠ Any hook added to this file goes ABOVE line `if (mode === 'camera')`.
  // The other two screens were unaffected: they have no hooks after an early
  // return. Only this screen does.
  // Closing the lightbox used to leave the grid exactly where it was when the
  // lightbox opened: the Modal sits OVER this screen, so the list never
  // unmounts and keeps its old scroll position. Bring it to the photo the user
  // actually finished on. ONE effect covers EVERY way of closing -- the header
  // x, the swipe down, and Android's back button.
  //
  // NOTE this screen differs from the other two: its rows carry `ids` (plain
  // strings), not photo objects, and the lightbox indexes `allIds` rather than
  // a photos array. Copying the Event screen's version here would not compile.
  const lightboxWasVisible = useRef(false);
  useEffect(() => {
    if (lightboxWasVisible.current && !lightboxVisible && allIds.length > 0) {
      const targetId = allIds[Math.min(lightboxIndex, allIds.length - 1)];
      if (targetId) {
        const row = listDataRef.current.findIndex(
          it => it.type === 'photo_row' && it.ids.includes(targetId)
        );
        // viewPosition 0.5 centres it rather than parking it under the header.
        if (row >= 0) {
          listRef.current?.scrollToIndex({ index: row, animated: false, viewPosition: 0.5 })
            .catch(() => {});
        }
      }
    }
    lightboxWasVisible.current = lightboxVisible;
  }, [lightboxVisible, lightboxIndex, allIds]);

  // ── Camera screen ──────────────────────────────────────────────────────────
  if (mode === 'camera') {
    return (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {permission?.granted
          ? <>
              <CameraView
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                facing="front"
                onCameraReady={() => setCameraReady(true)}
              />
              <View style={styles.ovalContainer} pointerEvents="none">
                <View style={[styles.oval, { borderColor: '#fff' }]} />
              </View>
            </>
          : <View style={styles.permDenied}>
              <Text style={styles.permDeniedText}>
                Camera access is needed to take a selfie.{'\n'}Please enable it in Settings.
              </Text>
            </View>
        }
        <View style={[styles.cameraHeader, { paddingTop: insets.top + 12 }]}>
          <TouchableOpacity onPress={() => { if (hasResultsRef.current) { setMode('results'); return; } router.back(); }}>
            <BackArrow style={styles.camBackText} />
          </TouchableOpacity>
          <Text style={styles.cameraTitle}>Find My Photos</Text>
          <View style={{ width: sz(32) }} />
        </View>
        <View style={[styles.cameraFooter, { paddingBottom: insets.bottom + 32 }]}>
          <Text style={styles.cameraHint}>
            Position your face in the oval and tap to search
          </Text>
          <TouchableOpacity style={styles.captureBtn} onPress={handleTakeSelfie} disabled={capturing || !permission?.granted || !cameraReady}>
            {capturing ? <ActivityIndicator color="#000" /> : <View style={styles.captureBtnInner} />}
          </TouchableOpacity>
        </View>
        {alertOverlay}
      </View>
    );
  }

  // ── Searching screen ────────────────────────────────────────────────────────
  if (mode === 'searching') {
    return (
      <View style={styles.centeredScreen}>
        <ActivityIndicator size="large" color={Colors.accent} />
        {/* B4 (face codes): "Searching…" replaces "checked X of Y" — most of
            the event is now searched in one step, so a count would jump. */}
        <Text style={styles.searchingText}>Searching…</Text>
        {searchProgress && searchProgress.found > 0 ? (
          <Text style={[styles.searchingText, { marginTop: sz(6) }]}>
            {searchProgress.found} found
          </Text>
        ) : null}
        {/* 2026-12-05 (fix 2): a way out if the search is slow. */}
        <TouchableOpacity style={styles.searchCancelBtn} onPress={() => { cancelSearchRef.current = true; searchAbortRef.current?.abort(); }}>
          <Text style={styles.searchCancelText}>Cancel</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ── Loading (asking the server for saved results) ───────────────────────────
  if (mode === 'loading') {
    return (
      <View style={styles.centeredScreen}>
        {/* The logo with the spinner (2026-12-18, the user: "why can we not have the cover where the
            MomentsInFrame logo is shown and the spinner underneath the logo" → "Yes"). The Event screen
            shows the same one before this, so it looks like one screen. Cancel = the way back while it
            opens (up to 20 s on a weak line; point 49 d — it was a ←). */}
        <LogoWait onCancel={() => { leftOpeningRef.current = true; router.back(); }} />
        {alertOverlay}
      </View>
    );
  }

  // ── Agree screen — the first time in this event (2026-11-10) ────────────────
  // The Agree card itself is the standard pop-up, shown from init above; this
  // is only the dark screen behind it.
  if (mode === 'consent') {
    return (
      <View style={styles.centeredScreen}>
        {alertOverlay}
      </View>
    );
  }

  // ── Results screen ──────────────────────────────────────────────────────────
  const currentLbId = allIds[lightboxIndex];
  const currentLbUrls = photoUrls[currentLbId];
  const currentLbPhoto = lightboxIndex < photos.length ? photos[lightboxIndex] : otherPhotos[lightboxIndex - photos.length];
  const lightboxImageUrl = currentLbUrls?.displayUrl ?? currentLbUrls?.url ?? null;

  const allSelected = selected.size === totalFound;
  // The gallery being scrolled through (gold in the line under the title, 2026-12-09):
  // the Other Photos heading has reached the top, or there is no Photo Gallery.
  const currentGallery: 'main' | 'other' = pinnedHeaderKey === 'header_other' || photos.length === 0 ? 'other' : 'main';

  // The close button drawn ON the busy cover, so it stays tappable while the
  // cover is up. A child of the topmost view receives taps by definition —
  // see the longer note in event.tsx for why that matters.

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: Colors.background }}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => { if (downloadMode) { void cancelWithCheck(); return; } router.back(); }}>
          <BackArrow style={styles.backText} />
        </TouchableOpacity>
        <View style={{ alignItems: 'center' }}>
          <Text style={styles.headerTitle}>Find My Photos</Text>
          {totalFound > 0 && <Text style={styles.headerSub}>{totalFound} photo{totalFound !== 1 ? 's' : ''} found</Text>}
          {/* The ONE gallery line (components/GalleryCountLine.tsx, 2026-12-09): gold for the
              gallery on screen, shown for one gallery too (the user: "Yes" / "Yes for all 3"). */}
          <GalleryCountLine mainCount={photos.length} otherCount={otherPhotos.length} current={currentGallery} />
        </View>
        <View style={{ width: sz(32) }} />
      </View>

      {/* B9: photos not searched yet (still being scanned). */}
      {preparing > 0 && (
        <Text style={[styles.searchingText, { marginHorizontal: sz(16), marginTop: sz(8) }]}>
          {preparing} photo{preparing !== 1 ? 's are' : ' is'} still being prepared. {preparing !== 1 ? 'They' : 'It'} will be included the next time you open Find My Photos.
        </Text>
      )}

      {totalFound === 0 ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>No photos of you were found in this event.</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={openCamera}>
            <Text style={styles.retryBtnText}>Search again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {/* Action row / select bar */}
          {!downloadMode ? (
            // ⭐ The shared photo-screen button row (components/PhotoActionRow.tsx,
            // 2026-11-10): Search again at the FAR LEFT where Delete Photos sits
            // on the Event screen, gold outline (the user's "Yes for both"); a
            // new selfie replaces the kept face. Download Photos far right.
            <PhotoActionRow
              leftKind="accent"
              left={{ label: 'Search again', onPress: openCamera }}
              right={{ label: 'Download Photos', onPress: () => setDownloadMode(true) }}
            />
          ) : (
            // ⭐ The ONE select bar (components/SelectBar.tsx, 2026-12-09 stage 2), fixed above
            // the list as before. No spinner on its button (it only ever showed behind the
            // full-screen photo). Download first shows the photo-permission explanation.
            <SelectBar
              count={selected.size}
              allSelected={totalFound > 0 && allSelected}
              onSelectAll={() => allSelected ? deselectAll() : selectAll()}
              onCancel={() => { void cancelWithCheck(); }}
              actions={[{ label: 'Download', tone: 'accent', disabled: selected.size === 0 || actionLoading, onPress: () => requestAppPermission('gallery', handleDownload, idPhone ?? null) }]}
            />
          )}

          {/* Photo grid */}
          <View
            style={{ flex: 1 }}
            ref={flatListContainerRef}
            onLayout={() => {
              flatListContainerRef.current?.measure((_x: number, _y: number, _w: number, _h: number, pageX: number, pageY: number) => {
                flatListLayoutRef.current = { x: pageX, y: pageY, h: _h };
              });
            }}
          >
          <GestureDetector gesture={dragGesture}>
            <FlashList
              ref={listRef}
              data={listItems}
              keyExtractor={item => item.key}
              estimatedItemSize={THUMB_SIZE + GAP}
              extraData={listExtraData}
              onViewableItemsChanged={onViewableItemsChanged}
              viewabilityConfig={VIEWABILITY_CONFIG}
              contentContainerStyle={{ paddingBottom: sz(20) }}
              renderScrollComponent={uiAutoScroll.ScrollComponent} /* 2026-12-09: the UI-thread scroll view (made once) */
              getItemType={(item: ListItem) => item.type} /* 2026-12-09: each row's kind, so the list guesses unseen rows' heights per kind — the real fix for Top stopping short */
              onScroll={e => {
                scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
                setShowScrollTop(e.nativeEvent.contentOffset.y > 300);
                syncPinnedHeader();
                // While the UI thread scrolls under a still finger, tick what is under it now
                // (skipped while it is still the same photo) — as the Event screen (2026-12-09).
                if (autoScrollRef.current.isActive()) {
                  const f = lastFingerRef.current;
                  if (f) onDragUpdate(f.x, f.y);
                }
              }}
              onContentSizeChange={(_w: number, h: number) => { contentHeightRef.current = h; }}
              scrollEventThrottle={16}
              renderItem={({ item }) => {
                if (item.type === 'section_header') {
                  return (
                    <View
                      collapsable={false} /* Android: never rebuilt when its opacity switches (2026-12-18, as event.tsx) */
                      style={[styles.sectionHeader, pinnedHeaderKey === item.key && { opacity: 0 }]}
                      onLayout={e => { accumulatedHeights.current[item.key] = e.nativeEvent.layout.height; }}
                    >
                      <View style={styles.galleryTitleRow}>
                        <Text style={styles.galleryTitle}>{item.label}</Text>
                        <Text style={styles.galleryCount}>{item.count}</Text>
                      </View>
                      <Text style={styles.gallerySub}>{item.sub}</Text>
                    </View>
                  );
                }
                if (item.type === 'date_header') {
                  const allGroupSelected = item.ids.every(id => selected.has(id));
                  return (
                    <View
                      style={styles.dateHeaderRow}
                      onLayout={e => { accumulatedHeights.current[item.key] = e.nativeEvent.layout.height; }}
                    >
                      {downloadMode && (
                        <TouchableOpacity
                          style={styles.dateHeaderCircle}
                          onPress={() => selectGroup(item.ids, !allGroupSelected)}
                        >
                          <DateCircle selected={allGroupSelected} />
                        </TouchableOpacity>
                      )}
                      <Text style={styles.dateHeaderText}>{item.date}</Text>
                    </View>
                  );
                }
                // photo_row
                return (
                  <View
                    style={styles.photoRow}
                    onLayout={e => { accumulatedHeights.current[item.key] = e.nativeEvent.layout.height; }}
                  >
                    {item.ids.map((id, idx) => (
                      <PhotoTile
                        key={id}
                        ref={r => { if (r) photoRefsMap.current.set(id, r as View); else photoRefsMap.current.delete(id); }}
                        photoId={id}
                        index={item.startIndex + idx}
                        thumbUrl={photoUrls[id]?.thumbUrl ?? null}
                        isSelected={selected.has(id)}
                        isReported={!!reportMarks[id]?.mark}
                        selecting={downloadMode}
                        timed /* ⏱ PERF */
                        onPress={handleThumbPress}
                        onLongPress={handleThumbLongPress}
                      />
                    ))}
                    {item.ids.length < COLS && Array.from({ length: COLS - item.ids.length }).map((_, i) => (
                      <View key={`empty_${i}`} style={{ width: THUMB_SIZE, height: THUMB_SIZE }} />
                    ))}
                  </View>
                );
              }}
            />
          </GestureDetector>
          <ScrollTopButton
            visible={showScrollTop}
            bottom={insets.bottom + 4}
            onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
          />
          {(() => {
            // ⭐ 2026-12-08 ([event-scroll-change] point 3): the pinned gallery heading.
            const h = pinnedHeaderKey ? listItems.find(i => i.key === pinnedHeaderKey) : undefined;
            if (!h || h.type !== 'section_header') return null;
            return (
              <View style={[styles.sectionHeader, styles.pinnedHeader]}>
                <View style={styles.galleryTitleRow}>
                  <Text style={styles.galleryTitle}>{h.label}</Text>
                  <Text style={styles.galleryCount}>{h.count}</Text>
                </View>
                <Text style={styles.gallerySub}>{h.sub}</Text>
              </View>
            );
          })()}
          </View>
        </>
      )}

      {/* Full-screen photo — the ONE shared piece (components/PhotoLightbox.tsx,
          2026-11-08). No Delete here — decided: Find My Photos never deletes. */}
      <PhotoLightbox
        visible={lightboxVisible}
        onClose={() => setLightboxVisible(false)}
        items={allIds}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
        onLoadingChange={l => perfView.fullLoading(l)} /* ⏱ PERF */
        getKey={id => id}
        getUri={id => photoUrls[id]?.displayUrl ?? photoUrls[id]?.url ?? null}
        busy={lightboxBusy ?? null}
        actions={{
          canDelete: false,
          onDelete: () => {},
          onDownload: () => requestAppPermission('gallery', handleLightboxDownload, idPhone ?? null),
          onShare: handleLightboxShare,
        }}
        caption={{ uploadedBy: currentLbPhoto?.uploaded_by_name, takenAt: currentLbPhoto?.taken_at }}
        report={reportButton(currentLbPhoto && { id: currentLbPhoto.id, mine: currentLbPhoto.mine })}
        covered={reportOpen}
        onBack={() => { if (!backTop()) setLightboxVisible(false); }}
        overlays={<>{lightboxVisible && primingOverlay}{lightboxVisible && reportOverlay}{alertOverlay}</>}
      />

      {downloadingBulk && (
        <View style={styles.uploadOverlay}>
          <View style={styles.uploadOverlayCard}>
            <View style={styles.uploadOverlayHeader}>
              <Text style={styles.uploadOverlayTitle}>
                {/* ⛔ Title follows the PHASE, not the job — see event.tsx,
                    the master. All four copies change together. */}
                {downloadKind === 'zip'
                  ? (zipBytes ? 'Downloading ZIP' : 'Preparing ZIP')
                  : 'Downloading'}
              </Text>
              <TouchableOpacity onPress={askStopDownload}>
                <Text style={styles.uploadOverlayCancel}>Cancel</Text>
              </TouchableOpacity>
            </View>
            {downloadKind === 'zip' ? (
              // Two phases: the server builds the ZIP (nothing to measure, so a
              // spinner), then it downloads (real bytes, so a bar).
              !zipBytes || zipBytes.total === 0 ? (
                <>
                  <Text style={styles.uploadOverlaySub}>
                    {downloadProgress.total > 1
                      ? `Preparing ZIP ${downloadProgress.current} of ${downloadProgress.total}…`
                      : 'Preparing ZIP… this may take a minute'}
                  </Text>
                  <ActivityIndicator color={Colors.accent} style={{ marginVertical: sz(8) }} />
                  <Text style={styles.uploadOverlayPct}>Keep this screen open</Text>
                </>
              ) : (
                <>
                  <Text style={styles.uploadOverlaySub}>
                    {downloadProgress.total > 1
                      ? `Downloading ZIP ${downloadProgress.current} of ${downloadProgress.total}…`
                      : 'Downloading ZIP…'}
                  </Text>
                  <View style={styles.progressBg}>
                    <View style={[styles.progressFill, {
                      width: `${Math.round((zipBytes.received / zipBytes.total) * 100)}%` as any,
                    }]} />
                  </View>
                  <Text style={styles.uploadOverlayPct}>
                    {Math.round((zipBytes.received / zipBytes.total) * 100)}% complete — keep this screen open
                  </Text>
                </>
              )
            ) : (
              <>
                <Text style={styles.uploadOverlaySub}>
                  Downloading photo {Math.min(downloadProgress.current + 1, downloadProgress.total)} of {downloadProgress.total}…
                </Text>
                <View style={styles.progressBg}>
                  <View style={[styles.progressFill, {
                    width: `${downloadProgress.total > 0 ? Math.round((downloadProgress.current / downloadProgress.total) * 100) : 0}%` as any,
                  }]} />
                </View>
                <Text style={styles.uploadOverlayPct}>
                  {downloadProgress.total > 0 ? Math.round((downloadProgress.current / downloadProgress.total) * 100) : 0}% complete — keep this screen open
                </Text>
              </>
            )}
          </View>
        </View>
      )}

      <SkippedPhotosViewer
        visible={skippedViewerVisible}
        photos={skippedIds.map(id => photos.find(p => p.id === id)).filter((p): p is Photo => !!p)
          .map(p => ({ id: p.id, name: p.download_name ?? '', thumbUrl: photoUrls[p.id]?.thumbUrl ?? null }))}
        retryCount={skippedIds.length}
        onRetry={() => { setSkippedViewerVisible(false); doDownloadZip(skippedIds); }}
        onClose={() => setSkippedViewerVisible(false)}
      />
      {alertOverlay}
      {/* The photo-access step's pop-ups on the normal screen too (2026-12-10, the user: "Yes"): the select bar's Download asks for photo access since stage 2; drawn only inside the full-screen photo they never showed ("nothing happens"). As event.tsx. */}
      {!lightboxVisible && primingOverlay}
      {logoCover && <LogoScreen />}
    </SafeAreaView>
  );
}

const styles = ScaledSheet.create({
  // Lightbox busy overlay — copied from app/event.tsx so both match.
  lbDownloadOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 10, justifyContent: 'center', alignItems: 'center', gap: 12 },
  lbDownloadText: { color: Colors.white, fontSize: 14, fontWeight: '500' },
  // Download dialog — copied from app/event.tsx so both screens look identical.
  uploadOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.7)', zIndex: 100, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  uploadOverlayCard: { width: '100%', backgroundColor: Colors.card, borderRadius: 16, padding: 20 },
  uploadOverlayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  uploadOverlayTitle: { fontSize: 16, fontWeight: '600', color: Colors.white },
  uploadOverlayCancel: { fontSize: 13, color: Colors.danger },
  uploadOverlaySub: { fontSize: 13, color: Colors.textMuted, marginBottom: 10 },
  progressBg: { height: 8, backgroundColor: '#2a2a2a', borderRadius: 4, overflow: 'hidden', marginBottom: 6 },
  progressFill: { height: '100%', backgroundColor: Colors.white, borderRadius: 4 },
  uploadOverlayPct: { fontSize: 11, color: '#666' },
  // Camera
  cameraHeader: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16 },
  camBackText: { fontSize: 24, color: '#fff' },
  cameraTitle: { fontSize: 18, fontWeight: '800', color: '#fff', letterSpacing: 0.3 },
  cameraFooter: { position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center', gap: 20 },
  cameraHint: { fontSize: 14, color: 'rgba(255,255,255,0.8)', textAlign: 'center' },
  captureBtn: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center', borderWidth: 4, borderColor: 'rgba(255,255,255,0.4)' },
  captureBtnInner: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#fff' },
  permDenied: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
  permDeniedText: { color: '#fff', textAlign: 'center', fontSize: 15, lineHeight: 22 },
  ovalContainer: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },
  oval: { width: SCREEN_WIDTH * 0.65, height: SCREEN_WIDTH * 0.85, borderRadius: SCREEN_WIDTH * 0.5, borderWidth: 3 },

  // Searching
  centeredScreen: { flex: 1, backgroundColor: Colors.background, justifyContent: 'center', alignItems: 'center', gap: 16 },
  searchingText: { fontSize: 15, color: Colors.textMuted, textAlign: 'center' },
  searchCancelBtn: { marginTop: 24, borderWidth: 1, borderColor: '#333', borderRadius: 12, paddingVertical: 12, paddingHorizontal: 32, ...PAGE_BUTTON, ...QUIET_BUTTON },
  searchCancelText: { fontSize: 15, fontWeight: '600', color: Colors.textMuted, ...PAGE_BUTTON_TEXT },

  // Results header
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, borderBottomWidth: 0.5, borderBottomColor: '#222' },
  backText: { fontSize: 24, color: Colors.textMuted },
  headerTitle: { fontSize: 18, fontWeight: '800', color: Colors.white, letterSpacing: 0.3 },
  headerSub: { fontSize: 12, color: '#888', textAlign: 'center', marginTop: 2 },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 2, the shared components/GalleryCountLine.tsx): headerSubLine
  headerSubLine: { fontSize: 12, color: '#666', textAlign: 'center' },

  // Action row — matches event screen button style
  // Search again / Download Photos row → shared components/PhotoActionRow.tsx (2026-11-10).

  // Select bar — matches event screen
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 2, the shared components/SelectBar.tsx): selectBar, selectCount, selectBarBtns, selBtn, selBtnText
  selectBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, backgroundColor: Colors.background, gap: 8 },
  selectCount: { fontSize: 22, fontWeight: '500', color: Colors.white, lineHeight: 24 },
  selectBarBtns: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' },
  selBtn: { borderWidth: 0.5, borderColor: Colors.cardBorder, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9 },
  selBtnText: { fontSize: 13, color: Colors.textMuted },

  // Section + date headers
  sectionHeader: { backgroundColor: Colors.background, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, borderBottomWidth: 0.5, borderBottomColor: '#1a1a1a' },
  pinnedHeader: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  // ⚠ Copied from event.tsx's sectionTitleRow / sectionTitle / sectionCount /
  // sectionSub. The Event screen is the master — if it changes, change these
  // and guest-uploads.tsx to match.
  galleryTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  // at the user's request, 2026-10-17. Change one, change the other.
  galleryTitle: { ...Typography.sectionHeading, color: Colors.white },
  galleryCount: { fontSize: 14, color: '#888' },
  gallerySub: { fontSize: 13, color: '#666' },
  dateHeaderRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 18, paddingBottom: 8, backgroundColor: Colors.background, gap: 10 },
  // ⭐ lineHeight 24 = the date circle's box (20 + 2 padding each side), so the date row is the SAME
  // height with or without the circle (2026-12-09, [top-after-select-samsung], the user: "Yes but this should be
  // the same for apple also" — it is: one style for both phones). Was: the row grew ~4 points in select mode; after
  // Cancel the rows re-measured smaller while scrolling and Android stopped the ↑ Top scroll short.
  dateHeaderText: { fontSize: 15, fontWeight: '700', color: Colors.white, lineHeight: 24 },
  dateHeaderCircle: { padding: 2 },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the shared ScrollTopButton / DateCircle):
  // groupCircle: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)', backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the shared ScrollTopButton / DateCircle):
  // groupCircleSelected: { backgroundColor: Colors.background, borderColor: Colors.white },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the shared ScrollTopButton / DateCircle):
  // groupCircleTick: { fontSize: 11, fontWeight: '800', color: Colors.white },

  // Photo grid
  // The Event screen's row spacing since 2026-12-09 ([universal-grid] decision 1).
  // [Was: { flexDirection: 'row', paddingHorizontal: GAP, marginBottom: GAP }]
  photoRow: { flexDirection: 'row', gap: GAP, marginTop: GAP },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // thumbWrap: { overflow: 'hidden' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // thumb: { width: THUMB_SIZE, height: THUMB_SIZE },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // thumbPlaceholder: { width: THUMB_SIZE, height: THUMB_SIZE, backgroundColor: '#1a1a1a', justifyContent: 'center', alignItems: 'center' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // checkbox: { position: 'absolute', top: 5, right: 5, width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)', backgroundColor: 'rgba(255,255,255,0.5)', alignItems: 'center', justifyContent: 'center' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // checkboxSelected: { backgroundColor: Colors.background, borderColor: Colors.white },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // checkboxTick: { fontSize: 11, fontWeight: '800', color: Colors.white },

  // Empty state
  emptyState: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32, gap: 20 },
  emptyText: { fontSize: 15, color: '#888', textAlign: 'center', lineHeight: 22 },
  retryBtn: { borderWidth: 1.5, borderColor: Colors.accent, borderRadius: 8, paddingHorizontal: 24, paddingVertical: 10, ...PAGE_BUTTON, ...QUIET_BUTTON_FILL },
  retryBtnText: { fontSize: 14, fontWeight: '600', color: Colors.accent, ...PAGE_BUTTON_TEXT },

  // Lightbox
  lightboxInner: { flex: 1, backgroundColor: '#000' },
  lbHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 0.5, borderBottomColor: '#1a1a1a' },
  // Built from lbBtn so it can never drift from the other buttons. Every number
  // here matches event.tsx — read the comment there before changing any of it.
  lbClose: { marginLeft: 8, paddingHorizontal: 10, paddingVertical: 2 },
  // The copy drawn on the busy cover. Matches event.tsx.
  lbCloseOnCover: { position: 'absolute', right: 16, marginLeft: 0 },
  lbCloseText: { fontSize: 26, lineHeight: 26, color: '#888', includeFontPadding: false, textAlign: 'center' },
  lbCounter: { fontSize: 13, color: '#666', flex: 1 },
  lbActions: { flexDirection: 'row', gap: 8 },
  lbBtn: { borderWidth: 0.5, borderColor: '#2a2a2a', borderRadius: 7, paddingHorizontal: 12, paddingVertical: 6 },
  // lineHeight pinned so every chip in the row is 31 tall by arithmetic rather
  // than font metrics. Matches event.tsx.
  lbBtnText: { fontSize: 13, fontWeight: '500', color: '#888', lineHeight: 18 },
  lbImg: { width: SCREEN_WIDTH, height: SCREEN_WIDTH * 1.2 },
  lbImgWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  lbArrow: { position: 'absolute', top: 0, bottom: 0, width: 50, justifyContent: 'center', alignItems: 'center' },
  lbArrowText: { fontSize: 36, color: 'rgba(255,255,255,0.35)' },
  lbFooter: { paddingHorizontal: 16, paddingTop: 10 },
  lbFooterLine1: { fontSize: 13, color: '#ccc', marginBottom: 2 },
  lbFooterLine2: { fontSize: 12, color: '#888' },
// KEEP as written (2026-12-18, the size rule — constants/scale.ts): photoRow = drag-to-select maths; oval = the selfie crop maths (OVAL_W / OVAL_H);
// the date row's height must equal the DateCircle; lbImg is screen-width based.
}, { photoRow: true, oval: true, lbImg: true, dateHeaderText: ['lineHeight'], dateHeaderCircle: true });
