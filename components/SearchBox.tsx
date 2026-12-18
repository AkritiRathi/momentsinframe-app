import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { StyleProp, TextStyle, ViewStyle } from 'react-native';
import HintTextInput from './HintTextInput';
import { Colors } from '../constants/colors';
import { ScaledSheet } from '../constants/scale';

// ⭐ THE ONE SEARCH BOX (2026-10-30, the user's yes) — every search box in the
// app uses this, on iPhone and Android. Its hint is drawn by the app, never by
// the phone (see HintTextInput). ⛔ Do not add a search box with a raw
// TextInput `placeholder`: the memory audit fails if one appears
// (reference_memory_forensics.py, "search boxes use the shared SearchBox").
// The website has no search box yet; when it needs one, it gets a matching
// web SearchBox with the same look and behaviour (universal = iOS, Android, web).
// ⭐ 2026-12-16 (the user: "Yes to all"): a "Clear" button on the right; it empties
// the box only (the page and any ticks stay). Here, so all five search boxes get it.
// 2026-12-17 (the user: "Yes to all"): always shown — greyed and not tappable while
// the box is empty (was: shown only while something is typed).

type Props = {
  value: string;
  onChangeText: (t: string) => void;
  hint?: string;
  // Optional per-screen look; the default is the Manage Event look.
  inputStyle?: StyleProp<TextStyle>;
  wrapStyle?: StyleProp<ViewStyle>;
};

export default function SearchBox({ value, onChangeText, hint = 'Search by name or number', inputStyle, wrapStyle }: Props) {
  return (
    <View style={wrapStyle ?? styles.wrap}>
      <View style={styles.row}>
        <HintTextInput
          containerStyle={styles.grow}
          style={inputStyle ?? styles.input}
          value={value}
          onChangeText={onChangeText}
          hint={hint}
          autoCorrect={false}
        />
        <TouchableOpacity
          style={[styles.clear, value === '' && styles.clearOff]}
          disabled={value === ''}
          onPress={() => onChangeText('')}
          accessibilityLabel="Clear search"
        >
          <Text style={[styles.clearText, value === '' && styles.clearTextOff]}>Clear</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = ScaledSheet.create({
  wrap: { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: '#222' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  input: { backgroundColor: '#1E1E1E', borderRadius: 8, padding: 10, fontSize: 14, color: Colors.white, borderWidth: 0.5, borderColor: '#333' },
  clear: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8, borderWidth: 0.5, borderColor: '#333', backgroundColor: '#1E1E1E' },
  clearText: { fontSize: 13, fontWeight: '700', color: Colors.accent },
  clearOff: { opacity: 0.4 },
  clearTextOff: { color: Colors.textMuted },
});
