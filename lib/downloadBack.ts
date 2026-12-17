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

export function useBackDuringDownload(downloading: boolean, isAlertVisible: boolean, showAlert: ShowAlert, stop: () => void) {
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useFocusEffect(useCallback(() => {
    if (!downloading) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isAlertVisible) return true; // the pop-up on top handles Back itself
      showAlert('Stop download?', 'Photos already saved stay on your phone.', [
        { text: 'Stop download', style: 'destructive', onPress: () => stopRef.current() },
        { text: 'Keep downloading', style: 'cancel' },
      ]);
      return true;
    });
    return () => sub.remove();
  }, [downloading, isAlertVisible])); // eslint-disable-line react-hooks/exhaustive-deps
}
