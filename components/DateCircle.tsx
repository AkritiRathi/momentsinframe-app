// ⭐ THE ONE DATE-ROW CIRCLE (2026-12-09, [fmp-date-circle], the user: "Yes"; memory
// project_universal_grid.md). The Event screen's look, now also on Guest Uploads and
// Find My Photos: a thin grey ring when not every photo of that date is ticked, gold
// with a white tick when they all are. [Was on Find My Photos: dark when all ticked;
// on Guest Uploads: a thicker whitish ring.] Only the look — each screen keeps its
// own tap (what ticking the whole date does).
import { View, Text, StyleSheet } from 'react-native';
import { Colors } from '../constants/colors';

export default function DateCircle({ selected }: { selected: boolean }) {
  return (
    <View style={[styles.inner, selected && styles.selected]}>
      {selected && <Text style={styles.check}>✓</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  // The Event screen's styles, moved here word for word (2026-12-09).
  inner: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: '#aaa', alignItems: 'center', justifyContent: 'center' },
  selected: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  check: { fontSize: 11, color: '#fff', fontWeight: '700' },
});
