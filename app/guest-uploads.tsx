import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile): also imported here until then — memo, forwardRef
import {
  View, Text, TouchableOpacity, Pressable, Modal, ActivityIndicator,
  Image, Dimensions, Platform, StyleSheet, BackHandler,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
// import { Image as ExpoImage } from 'expo-image';
import LogoScreen, { useLogoCover } from '../components/LogoScreen';
import { FlashList, FlashListRef } from '@shopify/flash-list';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused on this screen since the shared UI-thread scroller, lib/useUiDragAutoScroll.tsx):
// import { createDragAutoScroll, type DragAutoScroll } from '../lib/dragAutoScroll';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
// import { LongPressPulse, type PulseHandle } from '../components/LongPressPulse';
import {
  Gesture, GestureDetector, GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Animated, {
  useSharedValue, useAnimatedStyle, withSpring, runOnJS,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import * as MediaLibrary from 'expo-media-library';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
// ⏸ DEAD 2026-11-08 — review after 2027-01-08; delete ONLY after the user confirms
// (project_prelaunch_tidyup.md). Unused since the iPhone save chain moved to lib/photoSave.ts.
// let PhotoSaver: { saveToPhotos: (fileUri: string, dateTakenMs: number, albumName: string) => Promise<string | null> } | null = null;
// try { PhotoSaver = require('photo-saver').default; } catch {}
import { getEventPhotos, QUICK_WAIT_MS, describeSkippedPhotos, isPhotoGoneError, DownloadCancelled, isDownloadCancelled } from '../lib/api';
import { WaitLine } from '../components/WaitLine';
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
import { useDeletePhotos } from '../lib/useDeletePhotos';
import { markGalleryChanged, photosRemovedSince, photosRemovedSoFar } from '../lib/galleryRefresh';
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
import { ScaledSheet, sz } from '../constants/scale';
import { tripLine } from '../lib/tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip
import { reportPerf, perfView } from '../lib/perf'; // ⏱ TEMPORARY — remove before the launch

const { width: SCREEN_WIDTH } = Dimensions.get('window');
// The grid size: the ONE shared place since 2026-12-09 (lib/photoGrid.ts) — the same numbers this screen always used.
const GAP = GRID_GAP;
const THUMB_SIZE = GRID_THUMB_SIZE;
const JPG_LIMIT = 40;
// G2 #13 (2026-12-13): the list could not be read (shown with Try again).
const LOAD_FAILED = "Couldn't load. Please check your connection.";
// Plan C: a row counts as "on screen" as soon as any of it shows.
const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 1, minimumViewTime: 100 };

type GuestPhotoItem = {
  id: string;
  takenAt: string;
  date: string;
  // From the server's photo list (2026-11-08): the ONE download name (missing →
  // that photo's download fails) and the photo's own uploader name ('Unknown
  // User' only when that account was deleted — set by the server).
  downloadName: string | null;
  uploadedByName: string | null;
  // Which gallery it belongs to. ⛔ The array itself stays FLAT and in display
  // order (main first, then other) because `photos[lightboxIndex]` is indexed
  // POSITIONALLY throughout this file. Splitting it into two arrays would
  // break the lightbox, selection and downloads — with no type error.
  // ⚠ No count here on purpose: `grep -c` counts this comment too, and one
  // line uses the expression twice, so any number written here reads as wrong
  // the moment someone checks it — and a warning that fails its own check is
  // a warning the next person dismisses.
  isOther: boolean;
};

type ListItem =
  | { type: 'gallery_header'; label: string; count: number; sub: string; key: string }
  | { type: 'date_header'; date: string; key: string; ids: string[] }
  | { type: 'photo_row'; photos: GuestPhotoItem[]; startIndex: number; key: string };

// ⭐ 2026-12-02 (the user: "Yes to both"): India time, as the Event screen and
// Find My Photos (this used the phone's own time zone), the same 'en-IN' style
// ("Sept"), and the YEAR when it is not this year — "9 Oct 2008". Without the
// year, 9 Oct 2008 and 9 Oct 2010 were put under ONE heading.
// [2026-12-18: moved, unchanged, to the shared lib/dateLabel.ts]
const formatDate = photoDateLabel;

function chunk<T>(arr: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i += size) result.push(arr.slice(i, i + size));
  return result;
}

// The photo tile: since 2026-12-09 the ONE shared tile, components/PhotoTile.tsx
// ([universal-grid] stage 1). This screen's own PhotoThumb was replaced by it.

export default function GuestUploadsScreen() {
  const params = useLocalSearchParams<{
    slug: string;
    adminPhone: string;
    viewerRole: string;
    guestMobile: string;
    guestName: string;
    guestRole: string;
    guestContactName: string;
    eventName: string;
    // ⭐ '1' = the Unknown User row of Manage Guests (2026-12-02): the photos
    // with no uploader (people who deleted their account).
    unknownUser?: string;
  }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showAlert, alertOverlay, isAlertVisible, backAlert } = useAlert();
  // Photo permission before a full-screen Download, as on the Event screen (2026-11-08).
  const { requestAppPermission, primingOverlay } = useAppPermission();

  const eventSlug = params.slug;
  const eventName = params.eventName || eventSlug;
  const adminPhone = params.adminPhone;
  const viewerRole = params.viewerRole as 'organiser' | 'coadmin';
  const guest = {
    mobile: params.guestMobile,
    name: params.guestName,
    role: params.guestRole as 'organiser' | 'coadmin' | 'user',
    contactName: params.guestContactName || null,
  };
  const unknownUser = params.unknownUser === '1';

  const [photos, setPhotos] = useState<GuestPhotoItem[]>([]);
  // The Photo order chosen on the Event screen (lib/photoOrder.ts, 2026-12-10), read at each load.
  const [sortOrder, setSortOrder] = useState<PhotoOrder>('desc');
  // ⛔ Image addresses load AS NEEDED (2026-10-29, plan C) — see lib/usePhotoUrls.ts.
  // This screen used to wait for EVERY address before showing anything.
  const { urls: photoUrls, request: requestUrls, sync: syncUrls } = usePhotoUrls(eventSlug, () => adminPhone);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'normal' | 'delete' | 'download'>('normal');
  const [selected, setSelected] = useState<Set<string>>(new Set());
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
  const [imageLoading, setImageLoading] = useState(false);
  const imageLoadingRef = useRef(false);
  const [deletingPhoto, setDeletingPhoto] = useState(false);
  // Bulk delete keeps its own flag, separate from the download ones below, so
  // a download can never be captioned "Deleting...".
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [eventExpired, setEventExpired] = useState(false);
  // ⭐ Photographer's photos event (2026-11-11, the user): one list in the
  // photographer's order (as the server sends it), and only the Organiser deletes.
  const [photographersPhotos, setPhotographersPhotos] = useState(false);
  const [downloadingPhoto, setDownloadingPhoto] = useState(false);
  // ⛔ THE PROGRESS DIALOG — added 2026-10-17, this screen had NONE.
  // It showed only a small spinner where the Download button had been, so a
  // 50-photo ZIP looked identical to a stalled app: no count, no bar, no way
  // to stop. event.tsx and my-photos.tsx both had the full dialog.
  // ⚠ The markup, wording and styles below are a COPY of my-photos.tsx.
  // Nothing enforces that they stay alike — if you change one, change all
  // three. See project-download-progress-ui.
  const [downloadingBulk, setDownloadingBulk] = useState(false);
  const [downloadKind, setDownloadKind] = useState<'jpg' | 'zip'>('jpg');
  const [downloadProgress, setDownloadProgress] = useState({ current: 0, total: 0 });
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
  const [sharingPhoto, setSharingPhoto] = useState(false);

  // This screen had NO keep-awake at all until 2026-10-10, while event.tsx and
  // my-photos.tsx both had it — so the phone could sleep part-way through a
  // bulk download here, and a multi-ZIP download of 50 photos per file is
  // exactly where that happens. STATE-driven, not called inside the download
  // functions, matching the other two screens.
  // ⚠ Was keyed on `actionLoading` until 2026-10-17. That flag is gone — it
  // only existed to spin the Download button, which the progress dialog now
  // covers. `downloadingBulk` is set by the same two functions and nothing
  // else, so the keep-awake behaviour is unchanged.
  // Single-photo download and share are deliberately NOT included, as on the
  // other two screens: they finish in seconds.
  useEffect(() => {
    if (downloadingBulk) {
      activateKeepAwakeAsync();
      return () => { deactivateKeepAwake(); };
    }
  }, [downloadingBulk]);

  // Refs for drag-to-select
  const photoRefsMap = useRef<Map<string, any>>(new Map());
  const flatListContainerRef = useRef<any>(null);
  const flatListLayoutRef = useRef({ x: 0, y: 0, h: 0 });
  const contentHeightRef = useRef(0); // the list's full height (scroll while dragging)
  const scrollOffsetRef = useRef(0);
  const accumulatedHeights = useRef<Record<string, number>>({});
  // ⭐ 2026-12-08 ([event-scroll-change] point 4, the user's "Yes"): the gallery
  // line under the guest's name lights up (gold) the gallery being scrolled through.
  const [currentGallery, setCurrentGallery] = useState<'main' | 'other'>('main');
  const currentGalleryRef = useRef<'main' | 'other'>('main');
  const listDataRef = useRef<ListItem[]>([]);
  // Needed to bring the grid to the photo the lightbox closed on.
  const listRef = useRef<FlashListRef<ListItem>>(null);
  // ⭐ EACH LIST HEARS ONLY ITS OWN SCROLLING (2026-12-09, the user: "Yes"). The list is
  // drawn fresh when delete mode switches (its key); a scroll report from the list it replaced
  // can still arrive a moment later (e.g. still coasting) and once set the screen's
  // position back to "far down" — pinned row + heading and ↑ Top over a list at the
  // top (the user's iPhone screenshot). A report from a replaced list is ignored.
  const listKey = mode === 'delete' ? 'gu-list-delete' : 'gu-list-all';
  const listKeyRef = useRef(listKey);
  listKeyRef.current = listKey;
  const handleScrollNowRef = useRef<(e: any) => void>(() => {});
  const scrollHandlersRef = useRef<Record<string, (e: any) => void>>({});
  if (!scrollHandlersRef.current[listKey]) {
    const k = listKey;
    scrollHandlersRef.current[k] = (e: any) => { if (listKeyRef.current === k) handleScrollNowRef.current(e); };
  }
  // ⭐ The ↑ Top button (2026-12-09, [top-button-all], the user: "Yes"): shown once the list
  // is scrolled down (over 300 points) — the shared components/ScrollTopButton.tsx.
  const [showScrollTop, setShowScrollTop] = useState(false);
  const dragAnchorIndexRef = useRef<number | null>(null);
  // ⭐ The photo the drag last reached + where the finger is (2026-12-09,
  // [drag-scroll-smooth], the user: "Yes"; protected item 5) — as the Event screen:
  // while the finger (or the list scrolling under it) stays on the SAME photo the
  // selection is not rebuilt; the list's scroll reports re-check the photo under it.
  const lastDragIndexRef = useRef<number | null>(null);
  const lastFingerRef = useRef<{ x: number; y: number } | null>(null);
  const dragModeRef = useRef<'select' | 'deselect' | null>(null);
  const committedSelectionRef = useRef<Set<string>>(new Set());
  const longPressAnchorRef = useRef<{ anchorFlatIndex: number; anchorContentY: number } | null>(null);
  // ⭐ DRAG LIKE THE EVENT SCREEN (2026-12-08, the user's "Yes"; test 4: "I have to
  // select the first photo and then remove my finger and drag"): a drag works as soon
  // as select mode is on — no first tap needed — and a long press followed by a slide
  // in one motion keeps SELECTING. Same refs as app/event.tsx (selectionActiveRef,
  // pressOpenedSelectRef); the gesture stays ALWAYS on (protected item 5: never
  // switched on while a finger is down) and does nothing outside select mode.
  const selectionActiveRef = useRef(false);
  const pressOpenedSelectRef = useRef(false);

  // ⭐ The lightbox's swipe / zoom / swipe-down gestures moved to the ONE shared
  // viewer, components/PhotoViewer.tsx (2026-11-05, the user's "Yes" — memory
  // project_download_progress_ui, UNIVERSAL VIEWER). Same rules (protected
  // item 5): direction locked once (dragAxis), 50 px sideways, zoom gating,
  // swipe-down 100 px / flick, blocked while busy, reset on every photo change.

  // ⭐ REPORT A PHOTO (2026-11-30, the user's yes) — the same pieces as the
  // Event screen; the rules and words are in lib/reports.ts.
  const { role: reportRole, marks: reportMarks, reload: reloadReportMarks, noteReported } = useReportMarks(eventSlug);
  const { deletePhotos, reviewOverlay, reviewOpen, backReview } = useDeletePhotos({
    slug: eventSlug,
    isOrganiser: (reportRole ?? viewerRole) === 'organiser',
    showAlert,
    reloadMarks: reloadReportMarks,
    onOpenReported: openReportedPhotos,
  });
  const { buttonFor: reportButton, reportOverlay, reportOpen, backReport } = useReportPhoto({
    slug: eventSlug,
    role: reportRole,
    marks: reportMarks,
    showAlert,
    onReported: noteReported,
    onRefused: reloadReportMarks,
    onOpenReported: openReportedPhotos,
  });
  // Report and Delete open Reported Photos the same way (2026-12-04).
  function openReportedPhotos(photoId?: string | null) {
    tripLine({ kind: 'button', op: 'reported-photos', scr: 'guest-uploads' }); // ⏱ TRIP LOG
    // 2026-12-04 (the user: "Yes to all"): Reported Photos is opened FIRST and the
    // full-screen photo closed after, so its fade shows the logo screen there,
    // not this screen for a moment.
    if (lightboxVisibleRef.current) showLogoCover(); // current value: Delete calls this after a wait
    router.push({ pathname: '/reported-photos', params: { slug: eventSlug, ...(photoId ? { photoId } : {}) } });
    setLightboxVisible(false); // so nothing covers the new page
  }
  // Android's back button closes only what is on top (S11).
  // An error on top of the report pop-up (its note is kept): back must not close
  // the pop-up hidden under it. Inside the full-screen photo the phone asks only
  // this rule. Every other pop-up works as before.
  const backTop = (): boolean => backAlert() || (isAlertVisible && reportOpen) || backReport() || backReview();
  // Photos removed in Reported Photos: taken out (and unticked) once on return.
  const removedReadRef = useRef(photosRemovedSoFar());
  useFocusEffect(useCallback(() => {
    const gone = new Set(photosRemovedSince(eventSlug, removedReadRef.current));
    removedReadRef.current = photosRemovedSoFar();
    if (gone.size === 0) return;
    setPhotos(prev => prev.filter(p => !gone.has(p.id)));
    setSelected(prev => new Set([...prev].filter(id => !gone.has(id))));
  }, [eventSlug]));
  // Android back button while selecting: cancels select mode first, with the same
  // check as Cancel; pressed again it leaves (2026-12-09, the user: "Yes for all 5").
  const backTopNowRef = useRef(backTop);
  backTopNowRef.current = backTop;
  useFocusEffect(useCallback(() => {
    if (mode === 'normal') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (backTopNowRef.current()) return true; // a pop-up on top closes first (as event.tsx)
      if (isAlertVisible) return true;
      if (backDuringDownload()) return true; // downloading: ask first (lib/downloadBack.ts)
      void cancelWithCheck();
      return true;
    });
    return () => sub.remove();
  }, [mode, isAlertVisible])); // eslint-disable-line react-hooks/exhaustive-deps

  // Delete mode leaves out the photos this person may not delete because of a
  // report. ⛔ `photos` itself is never split or filtered: the full-screen
  // photo finds its photo by position in it, and opens only in normal mode,
  // where these two lists are the same.
  const shownPhotos = useMemo(
    () => (mode === 'delete' ? photos.filter(p => !reportMarks[p.id]?.no_delete) : photos),
    [mode, photos, reportMarks],
  );
  // "No photos to delete." replaces the list; when it comes back it starts at
  // the top, so the position drag-to-select starts from must too.
  useEffect(() => { if (shownPhotos.length === 0) scrollOffsetRef.current = 0; }, [shownPhotos]);
  // Reported while ticked: hidden, so it must not stay ticked.
  useEffect(() => {
    if (mode !== 'delete') return;
    setSelected(prev => {
      const next = [...prev].filter(id => !reportMarks[id]?.no_delete);
      return next.length === prev.size ? prev : new Set(next);
    });
  }, [mode, reportMarks]);

  // Fetch on mount
  useEffect(() => {
    fetchPhotos();
  }, []);

  // The lightbox's loading flag (it hides the ‹ › arrows while a photo loads)
  // is now set by the shared viewer's onLoadingChange.

  // Unknown User: the photos with no uploader any more (2026-12-02). The NAME is
  // checked too: a viewer who is a plain guest gets everyone else's photos without
  // a number, and Delete Account sets exactly this name (onealbum-trial
  // users/delete/route.ts). One rule, used by the load and the Cancel check.
  function isThisGuests(p: { uploaded_by_mobile?: string | null; uploaded_by_name?: string | null }): boolean {
    return unknownUser
      ? p.uploaded_by_mobile == null && p.uploaded_by_name === 'Unknown User'
      : p.uploaded_by_mobile === guest.mobile;
  }

  async function fetchPhotos(): Promise<number> {
    setLoading(true);
    // ⭐ The loading circle replaces the list, so it comes back at the top: the
    // scroll position drag-to-select reads must be 0 too (2026-12-01 "Yes to
    // all": e.g. after deleting several photos).
    scrollOffsetRef.current = 0;
    setError(null);
    try {
      perfView.open('gu'); // ⏱ PERF
      const data = await getEventPhotos(eventSlug, adminPhone, undefined, QUICK_WAIT_MS);
      perfView.listLoaded(); // ⏱ PERF
      // G2 #13 (2026-12-13, the user: "Yes"): an error answer is not an empty
      // list — say it could not load, with Try again. [Was: "No photos uploaded yet."]
      if (!data || data.error || !Array.isArray(data.photos)) {
        // The server's own reason when it gave one (removed, expired…); else the connection line.
        setError(typeof data?.error === 'string' && data.error ? data.error : LOAD_FAILED);
        return 0;
      }
      // For the Admin-after-expiry rule below (the server refuses anyway).
      setEventExpired(!!(data?.event?.expires_at && new Date(data.event.expires_at) < new Date()));
      const pp = data?.event?.photographers_photos === true;
      setPhotographersPhotos(pp);
      // ⚠ These two were MERGED into one list until 2026-10-17, so this screen
      // showed every photo under "Photo Gallery" while the Event and My Photos
      // screens separated them. Kept apart now, main first.
      type Row = { id: string; taken_at: string; uploaded_by_mobile: string | null; thumbnail_path?: string | null; download_name?: string | null; uploaded_by_name?: string | null };
      // The order chosen on the Event screen (2026-12-10, the user: "Guest Uploads and
      // Find My Photos should follow the sorting the user has chosen on the Event Screen").
      // [Was: always oldest first.] ⛔ Applied HERE, where the one flat list is built
      // (main then other, RULE D50), so the grid, the full-screen photo and drag-to-select
      // all keep reading the same positions.
      const order = await readPhotoOrder();
      setSortOrder(order);
      // A Photographer's photos event keeps the server's order (the
      // photographer's file-name order); every other event: by date, in the chosen order.
      const forGuest = (rows: Row[]) => {
        const own = rows.filter(isThisGuests);
        return pp ? own : inPhotoOrder(own, order, r => r.taken_at);
      };

      const mainRows = forGuest((data.photos ?? []) as Row[]);
      const otherRows = forGuest((data.otherPhotos ?? []) as Row[]);
      const mine: Row[] = [...mainRows, ...otherRows];
      const otherIds = new Set(otherRows.map(p => p.id));

      if (mine.length === 0) {
        setPhotos([]);
        setLoading(false);
        return 0;
      }

      // The grid is shown at once; addresses follow as rows come into view.
      syncUrls(mine);
      requestUrls(mine.slice(0, 60).map(p => p.id));

      const items: GuestPhotoItem[] = mine.map(p => ({
        id: p.id,
        takenAt: p.taken_at,
        date: formatDate(p.taken_at),
        downloadName: p.download_name ?? null,
        uploadedByName: p.uploaded_by_name ?? null,
        isOther: otherIds.has(p.id),
      }));
      setPhotos(items);
      return items.length;
    } catch {
      setError(LOAD_FAILED);
      return 0;
    } finally {
      setLoading(false);
    }
  }

  const listItems = useMemo((): ListItem[] => {
    const items: ListItem[] = [];
    let flatIndex = 0;

    // Two sections, matching the Event and My Photos screens. `photos` is
    // ordered main-then-other, so walking each half in turn keeps flatIndex
    // aligned with the positional lookups elsewhere.
    const section = (list: GuestPhotoItem[], label: string, sub: string, tag: string) => {
      if (list.length === 0) return;   // no empty heading
      items.push({ type: 'gallery_header', label, count: list.length, sub, key: `gallery_${tag}` });

      // Photographer's photos event: no date headings — rows straight through.
      if (photographersPhotos) {
        const rows = chunk(list, 3);
        for (let r = 0; r < rows.length; r++) {
          items.push({ type: 'photo_row', photos: rows[r], startIndex: flatIndex, key: `row_${tag}_pp_${r}` });
          flatIndex += rows[r].length;
        }
        return;
      }

      const groups: { date: string; photos: GuestPhotoItem[] }[] = [];
      for (const photo of list) {
        const existing = groups.find(g => g.date === photo.date);
        if (existing) existing.photos.push(photo);
        else groups.push({ date: photo.date, photos: [photo] });
      }
      for (const group of groups) {
        // ⚠ Keys carry the section: two dates can repeat across sections and
        // duplicate keys would make the list misbehave. (2026-12-02: groups.find
        // keeps ONE group per heading, and the heading now has the year, so the
        // heading alone is unique here.)
        items.push({ type: 'date_header', date: group.date, key: `date_${tag}_${group.date}`, ids: group.photos.map(p => p.id) });
        const rows = chunk(group.photos, 3);
        for (let r = 0; r < rows.length; r++) {
          const row = rows[r];
          items.push({ type: 'photo_row', photos: row, startIndex: flatIndex, key: `row_${tag}_${group.date}_${r}` });
          flatIndex += row.length;
        }
      }
    };

    section(shownPhotos.filter(p => !p.isOther), 'Photo Gallery',
      photographersPhotos ? '(in file-name order)' : `(grouped by date · ${orderWords(sortOrder)})`, 'main');
    // ⚠ A DIFFERENT SUBTITLE ON PURPOSE: these photos are here BECAUSE their
    // date cannot be trusted, so "grouped by date" would be untrue. Same
    // wording the Event screen uses.
    // Shown name "Other Photos" since 2026-12-10 (was "Other Photos Gallery"; code keeps `other`).
    section(shownPhotos.filter(p => p.isOther), 'Other Photos',
      `(no camera date — sorted by the date\non the phone · ${orderWords(sortOrder)})`, 'other');

    listDataRef.current = items;
    return items;
  }, [shownPhotos, photographersPhotos, sortOrder]);

  // 'other' once the Other Photos Gallery heading reaches the top (measured from
  // the rows' real heights, as the drag-select lookup does); a guest with only
  // other photos is always in 'other'.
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
  function syncCurrentGallery() {
    const items = listDataRef.current;
    const hasMain = items.some(i => i.key === 'gallery_main');
    let next: 'main' | 'other' = hasMain ? 'main' : 'other';
    // Where the list itself has drawn the Other Photos Gallery heading (listPositions).
    const at = items.findIndex(i => i.key === 'gallery_other');
    if (at >= 0) {
      const pos = listPositions(items.slice(0, at + 1));
      if (pos.length === at + 1 && scrollOffsetRef.current >= pos[at].y) next = 'other';
    }
    if (currentGalleryRef.current !== next) {
      currentGalleryRef.current = next;
      setCurrentGallery(next);
    }
  }
  useEffect(() => { syncCurrentGallery(); }, [listItems]); // eslint-disable-line react-hooks/exhaustive-deps

  // photoUrls is here so a row already on screen re-draws when its addresses arrive.
  const flatListExtraData = useMemo(() => ({ selected, mode, photoUrls, reportMarks }), [selected, mode, photoUrls, reportMarks]);

  const lightboxUrls = photos[lightboxIndex] ? photoUrls[photos[lightboxIndex].id] : undefined;
  const lightboxImageUrl = lightboxUrls?.displayUrl ?? lightboxUrls?.thumbUrl ?? null;

  // ── Image addresses for what is about to be shown (plan C) ──────────────
  const visibleRowsRef = useRef<{ first: number; last: number }>({ first: 0, last: 8 });
  const requestAroundVisible = useCallback(() => {
    const { first, last } = visibleRowsRef.current;
    requestUrls(idsAroundRows(listDataRef.current, first, last,
      row => (row.type === 'photo_row' ? row.photos.map(p => p.id) : [])));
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
      .map(d => photos[lightboxIndex + d]?.id)
      .filter(Boolean) as string[]);
  }, [lightboxVisible, lightboxIndex, photos, requestUrls]);

  // Closing the lightbox used to leave the grid exactly where it was when the
  // lightbox opened: the Modal sits OVER this screen, so the list never
  // unmounts and keeps its old scroll position. Bring it to the photo the user
  // actually finished on. ONE effect covers EVERY way of closing -- the header
  // x, the swipe down, and Android's back button.
  const lightboxWasVisible = useRef(false);
  useEffect(() => {
    if (lightboxWasVisible.current && !lightboxVisible && photos.length > 0) {
      // A photo deleted from inside the lightbox is already out of this array
      // and lightboxIndex is clamped, so whatever sits at this index IS the
      // nearest surviving photo -- which is what "closest photo" asks for.
      const target = photos[Math.min(lightboxIndex, photos.length - 1)];
      if (target) {
        const row = listDataRef.current.findIndex(
          it => it.type === 'photo_row' && it.photos.some(p => p.id === target.id)
        );
        // viewPosition 0.5 centres it rather than parking it under the header.
        if (row >= 0) {
          listRef.current?.scrollToIndex({ index: row, animated: false, viewPosition: 0.5 })
            .catch(() => {});
        }
      }
    }
    lightboxWasVisible.current = lightboxVisible;
  }, [lightboxVisible, lightboxIndex, photos]);
  const showDeleteBtn = viewerRole === 'organiser' || guest.role === 'user' || guest.mobile === adminPhone;
  // ⭐ An Admin cannot delete after the event expires (the server refuses with
  // "This event has expired."): the button stays but is greyed out, matching
  // the event screen (decided 2026-10-27, built 2026-10-30).
  // Photographer's photos event (2026-11-11): only the Organiser deletes — an
  // Admin's Delete stays in place, greyed, like after expiry.
  const adminDeleteClosed = viewerRole === 'coadmin' && (eventExpired || photographersPhotos);

  function navigateLightbox(delta: number) {
    setLightboxIndex(prev => {
      const next = prev + delta;
      if (next < 0 || next >= photos.length) return prev;
      return next;
    });
  }

  function toggleSelect(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function selectAll() {
    if (selected.size === shownPhotos.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(shownPhotos.map(p => p.id)));
    }
  }

  // ⭐ CANCEL: REFRESH ONLY IF PHOTOS CHANGED (2026-12-08). The user's reason for the
  // refresh: "photos might be uploaded or deleted between the select mode" → "Yes for
  // all 3 screens including the Event screen". Cancel leaves select mode and stays in
  // place, then quietly asks the server for the list: a photo added or removed → the
  // NORMAL refresh (back to the top — the decided design, project_event_refresh.md);
  // nothing changed → nothing moves. Never while selecting again / the full-screen
  // photo is open (the next refresh catches up). No connection → nothing happens.
  // The full-screen photo, live (a refresh never runs under it).
  const lightboxOpenRef = useRef(false);
  lightboxOpenRef.current = lightboxVisible;
  // The photos shown NOW — Cancel's check also runs after a download (2026-12-09),
  // from a ZIP's finish step set up before the download started.
  const photosNowRef = useRef(photos);
  photosNowRef.current = photos;
  const modeNowRef = useRef(mode);
  modeNowRef.current = mode;
  // ⭐ DELETE MODE STARTS AND ENDS AT THE TOP (2026-12-09, [mode-switch-blank], the user:
  // "Yes for both"). Delete mode shows a different, shorter list; changing the list
  // while scrolled far down left the iPhone blank (no finger scroll, only ↑ Top) and
  // froze the Samsung. So the list is drawn FRESH at the top in the same step as the
  // mode change (freshListAtTop + the list's key) — no in-between screen. [The first
  // fix (top, then the mode 0.1 s later) left a gap the user could press into.]
  // Download mode keeps its place.
  // One step: the list is drawn fresh at the top (its key below) [replaced the
  // two-step "top, then delete mode 0.1 s later"].
  function freshListAtTop() {
    // Stop listening to the OLD list at once (measured 2026-12-09: its last scroll report
    // arrives at 0 ms, before the redraw, and put the far-down place back) — the
    // fresh list's key is set at the redraw.
    listKeyRef.current = '';
    scrollOffsetRef.current = 0;
    setShowScrollTop(false);
  }
  function startDeleteMode() {
    tripLine({ kind: 'button', op: 'delete-mode', scr: 'guest-uploads' }); // ⏱ TRIP LOG
    freshListAtTop();
    setMode('delete');
  }
  async function cancelWithCheck() {
    const shown = new Set(photosNowRef.current.map(p => p.id));
    if (modeNowRef.current === 'delete') freshListAtTop(); // leaving delete mode: a fresh list at the top
    cancelMode();
    try {
      const data = await getEventPhotos(eventSlug, adminPhone);
      if (!data || data.error) return;
      const now: string[] = [...(data.photos ?? []), ...(data.otherPhotos ?? [])]
        .filter(isThisGuests).map((p: { id: string }) => p.id);
      const changed = now.length !== shown.size || now.some(id => !shown.has(id));
      if (!changed || selectionActiveRef.current || lightboxOpenRef.current) return;
      void fetchPhotos();
    } catch { /* no connection: stay as it is */ }
  }

  function cancelMode() {
    setMode('normal');
    setSelected(new Set());
    longPressAnchorRef.current = null;
    committedSelectionRef.current = new Set(); // fix C (2026-12-08): no old selection carried over
  }

  function getPhotoIndexAtPosition(absX: number, absY: number): number | null {
    if (!selectionActiveRef.current) return null;

    const fingerContentY = absY - flatListLayoutRef.current.y + scrollOffsetRef.current;
    const contentX = absX - flatListLayoutRef.current.x;
    const col = Math.min(Math.max(Math.floor(contentX / (THUMB_SIZE + GAP)), 0), 2);

    let photoFlatIndex = 0;
    const items = listDataRef.current;
    // Where the list itself has drawn each row (listPositions, 2026-12-08).
    const pos = listPositions(items, fingerContentY);
    for (let i = 0; i < pos.length; i++) {
      const item = items[i];
      if (item.type === 'photo_row') {
        if (fingerContentY >= pos[i].y && fingerContentY < pos[i].y + pos[i].h) {
          return Math.min(photoFlatIndex + col, photoFlatIndex + item.photos.length - 1);
        }
        photoFlatIndex += item.photos.length;
      }
    }
    return null;
  }

  function getPhotoIdAtFlatIndex(index: number): string | null {
    let flatIndex = 0;
    for (const item of listDataRef.current) {
      if (item.type === 'photo_row') {
        if (index < flatIndex + item.photos.length) {
          return item.photos[index - flatIndex].id;
        }
        flatIndex += item.photos.length;
      }
    }
    return null;
  }

  function applyDragRange(anchorIndex: number, currentIndex: number, dragMode: 'select' | 'deselect') {
    const lo = Math.min(anchorIndex, currentIndex);
    const hi = Math.max(anchorIndex, currentIndex);
    const next = new Set(committedSelectionRef.current);
    for (let i = lo; i <= hi; i++) {
      const id = getPhotoIdAtFlatIndex(i);
      if (id) { if (dragMode === 'select') next.add(id); else next.delete(id); }
    }
    setSelected(next);
  }

  function setAnchorForPhoto(photoId: string) {
    let flatIndex = 0;
    let found = false;
    for (const item of listDataRef.current) {
      if (item.type === 'photo_row') {
        const idx = item.photos.findIndex(p => p.id === photoId);
        if (idx >= 0) {
          flatIndex += idx;
          found = true;
          break;
        }
        flatIndex += item.photos.length;
      }
    }
    if (!found) return;
    const ref = photoRefsMap.current.get(photoId);
    if (!ref) return;
    ref.measureInWindow((x: number, y: number) => {
      const contentY = y - flatListLayoutRef.current.y + scrollOffsetRef.current;
      longPressAnchorRef.current = { anchorFlatIndex: flatIndex, anchorContentY: contentY };
    });
  }

  const onDragStart = useCallback((absX: number, absY: number) => {
    if (!selectionActiveRef.current) return;
    committedSelectionRef.current = new Set(selected);
    const index = getPhotoIndexAtPosition(absX, absY);
    if (index === null) return;
    const anchorId = getPhotoIdAtFlatIndex(index);
    // A drag flowing straight out of the long press keeps selecting (as the Event screen).
    const dragMode = pressOpenedSelectRef.current
      ? 'select'
      : anchorId && committedSelectionRef.current.has(anchorId) ? 'deselect' : 'select';
    dragAnchorIndexRef.current = index;
    lastDragIndexRef.current = index;
    lastFingerRef.current = { x: absX, y: absY };
    dragModeRef.current = dragMode;
    applyDragRange(index, index, dragMode);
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
  useEffect(() => { selectionActiveRef.current = mode !== 'normal'; }, [mode]);

  const dragGesture = useMemo(() => Gesture.Pan()
    // ALWAYS on (2026-12-08): was switched on only in select mode — switched on
    // while the finger that long-pressed was still down, so it could not drag.
    .enabled(true)
    .activeOffsetX([-8, 8])
    .onStart((e) => { 'worklet'; runOnJS(onDragStart)(e.absoluteX, e.absoluteY); })
    .onUpdate((e) => { 'worklet'; runOnJS(onDragUpdate)(e.absoluteX, e.absoluteY); })
    .onFinalize(() => { 'worklet'; runOnJS(onDragEnd)(); })
  , [onDragStart, onDragUpdate, onDragEnd]);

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
      return { top: l.y, bottom: l.y + l.h };
    },
    getMaxOffset: () => contentHeightRef.current - flatListLayoutRef.current.h,
  });
  const autoScrollRef = useRef(uiAutoScroll);
  autoScrollRef.current = uiAutoScroll;
  useEffect(() => () => { autoScrollRef.current?.stop(); }, []);
  // Review fix 4 (2026-12-08): leaving select mode stops any scrolling at once,
  // even if a finger is still held at the edge.
  useEffect(() => { if (mode === 'normal') autoScrollRef.current?.stop(); }, [mode]);

  const handleThumbPress = useCallback((photoId: string, flatIndex: number) => {
    if (mode !== 'normal') {
      if (!longPressAnchorRef.current) setAnchorForPhoto(photoId);
      toggleSelect(photoId);
    } else {
      setLightboxIndex(flatIndex);
      setLightboxVisible(true);
    }
  }, [mode]);

  const handleThumbLongPress = useCallback((photoId: string) => {
    if (mode === 'normal') {
      pressOpenedSelectRef.current = true;
      // Fix C (2026-12-08): a long press that flows straight into a drag must start
      // from THIS photo, never from an older saved selection — so the drag handlers
      // know at once that selecting has started and what is selected.
      selectionActiveRef.current = true;
      committedSelectionRef.current = new Set([photoId]);
      setMode('download');
      setAnchorForPhoto(photoId);
      toggleSelect(photoId);
    }
  }, [mode]);

  handleScrollNowRef.current = handleScroll;
  function handleScroll(e: any) {
    scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
    setShowScrollTop(e.nativeEvent.contentOffset.y > 300);
    syncCurrentGallery();
    // While the UI thread scrolls under a still finger, tick what is under it now
    // (skipped while it is still the same photo) — as the Event screen (2026-12-09).
    if (autoScrollRef.current.isActive()) {
      const f = lastFingerRef.current;
      if (f) onDragUpdate(f.x, f.y);
    }
  }

  // ⭐ Both delete buttons on this screen use the ONE shared delete question
  // (lib/deletePrompt.ts, 2026-10-30), through lib/useDeletePhotos.tsx (the
  // Organiser's Reported viewer, 2026-11-30). What happens AFTER stays here.
  async function handleLightboxDelete(photoId: string) {
    deletePhotos({
      photoIds: [photoId],
      setBusy: setDeletingPhoto,
      onDeleted: (_mode, skipped) => {
        if (skipped.includes(photoId)) return; // not deleted: it stays on screen
        markGalleryChanged(eventSlug); // the event screen behind reloads on return
        // ⭐ 2026-12-11 (the user: "Yes" — overnight report low item #6): the
        // list is updated from its LATEST state (as the Event screen does), so
        // a change made while the delete was on its way is not undone.
        // The close / stay decision is made from that same latest list (the
        // way the Recycle bin's removeFromList does).
        setPhotos(prev => {
          const next = prev.filter(p => p.id !== photoId);
          if (next.length === 0) setLightboxVisible(false);
          else setLightboxIndex(i => Math.min(i, next.length - 1));
          return next;
        });
      },
    });
  }

  async function handleLightboxDownload() {
    tripLine({ kind: 'button', op: 'download-one', scr: 'guest-uploads' }); // ⏱ TRIP LOG
    const photo = photos[lightboxIndex];
    if (!photo) return;
    showAlert('Download photo', Platform.OS === 'ios' ? 'Save this photo to your Photos?' : 'Save this photo to your Downloads folder?', [
      {
        text: 'Download', onPress: async () => {
          setDownloadingPhoto(true);
          try {
            // ⭐ The one save step (lib/photoSave.ts, 2026-11-08); name from the server.
            const tPerf = Date.now(); // ⏱ PERF
            await savePhotoToPhone({
              photoId: photo.id, fileName: photo.downloadName, eventSlug, eventName, idPhone: adminPhone,
              dateTakenMs: photo.takenAt ? new Date(photo.takenAt).getTime() : undefined,
            });
            reportPerf('gu', { kind: 'download', op: 'full-jpg', ms: Date.now() - tPerf }); // ⏱ PERF
            const folderName = Platform.OS === 'android' ? await androidFolderName(eventSlug, eventName) : '';
            showAlert('Downloaded', Platform.OS === 'ios' ? 'Photo saved to your Photos.' : `Photo saved to Downloads/${folderName}.`);
          } catch (e) {
            showAlert('Download failed', isPhotoGoneError(e) ? 'This photo is no longer in the event.' : "This photo couldn't be downloaded. Please try again.");
          } finally {
            setDownloadingPhoto(false);
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function handleLightboxShare() {
    tripLine({ kind: 'button', op: 'share-one', scr: 'guest-uploads' }); // ⏱ TRIP LOG
    const photo = photos[lightboxIndex];
    if (!photo) return;
    setSharingPhoto(true);
    try {
      // ⭐ The one share step (lib/photoSave.ts): the date-stamped file.
      const tPerf = Date.now(); // ⏱ PERF
      await sharePhoto({ photoId: photo.id, fileName: photo.downloadName, idPhone: adminPhone, stillOpen: () => lightboxVisibleRef.current });
      reportPerf('gu', { kind: 'download', op: 'full-share', ms: Date.now() - tPerf }); // ⏱ PERF
    } catch (e) {
      showAlert('Share failed', isPhotoGoneError(e) ? 'This photo is no longer in the event.' : "This photo couldn't be shared. Please try again.");
    } finally {
      setSharingPhoto(false);
    }
  }

  async function handleDelete() {
    const ids = [...selected];
    if (ids.length === 0) return;
    deletePhotos({
      photoIds: ids,
      setBusy: setDeletingBulk,
      onDeleted: async () => {
        markGalleryChanged(eventSlug); // the event screen behind reloads on return
        setMode('normal');
        setSelected(new Set());
        await fetchPhotos();
      },
    });
  }

  async function handleDownload() {
    tripLine({ kind: 'button', op: 'download-selected', scr: 'guest-uploads' }); // ⏱ TRIP LOG
    const ids = [...selected];
    if (ids.length === 0) return;

    // ⭐ Always a choice (2026-11-07) — same as the Event screen. Above
    // JPG_LIMIT, JPG asks once more; more than one ZIP → Save as ZIP asks
    // once more, naming how many.
    // 2026-12-14 (the user: "Yes to all"): heading + grey line, the same as the Event screen.
    showAlert(
      `Download ${ids.length} photo${ids.length > 1 ? 's' : ''}`,
      'How would you like to download?',
      [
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
          onPress: () => { chooseZip({ ids, slug: eventSlug, showAlert, saveOnPhone: doDownloadZip, rows: listDataRef.current, onEmailed: () => { void cancelWithCheck(); } }); },
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }

  // ⏱ TEMPORARY (2026-11-10, the user's "Yes"): one RUN_SUMMARY line per finished
  // multi-photo download. Remove before the launch (project_performance_tests.md).
  async function doDownloadZip(ids: string[]) {
    const tRun = Date.now(); // ⏱ PERF
    try { await doDownloadZipInner(ids); }
    finally { reportPerf('gu', { kind: 'summary', op: 'zip', n: ids.length, cancelled: downloadCancelledRef.current ? 1 : 0, ms: Date.now() - tRun }); } // ⏱ PERF
  }
  async function doDownloadZipInner(ids: string[]) {
    // ⭐ The one shared ZIP step (lib/zipDownload.ts, 2026-12-07, [universal-zip]
    // — the user's "Yes" to steps 1–7): View + Retry, the background notification,
    // the Android folder in the message, plain failure reasons, a 2-minute build wait.
    await downloadZips({
      slug: eventSlug, eventName, adminPhone, perfTag: 'gu',
      cancelledRef: downloadCancelledRef, abortRef: zipAbortRef, taskRef: zipTaskRef,
      onStart: () => setDownloadKind('zip'),
      setBusy: setDownloadingBulk, setProgress: setDownloadProgress, setBytes: setZipBytes,
      showAlert,
      onFinished: () => { void cancelWithCheck(); }, // [was: setMode('normal'); setSelected(new Set())]
      onView: (retryable) => { requestUrls(retryable); setSkippedIds(retryable); setSkippedViewerVisible(true); },
      retry: (retryable) => { doDownloadZip(retryable); },
    }, ids);
  }

  // ⏱ TEMPORARY (2026-11-10, the user's "Yes"): one RUN_SUMMARY line per finished
  // multi-photo download. Remove before the launch (project_performance_tests.md).
  async function doDownloadJpgs(ids: string[]) {
    const tRun = Date.now(); // ⏱ PERF
    try { await doDownloadJpgsInner(ids); }
    finally { reportPerf('gu', { kind: 'summary', op: 'select-jpg', n: ids.length, cancelled: downloadCancelledRef.current ? 1 : 0, ms: Date.now() - tRun }); } // ⏱ PERF
  }
  async function doDownloadJpgsInner(ids: string[]) {
    downloadCancelledRef.current = false;
    setDownloadKind('jpg');
    setDownloadProgress({ current: 0, total: ids.length });
    setDownloadingBulk(true);
    // ⚠ Above the try so the catch can read it — as event.tsx does.
    let saved = 0;
    try {
      let folderName = await SecureStore.getItemAsync(`downloads_folder_name_${eventSlug}`);
      if (!folderName) {
        folderName = eventName;
        await SecureStore.setItemAsync(`downloads_folder_name_${eventSlug}`, folderName);
      }
      // ⛔ `failed` used to be counted and then NEVER SHOWN — a photo could
      // vanish from a download and the alert still read "N JPGs saved".
      const failedIds: string[] = [];
      const goneIds: string[] = [];

      let done = 0;
      for (const id of ids) {
        if (downloadCancelledRef.current) break;
        try {
          const photo = photos.find(p => p.id === id);
          // ⭐ The one save step (lib/photoSave.ts); no name → counted as failed.
          const tPerf = Date.now(); // ⏱ PERF
          await savePhotoToPhone({
            photoId: id, fileName: photo?.downloadName, eventSlug, eventName, idPhone: adminPhone,
            dateTakenMs: photo?.takenAt ? new Date(photo.takenAt).getTime() : undefined,
          });
          reportPerf('gu', { kind: 'download', op: 'select-jpg', ms: Date.now() - tPerf }); // ⏱ PERF
          saved++;
        } catch (e) { (isPhotoGoneError(e) ? goneIds : failedIds).push(id); }
        done++;
        setDownloadProgress({ current: done, total: ids.length });
      }

      void cancelWithCheck(); // after a download: stay + refresh only if changed (2026-12-09) [was: setMode('normal'); setSelected(new Set())]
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

  // The ZIP save (iPhone share sheet / Android Downloads) lives in lib/zipDownload.ts
  // since 2026-12-07 — moved there word for word ([universal-zip]).

  // The two gallery counts for the header line, matching the Event screen.
  // ⚠ Plain consts on purpose — NOT useMemo. The list is small, and a hook
  // added here for no gain is a hook that can be moved into the wrong place
  // later. See feedback_test_what_the_file_does.
  const otherCount = photos.filter(p => p.isOther).length;
  const mainCount = photos.length - otherCount;

  function renderActionRow() {
    if (mode === 'normal') {
      // ⭐ The shared photo-screen button row (components/PhotoActionRow.tsx,
      // 2026-11-10) — the same as the Event screen and Find My Photos.
      return (
        <PhotoActionRow
          left={showDeleteBtn ? { label: 'Delete Photos', disabled: adminDeleteClosed, onPress: startDeleteMode } : undefined}
          right={{ label: 'Download Photos', onPress: () => setMode('download') }}
        />
      );
    }

    const isDelete = mode === 'delete';
    // ⭐ The ONE select bar (components/SelectBar.tsx, 2026-12-09 stage 2), fixed above
    // the list as before. No spinner on its button (the 2026-10-17 note: a second,
    // contradictory indicator behind the progress dialog). Download first shows the
    // photo-permission explanation, like the Event screen (2026-12-09).
    return (
      <SelectBar
        count={selected.size}
        allSelected={shownPhotos.length > 0 && selected.size === shownPhotos.length}
        onSelectAll={selectAll}
        onCancel={() => { void cancelWithCheck(); }}
        actions={[isDelete
          ? { label: 'Delete', tone: 'danger', disabled: selected.size === 0, onPress: handleDelete }
          : { label: 'Download', tone: 'accent', disabled: selected.size === 0, onPress: () => requestAppPermission('gallery', handleDownload, adminPhone || null) }]}
      />
    );
  }

  function renderItem({ item }: { item: ListItem }) {
    return (
      <View onLayout={(e) => {
        accumulatedHeights.current[item.key] = e.nativeEvent.layout.height;
      }}>
        {renderItemContent(item)}
      </View>
    );
  }

  function renderItemContent(item: ListItem) {
    if (item.type === 'gallery_header') {
      return (
        <View style={styles.galleryHeading}>
          <View style={styles.galleryTitleRow}>
            <Text style={styles.galleryTitle}>{item.label}</Text>
            <Text style={styles.galleryCount}>{item.count}</Text>
          </View>
          <Text style={styles.gallerySub}>{item.sub}</Text>
        </View>
      );
    }
    if (item.type === 'date_header') {
      const allGroupSelected = item.ids.length > 0 && item.ids.every(id => selected.has(id));
      return (
        <View style={styles.dateHeaderRow}>
          {mode !== 'normal' && (
            <TouchableOpacity
              style={styles.dateHeaderCircle}
              onPress={() => {
                setSelected(prev => {
                  const next = new Set(prev);
                  if (allGroupSelected) {
                    item.ids.forEach(id => next.delete(id));
                  } else {
                    item.ids.forEach(id => next.add(id));
                  }
                  committedSelectionRef.current = next;
                  return next;
                });
              }}
            >
              <DateCircle selected={allGroupSelected} />
            </TouchableOpacity>
          )}
          <Text style={styles.dateHeader}>{item.date}</Text>
        </View>
      );
    }
    if (item.type === 'photo_row') {
      return (
        <View style={styles.photoRow}>
          {item.photos.map((photo, colIdx) => (
            <PhotoTile
              key={photo.id}
              ref={(r: any) => {
                if (r) photoRefsMap.current.set(photo.id, r);
                else photoRefsMap.current.delete(photo.id);
              }}
              photoId={photo.id}
              index={item.startIndex + colIdx}
              thumbUrl={photoUrls[photo.id]?.thumbUrl ?? null}
              isSelected={selected.has(photo.id)}
              isReported={!!reportMarks[photo.id]?.mark}
              selecting={mode !== 'normal'}
              timed /* ⏱ PERF */
              onPress={handleThumbPress}
              onLongPress={handleThumbLongPress}
            />
          ))}
          {item.photos.length < 3 && Array.from({ length: 3 - item.photos.length }).map((_, i) => (
            <View key={`empty-${i}`} style={{ width: THUMB_SIZE, height: THUMB_SIZE }} />
          ))}
        </View>
      );
    }
    return null;
  }

  // The close button drawn ON the busy cover, so it stays tappable while the
  // cover is up. A child of the topmost view receives taps by definition —
  // see the longer note in event.tsx for why that matters.

  return (
    <>
      {/* Full-screen card, as it has always looked (root Stack since 2026-11-01). */}
      <Stack.Screen options={{ headerShown: false }} />
      {/* Bulk delete — the same overlay the lightbox uses, at screen level */}
      {deletingBulk && (
        <View style={[styles.lbDeletingOverlay, { zIndex: 200 }]}>
          <ActivityIndicator size="large" color={Colors.accent} />
          <Text style={styles.lbDeletingText}>Deleting...</Text>
        </View>
      )}

      {/* ⚠ A VERBATIM COPY of the overlay in my-photos.tsx, which is itself a
          copy of event.tsx's. They were copied so all three would look
          identical and NOTHING enforces that — change one, change all three.
          See project-download-progress-ui. */}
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
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: Colors.background }}>
        <View style={{ paddingTop: insets.top }}>
          <View style={styles.eventHeader}>
            <View style={styles.eventHeaderTopRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: sz(8) }}>
                <TouchableOpacity onPress={() => {
                  if (mode !== 'normal') { void cancelWithCheck(); return; }
                  router.back();
                }}>
                  <BackArrow style={styles.backText} />
                </TouchableOpacity>
                <Text style={styles.appNameText}>Guest Uploads</Text>
              </View>
            </View>
            <View style={styles.eventHeaderBody}>
              <Text style={styles.guestName} numberOfLines={1}>{guest.name || guest.mobile}</Text>
              <Text style={styles.guestContactLine}>{guest.contactName ?? 'Number not in contacts'}</Text>
              <Text style={styles.guestMetaLine}>{unknownUser
                ? (photos.length > 0 ? `${photos.length} photo${photos.length !== 1 ? 's' : ''}` : '')
                : `${guest.mobile}${photos.length > 0 ? ` · ${photos.length} photo${photos.length !== 1 ? 's' : ''}` : ''}`}</Text>
              {/* ⭐ 2026-12-08 ([event-scroll-change] point 4): shown for ONE gallery
                  too (the user: "same for if in 1 or both gallery"); the gallery
                  being scrolled through is gold. [Was: only when both had photos.] */}
              {/* The ONE gallery line (components/GalleryCountLine.tsx, 2026-12-09), shared with Find My Photos. */}
              <GalleryCountLine mainCount={mainCount} otherCount={otherCount} current={currentGallery} />
            </View>
          </View>
        </View>

        {!loading && !error && photos.length > 0 && renderActionRow()}

        {loading ? (
          <View style={{ marginTop: sz(24) }}><WaitLine small onCancel={() => router.back()} /></View>
        ) : error ? (
          <View style={styles.centerBox}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity onPress={() => fetchPhotos()} style={styles.retryBtn}>
              <Text style={styles.retryBtnText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : photos.length === 0 ? (
          <View style={styles.centerBox}>
            <Text style={styles.emptyText}>No photos uploaded yet.</Text>
          </View>
        ) : shownPhotos.length === 0 ? (
          <View style={styles.centerBox}>
            {/* Only because of reports: no reason given (S5). */}
            <Text style={styles.emptyText}>No photos to delete.</Text>
          </View>
        ) : (
          <View
            ref={flatListContainerRef}
            style={{ flex: 1 }}
            onLayout={() => {
              flatListContainerRef.current?.measure((_x: number, _y: number, _w: number, _h: number, pageX: number, pageY: number) => {
                flatListLayoutRef.current = { x: pageX, y: pageY, h: _h };
              });
            }}
          >
            <GestureDetector gesture={dragGesture}>
              <FlashList
                key={listKey} /* drawn fresh at the top when delete mode switches (2026-12-09) */
                ref={listRef}
                data={listItems}
                keyExtractor={item => item.key}
                renderItem={renderItem}
                extraData={flatListExtraData}
                estimatedItemSize={THUMB_SIZE + GAP}
                onViewableItemsChanged={onViewableItemsChanged}
                viewabilityConfig={VIEWABILITY_CONFIG}
                onScroll={scrollHandlersRef.current[listKey]} /* only THIS list's reports (2026-12-09) */
                renderScrollComponent={uiAutoScroll.ScrollComponent} /* 2026-12-09: the UI-thread scroll view (made once) */
                getItemType={(item: ListItem) => item.type} /* 2026-12-09: each row's kind, so the list guesses unseen rows' heights per kind — the real fix for Top stopping short */
                onContentSizeChange={(_w: number, h: number) => { contentHeightRef.current = h; }}
                scrollEventThrottle={16}
                contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
              />
            </GestureDetector>
            <ScrollTopButton
              visible={showScrollTop}
              bottom={insets.bottom + 4}
              onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
            />
          </View>
        )}

        {!lightboxVisible && reviewOverlay}
        <SkippedPhotosViewer
          visible={skippedViewerVisible}
          photos={skippedIds.map(id => photos.find(p => p.id === id)).filter((p): p is GuestPhotoItem => !!p)
            .map(p => ({ id: p.id, name: p.downloadName ?? '', thumbUrl: photoUrls[p.id]?.thumbUrl ?? null }))}
          retryCount={skippedIds.length}
          onRetry={() => { setSkippedViewerVisible(false); doDownloadZip(skippedIds); }}
          onClose={() => setSkippedViewerVisible(false)}
        />
        {alertOverlay}
        {/* The photo-access step's pop-ups on the normal screen too (2026-12-10, the user: "Yes"): the select bar's Download asks for photo access since stage 2; drawn only inside the full-screen photo they never showed ("nothing happens"). As event.tsx. */}
        {!lightboxVisible && primingOverlay}
        {logoCover && <LogoScreen />}
      </GestureHandlerRootView>

      {/* Full-screen photo — the ONE shared piece (components/PhotoLightbox.tsx,
          2026-11-08). Delete follows the Event screen: shown only when allowed. */}
      <PhotoLightbox
        visible={lightboxVisible}
        onClose={() => setLightboxVisible(false)}
        items={photos}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
        getKey={p => p.id}
        getUri={p => photoUrls[p.id]?.displayUrl ?? photoUrls[p.id]?.thumbUrl ?? null}
        onLoadingChange={l => { imageLoadingRef.current = l; setImageLoading(l); perfView.fullLoading(l); /* ⏱ PERF */ }}
        busy={deletingPhoto ? 'delete' : downloadingPhoto ? 'download' : sharingPhoto ? 'share' : null}
        actions={{
          canDelete: showDeleteBtn && !adminDeleteClosed && !reportMarks[photos[lightboxIndex]?.id ?? '']?.no_delete,
          onDelete: () => { const p = photos[lightboxIndex]; if (p) handleLightboxDelete(p.id); },
          onDownload: () => requestAppPermission('gallery', handleLightboxDownload, adminPhone || null),
          onShare: handleLightboxShare,
        }}
        caption={{ uploadedBy: photos[lightboxIndex]?.uploadedByName, takenAt: photos[lightboxIndex]?.takenAt }}
        // Every photo here is this one guest's.
        report={reportButton(photos[lightboxIndex] && {
          id: photos[lightboxIndex].id,
          mine: adminPhone ? guest.mobile === adminPhone : undefined,
        })}
        covered={reportOpen || reviewOpen}
        onBack={() => { if (!backTop()) setLightboxVisible(false); }}
        overlays={<>{lightboxVisible && primingOverlay}{lightboxVisible && reportOverlay}{lightboxVisible && reviewOverlay}{alertOverlay}</>}
      />
    </>
  );
}

const styles = ScaledSheet.create({
  // Header
  eventHeader: { paddingTop: 16, paddingBottom: 16, paddingHorizontal: 16, borderBottomWidth: 0.5, borderBottomColor: '#222' },
  eventHeaderTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  backText: { fontSize: 24, color: Colors.textMuted },
  appNameText: { fontSize: 18, fontWeight: '800', color: Colors.white, letterSpacing: 0.3 },
  eventHeaderBody: { alignItems: 'center' },
  guestName: { fontSize: 18, fontWeight: '600', color: Colors.white, textAlign: 'center' },
  guestContactLine: { fontSize: 14, color: '#888', textAlign: 'center', marginTop: 2 },
  guestMetaLine: { fontSize: 12, color: '#888', textAlign: 'center', marginTop: 2 },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 2, the shared components/GalleryCountLine.tsx): guestMetaSub, galleryLineLit
  guestMetaSub: { fontSize: 12, color: '#666', textAlign: 'center', marginTop: 2 },
  galleryLineLit: { color: Colors.accent, fontWeight: '600' },

  // Normal mode buttons → shared components/PhotoActionRow.tsx (2026-11-10).

  // Select bar
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 2, the shared components/SelectBar.tsx): selectBar, selectCount, selectBarBtns, selBtn, selBtnText
  selectBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, backgroundColor: Colors.background, gap: 8 },
  selectCount: { fontSize: 22, fontWeight: '500', color: Colors.white, lineHeight: 24 },
  selectBarBtns: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' },
  selBtn: { borderWidth: 0.5, borderColor: '#333', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9 },
  selBtnText: { fontSize: 13, color: Colors.textMuted },

  // Gallery
  // ⚠ These four are a copy of event.tsx's sectionHeader / sectionTitleRow /
  // sectionTitle / sectionCount / sectionSub. The Event screen is the master —
  // if it changes, change these and my-photos.tsx to match.
  galleryHeading: { backgroundColor: Colors.background, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, borderBottomWidth: 0.5, borderBottomColor: '#1a1a1a' },
  galleryTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  galleryTitle: { ...Typography.sectionHeading, color: Colors.white },
  galleryCount: { fontSize: 14, color: '#888' },
  gallerySub: { fontSize: 13, color: '#666' },
  dateHeaderRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6, gap: 8 },
  // ⭐ lineHeight 24 = the date circle's box, so the date row is the SAME height with or without the
  // circle on both phones (2026-12-09, [top-after-select-samsung], the user: "Yes but this should be the same for
  // apple also"). Was: taller in select mode; after Cancel Android stopped the ↑ Top scroll short.
  dateHeader: { fontSize: 14, fontWeight: '700', color: Colors.white, lineHeight: 24 },
  dateHeaderCircle: { padding: 2 },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the shared ScrollTopButton / DateCircle):
  // groupCircle: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)', backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the shared ScrollTopButton / DateCircle):
  // groupCircleSelected: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the shared ScrollTopButton / DateCircle):
  // groupCircleTick: { fontSize: 11, fontWeight: '800', color: '#fff' },
  photoRow: { flexDirection: 'row', gap: GAP, marginTop: GAP },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // thumb: { width: THUMB_SIZE, height: THUMB_SIZE, backgroundColor: '#1a1a1a' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // thumbImage: { width: '100%', height: '100%' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // thumbSkeleton: { flex: 1, backgroundColor: '#252525' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // checkbox: { position: 'absolute', top: 5, right: 5, width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)', backgroundColor: 'rgba(255,255,255,0.5)', alignItems: 'center', justifyContent: 'center' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // checkboxSelected: { backgroundColor: Colors.background, borderColor: Colors.white },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // checkboxTick: { fontSize: 11, fontWeight: '800', color: Colors.white },

  // States
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyText: { fontSize: 14, color: Colors.textMuted, textAlign: 'center' },
  errorText: { fontSize: 14, color: Colors.textMuted, textAlign: 'center', marginBottom: 12 },
  retryBtn: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 8, borderWidth: 0.5, borderColor: '#333' },
  retryBtnText: { fontSize: 13, color: Colors.textMuted },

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
  lbBtnDanger: { borderColor: 'rgba(229,57,53,0.3)' },
  // lineHeight pinned so every chip in the row is 31 tall by arithmetic rather
  // than font metrics. Matches event.tsx.
  lbBtnText: { fontSize: 13, fontWeight: '500', color: '#888', lineHeight: 18 },
  lbImgWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  lbImg: { width: SCREEN_WIDTH, height: SCREEN_WIDTH * 1.2 },
  lbArrow: { position: 'absolute', top: 0, bottom: 0, width: 50, justifyContent: 'center', alignItems: 'center' },
  lbArrowText: { fontSize: 36, color: 'rgba(255,255,255,0.35)' },
  lbFooter: { paddingHorizontal: 16, paddingTop: 10 },
  lbFooterLine1: { fontSize: 13, color: '#ccc', marginBottom: 2 },
  lbFooterLine2: { fontSize: 12, color: '#888' },
  lbDeletingOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center', gap: 12 },
  uploadOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.7)', zIndex: 100, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  uploadOverlayCard: { width: '100%', backgroundColor: Colors.card, borderRadius: 16, padding: 20 },
  uploadOverlayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  uploadOverlayTitle: { fontSize: 16, fontWeight: '600', color: Colors.white },
  uploadOverlayCancel: { fontSize: 13, color: Colors.danger },
  uploadOverlaySub: { fontSize: 13, color: Colors.textMuted, marginBottom: 10 },
  progressBg: { height: 8, backgroundColor: '#2a2a2a', borderRadius: 4, overflow: 'hidden', marginBottom: 6 },
  progressFill: { height: '100%', backgroundColor: Colors.white, borderRadius: 4 },
  uploadOverlayPct: { fontSize: 11, color: '#666' },
  lbDeletingText: { fontSize: 14, fontWeight: '700', color: Colors.white },
  lbDownloadOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 10, justifyContent: 'center', alignItems: 'center', gap: 12 },
  lbDownloadText: { color: Colors.white, fontSize: 14, fontWeight: '500' },
// KEEP as written (2026-12-18, the size rule — constants/scale.ts): photoRow = drag-to-select maths; the date row's height must equal the
// DateCircle; lbImg is screen-width based.
}, { photoRow: true, lbImg: true, dateHeader: ['lineHeight'], dateHeaderCircle: true });
