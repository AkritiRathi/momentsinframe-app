import { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, Image, StyleSheet, Dimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../constants/colors';
import { PAGE_BUTTON, PAGE_BUTTON_TEXT, QUIET_BUTTON } from '../constants/buttons';
import { ScaledSheet, sz } from '../constants/scale';

// ⭐ "MISSING FROM DOWNLOAD" VIEWER — ONE FOR THE THREE SCREENS (2026-12-07,
// [universal-zip] decision (a), the user's "Yes": View + Retry on all three).
// Opened by View in "Download complete" (lib/zipDownload.ts) when some photos
// could not be put in the ZIP. Shows ONLY photos that can still be fetched —
// a deleted one has nothing left to show. Moved from app/event.tsx's own
// viewer (same layout, texts and buttons); the website has its own
// (src/components/SkippedPhotosViewer.tsx).
// Inside a Modal the safe area comes from useSafeAreaInsets, never SafeAreaView
// (rule D33) — the Event screen's old copy used SafeAreaView.

export type SkippedPhoto = { id: string; name: string; thumbUrl: string | null };

const SCREEN_WIDTH = Dimensions.get('window').width;

export function SkippedPhotosViewer({ visible, photos, retryCount, onRetry, onClose }: {
  visible: boolean;
  /** The photos to show, already looked up by the screen (missing ones left out). */
  photos: SkippedPhoto[];
  /** How many can be retried (the ids the viewer was opened with). */
  retryCount: number;
  onRetry: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  // Every opening starts at the first photo: the position goes back to the
  // first photo when the viewer CLOSES (while hidden), so a new opening never
  // draws the old position first. The clamp covers a shorter list.
  useEffect(() => { if (!visible) setIndex(0); }, [visible]);
  const shown = Math.min(index, Math.max(photos.length - 1, 0));
  const current = photos[shown];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <Text style={styles.title}>
            Missing from download — {shown + 1} of {photos.length}
          </Text>
          <TouchableOpacity onPress={onClose}>
            <Text style={styles.close}>×</Text>
          </TouchableOpacity>
        </View>
        {/* ⛔ THE EMPTY GUARD: with an empty list there would be no Close
            button below — never strand anyone on this screen. */}
        {photos.length === 0 && (
          <View style={styles.body}>
            <Text style={styles.filename}>These photos are no longer available to show.</Text>
            <TouchableOpacity style={[styles.actionBtn, { marginTop: sz(16) }]} onPress={onClose}>
              <Text style={styles.actionText}>Close</Text>
            </TouchableOpacity>
          </View>
        )}
        {current && (
          <View style={styles.body}>
            {current.thumbUrl
              ? <Image source={{ uri: current.thumbUrl }} style={styles.thumb} resizeMode="contain" />
              : <View style={styles.thumbPlaceholder} />}
            <Text style={styles.filename}>{current.name}</Text>
          </View>
        )}
        <View style={styles.nav}>
          <TouchableOpacity
            style={[styles.navBtn, shown === 0 && { opacity: 0.3 }]}
            onPress={() => setIndex(Math.max(0, shown - 1))}
            disabled={shown === 0}
          >
            <Text style={styles.navBtnText}>‹ Previous</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.navBtn, shown >= photos.length - 1 && { opacity: 0.3 }]}
            onPress={() => setIndex(Math.min(photos.length - 1, shown + 1))}
            disabled={shown >= photos.length - 1}
          >
            <Text style={styles.navBtnText}>Next ›</Text>
          </TouchableOpacity>
        </View>
        {photos.length > 0 && shown === photos.length - 1 && (
          <View style={styles.actions}>
            {retryCount > 0 && (
              <TouchableOpacity style={styles.actionBtn} onPress={onRetry}>
                <Text style={styles.actionText}>Retry {retryCount} as ZIP</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={[styles.actionBtn, { borderColor: 'transparent' }]} onPress={onClose}>
              <Text style={[styles.actionText, { color: Colors.textMuted }]}>Close</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = ScaledSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 8, borderBottomWidth: 0.5, borderBottomColor: '#1a1a1a' },
  title: { fontSize: 14, fontWeight: '600', color: Colors.white, flex: 1 },
  close: { fontSize: 26, color: Colors.textMuted, paddingLeft: 16 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  thumb: { width: SCREEN_WIDTH - 48, height: SCREEN_WIDTH - 48, borderRadius: 12, marginBottom: 16 },
  thumbPlaceholder: { width: SCREEN_WIDTH - 48, height: SCREEN_WIDTH - 48, borderRadius: 12, backgroundColor: '#1a1a1a', marginBottom: 16 },
  filename: { fontSize: 13, color: Colors.textMuted, textAlign: 'center' },
  nav: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 16 },
  navBtn: { paddingVertical: 10, paddingHorizontal: 16 },
  navBtnText: { fontSize: 15, color: Colors.accent, fontWeight: '600' },
  actions: { paddingHorizontal: 20, paddingBottom: 32, gap: 10 },
  actionBtn: { borderWidth: 0.5, borderColor: Colors.cardBorder, borderRadius: 12, padding: 14, alignItems: 'center', ...PAGE_BUTTON, ...QUIET_BUTTON },
  actionText: { fontSize: 14, fontWeight: '600', color: Colors.white, ...PAGE_BUTTON_TEXT },
// KEEP as written (2026-12-18, the size rule — constants/scale.ts): screen-width based.
}, { thumb: true, thumbPlaceholder: true });
