import { useCallback, useRef } from 'react';
import { BackHandler } from 'react-native';
import { useFocusEffect } from 'expo-router';

// ⭐ ANDROID BACK DURING A BULK DOWNLOAD — ONE place for the Event screen, Guest
// Uploads and Find My Photos (2026-12-17, point 37; the user: "Yes to all").
// Before, Back could leave the screen (Guest Uploads, Find My Photos) or close
// the app (the Event screen) while photos were still downloading. Now Back asks
// first, the same way Back during an upload does: "Stop download?" — Stop (the
// screen's own Cancel runs) or Keep downloading. It never just leaves.
// To change the question or what Back does: change it HERE, once.
//
// Call it near the TOP of the screen, above any early return (rule X29 —
// the hook-order check does not see custom hooks).

// The one "stop the download now" step — used by each screen's Cancel button AND
// by Back's "Stop download". ⛔ All three, in this order (event.tsx's 2026-10-18
// note): the flag alone is read only between parts.
type Ref<T> = { current: T };
export function stopDownloadNow(cancelled: Ref<boolean>, zipAbort: Ref<AbortController | null>, zipTask: Ref<{ cancelAsync: () => Promise<void> } | null>) {
  cancelled.current = true;
  zipAbort.current?.abort();          // stop the server build
  zipTask.current?.cancelAsync().catch(() => {});  // stop the transfer
}

type ShowAlert = (title: string, message?: string, buttons?: { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void }[]) => void;

// ⛔ ANDROID ASKS THE LAST-ADDED BACK STEP FIRST (2026-12-18, found on the Samsung:
// "No question is asked"). A screen's own Back step (untick, then leave / close the
// app) is added after this one whenever a pop-up closes, so this question never had
// its turn. So each screen's own Back step must begin with
//   if (backDuringDownload()) return true;
// The listener here is only for the moments a screen has no Back step of its own.
//
// askStopDownload = the same question for the download box's Cancel button, on both
// phones (2026-12-18, the user: "there is no question asked - it just canceled in one
// click" → "Yes to all"). The download carries on until "Stop download" is tapped.
export function useBackDuringDownload(downloading: boolean, isAlertVisible: boolean, showAlert: ShowAlert, stop: () => void) {
  const now = useRef({ downloading, isAlertVisible, showAlert, stop });
  now.current = { downloading, isAlertVisible, showAlert, stop };

  const askStopDownload = useCallback(() => {
    now.current.showAlert('Stop download?', 'Photos already saved stay on your phone.', [
      { text: 'Stop download', style: 'destructive', onPress: () => { if (now.current.downloading) now.current.stop(); } },
      { text: 'Keep downloading', style: 'cancel' },
    ]);
  }, []);

  /** Back while downloading: asks, and true = handled. A pop-up on top is the caller's business (false). */
  const backDuringDownload = useCallback((): boolean => {
    if (!now.current.downloading || now.current.isAlertVisible) return false;
    askStopDownload();
    return true;
  }, [askStopDownload]);

  useFocusEffect(useCallback(() => {
    if (!downloading || isAlertVisible) return; // a pop-up on top handles Back itself
    const sub = BackHandler.addEventListener('hardwareBackPress', backDuringDownload);
    return () => sub.remove();
  }, [downloading, isAlertVisible, backDuringDownload]));

  return { backDuringDownload, askStopDownload };
}
