// ⭐ THE REVIEW LOGIN PAGE (2026-12-13, the user: "Yes to all", part 5; memory
// project_apple_review_login.md). MASTER ONLY, from the gear on My Events.
// The Apple review number 5000000000: its Block switch, whether it is on the
// Organiser list, its events (only Delete, two confirmations, no password typed —
// the saved master password is sent), and its sign-ins (newest first, India time)
// with "Clear sign-in history" (two confirmations).
// ⛔ Every hook is above the early returns (hook-order rule X29).
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView, RefreshControl,
  ActivityIndicator, } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { getOrganiserPassword, openOrganiserLoginExpired } from '../../lib/auth';
import { getUserProfile } from '../../lib/storage';
import { getReviewLogin, reviewLoginAction, deleteReviewEvent, type ReviewLoginData } from '../../lib/api';
import { WaitLine } from '../../components/WaitLine';
import { Colors } from '../../constants/colors';
import { useAlert } from '../../lib/useAlert';

import { eventEndText } from '../../lib/eventEndDate';
import AppSwitch from '../../components/AppSwitch';
import { PAGE_BUTTON, PAGE_BUTTON_TEXT, QUIET_BUTTON } from '../../constants/buttons';
import { ScaledSheet } from '../../constants/scale';

const MASTER_PHONE = '8826388888';

// Event dates like My Events (dashboard.tsx); sign-in times in India time (C71).
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
const indiaTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }) + ' IST';

export default function ReviewLoginScreen() {
  const router = useRouter();
  const { showAlert, alertOverlay } = useAlert();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [data, setData] = useState<ReviewLoginData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // what is being done, for the spinner text

  const load = useCallback(async (p: string, pw: string) => {
    setFailed(false);
    try {
      const result = await getReviewLogin(p, pw);
      if (result.error || typeof result.blocked !== 'boolean') { setFailed(true); return; }
      setData(result);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const profile = await getUserProfile();
      if (!profile?.mobile || profile.mobile !== MASTER_PHONE) { router.back(); return; }
      const pw = await getOrganiserPassword();
      // A run-out saved password -> Organiser Login with "Session expired" (lib/auth.ts).
      if (!pw) { openOrganiserLoginExpired(router); return; }
      setPhone(profile.mobile);
      setPassword(pw);
      await load(profile.mobile, pw);
      setLoading(false);
    })();
  }, []);

  async function refresh() {
    if (!phone) return;
    setRefreshing(true);
    await load(phone, password);
    setRefreshing(false);
  }

  async function runAction(action: 'block' | 'unblock' | 'clear-signins', label: string) {
    setBusy(label);
    try {
      const result = await reviewLoginAction(phone, password, action);
      if (result.error) showAlert("Couldn't do that", result.error);
    } catch {
      showAlert("Couldn't do that", 'Please check your connection and try again.');
    } finally {
      setBusy(null);
      await load(phone, password);
    }
  }

  function onSwitch(turnOn: boolean) {
    if (turnOn) {
      showAlert('Block the review number?', "It will be signed out everywhere and can't sign in until you unblock it.", [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Block', style: 'destructive', onPress: () => runAction('block', 'Blocking…') },
      ]);
    } else {
      // 2026-12-14 (the user: "Yes to all"): every pop-up has a heading AND a grey line.
      showAlert('Unblock the review number?', 'It will be able to sign in again.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Unblock', onPress: () => runAction('unblock', 'Unblocking…') },
      ]);
    }
  }

  function onDelete(slug: string, name: string, photoCount: number) {
    showAlert(`Delete '${name}'?`, 'This deletes the event and all its photos.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: () => {
          showAlert(`Delete '${name}'?`, `This permanently deletes the event and all its ${photoCount} photo${photoCount === 1 ? '' : 's'}. This cannot be undone.`, [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete', style: 'destructive', onPress: async () => {
                setBusy('Deleting event…');
                try {
                  const result = await deleteReviewEvent(slug, phone, password);
                  if (result.error) showAlert("Couldn't delete the event", result.error);
                } catch {
                  showAlert("Couldn't delete the event", 'Please check your connection and try again.');
                } finally {
                  setBusy(null);
                  await load(phone, password);
                }
              },
            },
          ]);
        },
      },
    ]);
  }

  function onClear(count: number) {
    showAlert('Clear sign-in history?', "This deletes the review number's list of sign-ins.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear', style: 'destructive', onPress: () => {
          showAlert('Clear sign-in history?', `This permanently deletes all ${count} sign-in${count === 1 ? '' : 's'} of the review number. This cannot be undone.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => runAction('clear-signins', 'Clearing…') },
          ]);
        },
      },
    ]);
  }

  const header = (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
        <Text style={styles.backText}>← Back</Text>
      </TouchableOpacity>
      <Text style={styles.title}>Review login</Text>
      <View style={styles.headerSpacer} />
    </View>
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <View style={styles.loader}><WaitLine small onCancel={() => router.back()} /></View>
        {alertOverlay}
      </SafeAreaView>
    );
  }

  if (failed && !data) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <View style={styles.failBox}>
          <Text style={styles.failText}>Couldn't load.</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={async () => { setLoading(true); await load(phone, password); setLoading(false); }}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
        {alertOverlay}
      </SafeAreaView>
    );
  }

  const events = data?.events ?? [];
  const signIns = data?.signIns ?? [];

  return (
    <SafeAreaView style={styles.container}>
      {header}
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.accent} />}
      >
        <Text style={styles.label}>Review number</Text>
        <Text style={styles.number}>{data?.number ?? '5000000000'}</Text>

        <View style={styles.card}>
          <View style={styles.switchRow}>
            <Text style={styles.rowTitle}>Blocked</Text>
            <AppSwitch
              value={!!data?.blocked}
              onValueChange={onSwitch}
              disabled={!!busy}
              trackColor={{ true: Colors.accent, false: '#444' }}
            />
          </View>
          {data?.switchMissing && (
            <Text style={styles.note}>The block switch was missing, so the review number is blocked. Turn the Blocked switch off to put it back.</Text>
          )}
          <View style={styles.divider} />
          <View style={styles.switchRow}>
            <Text style={styles.rowTitle}>On the Organiser list</Text>
            <Text style={[styles.rowValue, data?.onOrganiserList ? styles.yes : styles.no]}>{data?.onOrganiserList ? 'Yes' : 'No'}</Text>
          </View>
        </View>

        <Text style={styles.section}>Events</Text>
        {events.length === 0 ? (
          <Text style={styles.empty}>No events</Text>
        ) : events.map((e) => (
          <View key={e.slug} style={styles.eventRow}>
            <View style={styles.eventLeft}>
              <Text style={styles.eventName} numberOfLines={1}>{e.name}</Text>
              <Text style={styles.eventSub}>
                {day(e.createdAt)}{e.expiresAt ? ` – ${eventEndText(e.expiresAt)}` : ''} · {e.photoCount} photo{e.photoCount === 1 ? '' : 's'}
              </Text>
            </View>
            <TouchableOpacity style={styles.deleteBtn} onPress={() => onDelete(e.slug, e.name, e.photoCount)} disabled={!!busy}>
              <Text style={styles.deleteBtnText}>Delete</Text>
            </TouchableOpacity>
          </View>
        ))}

        <Text style={styles.section}>Sign-ins</Text>
        {signIns.length === 0 ? (
          <Text style={styles.empty}>No sign-ins yet</Text>
        ) : (
          <>
            {signIns.map((s, i) => (
              <View key={`${s.at}-${i}`} style={styles.signInRow}>
                <Text style={styles.signInTime}>{indiaTime(s.at)}</Text>
                <Text style={styles.signInSub}>
                  {s.platform === 'Web' ? 'Website' : s.platform === 'Mobile' ? 'App' : 'Unknown'}{s.device ? ` · ${s.device}` : ''}
                </Text>
              </View>
            ))}
            <TouchableOpacity style={styles.clearBtn} onPress={() => onClear(signIns.length)} disabled={!!busy}>
              <Text style={styles.clearBtnText}>Clear sign-in history</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

      {busy && (
        <View style={styles.busyOverlay}>
          <ActivityIndicator size="large" color={Colors.accent} />
          <Text style={styles.busyText}>{busy}</Text>
        </View>
      )}
      {alertOverlay}
    </SafeAreaView>
  );
}

const styles = ScaledSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 0.5, borderBottomColor: '#222',
  },
  backBtn: { padding: 4 },
  backText: { fontSize: 14, color: Colors.accent, fontWeight: '600' },
  title: { fontSize: 16, fontWeight: '800', color: Colors.white },
  headerSpacer: { width: 56 },
  loader: { marginTop: 60 },
  body: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 },
  label: { fontSize: 13, color: Colors.textMuted },
  number: { fontSize: 20, fontWeight: '800', color: Colors.white, marginTop: 4, marginBottom: 16 },
  card: {
    backgroundColor: Colors.card, borderRadius: 12, borderWidth: 0.5,
    borderColor: '#252525', paddingHorizontal: 16, paddingVertical: 6,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: Colors.white },
  rowValue: { fontSize: 15, fontWeight: '700' },
  yes: { color: Colors.accent },
  no: { color: '#E53935' },
  note: { fontSize: 13, color: '#E53935', lineHeight: 19, paddingBottom: 10 },
  divider: { height: 0.5, backgroundColor: '#333' },
  section: { fontSize: 13, fontWeight: '800', color: Colors.textMuted, marginTop: 24, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5 },
  empty: { fontSize: 14, color: Colors.textMuted, paddingVertical: 8 },
  eventRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: Colors.card, borderRadius: 12, borderWidth: 0.5,
    borderColor: '#252525', paddingHorizontal: 16, paddingVertical: 12, marginBottom: 8, gap: 10,
  },
  eventLeft: { flex: 1 },
  eventName: { fontSize: 15, fontWeight: '700', color: Colors.white },
  eventSub: { fontSize: 12, color: Colors.textMuted, marginTop: 3 },
  deleteBtn: { borderWidth: 1, borderColor: '#444', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
  deleteBtnText: { fontSize: 13, color: '#E53935', fontWeight: '600' },
  signInRow: { paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: '#222' },
  signInTime: { fontSize: 14, fontWeight: '600', color: Colors.white },
  signInSub: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
  clearBtn: { marginTop: 16, borderWidth: 1, borderColor: '#444', borderRadius: 10, padding: 12, alignItems: 'center', ...PAGE_BUTTON, ...QUIET_BUTTON },
  clearBtnText: { fontSize: 14, color: '#E53935', fontWeight: '700', ...PAGE_BUTTON_TEXT },
  failBox: { alignItems: 'center', marginTop: 60, gap: 14 },
  failText: { fontSize: 15, color: Colors.textMuted },
  retryBtn: { backgroundColor: Colors.accent, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 10 },
  retryText: { fontSize: 14, fontWeight: '800', color: Colors.background },
  busyOverlay: {
    ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center', alignItems: 'center', gap: 16,
  },
  busyText: { fontSize: 15, color: Colors.white, fontWeight: '600' },
});
