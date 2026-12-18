import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ActivityIndicator, Dimensions, Image, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { POPUP_BUTTON, POPUP_BUTTON_TEXT, QUIET_BUTTON } from '../constants/buttons';
import { Colors } from '../constants/colors';
import { ScaledSheet } from '../constants/scale';
import { SLOW_AFTER_MS, SLOW_TEXT } from './WaitLine';

// ⭐ THE APP'S LOGO SCREEN, drawn by the app (2026-12-04, the user: "Instead of
// the black screen can we show the screen where the app logo is there - the one
// when we show when the app is loading." → "Yes to all"). The same picture as
// the iPhone's loading screen (assets/splash-screen.png), on both phones.
// Shown while Reported Photos opens on one photo, so neither the screen before
// nor the list flashes in between.
// `onCancel` (2026-12-19): still waiting after 5 s → the slow line and Cancel, as everywhere.
export default function LogoScreen({ onCancel }: { onCancel?: () => void } = {}) {
  return (
    <View style={styles.cover}>
      <ExpoImage source={require('../assets/splash-screen.png')} style={StyleSheet.absoluteFill} contentFit="cover" />
      {onCancel && <SlowBox onCancel={onCancel} />}
    </View>
  );
}

/** After 5 s: the slow line and Cancel, in their own place near the bottom (the logo never moves). */
function SlowBox({ onCancel }: { onCancel: () => void }) {
  const [slow, setSlow] = useState(false);
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(id);
  }, []);
  if (!slow) return null;
  return (
    <View style={[logoStyles.slowBox, { bottom: insets.bottom + 90 }]}>
      <Text style={logoStyles.slow}>{SLOW_TEXT}</Text>
      <TouchableOpacity onPress={onCancel} style={logoStyles.cancel}>
        <Text style={logoStyles.cancelText}>Cancel</Text>
      </TouchableOpacity>
    </View>
  );
}

/**
 * ⭐ THE LOGO WITH SOMETHING UNDER IT — ONE place (2026-12-18). The screen the app opens
 * with (app/_layout.tsx: the spinner, then "Update Available") and the wait before Find
 * My Photos (LogoWait below) are this same piece, so they always look alike.
 */
export function LogoBox({ children }: { children?: ReactNode }) {
  return (
    <View style={logoStyles.box}>
      <Image source={require('../assets/feature_graphic.png')} style={logoStyles.graphic} resizeMode="contain" />
      {children}
    </View>
  );
}

/**
 * ⭐ A WAIT BEHIND THE LOGO (2026-12-18, the user: "why can we not have the cover where
 * the MomentsInFrame logo is shown and the spinner underneath the logo" → "Yes"). Find My
 * Photos: over the Event screen while it asks "is it ready?", then the screen's own
 * opening — the same picture, so the Event screen never flashes in between.
 * After 5 s: "Slow connection — still trying…" and Cancel (components/WaitLine.tsx).
 * They sit in their own place near the bottom, so the logo never moves.
 */
export function LogoWait({ onCancel }: { onCancel: () => void }) {
  return (
    <View style={logoStyles.wait}>
      <LogoBox><ActivityIndicator color={Colors.accent} style={logoStyles.spinner} /></LogoBox>
      <SlowBox onCancel={onCancel} />
    </View>
  );
}

/**
 * ⛔ iPhone only (rule D58; the user, 2026-12-04: "On Samsung its fine"). On an
 * iPhone the screen change waits until the full-screen photo has gone, so its
 * fade showed the screen behind it for a moment. `show()` puts the logo over
 * that screen first; it goes again by itself once Reported Photos is on top.
 * On Android it does nothing.
 */
export function useLogoCover(): [boolean, () => void] {
  const [cover, setCover] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  // Back on this screen (even within the 2 seconds): never under the logo.
  useFocusEffect(useCallback(() => { setCover(false); }, []));
  const show = () => {
    if (Platform.OS !== 'ios') return;
    setCover(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCover(false), 2000);
  };
  return [cover, show];
}

const LOGO_W = Dimensions.get('window').width * 0.8;
const logoStyles = ScaledSheet.create({
  wait: { ...StyleSheet.absoluteFillObject, zIndex: 50 },
  box: { flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center', paddingHorizontal: Platform.OS === 'android' ? 16 : 32 },
  graphic: { width: LOGO_W, height: LOGO_W / 2.05, marginBottom: 40 },
  spinner: { marginTop: 8 },
  slowBox: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  slow: { fontSize: 13, color: Colors.textMuted },
  cancel: { marginTop: 18, borderWidth: 1.5, paddingHorizontal: 28, ...POPUP_BUTTON, ...QUIET_BUTTON },
  cancelText: { color: '#999', ...POPUP_BUTTON_TEXT },
  // KEEP as written: the logo is screen-width based (constants/scale.ts).
}, { graphic: true });

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFillObject, zIndex: 300, backgroundColor: '#000000' },
});
