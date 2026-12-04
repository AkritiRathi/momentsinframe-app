import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useFocusEffect } from 'expo-router';

// ⭐ THE APP'S LOGO SCREEN, drawn by the app (2026-12-04, the user: "Instead of
// the black screen can we show the screen where the app logo is there - the one
// when we show when the app is loading." → "Yes to all"). The same picture as
// the iPhone's loading screen (assets/splash-screen.png), on both phones.
// Shown while Reported Photos opens on one photo, so neither the screen before
// nor the list flashes in between.
export default function LogoScreen() {
  return (
    <View style={styles.cover}>
      <ExpoImage source={require('../assets/splash-screen.png')} style={StyleSheet.absoluteFill} contentFit="cover" />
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

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFillObject, zIndex: 300, backgroundColor: '#000000' },
});
