import { Stack, useRouter, useSegments } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Dimensions, Image, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import OfflineBanner from '../components/OfflineBanner';
import { Colors } from '../constants/colors';
import * as SplashScreen from 'expo-splash-screen';
import { getUserProfile } from '../lib/storage';
import * as Updates from 'expo-updates';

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

  // On launch, check for update. Block the app until we know.
  useEffect(() => {
    (async () => {
      if (__DEV__) {
        setUpdateStage('ready');
        SplashScreen.hideAsync();
        return;
      }
      try {
        const check = await Updates.checkForUpdateAsync();
        if (check.isAvailable) {
          setUpdateStage('available');
        } else {
          setUpdateStage('ready');
        }
      } catch {
        // If check fails (e.g. no network), let the app proceed
        setUpdateStage('ready');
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

      // Event screen, organiser screens, and deep link handler are accessible to authenticated users
      const inJoin = segments[0] === 'join';
      if (inEvent || inMaster || inJoin || segments[0] === 'my-photos' || segments[0] === 'guest-uploads' || segments[0] === 'manage-guests' || segments[0] === 'recycle-bin' || segments[0] === 'reported-photos') return;

      if (!inAuth) {
        router.replace('/(auth)/home');
      }
    })();
  }, [mounted, hasProfile, segments, updateStage]);

  if (updateStage === 'checking' || updateStage === 'available') {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <View style={styles.splash}>
          <Image source={require('../assets/feature_graphic.png')} style={styles.featureGraphic} resizeMode="contain" />

          {updateStage === 'checking' && (
            <ActivityIndicator color="#F5C842" style={styles.spinner} />
          )}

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
        </View>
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

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Platform.OS === 'android' ? 16 : 32,
  },
  featureGraphic: {
    width: Dimensions.get('window').width * 0.8,
    height: (Dimensions.get('window').width * 0.8) / 2.05,
    marginBottom: 40,
  },
  spinner: {
    marginTop: 8,
  },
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
  },
  updateBtnDisabled: {
    opacity: 0.6,
  },
  updateBtnText: {
    color: '#0F0F0F',
    fontSize: 16,
    fontWeight: '600',
  },
});
