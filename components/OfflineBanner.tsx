import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Network from 'expo-network';
import { ScaledSheet } from '../constants/scale';

export default function OfflineBanner() {
  const [offline, setOffline] = useState(false);
  // Point 42 (2026-12-18, the user: "Yes to all"): stays drawn while it slides OUT
  // (it used to vanish at once), and never catches a tap (the ← under it works).
  const [shown, setShown] = useState(false);
  // ⭐ 2026-12-18 (the user: "Yes to all"): a small strip at the BOTTOM, above the
  // iPhone's home bar / Android's buttons — at the top it covered every screen's ←
  // and title. It slides up from below.
  const slideAnim = useRef(new Animated.Value(40)).current;
  const insets = useSafeAreaInsets();

  useEffect(() => {
    async function checkConnection() {
      const state = await Network.getNetworkStateAsync();
      setOffline(!state.isConnected || !state.isInternetReachable);
    }

    // ⭐ ASK AGAIN A MOMENT LATER (2026-12-18, the user on the Samsung: "No strip shown";
    // it showed only when the app was opened offline). When a connection drops, Android
    // sends one message, and what it says about the connection at that instant can still
    // be the old one — so the strip never came. Two more looks settle it. Android only: the
    // iPhone's message already carries the new state (rule D58).
    let timers: ReturnType<typeof setTimeout>[] = [];
    const unsub = Network.addNetworkStateListener((state) => {
      setOffline(!state.isConnected || !state.isInternetReachable);
      if (Platform.OS !== 'android') return;
      timers.forEach(clearTimeout);
      timers = [1000, 4000].map(ms => setTimeout(() => { checkConnection().catch(() => {}); }, ms));
    });

    checkConnection().catch(() => {});

    return () => { unsub.remove(); timers.forEach(clearTimeout); };
  }, []);

  useEffect(() => {
    if (offline) setShown(true);
    Animated.timing(slideAnim, {
      toValue: offline ? 0 : 40 + insets.bottom,
      duration: 250,
      useNativeDriver: true,
    }).start(({ finished }) => { if (finished && !offline) setShown(false); });
  }, [offline]);

  if (!offline && !shown) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.banner,
        { bottom: insets.bottom, transform: [{ translateY: slideAnim }] },
      ]}
    >
      <Text style={styles.text}>⚠ No internet connection</Text>
    </Animated.View>
  );
}

const styles = ScaledSheet.create({
  banner: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 999,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#dc2626',
  },
  text: { color: '#fff', fontSize: 13, fontWeight: '600' },
});
