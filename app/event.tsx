import {
  View, Text, TouchableOpacity, Pressable, StyleSheet, Image, FlatList,
  Modal, ActivityIndicator, Dimensions,
  Platform, BackHandler, AppState, RefreshControl, Alert, StyleProp, ViewStyle, StatusBar,
} from 'react-native';
import { NavRow, ExpandRow, SubRow, SettingsHeader, SETTINGS_PAGE_MARGIN, rowStyles, CardFooterText } from '../components/SettingsRows';
import PhotoActionRow from '../components/PhotoActionRow';
import { FlashList } from '@shopify/flash-list';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
// import { Image as ExpoImage } from 'expo-image';
import LogoScreen, { LogoWait, useLogoCover } from '../components/LogoScreen';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import * as SecureStore from 'expo-secure-store';
import RNFetchBlob from 'react-native-blob-util';
import { GestureDetector, Gesture, GestureHandlerRootView, Swipeable } from 'react-native-gesture-handler';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused on this screen since the UI-thread scroller trial):
// import { createDragAutoScroll, type DragAutoScroll } from '../lib/dragAutoScroll';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
// import { LongPressPulse, type PulseHandle } from '../components/LongPressPulse';
import Animated, { useSharedValue, useAnimatedStyle, withSpring, runOnJS } from 'react-native-reanimated';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
let BackgroundUpload: { startService: (t: string, d: string) => Promise<void>; updateService: (t: string, d: string, p: number, m: number) => Promise<void>; stopService: () => Promise<void>; isRunning: () => boolean } | null = null;
try { BackgroundUpload = require('background-upload').default; } catch {}
// ⏸ DEAD 2026-11-08 — review after 2027-01-08; delete ONLY after the user confirms
// (project_prelaunch_tidyup.md). Unused since the iPhone save chain moved to lib/photoSave.ts.
// let PhotoSaver: { saveToPhotos: (fileUri: string, dateTakenMs: number, albumName: string) => Promise<string | null> } | null = null;
// let PhotoSaverError: string = 'not attempted';
// try { PhotoSaver = require('photo-saver').default; PhotoSaverError = 'ok'; } catch (e: any) { PhotoSaverError = String(e?.message ?? e); }
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile): also imported here until then — memo, forwardRef
import {
  getEventPhotos, getPhotoUrls, getUploadUrl, processUpload, deletePhotos, reportUploadTiming,
  getPhotoDownloadUrl, describeSkippedPhotos, isPhotoGoneError, fetchServerNotifications, markServerNotificationsRead,
  deleteServerNotification, deleteAllServerNotifications, ServerNotification,
  checkAdminStatus, findMyPhotos, findMyPhotosReady, TRY_AGAIN_SOON, NO_CONNECTION,
  QUICK_WAIT_MS,
} from '../lib/api';
import { WaitLine } from '../components/WaitLine';
import { chooseZip } from '../lib/zipChoice';
import { eventEndText, indiaTimeText } from '../lib/eventEndDate';
import { downloadZips } from '../lib/zipDownload';
import { SkippedPhotosViewer } from '../components/SkippedPhotosViewer';
import { usePhotoUrls, idsAroundRows } from '../lib/usePhotoUrls';
import PhotoLightbox from '../components/PhotoLightbox';
import { savePhotoToPhone, sharePhoto, androidFolderName } from '../lib/photoSave';
import { API_BASE_URL } from '../constants/config';
import {
  getUserProfile, getEventUserId,
  saveUploadNotification, getUploadNotifications, markNotificationsRead,
  deleteUploadNotification, mergeUploadNotification, clearAllUploadNotifications,
  pruneUploadNotifications, UploadNotification,
  saveLastEvent, clearLastEvent,
  getLastVisitedAt, saveLastVisitedAt,
  saveEventHeaderMemo, getEventHeaderMemo
} from '../lib/storage';
import { getOrganiserPassword } from '../lib/auth';
import { pickerEndOfToday } from '../lib/pickerLimits';
import { setupNotifications, showUploadCompleteNotification, showDownloadCompleteNotification } from '../lib/notifications';
import * as Notifications from 'expo-notifications';
import { showPermissionDeniedAlert, shouldShowDeniedAlert } from '../lib/priming';
import { useAppPermission } from '../lib/permissions';
import { Colors } from '../constants/colors';
import { ALBUM_EVENT_NAME } from '../constants/albumEvent';
import { Typography } from '../constants/typography';
import { useAlert, alertStyles } from '../lib/useAlert';
import { useDeletePhotos } from '../lib/useDeletePhotos';
import { useReportMarks } from '../lib/useReportMarks';
import { useReportPhoto } from '../lib/useReportPhoto';
import { REPORT_TEXT, isReportNotice } from '../lib/reports';
// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
// import ReportedMark from '../components/ReportedMark';
import { useUiDragAutoScroll } from '../lib/useUiDragAutoScroll'; // 2026-12-09 trial
import ScrollTopButton from '../components/ScrollTopButton';
import DateCircle from '../components/DateCircle';
import SelectBar from '../components/SelectBar';
import PhotoTile from '../components/PhotoTile';
import { GRID_GAP, GRID_THUMB_SIZE } from '../lib/photoGrid';
import { consumeGalleryRestored, photosRemovedSince, photosRemovedSoFar } from '../lib/galleryRefresh';
import { BackArrow } from '../components/NavIcons';
import { reportPerf, perfView } from '../lib/perf'; // ⏱ TEMPORARY — remove before the launch
import { tripLine, failWord } from '../lib/tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip
import AppSwitch from '../components/AppSwitch';
import AppIcon from '../components/AppIcons';
import { useBackDuringDownload, stopDownloadNow } from '../lib/downloadBack';
import { photoDateLabel } from '../lib/dateLabel';
import ButtonRow from '../components/ButtonRow';
import { PAGE_BUTTON, PAGE_BUTTON_TEXT, POPUP_BUTTON, POPUP_BUTTON_TEXT, QUIET_BUTTON, QUIET_BUTTON_LIGHT } from '../constants/buttons';
import { ScaledSheet, sz } from '../constants/scale';

const SCREEN_WIDTH = Dimensions.get('window').width;
// The failed-uploads box: three photos a row inside the overlay's edge (24 each side) and the card's own (20 each
// side), with a gap of 4 (uploadOverlay, uploadOverlayCard, failedGridRow). Whole units, so three always fit.
const FAILED_THUMB = Math.floor((SCREEN_WIDTH - 2 * sz(24) - 2 * sz(20) - 2 * sz(4)) / 3);
// The grid size: the ONE shared place since 2026-12-09 (lib/photoGrid.ts) — the same numbers this screen always used.
const GAP = GRID_GAP;
const THUMB_SIZE = GRID_THUMB_SIZE;

// Two caps that are each SHOWN to the guest and ENFORCED in code. They live
// here because both were previously written as a bare 40 in more than one
// place, with nothing connecting the copies: changing one would leave the app
// stating a limit it no longer applies - no type error, no failing test, just
// a dialog that lies. guest-uploads.tsx and my-photos.tsx already declare
// JPG_LIMIT once at module level; this brings event.tsx in line with them.
//
// ⭐ Since 2026-11-07 (the user: "No limit for jpg download. Let the user
// decide. We can show a warning") JPG or ZIP is ALWAYS the person's choice.
// Above this many photos, choosing JPG shows a warning first — nothing is
// forced. Keep it in step with the same constant on the other two download
// screens and the website.
const JPG_LIMIT = 40;
// How many photos a guest may choose in one upload batch.
//
// ⛔ THIS IS OUR OWN NUMBER, NOT A PLATFORM LIMIT. It is passed INTO the
// picker as `selectionLimit` — the picker obeys it, it does not impose it.
// The comment here used to claim the opposite ("the most photos the system
// picker lets a guest choose"), which is wrong and was written by me in
// `dcc49fc` while naming the constant. It misled a later session into
// assuming the cap could not be changed.
//
// ⭐ 40 → 100 on 2026-11-07 (the user: "I want to increase the upload limit to
// 100 on the mobile app"). The old 40 had no recorded reason (most likely
// borrowed from JPG_LIMIT). ⚠ This screen asks for EVERY storage address of
// the batch at the start and each lasts one hour, so the whole batch must
// finish inside that hour — 100 normal photos do on ordinary mobile data.
// Upload limits differ per platform on purpose: the website allows 40 in a
// phone's browser and no limit on a laptop (onealbum-trial src/lib/device.ts).
const UPLOAD_BATCH_LIMIT = 100;

// ⛔ THE ALREADY-UPLOADED CHECK — NAME + "LAST CHANGED" TIME (2026-10-29, the
// user's yes). It used to match the FILE NAME only, so an edit that kept its
// name (an iPhone Photos edit, Android Gallery "Save") was skipped and never
// reached the server — against the decision that an edited photo is a NEW
// photo, kept beside the original. An edit changes the phone's "last changed"
// time, so a photo is skipped only when the name AND that time match one this
// guest already uploaded. Falls back to the name alone when either side has no
// time: photos uploaded before this change, or a photo the phone gave no time
// for (Android picker when the photo cannot be identified).
// Names are normalised to .jpg on both sides — the server stores every photo
// as .jpg (see the notes at the two call sites).
type UploadedIndex = Map<string, Set<number | null>>;
const storedName = (name: string) => name.replace(/\.[^.]+$/, '.jpg');
const asTime = (t: unknown): number | null =>
  typeof t === 'number' && Number.isFinite(t) && t > 0 ? Math.round(t) : null;
// The date the photo has ON THE PHONE (2026-11-08, the user's "Yes"): iPhone =
// when it was added to the library; Android = date taken, else last changed
// (WhatsApp photos often have no date taken). The server shows Other Photos by
// it — display only, never part of duplicate detection.
// ⭐ 2026-12-12 (overnight Q5, the user: "Yes"): the PHONE'S OWN CLOCK. The
// phone keeps this date as a moment; the server shows it on the India clock.
// So it is moved by (the phone's offset at that moment − India's 5:30): on the
// India clock it then reads exactly what the phone shows (a WhatsApp photo saved
// at 8 PM in Paris shows 8 PM) — the same idea as the camera-photo pair
// (protected item 4, untouched). In India the move is 0: nothing changes there.
// Display only — duplicate detection / upgrade / upload checks never read it
// (checked in both repos 2026-12-12).
const IST_OFFSET_MIN = 330;
const phoneDateOf = (a: { creationTime?: unknown; modificationTime?: unknown } | null | undefined): number | null => {
  const ms = asTime(a?.creationTime) ?? asTime(a?.modificationTime);
  if (ms === null) return null;
  const phoneOffsetMin = -new Date(ms).getTimezoneOffset(); // India +330, Paris (winter) +60
  if (!Number.isFinite(phoneOffsetMin)) return ms;
  const shifted = ms + (phoneOffsetMin - IST_OFFSET_MIN) * 60000;
  return shifted > 0 ? shifted : ms;
};
function indexMyUploads(photos: Photo[], userMobile: string | null | undefined): UploadedIndex {
  const index: UploadedIndex = new Map();
  if (!userMobile) return index;
  for (const p of photos) {
    if (!p.original_filename || p.uploaded_by_mobile !== userMobile) continue;
    const key = storedName(p.original_filename);
    if (!index.has(key)) index.set(key, new Set());
    index.get(key)!.add(asTime(p.source_modified_at));
  }
  return index;
}
function isAlreadyUploaded(index: UploadedIndex, filename: string, modifiedAt: unknown): boolean {
  const times = index.get(storedName(filename));
  if (!times) return false;
  if (times.has(null)) return true;            // uploaded before this change: name alone
  const t = asTime(modifiedAt);
  if (t === null) return true;                 // the phone gave no time: name alone
  return times.has(t);                         // a different time = an edit → upload it
}
// Plan C: a row counts as "on screen" as soon as any of it shows.
const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 1, minimumViewTime: 100 };
// ⭐ THE SIMPLE REFRESH (2026-12-02, the user: "Make it 3 minutes"): coming back
// to the Event screen after being away MORE than this reloads it. Measured as
// a count of milliseconds (Date.now()), never by date or time of day, so
// passing midnight makes no difference (the user: "the date might change
// within those 3 minutes").
const REFRESH_AFTER_AWAY_MS = 3 * 60 * 1000;

type Photo = {
  id: string;
  // The phone's "last changed" time when it was uploaded (2026-10-29); empty
  // for photos uploaded before then. See isAlreadyUploaded().
  source_modified_at?: number | null;
  thumbnail_path: string | null;
  media_type: string;
  taken_at: string;
  date_source: string;
  original_filename: string;
  uploaded_by_name: string | null;
  uploaded_by_mobile: string | null;
  uploaded_at: string | null;
  // The ONE download name, made by the server (2026-11-08). Missing → that
  // photo's download fails and can be retried; never a made-up name.
  download_name?: string | null;
};

type ListItem =
  | { type: 'event_header'; key: string }
  | { type: 'expiry_banner'; key: string }
  | { type: 'upload_card'; key: string }
  | { type: 'select_photos_btn'; key: string }
  | { type: 'select_bar'; key: string }
  | { type: 'section_header'; section: 'main' | 'other'; key: string }
  | { type: 'date_header'; date: string; photos: Photo[]; section: 'main' | 'other'; key: string }
  | { type: 'photo_row'; photos: Photo[]; section: 'main' | 'other'; startIndex: number; key: string }
  | { type: 'empty'; key: string }
  | { type: 'loading'; key: string }
  | { type: 'delete_empty'; key: string; onlyReported?: boolean }
  | { type: 'my_uploads_empty'; key: string };

type UploadFileResult = {
  // removed (2026-12-01): refused, because the Organiser removed that photo.
  // Trying again cannot help, so it is never with the failed ones.
  status: 'success' | 'duplicate' | 'upgraded' | 'failed' | 'cancelled' | 'removed';
  section: 'main' | 'other' | null;
  existingPhotoId?: string;
  newPhotoId?: string;
  uri: string;
  filename: string;
  // The photo's ID on the phone, for a Retry (2026-12-01).
  assetId?: string;
  // Upload by Date's Retry only: not found on the phone again, so not uploaded.
  notFound?: boolean;
};

// Report a photo, Stage 5 (2026-12-01, the user's yes): the approved words (T11),
// shown under each refused photo, and as the summary when it was the only one.
const REMOVED_UPLOAD_TEXT = 'This photo was removed by the Organiser.';
const removedCountText = (n: number) => `${n} not uploaded (removed by the Organiser)`;

// Which alert title fits the outcome. "Upload complete" is a lie when nothing
// was uploaded, so the cases where it would mislead get their own title.
// Shared by BOTH upload paths on purpose: until 2026-10-15 the gallery picker
// always showed an alert while Upload by Date only showed one when there were
// duplicates to view, so the same outcome was reported two different ways.
function uploadAlertTitle(
  results: UploadFileResult[],
  preSkipped: number,
  foundNothing: boolean,
): string {
  if (foundNothing) return 'No photos found';
  if (results.length === 0 && preSkipped > 0) return 'Already uploaded';
  if (results.length > 0 && results.every(r => r.status === 'failed')) return 'Upload failed';
  if (results.length > 0 && results.every(r => r.status === 'cancelled')) return 'Upload cancelled';
  if (results.some(r => r.status === 'removed')
    && results.every(r => r.status === 'removed' || r.status === 'failed' || r.status === 'cancelled')) return 'Not uploaded';
  return 'Upload complete';
}

function summarizeUploadResults(results: UploadFileResult[], preSkipped: number): string {
  const removed = results.filter(r => r.status === 'removed').length;
  // "This photo" is clear only when nothing else was in the upload.
  if (removed === 1 && results.length === 1 && preSkipped === 0) return REMOVED_UPLOAD_TEXT;
  const mainSuccess = results.filter(r => r.status === 'success' && r.section === 'main').length;
  const otherSuccess = results.filter(r => r.status === 'success' && r.section === 'other').length;
  const upgraded = results.filter(r => r.status === 'upgraded').length;
  const duplicates = results.filter(r => r.status === 'duplicate').length;
  const failed = results.filter(r => r.status === 'failed').length;
  const cancelled = results.filter(r => r.status === 'cancelled').length;
  const parts: string[] = [];
  if (mainSuccess > 0) parts.push(`${mainSuccess} added to Photo Gallery`);
  if (otherSuccess > 0) parts.push(`${otherSuccess} added to Other Photos`);
  if (upgraded > 0) parts.push(`${upgraded} better quality photo${upgraded > 1 ? 's' : ''} uploaded`);
  if (duplicates > 0) parts.push(`${duplicates} duplicate${duplicates > 1 ? 's' : ''} skipped`);
  if (removed > 0) parts.push(removedCountText(removed));
  if (failed > 0) parts.push(`${failed} failed`);
  if (cancelled > 0) parts.push(`${cancelled} cancelled`);
  return parts.join(' · ') || 'Nothing uploaded';
}

// The event's END: the one shared piece, the same in every country (G2 #34).
function formatDate(iso: string) {
  return eventEndText(iso);
}

// Calendar days from TODAY to the expiry date, both in India time (0 = expires
// today, 1 = tomorrow, -1 = expired yesterday). ⛔ 2026-10-30: this used to
// round the hours left UP (Math.ceil), so on the last day it said "closes on
// <today>" and for the 24 h after expiry it said "closes today". Whether the
// event HAS expired comes from the real time (isEventExpired), never from this.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
function istDayNumber(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / 86400000);
}
function daysUntil(iso: string): number {
  return istDayNumber(new Date(iso).getTime()) - istDayNumber(Date.now());
}


function SectionHeader({ section, items, selectMode, deleteMode, selected, onGroupToggle, isCoadmin, isAdmin, sortOrder, groupByDate, myUploadsFilter, onMyUploadsToggle, showMyUploadsOnOther, hideMyUploads, newCount, uploading, photographerOrder, myUploadsDisabled }: {
  // Photographer's photos event (2026-11-11): one list in the photographer's
  // order; a guest's My Uploads stays in place, greyed (guests cannot upload).
  photographerOrder?: boolean;
  myUploadsDisabled?: boolean;
  section: 'main' | 'other';
  items: Photo[];
  selectMode: boolean;
  deleteMode: boolean;
  selected: Set<string>;
  onGroupToggle: (photos: Photo[], on: boolean) => void;
  isCoadmin?: boolean;
  isAdmin?: boolean;
  sortOrder?: 'asc' | 'desc';
  groupByDate?: boolean;
  myUploadsFilter?: boolean;
  onMyUploadsToggle?: () => void;
  // ⏸ DEAD 2026-12-10 — review after 2027-02-10; delete ONLY after the user confirms (unused since My Uploads is on both headings):
  showMyUploadsOnOther?: boolean;
  hideMyUploads?: boolean;
  newCount?: number;
  uploading?: boolean;
}) {
  const isMain = section === 'main';
  // Shown name "Other Photos" since 2026-12-10 (was "Other Photos Gallery"; code keeps `other`).
  const label = isMain ? 'Photo Gallery' : 'Other Photos';
  const allSelected = items.length > 0 && items.every(p => selected.has(p.id));
  const subText = photographerOrder
    ? '(in file-name order)'
    : isMain
    ? groupByDate
      ? `(grouped by date · ${sortOrder === 'desc' ? 'newest first' : 'oldest first'})`
      : `(sorted by date taken · ${sortOrder === 'desc' ? 'newest first' : 'oldest first'})`
    : `(no camera date — sorted by the date\non the phone · ${sortOrder === 'desc' ? 'newest first' : 'oldest first'})`;

  return (
    <View style={styles.sectionBlock}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionTitleRow}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: sz(8) }}>
            <Text style={styles.sectionTitle}>{label}</Text>
            <Text style={styles.sectionCount}>{items.length}</Text>
            {!myUploadsFilter && newCount != null && newCount > 0 && (
              <View style={styles.newSectionBadge}>
                <Text style={styles.newSectionBadgeText}>{newCount} new</Text>
              </View>
            )}
          </View>
          {/* My Uploads on BOTH gallery headings (2026-12-10, the user: "Yes") — the same one filter.
              [Was: (isMain || showMyUploadsOnOther) — Other Photos only when the Photo Gallery was empty.] */}
          {!hideMyUploads && (
            <TouchableOpacity
              style={[styles.myUploadsPill, myUploadsFilter && styles.myUploadsPillActive, (selectMode || deleteMode || uploading || myUploadsDisabled) && { opacity: 0.35 }]}
              disabled={selectMode || deleteMode || uploading || myUploadsDisabled}
              onPress={onMyUploadsToggle}
            >
              <Text style={[styles.myUploadsPillText, myUploadsFilter && styles.myUploadsPillTextActive]}>
                My Uploads
              </Text>
            </TouchableOpacity>
          )}
        </View>
        <Text style={styles.sectionSub}>{subText}</Text>
        {deleteMode && (
          <View style={styles.sectionSelectRow}>
            {!isAdmin && (
              <Text style={styles.deleteNote}>You can only delete photos that you have uploaded.</Text>
            )}
            {isCoadmin && !myUploadsFilter && (
              <Text style={styles.deleteNote}>You can delete any guest's photos, but not photos uploaded by the Organiser or other Admins.</Text>
            )}
          </View>
        )}
      </View>
    </View>
  );
}


function getMimeType(uri: string): string {
  const ext = uri.split('.').pop()?.toLowerCase() ?? 'jpg';
  const map: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    heic: 'image/heic', heif: 'image/heif', webp: 'image/webp',
  };
  return map[ext] ?? 'image/jpeg';
}

// Module-level state shared with the background upload task
let _bgSlug = '';
let _bgDate: string = new Date().toISOString();
let _bgUserMobile: string | null = null;
let _bgUserName: string | null = null;
let _bgEventUserId: string | null = null;
let _bgProgressCb: ((current: number, total: number) => void) | null = null;
let _bgCompleteCb: ((results: UploadFileResult[], preSkipped: number) => void) | null = null;
let _bgCancelled = false;
// ⏱ TEMPORARY on-screen upload timer (2026-11-02, the user's yes): shown in the
// finished summary so the user can screenshot it. Remove with the other timers.
let _uiTimerStart = 0;   // when the user started the upload
let _uiTimerFirst = 0;   // when the first photo actually started uploading
// ⏱ TEMPORARY (2026-11-08, the user's yes): split the wait before the first photo
// (photo picker upload only) — looking up the photos on the phone, then loading
// the event list for the already-uploaded check. Remove with the other timers.
let _uiTimerLookup = 0;  // seconds spent looking up the chosen photos
let _uiTimerList = 0;    // seconds spent loading the event list
function uiTimerLabel(count: number, op?: string, results?: { status: string }[], preSkipped?: number): string {
  if (!_uiTimerStart) return '';
  const total = (Date.now() - _uiTimerStart) / 1000;
  const fmt = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${s.toFixed(1)} s`);
  const first = _uiTimerFirst ? (_uiTimerFirst - _uiTimerStart) / 1000 : null;
  // ⏱ TEMPORARY (2026-11-10, the user's "Yes"): the same numbers as the on-screen
  // summary, sent as ONE RUN_SUMMARY line. Remove before the launch.
  if (op && results) {
    const n = (s: string) => results.filter(r => r.status === s).length;
    reportPerf('ev', { kind: 'summary', op, n: count, ok: n('success'), upgraded: n('upgraded'), dups: n('duplicate'), fails: n('failed'), cancelled: n('cancelled'), ms: Math.round(total * 1000), eachMs: count > 0 ? Math.round(total * 1000 / count) : null, firstMs: first !== null ? Math.round(first * 1000) : null, lookupMs: Math.round(_uiTimerLookup * 1000), listMs: Math.round(_uiTimerList * 1000), skipped: preSkipped ?? null });
  }
  _uiTimerStart = 0;
  // ⭐ 2026-12-11 (the user: "The only timings shown on screen today are after an
  // upload - remove it" -> "Now"): nothing is shown on screen any more — the same
  // numbers still go to the log in the RUN_SUMMARY line above.
  void fmt;
  return '';
}
let _bgDeselectedIds: Set<string> = new Set();
// ⛔ THESE TWO MUST MATCH WHAT THE REVIEW SCREEN USED — used only by the
// FALLBACK search in the upload. Since 2026-12-14 an upload from the review
// screen takes the screen's own photos (_bgShownAssets) and does not search
// again; these two matter only if no list was handed over.
// startDateUpload sets both from the screen's own state.
let _bgIncludeWhatsapp = false;
let _bgEventName = '';
// A Retry from the bell (2026-12-01): ONLY these failed photos, never the whole
// date, or photos the person deselected would be uploaded. null = a normal upload.
let _bgRetryPhotos: UploadFileResult[] | null = null;
// ⭐ 2026-12-14 (the user: "Yes for all"): the EXACT photos the review screen
// showed, handed to the upload, so it uploads what the person saw (minus the
// ones they unticked) and never searches the date again. Searching again could
// give a different list: each search has its own time limit (the Android
// WhatsApp search and the Camera EXIF pass), so for a day long ago one could
// stop early and the other not. Same idea as a Retry (_bgRetryPhotos).
// null = not from the review screen (a Retry) → the older path below.
let _bgShownAssets: MediaLibrary.Asset[] | null = null;

// ⛔ THE SINGLE SOURCE OF "WHICH PHOTOS BELONG TO THIS DATE".
// Both Upload by Date paths call this: the review screen (openPhotoSelectModal)
// and the background upload that follows it. They USED to hold two copies of
// this query, and when one was changed and the other was not, the screen
// offered photos the upload then silently dropped. Do not inline it again.
//
// The two platforms differ ON PURPOSE (the user's call, 2026-10-16), because
// each matches what its own users already expect:
//   • ANDROID — the Camera folder only. Android files screenshots, WhatsApp and
//     downloads in their own folders, so the folder IS the filter. Plus, since
//     2026-12-14, WhatsApp photos that ARRIVED that day when 'Include WhatsApp
//     photos' is on (see the Android WhatsApp search below).
//   • iOS — everything from that date MINUS what we can positively identify as
//     unwanted: WhatsApp, screenshots, and this event's own downloads. There is
//     no user album called "Camera" (Recents is a SMART album, which
//     getAlbumsAsync does not return), so iOS can only SUBTRACT, never select.
//     ⚠ AirDropped and Instagram-saved photos therefore still come through on
//     iOS. Nothing marks them, and the warning text says what is left OUT
//     rather than claiming "only your camera" — keep it that way.
//
// `includeWhatsapp` is the one switch on the review screen, off by default.
// `eventName` is this event's display name, which is ALSO the name of the iOS
// album our own PhotoSaver saves downloads into — that is how downloads are
// excluded. See feedback-ios-download-critical in memory.
const EXIF_SCAN_BUDGET_MS = 10000;

// WhatsApp's folder is "WhatsApp" on iOS but "WhatsApp Images" on Android
// (inside WhatsApp/Media/), and Samsung's Gallery merges it to a tidy
// "WhatsApp" tile that hides this. ⛔ Matching the exact string would find
// NOTHING on Android — the silent-empty-result failure that cost two sessions.
// Prefix matching is right either way.
const isWhatsappAlbum = (title: string | null | undefined) =>
  (title ?? '').trim().toLowerCase().startsWith('whatsapp');
// ⭐ 2026-12-14, ANDROID WhatsApp search only (the user: "3. Yes" — skip
// stickers; "4. No, Skip "WhatsApp Documents" also."): a WhatsApp folder whose
// name holds "sticker" or "document" is never searched — stickers are not
// photos, and the user chose to leave out photos sent as documents too.
const isWhatsappPhotoAlbum = (title: string | null | undefined) => {
  const t = (title ?? '').trim().toLowerCase();
  return isWhatsappAlbum(t) && !t.includes('sticker') && !t.includes('document');
};

// iOS tags screenshots on the ASSET itself, so this needs no album and works
// on a phone set to any language. ⚠ FAILS OPEN on purpose: if mediaSubtypes is
// missing we show the photo. Wrongly showing a screenshot is harmless; wrongly
// HIDING a real photo is the failure that actually costs the user something.
const isScreenshot = (a: MediaLibrary.Asset) => {
  const subs = (a as { mediaSubtypes?: string[] }).mediaSubtypes;
  return Array.isArray(subs) && subs.includes('screenshot');
};

type CollectOpts = { includeWhatsapp?: boolean; eventName?: string };

async function collectAssetsForDate(date: Date, opts: CollectOpts = {}): Promise<MediaLibrary.Asset[]> {
  const includeWhatsapp = opts.includeWhatsapp ?? false;
  const eventName = (opts.eventName ?? '').trim();
  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(date);
  endOfDay.setHours(23, 59, 59, 999);

  let cameraAlbum: MediaLibrary.Album | null = null;
  if (Platform.OS === 'android') {
    try {
      const albums = await MediaLibrary.getAlbumsAsync();
      cameraAlbum = albums.find(a => a.title === 'Camera') ?? null;
    } catch {}
  }
  const albumFilter = cameraAlbum ? { album: cameraAlbum } : {};

  const found: MediaLibrary.Asset[] = [];
  const seen = new Set<string>();

  // Every photo in the date range, optionally inside one album.
  const pageThroughDate = async (
    filter: Record<string, unknown>,
  ): Promise<MediaLibrary.Asset[]> => {
    const out: MediaLibrary.Asset[] = [];
    try {
      let cursor: string | undefined;
      while (true) {
        const page = await MediaLibrary.getAssetsAsync({
          mediaType: MediaLibrary.MediaType.photo,
          createdAfter: startOfDay.getTime(),
          createdBefore: endOfDay.getTime(),
          first: 100,
          after: cursor,
          sortBy: MediaLibrary.SortBy.creationTime,
          ...filter,
        });
        out.push(...page.assets);
        if (!page.hasNextPage) break;
        cursor = page.endCursor;
      }
    } catch {}
    return out;
  };

  for (const a of await pageThroughDate(albumFilter)) {
    if (!seen.has(a.id)) { seen.add(a.id); found.push(a); }
  }

  // ===== iOS — SUBTRACT what we can identify, then stop =====
  // iOS has no Camera album to select FROM, so the only honest move is to take
  // everything and remove what is positively identifiable.
  if (Platform.OS !== 'android') {
    const excluded = new Set<string>();
    try {
      // Regular albums only: both the WhatsApp album and the album our own
      // PhotoSaver creates per event are regular, so no smart-album flag is
      // needed here. (Screenshots IS smart, but it is handled by the asset tag
      // instead, which is cheaper and language-proof.)
      const albums = await MediaLibrary.getAlbumsAsync();
      const drop = albums.filter(al =>
        (!includeWhatsapp && isWhatsappAlbum(al.title))
        // ⛔ This event's own downloads. Re-offering a photo the app just gave
        // the user is pure waste: it burns their data to reach duplicate
        // detection and achieves nothing. Silent by the user's decision
        // (2026-10-16) - no toggle, no mention in the UI.
        // Safe as a key because an event can NEVER be renamed: verified across
        // all three backend writers to the events table.
        || (!!eventName && al.title === eventName)
      );
      for (const al of drop) {
        for (const a of await pageThroughDate({ album: al })) excluded.add(a.id);
      }
    } catch {}
    // Screenshots always go, whatever the switch says - the user does not want
    // them offered and there is no toggle for them.
    return found.filter(a => !excluded.has(a.id) && !isScreenshot(a));
  }

  // ===== ANDROID — the Camera folder is the filter, so ADD instead =====
  // Nothing is subtracted: screenshots, WhatsApp and downloads already live in
  // their own folders and were never in `found`. The switch widens the net.
  // ⭐ 2026-12-14 (the user: "Yes for all" — "the app is the same for both
  // phones"): an Android WhatsApp photo has NO date taken and (in ~99%) no
  // EXIF date, so it is found by the day it ARRIVED on the phone: the file's
  // last-changed time (MediaStore DATE_MODIFIED = `modificationTime`), the
  // same arrival date the iPhone uses for its WhatsApp photos, and the date
  // phoneDateOf shows for such a photo when it has no date taken (the rare
  // WhatsApp photo WITH a date taken is offered by its arrival day but shown
  // in the event under the day it was taken). Searching by date taken (the
  // old code here) could only ever find nothing.
  //   • Only folders whose name starts with "WhatsApp" (isWhatsappAlbum). The
  //     photos the user SENT sit in WhatsApp Images/Sent and the hidden-chat
  //     ones in WhatsApp Images/Private, both kept out of the Gallery by a
  //     .nomedia file (checked on the user's Samsung, 2026-12-14); the path
  //     check below keeps them out even if a phone names its folders otherwise.
  //   • Newest arrival first; stop at the first photo that arrived BEFORE the
  //     day, so only the photos newer than the day are read.
  //   • Its own 10-second limit for a day long ago — what was found is kept.
  if (includeWhatsapp) {
    const waStarted = Date.now();
    const waDeadline = waStarted + EXIF_SCAN_BUDGET_MS;
    let waFound = 0;
    let waTimedOut = false;
    const sentOrPrivate = (uri: string) => {
      const u = uri.toLowerCase();
      return u.includes('/sent/') || u.includes('/private/');
    };
    let waAlbums: MediaLibrary.Album[] = [];
    try { waAlbums = (await MediaLibrary.getAlbumsAsync()).filter(a => isWhatsappPhotoAlbum(a.title)); } catch {}
    for (const al of waAlbums) {
      // Each folder on its own: a problem reading one keeps what it found and
      // goes on to the next (e.g. WhatsApp Business).
      try {
        let cursor: string | undefined;
        album: while (true) {
          if (Date.now() >= waDeadline) { waTimedOut = true; break; }
          const page = await MediaLibrary.getAssetsAsync({
            album: al,
            mediaType: MediaLibrary.MediaType.photo,
            sortBy: [[MediaLibrary.SortBy.modificationTime, false]],
            first: 100,
            after: cursor,
          });
          for (const a of page.assets) {
            const arrived = asTime(a.modificationTime);
            if (arrived === null) continue;
            if (arrived < startOfDay.getTime()) break album;   // older than the day: done
            if (arrived > endOfDay.getTime()) continue;        // newer than the day
            if (sentOrPrivate(a.uri ?? '')) continue;
            if (!seen.has(a.id)) { seen.add(a.id); found.push(a); waFound++; }
          }
          if (!page.hasNextPage) break;
          cursor = page.endCursor;
        }
      } catch {}
      if (waTimedOut) break;
    }
    tripLine({ kind: 'upload', op: 'ubd-whatsapp-search', fail: waTimedOut, code: waTimedOut ? 'time-limit' : null, n: { found: waFound, ms: Date.now() - waStarted } }); // ⏱ TRIP LOG (2026-12-14) — remove after the trip (this line only; the search stays)
  }

  // ⛔ SECOND PASS, ANDROID ONLY — ANDROID'S DATE INDEX CANNOT BE TRUSTED.
  // `creationTime` is MediaStore's DATE_TAKEN, and for a photo that arrived
  // from somewhere else it is routinely WRONG or MISSING:
  //   • MISSING — expo's own save path never writes it (CreateAsset.kt, in
  //     both the old and new APIs) and neither does WhatsApp. It reads back 0
  //     and fails every date range.
  //   • WRONG — a photo transferred from another phone can be indexed under
  //     the day it ARRIVED. Measured 2026-10-16: a photo taken on an iPhone on
  //     14 Oct sat under "Today" in Samsung's album while the same app's
  //     details pane read 14 Oct from the file's own EXIF.
  // Same problem reported by other projects; Immich keeps DATE_TAKEN only when
  // it is valid and falls back otherwise (immich PR #29193).
  //
  // So: ask Android for candidates, then believe the FILE, not the index.
  // ⚠ The bound that makes this affordable: **a photo cannot reach the phone
  // before it was taken**, so the index date is never EARLIER than the truth.
  // Scanning from the chosen day FORWARDS therefore cannot miss one, and does
  // not mean reading the whole library.
  //
  // ⚠ Scoped to the Camera album, so this only surfaces photos the user has
  // deliberately put there — NOT everything on the phone.
  // ⚠ This pass cannot help WhatsApp photos: it reads DateTimeOriginal from
  // the file, but WhatsApp strips EXIF in ~99% of cases. They are found by
  // their arrival day instead, in the WhatsApp search above (2026-12-14).
  // [Until 2026-12-14 this said the Android WhatsApp switch could not work.]
  // (iOS has already returned above.)
  const deadline = Date.now() + EXIF_SCAN_BUDGET_MS;
  const considerByExif = async (a: MediaLibrary.Asset): Promise<void> => {
    if (seen.has(a.id)) return;          // already found by the index — cheap skip
    try {
      const info = await MediaLibrary.getAssetInfoAsync(a);
      const taken = (info?.exif as Record<string, unknown> | undefined)?.DateTimeOriginal;
      if (typeof taken === 'string' && exifFallsOn(taken, date)) {
        seen.add(a.id);
        found.push(a);
      }
    } catch {}
  };

  // (a) Photos Android has NO date for. They sort FIRST ascending, since 0 is
  //     the smallest value, so this stops at the first real date.
  try {
    let cursor: string | undefined;
    outer: while (Date.now() < deadline) {
      const page = await MediaLibrary.getAssetsAsync({
        mediaType: MediaLibrary.MediaType.photo,
        first: 50, after: cursor,
        sortBy: [['creationTime', true]],
        ...albumFilter,
      });
      for (const a of page.assets) {
        if (a.creationTime > 0) break outer;
        if (Date.now() >= deadline) break outer;
        await considerByExif(a);
      }
      if (!page.hasNextPage) break;
      cursor = page.endCursor;
    }
  } catch {}

  // (b) Photos Android dates ON OR AFTER the chosen day — the mis-indexed ones
  //     are in here, dated later than they really are.
  try {
    let cursor: string | undefined;
    while (Date.now() < deadline) {
      const page = await MediaLibrary.getAssetsAsync({
        mediaType: MediaLibrary.MediaType.photo,
        createdAfter: startOfDay.getTime(),
        first: 50, after: cursor,
        sortBy: [['creationTime', true]],
        ...albumFilter,
      });
      for (const a of page.assets) {
        if (Date.now() >= deadline) break;
        await considerByExif(a);
      }
      if (!page.hasNextPage) break;
      cursor = page.endCursor;
    }
  } catch {}
  return found;
}

// Upload by Date's Retry (2026-12-01): reads each failed photo again by its saved
// ID. The same call and fields as a first upload, so the file, name and dates are
// the same. ⛔ A photo is used ONLY if its ID, address and name all still match:
// Android could give an old ID to a different photo. Otherwise it stays failed.
async function assetsForRetry(
  photos: UploadFileResult[],
): Promise<{ found: MediaLibrary.Asset[]; missing: UploadFileResult[] }> {
  const read = await Promise.all(photos.map(async (p) => {
    if (!p.assetId) return null;
    try {
      const info = await MediaLibrary.getAssetInfoAsync(p.assetId);
      return info && info.id === p.assetId && info.uri === p.uri && info.filename === p.filename ? info : null;
    } catch { return null; }
  }));
  return {
    found: read.filter((a): a is MediaLibrary.AssetInfo => a !== null),
    missing: photos.filter((_, i) => !read[i])
      .map(p => ({ status: 'failed' as const, section: null, uri: p.uri, filename: p.filename, assetId: p.assetId, notFound: true })),
  };
}

// EXIF DateTimeOriginal looks like "2026:10:13 21:18:45". It is LOCAL time with
// no timezone, and [[project-exif-timezone-logic]] is explicit that whatever is
// in the photo is the truth, wherever it was taken.
// ⛔ So the year/month/day are compared as PLAIN NUMBERS straight from the
// string. Building a Date from it would let the device's timezone shift it, and
// a photo taken near midnight would land on the wrong day.
function exifFallsOn(dateTimeOriginal: string, target: Date): boolean {
  const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(dateTimeOriginal.trim());
  if (!m) return false;
  return Number(m[1]) === target.getFullYear()
    && Number(m[2]) === target.getMonth() + 1
    && Number(m[3]) === target.getDate();
}

async function backgroundUploadTask(): Promise<void> {
  const slug = _bgSlug;
  const userMobile = _bgUserMobile;
  const userName = _bgUserName;
  const eventUserId = _bgEventUserId;

  // Pre-check: collect already-uploaded filenames so exact matches are skipped.
  // Only include photos uploaded by the current user — same filename from a
  // different user is a different photo and must go through backend pHash detection.
  // NAME + "last changed" time since 2026-10-29 — see isAlreadyUploaded().
  let myUploads: UploadedIndex = new Map();
  try {
    const existingRes = await getEventPhotos(slug);
    if (!existingRes.error) {
      const allPhotos = [...(existingRes.photos ?? []), ...(existingRes.otherPhotos ?? [])];
      myUploads = indexMyUploads(allPhotos, userMobile);
    }
  } catch {}

  // Which photos: a Retry → only its failed photos (_bgRetryPhotos); from the
  // review screen → exactly the photos it showed (_bgShownAssets, 2026-12-14);
  // otherwise only, as a FALLBACK, the same search the review screen uses
  // (collectAssetsForDate, never a second copy of it) with its two settings.
  const retry = _bgRetryPhotos ? await assetsForRetry(_bgRetryPhotos) : null;
  // ⭐ 2026-12-14: from the review screen, exactly the photos it showed (see
  // _bgShownAssets) — no second search.
  const allAssets: MediaLibrary.Asset[] = retry ? retry.found : _bgShownAssets ?? await collectAssetsForDate(
    new Date(_bgDate),
    { includeWhatsapp: _bgIncludeWhatsapp, eventName: _bgEventName },
  );

  // Filter out exact filename matches (already uploaded — skip without touching duplicate detection).
  //
  // ⛔ COMPARE NORMALISED NAMES ON BOTH SIDES. The server rewrites every photo's
  // extension to .jpg before storing it (everything is converted to JPEG), so
  // original_filename always ends .jpg. The device name does not: an iPhone
  // reports IMG_1234.HEIC. Comparing them raw meant NOTHING was ever skipped on
  // iPhone — every photo re-uploaded and was caught by backend duplicate
  // detection instead, which is the slow, wrong way round. Android happened to
  // work only because its photos are already .jpg. Fixed 2026-10-15.
  const alreadyUploaded = (asset: MediaLibrary.Asset) =>
    isAlreadyUploaded(myUploads, asset.filename, asset.modificationTime);
  const preSkipped = allAssets.filter(alreadyUploaded).length;
  const toUpload = allAssets.filter(asset => !alreadyUploaded(asset) && !_bgDeselectedIds.has(asset.id));

  // Every result gets its photo's ID and library address, for a Retry. The
  // photos a Retry could not find again stay failed.
  const finished = (list: UploadFileResult[]): UploadFileResult[] => [
    ...list.map((r, i) => ({ ...r, uri: toUpload[i].uri, assetId: toUpload[i].id })),
    ...(retry?.missing ?? []),
  ];

  if (toUpload.length === 0) {
    _bgCompleteCb?.(finished([]), preSkipped);
    return;
  }

  // Pre-fetch all localURIs and presigned URLs in parallel before uploads start
  // Keep showing "Scanning gallery…" (total=0) during this phase
  const localUris = await Promise.all(toUpload.map(async (asset) => {
    try {
      const info = await MediaLibrary.getAssetInfoAsync(asset.id);
      if (Platform.OS === 'ios') {
        // On iOS, ph:// URIs cannot be read — only use file:// paths
        return info?.localUri?.startsWith('file://') ? info.localUri : null;
      }
      return info?.localUri ?? asset.uri;
    } catch { return Platform.OS === 'ios' ? null : asset.uri; }
  }));

  if (_bgCancelled) {
    _bgCompleteCb?.(finished(toUpload.map(a => ({ status: 'cancelled' as const, section: null, uri: a.uri, filename: a.filename }))), preSkipped);
    return;
  }

  // ⭐ 2026-11-02 (the user's yes): ask for every storage address at once but
  // do NOT wait for all of them — each photo waits only for its own, so the
  // first upload starts ~3 s sooner. Each promise catches its own error.
  const presignedUrls = toUpload.map(async (asset, i) => {
    try { return await getUploadUrl(slug, asset.filename, getMimeType(localUris[i]), userMobile ?? undefined); }
    catch { return { error: true as const }; }
  });

  if (_bgCancelled) {
    _bgCompleteCb?.(finished(toUpload.map(a => ({ status: 'cancelled' as const, section: null, uri: a.uri, filename: a.filename }))), preSkipped);
    return;
  }

  // Pre-fetch done — now flip the card to "0 of N uploaded" and begin uploads
  _bgProgressCb?.(0, toUpload.length);
  try {
    await BackgroundUpload?.updateService('Uploading photos', `0 of ${toUpload.length} uploaded`, 0, toUpload.length);
  } catch {}

  const results: UploadFileResult[] = new Array(toUpload.length);
  let completed = 0;
  const CONCURRENCY = 4;
  // ⏱ TEMPORARY upload timer (2026-11-02)
  const timingRun = Math.random().toString(36).slice(2, 8);
  const timingRunStart = Date.now();

  async function uploadOne(asset: MediaLibrary.Asset, index: number): Promise<void> {
    const tStart = Date.now(); let tUrl: number | null = null; let tCopy: number | null = null; let tPut: number | null = null; let tSave: number | null = null; let iosErr: string | null = null; // ⏱ iosErr: timer only
    const filename = asset.filename;
    const uploadUri = localUris[index];
    const contentType = getMimeType(uploadUri ?? asset.uri);
    const urlResult = await presignedUrls[index];
    tUrl = Date.now(); if (!_uiTimerFirst) _uiTimerFirst = tUrl; // ⏱ timer only
    let result: UploadFileResult;
    try {
      if (urlResult.error || !uploadUri) {
        result = { status: 'failed', section: null, uri: asset.uri, filename };
      } else {
        const { uploadUrl, stagingKey } = urlResult;
        let uploadOk = false;
        if (Platform.OS === 'ios') {
          // Background NSURLSession can't read Photos library paths — copy to app cache first
          const cacheUri = `${FileSystem.cacheDirectory}mif_upload_${Date.now()}_${filename}`;
          try {
            await FileSystem.copyAsync({ from: uploadUri!, to: cacheUri });
            tCopy = Date.now(); // ⏱ timer only
            // ⭐ 2026-11-09 (the user's "Yes for both"): send the normal (foreground)
            // way while the app is open. The background way hands the photo to
            // iOS, which treats it as low priority even with the app on screen
            // (measured: same iPhone 1.9 vs 0.2 MB/s). App not open → background,
            // as before. A normal send that fails (e.g. the user left the app) is
            // sent ONCE more — the normal way if the app is open again. The cache
            // copy above and the delete below are unchanged (protected item 2).
            const sendIos = (open: boolean) => FileSystem.uploadAsync(uploadUrl, cacheUri, {
              httpMethod: 'PUT',
              uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
              headers: { 'Content-Type': contentType },
              sessionType: open ? FileSystem.FileSystemSessionType.FOREGROUND : FileSystem.FileSystemSessionType.BACKGROUND,
            });
            const openAtStart = AppState.currentState === 'active';
            // ⏱ timer only: why a send failed (short), sent with the timer line.
            const why = (e: any) => failWord(e); // ⏱ trip log 2026-12-14 (the user: "Yes"): the reason as a fixed word
            let iosResult: FileSystem.FileSystemUploadResult;
            try {
              iosResult = await sendIos(openAtStart);
            } catch (e) {
              iosErr = why(e); // ⏱ timer only
              if (!openAtStart) throw e;
              const openNow = AppState.currentState === 'active';
              try {
                iosResult = await sendIos(openNow);
              } catch (e2) {
                iosErr += ' / ' + why(e2); // ⏱ timer only
                if (!openNow) throw e2;
                // 2026-11-09 (the user's "1. Yes"): last try with the background
                // way — it keeps retrying through a stalled connection (5G) until
                // the photo gets through, as before 2026-11-09. No photo lost to a stall.
                iosResult = await sendIos(false);
              }
            }
            uploadOk = iosResult.status >= 200 && iosResult.status < 300;
            if (!uploadOk) iosErr = (iosErr ? iosErr + ' / ' : '') + 'HTTP ' + iosResult.status; // ⏱ timer only
          } catch {
            // upload failed, uploadOk stays false
          } finally {
            await FileSystem.deleteAsync(cacheUri, { idempotent: true });
          }
        } else {
          const upRes = await RNFetchBlob.fetch('PUT', uploadUrl,
            { 'Content-Type': contentType },
            RNFetchBlob.wrap(uploadUri!),
          );
          uploadOk = upRes.respInfo.status >= 200 && upRes.respInfo.status < 300;
          if (!uploadOk) iosErr = 'HTTP ' + upRes.respInfo.status; // ⏱ trip log 2026-12-14 (the user: "Yes"): the reason as a fixed word
        }
        tPut = Date.now(); // ⏱ timer only
        if (!uploadOk) {
          result = { status: 'failed', section: null, uri: asset.uri, filename };
        } else {
          const proc = await processUpload(slug, stagingKey, filename, eventUserId ?? undefined, asTime(asset.modificationTime), phoneDateOf(asset));
          tSave = Date.now(); // ⏱ timer only
          if (proc.removed === true) { // before the error check: it carries an error text too
            result = { status: 'removed', section: null, uri: asset.uri, filename };
          } else if (proc.error) {
            result = { status: 'failed', section: null, uri: asset.uri, filename };
          } else if (proc.duplicate) {
            result = { status: 'duplicate', section: proc.inMainTimeline ? 'main' : 'other', existingPhotoId: proc.existingPhotoId, uri: asset.uri, filename };
          } else if (proc.upgraded) {
            result = { status: 'upgraded', section: proc.inMainTimeline ? 'main' : 'other', existingPhotoId: proc.existingPhotoId, newPhotoId: proc.photo?.id, uri: asset.uri, filename };
          } else {
            result = { status: 'success', section: proc.inMainTimeline ? 'main' : 'other', newPhotoId: proc.photo?.id, uri: asset.uri, filename };
          }
        }
      }
    } catch (e) {
      if (Platform.OS === 'android') iosErr = (iosErr ? iosErr + ' / ' : '') + failWord(e); // ⏱ trip log 2026-12-14 (the user: "Yes"): the reason as a fixed word (Android: a send that threw)
      result = { status: 'failed', section: null, uri: asset.uri, filename };
    }
    results[index] = result;
    reportUploadTiming({ src: Platform.OS + '-date', run: timingRun, i: index, startMs: tStart - timingRunStart, urlMs: tUrl ? tUrl - tStart : null, copyMs: tCopy ? tCopy - (tUrl ?? tStart) : null, putMs: tPut ? tPut - (tCopy ?? tUrl ?? tStart) : null, saveMs: tSave && tPut ? tSave - tPut : null, totalMs: Date.now() - tStart, status: result.status, err: iosErr }); // ⏱ timer only
    completed += 1;
    _bgProgressCb?.(completed, toUpload.length);
    try {
      await BackgroundUpload?.updateService('Uploading photos', `${completed} of ${toUpload.length} uploaded`, completed, toUpload.length);
    } catch {}
  }

  // Worker pool: always keep CONCURRENCY uploads in flight — no batch stall
  let nextIndex = 0;
  async function worker() {
    while (true) {
      if (_bgCancelled) break;
      const i = nextIndex++;
      if (i >= toUpload.length) break;
      await uploadOne(toUpload[i], i);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  if (_bgCancelled) {
    for (let j = 0; j < toUpload.length; j++) {
      if (!results[j]) results[j] = { status: 'cancelled', section: null, uri: toUpload[j].uri, filename: toUpload[j].filename };
    }
  }

  _bgCompleteCb?.(finished(results), preSkipped);
}

// The photo tile: since 2026-12-09 the ONE shared tile, components/PhotoTile.tsx
// ([universal-grid] stage 1). This screen's own PhotoThumb was replaced by it.

export default function EventScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    slug: string; name: string; expiresAt: string; createdAt: string;
    isAdmin: string; adminPhone: string; allowGuestDelete: string; viewOnly?: string; joinCode: string; role?: string; ownerPhone?: string;
  }>();

  const [userRole, setUserRole] = useState(params.role ?? '');
  // The role the CURRENT photo list was loaded under (set by a full load only).
  // The quick refresh on returning to this screen updates the role but keeps
  // the old list, so when the role has changed (guest ⇄ Admin mid-event) it
  // must trigger a full reload: the server sends uploader numbers and the
  // Admin list only for the role the caller has NOW. Null until the first
  // full load finishes, so opening the event never reloads twice.
  const loadedRoleRef = useRef<string | null>(null);
  const isAdmin = userRole === 'organiser' || userRole === 'coadmin';
  const adminLabel = userRole === 'organiser' ? 'Organiser' : userRole === 'coadmin' ? 'Admin' : 'Admin';
  const [allowGuestDelete, setAllowGuestDelete] = useState(params.allowGuestDelete === 'true');
  const [viewOnly, setViewOnly] = useState(params.viewOnly === 'true');
  const [expiresAt, setExpiresAt] = useState(params.expiresAt ?? '');
  // ⭐ G2 #3 (2026-12-13, the user: "Yes" — one trip traveller is an Admin): the
  // Organiser's number and the event code come from the server's answer too, so
  // an Admin whose app reopens straight into the event (no number saved with it)
  // sees the right Delete choices and the "Event Code:" line. Display only —
  // the server still decides every delete.
  const [ownerPhone, setOwnerPhone] = useState(params.ownerPhone ?? '');
  const [joinCode, setJoinCode] = useState(params.joinCode ?? '');
  const slug = params.slug;

  const [photos, setPhotos] = useState<Photo[]>([]);
  const [otherPhotos, setOtherPhotos] = useState<Photo[]>([]);
  // Every photo on the screen now (both galleries; My Uploads only hides others) —
  // read by the quiet check (refreshIfChanged), also from a ZIP's finish step
  // that was set up before the download started (2026-12-09, stage 2).
  const photosNowRef = useRef<Photo[]>([]);
  photosNowRef.current = photos;
  const otherPhotosNowRef = useRef<Photo[]>([]);
  otherPhotosNowRef.current = otherPhotos;
  const shownIds = () => new Set([...photosNowRef.current, ...otherPhotosNowRef.current].map(p => p.id));
  // ⛔ Image addresses load AS NEEDED (2026-10-29, plan C) — see lib/usePhotoUrls.ts.
  // userMobileRef is read when a request runs, never during this render.
  const { urls: photoUrls, request: requestUrls, sync: syncUrls } =
    usePhotoUrls(slug, () => (userMobileRef.current ?? params.adminPhone) || undefined);
  const [loading, setLoading] = useState(true);
  const [userMobile, setUserMobile] = useState<string | null>(null);
  const userMobileRef = useRef<string | null>(null);
  // Logged-in number for downloads/links; the server decides the role
  const idPhone = userMobile ?? params.adminPhone;
  const hasInitiallyLoadedRef = useRef(false);
  const [userName, setUserName] = useState<string | null>(null);
  const [eventUserId, setEventUserId] = useState<string | null>(null);
  const [newlyUploadedIds, setNewlyUploadedIds] = useState<Set<string>>(new Set());
  const [newPhotoIds, setNewPhotoIds] = useState<Set<string>>(new Set());
  const [newMainCount, setNewMainCount] = useState(0);
  const [newOtherCount, setNewOtherCount] = useState(0);
  const [uploadSummary, setUploadSummary] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [deletingPhoto, setDeletingPhoto] = useState(false);
  // Bulk delete needs its own flag: deletingPhoto drives the overlay INSIDE
  // the lightbox, which is not mounted during a select-mode delete.
  const [deletingBulk, setDeletingBulk] = useState(false);
  // ⛔ THIS VIEWER WAS ORPHANED FOR MONTHS — DO NOT DELETE IT AGAIN.
  // `0ce45f4` moved zip building to the server and removed the two lines that
  // fed this, leaving the whole modal unreachable. **The WEBSITE has the same
  // viewer and it is LIVE** (`src/components/SkippedPhotosViewer.tsx`), so the
  // app was the one out of step. Rewired 2026-10-16.
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  // ⚠ `skippedIds` holds ONLY photos that can still be fetched — never the
  // deleted ones. See the comment where the viewer is opened.
  const [skippedViewerVisible, setSkippedViewerVisible] = useState(false);

  // Lightbox
  const [lightboxVisible, setLightboxVisible] = useState(false);
  // iPhone only: the logo over this screen while the full-screen photo closes
  // on the way to Reported Photos (components/LogoScreen.tsx).
  const [logoCover, showLogoCover] = useLogoCover();
  // Mirrors lightboxVisible for code that reads it AFTER an await. The state a
  // function captured when it started is always "open", so it can never notice
  // the lightbox closing underneath it. See handleSharePhoto.
  const lightboxVisibleRef = useRef(false);
  useEffect(() => { lightboxVisibleRef.current = lightboxVisible; }, [lightboxVisible]);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [lightboxSection, setLightboxSection] = useState<'main' | 'other'>('main');

  // ⛔ BLOCKED WHILE INSIDE THE EVENT (2026-10-23). The photo list answers a
  // blocked person with isBlocked and no photos. This used to router.back()
  // with no word, which could leave a blank screen. Now it SAYS so first.
  // ⭐ The sentence is the WEBSITE's and the server's join-user refusal, word
  // for word, so app and web match — and join-event.tsx matches on
  // 'removed from this event', so do not reword one side alone.
  // ⚠ The alert is an overlay on THIS screen, not a pop-up of its own: an
  // open panel would hide it, and while it shows Android's back button is
  // disabled. So every panel is closed first.
  const removedShownRef = useRef(false);
  function leaveBecauseRemoved() {
    if (removedShownRef.current) return; // two reloads can both report it
    removedShownRef.current = true;
    setLightboxVisible(false);
    setSkippedViewerVisible(false);
    setDuplicateViewerVisible(false);
    setMenuVisible(false);
    setMySettingsVisible(false);
    setShowPhotoSelectModal(false);
    setShowDatePickerModal(false);
    setNotificationsVisible(false);
    // Same title and sentence as the rejoin refusal in join-event.tsx.
    showAlert('Access removed', 'You have been removed from this event.', [{
      text: 'OK',
      onPress: () => { router.canGoBack() ? router.back() : router.replace('/(auth)/home'); },
    }]);
  }
  const [imageLoading, setImageLoading] = useState(false);
  const imageLoadingRef = useRef(false);

  // Select mode
  const [selectMode, setSelectMode] = useState(false);
  const [deleteMode, setDeleteMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc'); // newest first by default
  // Photos are always grouped by date now — the option was removed from Sort & Display.
  const [groupByDate] = useState(true);
  // ⭐ MY SETTINGS (2026-11-10, the user's layout): the ⚙️ menu item that replaced
  // 'Sort & Display' — a full page with Photo order and Find My Photos (later
  // also Reported Photos, Trusted Circle). Memory: project_event_menu.md.
  const [mySettingsVisible, setMySettingsVisible] = useState(false);
  // Photo order slides open like Home's 'Privacy & Terms' row (the user,
  // 2026-11-10); closed each time My Settings opens. The turning › is in the
  // shared ExpandRow (components/SettingsRows.tsx).
  const [photoOrderOpen, setPhotoOrderOpen] = useState(false);
  const [myUploadsFilter, setMyUploadsFilter] = useState(false);
  const [coadminPhones, setCoadminPhones] = useState<Set<string>>(new Set());
  const [findMyPhotosEnabled, setFindMyPhotosEnabled] = useState(false);
  // ⭐ Photographer's photos event (2026-11-11, the user's decisions): the type,
  // and what THIS person is shown ('all' | 'mine' | 'selfie_needed' | 'none',
  // decided by the server). Read from the photo list.
  const [photographersPhotos, setPhotographersPhotos] = useState(false);
  const [photoVisibility, setPhotoVisibility] = useState<string>('all');
  // How many photos the WHOLE event has (server, a number only) — 0 shows
  // "No photos uploaded yet." to everyone in a Complete event photos event.
  const [eventPhotoCount, setEventPhotoCount] = useState<number | null>(null);
  // 2026-12-15 (#96): a guest's own found photos (server, a number only) for the
  // header "<all> in Photo Gallery · <n> Your photos". null = not that case.
  const [myPhotoCount, setMyPhotoCount] = useState<number | null>(null);
  // The header details remembered from the last visit (lib/storage.ts EventHeaderMemo), shown
  // until the fresh list arrives, so the header never grows and slides (2026-12-18).
  const [memoCounts, setMemoCounts] = useState<{ main: number; other: number } | null>(null);
  const listArrivedRef = useRef(false);
  useEffect(() => {
    getEventHeaderMemo(slug).then(m => {
      if (!m || listArrivedRef.current) return; // the fresh list is already here: it wins
      setMemoCounts({ main: m.main, other: m.other });
      setFindMyPhotosEnabled(m.fmp);
      setPhotographersPhotos(m.pp);
      setPhotoVisibility(m.vis);
      setEventPhotoCount(m.evCount);
      setMyPhotoCount(m.myCount);
    });
  }, [slug]);
  const [menuVisible, setMenuVisible] = useState(false);
  const menuBtnRef = useRef<any>(null);
  const [menuBtnLayout, setMenuBtnLayout] = useState<{ top: number; right: number } | null>(null);
  const [stickySection, setStickySection] = useState<'main' | 'other' | null>(null);
  const [selectBarSticky, setSelectBarSticky] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const stickySectionRef = useRef<'main' | 'other' | null>(null);
  const selectBarStickyRef = useRef(false);
  const [selectBarHeight, setSelectBarHeight] = useState(0);
  // The pinned bar's height for the scroll handler (state is not current there).
  const selectBarHeightRef = useRef(0);
  const mainHeaderY = useRef<number | null>(null);
  const otherHeaderY = useRef<number | null>(null);
  const selectBarYRef = useRef<number | null>(null);
  const flatListRef = useRef<FlashList<ListItem>>(null);
  // ⭐ EACH LIST HEARS ONLY ITS OWN SCROLLING (2026-12-09, the user: "Yes"). The list is
  // drawn fresh when delete mode / My Uploads switches (its key); a scroll report from the list it replaced
  // can still arrive a moment later (e.g. still coasting) and once set the screen's
  // position back to "far down" — pinned row + heading and ↑ Top over a list at the
  // top (the user's iPhone screenshot). A report from a replaced list is ignored.
  const listKey = `ev-list-${deleteMode ? 'delete' : 'all'}-${myUploadsFilter ? 'mine' : 'all'}`;
  const listKeyRef = useRef(listKey);
  listKeyRef.current = listKey;
  const handleScrollNowRef = useRef<(e: any) => void>(() => {});
  const scrollHandlersRef = useRef<Record<string, (e: any) => void>>({});
  if (!scrollHandlersRef.current[listKey]) {
    const k = listKey;
    scrollHandlersRef.current[k] = (e: any) => { if (listKeyRef.current === k) handleScrollNowRef.current(e); };
  }
  const accumulatedHeights = useRef<Record<string, number>>({});
  const listDataRef = useRef<ListItem[]>([]);
  // Drag-to-select
  const scrollOffsetRef = useRef(0);
  const flatListLayoutRef = useRef({ x: 0, y: 0, h: 0 });
  const contentHeightRef = useRef(0); // the list's full height (scroll while dragging)
  const flatListContainerRef = useRef<any>(null);
  const dragAnchorIndexRef = useRef<number | null>(null);
  // ⭐ The photo the drag last reached (2026-12-09, [drag-scroll-smooth], the user: "Yes";
  // protected item 5). While the finger — or the scrolling under it — stays on the SAME
  // photo, the selection is not rebuilt, so the grid is not redrawn on every scroll step.
  const lastDragIndexRef = useRef<number | null>(null);
  // Where the finger is during a drag (2026-12-09 trial): the list scrolls under a
  // still finger, so handleScroll re-checks the photo under it.
  const lastFingerRef = useRef<{ x: number; y: number } | null>(null);
  const dragModeRef = useRef<'select' | 'deselect' | null>(null);
  const committedSelectionRef = useRef<Set<string>>(new Set());
  // True while the finger that opened select mode is still down, so a drag
  // flowing out of that long press selects instead of deselecting.
  const pressOpenedSelectRef = useRef(false);
  // "Is a selection in progress?" — what the drag handlers actually need to
  // know. They used to ask whether a long press had set an anchor, which left
  // the drag dead when select mode was opened with the Download or Delete
  // button until a photo was tapped.
  const selectionActiveRef = useRef(false);
  const photoRefsMap = useRef<Map<string, any>>(new Map());
  // anchorFlatIndex: flat photo index; anchorContentY: content-space Y of anchor photo top (scroll-invariant)
  const longPressAnchorRef = useRef<{ anchorFlatIndex: number; anchorContentY: number } | null>(null);

  // Upload
  const uploadCancelledRef = useRef(false);
  const downloadCancelledRef = useRef(false);
  // ⛔ CANCELLING A ZIP NEEDS BOTH OF THESE, not just the flag above.
  // The flag is only read BETWEEN parts, so on its own it did nothing during
  // a part and nothing at all on the last one (reported 2026-10-18).
  // `zipAbortRef`  stops the server call that builds the zip.
  // `zipTaskRef`   stops the file transfer that follows it.
  const zipAbortRef = useRef<AbortController | null>(null);
  const zipTaskRef = useRef<{ cancelAsync: () => Promise<void> } | null>(null);
  const bgUploadCancelledRef = useRef(false);
  // The bell entry that the failed photos box belongs to (null = opened from the
  // pop-up). Set together with failedAssetsRef. The upload itself is GIVEN its
  // entry (2026-12-01): one that stops early can never leave it to the next one.
  const failedNotifIdRef = useRef<string | null>(null);

  // Background upload by date
  const [bgUploading, setBgUploading] = useState(false);
  const bgUploadingNowRef = useRef(false); // the value NOW, for a pop-up answered later (askCancelUpload)
  bgUploadingNowRef.current = bgUploading;
  // 2026-11-10 (the user's "Yes"): a "Preparing…" cover from the tap on an
  // upload choice until the next thing appears (picker / "Start upload?" /
  // the Upload by date box), so the screen cannot be tapped while the phone
  // prepares the photos or checks the Photos permission. The ref is the
  // guard: a second tap while preparing does nothing.
  const [preparingUpload, setPreparingUpload] = useState(false);
  const preparingUploadRef = useRef(false);
  const [bgUploadProgress, setBgUploadProgress] = useState({ current: 0, total: 0 });
  const [bgCancelRequested, setBgCancelRequested] = useState(false);
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);
  const [datePickerDate, setDatePickerDate] = useState(new Date());
  const [showPhotoSelectModal, setShowPhotoSelectModal] = useState(false);
  const [photoSelectDate, setPhotoSelectDate] = useState<Date>(new Date());
  const [photoSelectAssets, setPhotoSelectAssets] = useState<Array<{ id: string; uri: string; filename: string }>>([]);
  const [deselectedPhotoIds, setDeselectedPhotoIds] = useState<Set<string>>(new Set());
  // The full records of the photos on the review screen, handed to the upload
  // (2026-12-14, see _bgShownAssets). Set together with photoSelectAssets.
  const photoSelectFullRef = useRef<MediaLibrary.Asset[]>([]);
  // Counts the review screen's searches; only the newest may fill it.
  const photoSelectSeqRef = useRef(0);
  // The one switch on the review screen. Off by default: a guest's own photos
  // are what they came to upload, and WhatsApp forwards are opt-in.
  const [includeWhatsapp, setIncludeWhatsapp] = useState(false);
  // Hidden entirely when the phone has no WhatsApp album - a switch that can
  // only ever return nothing reads as broken.
  const [hasWhatsappAlbum, setHasWhatsappAlbum] = useState(false);
  const [photoSelectLoading, setPhotoSelectLoading] = useState(false);

  const [duplicateResults, setDuplicateResults] = useState<UploadFileResult[]>([]);
  const [duplicateViewerVisible, setDuplicateViewerVisible] = useState(false);
  const [duplicateViewerIndex, setDuplicateViewerIndex] = useState(0);
  const [failedResults, setFailedResults] = useState<UploadFileResult[]>([]);
  const [failedViewerVisible, setFailedViewerVisible] = useState(false);
  const failedAssetsRef = useRef<ImagePicker.ImagePickerAsset[]>([]);
  // The photos refused (removed by the Organiser) beside those failed ones. Always
  // set together with failedAssetsRef: a Retry does not try them again, but its
  // results still show them.
  const failedRefusedRef = useRef<UploadFileResult[]>([]);
  const { showAlert, alertOverlay, isAlertVisible, backAlert } = useAlert();

  // ⭐ REPORT A PHOTO (2026-11-30, the user's yes). The rules and words are in
  // lib/reports.ts; this screen only shows them. The server checks everything.
  const { role: reportRole, marks: reportMarks, reload: reloadReportMarks, noteReported } =
    useReportMarks(slug, userRole || undefined);
  const { deletePhotos, reviewOverlay, reviewOpen, backReview } = useDeletePhotos({
    slug,
    isOrganiser: userRole === 'organiser',
    showAlert,
    reloadMarks: reloadReportMarks,
    onOpenReported: openReportedPhotos,
  });
  const { buttonFor: reportButton, reportOverlay, reportOpen, backReport } = useReportPhoto({
    slug,
    role: reportRole,
    marks: reportMarks,
    showAlert,
    onReported: noteReported,
    onRefused: reloadReportMarks,
    onOpenReported: openReportedPhotos,
  });
  // Every page it can be opened from closes first, so nothing covers the new one.
  // ⭐ 2026-12-14 (the user: "Yes to all" — the bell showed deleted upgraded photos):
  // both kinds of bell card first ask the server which photos are still in the
  // event. Some gone → this pop-up says how many, then the viewer opens with the
  // rest (the viewer itself is unchanged). Asked in groups of 20, like the server's cards.
  // No answer → there is null and said empty; the server refused → said is its own
  // reason (e.g. removed from the event), shown as the server's cards do (L-a, 2026-12-11).
  async function photosStillThere(ids: string[]): Promise<{ there: Set<string> | null; said?: string }> {
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += 20) batches.push(ids.slice(i, i + 20));
    try {
      const results = await Promise.all(batches.map(batch => getPhotoUrls(slug, batch)));
      const said = results.find(r => r && typeof r.error === 'string' && r.error)?.error as string | undefined;
      if (results.some(r => !r || r.error)) return { there: null, said };
      const there = new Set<string>();
      for (const r of results) for (const id of Object.keys(r.urls ?? {})) there.add(id);
      return { there };
    } catch { return { there: null }; }
  }
  function tellSomeGoneThen(gone: number, total: number, open: () => void) {
    if (gone <= 0) { open(); return; }
    // Every upgraded photo gone but duplicates remain (the user, 2026-12-14: "Yes to all").
    const msg = gone >= total
      ? (total === 1 ? 'The upgraded photo is no longer in the event.' : 'The upgraded photos are no longer in the event.')
      : `${gone} of these ${total} photo${total === 1 ? '' : 's'} ${gone === 1 ? 'is' : 'are'} no longer in the event.`;
    showAlert('Some photos were deleted', msg, [{ text: 'OK', onPress: open }]);
  }

  // Reported Photos opened from My Settings: coming back re-opens My Settings
  // (2026-12-17, point 39; the user: "Yes to all"). My Settings has to close while
  // Reported Photos is open (a pop-up page would cover it), so it is noted here.
  const reopenSettingsRef = useRef(false);
  useFocusEffect(useCallback(() => {
    if (!reopenSettingsRef.current) return;
    reopenSettingsRef.current = false;
    setMySettingsVisible(true);
  }, []));
  function openReportedPhotos(photoId?: string | null) {
    tripLine({ kind: 'button', op: 'reported-photos', scr: 'event' }); // ⏱ TRIP LOG
    // 2026-12-04 (the user: "Yes to all"): Reported Photos is opened FIRST and the
    // full-screen photo closed after, so its fade shows the logo screen there,
    // not this screen for a moment.
    if (lightboxVisibleRef.current) showLogoCover(); // current value: Delete calls this after a wait
    router.push({ pathname: '/reported-photos', params: { slug, ...(photoId ? { photoId } : {}) } });
    setLightboxVisible(false);
    setMySettingsVisible(false);
    setNotificationsVisible(false);
  }
  // Android's back button closes only what is on top (S11).
  // An error on top of the report pop-up (its note is kept): back must not close
  // the pop-up hidden under it. Inside the full-screen photo the phone asks only
  // this rule. Every other pop-up works as before.
  const backTop = (): boolean => backAlert() || (isAlertVisible && reportOpen) || backReport() || backReview();
  const backTopRef = useRef(backTop);
  backTopRef.current = backTop;
  // Photos removed in Reported Photos: taken out here once (lib/galleryRefresh.ts).
  const removedReadRef = useRef(photosRemovedSoFar());
  const listLoadedRef = useRef(false);

  const { requestAppPermission, primingOverlay } = useAppPermission();

  // Notifications panel
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [notifications, setNotifications] = useState<UploadNotification[]>([]);
  const [serverNotifications, setServerNotifications] = useState<ServerNotification[]>([]);
  const [hasUnread, setHasUnread] = useState(false);
  // Point 40 (2026-12-18, the user: "Yes to all"): the panel opens at once and loads
  // inside; a failed load KEEPS what is shown (read from the ref — the app-return
  // listener holds an old copy of the state) and says so above the list.
  const serverNotificationsRef = useRef<ServerNotification[]>([]);
  serverNotificationsRef.current = serverNotifications;
  const [notifLoading, setNotifLoading] = useState(false);
  // The photo list could not be loaded: the gallery says so instead of "No photos yet".
  const [listFailed, setListFailed] = useState(false);
  // How many photos are on screen (read inside loadPhotos): "Couldn't load" only when none were
  // (independent review, 2026-12-18 — a later delete of the last photo must say "No photos yet").
  const shownCountRef = useRef(0);
  const [notifLoadFailed, setNotifLoadFailed] = useState(false);
  // Point 41: the Find My Photos "is it ready" check — one at a time, with a cover and Cancel.
  const [fmpChecking, setFmpChecking] = useState(false);
  const fmpCheckRef = useRef(0); // the check's number; Cancel moves it on, so a late answer is ignored

  const [downloadingBulk, setDownloadingBulk] = useState(false);
  // Android Back during a bulk download asks "Stop download?" (lib/downloadBack.ts, point 37).
  const { backDuringDownload, askStopDownload } = useBackDuringDownload(downloadingBulk, isAlertVisible, showAlert, () => stopDownloadNow(downloadCancelledRef, zipAbortRef, zipTaskRef));
  const [downloadMode, setDownloadMode] = useState<'jpg' | 'zip'>('jpg');
  const [downloadProgress, setDownloadProgress] = useState({ current: 0, total: 0 });
  // ZIP only. null while the server is still building it — there is no
  // progress to report then, so the dialog shows a spinner. Once bytes start
  // arriving this holds them and the bar takes over (user's choice, 2026-10-08).
  const [zipBytes, setZipBytes] = useState<{ received: number; total: number } | null>(null);

  // Keep the screen awake for the WHOLE of any long job, released the moment
  // it ends — including when it fails or is cancelled.
  // This used to be seven activate/deactivate calls scattered through the
  // upload and download functions. ZIP downloads were simply never given one,
  // so the screen dimmed mid-download (user, 2026-10-08). Keying off the state
  // instead means a new long-running flow is covered as soon as it sets one of
  // these flags, and an exception can no longer strand the lock on.
  useEffect(() => {
    if (bgUploading || downloadingBulk) {
      activateKeepAwakeAsync();
      return () => { deactivateKeepAwake(); };
    }
  }, [bgUploading, downloadingBulk]);
  const [downloadingPhoto, setDownloadingPhoto] = useState(false);
  const [sharingPhoto, setSharingPhoto] = useState(false);

  // ⭐ THE SIMPLE REFRESH (2026-12-02; approved 2026-12-01 "Yes to all", 3
  // minutes 2026-12-02). awaySinceRef = when the Event screen was left (the app
  // went to the background, or another screen of the app was opened); on the
  // way back, more than REFRESH_AFTER_AWAY_MS away → the normal reload (the
  // loading circle, then the list from the top). Never while something is in
  // use (the list below): that return is simply skipped — the next one counts.
  // ⛔ No drag-to-select or gesture code changes (protected item 5).
  const awaySinceRef = useRef<number | null>(null);
  const eventFocusedRef = useRef(false);
  const refreshBlockedRef = useRef(false);
  refreshBlockedRef.current = loading || refreshing || lightboxVisible || selectMode || deleteMode
    || bgUploading || preparingUpload || preparingUploadRef.current || deletingPhoto || deletingBulk
    || downloadingBulk || downloadingPhoto || sharingPhoto || zipBytes !== null
    || isAlertVisible || reportOpen || reviewOpen || menuVisible || mySettingsVisible || notificationsVisible
    || skippedViewerVisible || duplicateViewerVisible || failedViewerVisible
    || showDatePickerModal || showPhotoSelectModal;
  // A refresh the quiet check asked for while something was in use (e.g. the
  // "Download complete" box after a download, 2026-12-09): it runs at the first
  // draw where nothing blocks it.
  const pendingRefreshRef = useRef(false);
  useEffect(() => {
    if (!pendingRefreshRef.current || refreshBlockedRef.current || preparingUploadRef.current) return;
    pendingRefreshRef.current = false;
    flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
    scrollOffsetRef.current = 0;
    loadPhotos();
  });
  // true = the reload was started.
  function refreshIfAwayLong(): boolean {
    const since = awaySinceRef.current;
    awaySinceRef.current = null;
    if (since === null) return false;
    const gap = Date.now() - since;
    // A clock set back while away gives a gap below 0: counted as long enough.
    if (gap >= 0 && gap <= REFRESH_AFTER_AWAY_MS) return false;
    // The snapshot from the last draw, plus the live upload-prep flag (the
    // photo picker or camera may have just closed — the review, 2026-12-02).
    if (refreshBlockedRef.current || preparingUploadRef.current) return false;
    loadPhotos(false, true);
    return true;
  }

  const lightboxPhotosRef = useRef<Photo[]>([]);
  // ⭐ G2 #12 (2026-12-13, the user: "Yes"): when the list reloads (for example an
  // upload ending) while a photo is open full screen, the viewer stays on THAT
  // photo (found again by its id), or closes if it is gone. [Was: it kept its
  // old position number in the new list — it jumped to another photo, or its
  // buttons stopped working.] The shared viewer (PhotoViewer.tsx, P5) is untouched.
  // The id shown is read from the LAST finished screen (prevShownIdRef), so a
  // swipe or an open while the reload is on its way is followed too; a single
  // delete during a reload is not mistaken for it (independent review, 2026-12-13).
  const shownPhotoIdRef = useRef<string | null>(null);
  const prevShownIdRef = useRef<string | null>(null);
  const reloadPendingRef = useRef(false);
  const justDeletedIdRef = useRef<string | null>(null);

  // ⭐ The lightbox's swipe / zoom / swipe-down gestures moved to the ONE shared
  // viewer, components/PhotoViewer.tsx (2026-11-05, the user's "Yes" — memory
  // project_download_progress_ui, UNIVERSAL VIEWER). Same rules (protected
  // item 5): direction locked once (dragAxis), 50 px sideways, zoom gating,
  // swipe-down 100 px / flick, blocked while busy, reset on every photo change.

  // Returns false when the server's notices could not be loaded (the old ones stay).
  async function refreshNotifications(mobile?: string | null): Promise<boolean> {
    await pruneUploadNotifications(slug, expiresAt || null);
    const notifs = await getUploadNotifications(slug);
    setNotifications(notifs);
    const resolvedMobile = mobile ?? userMobile;
    if (resolvedMobile) {
      const serverNotifs = await fetchServerNotifications(slug);
      if (serverNotifs === null) {
        setNotifLoadFailed(true);
        setHasUnread(notifs.some(n => !n.read) || serverNotificationsRef.current.some(n => !n.read));
        return false;
      }
      setNotifLoadFailed(false);
      setServerNotifications(serverNotifs);
      setHasUnread(notifs.some(n => !n.read) || serverNotifs.some(n => !n.read));
    } else {
      setHasUnread(notifs.some(n => !n.read));
    }
    return true;
  }

  // The bell: open the panel first, then load (point 40). Notices are marked read
  // only when the load worked.
  // Closed while it still loads (×, Cancel, Android Back — closeBell): nothing is marked read (2026-12-19).
  const bellRunRef = useRef(0);
  function closeBell() {
    bellRunRef.current++;
    setNotifLoading(false);
    setNotificationsVisible(false);
  }
  async function openBell() {
    const run = ++bellRunRef.current;
    const mobile = userMobileRef.current;
    setNotificationsVisible(true);
    setNotifLoading(true);
    let loaded = false;
    try { loaded = await refreshNotifications(mobile); } finally { if (run === bellRunRef.current) setNotifLoading(false); }
    if (run !== bellRunRef.current) return;
    reloadIfRoleChanged();
    if (!loaded) return;
    await markNotificationsRead(slug);
    if (mobile) {
      await markServerNotificationsRead(slug);
      setServerNotifications(prev => prev.map(n => ({ ...n, read: true })));
    }
    setHasUnread(false);
  }

  // ⭐ "Cancel upload?" — ONE question for Back, ← and the upload box's Cancel (2026-12-18, the
  // user: "Yes to all"; the box's Cancel used to stop at once). ⛔ What "Stop Upload" does is
  // unchanged. If the upload has finished meanwhile, it does nothing.
  function askCancelUpload() {
    showAlert('Cancel upload?', 'Photos uploaded so far will be saved.', [
      { text: 'Stop Upload', style: 'destructive', onPress: () => { if (!bgUploadingNowRef.current) return; bgUploadCancelledRef.current = true; _bgCancelled = true; setBgCancelRequested(true); } },
      { text: 'Keep Uploading', style: 'cancel' },
    ]);
  }

  // Point 41: Find My Photos — is it ready? One check at a time; Cancel ignores a late answer.
  async function openFindMyPhotos() {
    if (fmpChecking) return;
    const myCheck = ++fmpCheckRef.current;
    setFmpChecking(true);
    let readiness: { ready: boolean; error?: string; noConnection?: boolean };
    try { readiness = await findMyPhotosReady(slug); }
    catch (e) { if (fmpCheckRef.current === myCheck) setFmpChecking(false); throw e; }
    if (fmpCheckRef.current !== myCheck) return; // Cancel pressed meanwhile
    // ⭐ 2026-12-18 (the user: "The event screen is shown for a moment and then the find my photos
    // open. This is not correct."): the logo goes away here only when Find My Photos does NOT open.
    // When it does, it stays until that screen is in front (the effect below takes it away then).
    if (readiness.noConnection || !readiness.ready) setFmpChecking(false);
    // No connection at all: say so here, don't open a screen that cannot work (2026-12-18).
    if (readiness.noConnection) { showAlert("Couldn't connect", NO_CONNECTION); return; }
    if (!readiness.ready) {
      showAlert('Find My Photos', readiness.error ?? 'Find My Photos is getting ready for this event. Please try again in a few minutes.');
      return;
    }
    router.push({ pathname: '/my-photos', params: {
      slug,
      adminPhone: params.adminPhone ?? '',
      userMobile: userMobile ?? '',
      eventName: params.name ?? '',
      totalPhotos: String([...photos, ...otherPhotos].length),
      // Photographer's photos event (2026-11-11): results in the
      // photographer's order, no date headings.
      photographers: photographersPhotos ? '1' : '0',
    }});
    // Never stuck: should the new screen not come, the logo goes by itself.
    setTimeout(() => { if (fmpCheckRef.current === myCheck) setFmpChecking(false); }, 4000);
  }
  // The logo is taken away BEHIND the new screen, a moment after it is in front (on the iPhone the
  // screen change waits until My Settings has slid away), and at once when coming back here.
  const fmpCoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useFocusEffect(useCallback(() => {
    if (fmpCoverTimer.current) { clearTimeout(fmpCoverTimer.current); fmpCoverTimer.current = null; }
    setFmpChecking(false);
    return () => { fmpCoverTimer.current = setTimeout(() => setFmpChecking(false), 1500); };
  }, []));

  useEffect(() => {
    getEventUserId().then(id => { if (id) setEventUserId(id); });
    SecureStore.getItemAsync('gallery_sort_order').then(v => { if (v === 'asc' || v === 'desc') { setSortOrder(v); } });
    saveLastEvent({
      slug: params.slug,
      name: params.name ?? '',
      expiresAt: expiresAt,
      createdAt: params.createdAt ?? '',
      isAdmin: params.isAdmin ?? 'false',
    });

    const appStateSub = AppState.addEventListener('change', state => {
      // A real trip to the background only ('inactive' alone is a system
      // pop-up, a permission page, the control centre). The first time counts:
      // left for another screen of the app earlier keeps that earlier time.
      if (state === 'background' && awaySinceRef.current === null) awaySinceRef.current = Date.now();
      if (state === 'active') {
        refreshNotifications(userMobileRef.current);
        // Only while the Event screen is in front; otherwise its 'screen in
        // view' step below decides when it is opened again.
        if (eventFocusedRef.current && refreshIfAwayLong()) return;
        reloadIfRoleChanged();
      }
    });
    return () => appStateSub.remove();
  }, []);

  useFocusEffect(
    useCallback(() => {
      let saveTimer: ReturnType<typeof setTimeout> | undefined;
      // Back from Reported Photos after a Remove: take those photos out (and
      // untick them) without moving the list.
      const gone = new Set(photosRemovedSince(slug, removedReadRef.current));
      removedReadRef.current = photosRemovedSoFar();
      if (gone.size > 0) {
        setPhotos(prev => prev.filter(p => !gone.has(p.id)));
        setOtherPhotos(prev => prev.filter(p => !gone.has(p.id)));
        setSelected(prev => new Set([...prev].filter(id => !gone.has(id))));
      }
      eventFocusedRef.current = true;
      // Back from the Recycle bin after a Restore: show the photos again.
      const restored = hasInitiallyLoadedRef.current && consumeGalleryRestored(slug);
      if (restored) { awaySinceRef.current = null; loadPhotos(true); }
      // ⭐ The simple refresh (2026-12-02): back after more than 3 minutes on
      // another screen (or in another app) → the normal reload. It already reads
      // the settings and the role, so the light read below is then skipped.
      const refreshedNow = !restored && hasInitiallyLoadedRef.current && refreshIfAwayLong();
      if (!hasInitiallyLoadedRef.current) {
        hasInitiallyLoadedRef.current = true;
        saveTimer = setTimeout(async () => {
          await saveLastVisitedAt(slug, new Date().toISOString());
        }, 200);
        // Point 49a: a failed storage read must not leave the spinner forever — go on with no profile.
        getUserProfile().catch(() => null).then(async p => {
          const phone = p?.mobile ?? params.adminPhone ?? null;
          if (p) {
            setUserMobile(p.mobile);
            userMobileRef.current = p.mobile;
            setUserName(`${p.firstName} ${p.lastName}`.trim());
          }
          loadPhotos(true);
          const notifPerm = await Notifications.getPermissionsAsync();
          if (notifPerm.status === 'granted') {
            setupNotifications();
          } else if (notifPerm.canAskAgain) {
            requestAppPermission('notifications', setupNotifications, phone);
          }
          if (p) {
            refreshNotifications(p.mobile);
          } else {
            refreshNotifications();
          }
        });
      }
      const mobileAtCallTime = userMobileRef.current;
      if (!refreshedNow) getEventPhotos(slug, params.adminPhone || undefined, mobileAtCallTime ?? undefined).catch(() => null).then(data => {
        if (data?.event) {
          if (typeof data.event.view_only === 'boolean') setViewOnly(data.event.view_only);
          if (typeof data.event.allow_guest_delete === 'boolean') setAllowGuestDelete(data.event.allow_guest_delete);
          if (data.event.expires_at) setExpiresAt(data.event.expires_at);
          // Also after photos were removed in Reported Photos ("No photos uploaded yet.").
          if (typeof data.event.photo_count === 'number') setEventPhotoCount(data.event.photo_count);
          // 2026-12-15 (#96): the mode and the count always from the same answer.
          if (typeof data.event.photo_visibility === 'string') setPhotoVisibility(data.event.photo_visibility);
          setMyPhotoCount(typeof data.event.my_photo_count === 'number' ? data.event.my_photo_count : null);
          if (mobileAtCallTime && data.event.isBlocked === true) leaveBecauseRemoved();
          if (data.event.role && mobileAtCallTime) {
            setUserRole(data.event.role);
            // Role changed since the list was loaded → reload it (keeps the
            // "New" badges: skipSave). See loadedRoleRef.
            if (loadedRoleRef.current && loadedRoleRef.current !== data.event.role) loadPhotos(true);
          }
        }
      });
      return () => {
        clearTimeout(saveTimer);
        // Another screen of the app opened over Event: the away time starts.
        eventFocusedRef.current = false;
        if (awaySinceRef.current === null) awaySinceRef.current = Date.now();
      };
    }, [])
  );

  // Only while the event screen is in front (2026-11-01): it stays alive under
  // Manage Guests / Recycle bin / My Photos now, and an always-on rule closed
  // the app from those. On the event screen itself it still closes the app
  // (the user: "always close the app as now").
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (backTopRef.current()) return true;
      if (isAlertVisible) return true;
      if (backDuringDownload()) return true; // downloading: ask first (lib/downloadBack.ts)
      // Point 41: Back on the Find My Photos check = its Cancel.
      if (fmpChecking) { fmpCheckRef.current++; setFmpChecking(false); return true; }
      // The "failed to upload" box is a panel, not a pop-up: Back closes it first
      // (2026-12-17, point 36; it used to close the app).
      if (failedViewerVisible) { setFailedViewerVisible(false); return true; }
      if (bgUploading) { askCancelUpload(); return true; }
      if (selectMode || deleteMode) {
        cancelSelectMode();
        return true;
      }
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, [selectMode, deleteMode, bgUploading, isAlertVisible, failedViewerVisible, fmpChecking]));

  // Light role check for the moments a promotion/demotion is likely to be
  // noticed: the app returning to the foreground and the bell being opened
  // (where "you've been made an Admin" appears). The screen-focus refresh
  // does the same check on its own. Uses the small check-admin route, not
  // the whole photo list. If the role differs from the one the current list
  // was loaded under, do the full reload; otherwise nothing visible happens.
  async function reloadIfRoleChanged() {
    const mobile = userMobileRef.current;
    if (!mobile || !loadedRoleRef.current) return;
    try {
      const res = await checkAdminStatus(slug, mobile) as { isAdmin?: boolean; role?: string; error?: string } | undefined;
      // An answer carrying an error (the server's "try again", a crash page) is "could
      // not check" — never "you are a guest now" (2026-12-18, the independent review).
      if (!res || res.error) return;
      const role = res.isAdmin ? res.role : 'user';
      if (role && role !== loadedRoleRef.current) loadPhotos(true);
    } catch { /* offline — the next refresh will catch it */ }
  }

  // `quiet` (the simple refresh, 2026-12-02): if the list can't be read, the
  // photos already shown stay and NO error pop-up appears.
  // ⭐ Cancel on the photo area's wait (2026-12-19, the user: "Yes"). A list already read before this reload (a
  // pull down, after an upload; also an empty event) → it comes back and the late answer is ignored. Nothing
  // read yet, or the list is from before a delete (it would show deleted photos again) → leaves the event, as ←.
  const loadRunRef = useRef(0);
  const cancelledUpToRef = useRef(0);
  const listBeforeDeleteRef = useRef(false);
  function cancelLoading() {
    if (listArrivedRef.current && !listBeforeDeleteRef.current) {
      cancelledUpToRef.current = loadRunRef.current;
      reloadPendingRef.current = false;
      setRefreshing(false);
      setLoading(false);
      return;
    }
    if (bgUploading) { askCancelUpload(); return; }
    clearLastEvent();
    router.canGoBack() ? router.back() : router.replace('/(auth)/home');
  }
  async function loadPhotos(skipSave = false, quiet = false) {
    const run = ++loadRunRef.current;
    const cancelled = () => run <= cancelledUpToRef.current;
    setLoading(true);
    // The header stays on screen now (2026-12-18), so go back to the top here — not during
    // a pull down (already at the top; on iPhone it would hide the pull spinner).
    if (scrollOffsetRef.current > 0) { try { flatListRef.current?.scrollToOffset({ offset: 0, animated: false }); } catch { /* not drawn yet */ } }
    // ⭐ Every reload starts the list again at the top (the loading circle
    // replaces it), so the scroll position drag-to-select reads must be 0 too
    // (2026-12-01 "Yes to all", as exitSelectMode does). Without it a drag
    // straight after a reload could tick photos further down.
    scrollOffsetRef.current = 0;
    reloadPendingRef.current = true; // G2 #12
    // The floating section heading and the "scroll to top" button belong to the
    // old place in the list: back to the top, they go (the review, 2026-12-02).
    setShowScrollTop(false);
    setStickySection(null);
    stickySectionRef.current = null;
    // (The first time, opening the screen already reads the marks.)
    if (listLoadedRef.current) void reloadReportMarks();
    listLoadedRef.current = true;
    // `quiet`: the New marks, the upload line and 'last visited' change only
    // once the list has really arrived — a refresh that fails offline must not
    // lose photos' New marks (the review, 2026-12-02).
    const clearMarks = () => {
      setUploadSummary(null);
      setNewlyUploadedIds(new Set());
      setNewPhotoIds(new Set());
    };
    if (!quiet) clearMarks();
    const visitedAt = new Date().toISOString();
    const lastVisitedAt = await getLastVisitedAt(slug);
    if (!skipSave && !quiet) await saveLastVisitedAt(slug, visitedAt);
    async function attempt() {
      perfView.open('ev'); // ⏱ PERF
      const data = await getEventPhotos(slug, params.adminPhone || undefined, userMobileRef.current ?? undefined, QUICK_WAIT_MS);
      if (cancelled()) return;
      perfView.listLoaded(); // ⏱ PERF
      // A crash page / no usable answer: the same as no connection — try once more,
      // then the usual message (point 47 keeps today's retry for it).
      if (data.noAnswer) throw new Error('no usable answer');
      // Point 49 (b) (2026-12-18, the user: "Yes to all"): the quiet 3-minute refresh
      // hides only the TEMPORARY "Please try again in a moment." — the photos stay;
      // every other server message (a refusal) still shows. Normal reloads unchanged.
      if (data.error && quiet && data.error === TRY_AGAIN_SOON) { reloadPendingRef.current = false; setListFailed(shownCountRef.current === 0); setLoading(false); return; }
      if (data.error) { reloadPendingRef.current = false; setListFailed(shownCountRef.current === 0); setLoading(false); showAlert('Error', data.error); return; }
      setListFailed(false);
      if (quiet) {
        clearMarks();
        if (!skipSave) await saveLastVisitedAt(slug, visitedAt);
      }
      const main: Photo[] = data.photos ?? [];
      const other: Photo[] = data.otherPhotos ?? [];
      setPhotos(main);
      setOtherPhotos(other);
      if (lastVisitedAt) {
        const newMain = main.filter(p => p.uploaded_at && p.uploaded_at > lastVisitedAt);
        const newOther = other.filter(p => p.uploaded_at && p.uploaded_at > lastVisitedAt);
        setNewMainCount(newMain.length);
        setNewOtherCount(newOther.length);
        setNewPhotoIds(new Set([...newMain.map(p => p.id), ...newOther.map(p => p.id)]));
      } else {
        setNewMainCount(0);
        setNewOtherCount(0);
        setNewPhotoIds(new Set());
      }
      if (data.event) {
        if (typeof data.event.view_only === 'boolean') setViewOnly(data.event.view_only);
        if (typeof data.event.allow_guest_delete === 'boolean') setAllowGuestDelete(data.event.allow_guest_delete);
        if (data.event.expires_at) setExpiresAt(data.event.expires_at);
        if (typeof data.event.ownerPhone === 'string' && data.event.ownerPhone) setOwnerPhone(data.event.ownerPhone); // G2 #3
        if (typeof data.event.join_code === 'string' && data.event.join_code) setJoinCode(data.event.join_code); // G2 #3
        if (userMobileRef.current && data.event.isBlocked === true) {
          setLoading(false);
          leaveBecauseRemoved();
          return;
        }
        if (data.event.role && userMobileRef.current) {
          setUserRole(data.event.role);
          loadedRoleRef.current = data.event.role;
        }
        if (Array.isArray(data.event.coadminPhones)) setCoadminPhones(new Set(data.event.coadminPhones));
        if (typeof data.event.find_my_photos_enabled === 'boolean') setFindMyPhotosEnabled(data.event.find_my_photos_enabled);
        setPhotographersPhotos(data.event.photographers_photos === true);
        setPhotoVisibility(typeof data.event.photo_visibility === 'string' ? data.event.photo_visibility : 'all');
        setEventPhotoCount(typeof data.event.photo_count === 'number' ? data.event.photo_count : null);
        setMyPhotoCount(typeof data.event.my_photo_count === 'number' ? data.event.my_photo_count : null);
        // Remember the header details for the next opening (2026-12-18).
        void saveEventHeaderMemo(slug, {
          main: main.length, other: other.length,
          fmp: data.event.find_my_photos_enabled === true,
          pp: data.event.photographers_photos === true,
          vis: typeof data.event.photo_visibility === 'string' ? data.event.photo_visibility : 'all',
          evCount: typeof data.event.photo_count === 'number' ? data.event.photo_count : null,
          myCount: typeof data.event.my_photo_count === 'number' ? data.event.my_photo_count : null,
        });
      }
      listArrivedRef.current = true;
      listBeforeDeleteRef.current = false;
      setMemoCounts(null); // the real counts from now on
      setLoading(false);
      // Drop addresses made for an older version of a photo (replaced by a
      // better copy), then ask for the first screens straight away; the grid
      // asks for the rest as it scrolls.
      syncUrls([...main, ...other]);
      requestUrls([...main, ...other].slice(0, 60).map(p => p.id));
    }
    const startedAt = Date.now();
    try {
      await attempt();
    } catch (e) {
      console.warn('[loadPhotos] first attempt failed:', e);
      if (cancelled()) return;
      try {
        // The whole 10 s ran out: say so now, not after another 10 (2026-12-19). A quick failure is tried once more.
        if (Date.now() - startedAt >= QUICK_WAIT_MS - 500) throw e;
        await attempt();
      } catch (e2) {
        console.warn('[loadPhotos] second attempt failed:', e2);
        if (cancelled()) return;
        // The simple refresh: no connection → the photos shown stay, no pop-up.
        // (A message from the server — removed, expired — still shows, above.)
        reloadPendingRef.current = false; // G2 #12: the list did not change
        setListFailed(shownCountRef.current === 0);
        // One message, not two (2026-12-18, the user: "Yes to all"): with no photos on screen
        // the gallery itself says "Couldn't load photos" + Try again — no pop-up as well.
        if (!quiet && shownCountRef.current > 0) showAlert('Error', 'Could not load photos. Check your connection.');
        setLoading(false);
      }
    }
  }

  // lightboxPhotos is declared after listData useMemo (below) so orderedMain/orderedOther are in scope

  // The lightbox's loading flag (it hides the ‹ › arrows while a photo loads)
  // is now set by the shared viewer's onLoadingChange.

  function navigateLightbox(delta: number) {
    setLightboxIndex(prev => {
      const next = prev + delta;
      if (next < 0 || next >= lightboxPhotos.length) return prev;
      return next;
    });
  }

  function toggleSelect(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  // ⭐ ONE HEIGHT RULE (2026-12-08, the user: "check for all screens so we do not have to
  // do this change again"): EVERY sum of list heights on this screen goes through
  // estimatedHeight — a piece not drawn yet is never 0. The memory audit fails if a
  // sum here reads the measured heights any other way (reference_memory_forensics.py).
  // A piece not drawn yet: a photo row is one photo row; the select bar (which takes
  // the Delete / Download row's place) is the height of the pinned bar or of that row
  // — it was this bar, never drawn when Download Photos was tapped on the PINNED row
  // while scrolled down, counted as 0, that picked the photo one row too low (test 2,
  // 2026-12-08); anything else is the height of one of its kind already measured.
  function estimatedHeight(item: ListItem, measured: Record<string, number>): number {
    const h = accumulatedHeights.current[item.key];
    if (h !== undefined) return h;
    if (item.type === 'photo_row') return THUMB_SIZE + GAP;
    if (item.type === 'select_bar' || item.type === 'select_photos_btn') {
      if (selectBarHeightRef.current > 0) return selectBarHeightRef.current;
      const other = measured[item.type === 'select_bar' ? 'select_photos_btn' : 'select_bar'];
      if (other !== undefined) return other;
      return 56;
    }
    if (measured[item.type] !== undefined) return measured[item.type];
    return item.type === 'date_header' ? 40 : 64;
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
    const list = flatListRef.current as unknown as {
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

  const onDragStart = useCallback((absX: number, absY: number) => {
    if (!selectionActiveRef.current) return;
    committedSelectionRef.current = new Set(selected);
    const index = getPhotoIndexAtPosition(absX, absY);
    if (index === null) return;
    const anchorId = getPhotoIdAtFlatIndex(index);
    // A drag that flows straight out of the long press keeps selecting. Without
    // this it would deselect, because that long press just selected the photo
    // under the finger — holding and dragging in one motion wiped the selection.
    const mode = pressOpenedSelectRef.current
      ? 'select'
      : anchorId && committedSelectionRef.current.has(anchorId) ? 'deselect' : 'select';
    dragAnchorIndexRef.current = index;
    lastDragIndexRef.current = index;
    dragModeRef.current = mode;
    applyDragRange(index, index, mode);
    lastFingerRef.current = { x: absX, y: absY };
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
      // Same rule as onDragStart: a drag flowing out of the long press selects.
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

  const dragGesture = useMemo(() => Gesture.Pan()
    // Always enabled. Gesture handlers are chosen when the finger lands, so
    // enabling this only in select mode left the finger that opened select mode
    // (by long press) without a drag handler — holding and dragging in one
    // motion could never select. It stays inert outside select mode because
    // onDragStart / onDragUpdate do nothing without a long-press anchor, and
    // exitSelectMode clears that anchor.
    .enabled(true)
    .activeOffsetX([-8, 8])
    .onStart((e) => { 'worklet'; runOnJS(onDragStart)(e.absoluteX, e.absoluteY); })
    .onUpdate((e) => { 'worklet'; runOnJS(onDragUpdate)(e.absoluteX, e.absoluteY); })
    .onFinalize(() => { 'worklet'; runOnJS(onDragEnd)(); })
  , [selectMode, deleteMode, onDragStart, onDragUpdate, onDragEnd]);

  // ⭐ 2026-12-08 ([event-scroll-change] point 5, the user's "Yes"): scroll
  // while dragging — the ONE shared piece, lib/dragAutoScroll.ts. Started by the
  // drag handlers above, stopped when the drag ends; no gesture setting changes.
  // ⭐ 2026-12-09 TRIAL ([drag-scroll-smooth], the user: "Yes" — Event screen only):
  // the steps are taken on the phone's UI thread (lib/useUiDragAutoScroll.tsx), so
  // a busy JavaScript thread no longer holds them back. The same edge zone and
  // speeds; the photo under the finger is re-checked from handleScroll below.
  // [Was: createDragAutoScroll (lib/dragAutoScroll.ts) stepping from the
  // JavaScript thread. Since the same day all four photo screens use the shared UI-thread one.]
  const uiAutoScroll = useUiDragAutoScroll({
    getArea: () => {
      const l = flatListLayoutRef.current;
      if (!l.h) return null;
      return { top: l.y + (selectBarStickyRef.current ? selectBarHeightRef.current : 0), bottom: l.y + l.h };
    },
    getMaxOffset: () => contentHeightRef.current - flatListLayoutRef.current.h,
  });
  const autoScrollRef = useRef(uiAutoScroll);
  autoScrollRef.current = uiAutoScroll;
  useEffect(() => () => { autoScrollRef.current?.stop(); }, []);
  // Review fix 4 (2026-12-08): leaving select mode stops any scrolling at once,
  // even if a finger is still held at the edge.
  useEffect(() => { if (!selectMode && !deleteMode) autoScrollRef.current?.stop(); }, [selectMode, deleteMode]);

  function selectGroup(items: Photo[], on: boolean) {
    setSelected(prev => {
      const next = new Set(prev);
      items.forEach(p => on ? next.add(p.id) : next.delete(p.id));
      return next;
    });
  }

  function setAnchorForPhoto(photoId: string) {
    // Find flat index of this photo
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

  const handleThumbPress = useCallback((photoId: string, index: number, section: 'main' | 'other') => {
    if (selectMode || deleteMode) {
      if (!longPressAnchorRef.current) setAnchorForPhoto(photoId);
      toggleSelect(photoId);
    } else {
      setLightboxIndex(index);
      setLightboxSection(section);
      setLightboxVisible(true);
    }
  }, [selectMode, deleteMode]);

  // Keeps the drag handlers' "is a selection in progress?" ref in step, however
  // select mode was entered — long press, Download Photos or Delete Photos.
  useEffect(() => {
    selectionActiveRef.current = selectMode || deleteMode;
  }, [selectMode, deleteMode]);

  const handleThumbLongPress = useCallback((photoId: string) => {
    if (!selectMode && !deleteMode) {
      pressOpenedSelectRef.current = true;
      // Fix C (2026-12-08): a long press that flows straight into a drag must start
      // from THIS photo, never from an older saved selection — so the drag handlers
      // know at once that selecting has started and what is selected.
      selectionActiveRef.current = true;
      committedSelectionRef.current = new Set([photoId]);
      setSelectMode(true);
      setDeleteMode(false);
      setAnchorForPhoto(photoId);
      toggleSelect(photoId);
      // ⛔ FLOAT THE BAR ONLY IF THE PAGE IS SCROLLED PAST ITS PLACE — the same
      // rule as handleScroll. Until 2026-10-31 this floated it whenever the
      // page was scrolled AT ALL (`> 0`, a FlashList workaround from 60139aa),
      // so a slightly scrolled page put the bar at the top and left a gap
      // where it belongs (the user's screenshots). updateSectionPositions
      // re-checks once the bar has its real size.
      syncSelectBarSticky();
    }
  }, [selectMode, deleteMode]);

  // The ONE rule for "should the select bar float at the top?": the page is
  // scrolled past the bar's own place in the list.
  function syncSelectBarSticky() {
    const next = selectBarYRef.current !== null && scrollOffsetRef.current >= selectBarYRef.current;
    if (selectBarStickyRef.current !== next) {
      selectBarStickyRef.current = next;
      setSelectBarSticky(next);
    }
  }

  // ⭐ CANCEL: REFRESH ONLY IF PHOTOS CHANGED (2026-12-08). The user's reason for the
  // refresh: "photos might be uploaded or deleted between the select mode" → "Yes for
  // all 3 screens including the Event screen". Cancel leaves select mode and stays in
  // place, then quietly asks the server for the list: a photo added or removed → the
  // NORMAL refresh (back to the top — the decided design, project_event_refresh.md);
  // nothing changed → nothing moves. Never while selecting again / the full-screen
  // photo is open (the next refresh catches up). No connection → nothing happens.
  // ⭐ 2026-12-09 (stage 2, the user: "Yes for all 5" / "Yes for all 3"): the same
  // quiet check now also runs after a download (JPG, ZIP, emailed ZIP) and when My
  // Uploads is turned off; Cancel, a download and the back button keep My Uploads on.
  // ⭐ DELETE MODE STARTS AND ENDS AT THE TOP (2026-12-09, [mode-switch-blank], the user:
  // "Yes for both"). Delete mode shows a different, shorter list; changing the list
  // while scrolled far down left the iPhone blank (no finger scroll, only ↑ Top) and
  // froze the Samsung. So the list is drawn FRESH at the top in the same step as the
  // mode change (freshListAtTop + the list's key) — no in-between screen. [The first
  // fix (top, then the mode 0.1 s later) left a gap the user could press into.]
  // Download mode keeps its place.
  // ⭐ ONE STEP, NO GAP (2026-12-09, [mode-switch-blank], the user: "Yes"): switching
  // delete mode or My Uploads draws the photo list FRESH (its key below), already at
  // the top with the new photos — no in-between screen to press, and the list
  // library has no old place to keep (that is what left the iPhone blank and froze
  // the Samsung). [Replaced the two-step "top, then switch 0.1 s later".]
  // The pinned bar / heading and ↑ Top belong to the old place: reset here.
  function freshListAtTop() {
    // Stop listening to the OLD list at once (measured 2026-12-09: its last scroll report
    // arrives at 0 ms, before the redraw, and put the far-down place back) — the
    // fresh list's key is set at the redraw.
    listKeyRef.current = '';
    scrollOffsetRef.current = 0;
    selectBarStickyRef.current = false;
    setSelectBarSticky(false);
    stickySectionRef.current = null;
    setStickySection(null);
    mainHeaderY.current = null;
    otherHeaderY.current = null;
    selectBarYRef.current = null;
    setShowScrollTop(false);
  }
  async function cancelSelectMode() {
    tripLine({ kind: 'button', op: 'select-cancel', scr: 'event' }); // ⏱ TRIP LOG
    const shown = shownIds();
    if (deleteMode) freshListAtTop(); // leaving delete mode: a fresh list at the top
    exitSelectMode(true, true);
    await refreshIfChanged(shown);
  }
  function leaveAfterDownload() {
    const shown = shownIds();
    exitSelectMode(true, true);
    void refreshIfChanged(shown, true);
  }
  // waitIfBusy: after a download the result box is on screen when the answer
  // arrives — the refresh then waits for it to close (review, 2026-12-09).
  async function refreshIfChanged(shown: Set<string>, waitIfBusy = false) {
    try {
      const data = await getEventPhotos(slug, params.adminPhone || undefined, userMobileRef.current ?? undefined);
      if (!data || data.error) return;
      const now: string[] = [...(data.photos ?? []), ...(data.otherPhotos ?? [])].map((p: { id: string }) => p.id);
      const changed = data.event?.isBlocked === true || now.length !== shown.size || now.some(id => !shown.has(id));
      if (!changed) return;
      if (refreshBlockedRef.current || preparingUploadRef.current) {
        if (waitIfBusy) pendingRefreshRef.current = true;
        return;
      }
      flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
      scrollOffsetRef.current = 0;
      loadPhotos();
    } catch { /* no connection: stay as it is */ }
  }

  // keepMyUploads: Cancel, a download and the back button keep My Uploads on; pull-to-
  // refresh and a delete still turn it off (the user, 2026-12-09: "2. No, it should turn off").
  function exitSelectMode(skipLoad = false, keepMyUploads = false) {
    setSelectMode(false);
    setDeleteMode(false);
    setSelected(new Set());
    committedSelectionRef.current = new Set(); // fix C: no old selection carried over
    selectBarStickyRef.current = false;
    setSelectBarSticky(false);
    if (!keepMyUploads) setMyUploadsFilter(false);
    setStickySection(null);
    stickySectionRef.current = null;
    mainHeaderY.current = null;
    otherHeaderY.current = null;
    selectBarYRef.current = null;
    longPressAnchorRef.current = null;
    if (!skipLoad) {
      flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
      scrollOffsetRef.current = 0;
      setTimeout(() => loadPhotos(), 100);
    }
  }

  function updateSectionPositions() {
    // Fix B (2026-12-08): start empty, so a heading or bar no longer in the list
    // (e.g. the Other Photos Gallery gone) cannot be pinned from an old position.
    mainHeaderY.current = null;
    otherHeaderY.current = null;
    selectBarYRef.current = null;
    // Where the list itself has drawn each item (listPositions, 2026-12-08).
    const items = listDataRef.current;
    const pos = listPositions(items);
    for (let i = 0; i < pos.length; i++) {
      const item = items[i];
      const y = pos[i].y;
      // The select bar takes the Delete / Download row's place, so before the
      // bar exists (the moment of a long press) that row's place is its place.
      if (item.type === 'select_bar' || item.type === 'select_photos_btn') selectBarYRef.current = y;
      if (item.type === 'section_header') {
        if (item.section === 'main') mainHeaderY.current = y;
        else otherHeaderY.current = y;
      }
    }
    // Positions changed (e.g. the bar just appeared): re-check, so the bar is
    // right before the first scroll too.
    syncSelectBarSticky();
    // Review fix 3 (2026-12-08): and the pinned gallery heading — after a Delete or
    // a pull-to-refresh it came back only once the list was moved.
    syncStickySection();
  }

  function syncStickySection() {
    // ⭐ 2026-12-08 ([event-scroll-change] point 1): with the Delete / Download
    // row pinned on top, a heading counts as reached at the row's lower edge.
    const top = scrollOffsetRef.current + (selectBarStickyRef.current ? selectBarHeightRef.current : 0);
    let next: 'main' | 'other' | null = null;
    if (otherHeaderY.current !== null && top >= otherHeaderY.current) next = 'other';
    else if (mainHeaderY.current !== null && top >= mainHeaderY.current) next = 'main';
    if (stickySectionRef.current !== next) {
      stickySectionRef.current = next;
      setStickySection(next);
    }
  }

  const handleScroll = useCallback((e: any) => {
    scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
    // 2026-12-09 trial: while the UI thread scrolls under a still finger, tick
    // what is under it now (skipped while it is still the same photo).
    if (autoScrollRef.current.isActive()) {
      const f = lastFingerRef.current;
      if (f) onDragUpdate(f.x, f.y); // as before: also when the drag started on a heading (review 2026-12-09)
    }
    const y = e.nativeEvent.contentOffset.y;
    setShowScrollTop(y > 300);

    syncSelectBarSticky();
    syncStickySection();
  }, [selectMode, deleteMode]);
  handleScrollNowRef.current = handleScroll;

  async function handleUpload(
    source: 'camera' | 'gallery',
    retryAssets?: ImagePicker.ImagePickerAsset[],
    refusedBefore: UploadFileResult[] = [], // a Retry only: refused in the earlier try
    retryNotifId: string | null = null, // a Retry from the bell only: its entry
  ) {
    let assets: ImagePicker.ImagePickerAsset[];

    if (retryAssets) {
      assets = retryAssets;
    } else {
      if (!beginUploadPrep()) return;
      const pickResult = await (async () => {
        try {
          return source === 'camera'
            ? await ImagePicker.launchCameraAsync({ quality: 1 })
            : await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ImagePicker.MediaTypeOptions.Images,
                allowsMultipleSelection: true,
                selectionLimit: UPLOAD_BATCH_LIMIT,
                quality: 1,
              });
        } finally { endUploadPrep(); }
      })();

      if (pickResult.canceled || !pickResult.assets?.length) return;
      assets = pickResult.assets;
      if (source === 'gallery' && assets.length === UPLOAD_BATCH_LIMIT) {
        // The limit is said INSIDE "Start upload?" below (2026-12-17, the user:
        // "Yes to all" — B2 point 14): the app shows one pop-up at a time, so a
        // separate "limit reached" pop-up was replaced at once and never read.
      }

      const shouldUpload = await new Promise<boolean>(resolve =>
        showAlert(
          'Start upload?',
          source === 'gallery' && assets.length === UPLOAD_BATCH_LIMIT
            ? `Uploading ${assets.length} photos — the most you can pick at once. Upload these first, then upload more if needed. Keep the app open while uploading.`
            : `Uploading ${assets.length} photo${assets.length !== 1 ? 's' : ''}. Keep the app open while uploading.`,
          [
            { text: 'Start Upload', onPress: () => resolve(true) },
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          ]
        )
      );
      if (!shouldUpload) return;
    }

    if (bgUploading) {
      showAlert('Upload in progress', 'A background upload is already running. Please wait for it to complete.');
      return;
    }

    _uiTimerStart = Date.now(); _uiTimerFirst = 0; _uiTimerLookup = 0; _uiTimerList = 0; // ⏱ timer only
    bgUploadCancelledRef.current = false;
    _bgCancelled = false;
    setBgCancelRequested(false);
    setBgUploading(true);
    setBgUploadProgress({ current: 0, total: assets.length });
    setNewlyUploadedIds(new Set());
    setUploadSummary(null);

    // Pre-fetch the local URI AND the real filename in ONE call per photo.
    //
    // ⛔ THE FILENAME MUST COME FROM HERE, not from the picker's own fileName.
    // Device-proved 2026-10-16: on Android the picker reported "108825.jpg" —
    // a MediaStore ID, not a filename — while Upload by Date correctly saw
    // "20261013_0056_9c09c0.jpg". Two different names for one photo, which is
    // why each path only ever recognised its own uploads.
    // This same getAssetInfoAsync call already works on that device (it is what
    // makes uploads keep their EXIF), and its response carries `filename`.
    // Taking both from one call removes the id-matching that kept failing.
    const resolved = await Promise.all(assets.map(async (asset) => {
      let uri = asset.uri;
      let filename: string | undefined;
      let modifiedAt: number | null = null;   // the phone's "last changed" time (2026-10-29)
      let phoneAt: number | null = null;      // the phone's own date for the photo (2026-11-08)
      if (asset.assetId) {
        try {
          const info = await MediaLibrary.getAssetInfoAsync(asset.assetId);
          if (info?.filename) filename = info.filename;
          modifiedAt = asTime(info?.modificationTime);
          phoneAt = phoneDateOf(info);
          // iOS: only file:// is usable — ph:// cannot be read by FileSystem,
          // and the file:// localUri is the original and preserves EXIF.
          // Android: any localUri it returns is fine.
          if (info?.localUri && (Platform.OS === 'android' || info.localUri.startsWith('file://'))) {
            uri = info.localUri;
          }
        } catch {}
      }
      // ===== ANDROID ONLY — second route to the real filename =====
      // Device-proved 2026-10-16: on Android's modern photo picker `assetId` is
      // not populated, so the block above never runs and the name falls through
      // to the picker's own fileName — which is the MediaStore ID, e.g.
      // "108825.jpg". TWO earlier fixes failed for exactly this reason; both
      // silently assumed assetId was there.
      //
      // So instead of asking the picker for an identifier it will not give us,
      // read the one already sitting in that filename: on Android a
      // MediaLibrary asset id IS the MediaStore _ID, so "108825.jpg" can be
      // looked up directly as "108825".
      //
      // ⛔ iOS NEVER ENTERS THIS BLOCK. iOS is confirmed working — its
      // assetId is present, the block above resolves IMG_xxxx.JPG, and both
      // upload paths already recognise each other. Do not ungate this.
      // Runs when the name is MISSING **or** is itself numeric: if assetId is
      // present but still resolves to "108825.jpg", a `!filename` test would
      // see a name, skip this block, and the fix would silently do nothing.
      if (Platform.OS === 'android' && (!filename || /^\d+\.[A-Za-z0-9]+$/.test(filename))) {
        const numericId = /^(\d+)\.[A-Za-z0-9]+$/.exec(asset.fileName ?? '')?.[1];
        if (numericId) {
          try {
            const info = await MediaLibrary.getAssetInfoAsync(numericId);
            // A photo genuinely NAMED "12345.jpg" would collide with whatever
            // MediaStore id 12345 happens to be, and labelling photo A with
            // photo B's name could make the pre-check skip a photo the user
            // actually wanted uploaded — worse than the bug being fixed.
            // So the match is confirmed against the dimensions before it is
            // trusted. Compared as min/max so a rotated asset, where
            // MediaStore reports width and height the other way round, is not
            // rejected for no reason.
            const sameShape = !!info
              && Math.min(info.width, info.height) === Math.min(asset.width, asset.height)
              && Math.max(info.width, info.height) === Math.max(asset.width, asset.height);
            // Fails CLOSED: anything unconvincing leaves `filename` unset and
            // the old behaviour stands. A wrong skip is silent; a duplicate
            // check is merely slow.
            if (sameShape && info.filename && !/^\d+\.[A-Za-z0-9]+$/.test(info.filename)) {
              filename = info.filename;
              modifiedAt = asTime(info.modificationTime);
              phoneAt = phoneDateOf(info);
            }
          } catch {}
        }
      }
      // ⚠ The URI is deliberately NOT taken from that lookup. The picker's
      // cache copy is already known-good and keeps its EXIF on Android, so
      // swapping it in would buy nothing and risk uploading the wrong photo.

      return { uri, filename, modifiedAt, phoneAt };
    }));
    _uiTimerLookup = (Date.now() - _uiTimerStart) / 1000; // ⏱ timer only
    const localUris = resolved.map(r => r.uri);

    if (bgUploadCancelledRef.current) {
      setBgUploading(false);
      setBgUploadProgress({ current: 0, total: 0 });
      setBgCancelRequested(false);
      return;
    }

    // Filenames come from the SAME getAssetInfoAsync call as the URIs above —
    // see the note there for why. The picker's own fileName is only a last
    // resort, and on Android it is the thing that was wrong: it reports a
    // MediaStore ID like "108825.jpg" rather than the real name.
    //
    // ⛔ This replaced a block that paged through getAssetsAsync trying to match
    // assetId and uri tails against MediaLibrary. It never matched on Android,
    // fell through to the picker's name every time, and was the whole cause of
    // "a photo is only recognised by the path that uploaded it". Do not bring
    // it back — one call that already works beats matching identifiers.
    // `let`, not const: the already-uploaded filter below rebuilds this array
    // in step with `assets` and `localUris`.
    let resolvedFilenames: string[] = assets.map((a, i) =>
      resolved[i]?.filename ?? a.fileName ?? `photo_${Date.now()}.jpg`
    );
    // ⛔ FOURTH index-aligned array (2026-10-29): rebuilt below together with
    // assets, localUris and resolvedFilenames — never on its own.
    let resolvedTimes: (number | null)[] = resolved.map(r => r?.modifiedAt ?? null);
    // ⛔ FIFTH index-aligned array (2026-11-08): the phone's own date — rebuilt
    // together with the four above, never on its own.
    let resolvedPhoneDates: (number | null)[] = resolved.map(r => r?.phoneAt ?? null);

    // Skip photos this user has already uploaded to this event, the same way
    // Upload by Date does. Without this, re-picking a photo from the gallery
    // uploaded it again and let backend duplicate detection catch it — slow,
    // and it burns the user's data to reach the same answer. Added 2026-10-15.
    //
    // Names are normalised on both sides because the server rewrites every
    // photo's extension to .jpg when storing it, so a device's IMG_1234.HEIC
    // is held as IMG_1234.jpg and a raw comparison never matches.
    // Only this user's own photos count: the same filename from someone else is
    // a different photo and must still go through backend pHash detection.
    let pickerPreSkipped = 0;
    const tList = Date.now(); // ⏱ timer only
    try {
      const existingRes = await getEventPhotos(slug);
      if (!existingRes.error) {
        // NAME + "last changed" time since 2026-10-29 — see isAlreadyUploaded().
        const mine = indexMyUploads([...(existingRes.photos ?? []), ...(existingRes.otherPhotos ?? [])], userMobile);
        if (mine.size > 0) {
          const keep = resolvedFilenames.map((f, i) => !isAlreadyUploaded(mine, f, resolvedTimes[i]));
          pickerPreSkipped = keep.filter(k => !k).length;
          if (pickerPreSkipped > 0) {
            // Rebuild all three index-aligned arrays together. localUris holds
            // the iOS cache copies the upload depends on, so they must stay in
            // step with assets and resolvedFilenames.
            const keptUris = localUris.filter((_, i) => keep[i]);
            assets = assets.filter((_, i) => keep[i]);
            resolvedFilenames = resolvedFilenames.filter((_, i) => keep[i]);
            resolvedTimes = resolvedTimes.filter((_, i) => keep[i]);
            resolvedPhoneDates = resolvedPhoneDates.filter((_, i) => keep[i]);
            localUris.length = 0;
            localUris.push(...keptUris);
          }
        }
      }
    } catch {}
    // ⏱ TRIP LOG 2026-12-14 (the user: "Yes"): a Retry from the bell that finds
    // photos marked "failed" already in the event — the send had worked and only
    // the answer was lost. Counts how often a "failed" was not real.
    if (retryNotifId && pickerPreSkipped > 0) tripLine({ kind: 'upload', op: 'retry-already-there', scr: 'event', n: { n: pickerPreSkipped, asked: pickerPreSkipped + assets.length } });
    _uiTimerList = (Date.now() - tList) / 1000; // ⏱ timer only

    if (assets.length === 0) {
      setBgUploading(false);
      setBgUploadProgress({ current: 0, total: 0 });
      setBgCancelRequested(false);
      if (retryNotifId) { // nothing is left to retry in that entry
        await mergeUploadNotification(slug, retryNotifId, {
          photosAdded: 0, duplicatesSkipped: 0, upgradesFound: 0, failedCount: 0, duplicateData: [], failedData: [], removedData: [],
          preSkipped: pickerPreSkipped,
        }, []);
        await refreshNotifications();
      }
      showAlert(
        'Already uploaded',
        `All ${pickerPreSkipped} photo${pickerPreSkipped > 1 ? 's' : ''} you selected ${pickerPreSkipped > 1 ? 'are' : 'is'} already in this event.`
      );
      return;
    }

    // ⭐ 2026-11-02 (the user's yes): ask for every storage address at once but
    // do NOT wait for all of them — each photo waits only for its own, so the
    // first upload starts ~3 s sooner. Each promise catches its own error.
    const presignedUrls = assets.map(async (asset, i) => {
      const filename = resolvedFilenames[i];
      try { return await getUploadUrl(slug, filename, getMimeType(localUris[i]), userMobile ?? params.adminPhone ?? undefined); }
      catch { return { error: true as const }; }
    });

    if (bgUploadCancelledRef.current) {
      setBgUploading(false);
      setBgUploadProgress({ current: 0, total: 0 });
      setBgCancelRequested(false);
      return;
    }

    const CONCURRENCY = 4;
    const results: (UploadFileResult | null)[] = new Array(assets.length).fill(null);
    let completedCount = 0;
    // ⏱ TEMPORARY upload timer (2026-11-02)
    const timingRun = Math.random().toString(36).slice(2, 8);
    const timingRunStart = Date.now();

    async function uploadOne(asset: ImagePicker.ImagePickerAsset, index: number) {
      const tStart = Date.now(); let tUrl: number | null = null; let tCopy: number | null = null; let tPut: number | null = null; let tSave: number | null = null; let iosErr: string | null = null; // ⏱ iosErr: timer only
      const filename = resolvedFilenames[index];
      const uploadUri = localUris[index];
      const contentType = getMimeType(uploadUri);
      const urlResult = await presignedUrls[index];
      tUrl = Date.now(); if (!_uiTimerFirst) _uiTimerFirst = tUrl; // ⏱ timer only
      let result: UploadFileResult;

      if (bgUploadCancelledRef.current) {
        result = { status: 'cancelled', section: null, uri: asset.uri, filename };
      } else {
        try {
          if (urlResult.error) {
            result = { status: 'failed', section: null, uri: asset.uri, filename };
          } else {
            const { uploadUrl, stagingKey } = urlResult;
            let uploadOk = false;
            if (Platform.OS === 'ios') {
              // Background NSURLSession can't read Photos library paths — copy to app cache first
              const cacheUri = `${FileSystem.cacheDirectory}mif_upload_${Date.now()}_${filename}`;
              try {
                await FileSystem.copyAsync({ from: uploadUri, to: cacheUri });
                tCopy = Date.now(); // ⏱ timer only
                // ⭐ 2026-11-09 (the user's "Yes for both"): send the normal (foreground)
                // way while the app is open. The background way hands the photo to
                // iOS, which treats it as low priority even with the app on screen
                // (measured: same iPhone 1.9 vs 0.2 MB/s). App not open → background,
                // as before. A normal send that fails (e.g. the user left the app) is
                // sent ONCE more — the normal way if the app is open again. The cache
                // copy above and the delete below are unchanged (protected item 2).
                const sendIos = (open: boolean) => FileSystem.uploadAsync(uploadUrl, cacheUri, {
                  httpMethod: 'PUT',
                  uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
                  headers: { 'Content-Type': contentType },
                  sessionType: open ? FileSystem.FileSystemSessionType.FOREGROUND : FileSystem.FileSystemSessionType.BACKGROUND,
                });
                const openAtStart = AppState.currentState === 'active';
                // ⏱ timer only: why a send failed (short), sent with the timer line.
                const why = (e: any) => failWord(e); // ⏱ trip log 2026-12-14 (the user: "Yes"): the reason as a fixed word
                let iosResult: FileSystem.FileSystemUploadResult;
                try {
                  iosResult = await sendIos(openAtStart);
                } catch (e) {
                  iosErr = why(e); // ⏱ timer only
                  if (!openAtStart) throw e;
                  const openNow = AppState.currentState === 'active';
                  try {
                    iosResult = await sendIos(openNow);
                  } catch (e2) {
                    iosErr += ' / ' + why(e2); // ⏱ timer only
                    if (!openNow) throw e2;
                    // 2026-11-09 (the user's "1. Yes"): last try with the background
                    // way — it keeps retrying through a stalled connection (5G) until
                    // the photo gets through, as before 2026-11-09. No photo lost to a stall.
                    iosResult = await sendIos(false);
                  }
                }
                uploadOk = iosResult.status >= 200 && iosResult.status < 300;
                if (!uploadOk) iosErr = (iosErr ? iosErr + ' / ' : '') + 'HTTP ' + iosResult.status; // ⏱ timer only
              } catch {
                // upload failed, uploadOk stays false
              } finally {
                await FileSystem.deleteAsync(cacheUri, { idempotent: true });
              }
            } else {
              const upRes = await RNFetchBlob.fetch('PUT', uploadUrl,
                { 'Content-Type': contentType },
                RNFetchBlob.wrap(uploadUri),
              );
              uploadOk = upRes.respInfo.status >= 200 && upRes.respInfo.status < 300;
              if (!uploadOk) iosErr = 'HTTP ' + upRes.respInfo.status; // ⏱ trip log 2026-12-14 (the user: "Yes"): the reason as a fixed word
            }
            tPut = Date.now(); // ⏱ timer only
            if (!uploadOk) {
              result = { status: 'failed', section: null, uri: asset.uri, filename };
            } else {
              const proc = await processUpload(slug, stagingKey, filename, eventUserId ?? undefined, resolvedTimes[index], resolvedPhoneDates[index]);
              tSave = Date.now(); // ⏱ timer only
              if (proc.removed === true) { // before the error check: it carries an error text too
                result = { status: 'removed', section: null, uri: asset.uri, filename };
              } else if (proc.error) {
                result = { status: 'failed', section: null, uri: asset.uri, filename };
              } else if (proc.duplicate) {
                result = { status: 'duplicate', section: proc.inMainTimeline ? 'main' : 'other', existingPhotoId: proc.existingPhotoId, uri: asset.uri, filename };
              } else if (proc.upgraded) {
                result = { status: 'upgraded', section: proc.inMainTimeline ? 'main' : 'other', existingPhotoId: proc.existingPhotoId, newPhotoId: proc.photo?.id, uri: asset.uri, filename };
              } else {
                result = { status: 'success', section: proc.inMainTimeline ? 'main' : 'other', newPhotoId: proc.photo?.id, uri: asset.uri, filename };
              }
            }
          }
        } catch (e) {
          if (Platform.OS === 'android') iosErr = (iosErr ? iosErr + ' / ' : '') + failWord(e); // ⏱ trip log 2026-12-14 (the user: "Yes"): the reason as a fixed word (Android: a send that threw)
          result = { status: 'failed', section: null, uri: asset.uri, filename };
        }
      }

      results[index] = result;
      reportUploadTiming({ src: Platform.OS + '-pick', run: timingRun, i: index, kb: typeof asset.fileSize === 'number' ? Math.round(asset.fileSize / 1024) : null, startMs: tStart - timingRunStart, urlMs: tUrl ? tUrl - tStart : null, copyMs: tCopy ? tCopy - (tUrl ?? tStart) : null, putMs: tPut ? tPut - (tCopy ?? tUrl ?? tStart) : null, saveMs: tSave && tPut ? tSave - tPut : null, totalMs: Date.now() - tStart, status: result.status, err: iosErr }); // ⏱ timer only
      completedCount++;
      setBgUploadProgress({ current: completedCount, total: assets.length });
    }

    // Worker pool: always keep CONCURRENCY uploads in flight — no batch stall
    let nextIndex = 0;
    async function worker() {
      while (true) {
        if (bgUploadCancelledRef.current) break;
        const i = nextIndex++;
        if (i >= assets.length) break;
        await uploadOne(assets[i], i);
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));

    const finalResults = results.filter(Boolean) as UploadFileResult[];
    // What people see. The bell gets only finalResults: the earlier entry already
    // has the earlier ones, so each refused photo is counted once.
    const shownResults = [
      ...refusedBefore.filter(r => !finalResults.some(f => f.uri === r.uri && f.status !== 'cancelled')),
      ...finalResults,
    ];

    setBgUploading(false);
    setBgUploadProgress({ current: 0, total: 0 });
    setBgCancelRequested(false);
    await loadPhotos();
    const newIds = finalResults
      .filter(r => r.status === 'success' || r.status === 'upgraded')
      .map(r => r.newPhotoId)
      .filter(Boolean) as string[];
    setNewlyUploadedIds(new Set(newIds));
    // Photos skipped before uploading are not in finalResults, so they have to
    // be added to the summary by hand — otherwise picking 10 and uploading 6
    // looks like 4 silently vanished. Same wording Upload by Date uses.
    const withSkipped = (base: string) =>
      pickerPreSkipped > 0 ? `${base} · ${pickerPreSkipped} already uploaded` : base;
    const timerLabel = uiTimerLabel(finalResults.length, 'upload-pick', finalResults, pickerPreSkipped); // ⏱ timer only
    setUploadSummary(withSkipped(summarizeUploadResults(shownResults, pickerPreSkipped)) + timerLabel);

    const summary = withSkipped(summarizeUploadResults(shownResults, pickerPreSkipped)) + timerLabel;
    const dupsAndUpgrades = finalResults.filter(r => r.status === 'duplicate' || r.status === 'upgraded');
    const removed = shownResults.filter(r => r.status === 'removed');
    const failed = finalResults.filter(r => r.status === 'failed');
    const failedAssets = assets.filter((_, i) => results[i]?.status === 'failed');
    // For the bell: the failed photos with their ID. After a cancelled Retry, also
    // the ones it did not reach, so they can still be retried (2026-12-01).
    const stillFailed: UploadFileResult[] = assets.flatMap((a, i) => {
      const status = results[i]?.status ?? 'cancelled';
      if (status !== 'failed' && !(retryNotifId && status === 'cancelled')) return [];
      return [{ status: 'failed' as const, section: null, uri: a.uri, filename: resolvedFilenames[i], assetId: a.assetId ?? undefined }];
    });

    const alertButtons: { text: string; onPress?: () => void }[] = [];
    if (dupsAndUpgrades.length + removed.length > 0) {
      alertButtons.push({
        text: 'View Photos',
        onPress: () => { setDuplicateResults([...dupsAndUpgrades, ...removed]); setDuplicateViewerIndex(0); setDuplicateViewerVisible(true); },
      });
    }
    if (failed.length > 0) {
      failedAssetsRef.current = failedAssets;
      failedRefusedRef.current = removed;
      failedNotifIdRef.current = null;
      alertButtons.push({
        text: 'View failed',
        onPress: () => { setFailedResults(failed); setFailedViewerVisible(true); },
      });
    }
    alertButtons.push({ text: 'OK' });
    const notifPayload = {
      photosAdded: finalResults.filter(r => r.status === 'success').length,
      duplicatesSkipped: finalResults.filter(r => r.status === 'duplicate').length,
      upgradesFound: finalResults.filter(r => r.status === 'upgraded').length,
      failedCount: stillFailed.length,
      duplicateData: dupsAndUpgrades,
      failedData: stillFailed,
      removedData: finalResults.filter(r => r.status === 'removed'),
    };
    if (retryNotifId) {
      await mergeUploadNotification(slug, retryNotifId, notifPayload, finalResults.filter(r => r.status !== 'cancelled').map(r => r.uri));
    } else {
      // 2026-12-16 (the user: "Yes to all"): the manual entry keeps how many photos
      // were skipped as already uploaded too (Upload by date already did), so the
      // bell line says it like the pop-up.
      await saveUploadNotification(slug, { timestamp: new Date().toISOString(), source: 'individual', preSkipped: pickerPreSkipped, ...notifPayload });
    }
    await refreshNotifications();
    if (AppState.currentState !== 'active') {
      await showUploadCompleteNotification(summary);
    } else {
      showAlert(
        uploadAlertTitle(shownResults, pickerPreSkipped, false),
        summary,
        alertButtons,
      );
    }
  }

  async function startDateUpload(
    date: Date,
    deselectedIds: Set<string> = new Set(),
    includeWhatsapp = false,
    retryOf: UploadNotification | null = null, // a Retry from the bell only: its entry
    shownAssets: MediaLibrary.Asset[] | null = null, // the review screen's photos (2026-12-14)
  ) {
    _bgRetryPhotos = retryOf ? (retryOf.failedData as UploadFileResult[]) : null;
    _bgShownAssets = retryOf ? null : shownAssets;
    _bgDeselectedIds = deselectedIds;
    // ⛔ Hand the screen's own setting to the upload. Without this the upload
    // re-queries with the DEFAULT and silently drops every WhatsApp photo the
    // user had just switched on and ticked.
    _bgIncludeWhatsapp = includeWhatsapp;
    _bgEventName = params.name ?? '';
    _uiTimerStart = Date.now(); _uiTimerFirst = 0; _uiTimerLookup = 0; _uiTimerList = 0; // ⏱ timer only
    _bgCancelled = false;
    bgUploadCancelledRef.current = false;
    setBgCancelRequested(false);
    _bgSlug = slug;
    _bgDate = date.toISOString();
    _bgUserMobile = userMobile;
    _bgUserName = userName;
    _bgEventUserId = eventUserId;

    _bgProgressCb = (current: number, total: number) => {
      if (bgUploadCancelledRef.current) _bgCancelled = true;
      setBgUploadProgress({ current, total });
    };

    _bgCompleteCb = async (results: UploadFileResult[], preSkipped: number) => {
      _bgCompleteCb = null;
      try { await BackgroundUpload?.stopService(); } catch {}
      setBgUploading(false);
      setBgUploadProgress({ current: 0, total: 0 });
      setBgCancelRequested(false);
      await loadPhotos();
      const newIds = results
        .filter(r => r.status === 'success' || r.status === 'upgraded')
        .map(r => r.newPhotoId)
        .filter(Boolean) as string[];
      setNewlyUploadedIds(new Set(newIds));
      // Named date rather than "this date": the alert can be read a minute
      // later, by which point "this date" means nothing. The wording also
      // differs from the gallery picker's on purpose — "from 13 Oct" and "you
      // selected" describe genuinely different things.
      // G2 #2 (2026-12-13, the user: "Yes"): the PICKED day, by the phone's own
      // clock — abroad in the evening India's clock already shows the next day.
      // (A label for the day chosen, not a photo's date: P4 untouched.)
      const dateLabel = new Date(_bgDate).toLocaleDateString('en-IN', {
        day: 'numeric', month: 'short',
      });
      let summary: string;
      if (results.length === 0 && preSkipped > 0) {
        summary = `All ${preSkipped} photo${preSkipped > 1 ? 's' : ''} from ${dateLabel} are already in this event.`;
      } else if (results.length === 0 && preSkipped === 0) {
        summary = `There are no photos from ${dateLabel} on this phone.`;
      } else {
        const base = summarizeUploadResults(results, preSkipped);
        summary = preSkipped > 0 ? `${base} · ${preSkipped} already uploaded` : base;
      }
      summary += uiTimerLabel(results.length, 'upload-date', results, preSkipped); // ⏱ timer only
      setUploadSummary(summary);
      const dupsAndUpgrades = results.filter(r => r.status === 'duplicate' || r.status === 'upgraded');
      const removed = results.filter(r => r.status === 'removed');
      const failedResults = results.filter(r => r.status === 'failed');
      // For the bell: after a cancelled Retry, the photos it did not reach stay
      // failed, so they can still be retried (2026-12-01).
      const stillFailed = !retryOf ? failedResults : results
        .filter(r => r.status === 'failed' || r.status === 'cancelled')
        .map(r => ({ ...r, status: 'failed' as const }));
      const byDateNotifPayload = {
        photosAdded: results.filter(r => r.status === 'success').length,
        duplicatesSkipped: results.filter(r => r.status === 'duplicate').length,
        upgradesFound: results.filter(r => r.status === 'upgraded').length,
        failedCount: stillFailed.length,
        duplicateData: dupsAndUpgrades,
        failedData: stillFailed,
        removedData: removed,
      };
      if (retryOf) {
        await mergeUploadNotification(slug, retryOf.id, byDateNotifPayload, results.filter(r => r.status !== 'cancelled').map(r => r.uri));
      } else {
        await saveUploadNotification(slug, { timestamp: new Date().toISOString(), source: 'by_date', uploadDate: _bgDate, preSkipped, ...byDateNotifPayload });
      }
      await refreshNotifications();

      // ⛔ ALWAYS ALERT, whatever the outcome. This used to be
      // `else if (dupsAndUpgrades.length > 0)`, so Upload by Date reported a
      // plain success, an all-skipped run and an empty date through the green
      // summary line ALONE, while the gallery picker alerted every time. The
      // user saw the same outcome reported two different ways depending on how
      // they had started the upload.
      //
      // The buttons now mirror the picker's too: it offered "View failed" and
      // this path did not, despite having the same failure data.
      const byDateButtons: { text: string; onPress?: () => void }[] = [];
      if (dupsAndUpgrades.length + removed.length > 0) {
        byDateButtons.push({
          text: 'View Photos',
          onPress: () => { setDuplicateResults([...dupsAndUpgrades, ...removed]); setDuplicateViewerIndex(0); setDuplicateViewerVisible(true); },
        });
      }
      // ⛔ Not one that a Retry could not find on the phone again: a different
      // photo could now have its ID or its address. It stays failed in the bell.
      const canRetry = failedResults.filter(r => !r.notFound);
      if (canRetry.length > 0) {
        // The viewer's Retry reuses failedAssetsRef, so it has to be populated
        // or Retry would act on whatever the last gallery upload left behind.
        // Reconstructed the same way the notifications panel does it for a
        // by-date failure — these came from MediaLibrary, not the picker.
        // With the photo's ID (2026-12-01), so a Retry reads the same file, name and
        // dates as the first try.
        failedRefusedRef.current = removed;
        failedNotifIdRef.current = null;
        failedAssetsRef.current = canRetry.map(
          r => ({ uri: r.uri, fileName: r.filename, assetId: r.assetId } as unknown as ImagePicker.ImagePickerAsset)
        );
        byDateButtons.push({
          text: 'View failed',
          onPress: () => { setFailedResults(canRetry); setFailedViewerVisible(true); },
        });
      }
      byDateButtons.push({ text: 'OK' });

      if (AppState.currentState !== 'active') {
        await showUploadCompleteNotification(summary);
      } else {
        showAlert(
          uploadAlertTitle(results, preSkipped, results.length === 0 && preSkipped === 0),
          summary,
          byDateButtons,
        );
      }
    };

    setBgUploading(true);
    setBgUploadProgress({ current: 0, total: 0 });

    const dateStr = date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    try {
      await BackgroundUpload?.startService('Uploading photos', `Scanning photos from ${dateStr}…`);
      // ⭐ 2026-12-11 (the user: "Yes to all" — overnight report low item #9):
      // the task runs on its own; if it fails before it can report back (for
      // example reading the phone's photos for that date), "Scanning gallery…",
      // the blocked Upload and the Android notification no longer stay on.
      backgroundUploadTask().catch(async () => {
        try { await BackgroundUpload?.stopService(); } catch {}
        _bgCompleteCb = null;
        _bgCancelled = false;
        setBgCancelRequested(false);
        setBgUploadProgress({ current: 0, total: 0 });
        setBgUploading(false);
        // L-c (2026-12-11, the user: "Yes to all"): it may stop after some photos
        // were already uploaded — say "stopped" and show the photos that made it.
        showAlert('Upload stopped', 'Please try again.');
        void loadPhotos();
      });
    } catch {
      setBgUploading(false);
      showAlert('Upload failed', 'Could not start background upload. Please try again.');
    }
  }

  async function handleDateUpload() {
    tripLine({ kind: 'button', op: 'upload-by-date', scr: 'event' }); // ⏱ TRIP LOG
    if (bgUploading) {
      showAlert('Upload in progress', 'A background upload is already running. Please wait for it to complete.');
      return;
    }
    if (!beginUploadPrep()) return;
    const perm = await (async () => {
      try { return await MediaLibrary.requestPermissionsAsync(false, ['photo', 'video']); }
      finally { endUploadPrep(); }
    })();
    if (!perm.granted) {
      if (shouldShowDeniedAlert(perm.granted, perm.canAskAgain)) {
        showPermissionDeniedAlert('Photos');
      }
      return;
    }
    showAlert(
      'Upload by date',
      // ⛔ The two platforms genuinely behave differently here, so the wording
      // must too — see collectAssetsForDate. Android selects FROM the Camera
      // folder; iOS can only SUBTRACT, so its text says what is left out
      // rather than claiming "only your camera" — AirDrop and Instagram saves
      // still come through there and the text must not promise otherwise.
      // ⚠ Neither text mentions already-uploaded photos being skipped: that
      // happens at UPLOAD time, not here, and this screen shows them.
      Platform.OS === 'android'
        ? 'This selects photos from your Camera folder only for the date you choose. Screenshots and photos saved by other apps aren\'t included — unless you\'ve moved them into the Camera folder yourself. On the next screen you can also include WhatsApp photos. Check the list and deselect anything you don\'t want.'
        : 'This selects photos from the date you choose, leaving out screenshots, WhatsApp photos, and anything you downloaded from this event. On the next screen you can also include WhatsApp photos. Check the list and deselect anything you don\'t want.',
      [
        {
          text: 'Continue', onPress: () => {
            if (Platform.OS === 'android') {
              DateTimePickerAndroid.open({
                value: new Date(),
                mode: 'date',
                maximumDate: new Date(),
                // G2 #1 (2026-12-13, the user: "Yes"): Cancel does nothing. The
                // calendar hands back today's date on Cancel too, so only a real
                // pick ('set') opens the list — as Extend expiry does (event-detail.tsx).
                onChange: (event: any, date?: Date) => {
                  if (event?.type !== 'set' || !date) return;
                  openPhotoSelectModal(date);
                },
              });
            } else {
              setDatePickerDate(new Date());
              setShowDatePickerModal(true);
            }
          }
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }

  // ⛔ The SAME helper the background upload uses. Holding a second copy of
  // this query here is what once let the screen offer photos the upload then
  // silently dropped.
  async function loadPhotoSelectAssets(date: Date, withWhatsapp: boolean) {
    // ⭐ 2026-12-14 (the user: "1. Yes"): only the NEWEST search may fill the
    // screen. A search can take ~20 s on Android; if the screen was closed and
    // another date picked meanwhile, the older search finishing last must not
    // show (and so upload) the old date's photos, nor end the newer one's
    // loading early.
    const mySeq = ++photoSelectSeqRef.current;
    setPhotoSelectLoading(true);
    const full = await collectAssetsForDate(date, { includeWhatsapp: withWhatsapp, eventName: params.name ?? '' });
    if (mySeq !== photoSelectSeqRef.current) return;   // a newer search started
    const assets: Array<{ id: string; uri: string; filename: string }> =
      full.map(a => ({ id: a.id, uri: a.uri, filename: a.filename }));
    photoSelectFullRef.current = full;
    setPhotoSelectAssets(assets);
    setPhotoSelectLoading(false);
  }

  useEffect(() => {
    if (Platform.OS !== 'android' || !showPhotoSelectModal) return;
    return () => StatusBar.setBarStyle('light-content'); // the page closed, or this screen went away
  }, [showPhotoSelectModal]);
  async function openPhotoSelectModal(date: Date) {
    setPhotoSelectDate(date);
    setDeselectedPhotoIds(new Set());
    setPhotoSelectAssets([]);
    photoSelectFullRef.current = [];
    const openSeq = ++photoSelectSeqRef.current;   // any search still running is now old
    setIncludeWhatsapp(false);           // off every time the screen opens
    setHasWhatsappAlbum(false);
    setPhotoSelectLoading(true);
    // ⭐ ANDROID: the dark clock is set BEFORE the white page opens — the page copies the clock's
    // colour from the screen behind it at the moment it opens (2026-12-18; set from inside the page
    // it came too late: white on white). The effect below puts the light clock back.
    if (Platform.OS === 'android') StatusBar.setBarStyle('dark-content');
    setShowPhotoSelectModal(true);

    // Decide whether the switch is worth showing at all, before the grid
    // appears, so it does not pop in afterwards.
    try {
      const albums = await MediaLibrary.getAlbumsAsync();
      if (openSeq !== photoSelectSeqRef.current) return;   // the screen was opened again meanwhile
      // Android: only folders the search actually reads (no stickers or
      // documents); iPhone unchanged.
      setHasWhatsappAlbum(albums.some(a =>
        Platform.OS === 'android' ? isWhatsappPhotoAlbum(a.title) : isWhatsappAlbum(a.title)));
    } catch {}

    // Re-opened meanwhile → the newer open does the search. (No await between
    // this check and the load taking its own number, so nothing can slip in.)
    if (openSeq !== photoSelectSeqRef.current) return;
    await loadPhotoSelectAssets(date, false);
  }

  // Flipping the switch re-runs the query. ⚠ Deselections are DELIBERATELY
  // kept (the user's call, 2026-10-16): a photo they unticked on purpose must
  // not reappear ticked because a setting changed. Ids not in the new list are
  // simply ignored.
  async function toggleIncludeWhatsapp(next: boolean) {
    setIncludeWhatsapp(next);
    await loadPhotoSelectAssets(photoSelectDate, next);
  }

  function beginUploadPrep(): boolean {
    if (preparingUploadRef.current) return false;
    preparingUploadRef.current = true;
    setPreparingUpload(true);
    return true;
  }
  function endUploadPrep() {
    preparingUploadRef.current = false;
    setPreparingUpload(false);
  }

  function showUploadOptions() {
    tripLine({ kind: 'button', op: 'upload-open', scr: 'event' }); // ⏱ TRIP LOG
    showAlert('Upload photos', 'Choose a source', [
      { text: 'Choose from library', onPress: () => handleUpload('gallery') },
      { text: 'Upload by date', onPress: () => handleDateUpload() },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  // ⭐ Both delete buttons on this screen use the ONE shared delete question
  // (lib/deletePrompt.ts, 2026-10-30): Move to Recycle bin / Delete
  // permanently / Cancel — through lib/useDeletePhotos.tsx, which shows the
  // Organiser the Reported viewer first (2026-11-30). What happens AFTER the
  // delete stays here.
  async function handleDeletePhoto(id: string) {
    tripLine({ kind: 'button', op: 'delete-one', scr: 'event' }); // ⏱ TRIP LOG
    deletePhotos({
      photoIds: [id],
      setBusy: setDeletingPhoto,
      onDeleted: (_mode, skipped) => {
          if (skipped.includes(id)) return; // not deleted: it stays on screen
          justDeletedIdRef.current = id; // G2 #12: this list change is the delete, not a reload
          const currentIdx = lightboxIndex;
          // Count the photos the full-screen view goes through, not the whole
          // section: with My Uploads on there are fewer, and after the last of
          // them it stayed open with buttons that did nothing (2026-11-30).
          const left = lightboxPhotosRef.current.filter(p => p.id !== id).length;
          if (currentIdx >= left) setLightboxVisible(false);
          else setLightboxIndex(currentIdx);
          const without = (prev: Photo[]) => prev.filter(p => p.id !== id);
          if (lightboxSection === 'main') setPhotos(without);
          else setOtherPhotos(without);
      },
    });
  }

  async function handleBulkDelete() {
    tripLine({ kind: 'button', op: 'delete-selected', scr: 'event', n: { n: selected.size } }); // ⏱ TRIP LOG
    deletePhotos({
      photoIds: Array.from(selected),
      setBusy: setDeletingBulk,
      onDeleted: async () => {
        exitSelectMode(true);
        listBeforeDeleteRef.current = true; // until the fresh list arrives (cancelLoading)
        await loadPhotos();
      },
    });
  }

  async function getDownloadFolder(): Promise<string | null> {
    if (Platform.OS !== 'android') return null;
    const storeKey = `downloads_folder_name_${slug}`;
    let folderName = await SecureStore.getItemAsync(storeKey);
    if (!folderName) {
      folderName = params.name;
      await SecureStore.setItemAsync(storeKey, folderName);
    }
    const folderPath = `${RNFetchBlob.fs.dirs.DownloadDir}/${folderName}`;
    const exists = await RNFetchBlob.fs.exists(folderPath);
    if (!exists) await RNFetchBlob.fs.mkdir(folderPath);
    return folderPath;
  }

  async function ensureStorageMode(): Promise<'downloads' | 'gallery' | null> {
    return 'downloads';
  }

  // The single-photo save (iPhone + Android chain) lives in lib/photoSave.ts
  // since 2026-11-08 — moved there unchanged, shared by all screens.

  // The ZIP download + its save (iPhone share sheet / Android Downloads) live in
  // lib/zipDownload.ts since 2026-12-07 — moved there word for word, shared by
  // the Event screen, Guest Uploads and Find My Photos ([universal-zip]).

  async function handleDownloadPhoto(id: string) {
    tripLine({ kind: 'button', op: 'download-one', scr: 'event' }); // ⏱ TRIP LOG
    // ⭐ One save step for every screen (lib/photoSave.ts, 2026-11-08) — the
    // iPhone / Android chain moved there unchanged. Name from the server.
    const photo = [...photos, ...otherPhotos].find(p => p.id === id);
    showAlert('Download photo', Platform.OS === 'ios' ? 'Save this photo to your Photos?' : 'Save this photo to your Downloads folder?', [
      {
        text: 'Download', onPress: async () => {
          setDownloadingPhoto(true);
          try {
            const tPerf = Date.now(); // ⏱ PERF
            await savePhotoToPhone({
              photoId: id, fileName: photo?.download_name, eventSlug: slug, eventName: params.name, idPhone,
              dateTakenMs: photo?.taken_at ? new Date(photo.taken_at).getTime() : undefined,
            });
            reportPerf('ev', { kind: 'download', op: 'full-jpg', ms: Date.now() - tPerf }); // ⏱ PERF
            const folderName = Platform.OS === 'android' ? await androidFolderName(slug, params.name) : '';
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

  async function handleSharePhoto(id: string) {
    tripLine({ kind: 'button', op: 'share-one', scr: 'event' }); // ⏱ TRIP LOG
    // ⭐ One share step (lib/photoSave.ts, 2026-11-08): always the date-stamped
    // file — this screen used to share the plain stored file.
    const photo = [...photos, ...otherPhotos].find(p => p.id === id);
    setSharingPhoto(true);
    try {
      const tPerf = Date.now(); // ⏱ PERF
      await sharePhoto({ photoId: id, fileName: photo?.download_name, idPhone, stillOpen: () => lightboxVisibleRef.current });
      reportPerf('ev', { kind: 'download', op: 'full-share', ms: Date.now() - tPerf }); // ⏱ PERF
    } catch (e) {
      showAlert('Share failed', isPhotoGoneError(e) ? 'This photo is no longer in the event.' : "This photo couldn't be shared. Please try again.");
    } finally {
      setSharingPhoto(false);
    }
  }

  // ⏱ TEMPORARY (2026-11-10, the user's "Yes"): one RUN_SUMMARY line per finished
  // multi-photo download. Remove before the launch (project_performance_tests.md).
  async function saveAsJpgs(ids: string[], folderPath: string | null, mode: 'downloads' | 'gallery') {
    const tRun = Date.now(); // ⏱ PERF
    try { await saveAsJpgsInner(ids, folderPath, mode); }
    finally { reportPerf('ev', { kind: 'summary', op: 'select-jpg', n: ids.length, cancelled: downloadCancelledRef.current ? 1 : 0, ms: Date.now() - tRun }); } // ⏱ PERF
  }
  async function saveAsJpgsInner(ids: string[], folderPath: string | null, mode: 'downloads' | 'gallery') {
    const allPhotos = [...photos, ...otherPhotos];
    downloadCancelledRef.current = false;
    setDownloadMode('jpg');
    setDownloadingBulk(true);
    setDownloadProgress({ current: 0, total: ids.length });
    let saved = 0;
    let completed = 0;
    // ⛔ Kept apart: a photo deleted from the event answers 404 and can NEVER
    // be fetched again, so it must not land in the retry list.
    const failedIds: string[] = [];
    const goneIds: string[] = [];

    const CHUNK = 10;
    for (let chunkStart = 0; chunkStart < ids.length; chunkStart += CHUNK) {
      if (downloadCancelledRef.current) break;
      const chunkIds = ids.slice(chunkStart, chunkStart + CHUNK);
      for (let j = 0; j < chunkIds.length; j++) {
        if (downloadCancelledRef.current) break;
        const id = chunkIds[j];
        try {
          const photo = allPhotos.find(p => p.id === id);
          // ⭐ The one save step (lib/photoSave.ts); no name → counted as failed.
          const tPerf = Date.now(); // ⏱ PERF
          await savePhotoToPhone({
            photoId: id, fileName: photo?.download_name, eventSlug: slug, eventName: params.name, idPhone,
            dateTakenMs: photo?.taken_at ? new Date(photo.taken_at).getTime() : undefined,
          });
          reportPerf('ev', { kind: 'download', op: 'select-jpg', ms: Date.now() - tPerf }); // ⏱ PERF
          saved++;
        } catch (e) { (isPhotoGoneError(e) ? goneIds : failedIds).push(id); }
        completed++;
        setDownloadProgress({ current: completed, total: ids.length });
      }
    }

    setDownloadingBulk(false);
    leaveAfterDownload(); // [was: exitSelectMode() — reload + jump to the top]
    // ⛔ A CANCELLED run must not be reported as "Download complete".
    // The JPG loop does not throw on cancel — it breaks and falls through to
    // here — so the check belongs at the message, not in the catch.
    // Before this, cancelling on photo 11 of 40 said "11 JPGs saved" with no
    // hint that 29 were skipped, and cancelling before the first one saved
    // showed NOTHING at all, because `parts` was empty (2026-10-18).
    if (downloadCancelledRef.current) {
      showAlert('Download cancelled',
        saved > 0
          ? `${saved} of ${ids.length} photo${ids.length === 1 ? '' : 's'} saved before you cancelled.`
          : 'Nothing was saved.');
      return;
    }
    const parts: string[] = [];
    const folderName = folderPath?.split('/').pop() ?? params.name;
    if (saved > 0) parts.push(Platform.OS === 'ios' ? `${saved} JPG${saved !== 1 ? 's' : ''} saved to your Photos.` : `${saved} JPG${saved !== 1 ? 's' : ''} saved to Downloads/${folderName}.`);
    // Same sentence the zip path uses, from the same helper.
    const { note } = describeSkippedPhotos(goneIds, failedIds);
    if (note) parts.push(note);
    const alertButtons: AlertButton[] = [];
    if (failedIds.length > 0) {
      alertButtons.push({
        text: `Retry ${failedIds.length} failed`,
        onPress: async () => { await saveAsJpgs(failedIds, folderPath, mode); },
      });
    }
    alertButtons.push({ text: 'OK' });
    // Same wording as Guest Uploads and Find My Photos (2026-12-17, B2 point 11).
    const completeMsg = parts.join(' ');
    if (parts.length) {
      if (AppState.currentState !== 'active') {
        await showDownloadCompleteNotification(completeMsg);
      } else {
        showAlert('Download complete', completeMsg, alertButtons);
      }
    }
  }

  // ⏱ TEMPORARY (2026-11-10, the user's "Yes"): one RUN_SUMMARY line per finished
  // multi-photo download. Remove before the launch (project_performance_tests.md).
  async function downloadAsZip(ids: string[]) {
    const tRun = Date.now(); // ⏱ PERF
    try { await downloadAsZipInner(ids); }
    finally { reportPerf('ev', { kind: 'summary', op: 'zip', n: ids.length, cancelled: downloadCancelledRef.current ? 1 : 0, ms: Date.now() - tRun }); } // ⏱ PERF
  }
  async function downloadAsZipInner(ids: string[]) {
    // ⭐ The one shared ZIP step (lib/zipDownload.ts, 2026-12-07, [universal-zip]
    // — the user's "Yes" to steps 1–7). This screen hands in its own progress
    // dialog, Cancel refs, select-mode exit and the "Missing from download" viewer.
    await downloadZips({
      slug, eventName: params.name, adminPhone: idPhone || undefined, perfTag: 'ev',
      cancelledRef: downloadCancelledRef, abortRef: zipAbortRef, taskRef: zipTaskRef,
      onStart: () => setDownloadMode('zip'),
      setBusy: setDownloadingBulk, setProgress: setDownloadProgress, setBytes: setZipBytes,
      showAlert,
      onFinished: leaveAfterDownload, // [was: exitSelectMode]
      finishOnCancel: true, // as before on this screen
      onView: (retryable) => { setSkippedIds(retryable); setSkippedViewerVisible(true); },
      retry: (retryable) => { downloadAsZip(retryable); },
    }, ids);
  }

  async function handleBulkDownload() {
    tripLine({ kind: 'button', op: 'download-selected', scr: 'event', n: { n: selected.size } }); // ⏱ TRIP LOG
    const ids = Array.from(selected);
    if (ids.length === 0) return;

    const mode = await ensureStorageMode();
    if (!mode) return;
    const folderPath = await getDownloadFolder();
    if (Platform.OS === 'android' && !folderPath && mode === 'downloads') return;

    // ⭐ Always a choice (2026-11-07). Above JPG_LIMIT, JPG asks once more.
    // Save as ZIP always asks once more, naming how many ZIPs — also for one
    // ZIP (50 or fewer), the user 2026-11-11/12: "The message should be shown
    // with less that 50 photos to zip" → "Yes". Same on Guest Uploads, Find My
    // Photos and the website.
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
                  { text: 'Save as JPG', onPress: async () => { await saveAsJpgs(ids, folderPath, mode); } },
                  { text: 'Cancel', style: 'cancel' },
                ],
                undefined, false, true
              );
              return;
            }
            saveAsJpgs(ids, folderPath, mode);
          },
        },
        {
          text: 'Save as ZIP',
          // The ZIP choice (2026-12-06): lib/zipChoice.ts, shared by the three screens.
          onPress: () => { chooseZip({ ids, slug, showAlert, saveOnPhone: downloadAsZip, rows: listDataRef.current, onEmailed: () => leaveAfterDownload() }); },
        },
        { text: 'Cancel', style: 'cancel' },
      ],
      undefined, false, true
    );
  }

  const daysLeft = expiresAt ? daysUntil(expiresAt) : 999;
  const totalPhotos = photos.length + otherPhotos.length;
  shownCountRef.current = totalPhotos;
  const isCoadmin = userRole === 'coadmin';
  const isEventExpired = expiresAt ? new Date(expiresAt) < new Date() : false;
  // Co-admins cannot upload after expiry — button stays, greyed out
  const uploadsClosed = isEventExpired && isCoadmin;
  // Who may delete at all. The Delete button always shows; when this is false
  // it is greyed out and a hint explains why, like the Upload button.
  // Guests cannot even open an expired event, so expiry only affects co-admins.
  // Photographer's photos event (2026-11-11, the user): only the Organiser
  // deletes; guests cannot upload. Both buttons stay in place, greyed, with the
  // reason in the hint (RULES D53/D54).
  const ppNotOrganiser = photographersPhotos && userRole !== 'organiser';
  const ppGuest = photographersPhotos && !isAdmin;
  // 2026-12-15 (#96): this guest is not shown every photo (the header shows other counts).
  const ppHidden = ppGuest && photoVisibility !== 'all';
  const canDelete = ppNotOrganiser ? false : isAdmin ? !(isEventExpired && isCoadmin) : (allowGuestDelete && !viewOnly);
  const deleteClosedHint = !canDelete
    ? (ppNotOrganiser ? 'Only the Organiser can delete photos in this event.' : isEventExpired ? 'Deletes are closed for this event' : 'The Organiser has turned off deleting for guests.')
    : null;
  // ⭐ Report a photo: in delete mode, photos this person may not delete because
  // of a report are left out — ONE step around the rules below, used for the
  // list, the headings' counts, the date circles and Select all. Download mode
  // still shows everything.
  const withoutReported = (list: Photo[]) => (deleteMode ? list.filter(p => !reportMarks[p.id]?.no_delete) : list);
  const deletablePhotos = withoutReported(myUploadsFilter && userMobile
    ? [...photos, ...otherPhotos].filter(p => p.uploaded_by_mobile === userMobile)
    : deleteMode && !isAdmin && userMobile
    ? [...photos, ...otherPhotos].filter(p => p.uploaded_by_mobile === userMobile)
    : deleteMode && isCoadmin
    ? [...photos, ...otherPhotos].filter(p => p.uploaded_by_mobile !== ownerPhone && !coadminPhones.has(p.uploaded_by_mobile))
    : [...photos, ...otherPhotos]);
  const allSelected = deletablePhotos.length > 0 && deletablePhotos.every(p => selected.has(p.id));

  const userPhotoIds = useMemo(() => {
    if (!userMobile) return new Set<string>();
    return new Set(
      [...photos, ...otherPhotos]
        .filter(p => p.uploaded_by_mobile === userMobile)
        .map(p => p.id)
    );
  }, [photos, otherPhotos, userMobile]);

  // Build flat list data + compute sticky indices
  const { listData, stickyIndices, orderedMain, orderedOther } = useMemo(() => {
    const items: ListItem[] = [];
    const sticky: number[] = [];

    items.push({ type: 'event_header', key: 'event_header' });
    if (daysLeft <= 3) items.push({ type: 'expiry_banner', key: 'expiry_banner' });
    items.push({ type: 'upload_card', key: 'upload_card' });

    // Delete / Download always shown (2026-11-11, the user: every event) —
    // greyed while there are no photos, so the screen never changes shape.
    if (!selectMode && !deleteMode) {
      items.push({ type: 'select_photos_btn', key: 'select_photos_btn' });
    }

    if (selectMode || deleteMode) {
      items.push({ type: 'select_bar', key: 'select_bar' });
    }
    // While the photos load, only the items above stay (2026-12-18, the user: "Yes to all").
    const headerCount = items.length;

    // In delete mode, only show photos uploaded by the current user (admin sees all except co-admin can't delete organiser's photos)
    // My Uploads filter overrides role — when active, everyone only sees their own photos
    const allowedPhotos = deleteMode && myUploadsFilter && userMobile
      ? photos.filter(p => p.uploaded_by_mobile === userMobile)
      : deleteMode && !isAdmin && userMobile
      ? photos.filter(p => p.uploaded_by_mobile === userMobile)
      : deleteMode && isCoadmin
      ? photos.filter(p => p.uploaded_by_mobile !== ownerPhone && !coadminPhones.has(p.uploaded_by_mobile))
      : photos;
    const allowedOther = deleteMode && myUploadsFilter && userMobile
      ? otherPhotos.filter(p => p.uploaded_by_mobile === userMobile)
      : deleteMode && !isAdmin && userMobile
      ? otherPhotos.filter(p => p.uploaded_by_mobile === userMobile)
      : deleteMode && isCoadmin
      ? otherPhotos.filter(p => p.uploaded_by_mobile !== ownerPhone && !coadminPhones.has(p.uploaded_by_mobile))
      : otherPhotos;
    const deleteFilteredPhotos = withoutReported(allowedPhotos);
    const deleteFilteredOther = withoutReported(allowedOther);
    // Nothing left to delete, and only because of reports (S5).
    const onlyReportedLeft = deleteMode && deleteFilteredPhotos.length === 0 && deleteFilteredOther.length === 0
      && allowedPhotos.length + allowedOther.length > 0;

    const baseMain = deleteMode
      ? (myUploadsFilter && userMobile ? deleteFilteredPhotos.filter(p => p.uploaded_by_mobile === userMobile) : deleteFilteredPhotos)
      : myUploadsFilter && userMobile ? photos.filter(p => p.uploaded_by_mobile === userMobile) : photos;
    const baseOther = deleteMode
      ? (myUploadsFilter && userMobile ? deleteFilteredOther.filter(p => p.uploaded_by_mobile === userMobile) : deleteFilteredOther)
      : myUploadsFilter && userMobile ? otherPhotos.filter(p => p.uploaded_by_mobile === userMobile) : otherPhotos;

    // ⭐ Photographer's photos event (2026-11-11, the user): ONE list in the
    // photographer's file-name order (the server sends it in that order and
    // nothing under Other Photos) — no date headings, no order choice.
    const effSort: 'asc' | 'desc' = photographersPhotos ? 'asc' : sortOrder;
    const effGroup = photographersPhotos ? false : groupByDate;
    const orderedMain = effSort === 'desc' ? [...baseMain].reverse() : baseMain;
    const otherList = effSort === 'desc' ? [...baseOther].reverse() : baseOther;

    // ⭐ 2026-12-02 (the user: "Yes to both"): the YEAR is shown when it is not
    // this year (India time) — "9 Oct 2008"; this year's photos stay "2 Dec".
    // Without it, 9 Oct 2008 and 9 Oct 2010 both read "9 Oct". India time as before.
    // [2026-12-18: moved, unchanged, to the shared lib/dateLabel.ts, which remembers each
    // answer — this list is built again at every switch of select mode.]
    const formatDateLabel = photoDateLabel;

    if (orderedMain.length > 0) {
      items.push({ type: 'section_header', section: 'main', key: 'header_main' });
      if (effGroup) {
        // Group by date respecting sortOrder: sortOrder=desc → newest date first
        const sourceForGroups = effSort === 'desc' ? [...baseMain].reverse() : [...baseMain];
        const groups: { date: string; photos: Photo[] }[] = [];
        for (const p of sourceForGroups) {
          const dateLabel = formatDateLabel(p.taken_at);
          const last = groups[groups.length - 1];
          if (last && last.date === dateLabel) last.photos.push(p);
          else groups.push({ date: dateLabel, photos: [p] });
        }
        let mainGlobalIndex = 0;
        // ⭐ Keys (2026-12-02): the heading (now with the year) is the key; only a
        // heading that comes back a SECOND time gets _2, _3 … so keys never clash
        // and stay the same when the order flips (drag-to-select stores row
        // heights by key — the independent review, 2026-12-02).
        const seenMain = new Map<string, number>();
        for (const group of groups) {
          const n = (seenMain.get(group.date) ?? 0) + 1; seenMain.set(group.date, n);
          const gk = n === 1 ? group.date : `${group.date}_${n}`;
          items.push({ type: 'date_header', date: group.date, photos: group.photos, section: 'main', key: `date_main_${gk}` });
          for (let i = 0; i < group.photos.length; i += 3) {
            items.push({ type: 'photo_row', photos: group.photos.slice(i, i + 3), section: 'main', startIndex: mainGlobalIndex + i, key: `row_main_date_${gk}_${i}` });
          }
          mainGlobalIndex += group.photos.length;
        }
      } else {
        for (let i = 0; i < orderedMain.length; i += 3) {
          items.push({ type: 'photo_row', photos: orderedMain.slice(i, i + 3), section: 'main', startIndex: i, key: `row_main_${i}` });
        }
      }
    }

    if (otherList.length > 0) {
      items.push({ type: 'section_header', section: 'other', key: 'header_other' });
      if (effGroup) {
        const sourceForGroups = effSort === 'desc' ? [...baseOther].reverse() : [...baseOther];
        const groups: { date: string; photos: Photo[] }[] = [];
        for (const p of sourceForGroups) {
          const dateLabel = formatDateLabel(p.taken_at);
          const last = groups[groups.length - 1];
          if (last && last.date === dateLabel) last.photos.push(p);
          else groups.push({ date: dateLabel, photos: [p] });
        }
        let otherGlobalIndex = 0;
        const seenOther = new Map<string, number>();
        for (const group of groups) {
          const n = (seenOther.get(group.date) ?? 0) + 1; seenOther.set(group.date, n);
          const gk = n === 1 ? group.date : `${group.date}_${n}`;
          items.push({ type: 'date_header', date: group.date, photos: group.photos, section: 'other', key: `date_other_${gk}` });
          for (let i = 0; i < group.photos.length; i += 3) {
            items.push({ type: 'photo_row', photos: group.photos.slice(i, i + 3), section: 'other', startIndex: otherGlobalIndex + i, key: `row_other_date_${gk}_${i}` });
          }
          otherGlobalIndex += group.photos.length;
        }
      } else {
        for (let i = 0; i < otherList.length; i += 3) {
          items.push({ type: 'photo_row', photos: otherList.slice(i, i + 3), section: 'other', startIndex: i, key: `row_other_${i}` });
        }
      }
    }

    if (totalPhotos === 0 && !loading) {
      items.push({ type: 'empty', key: 'empty' });
    }

    if (onlyReportedLeft) {
      items.push({ type: 'delete_empty', key: 'delete_empty', onlyReported: true });
    } else if (deleteMode && ((!isAdmin) || isCoadmin) && deleteFilteredPhotos.length === 0 && otherList.length === 0 && totalPhotos > 0 && !loading) {
      items.push({ type: 'delete_empty', key: 'delete_empty' });
    }

    if (!onlyReportedLeft && myUploadsFilter && userMobile && baseMain.length === 0 && baseOther.length === 0 && totalPhotos > 0 && !loading) {
      items.push({ type: 'section_header', section: 'main', key: 'header_main' });
      items.push({ type: 'my_uploads_empty', key: 'my_uploads_empty' });
    }

    // Fix A (2026-12-08): the drag lookup's copy of the list changes in the SAME render
    // as the list (as Guest Uploads / Find My Photos) — not a moment later in an effect,
    // when the old items would pair with the new row positions.
    // ⭐ 2026-12-18 (the user: "it shows a spinner over the event screen until the photos
    // starts loading - which is not ok" → "Yes to all"): while the photos load, the header,
    // event details and buttons STAY; only the photo area shows the spinner. The list still
    // starts again from the top after every reload (the 2026-12-01 rule; loadPhotos scrolls
    // to the top and sets the drag position to 0). The ordered photo lists are kept as they
    // are, so a photo open full screen is not affected (G2 #12).
    if (loading) {
      items.length = headerCount;
      items.push({ type: 'loading', key: 'loading' });
      const keptSticky = sticky.filter(i => i < headerCount);
      listDataRef.current = items;
      return { listData: items, stickyIndices: keptSticky, orderedMain, orderedOther: otherList };
    }
    listDataRef.current = items;
    return { listData: items, stickyIndices: sticky, orderedMain, orderedOther: otherList };
  }, [photos, otherPhotos, selectMode, deleteMode, daysLeft, totalPhotos, loading, userMobile, isAdmin, sortOrder, groupByDate, myUploadsFilter, photographersPhotos, reportMarks, ownerPhone]); // ownerPhone: G2 #3

  // A photo that becomes reported while it is ticked in delete mode is hidden
  // from the list, so it must not stay ticked: the whole delete would be refused.
  useEffect(() => {
    if (!deleteMode) return;
    setSelected(prev => {
      const next = [...prev].filter(id => !reportMarks[id]?.no_delete);
      return next.length === prev.size ? prev : new Set(next);
    });
  }, [deleteMode, reportMarks]);

  const lightboxPhotos = lightboxSection === 'main' ? (orderedMain ?? photos) : (orderedOther ?? otherPhotos);

  useEffect(() => { lightboxPhotosRef.current = lightboxPhotos; }, [lightboxPhotos]);

  // G2 #12: the reloaded photos have arrived — back to the same photo, or close.
  // Keyed to the PHOTOS themselves (not the ordered list, which is rebuilt when
  // badges change while the reload is still on its way).
  useEffect(() => {
    const deleted = justDeletedIdRef.current;
    justDeletedIdRef.current = null;
    // A single delete in the viewer changed the list (it moves on by itself) —
    // not the reload's arrival; keep waiting for that.
    if (!reloadPendingRef.current || deleted) return;
    reloadPendingRef.current = false;
    const keep = prevShownIdRef.current;
    if (!keep) return;
    const at = lightboxPhotos.findIndex(p => p.id === keep);
    if (at >= 0) setLightboxIndex(at);
    else setLightboxVisible(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, otherPhotos]);
  // After every finished screen: what was shown on it (read by the effect above).
  useEffect(() => { prevShownIdRef.current = shownPhotoIdRef.current; });

  // ── Image addresses for what is about to be shown (plan C) ──────────────
  // The grid: the rows on screen plus a few screens ahead, whenever the
  // visible rows change — and again when the list itself changes (an upload
  // adds photos without the visible rows moving).
  const visibleRowsRef = useRef<{ first: number; last: number }>({ first: 0, last: 8 });
  const requestAroundVisible = useCallback(() => {
    const { first, last } = visibleRowsRef.current;
    requestUrls(idsAroundRows(listDataRef.current, first, last,
      row => (row.type === 'photo_row' ? row.photos.map(p => p.id) : [])));
  }, [requestUrls]);
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: { index: number | null }[] }) => {
    const idx = viewableItems.map(v => v.index).filter((i): i is number => i !== null && i !== undefined);
    if (idx.length === 0) return;
    visibleRowsRef.current = { first: Math.min(...idx), last: Math.max(...idx) };
    requestAroundVisibleRef.current();
  }).current;
  const requestAroundVisibleRef = useRef(requestAroundVisible);
  useEffect(() => { requestAroundVisibleRef.current = requestAroundVisible; }, [requestAroundVisible]);
  useEffect(() => { listDataRef.current = listData; requestAroundVisible(); }, [listData, requestAroundVisible]);
  // The lightbox: the photo shown and two either side, so a swipe is ready.
  useEffect(() => {
    if (!lightboxVisible) return;
    requestUrls([0, 1, -1, 2, -2]
      .map(d => lightboxPhotos[lightboxIndex + d]?.id)
      .filter(Boolean) as string[]);
  }, [lightboxVisible, lightboxIndex, lightboxPhotos, requestUrls]);
  // The skipped and duplicate viewers show photos already in the gallery.
  useEffect(() => { if (skippedIds.length > 0) requestUrls(skippedIds); }, [skippedIds, requestUrls]);
  useEffect(() => {
    const ids = duplicateResults.map(r => r.existingPhotoId).filter(Boolean) as string[];
    if (ids.length > 0) requestUrls(ids);
  }, [duplicateResults, requestUrls]);

  // Closing the lightbox used to leave the grid exactly where it was when the
  // lightbox opened: the Modal sits OVER this screen, so the list never
  // unmounts and keeps its old scroll position. Open photo 1, swipe to 50,
  // close, and you were still at the top. Bring the grid to the photo the user
  // actually finished on.
  //
  // ONE effect covers EVERY way of closing -- the header x, the swipe down, and
  // Android's back button -- which patching each call site would not.
  const lightboxWasVisible = useRef(false);
  useEffect(() => {
    if (lightboxWasVisible.current && !lightboxVisible) {
      const list = lightboxPhotosRef.current;
      if (list.length > 0) {
        // The photo may have been deleted from inside the lightbox. By now the
        // photos state has had that deletion applied and lightboxIndex is
        // clamped, so whatever sits at this index IS the nearest surviving
        // photo -- which is what "closest photo in view" asks for.
        const target = list[Math.min(lightboxIndex, list.length - 1)];
        if (target) {
          const row = listDataRef.current.findIndex(
            it => it.type === 'photo_row' && it.photos.some(p => p.id === target.id)
          );
          // viewPosition 0.5 centres it rather than parking it under the header.
          // The promise rejects if the row is no longer reachable; there is
          // nothing useful to do then, so the grid simply stays put.
          if (row >= 0) {
            flatListRef.current?.scrollToIndex({ index: row, animated: false, viewPosition: 0.5 })
              .catch(() => {});
          }
        }
      }
    }
    lightboxWasVisible.current = lightboxVisible;
  }, [lightboxVisible, lightboxIndex]);

  // photoUrls is here so a row already on screen re-draws when its addresses
  // arrive — they now load while the guest scrolls (plan C).
  const flatListExtraData = useMemo(
    () => ({ selected, deleteMode, selectMode, photoUrls, reportMarks }),
    [selected, deleteMode, selectMode, photoUrls, reportMarks]
  );

  useEffect(() => {
    listDataRef.current = listData;
    updateSectionPositions();
  }, [listData]);

  // ⏱ 2026-12-12 THE TRIP LOG — what the person opens on this screen, recorded
  // by WATCHING the screen's own state (nothing in the upload, download,
  // delete, full-screen or drag-select code is changed). Above the early
  // return at the end (hook order).
  const tripOn = (op: string, on: boolean) => { if (on) tripLine({ kind: 'button', op, scr: 'event' }); };
  useEffect(() => { tripOn('select-mode', selectMode); }, [selectMode]);
  useEffect(() => { tripOn('delete-mode', deleteMode); }, [deleteMode]);
  useEffect(() => { tripOn('my-uploads', myUploadsFilter); }, [myUploadsFilter]);
  useEffect(() => { tripOn('menu', menuVisible); }, [menuVisible]);
  useEffect(() => { tripOn('my-settings', mySettingsVisible); }, [mySettingsVisible]);
  useEffect(() => { tripOn('bell', notificationsVisible); }, [notificationsVisible]);
  useEffect(() => { tripOn('full-screen', lightboxVisible); }, [lightboxVisible]);
  useEffect(() => { tripOn('viewer-duplicates', duplicateViewerVisible); }, [duplicateViewerVisible]);
  useEffect(() => { tripOn('viewer-failed', failedViewerVisible); }, [failedViewerVisible]);
  useEffect(() => { tripOn('viewer-skipped', skippedViewerVisible); }, [skippedViewerVisible]);

  // ⭐ The shared photo-screen button row (components/PhotoActionRow.tsx,
  // 2026-11-10) — the same on Guest Uploads and Find My Photos. Drawn in the
  // list AND, once scrolled past, pinned on top (2026-12-08, [event-scroll-change]).
  function renderActionRow(style?: StyleProp<ViewStyle>) {
    return (
      <PhotoActionRow
        style={style}
        left={{
          label: 'Delete Photos',
          // While the photos load the buttons keep their look (no grey flash — the user, 2026-12-18);
          // a tap then does nothing.
          disabled: bgUploading || !canDelete || (totalPhotos === 0 && !loading),
          onPress: () => {
            if (!bgUploading && canDelete && totalPhotos > 0 && !loading) {
              freshListAtTop(); // one step: a fresh list at the top (2026-12-09)
              setDeleteMode(true);
              setSelectMode(false);
            }
          },
        }}
        right={{
          label: 'Download Photos',
          dim: bgUploading,
          disabled: totalPhotos === 0 && !loading,
          onPress: () => { if (!bgUploading && totalPhotos > 0 && !loading) { setSelectMode(true); setDeleteMode(false); } },
        }}
      />
    );
  }

  // ⭐ The ONE select bar (components/SelectBar.tsx, 2026-12-09 stage 2): drawn in the
  // list and in the pinned copy; "Select all" reads "Clear" once all are ticked.
  function renderSelectBar() {
    return (
      <SelectBar
        count={selected.size}
        allSelected={allSelected}
        onSelectAll={() => selectGroup(deletablePhotos, !allSelected)}
        onCancel={() => { void cancelSelectMode(); }}
        actions={deleteMode
          ? [{ label: 'Delete', tone: 'danger', disabled: selected.size === 0, onPress: handleBulkDelete }]
          : [{ label: 'Download', tone: 'accent', disabled: selected.size === 0, onPress: () => requestAppPermission('gallery', handleBulkDownload, userMobile ?? params.adminPhone ?? null) }]}
      />
    );
  }

  function renderThumb(photo: Photo, index: number, section: 'main' | 'other') {
    const urls = photoUrls[photo.id];
    return (
      <PhotoTile
        key={photo.id}
        ref={(r) => {
          if (r) photoRefsMap.current.set(photo.id, r);
          else photoRefsMap.current.delete(photo.id);
        }}
        photoId={photo.id}
        index={index}
        section={section}
        thumbUrl={urls?.thumbUrl ?? null}
        isSelected={selected.has(photo.id)}
        isNew={newlyUploadedIds.has(photo.id) || newPhotoIds.has(photo.id)}
        isReported={!!reportMarks[photo.id]?.mark}
        selecting={selectMode || deleteMode}
        timed /* ⏱ PERF */
        onPress={handleThumbPress}
        onLongPress={handleThumbLongPress}
      />
    );
  }

  function renderItem({ item }: { item: ListItem }) {
    return (
      <View onLayout={(e) => {
        accumulatedHeights.current[item.key] = e.nativeEvent.layout.height;
        updateSectionPositions();
      }}>
        {renderItemContent(item)}
      </View>
    );
  }

  function renderItemContent(item: ListItem) {
    switch (item.type) {
      case 'event_header': {
        // Until the fresh list arrives, the remembered counts (2026-12-18).
        const hdrMain = memoCounts ? memoCounts.main : photos.length;
        const hdrOther = memoCounts ? memoCounts.other : otherPhotos.length;
        const total = memoCounts ? hdrMain + hdrOther : totalPhotos;
        return (
          <View style={styles.eventHeader}>
            <View style={styles.eventHeaderTopRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: sz(8), flexShrink: 1, marginRight: sz(12) }}>
              <TouchableOpacity style={styles.backBtn} onPress={() => {
                if (bgUploading) { askCancelUpload(); return; }
                // While selecting, ← cancels select mode first (2026-12-09, the user: "Yes for all 5").
                if (selectMode || deleteMode) { void cancelSelectMode(); return; }
                clearLastEvent();
                router.canGoBack() ? router.back() : router.replace('/(auth)/home');
              }}>
                <BackArrow style={styles.backText} />
              </TouchableOpacity>
              <Text style={styles.appNameText} numberOfLines={1}>MomentsInFrame</Text>
              </View>
              <View style={styles.adminRow}>
                {isAdmin && (
                  <Text style={styles.adminBadge}>{adminLabel}</Text>
                )}
                <TouchableOpacity style={styles.notifGearBtn} onPress={() => { void openBell(); }}>
                  <AppIcon name="bell" style={styles.menuBtnText} />
                  {hasUnread && <View style={styles.notifDot} />}
                </TouchableOpacity>
                {/* ⚙️ menu button (was ⋮ until 2026-11-24 — the user: "the ... menu should be replaced with the <gear> everywhere").
                    Off while My Uploads, select / delete mode or an upload is on (2026-11-07, the user's "Yes"). */}
                <TouchableOpacity ref={menuBtnRef} style={[styles.menuBtn, (myUploadsFilter || selectMode || deleteMode || bgUploading) && { opacity: 0.35 }]} disabled={myUploadsFilter || selectMode || deleteMode || bgUploading} onPress={() => {
                  menuBtnRef.current?.measure((_x: number, _y: number, width: number, height: number, pageX: number, pageY: number) => {
                    // 2026-12-13 (overnight Q12, the user: "Yes to all"): 4 points below the button, like Home (D55).
                    setMenuBtnLayout({ top: pageY + height + 4, right: SCREEN_WIDTH - pageX - width });
                    setMenuVisible(true);
                  });
                }}>
                  <AppIcon name="gear" style={styles.menuBtnText} />
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.eventHeaderBody}>
              <Text style={styles.eventName}>{params.name || 'Event'}</Text>
              {/* 2026-12-16 (the user: "Yes to all"): everyone sees that the event is
                  Complete Event Photos — the My Events mark's look. */}
              {photographersPhotos && <Text style={styles.eventTypeMark}>{ALBUM_EVENT_NAME}</Text>}
              {joinCode ? <Text style={styles.eventCode}>Event Code: {joinCode}</Text> : null}
              {expiresAt && (
                <Text style={styles.eventMeta}>
                  Event expires {formatDate(expiresAt)}
                  {/* 2026-12-15 (#96): no photo total here for a guest who is not shown every photo */}
                  {total > 0 && !ppHidden ? ` · ${total} photo${total !== 1 ? 's' : ''}` : ''}
                </Text>
              )}
              {/* 2026-12-15 (#96, the user: "Yes to all"): a guest in a Complete event
                  photos event who is not shown every photo — found photos: "<all> in
                  Photo Gallery · <n> Your photos"; no selfie yet: "<all> in Photo
                  Gallery"; Find My Photos off: no count. */}
              {ppHidden && photoVisibility !== 'none' && (eventPhotoCount ?? 0) > 0 && (
                <Text style={styles.eventMetaSub}>
                  {eventPhotoCount} in Photo Gallery{photoVisibility === 'mine' && myPhotoCount !== null ? ` · ${myPhotoCount} Your photos` : ''}
                </Text>
              )}
              {!ppHidden && hdrMain > 0 && hdrOther > 0 && (
                <Text style={styles.eventMetaSub}>
                  {hdrMain} in Photo Gallery · {hdrOther} in Other Photos
                </Text>
              )}
            </View>
          </View>
        );
      }

      case 'expiry_banner':
        return (
          <View style={styles.expiryBanner}>
            <Text style={styles.expiryText}>
              {/* After expiry only the Organiser and Admins can open the event,
                  so the wording is theirs (2026-10-30, the user's yes). The old
                  line promised photos "will be removed" — nothing removes them. */}
              {isEventExpired
                ? userRole === 'organiser'
                  ? `This event expired on ${formatDate(expiresAt)}.\nGuests can no longer open it. You can still view, delete, upload and download photos.`
                  : userRole === 'coadmin'
                  ? `This event expired on ${formatDate(expiresAt)}.\nGuests can no longer open it. You can still view and download photos.`
                  : `This event expired on ${formatDate(expiresAt)}.`
                : daysLeft === 0
                ? `This event closes today (${formatDate(expiresAt)}).\nDownload your photos before then.`
                : `This event closes on ${formatDate(expiresAt)}.\nDownload your photos before then.`}
            </Text>
          </View>
        );

      case 'upload_card':
        if (bgUploading) {
          return (
            <View style={[styles.uploadOverlayCard, { marginHorizontal: sz(16), marginBottom: sz(12), width: undefined }]}>
              <View style={styles.uploadOverlayHeader}>
                <Text style={styles.uploadOverlayTitle}>
                  {bgUploadProgress.total === 0 ? 'Scanning gallery…' : 'Uploading photos'}
                </Text>
                {!bgCancelRequested ? (
                  <TouchableOpacity onPress={askCancelUpload}>
                    <Text style={styles.uploadOverlayCancel}>Cancel</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.uploadOverlaySub}>Cancelling…</Text>
                )}
              </View>
              <Text style={styles.uploadOverlaySub}>
                {bgUploadProgress.total > 0
                  ? `${bgUploadProgress.current} of ${bgUploadProgress.total} uploaded`
                  : 'You can use the app while photos upload'}
              </Text>
              <View style={styles.progressBg}>
                <View style={[styles.progressFill, {
                  width: `${bgUploadProgress.total > 0 ? Math.round((bgUploadProgress.current / bgUploadProgress.total) * 100) : 0}%` as any,
                }]} />
              </View>
              <Text style={styles.uploadOverlayPct}>
                {bgUploadProgress.total > 0 ? Math.round((bgUploadProgress.current / bgUploadProgress.total) * 100) : 0}% complete — keep the app open
              </Text>
            </View>
          );
        }
        return (
          <View style={styles.uploadCard}>
            {viewOnly && !isAdmin ? (
              <TouchableOpacity style={[styles.uploadBtn, { opacity: 0.4 }]} disabled>
                <Text style={styles.uploadBtnText}>View Only Event</Text>
              </TouchableOpacity>
            ) : ppGuest ? (
              // Photographer's photos event: a guest's Upload stays in place, greyed.
              <TouchableOpacity style={[styles.uploadBtn, { opacity: 0.4 }]} disabled>
                <Text style={styles.uploadBtnText}>Upload Photos</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={[styles.uploadBtn, (selectMode || deleteMode || myUploadsFilter) && { opacity: 0.5 }, uploadsClosed && { opacity: 0.4 }]} onPress={() => { if (loading) return; /* not while the photos load (2026-12-18) — the button keeps its look */ requestAppPermission('gallery', showUploadOptions, userMobile ?? params.adminPhone ?? null); }} disabled={selectMode || deleteMode || myUploadsFilter || uploadsClosed}>
                <Text style={styles.uploadBtnText}>Upload Photos</Text>
              </TouchableOpacity>
            )}
            <Text style={styles.uploadHint}>
              {viewOnly && !isAdmin
                ? 'The Organiser has disabled uploads for this event.'
                : ppGuest
                ? 'Only the Organiser and Admins upload in this event.'
                : uploadsClosed
                  ? 'Uploads are closed for this event'
                  : `Max ${UPLOAD_BATCH_LIMIT} photos per batch.\nKeep the app open while uploading.`}
            </Text>
            {deleteClosedHint && (
              <Text style={styles.uploadHint}>{deleteClosedHint}</Text>
            )}
            {/* Every event while Find My Photos is on (2026-11-11, the user's
                wording) — not for a Complete event photos guest whose photos are
                not shown to all: their gallery message already says it. */}
            {/* 2026-12-16 (the user: "Yes to all"): the line below shortened to fit one line. [Was: "Find your photos with a selfie: ⚙️ → My Settings → Find My Photos".] */}
            {findMyPhotosEnabled && !(ppGuest && photoVisibility !== 'all') && (
              <Text style={styles.uploadHint}>Find your photos: ⚙️ → My Settings → Find My Photos</Text>
            )}
            {uploadSummary && (
              <Text style={styles.uploadSummary}>{uploadSummary}</Text>
            )}
          </View>
        );

      case 'select_photos_btn':
        // ⭐ 2026-12-14 (the user: "Yes for all 3" — the Samsung blank screens): the
        // boxes below (this row, the select bar and the section heading) are
        // collapsable={false}, so each stays a real Android view at all times. Without
        // it React Native removes a fully visible box (opacity 1) and recreates it when
        // hidden (opacity 0); pinning / unpinning while a layout update for it was still
        // on its way left Android unable to find it ("Unable to find viewState") = blank.
        // ⭐ 2026-12-08 ([event-scroll-change] point 1, the user's "Yes"): the row
        // stays pinned on top once scrolled past (its pinned copy is drawn above the
        // list); this one is hidden meanwhile so it never shows twice.
        return (
          <View collapsable={false} style={{ opacity: selectBarSticky ? 0 : 1 }}>
            {renderActionRow({ paddingTop: 0 })}
          </View>
        );

      case 'select_bar':
        return (
          <View collapsable={false} style={{ opacity: selectBarSticky ? 0 : 1 }}>
            {renderSelectBar()}
          </View>
        );

      case 'section_header':
        return (
          <View collapsable={false} style={{ opacity: stickySection === item.section ? 0 : 1 }}>
            <SectionHeader
              section={item.section}
              items={withoutReported(item.section === 'main'
                ? (deleteMode && myUploadsFilter && userMobile ? photos.filter(p => p.uploaded_by_mobile === userMobile) : deleteMode && !isAdmin && userMobile ? photos.filter(p => p.uploaded_by_mobile === userMobile) : deleteMode && isCoadmin ? photos.filter(p => p.uploaded_by_mobile !== ownerPhone && !coadminPhones.has(p.uploaded_by_mobile)) : myUploadsFilter && userMobile ? photos.filter(p => p.uploaded_by_mobile === userMobile) : photos)
                : (deleteMode && myUploadsFilter && userMobile ? otherPhotos.filter(p => p.uploaded_by_mobile === userMobile) : deleteMode && !isAdmin && userMobile ? otherPhotos.filter(p => p.uploaded_by_mobile === userMobile) : deleteMode && isCoadmin ? otherPhotos.filter(p => p.uploaded_by_mobile !== ownerPhone && !coadminPhones.has(p.uploaded_by_mobile)) : myUploadsFilter && userMobile ? otherPhotos.filter(p => p.uploaded_by_mobile === userMobile) : otherPhotos))}
              selectMode={selectMode}
              deleteMode={deleteMode}
              uploading={bgUploading}
              selected={selected}
              onGroupToggle={selectGroup}
              isCoadmin={isCoadmin}
              isAdmin={isAdmin}
              sortOrder={sortOrder}
              groupByDate={groupByDate}
              myUploadsFilter={myUploadsFilter}
              showMyUploadsOnOther={item.section === 'other' && (photos.length === 0 || (myUploadsFilter && !!userMobile && !photos.some(p => p.uploaded_by_mobile === userMobile)))}
              hideMyUploads={viewOnly && !isAdmin}
              photographerOrder={photographersPhotos}
              myUploadsDisabled={ppGuest}
              newCount={item.section === 'main' ? newMainCount : newOtherCount}
              onMyUploadsToggle={() => {
                if (!myUploadsFilter && (selectMode || deleteMode)) exitSelectMode();
                if (!myUploadsFilter) {
                  freshListAtTop(); // one step: a fresh list at the top (2026-12-09) [was: top, then the filter 0.1 s later]
                  setMyUploadsFilter(true);
                } else {
                  // My Uploads OFF (2026-12-09, the user: "Yes for all 3"): every photo is
                  // already here — show them at once, then refresh only if photos were
                  // added or removed (keeps the New marks). [Was: always loadPhotos().]
                  const shown = shownIds();
                  freshListAtTop(); // one step: a fresh list at the top (2026-12-09)
                  setMyUploadsFilter(false);
                  void refreshIfChanged(shown);
                }
              }}
            />
          </View>
        );

      case 'date_header': {
        const datePhotos = myUploadsFilter ? item.photos.filter(p => p.uploaded_by_mobile === userMobile) : item.photos;
        const allDateSelected = datePhotos.length > 0 && datePhotos.every(p => selected.has(p.id));
        return (
          <View style={styles.dateHeaderRow}>
            {(selectMode || deleteMode) && (
              <TouchableOpacity onPress={() => selectGroup(datePhotos, !allDateSelected)} style={styles.dateHeaderCircle}>
                <DateCircle selected={allDateSelected} />
              </TouchableOpacity>
            )}
            <Text style={styles.dateHeaderText}>{item.date}</Text>
          </View>
        );
      }

      case 'photo_row':
        return (
          <View style={styles.photoRow}>
            {item.photos.map((p, ci) => renderThumb(p, item.startIndex + ci, item.section))}
            {item.photos.length < 3 && Array(3 - item.photos.length).fill(null).map((_, k) => (
              <View key={`e${k}`} style={{ width: THUMB_SIZE }} />
            ))}
          </View>
        );

      case 'loading':
        return <View style={styles.empty}><WaitLine small onCancel={cancelLoading} /></View>;

      case 'empty':
        // The list could not be loaded (2026-12-18, the user: "Yes to all"): never
        // "No photos yet" — the event may have many photos.
        if (listFailed) {
          return (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>Couldn't load photos.</Text>
              <Text style={styles.emptySub}>Check your connection.</Text>
              <TouchableOpacity onPress={() => loadPhotos(true)} style={{ marginTop: sz(14) }}>
                <Text style={[styles.emptySub, { color: Colors.accent, fontWeight: '700' }]}>Try again</Text>
              </TouchableOpacity>
            </View>
          );
        }
        // ⭐ Complete event photos with NO photos at all (2026-11-11, the
        // user's "Yes"): the same line for everyone, from the server's count.
        if (photographersPhotos && eventPhotoCount === 0) {
          return (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>No photos uploaded yet.</Text>
              <Text style={styles.emptySub}>{isAdmin ? 'Upload the event\'s photos to share them with guests.' : 'Photos will appear here once they are added.'}</Text>
            </View>
          );
        }
        // ⭐ Photographer's photos event, a guest (2026-11-11, the user's
        // decisions): say WHY the list is empty — never a bare empty gallery.
        if (ppGuest && photoVisibility === 'none') {
          return (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>The Organiser hasn't shared photos with guests yet.</Text>
            </View>
          );
        }
        if (ppGuest && photoVisibility === 'selfie_needed') {
          return (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>Take a selfie in Find My Photos to see the photos you are in.</Text>
              <Text style={styles.emptySub}>Open ⚙️ → My Settings → Find My Photos.</Text>
            </View>
          );
        }
        if (ppGuest && photoVisibility === 'mine') {
          return (
            <View style={styles.empty}>
              {/* A selfie was taken: the guest's photos are shown ONLY in Find
                  My Photos (2026-11-11, the user) — this screen points there. */}
              <Text style={styles.emptyText}>Your photos are in Find My Photos.</Text>
              <Text style={styles.emptySub}>Open ⚙️ → My Settings → Find My Photos.</Text>
            </View>
          );
        }
        return (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No photos yet.</Text>
            <Text style={styles.emptySub}>Be the first to upload!</Text>
          </View>
        );

      case 'delete_empty':
        return (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No photos to delete.</Text>
            {/* Because of reports: nothing more (S5) — any reason would be untrue
                or hint at a report. */}
            {!item.onlyReported && (
              <Text style={styles.emptySub}>
                {isCoadmin
                  ? "All photos here were uploaded by the Organiser or other Admins, which you cannot delete."
                  : "You can only delete photos you uploaded. You haven't uploaded any photos to this event yet."}
              </Text>
            )}
          </View>
        );

      case 'my_uploads_empty':
        return (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No uploads yet.</Text>
            <Text style={styles.emptySub}>You haven't uploaded any photos to this event yet.</Text>
          </View>
        );

      default:
        return null;
    }
  }

  const currentPhoto = lightboxPhotos[lightboxIndex];
  shownPhotoIdRef.current = lightboxVisible && currentPhoto ? currentPhoto.id : null; // G2 #12
  const currentUrls = currentPhoto ? photoUrls[currentPhoto.id] : null;
  const lightboxImageUrl = currentUrls?.displayUrl ?? currentUrls?.url ?? null;

  const skippedPhotoList = useMemo(() => {
    const allPhotos = [...photos, ...otherPhotos];
    return skippedIds.map(id => allPhotos.find(p => p.id === id)).filter(Boolean) as Photo[];
  }, [skippedIds, photos, otherPhotos]);

  // [Was, until 2026-12-18: `if (loading)` → the whole screen replaced by a black page
  // with a small spinner. Now the photo area alone shows it (the list builder above).]

  // The close button again, this time drawn ON the busy cover — the user's own
  // idea, and better than the three attempts before it. A child of the topmost
  // view receives taps BY DEFINITION, so there is no layer number to get wrong,
  // which is exactly how the first attempt failed.
  //
  // It lands precisely on top of the header's close because the header starts
  // at insets.top + 12 and every chip in that row is now exactly 31 tall, so
  // the row's top IS the button's top. The header's copy is made invisible
  // while busy rather than removed, so the row does not reshuffle underneath.

  return (
    <SafeAreaView style={styles.container}>
      {/* Bulk delete — the same overlay the lightbox uses, at screen level */}
      {deletingBulk && (
        <View style={[styles.lbDeletingOverlay, { zIndex: 200 }]}>
          <ActivityIndicator size="large" color={Colors.accent} />
          <Text style={styles.lbDeletingText}>Deleting...</Text>
        </View>
      )}
      {/* Download progress overlay */}
      {downloadingBulk && (
        <View style={styles.uploadOverlay}>
          <View style={styles.uploadOverlayCard}>
            <View style={styles.uploadOverlayHeader}>
              {/* ⛔ The title must match the PHASE, not the job. While the
                  server builds the zip nothing is downloading yet, and the
                  body already says "Preparing ZIP…" — a title saying
                  "Downloading" contradicted it for the ~50s that takes.
                  Reported by the user 2026-10-18. The same line exists on
                  guest-uploads.tsx and my-photos.tsx and on the website:
                  change all four together. [[feedback-event-screen-is-master]] */}
              <Text style={styles.uploadOverlayTitle}>
                {downloadMode === 'zip'
                  ? (zipBytes ? 'Downloading ZIP' : 'Preparing ZIP')
                  : 'Downloading'}
              </Text>
              {/* ⛔ All three, in this order. The flag alone was the bug:
                  it is only read between parts, so during a part it did
                  nothing and on the last part nothing at all. */}
              <TouchableOpacity onPress={askStopDownload}>
                <Text style={styles.uploadOverlayCancel}>Cancel</Text>
              </TouchableOpacity>
            </View>
            {downloadMode === 'zip' ? (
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
                  {/* ⚠ +1 and capped: `current` counts photos FINISHED, so
                      without this the dialog opens on "photo 0 of 5" and never
                      shows "5 of 5" while the last one is actually running.
                      my-photos.tsx had this right and event.tsx did not —
                      found by diffing the two overlays, 2026-10-17. */}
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

      {/* Missing-from-download viewer — the shared one (components/SkippedPhotosViewer.tsx,
          2026-12-07, [universal-zip] (a)); was this screen's own Modal. */}
      <SkippedPhotosViewer
        visible={skippedViewerVisible}
        photos={skippedPhotoList.map(p => ({ id: p.id, name: p.original_filename, thumbUrl: photoUrls[p.id]?.thumbUrl ?? null }))}
        retryCount={skippedIds.length}
        onRetry={() => { setSkippedViewerVisible(false); downloadAsZip(skippedIds); }}
        onClose={() => setSkippedViewerVisible(false)}
      />

      {/* Duplicate Viewer */}
      <Modal visible={duplicateViewerVisible} animationType="slide" onRequestClose={() => setDuplicateViewerVisible(false)}>
        <View style={[styles.container, { paddingBottom: insets.bottom }]}>
          {(() => {
            // Duplicates first, then upgrades, each numbered within its own
            // type — matched to the website (src/components/DuplicateViewer.tsx),
            // the user's choice on 2026-10-08. Ordered here rather than where
            // duplicateResults is set, so the four sources (two upload paths
            // and two notification replays) all behave the same.
            // Last (2026-12-01): photos refused because the Organiser removed them.
            const ordered = [
              ...duplicateResults.filter(r => r.status !== 'upgraded' && r.status !== 'removed'),
              ...duplicateResults.filter(r => r.status === 'upgraded'),
              ...duplicateResults.filter(r => r.status === 'removed'),
            ];
            const removedCount = ordered.filter(r => r.status === 'removed').length;
            const upgradedCount = ordered.filter(r => r.status === 'upgraded').length;
            const duplicateCount = ordered.length - upgradedCount - removedCount;
            const cur = ordered[duplicateViewerIndex];
            const isUpgrade = cur?.status === 'upgraded';
            const isRemoved = cur?.status === 'removed';
            const existingThumbUrl = cur?.existingPhotoId
              ? photoUrls[cur.existingPhotoId]?.thumbUrl ?? photoUrls[cur.existingPhotoId]?.displayUrl
              : null;
            // 2026-12-05 (the user: "Yes"): a gallery photo deleted since the upload
            // never gets an address (the server skips deleted photos), so the box
            // stayed empty. Gone from both lists → say so; otherwise a spinner
            // until the picture arrives. Both centred in the box.
            const existingGone = !!cur?.existingPhotoId && !loading
              && !photos.some(p => p.id === cur.existingPhotoId)
              && !otherPhotos.some(p => p.id === cur.existingPhotoId);
            return (
              <>
                <View style={[styles.skippedHeader, { paddingTop: insets.top + 12 }]}>
                  <Text style={styles.skippedTitle}>
                    {isRemoved
                      ? `Not uploaded ${duplicateViewerIndex - duplicateCount - upgradedCount + 1} of ${removedCount}`
                      : isUpgrade
                      ? `Upgraded ${duplicateViewerIndex - duplicateCount + 1} of ${upgradedCount}`
                      : `Duplicate ${duplicateViewerIndex + 1} of ${duplicateCount}`}
                  </Text>
                  <TouchableOpacity onPress={() => setDuplicateViewerVisible(false)}>
                    <Text style={styles.skippedClose}>×</Text>
                  </TouchableOpacity>
                </View>
                {cur && (
                  isRemoved ? (
                    <View style={styles.dupBodyUpgrade}>
                      <Image source={{ uri: cur.uri }} style={styles.dupUpgradePhoto} resizeMode="contain" />
                      <Text style={styles.dupUpgradeMsg}>{REMOVED_UPLOAD_TEXT}</Text>
                    </View>
                  ) : isUpgrade ? (
                    <View style={styles.dupBodyUpgrade}>
                      <Text style={styles.dupUpgradeLabel}>Higher quality version saved</Text>
                      <Image source={{ uri: cur.uri }} style={styles.dupUpgradePhoto} resizeMode="contain" />
                      <Text style={styles.dupUpgradeMsg}>Replaced a lower quality WhatsApp copy already in Other Photos</Text>
                    </View>
                  ) : (
                    <View style={styles.dupBody}>
                      <Text style={styles.dupSectionLabel}>Already in gallery</Text>
                      <View style={styles.dupThumbCard}>
                        {/* Gone is checked FIRST: a picture loaded earlier in this
                            app session must not show a photo deleted since. */}
                        {existingGone
                          ? <View style={styles.dupThumbPlaceholder}><Text style={styles.dupGoneText}>This photo is no longer in the gallery. It was deleted after your upload.</Text></View>
                          : existingThumbUrl
                          ? <Image source={{ uri: existingThumbUrl }} style={styles.dupThumb} resizeMode="contain" />
                          : <View style={styles.dupThumbPlaceholder}><ActivityIndicator color={Colors.accent} /></View>
                        }
                      </View>
                      <Text style={styles.dupSectionLabel}>You uploaded</Text>
                      <View style={styles.dupThumbCard}>
                        <Image source={{ uri: cur.uri }} style={styles.dupThumb} resizeMode="contain" />
                      </View>
                    </View>
                  )
                )}
                <View style={styles.skippedNav}>
                  <TouchableOpacity
                    style={[styles.skippedNavBtn, duplicateViewerIndex === 0 && { opacity: 0.3 }]}
                    onPress={() => setDuplicateViewerIndex(i => Math.max(0, i - 1))}
                    disabled={duplicateViewerIndex === 0}
                  >
                    <Text style={styles.skippedNavBtnText}>‹ Previous</Text>
                  </TouchableOpacity>
                  {duplicateViewerIndex < ordered.length - 1 ? (
                    <TouchableOpacity style={styles.skippedNavBtn} onPress={() => setDuplicateViewerIndex(i => i + 1)}>
                      <Text style={styles.skippedNavBtnText}>Next ›</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity style={styles.skippedNavBtn} onPress={() => setDuplicateViewerVisible(false)}>
                      <Text style={styles.skippedNavBtnText}>Done</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </>
            );
          })()}
        </View>
      </Modal>

      {/* Failed Uploads Viewer */}
      {failedViewerVisible && (
        <View style={styles.uploadOverlay}>
          <View style={[styles.uploadOverlayCard, styles.failedViewerCard]}>
            <View style={styles.uploadOverlayHeader}>
              <Text style={styles.uploadOverlayTitle}>{failedResults.length} photo{failedResults.length > 1 ? 's' : ''} failed to upload</Text>
              <TouchableOpacity onPress={() => setFailedViewerVisible(false)}>
                <Text style={styles.skippedClose}>×</Text>
              </TouchableOpacity>
            </View>
            {/* The photos scroll; the title, × and the buttons always stay in view (2026-12-19, the user: "yes,
                finish all three"). Before, about 10 failed photos pushed Retry out of the box. A list, so only
                the photos on screen are loaded (Upload by date has no limit on how many can fail). */}
            <FlatList
              data={failedResults}
              keyExtractor={(_, idx) => String(idx)}
              numColumns={3}
              style={styles.failedGrid}
              columnWrapperStyle={styles.failedGridRow}
              contentContainerStyle={styles.failedGridRow}
              renderItem={({ item: r }) => <Image source={{ uri: r.uri }} style={styles.failedThumb} resizeMode="cover" />}
            />
            <ButtonRow style={styles.failedActions}>
              {/* The quiet button left, the main one right in gold, as everywhere (2026-12-19, the user). */}
              <TouchableOpacity
                style={styles.failedDismissBtn}
                onPress={() => setFailedViewerVisible(false)}
              >
                <Text style={styles.failedDismissText}>Dismiss</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.failedRetryBtn}
                onPress={() => {
                  tripLine({ kind: 'button', op: 'upload-retry', scr: 'event' }); // ⏱ TRIP LOG
                  setFailedViewerVisible(false);
                  handleUpload('gallery', failedAssetsRef.current, failedRefusedRef.current, failedNotifIdRef.current);
                }}
              >
                <Text style={styles.failedRetryText}>Retry</Text>
              </TouchableOpacity>
            </ButtonRow>
          </View>
        </View>
      )}

      {/* Full-screen photo — the ONE shared piece (components/PhotoLightbox.tsx,
          2026-11-08). Delete shows only when this photo may be deleted. */}
      <PhotoLightbox
        visible={lightboxVisible}
        onClose={() => setLightboxVisible(false)}
        items={lightboxPhotos}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
        getKey={p => p.id}
        getUri={p => photoUrls[p.id]?.displayUrl ?? photoUrls[p.id]?.url ?? null}
        onLoadingChange={l => { imageLoadingRef.current = l; setImageLoading(l); perfView.fullLoading(l); /* ⏱ PERF */ }}
        busy={deletingPhoto ? 'delete' : downloadingPhoto ? 'download' : sharingPhoto ? 'share' : null}
        actions={{
          canDelete: !!(canDelete && !reportMarks[currentPhoto?.id ?? '']?.no_delete && (
                  (isAdmin && !(userRole === 'coadmin' && (currentPhoto?.uploaded_by_mobile === ownerPhone || coadminPhones.has(currentPhoto?.uploaded_by_mobile ?? '')))) ||
                  (!isAdmin && currentPhoto != null && userPhotoIds.has(currentPhoto.id))
                )),
          onDelete: () => { if (currentPhoto) handleDeletePhoto(currentPhoto.id); },
          onDownload: () => { if (currentPhoto) { const id = currentPhoto.id; requestAppPermission('gallery', () => handleDownloadPhoto(id), userMobile ?? params.adminPhone ?? null); } },
          onShare: () => { if (currentPhoto) handleSharePhoto(currentPhoto.id); },
        }}
        caption={{ uploadedBy: currentPhoto?.uploaded_by_name, takenAt: currentPhoto?.taken_at }}
        report={reportButton(currentPhoto && {
          id: currentPhoto.id,
          mine: userMobile ? currentPhoto.uploaded_by_mobile === userMobile : undefined,
        })}
        covered={reportOpen || reviewOpen}
        onBack={() => { if (!backTopRef.current()) setLightboxVisible(false); }}
        overlays={<>{lightboxVisible && primingOverlay}{lightboxVisible && reportOverlay}{lightboxVisible && reviewOverlay}{alertOverlay}</>}
      />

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
            key={listKey} /* drawn fresh at the top when delete mode / My Uploads switch (2026-12-09) */
            ref={flatListRef}
            data={listData}
            keyExtractor={item => item.key}
            renderItem={renderItem}
            extraData={flatListExtraData}
            estimatedItemSize={130}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={VIEWABILITY_CONFIG}
            onScroll={scrollHandlersRef.current[listKey]} /* only THIS list's reports (2026-12-09) */
            renderScrollComponent={uiAutoScroll.ScrollComponent} /* 2026-12-09 trial: the UI-thread scroll view */
            getItemType={(item: ListItem) => item.type} /* 2026-12-09: each row's kind, so the list guesses unseen rows' heights per kind — the real fix for Top stopping short */
            onContentSizeChange={(_w: number, h: number) => { contentHeightRef.current = h; }}
            scrollEventThrottle={16}
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            contentContainerStyle={{ paddingBottom: sz(48) }}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={async () => {
                  tripLine({ kind: 'button', op: 'pull-refresh', scr: 'event' }); // ⏱ TRIP LOG
                  exitSelectMode(true);
                  setRefreshing(true);
                  setNewlyUploadedIds(new Set());
                  setUploadSummary(null);
                  await loadPhotos();
                  setRefreshing(false);
                }}
                tintColor={Colors.accent}
              />
            }
          />
        </GestureDetector>
        {selectBarSticky && (
          <View style={styles.stickySelectBar} onLayout={e => { const h = e.nativeEvent.layout.height; selectBarHeightRef.current = h; setSelectBarHeight(h); }}>
            {/* ⭐ 2026-12-08 ([event-scroll-change] point 1): pinned in every mode —
                the Delete / Download row, or the select bar once one is tapped. */}
            {selectMode || deleteMode ? renderSelectBar() : renderActionRow({ backgroundColor: Colors.background })}
          </View>
        )}
        <ScrollTopButton
          visible={showScrollTop}
          bottom={insets.bottom + 4}
          onPress={() => flatListRef.current?.scrollToOffset({ offset: 0, animated: true })}
        />
        {stickySection && (
          <View style={[styles.stickySectionHeader, {
            top: selectBarSticky ? selectBarHeight : 0,
          }]}>
            <SectionHeader
              section={stickySection}
              items={withoutReported(stickySection === 'main'
                ? (deleteMode && myUploadsFilter && userMobile ? photos.filter(p => p.uploaded_by_mobile === userMobile) : deleteMode && !isAdmin && userMobile ? photos.filter(p => p.uploaded_by_mobile === userMobile) : deleteMode && isCoadmin ? photos.filter(p => p.uploaded_by_mobile !== ownerPhone && !coadminPhones.has(p.uploaded_by_mobile)) : myUploadsFilter && userMobile ? photos.filter(p => p.uploaded_by_mobile === userMobile) : photos)
                : (deleteMode && myUploadsFilter && userMobile ? otherPhotos.filter(p => p.uploaded_by_mobile === userMobile) : deleteMode && !isAdmin && userMobile ? otherPhotos.filter(p => p.uploaded_by_mobile === userMobile) : deleteMode && isCoadmin ? otherPhotos.filter(p => p.uploaded_by_mobile !== ownerPhone && !coadminPhones.has(p.uploaded_by_mobile)) : myUploadsFilter && userMobile ? otherPhotos.filter(p => p.uploaded_by_mobile === userMobile) : otherPhotos))}
              selectMode={selectMode}
              deleteMode={deleteMode}
              uploading={bgUploading}
              selected={selected}
              onGroupToggle={selectGroup}
              isCoadmin={isCoadmin}
              isAdmin={isAdmin}
              sortOrder={sortOrder}
              groupByDate={groupByDate}
              myUploadsFilter={myUploadsFilter}
              showMyUploadsOnOther={stickySection === 'other' && (photos.length === 0 || (myUploadsFilter && !!userMobile && !photos.some(p => p.uploaded_by_mobile === userMobile)))}
              hideMyUploads={viewOnly && !isAdmin}
              photographerOrder={photographersPhotos}
              myUploadsDisabled={ppGuest}
              newCount={stickySection === 'main' ? newMainCount : newOtherCount}
              onMyUploadsToggle={() => {
                if (!myUploadsFilter && (selectMode || deleteMode)) exitSelectMode();
                if (!myUploadsFilter) {
                  freshListAtTop(); // one step: a fresh list at the top (2026-12-09) [was: top, then the filter 0.1 s later]
                  setMyUploadsFilter(true);
                } else {
                  // My Uploads OFF (2026-12-09, the user: "Yes for all 3"): every photo is
                  // already here — show them at once, then refresh only if photos were
                  // added or removed (keeps the New marks). [Was: always loadPhotos().]
                  const shown = shownIds();
                  freshListAtTop(); // one step: a fresh list at the top (2026-12-09)
                  setMyUploadsFilter(false);
                  void refreshIfChanged(shown);
                }
              }}
            />
          </View>
        )}
      </View>

      {/* Three-dot menu dropdown */}
      <Modal visible={menuVisible} transparent animationType="fade" onRequestClose={() => setMenuVisible(false)}>
        <TouchableOpacity style={styles.menuOverlay} activeOpacity={1} onPress={() => setMenuVisible(false)}>
          <View style={[styles.menuDropdown, menuBtnLayout ? { top: menuBtnLayout.top, right: menuBtnLayout.right } : {}]}>
            {/* ⭐ ⚙️ MENU (was ⋮ until 2026-11-24; layout 2026-11-10, the user's): My Settings · Manage
                Guests (Organiser + Admins) · Recycle bin. Photo order and Find
                My Photos moved INTO My Settings. Memory: project_event_menu.md. */}
            <TouchableOpacity style={[styles.menuItem, (selectMode || deleteMode) && { opacity: 0.4 }]} disabled={selectMode || deleteMode} onPress={() => { setMenuVisible(false); setPhotoOrderOpen(false); setMySettingsVisible(true); }}>
              <Text style={styles.menuItemText}>My Settings</Text>
            </TouchableOpacity>
            {isAdmin && (
              <TouchableOpacity style={styles.menuItem} onPress={() => { setMenuVisible(false); router.push({ pathname: '/manage-guests', params: { slug, adminPhone: userMobile ?? params.adminPhone ?? '', viewerRole: userRole === 'organiser' ? 'organiser' : 'coadmin', userMobile: userMobile ?? '', eventName: params.name ?? '' } }); }}>
                <Text style={styles.menuItemText}>Manage Guests</Text>
              </TouchableOpacity>
            )}
            {/* ⭐ RECYCLE BIN (2026-10-30, the user's yes) — for everyone; each
                person sees only the photos THEY moved there, for 30 days. */}
            <TouchableOpacity style={[styles.menuItem, (selectMode || deleteMode) && { opacity: 0.4 }]} disabled={selectMode || deleteMode} onPress={() => {
              setMenuVisible(false);
              router.push({ pathname: '/recycle-bin', params: { slug, eventName: params.name ?? '' } });
            }}>
              <Text style={styles.menuItemText}>Recycle bin</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {preparingUpload && (
        <View style={styles.preparingCover}>
          <ActivityIndicator size="large" color="#F5C842" />
          <Text style={styles.preparingText}>Preparing…</Text>
        </View>
      )}

      {!lightboxVisible && reviewOverlay}
      {/* Point 41: the Find My Photos check — drawn on the screen (not a Modal), Cancel stops waiting. */}
      {fmpChecking && <LogoWait onCancel={() => { fmpCheckRef.current++; setFmpChecking(false); }} />}
      {alertOverlay}
      {logoCover && <LogoScreen />}

      {/* ⭐ MY SETTINGS page (2026-11-10, the user's layout and order): Photo
          order → Reported Photos (when built, always shown) → Find My Photos
          (while on) → Trusted Circle (when built, while on, not the Organiser).
          Replaces the old Sort box. Photo order applies + is saved at once (the
          same saved choice as before). Safe area by insets (RULES D33). */}
      <Modal visible={mySettingsVisible} animationType="slide" onRequestClose={() => setMySettingsVisible(false)}>
        {/* ⭐ Built from the shared components/SettingsRows.tsx — Home's rows
            and fonts, Home's 24 side margin (the user, 2026-11-10). Any new
            row added here is one of those pieces, so it always matches Home. */}
        <View style={[styles.mySettingsScreen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <SettingsHeader title="My Settings" onBack={() => setMySettingsVisible(false)} />

          {/* Photo order: tap to slide open; gold ✓ on the order in use; a tap
              applies and remembers it at once. */}
          {/* Photographer's photos event (2026-11-11, the user): no order
              choice — the row stays in place, greyed, with the reason. */}
          <View style={photographersPhotos ? { opacity: 0.4 } : undefined} pointerEvents={photographersPhotos ? 'none' : 'auto'}>
          {/* 2026-12-15 (the user: "Yes" ×5): in a Complete event photos event the
              reason sits INSIDE the same greyed box, under a thin line, like
              "Allowed Guests (n)" under "Invite only event" (grey, no ›). */}
          <ExpandRow label="Photo order" open={photographersPhotos ? false : photoOrderOpen} onToggle={() => setPhotoOrderOpen(o => !o)}
            footer={photographersPhotos ? <CardFooterText label="Shown in file-name order" /> : undefined}>
            {(['asc', 'desc'] as const).map(mode => (
              <SubRow key={mode} label={mode === 'asc' ? 'Oldest first' : 'Newest first'}
                mark={sortOrder === mode ? 'tick' : 'none'}
                onPress={() => {
                  tripLine({ kind: 'button', op: 'sort-' + mode, scr: 'event' }); // ⏱ TRIP LOG (the tap itself, not the order restored on open)
                  setSortOrder(mode);
                  SecureStore.setItemAsync('gallery_sort_order', mode);
                }} />
            ))}
          </ExpandRow>
          </View>

          {/* ⭐ Reported Photos (2026-11-30): always here, for everyone. */}
          <NavRow label="Reported Photos" onPress={() => { reopenSettingsRef.current = true; openReportedPhotos(); }} />

          {findMyPhotosEnabled && (
            <NavRow label="Find My Photos" onPress={async () => {
              // Close first: the "getting ready" message is drawn on the Event
              // screen and would sit hidden behind this page.
              setMySettingsVisible(false);
              // B9.5 (2026-11-04, the user's yes): while many photos are still
              // being scanned, say so here — the camera does not open.
              await openFindMyPhotos();
            }} />
          )}
        </View>
      </Modal>

      {/* iOS date picker modal for Upload by date */}
      {showPhotoSelectModal && (() => {
        const SCREEN_WIDTH = Dimensions.get('window').width;
        const PHOTO_SIZE = Math.floor((SCREEN_WIDTH - 3) / 3);
        // ⚠ Count only the deselections that are STILL in the list. Flipping
        // the WhatsApp switch deliberately keeps deselections, so the set can
        // hold ids for photos no longer shown — subtracting those outright
        // under-reports the count (switch on, untick 5 WhatsApp photos, switch
        // off, and "5 of 10" would show when all 10 are in fact selected).
        const deselectedShowing = photoSelectAssets.reduce(
          (n, a) => n + (deselectedPhotoIds.has(a.id) ? 1 : 0), 0);
        const selectedCount = photoSelectAssets.length - deselectedShowing;
        // ⭐ ANDROID WITH THE THREE BUTTONS: black behind them, as on every other screen (2026-12-18).
        // React Native itself shades the buttons of a page drawn behind them (WindowUtil.kt), which on
        // white is a grey band; on black it cannot be seen. Swipe navigation (a thin bar) has no shade.
        const blackUnderButtons = Platform.OS === 'android' && insets.bottom >= 40;
        const dateLabel = photoSelectDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        return (
          <Modal animationType="slide" onRequestClose={() => setShowPhotoSelectModal(false)}
            // ANDROID ONLY (2026-12-17, the Look group, point 26; the user: "Yes to all"):
            // the white page also covers the top and bottom bars, so there is no grey band
            // at the bottom (the footer already keeps the Upload button above the bar).
            statusBarTranslucent={Platform.OS === 'android'}
            navigationBarTranslucent={Platform.OS === 'android'}>
            <View style={styles.photoSelectContainer}>
              {/* Android: just under the clock, as on the iPhone (2026-12-18; it was 56 + the clock bar — 56 already
                  stands for the iPhone's notch, so the header sat far too low). */}
              <View style={[styles.photoSelectHeader, Platform.OS === 'android' && { paddingTop: insets.top + 12 }]}>
                <TouchableOpacity onPress={() => setShowPhotoSelectModal(false)} style={styles.photoSelectCancel}>
                  <Text style={styles.photoSelectCancelText}>Cancel</Text>
                </TouchableOpacity>
                <View style={{ flex: 1, alignItems: 'center' }}>
                  <Text style={styles.photoSelectTitle}>{dateLabel}</Text>
                  <Text style={styles.photoSelectSubtitle}>
                    {photoSelectLoading ? 'Loading…' : `${selectedCount} of ${photoSelectAssets.length} selected`}
                  </Text>
                </View>
                <View style={{ width: sz(70) }} />
              </View>

              {/* Shown on Android too since 2026-12-14 (the user: "Yes for
                  all"): Android finds WhatsApp photos by the day they ARRIVED
                  (see collectAssetsForDate). Hidden on Android 2026-10-16 →
                  2026-12-14, when it searched by date taken and found nothing. */}
              {hasWhatsappAlbum && (
                <View style={styles.photoSelectFilterRow}>
                  <Text style={styles.photoSelectFilterLabel}>Include WhatsApp photos</Text>
                  <AppSwitch
                    value={includeWhatsapp}
                    onValueChange={toggleIncludeWhatsapp}
                    disabled={photoSelectLoading}
                    trackColor={{ false: '#e0e0e0', true: Colors.accent }}
                    thumbColor={Colors.white}
                  />
                </View>
              )}

              {photoSelectLoading ? (
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                  <ActivityIndicator size="large" color={Colors.accent} />
                </View>
              ) : photoSelectAssets.length === 0 ? (
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                  <Text style={styles.photoSelectEmpty}>No photos found for this date</Text>
                </View>
              ) : (
                <FlatList
                  data={photoSelectAssets}
                  keyExtractor={item => item.id}
                  numColumns={3}
                  renderItem={({ item }) => {
                    const isDeselected = deselectedPhotoIds.has(item.id);
                    return (
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => {
                          setDeselectedPhotoIds(prev => {
                            const next = new Set(prev);
                            if (next.has(item.id)) next.delete(item.id);
                            else next.add(item.id);
                            return next;
                          });
                        }}
                        style={{ width: PHOTO_SIZE, height: PHOTO_SIZE, margin: 0.5 }}
                      >
                        <Image source={{ uri: item.uri }} style={{ width: '100%', height: '100%' }} />
                        {isDeselected && (
                          <View style={styles.photoSelectOverlay} />
                        )}
                        {!isDeselected && (
                          <View style={styles.photoSelectCheck}>
                            <Text style={styles.photoSelectCheckText}>✓</Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    );
                  }}
                />
              )}

              <View style={[styles.photoSelectFooter, { paddingBottom: blackUnderButtons ? 16 : Math.max(insets.bottom + 16, 36) }]}>
                <TouchableOpacity
                  style={[styles.photoSelectUploadBtn, selectedCount === 0 && styles.photoSelectUploadBtnDisabled]}
                  disabled={selectedCount === 0 || photoSelectLoading}
                  onPress={() => {
                    setShowPhotoSelectModal(false);
                    startDateUpload(photoSelectDate, new Set(deselectedPhotoIds), includeWhatsapp, null, [...photoSelectFullRef.current]);
                  }}
                >
                  <Text style={styles.photoSelectUploadText}>
                    {selectedCount === 0 ? 'Upload' : `Upload (${selectedCount})`}
                  </Text>
                </TouchableOpacity>
              </View>
              {blackUnderButtons && <View style={{ height: insets.bottom, backgroundColor: '#000' }} />}
            </View>
          </Modal>
        );
      })()}

      {showDatePickerModal && (
        <Modal transparent animationType="fade" onRequestClose={() => setShowDatePickerModal(false)}>
          <View style={styles.datePickerOverlay}>
            <View style={styles.datePickerCard}>
              <Text style={styles.datePickerTitle}>Select date</Text>
              {Platform.OS === 'ios' ? (
                <View style={{ alignItems: 'center' }}>
                  <DateTimePicker
                    value={datePickerDate}
                    mode="date"
                    display="inline"
                    maximumDate={pickerEndOfToday()}
                    onChange={(_: any, date?: Date) => { if (date) setDatePickerDate(date); }}
                  />
                </View>
              ) : (
                <DateTimePicker
                  value={datePickerDate}
                  mode="date"
                  display="spinner"
                  maximumDate={new Date()}
                  onChange={(_: any, date?: Date) => { if (date) setDatePickerDate(date); }}
                  style={{ width: '100%' }}
                />
              )}
              <ButtonRow style={styles.datePickerBtns}>
                <TouchableOpacity style={styles.datePickerCancelBtn} onPress={() => setShowDatePickerModal(false)}>
                  <Text style={styles.datePickerCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.datePickerConfirmBtn} onPress={() => {
                  setShowDatePickerModal(false);
                  openPhotoSelectModal(datePickerDate);
                }}>
                  <Text style={styles.datePickerConfirmText}>Next</Text>
                </TouchableOpacity>
              </ButtonRow>
            </View>
          </View>
        </Modal>
      )}

      {/* Notifications panel */}
      <Modal visible={notificationsVisible} animationType="slide" onRequestClose={closeBell}>
        <GestureHandlerRootView style={{ flex: 1 }}>
        <View style={styles.container}>
          <View style={[styles.skippedHeader, { paddingTop: insets.top + 12 }]}>
            <Text style={styles.notifPanelTitle}>Notifications</Text>
            {(notifications.length > 0 || serverNotifications.length > 0) && (
              <TouchableOpacity onPress={async () => {
                tripLine({ kind: 'button', op: 'bell-clear-all', scr: 'event' }); // ⏱ TRIP LOG 2026-12-14 (the user: "Yes to all")
                await clearAllUploadNotifications(slug);
                setNotifications([]);
                // G2 #23: the server's notices go only when the server confirms.
                if (userMobile && serverNotifications.length > 0) {
                  if (await deleteAllServerNotifications(slug)) setServerNotifications([]);
                  else showAlert("Couldn't clear", 'Please check your connection and try again.');
                }
                setHasUnread(false);
              }} style={{ marginRight: sz(12) }}>
                <Text style={styles.notifClearAll}>Clear all</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={closeBell}>
              <Text style={styles.skippedClose}>×</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.notifKeepNote}>Notifications are deleted 48 hours after they arrive.</Text>
          {notifLoading ? <WaitLine onCancel={closeBell} /> : notifLoadFailed ? (
            <TouchableOpacity onPress={() => { void openBell(); }}>
              <Text style={styles.notifKeepNote}>Couldn't load new notifications. <Text style={{ color: Colors.accent }}>Try again</Text></Text>
            </TouchableOpacity>
          ) : null}
          {notifLoading && notifications.length === 0 && serverNotifications.length === 0 ? null : notifications.length === 0 && serverNotifications.length === 0 ? (
            <View style={[styles.notifEmpty, { paddingBottom: insets.bottom + 16 }]}>
              <Text style={styles.notifEmptyTitle}>No notifications yet.</Text>
              <Text style={styles.notifEmptySub}>Upload results and event updates will appear here.</Text>
            </View>
          ) : (
            <FlatList
              data={[
                ...serverNotifications.map(n => ({ kind: 'server' as const, key: `s_${n.id}`, at: new Date(n.created_at).getTime(), n })),
                ...notifications.map(item => ({ kind: 'upload' as const, key: `u_${item.id}`, at: new Date(item.timestamp).getTime(), item })),
              ].sort((x, y) => y.at - x.at)}
              keyExtractor={row => row.key}
              contentContainerStyle={{ padding: sz(16), gap: sz(12), paddingBottom: insets.bottom + 16 }}
              renderItem={({ item: row }) => {
                if (row.kind === 'server') {
                  const n = row.n;
                  return (
                    <Swipeable
                      renderRightActions={() => (
                        <TouchableOpacity
                          style={{ backgroundColor: Colors.danger, justifyContent: 'center', alignItems: 'center', width: sz(80), borderRadius: sz(12), marginLeft: sz(8) }}
                          onPress={async () => {
                            tripLine({ kind: 'button', op: 'bell-swipe-delete', scr: 'event' }); // ⏱ TRIP LOG 2026-12-14 (the user: "Yes to all")
                            if (userMobile && !(await deleteServerNotification(n.id, slug))) {
                              showAlert("Couldn't clear", 'Please check your connection and try again.');
                              return;
                            }
                            setServerNotifications(prev => prev.filter(x => x.id !== n.id));
                          }}
                        >
                          <Text style={{ color: '#fff', fontWeight: '700', fontSize: sz(13) }}>Delete</Text>
                        </TouchableOpacity>
                      )}
                    >
                      <View style={{ backgroundColor: '#1C1C1C', borderRadius: sz(12), padding: sz(14), borderLeftWidth: 3, borderLeftColor: '#F5C842' }}>
                        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                          {/* Left-aligned (2026-12-07, the user: "The justified text is not looking nice" → "Yes"; was justified earlier the same day). */}
                          <Text style={{ color: '#fff', fontSize: sz(14), fontWeight: '600', marginBottom: sz(4), flex: 1, textAlign: 'left' }}>{n.message}</Text>
                          <TouchableOpacity onPress={async () => {
                            tripLine({ kind: 'button', op: 'bell-x-delete', scr: 'event' }); // ⏱ TRIP LOG 2026-12-14 (the user: "Yes to all")
                            if (userMobile && !(await deleteServerNotification(n.id, slug))) {
                              showAlert("Couldn't clear", 'Please check your connection and try again.');
                              return;
                            }
                            setServerNotifications(prev => prev.filter(x => x.id !== n.id));
                          }} style={{ marginLeft: sz(8), paddingLeft: sz(16) }}>
                            <Text style={styles.skippedClose}>×</Text>
                          </TouchableOpacity>
                        </View>
                        <Text style={{ color: '#888780', fontSize: sz(12), marginBottom: n.photo_id || isReportNotice(n.type) ? 10 : 0 }}>{indiaTimeText(n.created_at)}</Text>
                        {/* ⭐ Report notifications (2026-11-30): their own link, never
                            "View photos" (its viewer says "Higher quality version
                            saved"). Greyed when the ⚙️ menu is off too (S3). */}
                        {isReportNotice(n.type) ? (
                          <TouchableOpacity
                            style={(myUploadsFilter || selectMode || deleteMode || bgUploading) && { opacity: 0.35 }}
                            disabled={myUploadsFilter || selectMode || deleteMode || bgUploading}
                            onPress={() => openReportedPhotos(n.photo_id)}
                          >
                            <Text style={styles.notifViewDupsText}>{REPORT_TEXT.bellLink}</Text>
                          </TouchableOpacity>
                        ) : ((n.photo_ids && n.photo_ids.length > 0) || n.photo_id) && (
                          <TouchableOpacity onPress={async () => {
                            const ids = (n.photo_ids && n.photo_ids.length > 0) ? n.photo_ids : [n.photo_id!];
                            const batches = [];
                            for (let i = 0; i < ids.length; i += 20) batches.push(ids.slice(i, i + 20));
                            // ⭐ 2026-12-11 (the user: "Yes to all" — overnight report low
                            // item #8): never a silent tap. The alert box sits under this
                            // panel, so the panel closes first (as Retry below does).
                            let results: { urls?: Record<string, any>; error?: string }[];
                            try {
                              results = await Promise.all(batches.map(batch => getPhotoUrls(slug, batch)));
                            } catch {
                              results = [];
                            }
                            // L-a (2026-12-11, the user: "Yes to all"): the server's own reason
                            // when it gave one (e.g. removed from the event); the connection
                            // line only when there was no answer at all.
                            const said = results.find(r => r && typeof r.error === 'string' && r.error)?.error;
                            // 2026-12-11 (the user: "Yes"): one photo → "photo", 2 or more → "photos";
                            // every bell pop-up has a heading AND a grey message, like all the others.
                            const one = ids.length === 1;
                            const loadHeading = one ? "Couldn't load the photo." : "Couldn't load the photos.";
                            if (results.length === 0 || results.some(r => !r || r.error)) {
                              setNotificationsVisible(false);
                              if (said) showAlert(loadHeading, said);
                              else showAlert(loadHeading, 'Please check your connection and try again.');
                              return;
                            }
                            const urlMap = Object.assign({}, ...results.map(r => r.urls ?? {}));
                            const entries = ids
                              .map(id => {
                                const urls = urlMap[id];
                                const uri = urls?.displayUrl ?? urls?.thumbUrl ?? urls?.url ?? null;
                                return uri ? { status: 'upgraded' as const, uri, filename: '', section: null, existingPhotoId: undefined } : null;
                              })
                              .filter(Boolean) as { status: 'upgraded'; uri: string; filename: string; section: null; existingPhotoId: undefined }[];
                            if (entries.length === 0) {
                              setNotificationsVisible(false);
                              showAlert(loadHeading, one ? 'This photo is no longer in the event.' : 'These photos are no longer in the event.');
                              return;
                            }
                            setNotificationsVisible(false);
                            // 2026-12-14: some deleted → say how many first, then the rest.
                            tellSomeGoneThen(ids.length - entries.length, ids.length, () => {
                              setDuplicateResults(entries);
                              setDuplicateViewerIndex(0);
                              setTimeout(() => setDuplicateViewerVisible(true), 400);
                            });
                          }}>
                            <Text style={styles.notifViewDupsText}>View photos</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </Swipeable>
                  );
                }
                const item = row.item;
                const whenText = indiaTimeText(item.timestamp); // B3 point 16 — the same words on every phone
                const parts: string[] = [];
                if (item.photosAdded > 0) parts.push(`${item.photosAdded} added`);
                if (item.duplicatesSkipped > 0) parts.push(`${item.duplicatesSkipped} duplicate${item.duplicatesSkipped > 1 ? 's' : ''} skipped`);
                if (item.upgradesFound > 0) parts.push(`${item.upgradesFound} upgraded`);
                const removedInEntry = item.removedData?.length ?? 0; // none in older entries
                if (removedInEntry > 0) parts.push(removedCountText(removedInEntry));
                if (item.failedCount > 0) parts.push(`${item.failedCount} failed`);
                let summary: string;
                if (parts.length > 0) {
                  // 2026-12-16 (the user: "Yes to all"): photos skipped before uploading as
                  // already in the event are named too, as in the pop-up, so the line adds up
                  // to the Total above it.
                  if ((item.preSkipped ?? 0) > 0) parts.push(`${item.preSkipped} already uploaded`);
                  summary = parts.join(' · ');
                } else if ((item.preSkipped ?? 0) > 0) {
                  summary = `${item.preSkipped} already uploaded, nothing new`;
                } else if (item.source === 'by_date') {
                  summary = 'No photos found for this date';
                } else {
                  summary = 'Nothing uploaded';
                }
                const hasDups = item.duplicateData.length + removedInEntry > 0;
                const hasFailed = (item.failedCount ?? 0) > 0 && (item.failedData?.length ?? 0) > 0;
                return (
                  <Swipeable
                    renderRightActions={() => (
                      <TouchableOpacity
                        style={{ backgroundColor: Colors.danger, justifyContent: 'center', alignItems: 'center', width: sz(80), borderRadius: sz(12), marginLeft: sz(8) }}
                        onPress={async () => {
                          tripLine({ kind: 'button', op: 'bell-swipe-delete', scr: 'event' }); // ⏱ TRIP LOG 2026-12-14 (the user: "Yes to all")
                          await deleteUploadNotification(slug, item.id);
                          const updated = await getUploadNotifications(slug);
                          setNotifications(updated);
                        }}
                      >
                        <Text style={{ color: '#fff', fontWeight: '700', fontSize: sz(13) }}>Delete</Text>
                      </TouchableOpacity>
                    )}
                  >
                  <View style={styles.notifCard}>
                    <View style={styles.notifCardHeader}>
                      <View style={{ flex: 1 }}>
                        {/* "IST" (G2 #32, 2026-12-13): India's clock, said so — read abroad too. */}
                        <Text style={styles.notifCardDate}>{whenText}</Text>
                        {(() => {
                          const total = (item.photosAdded ?? 0) + (item.duplicatesSkipped ?? 0) + (item.upgradesFound ?? 0) + (item.failedCount ?? 0) + (item.preSkipped ?? 0) + removedInEntry;
                          const label = item.source === 'by_date' ? 'Upload by date' : 'Manual upload';
                          return <Text style={styles.notifCardSource}>{label}{total > 0 ? ` · Total ${total} photo${total !== 1 ? 's' : ''}` : ''}</Text>;
                        })()}
                      </View>
                      <TouchableOpacity
                        style={styles.notifDeleteBtn}
                        onPress={async () => {
                          tripLine({ kind: 'button', op: 'bell-x-delete', scr: 'event' }); // ⏱ TRIP LOG 2026-12-14 (the user: "Yes to all")
                          await deleteUploadNotification(slug, item.id);
                          const updated = await getUploadNotifications(slug);
                          setNotifications(updated);
                        }}
                      >
                        <Text style={styles.notifDeleteText}>×</Text>
                      </TouchableOpacity>
                    </View>
                    <Text style={styles.notifCardSummary}>{summary}</Text>
                    <View style={styles.notifBtnRow}>
                      {hasDups && (
                        <TouchableOpacity
                          style={styles.notifViewDupsBtn}
                          onPress={async () => {
                            // ⭐ 2026-12-14 (the user: "Yes to all"): upgraded photos deleted
                            // since the upload are left out, with a pop-up saying how many;
                            // duplicates and not-uploaded photos stay exactly as before
                            // (a duplicate's deleted gallery photo is told in its own box).
                            const upgraded = item.duplicateData.filter(r => r.status === 'upgraded');
                            const checkIds = upgraded.map(r => r.newPhotoId).filter(Boolean) as string[];
                            let there: Set<string> | null = new Set();
                            let said: string | undefined;
                            if (checkIds.length > 0) ({ there, said } = await photosStillThere(checkIds));
                            const many = upgraded.length !== 1;
                            if (there === null) {
                              setNotificationsVisible(false);
                              showAlert(many ? "Couldn't load the photos." : "Couldn't load the photo.", said || 'Please check your connection and try again.');
                              return;
                            }
                            // An older entry without the new photo's id cannot be checked: it stays.
                            const keep = item.duplicateData.filter(r => r.status !== 'upgraded' || !r.newPhotoId || there!.has(r.newPhotoId));
                            const gone = item.duplicateData.length - keep.length;
                            const list = [...keep, ...(item.removedData ?? [])];
                            setNotificationsVisible(false);
                            if (list.length === 0) {
                              showAlert(many ? "Couldn't load the photos." : "Couldn't load the photo.", many ? 'These photos are no longer in the event.' : 'This photo is no longer in the event.');
                              return;
                            }
                            // 2026-12-05 (fix 3): open AFTER the notifications
                            // Modal dismisses (400 ms) — a Modal can't open over
                            // a sibling, so without this it did nothing.
                            tellSomeGoneThen(gone, upgraded.length, () => {
                              setDuplicateResults(list as any);
                              setDuplicateViewerIndex(0);
                              setTimeout(() => setDuplicateViewerVisible(true), 400);
                            });
                          }}
                        >
                          <Text style={styles.notifViewDupsText}>View photos</Text>
                        </TouchableOpacity>
                      )}
                      {hasFailed && item.source === 'individual' && (
                        <TouchableOpacity
                          style={styles.notifViewDupsBtn}
                          onPress={() => {
                            setNotificationsVisible(false);
                            failedNotifIdRef.current = item.id;
                            setFailedResults(item.failedData as any);
                            failedRefusedRef.current = (item.removedData ?? []) as any;
                            // iPhone only: its photo IDs are never reused, so no check is needed.
                            failedAssetsRef.current = item.failedData.map(r => ({ uri: r.uri, fileName: r.filename, assetId: Platform.OS === 'ios' ? r.assetId : undefined } as any));
                            setFailedViewerVisible(true);
                          }}
                        >
                          <Text style={styles.notifViewDupsText}>View failed / Retry</Text>
                        </TouchableOpacity>
                      )}
                      {/* ⛔ Only when every failed photo has its ID (entries since
                          2026-12-01): without it, a Retry would have to upload the
                          whole date, with the photos the person deselected. */}
                      {hasFailed && item.source === 'by_date' && item.uploadDate && item.failedData.every(r => r.assetId) && (
                        <TouchableOpacity
                          style={styles.notifViewDupsBtn}
                          onPress={() => {
                            setNotificationsVisible(false);
                            // ⛔ Never during another upload: it would replace that
                            // upload's choices, such as its deselected photos.
                            if (bgUploading) {
                              showAlert('Upload in progress', 'A background upload is already running. Please wait for it to complete.');
                              return;
                            }
                            tripLine({ kind: 'button', op: 'upload-retry-date', scr: 'event' }); // ⏱ TRIP LOG
                            startDateUpload(new Date(item.uploadDate!), undefined, undefined, item);
                          }}
                        >
                          <Text style={styles.notifViewDupsText}>Retry</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                  </Swipeable>
                );
              }}
            />
          )}
        </View>
        {/* G2 #23: the bell is its own panel — its "Couldn't clear" pop-up is drawn here, on top of it. */}
        {notificationsVisible && alertOverlay}
        </GestureHandlerRootView>
      </Modal>

      {/* Inside the full-screen photo while it is open (a Modal cannot show over it). */}
      {!lightboxVisible && primingOverlay}

    </SafeAreaView>
  );
}

const styles = ScaledSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },

  // Event header
  eventHeader: { paddingTop: 16, paddingBottom: 16, paddingHorizontal: 16 },
  eventHeaderTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  backBtn: {},
  adminRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  adminBadge: { fontSize: 15, fontWeight: '700', color: Colors.accent, letterSpacing: 0.5 },
  cpOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', alignItems: 'center', padding: 32 },
  cpBox: { backgroundColor: '#1C1C1C', borderRadius: 16, padding: 24, width: '100%', borderWidth: 0.5, borderColor: '#333' },
  cpTitle: { fontSize: 15, fontWeight: '700', color: Colors.white, marginBottom: 16 },
  cpRow: { flexDirection: 'row', backgroundColor: '#111', borderWidth: 1, borderColor: '#333', borderRadius: 10, marginBottom: 12, alignItems: 'center' },
  cpInput: { flex: 1, padding: 12, fontSize: 15, color: Colors.white },
  cpEye: { padding: 12 },
  cpError: { fontSize: 13, color: '#E53935', marginBottom: 8 },
  cpBtns: { gap: 8, marginTop: 4 },
  cpBtnPrimary: { backgroundColor: Colors.accent, borderRadius: 10, padding: 14, alignItems: 'center' },
  cpBtnPrimaryText: { fontSize: 15, fontWeight: '700', color: Colors.background },
  cpBtnCancel: { borderRadius: 10, padding: 14, alignItems: 'center' },
  cpBtnCancelText: { fontSize: 15, fontWeight: '700', color: Colors.textMuted },
  backText: { fontSize: 24, color: Colors.textMuted },
  appNameText: { fontSize: 18, fontWeight: '800', color: Colors.white, letterSpacing: 0.3 },
  eventHeaderBody: { alignItems: 'center' },
  eventName: { ...Typography.eventName, color: Colors.white, textAlign: 'center', marginBottom: 4 },
  eventCode: { fontSize: 12, color: '#888', textAlign: 'center', marginBottom: 2 },
  // The My Events card mark (app/(master)/dashboard.tsx `mark`), under the event name.
  // The app's gold, as the My Events marks (2026-12-17, the user: "Yes to all").
  eventTypeMark: { alignSelf: 'center', fontSize: 11, fontWeight: '800', color: Colors.accent, borderWidth: 1, borderColor: Colors.accent, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden', marginBottom: 6 },
  eventMeta: { fontSize: 12, color: '#888', textAlign: 'center', marginBottom: 2 },
  eventMetaSub: { fontSize: 12, color: '#666', textAlign: 'center' },

  // Expiry banner
  expiryBanner: { marginHorizontal: 16, marginBottom: 12, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(245,158,11,0.4)', backgroundColor: 'rgba(245,158,11,0.08)', paddingHorizontal: 14, paddingVertical: 10 },
  expiryText: { fontSize: 13, color: '#D97706', lineHeight: 20 },

  // Upload card
  uploadCard: { marginHorizontal: 16, marginBottom: 12, borderRadius: 12, borderWidth: 0.5, borderColor: Colors.cardBorder, backgroundColor: Colors.card, padding: 16, alignItems: 'center' },
  uploadSummary: { ...Typography.caption, color: '#22C55E', marginTop: 8, textAlign: 'center' },
  uploadBtn: { backgroundColor: Colors.accent, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 32, marginBottom: 10, borderColor: Colors.accent, ...PAGE_BUTTON },
  uploadBtnText: { ...Typography.buttonText, color: Colors.background, ...PAGE_BUTTON_TEXT },
  uploadHint: { ...Typography.caption, color: '#888', textAlign: 'center', fontWeight: '700' },

  // Select photos button
  // Delete Photos / Download Photos row → shared components/PhotoActionRow.tsx (2026-11-10).

  // Select mode bar (sticky)
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 2, the shared components/SelectBar.tsx): selectBar, selectCount, selectBarBtns, selBtn, selBtnText. [selectCountLabel, selBtnPrimary, selBtnPrimaryText were already unused before.]
  selectBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, backgroundColor: Colors.background, gap: 8 },
  selectCount: { fontSize: 22, fontWeight: '500', color: Colors.white, lineHeight: 24 },
  selectCountLabel: { fontSize: 11, color: '#666' },
  selectBarBtns: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' },
  selBtn: { borderWidth: 0.5, borderColor: Colors.cardBorder, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9 },
  selBtnText: { fontSize: 13, color: Colors.textMuted },
  selBtnPrimary: { backgroundColor: Colors.background, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  selBtnPrimaryText: { fontSize: 13, fontWeight: '600', color: Colors.white },

  stickySelectBar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20 },
  stickySectionHeader: { position: 'absolute', left: 0, right: 0, zIndex: 10 },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the shared ScrollTopButton / DateCircle):
  // scrollTopBtn: { position: 'absolute', alignSelf: 'center', zIndex: 15, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 20, paddingVertical: 8, paddingHorizontal: 16, alignItems: 'center' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the shared ScrollTopButton / DateCircle):
  // scrollTopBtnText: { color: '#fff', fontSize: 13, fontWeight: '600' },

  // Section header
  sectionBlock: { backgroundColor: Colors.background },
  sectionHeader: { backgroundColor: Colors.background, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, borderBottomWidth: 0.5, borderBottomColor: '#1a1a1a' },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  myUploadsPill: { borderWidth: 1, borderColor: '#666', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5 },
  myUploadsPillActive: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  myUploadsPillText: { fontSize: 12, fontWeight: '600', color: '#fff' },
  myUploadsPillTextActive: { color: '#000' },
  sectionTitle: { ...Typography.sectionHeading, color: Colors.white },
  sectionCount: { fontSize: 14, color: '#888' },
  sectionSub: { fontSize: 13, color: '#666' },
  menuBtn: { padding: 4 },
  menuBtnText: { fontSize: 20 }, // ⚙️ — same size as the Home / dashboard gear (settingsIcon)
  menuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  menuDropdown: { position: 'absolute', backgroundColor: '#1C1C1C', borderRadius: 12, borderWidth: 0.5, borderColor: '#333', overflow: 'hidden' },
  menuItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, gap: 12 },
  menuItemText: { fontSize: 14, fontWeight: '600', color: '#fff' },
  // My Settings page — the rows themselves are the shared SettingsRows pieces;
  // only the page itself here, with Home's side margin.
  mySettingsScreen: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: SETTINGS_PAGE_MARGIN },

  dateHeaderRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 18, paddingBottom: 8, backgroundColor: Colors.background, gap: 10 },
  // ⭐ lineHeight 24 = the date circle's box (20 + 2 padding each side), so the date row is the SAME
  // height with or without the circle (2026-12-09, [top-after-select-samsung], the user: "Yes but this should be
  // the same for apple also" — it is: one style for both phones). Was: the row grew ~4 points in select mode; after
  // Cancel the rows re-measured smaller while scrolling and Android stopped the ↑ Top scroll short.
  dateHeaderText: { fontSize: 15, fontWeight: '700', color: Colors.white, lineHeight: 24 },
  dateHeaderCircle: { padding: 2 },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the shared ScrollTopButton / DateCircle):
  // dateCircleInner: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: '#aaa', alignItems: 'center', justifyContent: 'center' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the shared ScrollTopButton / DateCircle):
  // dateCircleSelected: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the shared ScrollTopButton / DateCircle):
  // dateCircleCheck: { fontSize: 11, color: '#fff', fontWeight: '700' },

  sortPanelOption: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  sortPanelOptionText: { fontSize: 15, color: Colors.white },
  sortPanelDivider: { height: 1, backgroundColor: '#333', marginVertical: 4 },
  sortRadio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#aaa', alignItems: 'center', justifyContent: 'center' },
  sortRadioSelected: { borderColor: Colors.accent },
  sortRadioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.accent },
  sortCheckbox: { width: 20, height: 20, borderRadius: 4, borderWidth: 2, borderColor: '#aaa', alignItems: 'center', justifyContent: 'center' },
  sortCheckboxSelected: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  sortCheckboxTick: { fontSize: 12, color: '#fff', fontWeight: '700' },
  sectionSelectLink: { fontSize: 13, color: Colors.accent, textDecorationLine: 'underline' },
  sectionSelectRow: { marginTop: 6, gap: 6 },
  deleteNote: { fontSize: 12, color: '#888', fontStyle: 'italic', marginTop: 2 },
  rangeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  rangeLabel: { fontSize: 12, color: '#666' },
  rangeInput: { width: 52, borderWidth: 1, borderColor: '#333', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12, color: Colors.white, backgroundColor: '#1a1a1a', textAlign: 'center' },
  rangeBtn: { backgroundColor: Colors.white, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 },
  rangeBtnText: { fontSize: 12, fontWeight: '600', color: Colors.background },
  rangeBtnOutline: { borderWidth: 1, borderColor: '#444', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 },
  rangeBtnOutlineText: { fontSize: 12, color: '#aaa' },

  // Photo grid
  photoRow: { flexDirection: 'row', gap: GAP, marginTop: GAP },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // thumb: { width: THUMB_SIZE, height: THUMB_SIZE, backgroundColor: '#1a1a1a' },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // newBadge: { position: 'absolute', top: 5, left: 5, backgroundColor: '#22C55E', borderRadius: 99, paddingHorizontal: 6, paddingVertical: 2 },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since [universal-grid] stage 1, the shared photo tile):
  // newBadgeText: { fontSize: 9, fontWeight: '800', color: '#fff', letterSpacing: 0.3 },
  newSectionBadge: { backgroundColor: '#22C55E', borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2 },
  newSectionBadgeText: { fontSize: 11, fontWeight: '700', color: '#fff', letterSpacing: 0.2 },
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

  // Empty state
  empty: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 32 },
  emptyText: { fontSize: 16, fontWeight: '700', color: Colors.white, marginBottom: 8, textAlign: 'center' },
  emptySub: { fontSize: 13, color: Colors.textMuted, textAlign: 'center', lineHeight: 20 },

  // Upload overlay
  uploadOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.7)', zIndex: 100, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  uploadOverlayCard: { width: '100%', backgroundColor: Colors.card, borderRadius: 16, padding: 20 },
  uploadOverlayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  uploadOverlayTitle: { fontSize: 16, fontWeight: '600', color: Colors.white },
  uploadOverlayCancel: { fontSize: 13, color: Colors.danger },
  uploadOverlaySub: { fontSize: 13, color: Colors.textMuted, marginBottom: 10 },
  progressBg: { height: 8, backgroundColor: '#2a2a2a', borderRadius: 4, overflow: 'hidden', marginBottom: 6 },
  progressFill: { height: '100%', backgroundColor: Colors.white, borderRadius: 4 },
  uploadOverlayPct: { fontSize: 11, color: '#666' },

  // Lightbox
  lightboxInner: { flex: 1, backgroundColor: '#000' },
  lbHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 0.5, borderBottomColor: '#1a1a1a' },
  // The close is BUILT FROM lbBtn, so it can never drift from the other three.
  // It only narrows the sides (a single glyph needs less room than a word) and
  // trims the vertical padding, because its line box is 26 where theirs is 18.
  // Both end up 31 tall: 1 border + 12 + 18, and 1 border + 4 + 26.
  lbClose: { marginLeft: 8, paddingHorizontal: 10, paddingVertical: 2 },
  // The copy drawn on the busy cover. right:16 matches the header's own
  // paddingHorizontal, and marginLeft is cleared because it is positioned now,
  // not laid out in a row.
  lbCloseOnCover: { position: 'absolute', right: 16, marginLeft: 0 },
  // EVERY NUMBER HERE IS LATE AND DELIBERATE, after the x sat visibly off
  // centre twice. A typed character does not sit in the middle of its own line
  // of text: it rests on the baseline, and Android adds its own uneven padding
  // on top of that. lineHeight = fontSize gives the glyph a box whose centre
  // IS the glyph's optical centre, and includeFontPadding:false (Android only,
  // ignored on iOS) removes the uneven padding. Do not drop either one.
  lbCloseText: { fontSize: 26, lineHeight: 26, color: '#888', includeFontPadding: false, textAlign: 'center' },
  lbDeletingOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center', gap: 12 },
  lbDeletingText: { fontSize: 14, fontWeight: '700', color: Colors.white },
  lbCounter: { fontSize: 13, color: '#666', flex: 1 },
  lbActions: { flexDirection: 'row', gap: 8 },
  lbBtn: { borderWidth: 0.5, borderColor: '#2a2a2a', borderRadius: 7, paddingHorizontal: 12, paddingVertical: 6 },
  lbBtnDanger: { borderColor: 'rgba(229,57,53,0.3)' },
  // lineHeight pinned so the row's heights are arithmetic, not font metrics:
  // every chip is 31 tall on both platforms. Added 2026-10-10 so the close
  // button could match exactly; it may move the labels by a pixel.
  lbBtnText: { fontSize: 13, fontWeight: '500', color: '#888', lineHeight: 18 },
  lbImgWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  lbImg: { width: SCREEN_WIDTH, height: SCREEN_WIDTH * 1.2 },
  lbArrow: { position: 'absolute', top: 0, bottom: 0, width: 50, justifyContent: 'center', alignItems: 'center' },
  lbArrowText: { fontSize: 36, color: 'rgba(255,255,255,0.35)' },
  // Skipped Photos Viewer
  skippedHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 8, borderBottomWidth: 0.5, borderBottomColor: '#1a1a1a' },
  skippedTitle: { fontSize: 14, fontWeight: '600', color: Colors.white, flex: 1 },
  skippedClose: { fontSize: 26, color: Colors.textMuted, paddingLeft: 16 },
  skippedBody: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  skippedThumb: { width: SCREEN_WIDTH - 48, height: SCREEN_WIDTH - 48, borderRadius: 12, marginBottom: 16 },
  skippedThumbPlaceholder: { width: SCREEN_WIDTH - 48, height: SCREEN_WIDTH - 48, borderRadius: 12, backgroundColor: '#1a1a1a', marginBottom: 16 },
  skippedFilename: { fontSize: 13, color: Colors.textMuted, textAlign: 'center' },
  skippedNav: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 16 },
  skippedNavBtn: { paddingVertical: 10, paddingHorizontal: 16 },
  skippedNavBtnText: { fontSize: 15, color: Colors.accent, fontWeight: '600' },
  skippedActions: { paddingHorizontal: 20, paddingBottom: 32, gap: 10 },
  skippedActionBtn: { borderWidth: 0.5, borderColor: Colors.cardBorder, borderRadius: 12, padding: 14, alignItems: 'center' },
  skippedActionText: { fontSize: 14, fontWeight: '600', color: Colors.white },

  // Duplicate viewer (both photos)
  dupBody: { flex: 1, padding: 8, gap: 4 },
  dupSectionLabel: { fontSize: 12, fontWeight: '600', color: Colors.accent, textAlign: 'center' },
  dupThumbCard: { width: '100%', flex: 1, backgroundColor: '#111', borderRadius: 12, overflow: 'hidden' },
  dupThumb: { width: '100%', height: '100%' },
  dupThumbPlaceholder: { width: '100%', height: '100%', backgroundColor: '#1a1a1a', alignItems: 'center', justifyContent: 'center', padding: 24 },
  dupGoneText: { fontSize: 14, color: Colors.textMuted, textAlign: 'center', lineHeight: 20 },
  dupLabel: { fontSize: 13, color: Colors.textMuted, textAlign: 'center', marginBottom: 16, paddingHorizontal: 16 },
  // Upgrade viewer (single photo)
  dupBodyUpgrade: { flex: 1, padding: 12, gap: 10 },
  dupUpgradeLabel: { fontSize: 13, fontWeight: '700', color: Colors.accent, textAlign: 'center' },
  dupUpgradePhoto: { flex: 1, width: '100%', borderRadius: 12, backgroundColor: '#111' },
  dupUpgradeMsg: { fontSize: 13, color: Colors.textMuted, textAlign: 'center', paddingHorizontal: 8 },

  // Failed viewer
  failedViewerCard: { maxHeight: '85%' },
  failedGrid: { flexGrow: 0, flexShrink: 1, marginVertical: 12 },
  failedGridRow: { gap: 4 },
  failedThumb: { width: FAILED_THUMB, height: FAILED_THUMB, borderRadius: 6 },
  failedActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  failedRetryBtn: { flex: 1, backgroundColor: Colors.accent, borderRadius: 10, paddingVertical: 12, alignItems: 'center', borderColor: Colors.accent, ...POPUP_BUTTON },
  failedRetryText: { fontSize: 14, fontWeight: '600', color: Colors.background, ...POPUP_BUTTON_TEXT },
  failedDismissBtn: { flex: 1, borderWidth: 0.5, borderColor: Colors.cardBorder, borderRadius: 10, paddingVertical: 12, alignItems: 'center', ...POPUP_BUTTON, ...QUIET_BUTTON },
  failedDismissText: { fontSize: 14, fontWeight: '500', color: Colors.textMuted, ...POPUP_BUTTON_TEXT },

  lbDownloadOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 10, justifyContent: 'center', alignItems: 'center', gap: 12 },
  lbDownloadText: { color: Colors.white, fontSize: 14, fontWeight: '500' },
  lbFooter: { paddingHorizontal: 16, paddingTop: 10 },
  lbFooterLine1: { fontSize: 13, color: '#ccc', marginBottom: 2 },
  lbFooterLine2: { fontSize: 12, color: '#888' },

  // Notifications
  notifPanelTitle: { fontSize: 18, fontWeight: '700', color: Colors.white, flex: 1 },
  preparingCover: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', gap: 12, zIndex: 50 },
  preparingText: { fontSize: 15, fontWeight: '600', color: Colors.white },
  notifKeepNote: { fontSize: 12, color: '#888780', paddingHorizontal: 20, paddingTop: 10 },
  notifEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36, gap: 12 },
  notifEmptyTitle: { fontSize: 17, fontWeight: '600', color: Colors.textMuted, textAlign: 'center' },
  notifEmptySub: { fontSize: 14, color: '#666', textAlign: 'center', lineHeight: 22 },
  notifGearBtn: { padding: 4, position: 'relative' },
  notifDot: { position: 'absolute', top: 2, right: 2, width: 8, height: 8, borderRadius: 4, backgroundColor: '#E53935' },
  notifCard: { backgroundColor: Colors.card, borderRadius: 12, borderWidth: 0.5, borderColor: Colors.cardBorder, padding: 14, gap: 8 },
  notifCardHeader: { flexDirection: 'row', alignItems: 'flex-start' },
  notifCardDate: { fontSize: 13, fontWeight: '600', color: Colors.white },
  notifCardSource: { fontSize: 13, color: Colors.textMuted, marginTop: 2 },
  notifCardSummary: { fontSize: 13, color: '#22C55E' },
  notifDeleteBtn: { paddingLeft: 12, paddingBottom: 4, paddingTop: 2 },
  notifDeleteText: { fontSize: 28, color: Colors.textMuted, lineHeight: 28 },
  notifClearAll: { fontSize: 14, fontWeight: '600', color: Colors.danger },
  notifBtnRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  notifViewDupsBtn: { borderWidth: 0.5, borderColor: Colors.cardBorder, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, alignSelf: 'flex-start' },
  notifViewDupsText: { fontSize: 13, fontWeight: '600', color: Colors.accent },

  // Background upload by date banner
  bgUploadBanner: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 90, paddingHorizontal: 16, paddingTop: 12 },
  bgUploadBannerInner: { backgroundColor: Colors.card, borderRadius: 14, borderWidth: 0.5, borderColor: Colors.cardBorder, padding: 16, gap: 8 },
  bgUploadBannerTitle: { fontSize: 14, fontWeight: '600', color: Colors.white },
  bgUploadBannerSub: { fontSize: 12, color: Colors.textMuted },

  // Photo selection modal (Upload by Date)
  photoSelectContainer: { flex: 1, backgroundColor: '#fff' },
  photoSelectHeader: { flexDirection: 'row', alignItems: 'center', paddingTop: 56, paddingBottom: 12, paddingHorizontal: 16, borderBottomWidth: 0.5, borderBottomColor: '#e0e0e0' },
  photoSelectCancel: { width: 70 },
  photoSelectCancelText: { fontSize: 16, color: Colors.accent },
  photoSelectTitle: { fontSize: 15, fontWeight: '700', color: '#111' },
  photoSelectSubtitle: { fontSize: 12, color: '#888', marginTop: 2 },
  photoSelectFilterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: '#e0e0e0' },
  photoSelectFilterLabel: { fontSize: 14, color: '#333' },
  photoSelectEmpty: { fontSize: 15, color: '#888' },
  photoSelectOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.55)' },
  photoSelectCheck: { position: 'absolute', top: 4, right: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: Colors.accent, justifyContent: 'center', alignItems: 'center' },
  photoSelectCheckText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  photoSelectFooter: { padding: 16, borderTopWidth: 0.5, borderTopColor: '#e0e0e0' },
  photoSelectUploadBtn: { backgroundColor: Colors.accent, borderRadius: 12, paddingVertical: 15, alignItems: 'center' },
  photoSelectUploadBtnDisabled: { backgroundColor: '#ccc' },
  photoSelectUploadText: { fontSize: 16, fontWeight: '700', color: Colors.background },

  // Date picker modal (iOS)
  datePickerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  datePickerCard: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 20, paddingBottom: 40, paddingHorizontal: 8 },
  datePickerTitle: { fontSize: 16, fontWeight: '600', color: '#111', textAlign: 'center', marginBottom: 4 },
  datePickerBtns: { flexDirection: 'row', gap: 12, marginTop: 12, paddingHorizontal: 12 },
  datePickerCancelBtn: { flex: 1, borderWidth: 0.5, borderColor: '#ccc', borderRadius: 12, paddingVertical: 14, alignItems: 'center', ...POPUP_BUTTON, ...QUIET_BUTTON_LIGHT },
  datePickerCancelText: { fontSize: 15, fontWeight: '600', color: '#555', ...POPUP_BUTTON_TEXT },
  datePickerConfirmBtn: { flex: 1, backgroundColor: Colors.accent, borderRadius: 12, paddingVertical: 14, alignItems: 'center', borderColor: Colors.accent, ...POPUP_BUTTON },
  datePickerConfirmText: { fontSize: 15, fontWeight: '700', color: Colors.background, ...POPUP_BUTTON_TEXT },

// KEEP as written (2026-12-18, the size rule — constants/scale.ts): photoRow = drag-to-select maths (THUMB_SIZE + GAP); the date row's height must equal
// the DateCircle (lineHeight 24 = 20 + 2 + 2, else ↑ Top stops short on Android); screen-width sizes; the
// Upload-by-date header's 56 stands in for the notch.
}, {
  photoRow: true, failedThumb: true, lbImg: true, skippedThumb: true, skippedThumbPlaceholder: true,
  dateHeaderText: ['lineHeight'], dateHeaderCircle: true, photoSelectHeader: ['paddingTop'],
});
