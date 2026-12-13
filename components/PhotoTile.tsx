// ⭐ THE ONE SMALL-PHOTO TILE (2026-12-09, [universal-grid] stage 1 — the user:
// "Yes for all 4" / "Yes for both"; memory project_universal_grid.md).
// Used by the Event screen, Guest Uploads, Find My Photos and the Recycle bin.
// Replaces each screen's own tile (Event/Guest Uploads `PhotoThumb`, Find My
// Photos `Thumb`, the bin's inline tile) — the look of the Event screen's:
// - a grey box until the picture arrives (all four, decision 2);
// - the "New" badge only where the screen passes isNew (the Event screen,
//   decision 4), hidden while selecting;
// - the Reported mark; the tick circle while selecting; a ticked photo is
//   NEVER faded (faded = blocked only, convention 2026-10-21; decision 3);
// - the long-press pulse only when the press STARTS selecting (2026-12-08).
// Screen-specific extras come in as props: `children` (the bin's tags, lock,
// "From Admin"), `canSelect=false` (the bin: someone else's photo — no tick,
// no pulse). Every screen has the same tick and the same 0.35 s long press
// (the bin too since 2026-12-09, the user: "Yes for both").
// ⛔ The ref goes to the touchable itself: the Event screen and Guest Uploads
// measure it to find where a long press started (drag-to-select, protected
// item 5).
import { forwardRef, memo, useRef, type ReactNode } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { LongPressPulse, type PulseHandle } from './LongPressPulse';
import ReportedMark from './ReportedMark';
import { Colors } from '../constants/colors';
import { GRID_THUMB_SIZE } from '../lib/photoGrid';
import { perfView } from '../lib/perf'; // ⏱ TEMPORARY — remove before the launch

type Props = {
  photoId: string;
  thumbUrl: string | null | undefined;
  /** In select (or delete) mode: the tick circle shows, and a long press does not pulse. */
  selecting: boolean;
  isSelected: boolean;
  isReported?: boolean;
  /** The Event screen's "New" badge (hidden while selecting). */
  isNew?: boolean;
  /** false = this photo can't be ticked (the bin: someone else's photo). */
  canSelect?: boolean;
  /** ⏱ PERF — the screens that time their grid (Event, Guest Uploads, Find My Photos). */
  timed?: boolean;
  /** Handed back to onPress as they are (the screen's own position numbers). */
  index: number;
  section?: 'main' | 'other';
  // ⭐ The screen's handlers are called with the photo's id and position, so a
  // screen can pass the SAME function to every tile (useCallback) and unchanged
  // tiles are not redrawn on every tick (as Event / Guest Uploads did before).
  onPress: (photoId: string, index: number, section: 'main' | 'other') => void;
  onLongPress: (photoId: string) => void;
  onPressIn?: () => void;
  children?: ReactNode;
};

const PhotoTile = memo(forwardRef<View, Props>(function PhotoTile({
  photoId, thumbUrl, selecting, isSelected, isReported, isNew, canSelect = true,
  timed, index, section, onPress, onLongPress, onPressIn, children,
}, ref) {
  const pulseRef = useRef<PulseHandle>(null);
  const showTick = selecting && canSelect;
  return (
    <TouchableOpacity
      ref={ref as any}
      style={styles.tile}
      onPress={() => onPress(photoId, index, section ?? 'main')}
      onPressIn={onPressIn}
      onLongPress={() => { if (!selecting && canSelect) pulseRef.current?.pulse(); onLongPress(photoId); }}
      delayLongPress={350}
      activeOpacity={0.85}
    >
      <LongPressPulse ref={pulseRef}>
        {thumbUrl
          ? <ExpoImage
              // ⭐ 2026-12-12 ([thumb-cache-name], the user: "Yes for all"): the phone
              // keeps each small photo under its STORAGE FILE NAME (the address
              // without the signature after "?"), not the whole address — the
              // server signs a new address on every visit, so keyed by the address
              // the phone never found what it already had and downloaded it again.
              // The file name is per event and new whenever a better copy replaces
              // the photo. No hook here (forwardRef + memo; hook-order rule X29).
              source={{ uri: thumbUrl, cacheKey: thumbUrl.split('?')[0] }} style={styles.image} contentFit="cover" cachePolicy="memory-disk" recyclingKey={photoId}
              onLoadStart={timed ? () => perfView.thumbStart(thumbUrl) : undefined}
              onLoad={timed ? (e) => perfView.thumbLoaded(thumbUrl, e?.cacheType) : undefined} /* ⏱ PERF (+ where it came from, 2026-12-13) */
            />
          : <View style={styles.skeleton} />
        }
        {children}
        {isNew && !selecting && (
          <View style={styles.newBadge}>
            <Text style={styles.newBadgeText}>New</Text>
          </View>
        )}
        {isReported && <ReportedMark />}
        {showTick && (
          <View style={[styles.checkbox, isSelected && styles.checkboxSelected]}>
            {isSelected && <Text style={styles.checkboxTick}>✓</Text>}
          </View>
        )}
      </LongPressPulse>
    </TouchableOpacity>
  );
}));
PhotoTile.displayName = 'PhotoTile';
export default PhotoTile;

const styles = StyleSheet.create({
  // The Event screen's tile styles, moved here word for word (2026-12-09).
  tile: { width: GRID_THUMB_SIZE, height: GRID_THUMB_SIZE, backgroundColor: '#1a1a1a' },
  image: { width: '100%', height: '100%' },
  skeleton: { flex: 1, backgroundColor: '#252525' },
  newBadge: { position: 'absolute', top: 5, left: 5, backgroundColor: '#22C55E', borderRadius: 99, paddingHorizontal: 6, paddingVertical: 2 },
  newBadgeText: { fontSize: 9, fontWeight: '800', color: '#fff', letterSpacing: 0.3 },
  checkbox: { position: 'absolute', top: 5, right: 5, width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)', backgroundColor: 'rgba(255,255,255,0.5)', alignItems: 'center', justifyContent: 'center' },
  checkboxSelected: { backgroundColor: Colors.background, borderColor: Colors.white },
  checkboxTick: { fontSize: 11, fontWeight: '800', color: Colors.white },
  // ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms (unused since the bin got the standard tick, the user: "Yes for both"):
  // The Recycle bin's own gold tick (was app/recycle-bin.tsx check / checkOn / checkMark):
  // goldCheck: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: Colors.white, backgroundColor: 'rgba(0,0,0,0.3)', alignItems: 'center', justifyContent: 'center' },
  // goldCheckOn: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  // goldCheckMark: { fontSize: 13, fontWeight: '800', color: Colors.background },
});
