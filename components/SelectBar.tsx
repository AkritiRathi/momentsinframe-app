// ⭐ THE ONE SELECT BAR (2026-12-09, [universal-grid] stage 2, the user: "Yes for both";
// memory project_universal_grid.md). Used by the Event screen (in the list AND the
// pinned copy), Guest Uploads, Find My Photos and the Recycle bin. Left to right:
// the number ticked · "Select all" (reads "Clear" once everything that can be ticked
// is ticked — the user: "Yes for all 5") · Cancel · the screen's action buttons
// (Download / Delete / Restore) with a coloured word AND a coloured outline.
// Only the LOOK lives here: each screen passes what every button does, and each
// screen keeps where the bar sits (the Event screen pins it; the other three keep
// it fixed above the list — the user: "No, I do not want the Guest Uploads and the
// Find my photos to have the scrolling feature").
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Colors } from '../constants/colors';
import { ScaledSheet } from '../constants/scale';

export type SelectBarAction = {
  label: string;
  tone: 'danger' | 'accent';
  onPress: () => void;
  /** Cannot be tapped (and dimmed): nothing ticked, or the screen is busy. */
  disabled?: boolean;
  /** Dimmed but still tappable — the bin's Restore after the event expired, so its tap can say why. */
  dimmed?: boolean;
};

export default function SelectBar({ count, allSelected, onSelectAll, onCancel, actions }: {
  count: number;
  /** Everything that can be ticked is ticked → the button reads "Clear". */
  allSelected: boolean;
  onSelectAll: () => void;
  onCancel: () => void;
  actions: SelectBarAction[];
}) {
  return (
    <View style={styles.bar}>
      <Text style={styles.count}>{count}</Text>
      <View style={styles.btns}>
        <Pressable style={styles.btn} onPress={onSelectAll}>
          <Text style={styles.btnText}>{allSelected ? 'Clear' : 'Select all'}</Text>
        </Pressable>
        <Pressable style={styles.btn} onPress={onCancel}>
          <Text style={styles.btnText}>Cancel</Text>
        </Pressable>
        {actions.map(a => {
          const colour = a.tone === 'danger' ? Colors.danger : Colors.accent;
          return (
            <Pressable
              key={a.label}
              style={[styles.btn, { borderColor: colour }, (a.disabled || a.dimmed) && { opacity: 0.4 }]}
              disabled={!!a.disabled}
              onPress={a.onPress}
            >
              <Text style={[styles.btnText, { color: colour }]}>{a.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = ScaledSheet.create({
  // The Event screen's select bar styles, moved here (2026-12-09).
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, backgroundColor: Colors.background, gap: 8 },
  count: { fontSize: 22, fontWeight: '500', color: Colors.white, lineHeight: 24 },
  btns: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' },
  btn: { borderWidth: 0.5, borderColor: Colors.cardBorder, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9 },
  btnText: { fontSize: 13, color: Colors.textMuted },
});
