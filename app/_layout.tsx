import { Stack, useRouter, useSegments } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import OfflineBanner from '../components/OfflineBanner';
import { LogoBox } from '../components/LogoScreen';
import { SLOW_AFTER_MS, SLOW_TEXT } from '../components/WaitLine';
import { QUICK_WAIT_MS } from '../lib/api';
import { Colors } from '../constants/colors';
import * as SplashScreen from 'expo-splash-screen';
import { getUserProfile } from '../lib/storage';
import * as Updates from 'expo-updates';
import { tripScreen, tripLine, tripError, installTripErrorHandler } from '../lib/tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip
import type { ErrorBoundaryProps } from 'expo-router';
import { PAGE_BUTTON, PAGE_BUTTON_TEXT } from '../constants/buttons';
import { ScaledSheet } from '../constants/scale';
import { perfView } from '../lib/perf'; // ⏱ TRIP LOG fix 3 — remove after the trip

// ⏱ 2026-12-12 THE TRIP LOG — how long the app takes to OPEN (the user: "On
// samsung - it takes a long time to open the app on mobile data", then "1. Yes"):
// counted from when the app's own code starts (the phone's loading before that
// cannot be measured here). Timing only — the update check and the blocking
// update screen work exactly as before.
const tripAppStart = Date.now();
let tripFirstScreenSent = false;
// Fix 3 (2026-12-12, the user: "I agree with all"): the photo screens' short
// names for the viewing timer (lib/perf.ts), given each time the screen is shown.
const TRIP_PERF_TAGS: Record<string, string> = { event: 'ev', 'guest-uploads': 'gu', 'my-photos': 'fmp', 'recycle-bin': 'bin', 'reported-photos': 'rep' };

// ⏱ TRIP LOG 2026-12-14 (the user: "Yes" — record app errors, after the
// Samsung's 4 blank Event screens): every uncaught error becomes one trip-log
// line, then goes on to React Native exactly as before.
installTripErrorHandler();

/** ⏱ TRIP LOG 2026-12-14: a screen that could not be drawn. Expo Router shows
 *  this in place of a route whose drawing failed. It shows nothing (the blank
 *  screen there would have been anyway), RECORDS the error, waits until the line
 *  is on the phone's storage (at most 1.5 s), then throws the error on — so the
 *  app ends up exactly as it did without it. Remove after the trip. */
export function ErrorBoundary({ error }: ErrorBoundaryProps) {
  const [passOn, setPassOn] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setPassOn(true), 1500);
    const go = () => { clearTimeout(timer); setPassOn(true); };
    tripError('render', error).then(go, go);
    return () => clearTimeout(timer);
  }, [error]);
  if (passOn) throw error;
  return null;
}

// Keep native splash visible until we finish the update check
SplashScreen.preventAutoHideAsync();

type UpdateStage = 'checking' | 'available' | 'ready';

export default function RootLayout() {
  const segments = useSegments();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [hasProfile, setHasProfile] = useState<boolean | null>(null);
  const [updateStage, setUpdateStage] = useState<UpdateStage>('checking');
  const [updating, setUpdating] = useState(false);
  const [updateSlow, setUpdateSlow] = useState(false); // 5 s on the update check

  // On launch, check for update. Block the app until we know.
  useEffect(() => {
    (async () => {
      if (__DEV__) {
        setUpdateStage('ready');
        SplashScreen.hideAsync();
        return;
      }
      const tripCheckT0 = Date.now(); // ⏱ TRIP LOG
      // ⭐ NEVER WAITS FOR EVER (2026-12-19, the user: "Yes"; the trip log: 10.6 s on this logo). After 5 s the
      // "Slow connection" line; after 10 s the app opens without the check — it looks again at the next opening.
      const slowId = setTimeout(() => { setUpdateSlow(true); SplashScreen.hideAsync(); }, SLOW_AFTER_MS);
      let limitId: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<never>((_, reject) => { limitId = setTimeout(() => reject(new Error('update check: no answer')), QUICK_WAIT_MS); });
      try {
        const check = await Promise.race([Updates.checkForUpdateAsync(), limit]);
        tripLine({ kind: 'app-open', op: 'update-check', code: check.isAvailable ? 'available' : 'none', n: { ms: Date.now() - tripCheckT0, sinceStart: Date.now() - tripAppStart } }); // ⏱ TRIP LOG
        if (check.isAvailable) {
          setUpdateStage('available');
        } else {
          setUpdateStage('ready');
        }
      } catch {
        tripLine({ kind: 'app-open', op: 'update-check', code: 'failed', n: { ms: Date.now() - tripCheckT0, sinceStart: Date.now() - tripAppStart }, fail: true }); // ⏱ TRIP LOG
        // If check fails (e.g. no network), let the app proceed
        setUpdateStage('ready');
      } finally {
        clearTimeout(slowId);
        clearTimeout(limitId);
      }
      SplashScreen.hideAsync();
    })();
  }, []);

  const [updateError, setUpdateError] = useState(false);

  async function handleUpdate() {
    setUpdating(true);
    setUpdateError(false);
    try {
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    } catch {
      setUpdating(false);
      setUpdateError(true);
    }
  }

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || updateStage !== 'ready') return;

    (async () => {
      const profile = await getUserProfile();
      setHasProfile(!!profile);
    })();
  }, [mounted, updateStage]);

  // Re-check auth state on every navigation change
  useEffect(() => {
    if (!mounted || updateStage !== 'ready') return;

    (async () => {
      const profile = await getUserProfile();
      const profileExists = !!profile;
      setHasProfile(profileExists);

      const currentScreen = segments[1] as string | undefined;
      const inAuth = segments[0] === '(auth)';
      const inMaster = segments[0] === '(master)';
      const inEvent = segments[0] === 'event';

      if (!profileExists) {
        // 'legal' = the in-app Privacy Policy / Terms of Use page (2026-11-07):
        // opened from the sign-in screen's consent line, before any profile exists.
        if (currentScreen !== 'name-entry' && currentScreen !== 'legal') {
          router.replace('/(auth)/name-entry');
        }
        return;
      }

      // The opening screen (app/index.tsx) decides by itself: the last event you
      // had open, or Home. Sending it to Home here raced that choice, so the app
      // always reopened on Home (2026-12-17 point 50, overnight #243; the user:
      // "Yes to all"). A signed-out phone is still sent to sign-in above.
      if ((segments as string[]).length === 0 || (segments[0] as string) === 'index') return;

      // Event screen, organiser screens, and deep link handler are accessible to authenticated users
      const inJoin = segments[0] === 'join';
      if (inEvent || inMaster || inJoin || segments[0] === 'my-photos' || segments[0] === 'guest-uploads' || segments[0] === 'manage-guests' || segments[0] === 'recycle-bin' || segments[0] === 'reported-photos') return;

      if (!inAuth) {
        router.replace('/(auth)/home');
      }
    })();
  }, [mounted, hasProfile, segments, updateStage]);

  // ⏱ 2026-12-12 THE TRIP LOG: every screen opened, by its route NAMES only
  // (e.g. "(auth)/home", "event") — never what is on it. Watching only. Placed
  // above the early return below (hook order).
  const tripScreenName = segments.join('/');
  useEffect(() => {
    if (!tripScreenName) return;
    tripScreen(tripScreenName);
    try { const tag = TRIP_PERF_TAGS[tripScreenName]; if (tag) perfView.open(tag); } catch { /* never fail */ }
    // The first screen after the app opened: the whole opening time.
    if (!tripFirstScreenSent) {
      tripFirstScreenSent = true;
      tripLine({ kind: 'app-open', op: 'first-screen', scr: tripScreenName, n: { ms: Date.now() - tripAppStart } });
    }
  }, [tripScreenName]);

  if (updateStage === 'checking' || updateStage === 'available') {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <LogoBox>
          {updateStage === 'checking' && (
            <ActivityIndicator color="#F5C842" style={styles.spinner} />
          )}
          {updateStage === 'checking' && updateSlow && <Text style={styles.slow}>{SLOW_TEXT}</Text>}

          {updateStage === 'available' && (
            <View style={styles.updateBox}>
              <Text style={styles.updateTitle}>Update Available</Text>
              <Text style={styles.updateMsg}>A new version of MomentsInFrame is ready.</Text>
              {updateError && (
                <Text style={styles.updateErrorMsg}>Download failed. Please check your connection and try again.</Text>
              )}
              <TouchableOpacity
                style={[styles.updateBtn, updating && styles.updateBtnDisabled]}
                onPress={handleUpdate}
                disabled={updating}
              >
                <Text style={styles.updateBtnText}>
                  {updating ? 'Updating…' : updateError ? 'Retry' : 'Update Now'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </LogoBox>
      </SafeAreaProvider>
      </GestureHandlerRootView>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/* ⛔ A STACK, NOT A SLOT (2026-11-01, the user's "Yes"). A <Slot />
            keeps only the screen in front alive, so leaving the Organiser
            group (My Events / Manage Event) for a top-level screen threw the
            group away, and coming back started again at My Events — Manage
            Event → Manage Guests → ✕ landed on My Events. A Stack keeps the
            screens behind alive. Looks unchanged: no animation, no iPhone
            swipe-back (drag-to-select, protected item 5), every screen a
            full-screen card. Android back rules must act only while their
            screen is in front (useFocusEffect) — they stay mounted now. */}
        <Stack
          screenOptions={{
            headerShown: false,
            animation: 'none',
            gestureEnabled: false,
            presentation: 'card',
            contentStyle: { backgroundColor: Colors.background },
          }}
        />
        <OfflineBanner />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = ScaledSheet.create({
  spinner: {
    marginTop: 8,
  },
  slow: { position: 'absolute', left: 0, right: 0, bottom: 110, textAlign: 'center', fontSize: 13, color: '#888780' }, // in its own place: the logo never moves
  updateBox: {
    alignItems: 'center',
    gap: 12,
  },
  updateTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#fff',
  },
  updateMsg: {
    fontSize: 14,
    color: '#ccc',
    textAlign: 'center',
  },
  updateErrorMsg: {
    fontSize: 13,
    color: '#f87171',
    textAlign: 'center',
  },
  updateBtn: {
    marginTop: 8,
    backgroundColor: '#F5C842',
    paddingHorizontal: 36,
    paddingVertical: 14,
    borderRadius: 10,
    borderColor: '#F5C842', ...PAGE_BUTTON,
  },
  updateBtnDisabled: {
    opacity: 0.6,
  },
  updateBtnText: {
    color: '#0F0F0F',
    fontSize: 16,
    fontWeight: '600',
    ...PAGE_BUTTON_TEXT,
  },
});
