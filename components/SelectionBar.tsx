// ⭐ THE ONE BOTTOM BAR FOR "SEVERAL AT ONCE" (2026-12-17, the user: "Yes to all").
// Used by Allowed Guests → From contacts (gold "Add n people") and Allowed Guests
// → Remove (red "Remove n guests"):
//   "Selected: names…" (newest first, a few names then "+n more", 2 lines max)
//   [ Cancel ]  [ action ]  — the two buttons ALWAYS the same width (the user,
//   2026-12-17: "if its in the same row the width has to be the same"); the text
//   sits in the middle, so a longer label simply has less space at its sides.
// The screen places it (fixed at the bottom) and shows it only while something
// is selected.
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../constants/colors';
import { PAGE_BUTTON, PAGE_BUTTON_TEXT, QUIET_BUTTON } from '../constants/buttons';
import { ScaledSheet } from '../constants/scale';

type Props = {
  names: string[];            // newest first
  actionLabel: string;
  onCancel: () => void;
  onAction: () => void;
  danger?: boolean;           // red action (Remove) instead of gold (Add)
  bottomInset?: number;
};

const SHOWN_NAMES = 4;

export default function SelectionBar({ names, actionLabel, onCancel, onAction, danger, bottomInset = 0 }: Props) {
  const line = names.slice(0, SHOWN_NAMES).join(', ')
    + (names.length > SHOWN_NAMES ? ` +${names.length - SHOWN_NAMES} more` : '');
  return (
    <View style={[styles.bar, { paddingBottom: 12 + bottomInset }]}>
      <Text style={styles.selLine} numberOfLines={2}>Selected: <Text style={styles.selNames}>{line}</Text></Text>
      <View style={styles.row}>
        <TouchableOpacity style={[styles.btn, styles.cancel]} onPress={onCancel}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btn, danger ? styles.danger : styles.action]} onPress={onAction}>
          <Text style={[styles.actionText, danger && styles.dangerText]} numberOfLines={1}>{actionLabel}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** Space the list must leave at its end so its last rows are never under the bar. */
export const SELECTION_BAR_SPACE = 180; // the bar (~120) + an iPhone home bar, with room to spare (review fix 2026-12-17)

const styles = ScaledSheet.create({
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, backgroundColor: Colors.background, borderTopWidth: 0.5, borderTopColor: '#222' },
  selLine: { fontSize: 12, color: Colors.textMuted, lineHeight: 17, marginBottom: 10 },
  selNames: { color: Colors.white, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 10 },
  // Every button has the SAME 1.5 outline (2026-12-17, the user: "Yes for both"):
  // the layout counts the outline before sharing the width, so different outlines
  // made Cancel a little wider. Now the two are exactly equal.
  btn: { flex: 1, borderRadius: 14, paddingVertical: 16, paddingHorizontal: 8, alignItems: 'center', borderWidth: 1.5, borderColor: 'transparent', ...PAGE_BUTTON },
  cancel: { borderColor: '#333', ...QUIET_BUTTON },
  cancelText: { fontSize: 16, fontWeight: '700', color: '#999', ...PAGE_BUTTON_TEXT },
  action: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  actionText: { fontSize: 16, fontWeight: '800', color: Colors.background, ...PAGE_BUTTON_TEXT },
  danger: { backgroundColor: 'rgba(229,57,53,0.12)', borderColor: Colors.danger },
  dangerText: { color: Colors.danger },
});
