// ⭐ THE ONE "WAITING" LOOK (2026-12-18, the user: "Yes to all" — the Weak connection
// group): a spinner; after SLOW_AFTER_MS the grey line "Slow connection — still
// trying…"; and, when the wait can be stopped, a Cancel. The 5 s and the words live
// only here; the time limit itself is lib/api.ts QUICK_WAIT_MS.
// WaitLine = inline (inside a panel or page). WaitCover = a full-screen cover drawn ON
// the screen (a plain View, never a Modal: the app's pop-ups are a View overlay and must
// stay visible above it, and a Modal cannot open while another one is closing).
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../constants/colors';
import { POPUP_BUTTON, POPUP_BUTTON_TEXT, QUIET_BUTTON } from '../constants/buttons';
import { ScaledSheet } from '../constants/scale';

export const SLOW_AFTER_MS = 5000;
export const SLOW_TEXT = 'Slow connection — still trying…';

// ⭐ Every page that waits uses this one piece (2026-12-19, the user: "There was no 'cancel' anywhere" → "Yes"):
// the circle at once; after 5 s the line AND Cancel under it. Cancel = back to the screen before, or the panel
// closes. `small` = a page's own small circle (a pop-up cover keeps the large one).
export function WaitLine({ onCancel, label, small }: { onCancel?: () => void; label?: string; small?: boolean }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(id);
  }, []);
  return (
    <View style={styles.wrap}>
      <ActivityIndicator color={Colors.accent} size={small ? 'small' : 'large'} />
      {label ? <Text style={styles.label}>{label}</Text> : null}
      {slow ? <Text style={styles.slow}>{SLOW_TEXT}</Text> : null}
      {slow && onCancel ? (
        <TouchableOpacity onPress={onCancel} style={styles.cancel} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function WaitCover({ onCancel, label }: { onCancel?: () => void; label?: string }) {
  return (
    <View style={styles.cover}>
      <WaitLine onCancel={onCancel} label={label} />
    </View>
  );
}

const styles = ScaledSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 16 },
  label: { marginTop: 14, fontSize: 15, fontWeight: '600', color: Colors.white },
  slow: { marginTop: 10, fontSize: 13, color: Colors.textMuted },
  cancel: { marginTop: 18, borderWidth: 1.5, borderColor: '#333', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 28, ...POPUP_BUTTON, ...QUIET_BUTTON },
  cancelText: { fontSize: 15, fontWeight: '700', color: '#999', ...POPUP_BUTTON_TEXT },
  cover: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.82)', alignItems: 'center', justifyContent: 'center', zIndex: 50 },
});
