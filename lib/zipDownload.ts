import { Platform, AppState } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as SecureStore from 'expo-secure-store';
import { prepareZip, getZipOrder, describeSkippedPhotos, DownloadCancelled } from './api';
import { zipFileName } from './zipName';
import { showDownloadCompleteNotification } from './notifications';
import { reportPerf, perfZipArrived } from './perf'; // ⏱ TEMPORARY — remove before the launch
const MediaStore = Platform.OS === 'android' ? require('media-store').default : null;

// ⭐ ONE SHARED "SAVE AS ZIP → DOWNLOAD ON PHONE" STEP (2026-12-07, [universal-zip],
// the user's "Yes" to steps 1–7 — memory project_universal_zip_download.md).
// Used by the Event screen, Guest Uploads and Find My Photos. Before, each had
// its own copy of all of this (event.tsx downloadAsZipInner + saveZipToDownloads,
// guest-uploads.tsx doDownloadZipInner + saveZip, my-photos.tsx
// doDownloadZipInner + its save), so every ZIP change had to be made three times.
// Each screen keeps its own button, progress dialog and photo viewer and hands
// them in (ZipScreen below).
//
// What all three now do (the user's decisions (a)–(f), one point at a time):
//   (a) photos that could not be read → "Download complete" with View · Retry N · OK
//       (deleted photos are only mentioned — they can never be fetched again);
//   (b) finished while the app is in the background → the "Download complete"
//       phone notification instead of the pop-up (it cannot carry buttons);
//   (c) Android: "ZIP saved to Downloads/<event folder>." / "N of M ZIPs saved
//       to Downloads/<event folder>."; iPhone: "ZIP shared." / "N of M ZIPs shared.";
//   (d)(e) a failure: "Download failed: <the server's own sentence>" when the
//       server refused, otherwise "Download failed: Please check your connection
//       and try again." — never "HTTP 500" or a phone's network wording;
//   (f) the server gets 2 MINUTES to build each ZIP (was the 15-second default),
//       and running out of time is a FAILURE, never "Download cancelled" — only
//       the person's own Cancel (the screen sets cancelledRef) is a cancel.
// Order + names (2026-12-07, [zip-part-order]): ZIP 1 holds the oldest
// (getZipOrder; no answer → the order chosen), names from lib/zipName.ts.

/** How long the server may take to build one ZIP of up to 50 photos (decision f). */
export const ZIP_BUILD_WAIT_MS = 120000;
const BATCH_SIZE = 50;
const CONNECTION_MESSAGE = 'Please check your connection and try again.';

/** A refusal the server put in words (e.g. "Event has expired.") — shown as it is. */
class ServerRefusal extends Error {}

type ShowAlert = (
  title: string,
  message?: string,
  buttons?: { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void }[],
) => void;

export type ZipScreen = {
  slug: string;
  /** The event's name: the ZIP names and the Android folder's first name. */
  eventName: string;
  /** The Organiser/Admin phone some screens pass on (prepareZip's adminPhone). */
  adminPhone?: string;
  /** ⏱ TEMPORARY timer tag ('ev' | 'gu' | 'fmp') — remove before the launch. */
  perfTag: string;
  // The screen's Cancel button sets cancelledRef, aborts abortRef and cancels taskRef.
  cancelledRef: { current: boolean };
  abortRef: { current: AbortController | null };
  taskRef: { current: { cancelAsync: () => Promise<void> } | null };
  // The screen's progress dialog.
  onStart: () => void;
  setBusy: (busy: boolean) => void;
  setProgress: (p: { current: number; total: number }) => void;
  setBytes: (b: { received: number; total: number } | null) => void;
  showAlert: ShowAlert;
  /** Leaves select / download mode after a finished download. */
  onFinished: () => void;
  /** Also leave select mode after a Cancel (the Event screen did; the other two did not). */
  finishOnCancel?: boolean;
  /** Opens the screen's viewer on the photos that could not be read (a). */
  onView: (ids: string[]) => void;
  /** Starts a new ZIP download of the given photos (Retry). */
  retry: (ids: string[]) => void;
};

/**
 * Downloads `ids` as ZIPs of 50 and saves them on the phone. Never throws:
 * every ending (done, cancelled, failed) is told to the person here.
 */
export async function downloadZips(screen: ZipScreen, ids: string[]): Promise<void> {
  const s = screen;
  // Kept apart on purpose — only the unreadable ones can be retried.
  const allMissing: string[] = [];
  const allUnreadable: string[] = [];
  let totalBatches = Math.ceil(ids.length / BATCH_SIZE);
  let savedBatches = 0;
  let folderName = '';
  const tappedAt = new Date();
  s.cancelledRef.current = false;
  s.onStart();
  s.setBusy(true);
  s.setProgress({ current: 0, total: totalBatches });
  // Clear last run's bytes, or the dialog flashes the previous 100% bar.
  s.setBytes(null);
  try {
    // The one order (oldest first). Cancel aborts this wait too.
    s.abortRef.current = new AbortController();
    const order = (await getZipOrder(s.slug, ids, s.abortRef.current.signal)) ?? ids;
    if (s.cancelledRef.current) throw new DownloadCancelled();
    totalBatches = Math.ceil(order.length / BATCH_SIZE);
    for (let i = 0; i < totalBatches; i++) {
      if (s.cancelledRef.current) throw new DownloadCancelled();
      s.setProgress({ current: i + 1, total: totalBatches });
      s.setBytes(null); // this part is being built — spinner, not bar
      const batchIds = order.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
      const filename = zipFileName(s.eventName, i + 1, totalBatches, tappedAt);
      // A fresh controller per part: aborting one must not poison the next.
      s.abortRef.current = new AbortController();
      const tPerfZip = Date.now(); // ⏱ PERF
      let zipRes;
      try {
        zipRes = await prepareZip(s.slug, batchIds, s.adminPhone || undefined, s.abortRef.current.signal, ZIP_BUILD_WAIT_MS);
      } catch (e) {
        // ⛔ (f) Only the person's Cancel is a cancel. The 2-minute limit ends
        // the request the same way a Cancel does (an abort), so it must be
        // told apart here by the screen's flag, not by the kind of error.
        if (s.cancelledRef.current) throw new DownloadCancelled();
        throw e;
      }
      reportPerf(s.perfTag, { kind: 'download', op: 'zip-wait', n: batchIds.length, ms: Date.now() - tPerfZip }); // ⏱ PERF
      // ⛔ Check AFTER the await — that is where the time goes.
      if (s.cancelledRef.current) throw new DownloadCancelled();
      if (zipRes?.error) throw new ServerRefusal(String(zipRes.error));
      if (!zipRes?.zipUrl) throw new Error('no ZIP address');
      // Photos the server could not put in the zip — told once, at the end.
      if (zipRes.missingIds?.length) allMissing.push(...zipRes.missingIds);
      if (zipRes.unreadableIds?.length) allUnreadable.push(...zipRes.unreadableIds);
      folderName = await saveZipToPhone(s, filename, zipRes.zipUrl);
      savedBatches++; // only after the save really happened
    }
    s.setBusy(false);
    s.setBytes(null);
    s.onFinished();
    const base = Platform.OS === 'ios'
      ? (totalBatches > 1 ? `${savedBatches} of ${totalBatches} ZIPs shared.` : 'ZIP shared.')
      : (totalBatches > 1 ? `${savedBatches} of ${totalBatches} ZIPs saved to Downloads/${folderName}.` : `ZIP saved to Downloads/${folderName}.`);
    // ⛔ Never report a short zip as a plain success.
    const { note, retryable } = describeSkippedPhotos(allMissing, allUnreadable);
    const msg = note ? `${base} ${note}` : base;
    if (AppState.currentState !== 'active') {
      // (b) A notification cannot carry a button: the count only.
      await showDownloadCompleteNotification(msg);
    }
    // ⭐ 2026-12-08 (the user: "Yes, go ahead with point 1"): the pop-up is
    // ALWAYS shown as well — it is drawn inside the app, so it is waiting when
    // the person comes back. Before, a run that finished out of view sent only
    // the notification, which most people block (the user: "for all my apps
    // the notifications are not allowed"), so nobody was told (Samsung test 5,
    // 2026-12-07). Also covers the app finishing just before Android marks it
    // as in front again.
    if (retryable.length > 0) {
      // (a) View only for photos that still exist — a deleted one has nothing
      // left to show (it rendered "1 of 0", device-proved 2026-10-16).
      s.showAlert('Download complete', msg, [
        { text: 'View', onPress: () => s.onView(retryable) },
        { text: `Retry ${retryable.length}`, onPress: () => s.retry(retryable) },
        { text: 'OK' },
      ]);
    } else {
      s.showAlert('Download complete', msg);
    }
  } catch (e: any) {
    s.setBusy(false);
    s.setBytes(null);
    // ⛔ A cancel is NOT a failure — but only the person's Cancel is a cancel (f).
    if (e instanceof DownloadCancelled || s.cancelledRef.current) {
      if (s.finishOnCancel) s.onFinished();
      s.showAlert('Download cancelled',
        savedBatches > 0
          ? `${savedBatches} of ${totalBatches} ZIP${totalBatches === 1 ? '' : 's'} saved before you cancelled.`
          : 'Nothing was saved.');
      return;
    }
    // (d)(e) The server's own sentence, or the connection line — never a code.
    const reason = e instanceof ServerRefusal && e.message ? e.message : CONNECTION_MESSAGE;
    // 2026-12-10 overnight check (the user: "Yes"): say how many ZIPs were already saved,
    // as the Cancel message does — so nobody downloads them all again.
    const saved = savedBatches > 0
      ? ` ${savedBatches} of ${totalBatches} ZIP${totalBatches === 1 ? '' : 's'} ${savedBatches === 1 ? 'was' : 'were'} saved before it stopped.`
      : '';
    s.showAlert('Error', `Download failed: ${reason}${saved}`);
  } finally {
    s.setBusy(false);
    s.setBytes(null);
  }
}

// ⛔⛔ PROTECTED ITEM 1 — the iPhone download path (ZIPs via the share sheet) and
// the Android save. MOVED WORD FOR WORD from app/event.tsx saveZipToDownloads +
// downloadZipWithProgress (2026-12-07, the user's "Yes" to step 2): the same
// calls, the same values, the same order. Never restructure it.
// Returns the Android folder the ZIP went into ('' on iPhone).
async function saveZipToPhone(s: ZipScreen, filename: string, url: string): Promise<string> {
  if (Platform.OS === 'android') {
    let folderName = await SecureStore.getItemAsync(`downloads_folder_name_${s.slug}`);
    if (!folderName) {
      folderName = s.eventName;
      await SecureStore.setItemAsync(`downloads_folder_name_${s.slug}`, folderName);
    }
    const cacheUri = `${FileSystem.cacheDirectory}${filename}`;
    await downloadZipWithProgress(s, url, cacheUri);
    const localPath = cacheUri.replace('file://', '');
    await MediaStore.saveToDownloads(localPath, filename, folderName, 'application/zip');
    await FileSystem.deleteAsync(cacheUri, { idempotent: true });
    return folderName;
  } else {
    const cacheUri = `${FileSystem.cacheDirectory}${filename}`;
    await downloadZipWithProgress(s, url, cacheUri);
    await Sharing.shareAsync(cacheUri, { mimeType: 'application/zip', dialogTitle: 'Save ZIP' });
    await FileSystem.deleteAsync(cacheUri, { idempotent: true });
    return '';
  }
}

// createDownloadResumable instead of downloadAsync purely for the progress
// callback — same result, but it reports bytes as they arrive so the dialog
// can show a real bar rather than an indeterminate spinner.
async function downloadZipWithProgress(s: ZipScreen, url: string, cacheUri: string): Promise<void> {
  s.setBytes({ received: 0, total: 0 });
  const onProgress = (p: FileSystem.DownloadProgressData) => {
    s.setBytes({
      received: p.totalBytesWritten,
      // Some servers do not send a length; 0 keeps the spinner up rather
      // than drawing a bar against a denominator we do not have.
      total: p.totalBytesExpectedToWrite > 0 ? p.totalBytesExpectedToWrite : 0,
    });
  };
  // ⭐ 2026-12-09 (the user's "Yes for both"), iPHONE ONLY: fetch the ZIP the
  // normal (foreground) way while the app is open — the default background way
  // is low priority on iPhone even with the app on screen (13.5 MB: iPhone
  // 10–23 s vs Samsung ~1.3 s, 2026-12-07); the same fix as the iPhone upload
  // (app/event.tsx sendIos, 2026-11-09). App not open → background, as before.
  // A normal fetch that fails (e.g. the user left the app) is fetched ONCE
  // more — the normal way if the app is open again. Android: `{}` exactly as
  // before (its sessions are always background and cannot be changed).
  const makeTask = (open: boolean) => FileSystem.createDownloadResumable(
    url, cacheUri,
    Platform.OS === 'ios'
      ? { sessionType: open ? FileSystem.FileSystemSessionType.FOREGROUND : FileSystem.FileSystemSessionType.BACKGROUND }
      : {},
    onProgress,
  );
  const openAtStart = AppState.currentState === 'active';
  // ⛔ Hand the task to Cancel. Without this the button could only be read
  // BETWEEN parts, so pressing it during the transfer did nothing and on
  // the LAST part did nothing at all (reported 2026-10-18). `cancelAsync`
  // stops it mid-transfer. The retry's task is handed over the same way.
  const tPerfDl = Date.now(); // ⏱ PERF
  let task = makeTask(openAtStart);
  s.taskRef.current = task;
  try {
    let dlResult: FileSystem.FileSystemDownloadResult | undefined;
    try {
      dlResult = await task.downloadAsync();
    } catch (e) {
      if (Platform.OS !== 'ios' || !openAtStart || s.cancelledRef.current) throw e;
      s.setBytes({ received: 0, total: 0 });
      task = makeTask(AppState.currentState === 'active');
      s.taskRef.current = task;
      dlResult = await task.downloadAsync();
    }
    // A cancelled task resolves undefined rather than throwing, so check
    // the flag before treating that as a failure.
    if (s.cancelledRef.current) throw new DownloadCancelled();
    if (!dlResult || dlResult.status !== 200) throw new Error(`HTTP ${dlResult?.status ?? 'error'}`);
    perfZipArrived(s.perfTag, cacheUri, Date.now() - tPerfDl); // ⏱ PERF
  } finally {
    s.taskRef.current = null;
  }
}
