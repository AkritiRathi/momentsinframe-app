import { useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, BackHandler, ScrollView, ActivityIndicator,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../constants/colors';
import { REPORT_TEXT, reportedByText } from '../lib/reports';

// ⏸ UNUSED SINCE 2026-12-04 (the user: "Yes to all"): reported photos are
// decided only in Reported Photos now (lib/useDeletePhotos.tsx). Kept for the
// pre-launch tidy-up — marked first, deleted later with the user's yes.
// ⭐ THE REPORTED VIEWER (2026-11-30, the user's yes; R9, S6): opens before an
// Organiser's delete that includes photos waiting for their decision. One at a
// time: the photo, how many reported it, their notes (no names), Delete or
// Keep. Nothing is chosen in advance.
// - Delete / Keep moves to the next; the last one finishes.
// - ‹ Previous shows the earlier choice. "Keep all reported" keeps EVERY one,
//   also those already marked Delete.
// - × (and Android's back button) deletes nothing.
// Drawn ON the page (or inside the full-screen photo), never as its own Modal:
// an iPhone cannot show one over the full-screen photo.

// ⛔ A double tap must never decide the NEXT photo, which appears under the same
// button: Delete and Keep do nothing for a moment after a photo is shown.
const SETTLE_MS = 450;

export type ReviewItem = { id: string; count: number; notes: string[] };
export type ReviewChoices = Record<string, 'delete' | 'keep'>;

export default function ReportedViewer({ items, getUri, onNeedUri, onDone, onClose }: {
  items: ReviewItem[];
  getUri: (id: string) => string | null;
  /** Ask for the picture addresses of these photos. */
  onNeedUri: (ids: string[]) => void;
  onDone: (choices: ReviewChoices) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const [choices, setChoices] = useState<ReviewChoices>({});
  const doneRef = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const item = items[index];
  const shownAt = useRef(Date.now());
  const show = (i: number) => { shownAt.current = Date.now(); setIndex(i); };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { closeRef.current(); return true; });
    return () => sub.remove();
  }, []);

  const needRef = useRef(onNeedUri);
  needRef.current = onNeedUri;
  useEffect(() => {
    needRef.current(items.slice(index, index + 2).map(p => p.id));
  }, [items, index]);

  const finish = (all: ReviewChoices) => {
    if (doneRef.current) return; // a second tap on the last photo
    doneRef.current = true;
    onDone(all);
  };
  const choose = (choice: 'delete' | 'keep') => {
    if (doneRef.current) return;
    if (Date.now() - shownAt.current < SETTLE_MS) return;
    const next = { ...choices, [item.id]: choice };
    setChoices(next);
    if (index === items.length - 1) finish(next);
    else show(index + 1);
  };

  const uri = getUri(item.id);
  const chosen = choices[item.id];
  return (
    <View style={[styles.page, { paddingTop: insets.top, paddingBottom: insets.bottom + 8 }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Reported {index + 1} of {items.length}</Text>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={styles.close}>×</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.photo}>
        {uri
          ? <ExpoImage key={item.id} source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain" cachePolicy="memory-disk" />
          : <ActivityIndicator color={Colors.accent} />}
      </View>

      <View style={styles.info}>
        <Text style={styles.count}>{reportedByText(item.count)}</Text>
        {item.notes.length > 0 && (
          <ScrollView key={item.id} style={styles.notes}>
            {item.notes.map((n, i) => <Text key={i} style={styles.note}>“{n}”</Text>)}
          </ScrollView>
        )}
      </View>

      <View style={styles.row}>
        <TouchableOpacity style={[styles.btn, styles.delete, chosen === 'delete' && styles.chosen]} onPress={() => choose('delete')}>
          <Text style={[styles.btnText, { color: '#fff' }]}>{chosen === 'delete' ? '✓ Delete' : 'Delete'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btn, styles.keep, chosen === 'keep' && styles.chosen]} onPress={() => choose('keep')}>
          <Text style={[styles.btnText, { color: Colors.background }]}>{chosen === 'keep' ? '✓ Keep' : 'Keep'}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.row}>
        <TouchableOpacity
          style={[styles.small, index === 0 && { opacity: 0.3 }]}
          disabled={index === 0}
          onPress={() => show(Math.max(0, index - 1))}
        >
          <Text style={styles.smallText}>‹ Previous</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.small}
          onPress={() => finish(Object.fromEntries(items.map(p => [p.id, 'keep' as const])))}
        >
          <Text style={styles.smallText}>{REPORT_TEXT.keepAll}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Under the standard pop-ups (300) and the note pop-up (290).
  page: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 280, backgroundColor: Colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 },
  title: { fontSize: 18, fontWeight: '700', color: Colors.white },
  close: { fontSize: 28, lineHeight: 30, color: Colors.textMuted },
  photo: { flex: 1, marginHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  info: { paddingHorizontal: 20, paddingTop: 12 },
  count: { fontSize: 15, fontWeight: '700', color: Colors.white },
  notes: { maxHeight: 110, marginTop: 6 },
  note: { fontSize: 14, lineHeight: 20, color: '#ccc', marginBottom: 6 },
  row: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 12 },
  btn: { flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center', borderWidth: 2, borderColor: 'transparent' },
  delete: { backgroundColor: Colors.danger },
  keep: { backgroundColor: Colors.accent },
  chosen: { borderColor: Colors.white },
  btnText: { fontSize: 16, fontWeight: '700' },
  small: { flex: 1, borderRadius: 10, paddingVertical: 11, alignItems: 'center', borderWidth: 0.5, borderColor: '#3a3a3a' },
  smallText: { fontSize: 14, fontWeight: '600', color: Colors.white },
});
