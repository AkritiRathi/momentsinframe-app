// ⭐ THE ONE GALLERY LINE (2026-12-09, [universal-grid] stage 2, the user: "Yes" to
// points 3 + 4; memory project_universal_grid.md). "n in Photo Gallery · n in Other
// Photos Gallery" under the heading of Guest Uploads and Find My Photos. The gallery
// being scrolled through is gold and bold (Guest Uploads since 2026-12-08; Find My
// Photos since 2026-12-09 — the user: "What I want in Find my photos is that the
// heading of n in Photos Gallery . n in Other Photos Gallery to change color as it
// does in Manage Guest"). Shown for ONE gallery too (the user, 2026-12-08: "same for
// if in 1 or both gallery"). Guest Uploads' look, moved here unchanged.
import { Text, StyleSheet } from 'react-native';
import { Colors } from '../constants/colors';
import { ScaledSheet } from '../constants/scale';

export default function GalleryCountLine({ mainCount, otherCount, current }: {
  mainCount: number;
  otherCount: number;
  /** The gallery being scrolled through — shown gold. */
  current: 'main' | 'other';
}) {
  if (mainCount <= 0 && otherCount <= 0) return null;
  return (
    <Text style={styles.line}>
      {mainCount > 0 && (
        <Text style={current === 'main' && styles.lit}>{mainCount} in Photo Gallery</Text>
      )}
      {mainCount > 0 && otherCount > 0 && ' · '}
      {otherCount > 0 && (
        <Text style={current === 'other' && styles.lit}>{otherCount} in Other Photos</Text>
      )}
    </Text>
  );
}

const styles = ScaledSheet.create({
  // Guest Uploads' styles (guestMetaSub + galleryLineLit), moved here word for word.
  line: { fontSize: 12, color: '#666', textAlign: 'center', marginTop: 2 },
  lit: { color: Colors.accent, fontWeight: '600' },
});
