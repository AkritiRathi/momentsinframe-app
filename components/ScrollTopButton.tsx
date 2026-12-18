// ⭐ THE ONE "↑ Top" BUTTON (2026-12-09, [top-button-all], the user: "Yes"; memory
// project_universal_grid.md). The Event screen's button, now on the Event screen,
// Guest Uploads, Find My Photos and the Recycle bin. The screen shows it once the
// list is scrolled down (over 300 points) and passes what it does on a tap — a
// normal smooth scroll all the way to the top. (It used to stop short after a drag
// + Cancel: the real cause was the list guessing the heights of rows it had not
// drawn yet; fixed at the root by giving FlashList each row's kind, getItemType.)
import { TouchableOpacity, Text, StyleSheet } from 'react-native';
import { ScaledSheet } from '../constants/scale';
import { tripLine } from '../lib/tripLog'; // ⏱ TRIP LOG 2026-12-14 — remove after the trip

export default function ScrollTopButton({ visible, bottom, onPress }: {
  visible: boolean;
  /** Distance from the bottom of the list's area (the screen adds the safe area where needed). */
  bottom: number;
  onPress: () => void;
}) {
  if (!visible) return null;
  return (
    <TouchableOpacity style={[styles.btn, { bottom }]} onPress={() => { tripLine({ kind: 'button', op: 'scroll-top' }); onPress(); }}>
      <Text style={styles.text}>↑ Top</Text>
    </TouchableOpacity>
  );
}

const styles = ScaledSheet.create({
  // The Event screen's styles, moved here word for word (2026-12-09).
  btn: { position: 'absolute', alignSelf: 'center', zIndex: 15, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 20, paddingVertical: 8, paddingHorizontal: 16, alignItems: 'center' },
  text: { color: '#fff', fontSize: 13, fontWeight: '600' },
});
