import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { FlashList, FlashListRef } from '@shopify/flash-list';
import { Image as ExpoImage } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../constants/colors';
import { SettingsHeader, SETTINGS_PAGE_MARGIN } from '../components/SettingsRows';
import NotePopup from '../components/NotePopup';
import { useAlert } from '../lib/useAlert';
import {
  decideReport, getReportedPhotos, withdrawReport,
  MyReport, MyReportedPhoto, OrganiserReport, ReportedPhotosData,
} from '../lib/api';
import { oneNoteForAll, reportedByText, reportedPhotosIntro, REPORT_TEXT, STATUS_TEXT } from '../lib/reports';
import { notePhotoRemoved } from '../lib/galleryRefresh';

// ⭐ REPORTED PHOTOS (2026-11-30, the user's yes; memory project_report_a_photo).
// The Organiser: every reported photo, waiting ones first, with Remove / Keep.
// Guests and Admins: the photos they reported (Withdraw report while waiting)
// and, under it, their own photos that were reported (picture + status only).
// - The server decides who the person is, every time the list is read.
// - Small pictures only. They stay after a removal (from the hidden copy).
// Opened from My Settings, the bell, Manage Event and "Reported by {n}".

type Row =
  | { kind: 'intro'; key: string; text: string }
  | { kind: 'empty'; key: string; text: string }
  | { kind: 'heading'; key: string; text: string }
  | { kind: 'organiser'; key: string; photo: OrganiserReport }
  | { kind: 'mine'; key: string; report: MyReport }
  | { kind: 'uploaded'; key: string; photo: MyReportedPhoto };

function rowsOf(data: ReportedPhotosData): Row[] {
  if (data.role === 'organiser') {
    return [
      { kind: 'intro', key: 'intro', text: reportedPhotosIntro('organiser', false, true) },
      ...(data.photos.length === 0 ? [{ kind: 'empty' as const, key: 'empty', text: REPORT_TEXT.emptyOrganiser }] : []),
      ...data.photos.map(photo => ({ kind: 'organiser' as const, key: `o_${photo.photoId}`, photo })),
    ];
  }
  return [
    { kind: 'intro', key: 'intro', text: reportedPhotosIntro(data.role, data.findMyPhotos, data.photosShown) },
    // Also above "Your photos that were reported" (S12).
    ...(data.reported.length === 0 ? [{ kind: 'empty' as const, key: 'empty', text: REPORT_TEXT.emptyPerson }] : []),
    ...data.reported.map(report => ({ kind: 'mine' as const, key: `m_${report.photoId}`, report })),
    ...(data.uploaded.length > 0 ? [{ kind: 'heading' as const, key: 'heading', text: REPORT_TEXT.yours }] : []),
    ...data.uploaded.map(photo => ({ kind: 'uploaded' as const, key: `u_${photo.photoId}`, photo })),
  ];
}
const photoIdOf = (row: Row): string | null =>
  row.kind === 'organiser' || row.kind === 'uploaded' ? row.photo.photoId
    : row.kind === 'mine' ? row.report.photoId : null;

export default function ReportedPhotosScreen() {
  const params = useLocalSearchParams<{ slug: string; photoId?: string }>();
  const slug = params.slug;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showAlert, alertOverlay } = useAlert();

  const [data, setData] = useState<ReportedPhotosData | null>(null);
  // null = fine. refused = no access any more: trying again cannot help.
  const [problem, setProblem] = useState<null | { kind: 'failed' } | { kind: 'refused'; error: string }>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [asking, setAsking] = useState<null | { what: 'keep' | 'remove'; photoId: string }>(null);

  // The newest read wins; a photo that turns out removed here also goes from
  // the screens behind (also when the answer to Remove itself was lost).
  const reads = useRef(0);
  const waitingBefore = useRef<Set<string>>(new Set());
  const load = useCallback(async () => {
    const mine = ++reads.current;
    const answer = await getReportedPhotos(slug);
    if (mine !== reads.current) return;
    if (answer.kind !== 'ok') {
      setProblem(answer.kind === 'refused' ? { kind: 'refused', error: answer.error } : { kind: 'failed' });
      setData(null); // never an old list: it could offer a decision already made
      return;
    }
    if (answer.data.role === 'organiser') {
      for (const p of answer.data.photos) {
        if (p.status === 'removed' && waitingBefore.current.has(p.photoId)) notePhotoRemoved(slug, p.photoId);
      }
      waitingBefore.current = new Set(answer.data.photos.filter(p => p.status === 'waiting').map(p => p.photoId));
    }
    setProblem(null);
    setData(answer.data);
  }, [slug]);
  useEffect(() => { void load(); }, [load]);

  // One action at a time; the list is read again after every answer.
  async function act(run: () => Promise<{ success?: boolean; error?: string }>, done?: () => void) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const answer = await run();
      if (answer?.success) done?.();
      else showAlert('Error', answer?.error ?? 'Please try again.');
      setAsking(null);
    } catch {
      // Saved or not? The list says. The note stays, to try again (below).
      showAlert('Something went wrong', 'Please try again.');
    }
    await load();
    busyRef.current = false;
    setBusy(false);
  }
  const keep = (photoId: string, note: string) =>
    act(() => decideReport(slug, photoId, { decision: 'keep' }, note));
  const remove = (photoId: string, how: 'bin' | 'delete', note: string) =>
    act(
      () => decideReport(slug, photoId, { decision: 'remove', how }, note),
      () => notePhotoRemoved(slug, photoId),
    );
  const askWithdraw = (photoId: string) =>
    showAlert(REPORT_TEXT.withdrawTitle, REPORT_TEXT.withdrawMessage, [
      { text: 'Withdraw', onPress: () => { void act(() => withdrawReport(slug, photoId)); } },
      { text: 'Cancel', style: 'cancel' },
    ]);

  // No answer, but the photo is decided after all: nothing left to ask.
  useEffect(() => {
    if (!asking || !data) return;
    const waiting = data.role === 'organiser' && data.photos.some(p => p.photoId === asking.photoId && p.status === 'waiting');
    if (!waiting) setAsking(null);
  }, [data, asking]);

  const rows = useMemo(() => (data ? rowsOf(data) : []), [data]);

  // Opened for one photo (the bell, "Reported by {n}"): show it, once.
  const listRef = useRef<FlashListRef<Row>>(null);
  const shownRef = useRef(false);
  const showPhoto = useCallback(() => {
    if (shownRef.current || !params.photoId) return;
    const index = rows.findIndex(r => photoIdOf(r) === params.photoId);
    shownRef.current = true;
    if (index > 0) {
      listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0.3 })?.catch(() => {});
    }
  }, [rows, params.photoId]);

  function renderRow({ item }: { item: Row }) {
    switch (item.kind) {
      case 'intro': return <Text style={styles.intro}>{item.text}</Text>;
      case 'empty': return <Text style={styles.empty}>{item.text}</Text>;
      case 'heading': return <Text style={styles.heading}>{item.text}</Text>;
      case 'uploaded': return (
        <View style={styles.card}>
          <Picture uri={item.photo.thumbUrl} id={item.photo.photoId} />
          <View style={styles.body}><Text style={styles.status}>{STATUS_TEXT[item.photo.status]}</Text></View>
        </View>
      );
      case 'mine': {
        const r = item.report;
        return (
          <View style={styles.card}>
            <Picture uri={r.thumbUrl} id={r.photoId} />
            <View style={styles.body}>
              <Text style={styles.status}>{STATUS_TEXT[r.status]}</Text>
              {!!r.note && <Text style={styles.note}>“{r.note}”</Text>}
              {!!r.organiserNote && <OrganiserNote note={r.organiserNote} />}
              {r.status === 'waiting' && (
                <TouchableOpacity style={[styles.btn, styles.single]} disabled={busy} onPress={() => askWithdraw(r.photoId)}>
                  <Text style={styles.btnText}>{REPORT_TEXT.withdraw}</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        );
      }
      case 'organiser': {
        const p = item.photo;
        const waiting = p.status === 'waiting';
        const shared = waiting ? null : oneNoteForAll(p.reports);
        return (
          <View style={styles.card}>
            <Picture uri={p.thumbUrl} id={p.photoId} />
            <View style={styles.body}>
              {!waiting && <Text style={styles.status}>{STATUS_TEXT[p.status]}</Text>}
              <Text style={styles.count}>{reportedByText(p.count)}</Text>
              {p.reports.map((r, i) => (
                <View key={i} style={styles.reporter}>
                  <Text style={styles.name}>{r.name}</Text>
                  {!!r.note && <Text style={styles.note}>“{r.note}”</Text>}
                  {!waiting && !shared && !!r.organiserNote && <OrganiserNote note={r.organiserNote} />}
                </View>
              ))}
              {!!shared && <OrganiserNote note={shared} />}
              {waiting && (
                <View style={styles.btnRow}>
                  <TouchableOpacity style={[styles.btn, styles.remove]} disabled={busy} onPress={() => setAsking({ what: 'remove', photoId: p.photoId })}>
                    <Text style={[styles.btnText, { color: '#fff' }]}>Remove</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.btn, styles.keep]} disabled={busy} onPress={() => setAsking({ what: 'keep', photoId: p.photoId })}>
                    <Text style={[styles.btnText, { color: Colors.background }]}>Keep</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        );
      }
    }
  }

  return (
    <View style={[styles.page, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.header}>
        <SettingsHeader title="Reported Photos" onBack={() => (router.canGoBack() ? router.back() : router.replace('/(auth)/home'))} />
      </View>

      {data ? (
        <FlashList
          ref={listRef}
          data={rows}
          keyExtractor={row => row.key}
          getItemType={row => row.kind}
          renderItem={renderRow}
          extraData={busy}
          onLoad={showPhoto}
          contentContainerStyle={{ paddingHorizontal: SETTINGS_PAGE_MARGIN, paddingBottom: insets.bottom + 24 }}
        />
      ) : problem?.kind === 'refused' ? (
        <View style={styles.centre}><Text style={styles.problem}>{problem.error}</Text></View>
      ) : problem ? (
        <View style={styles.centre}>
          <Text style={styles.problem}>{"Couldn't load."}</Text>
          <TouchableOpacity style={styles.retry} onPress={() => { setProblem(null); void load(); }}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.centre}><ActivityIndicator color={Colors.accent} /></View>
      )}

      {asking?.what === 'keep' && (
        <NotePopup
          title={REPORT_TEXT.keepTitle}
          hint={REPORT_TEXT.decisionHint}
          busy={busy}
          buttons={[{ text: 'Keep', onPress: note => { void keep(asking.photoId, note); } }]}
          onCancel={() => setAsking(null)}
        />
      )}
      {asking?.what === 'remove' && (
        <NotePopup
          title={REPORT_TEXT.removeTitle}
          message={REPORT_TEXT.removeMessage}
          hint={REPORT_TEXT.decisionHint}
          busy={busy}
          buttons={[
            { text: 'Move to Recycle bin', onPress: note => { void remove(asking.photoId, 'bin', note); } },
            // Asks again, like every permanent delete. The note stays open behind it.
            { text: 'Delete permanently', style: 'destructive', onPress: note => {
              showAlert('Delete permanently?', 'This cannot be undone.', [
                { text: 'Delete permanently', style: 'destructive', onPress: () => { void remove(asking.photoId, 'delete', note); } },
                { text: 'Cancel', style: 'cancel' },
              ]);
            } },
          ]}
          onCancel={() => setAsking(null)}
        />
      )}
      {busy && (
        <View style={styles.busy}><ActivityIndicator size="large" color={Colors.accent} /></View>
      )}
      {alertOverlay}
    </View>
  );
}

// The small picture. No file = a plain grey box with no words (S13) — never
// because the photo was removed: that keeps its picture.
function Picture({ uri, id }: { uri: string | null; id: string }) {
  return uri
    ? <ExpoImage source={{ uri }} style={styles.picture} contentFit="cover" recyclingKey={id} />
    : <View style={styles.picture} />;
}

function OrganiserNote({ note }: { note: string }) {
  return (
    <View style={styles.organiserNote}>
      <Text style={styles.noteLabel}>{REPORT_TEXT.organiserNote}</Text>
      <Text style={styles.noteText}>{note}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
  header: { paddingHorizontal: SETTINGS_PAGE_MARGIN },
  intro: { fontSize: 13, lineHeight: 19, color: '#BBB', textAlign: 'justify', marginBottom: 16 },
  empty: { fontSize: 14, color: Colors.textMuted, textAlign: 'center', paddingVertical: 24 },
  heading: { fontSize: 15, fontWeight: '700', color: Colors.white, marginTop: 12, marginBottom: 8 },
  card: { flexDirection: 'row', gap: 12, backgroundColor: '#1A1A1A', borderWidth: 0.5, borderColor: '#2A2A2A', borderRadius: 8, padding: 12, marginBottom: 8 },
  picture: { width: 88, height: 88, borderRadius: 6, backgroundColor: '#2A2A2A' },
  body: { flex: 1 },
  status: { fontSize: 14, fontWeight: '700', color: Colors.white, marginBottom: 4 },
  count: { fontSize: 14, fontWeight: '600', color: Colors.accent },
  reporter: { marginTop: 8 },
  name: { fontSize: 14, fontWeight: '600', color: Colors.white },
  note: { fontSize: 13, lineHeight: 19, color: '#ccc', marginTop: 2 },
  organiserNote: { marginTop: 8 },
  noteLabel: { fontSize: 12, color: Colors.textMuted },
  noteText: { fontSize: 13, lineHeight: 19, color: Colors.white, marginTop: 2 },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  btn: { flex: 1, borderRadius: 8, paddingVertical: 10, alignItems: 'center', borderWidth: 0.5, borderColor: '#3a3a3a' },
  single: { flex: 0, alignSelf: 'flex-start', paddingHorizontal: 14, marginTop: 12 },
  remove: { backgroundColor: Colors.danger, borderColor: Colors.danger },
  keep: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  btnText: { fontSize: 14, fontWeight: '700', color: Colors.white },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 36, gap: 14 },
  problem: { fontSize: 15, color: Colors.textMuted, textAlign: 'center' },
  retry: { borderWidth: 0.5, borderColor: Colors.accent, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 20 },
  retryText: { fontSize: 14, fontWeight: '600', color: Colors.accent },
  // Over the note pop-up (290), under the standard pop-ups (300).
  busy: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 295, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
});
