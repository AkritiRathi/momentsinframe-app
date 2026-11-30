import { View, Text, StyleSheet } from 'react-native';
import { REPORT_TEXT } from '../lib/reports';

// ⭐ THE "REPORTED" MARK on a small picture (2026-11-30, Report a photo):
// bottom left, also while selecting. "New" is top left and the tick circle top
// right. ⛔ It only draws: no touch, so drag-to-select is not affected.
export default function ReportedMark() {
  return (
    <View style={styles.mark} pointerEvents="none">
      <Text style={styles.text}>{REPORT_TEXT.mark}</Text>
    </View>
  );
}

// The size of the green "New" mark, in red.
const styles = StyleSheet.create({
  mark: { position: 'absolute', bottom: 5, left: 5, backgroundColor: '#E53935', borderRadius: 99, paddingHorizontal: 6, paddingVertical: 2 },
  text: { fontSize: 9, fontWeight: '800', color: '#fff', letterSpacing: 0.3 },
});
