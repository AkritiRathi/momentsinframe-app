import {
  View, Text, TouchableOpacity, StyleSheet, Modal, Keyboard,
  FlatList, RefreshControl, ActivityIndicator, BackHandler, TextInput, Dimensions, TouchableWithoutFeedback, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { useEffect, useState, useCallback, useRef } from 'react';
import { getOrganiserPassword, saveOrganiserSession, openOrganiserLoginExpired } from '../../lib/auth';
import { getUserProfile, saveJoinedEvent } from '../../lib/storage';
import { listEvents, organiserChangePassword, joinEvent } from '../../lib/api';
import { WaitLine } from '../../components/WaitLine';
import { eventEndDay, eventEndTime } from '../../lib/eventEndDate';
import { Colors } from '../../constants/colors';
import { Typography } from '../../constants/typography';
import { ALBUM_EVENT_NAME } from '../../constants/albumEvent';
import { useAlert } from '../../lib/useAlert';
import { BackArrow } from '../../components/NavIcons';
import AppIcon from '../../components/AppIcons';
import { ScaledSheet } from '../../constants/scale';
import { tripLine } from '../../lib/tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip

type Event = {
  id: string;
  name: string;
  slug: string;
  created_at: string;
  expires_at: string;
  join_code: string;
  is_closed: boolean;
  allow_guest_delete: boolean;
  view_only: boolean;
  find_my_photos_enabled: boolean;
  photographers_photos?: boolean;
  show_all_photos?: boolean;
  photo_count: number;
  total_size_bytes: number;
};


export default function DashboardScreen() {
  const router = useRouter();
  const { showAlert, alertOverlay } = useAlert();
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  // ⭐ 2026-12-11 (the user: "Yes to both" — F-a): the list could not be read —
  // never "No events yet" for an Organiser who has events.
  const [loadFailed, setLoadFailed] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [dropPos, setDropPos] = useState({ top: 0, right: 0 });
  const gearRef = useRef<TouchableOpacity>(null);
  const [cpVisible, setCpVisible] = useState(false);
  const [cpCurrent, setCpCurrent] = useState('');
  const [cpNew, setCpNew] = useState('');
  const [cpConfirm, setCpConfirm] = useState('');
  const [cpShowCurrent, setCpShowCurrent] = useState(false);
  const [cpShowNew, setCpShowNew] = useState(false);
  const [cpShowConfirm, setCpShowConfirm] = useState(false);
  const [cpError, setCpError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [organiserPhone, setOrganiserPhone] = useState<string | null>(null);
  const [organiserPassword, setOrganiserPassword] = useState<string | null>(null);

  // Only while My Events is the screen in front (2026-11-01): it stays alive
  // behind Manage Event and the top-level screens now.
  useFocusEffect(
    useCallback(() => {
      // ⭐ 2026-12-11 (the user: "Yes"): Android back goes to Home, like the ← and
      // "Switch to Guest" (was: closed the app, set 2026-11-01).
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        router.replace('/(auth)/home');
        return true;
      });
      return () => sub.remove();
    }, [])
  );

  const load = useCallback(async (phone?: string, pw?: string) => {
    const p = phone ?? organiserPhone;
    const pass = pw ?? organiserPassword;
    if (!p || !pass) return;
    try {
      const result = await listEvents(p, pass);
      if (result.events) { setEvents(result.events); setLoadFailed(false); }
      else setLoadFailed(true);
    } catch {
      setLoadFailed(true);
    }
  }, [organiserPhone, organiserPassword]);

  // 2026-12-04 (the user: "Yes to all"): coming back from Manage Event
  // (Extend expiry, settings) reloads the list quietly, so a change shows at
  // once. The first open is loaded by the effect below; this runs only after
  // it finished, and never because `load` changed (that loaded twice).
  const firstLoadDone = useRef(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  useFocusEffect(
    useCallback(() => {
      if (firstLoadDone.current) void loadRef.current();
    }, [])
  );

  useEffect(() => {
    (async () => {
      const profile = await getUserProfile();
      const pw = await getOrganiserPassword();
      // ⭐ 2026-12-11 (the user: "Yes"): a run-out saved password → the one shared step (lib/auth.ts).
      if (profile && !pw) { openOrganiserLoginExpired(router); return; }
      if (profile && pw) {
        setOrganiserPhone(profile.mobile);
        setOrganiserPassword(pw);
        await load(profile.mobile, pw);
      }
      setLoading(false);
      firstLoadDone.current = true;
    })();
  }, []);

  const onRefresh = async () => {
    tripLine({ kind: 'button', op: 'pull-refresh', scr: '(master)/dashboard' }); // ⏱ TRIP LOG
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  function handleSwitchToGuest() {
    router.replace('/(auth)/home');
  }

  // [UNUSED since 2026-12-05 — moved to components/YourDetailsPage.tsx]
  async function submitChangePassword() {
    setCpError('');
    if (!cpCurrent.trim() || !cpNew.trim() || !cpConfirm.trim()) {
      setCpError('Please fill in all fields.');
      return;
    }
    if (cpNew.trim().length < 6) {
      setCpError('New password must be at least 6 characters.');
      return;
    }
    if (cpNew.trim() !== cpConfirm.trim()) {
      setCpError('Passwords do not match.');
      return;
    }
    if (!organiserPhone) return;
    const result = await organiserChangePassword(organiserPhone, cpCurrent.trim(), cpNew.trim());
    if (result.error) {
      setCpError(result.error);
    } else {
      await saveOrganiserSession(cpNew.trim());
      setOrganiserPassword(cpNew.trim());
      setCpVisible(false);
      setCpCurrent(''); setCpNew(''); setCpConfirm(''); setCpError('');
      showAlert('Done', 'Organiser password updated successfully.');
    }
  }

  function openEvent(item: Event) {
    router.push({
      pathname: '/(master)/event-detail',
      params: {
        id: item.id,
        name: item.name,
        slug: item.slug,
        join_code: item.join_code,
        created_at: item.created_at,
        expires_at: item.expires_at,
        photo_count: String(item.photo_count),
        total_size_bytes: String(item.total_size_bytes ?? 0),
        is_closed: item.is_closed ? 'true' : 'false',
        allow_guest_delete: item.allow_guest_delete ? 'true' : 'false',
        view_only: item.view_only ? 'true' : 'false',
        find_my_photos: item.find_my_photos_enabled ? 'true' : 'false',
        photographers_photos: item.photographers_photos ? 'true' : 'false',
        show_all_photos: item.show_all_photos ? 'true' : 'false',
        organiserPhone: organiserPhone ?? '',
      },
    });
  }

  function renderEvent({ item }: { item: Event }) {
    return (
      <TouchableOpacity style={styles.card} onPress={() => openEvent(item)} activeOpacity={0.75}>
        <View style={styles.cardHeader}>
          <Text style={styles.eventName}>{item.name}</Text>
        </View>
        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Text style={styles.metaLabel}>EXPIRES</Text>
            {/* Two fixed lines, the same on both phones (2026-12-17, B4 point 21). */}
            <Text style={styles.metaValue}>{eventEndDay(item.expires_at)}</Text>
            {/* 2026-12-18 (the user: "yes for 15"): one line always; on a narrow screen (Samsung, 384 units
                wide — measured) the time shrinks a little instead of wrapping "IST" to a third line. */}
            <Text style={styles.metaValue} numberOfLines={1} adjustsFontSizeToFit>{eventEndTime(item.expires_at)}</Text>
          </View>
          <View style={styles.metaItem}>
            <Text style={styles.metaLabel}>PHOTOS</Text>
            <Text style={styles.metaValue}>{item.photo_count}</Text>
          </View>
          <View style={styles.metaItem}>
            <Text style={styles.metaLabel}>CODE</Text>
            <Text style={styles.metaValue}>{item.join_code}</Text>
          </View>
        </View>
        <View style={styles.cardFooter}>
          <Text style={styles.manageText}>Tap to manage →</Text>
          {/* ⭐ 2026-12-10 (the user: "I do not want the Open event option here - instead of that I want if
              its \"View Only\" or \"Invite Only\" event to be displayed on the bottom" → "Yes but then \"By Invite
              only\" changes to \"Invite only\""): the event's setting marks, not "Open Event →" (the event opens
              from Manage Event → Open Event, which now does the same preparation). [Was: "Open Event →"
              here, and "BY INVITE ONLY" next to the name.] */}
          <View style={styles.marks}>
            {/* Invite only always at the far right (2026-12-10, the user: "Invite Only should always be on the right." -> "Yes"). */}
            {/* 2026-12-16 (the user: "Yes to all"): first in the row, so Invite only stays at the far right. */}
            {/* 2026-12-18 (the user: "yes for 15"): each mark exactly one line. Measured on the Samsung: Android
                sized each mark two lines tall (34.5 units) with its words on one line. */}
            {item.photographers_photos && <Text style={styles.mark} numberOfLines={1}>{ALBUM_EVENT_NAME}</Text>}
            {item.view_only && <Text style={styles.mark} numberOfLines={1}>View only</Text>}
            {item.is_closed && <Text style={styles.mark} numberOfLines={1}>Invite only</Text>}
          </View>
        </View>
      </TouchableOpacity>
    );
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loader}><WaitLine small onCancel={handleSwitchToGuest} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        {/* ⭐ 2026-12-11 (the user: "Yes"): ← goes to Home, exactly as "Switch to Guest". */}
        <TouchableOpacity onPress={handleSwitchToGuest} style={styles.backBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <BackArrow style={styles.backArrow} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>My Events</Text>
          <Text style={styles.headerSub}>{events.length} event{events.length !== 1 ? 's' : ''}</Text>
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity style={styles.newBtn} onPress={() => router.push('/(master)/create-event')}>
            <Text style={styles.newBtnText}>+ New event</Text>
          </TouchableOpacity>
          {/* ⭐ 2026-12-05 (the user's "Yes" to the Your Details plan, point 5):
              the ⚙️ only for the master (its one item is Manage Whitelist);
              hidden for every other Organiser. Change Password moved to
              Home → Your Details (components/YourDetailsPage.tsx). */}
          {organiserPhone === '8826388888' && (
          <TouchableOpacity ref={gearRef} style={styles.settingsBtn} onPress={() => {
            gearRef.current?.measure((_x, _y, width, height, pageX, pageY) => {
              setDropPos({ top: pageY + height + 4, right: Dimensions.get('window').width - pageX - width });
              setSettingsVisible(true);
            });
          }}>
            <AppIcon name="gear" style={styles.settingsIcon} />
          </TouchableOpacity>
          )}
        </View>
      </View>

      <FlatList
        data={events}
        keyExtractor={(item) => item.id}
        renderItem={renderEvent}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.accent} />}
        ListEmptyComponent={
          <View style={styles.empty}>
            {loadFailed ? (
              // One line, "Try again" as the last words — like the guest's
              // "Couldn't check for new events. Try again" (2026-11-05).
              <Text style={styles.emptyText}>
                Couldn't load your events.{' '}
                <Text style={styles.emptyRetry} onPress={() => { void load(); }}>Try again</Text>
              </Text>
            ) : (
              <Text style={styles.emptyText}>No events yet. Tap "+ New event" to create one.</Text>
            )}
          </View>
        }
      />

      <TouchableOpacity style={styles.logoutBtn} onPress={handleSwitchToGuest}>
        <Text style={styles.logoutText}>Switch to Guest →</Text>
      </TouchableOpacity>

      {/* Settings dropdown */}
      {settingsVisible && (
        <Modal transparent animationType="fade" onRequestClose={() => setSettingsVisible(false)}>
          <TouchableOpacity style={styles.dropBackdrop} activeOpacity={1} onPress={() => setSettingsVisible(false)}>
            <View style={[styles.dropdown, { position: 'absolute', top: dropPos.top, right: dropPos.right }]}>
              {organiserPhone === '8826388888' && (
                <TouchableOpacity style={styles.dropRow} onPress={() => {
                  setSettingsVisible(false);
                  router.push('/(master)/whitelist');
                }}>
                  <Text style={styles.dropText}>Manage Whitelist</Text>
                </TouchableOpacity>
              )}
              {/* ⭐ 2026-12-13 (the user: "Yes to all"): the Apple review number's page, master only. */}
              {organiserPhone === '8826388888' && <View style={styles.dropDivider} />}
              {organiserPhone === '8826388888' && (
                <TouchableOpacity style={styles.dropRow} onPress={() => {
                  setSettingsVisible(false);
                  router.push('/(master)/review-login');
                }}>
                  <Text style={styles.dropText}>Review login</Text>
                </TouchableOpacity>
              )}
            </View>
          </TouchableOpacity>
        </Modal>
      )}

      {/* The Change password pop-up moved to Home → Your Details (2026-12-05);
          submitChangePassword and the cp* values below are no longer used
          (left for the pre-launch tidy-up, project_prelaunch_tidyup.md). */}
      {alertOverlay}
    </SafeAreaView>
  );
}

const styles = ScaledSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  loader: { flex: 1, marginTop: 100 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 0.5, borderBottomColor: '#222',
  },
headerTitle: { ...Typography.sectionHeading, color: Colors.white },
  headerSub: { fontSize: 13, color: Colors.textMuted, marginTop: 2 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  backBtn: { marginRight: 12 },
  backArrow: { fontSize: 24, color: Colors.textMuted },
  newBtn: { backgroundColor: Colors.accent, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  newBtnText: { fontSize: 12, fontWeight: '800', color: Colors.background },
  settingsBtn: { padding: 4 },
  settingsIcon: { fontSize: 20 },
  list: { padding: 16, gap: 12 },
  card: {
    backgroundColor: Colors.card, borderWidth: 0.5, borderColor: Colors.cardBorder,
    borderRadius: 16, padding: 14,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  eventName: { fontSize: 16, fontWeight: '800', color: Colors.white, flex: 1 },
  // ⏸ DEAD 2026-12-10 — review after 2027-02-10; delete ONLY after the user confirms (unused since the card's marks): closedBadge, openEventText; imports joinEvent + saveJoinedEvent if nothing else uses them.
  closedBadge: { fontSize: 10, fontWeight: '800', color: '#F4B832', borderWidth: 1, borderColor: '#F4B832', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  metaRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  metaItem: { flex: 1, backgroundColor: '#141414', borderRadius: 8, padding: 10 },
  metaLabel: { ...Typography.inputLabel, color: '#555', marginBottom: 3 },
  metaValue: { fontSize: 14, color: Colors.textMuted, fontWeight: '600' },
  cardFooter: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingTop: 10, borderTopWidth: 0.5, borderTopColor: '#252525',
  },
  manageText: { fontSize: 13, color: '#888', fontWeight: '700' },
  // The setting marks at the bottom of the card (2026-12-10) — the old badge's look, normal case.
  // 2026-12-16: may wrap to a second line when three marks do not fit beside "Tap to manage →".
  // ⛔ flex: 1 = all the room beside "Tap to manage →" (2026-12-19, the user: "yes to all three fixes"). It was
  // only as wide as its own marks; with the size rule's part-units (gap 17/3 on a 393-wide iPhone) adding them up
  // again came out a hair wider than that box, so the second mark dropped to a new row though there was room.
  marks: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', flex: 1, marginLeft: 8 },
  // Android 12.5, iPhone 11 (2026-12-19, the user: "the complete event photos, etc ate looking very small"): Android's
  // letters are narrower. 12.5 keeps the longest pair in one row down to a 360-wide Android (13 missed by 2 units).
  mark: { flexShrink: 0, fontSize: Platform.OS === 'android' ? 12.5 : 11, fontWeight: '800', color: Colors.accent, borderWidth: 1, borderColor: Colors.accent, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  openEventText: { fontSize: 13, fontWeight: '700', color: Colors.accent },
  empty: { alignItems: 'center', paddingTop: 60 },
  emptyText: { fontSize: 14, color: Colors.textMuted, textAlign: 'center' },
  emptyRetry: { fontSize: 14, fontWeight: '700', color: Colors.accent },
  logoutBtn: { padding: 20, alignItems: 'center', borderTopWidth: 0.5, borderTopColor: '#1A1A1A' },
  logoutText: { ...Typography.buttonText, color: '#666' },
  dropBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  dropdown: { backgroundColor: '#1C1C1C', borderRadius: 12, borderWidth: 0.5, borderColor: '#333', overflow: 'hidden' },
  dropRow: { paddingHorizontal: 16, paddingVertical: 14 },
  dropText: { fontSize: 14, fontWeight: '600', color: Colors.white },
  dropDivider: { height: 0.5, backgroundColor: '#333' },
  cpOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', alignItems: 'center', padding: 32 },
  cpBox: { backgroundColor: '#1C1C1C', borderRadius: 16, padding: 24, width: '100%', borderWidth: 0.5, borderColor: '#333' },
  cpTitle: { fontSize: 15, fontWeight: '700', color: Colors.white, marginBottom: 16 },
  cpRow: { flexDirection: 'row', backgroundColor: '#111', borderWidth: 1, borderColor: '#333', borderRadius: 10, marginBottom: 12, alignItems: 'center' },
  cpInput: { flex: 1, padding: 12, fontSize: 15, color: Colors.white },
  cpEye: { padding: 12 },
  cpError: { fontSize: 13, color: '#E53935', marginBottom: 8 },
  cpBtns: { flexDirection: 'row', gap: 8, marginTop: 4 },
  cpBtnPrimary: { flex: 1, backgroundColor: Colors.accent, borderRadius: 10, padding: 14, alignItems: 'center' },
  cpBtnPrimaryText: { fontSize: 15, fontWeight: '700', color: Colors.background },
  cpBtnCancel: { flex: 1, borderRadius: 10, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: '#333' },
  cpBtnCancelText: { fontSize: 15, fontWeight: '700', color: Colors.textMuted },
  cpForgot: { alignItems: 'center', marginTop: 16 },
  cpForgotText: { fontSize: 13, fontWeight: '600', color: Colors.textMuted },
});
