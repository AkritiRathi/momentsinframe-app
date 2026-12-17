import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ActivityIndicator, Modal, ScrollView, Platform,
} from 'react-native';
import { CameraView, Camera, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useState, useEffect } from 'react';
import { joinEvent, joinEventUser, checkAdminStatus, listEvents, listMyEvents, checkEventExists } from '../../lib/api';
import {
  saveLastEventCode, getLastEventCode, getDeviceId, saveEventUserId, getUserProfile,
  saveJoinedEvent, saveJoinedEvents, getJoinedEvents, removeJoinedEvent,
  removeJoinedEvents, JoinedEventEntry,
} from '../../lib/storage';
import { getOrganiserPassword } from '../../lib/auth';
import { Colors } from '../../constants/colors';
import { Typography } from '../../constants/typography';
import { useAlert } from '../../lib/useAlert';
import { eventEndText } from '../../lib/eventEndDate';
import { BackArrow, Chevron } from '../../components/NavIcons';
import AppIcon from '../../components/AppIcons';
import { tripLine } from '../../lib/tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip

function isExpired(expiresAt: string): boolean {
  return new Date(expiresAt) < new Date();
}

// G2 #34 (2026-12-13): the one shared end-date piece — the same in every country.
function formatExpiry(expiresAt: string): string {
  return eventEndText(expiresAt);
}

export default function JoinEventScreen() {
  const router = useRouter();
  const { showAlert, alertOverlay } = useAlert();
  const insets = useSafeAreaInsets();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [joinedEvents, setJoinedEvents] = useState<JoinedEventEntry[]>([]);
  const [rejoining, setRejoining] = useState<string | null>(null);
  const [eventsModalVisible, setEventsModalVisible] = useState(false);
  const [checkingEvents, setCheckingEvents] = useState(false);
  const [scannerVisible, setScannerVisible] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  // The server check of "Your events" failed (no connection, timeout, server
  // error), so the list shown is only what this phone saved. Said on screen
  // with a Try again (2026-11-05, the user: "Yes for both") — before, it failed
  // silently, which for an INVITED guest looked exactly like not being invited.
  // project_events_list_errors.md. An expired login is not this: it already
  // goes to the code screen (lib/api.ts handleUnauthorised).
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [retryingRefresh, setRetryingRefresh] = useState(false);

  // Asks the server for every event this number belongs to and updates the
  // saved list. Returns false if the check could not be done.
  async function refreshFromServer(): Promise<boolean> {
    let ok = true;
    // The cache only knows events opened ON THIS DEVICE, so a new phone, or an
    // event someone made you co-admin of, would never show. This call asks the
    // server for everything the number belongs to.
    try {
      const mine = await listMyEvents();
      if (Array.isArray(mine?.events)) {
          // ⛔ ONE batched write, never a write per event. Concurrent
          // read-modify-writes lost events: the server returned two and one
          // survived, which is how an INVITED event could never appear.
          await saveJoinedEvents(mine.events.map((ev: any) => ({
            slug: ev.slug,
            name: ev.name,
            expiresAt: ev.expires_at,
            joinCode: ev.join_code ?? '',
            createdAt: ev.created_at ?? new Date().toISOString(),
            allowGuestDelete: ev.allow_guest_delete ?? false,
            viewOnly: ev.view_only ?? false,
            isOrganiser: ev.role === 'organiser',
            role: ev.role,
            invited: ev.invited ?? false,
          })));
          // Cached but not returned means it is no longer ours — co-admin
          // removed, or the event deleted.
          const live = new Set(mine.events.map((ev: any) => ev.slug));
          const cached = await getJoinedEvents();
          await removeJoinedEvents(cached.filter(e => !live.has(e.slug)).map(e => e.slug));
        } else {
          // An error answer (e.g. a server error). A 401 never gets here as a
          // silent failure: it already sent the user to the code screen.
          ok = false;
        }
      } catch { ok = false; /* offline or timed out — the saved list stands */ }

      const profile = await getUserProfile();
      const pw = await getOrganiserPassword();
      if (profile?.mobile && pw) {
        try {
          const result = await listEvents(profile.mobile, pw);
          if (result.events) {
            await saveJoinedEvents(result.events.map((ev: any) => ({
              slug: ev.slug,
              name: ev.name,
              expiresAt: ev.expires_at,
              joinCode: ev.join_code ?? '',
              createdAt: ev.created_at ?? new Date().toISOString(),
              allowGuestDelete: ev.allow_guest_delete ?? false,
              viewOnly: ev.view_only ?? false,
              isOrganiser: true,
            })));
            // Remove cached organiser events that no longer exist on server (deleted)
            const serverSlugs = new Set(result.events.map((ev: any) => ev.slug));
            const cached = await getJoinedEvents();
            await removeJoinedEvents(cached.filter(e => e.isOrganiser && !serverSlugs.has(e.slug)).map(e => e.slug));
          }
        } catch { ok = false; /* offline or timed out — the saved list stands */ }
      }
      setJoinedEvents(await getJoinedEvents());
      return ok;
  }

  async function handleRetryRefresh() {
    tripLine({ kind: 'button', op: 'retry-refresh', scr: '(auth)/join-event' }); // ⏱ TRIP LOG
    if (retryingRefresh) return;
    setRetryingRefresh(true);
    const ok = await refreshFromServer();
    setRefreshFailed(!ok);
    setRetryingRefresh(false);
  }

  useEffect(() => {
    async function load() {
      // Show cached events immediately — no server wait
      setJoinedEvents(await getJoinedEvents());
      // Pre-fill last used event code
      const lastCode = await getLastEventCode();
      if (lastCode) setCode(lastCode);
      // Refresh from server in background.
      const ok = await refreshFromServer();
      setRefreshFailed(!ok);
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleCodeChange(value: string) {
    setCode(value.replace(/[^0-9]/g, '').slice(0, 6));
  }

  async function attemptJoin(joinCode: string) {
    tripLine({ kind: 'button', op: 'join', scr: '(auth)/join-event' }); // ⏱ TRIP LOG
    if (joinCode.length !== 6) {
      showAlert('Invalid code', 'Please enter a 6-digit event code.');
      return;
    }
    setLoading(true);
    try {
      const profile = await getUserProfile();
      const result = await joinEvent(joinCode, profile?.mobile);
      if (result.error) {
        setCode('');
        await saveLastEventCode('');
        if (result.error === 'This event has expired.') {
          const cached = await getJoinedEvents();
          const match = cached.find(e => e.joinCode === joinCode);
          if (match) await removeJoinedEvent(match.slug);
          setJoinedEvents(await getJoinedEvents());
          const eventName = match?.name ?? 'This event';
          showAlert('Event expired', `${eventName} has expired.`);
        } else {
          showAlert('Could not join', result.error);
        }
        return;
      }
      await saveLastEventCode(joinCode);
      let isAdmin = false;
      let adminRole = '';
      if (profile?.mobile) {
        const adminCheck = await checkAdminStatus(result.event.slug, profile.mobile);
        isAdmin = adminCheck.isAdmin ?? false;
        adminRole = adminCheck.role ?? '';
      }
      if (profile) {
        try {
          const deviceId = await getDeviceId();
          const userResult = await joinEventUser(result.event.slug, `${profile.firstName} ${profile.lastName}`, profile.mobile, deviceId);
          if (userResult.error) {
            // Blocked guests get a clear error; other failures are logged but don't block entry
            if (userResult.error.includes('removed from this event')) {
              setCode('');
              await saveLastEventCode('');
              showAlert('Access removed', userResult.error);
              return;
            }
          }
          if (userResult.eventUserId) await saveEventUserId(userResult.eventUserId);
        } catch {}
      }
      await saveJoinedEvent({
        slug: result.event.slug,
        name: result.event.name,
        expiresAt: result.event.expires_at,
        joinCode,
        createdAt: result.event.created_at ?? new Date().toISOString(),
        allowGuestDelete: result.event.allow_guest_delete ?? false,
        viewOnly: result.event.view_only ?? false,
        isOrganiser: adminRole === 'organiser',
        ownerPhone: result.event.owner_phone ?? '',
        role: adminRole || 'user',
      });
      router.replace({
        pathname: '/event',
        params: {
          slug: result.event.slug,
          name: result.event.name,
          expiresAt: result.event.expires_at,
          createdAt: result.event.created_at ?? new Date().toISOString(),
          isAdmin: isAdmin ? 'true' : 'false',
          adminPhone: isAdmin ? (profile?.mobile ?? '') : '',
          allowGuestDelete: result.event.allow_guest_delete ? 'true' : 'false',
          viewOnly: result.event.view_only ? 'true' : 'false',
          joinCode,
          role: adminRole,
          ownerPhone: result.event.owner_phone ?? '',
        },
      });
    } catch {
      showAlert('Error', 'Something went wrong. Please check your connection and try again.');
      setCode('');
    } finally {
      setLoading(false);
    }
  }

  async function handleRejoin(entry: JoinedEventEntry) {
    tripLine({ kind: 'button', op: 'open-your-event', scr: '(auth)/join-event' }); // ⏱ TRIP LOG
    setRejoining(entry.slug);
    // ⭐ 2026-11-07 (the user's "Yes for both"): opening an event from
    // "Your events" also makes it the LAST event, so the Event Code box
    // shows its code (and name) next time — same as joining by code.
    if (entry.joinCode) saveLastEventCode(entry.joinCode).catch(() => {});
    try {
      const profile = await getUserProfile();
      let isAdmin = entry.isOrganiser ?? false;
      let adminRole = isAdmin ? 'organiser' : '';
      if (!isAdmin && profile?.mobile) {
        const adminCheck = await checkAdminStatus(entry.slug, profile.mobile);
        isAdmin = adminCheck.isAdmin ?? false;
        adminRole = adminCheck.role ?? '';
      }

      // Refresh event data from server to get latest ownerPhone
      let ownerPhone = entry.ownerPhone ?? '';
      if (entry.joinCode) {
        try {
          const fresh = await joinEvent(entry.joinCode, profile?.mobile);
          if (!fresh.error && fresh.event) {
            ownerPhone = fresh.event.owner_phone ?? ownerPhone;
            await saveJoinedEvent({
              slug: entry.slug,
              name: entry.name,
              expiresAt: entry.expiresAt,
              joinCode: entry.joinCode,
              createdAt: entry.createdAt,
              allowGuestDelete: entry.allowGuestDelete,
              isOrganiser: entry.isOrganiser,
              ownerPhone,
              role: adminRole || 'user',
            });
          }
        } catch {}
      }

      // Ensure the person is on the event's guest list (event_users) — EVERYONE,
      // the Organiser and Admins too, exactly as typing the event code does
      // (2026-12-02, the user: "no matter if a user is typing an event code to
      // enter an event or using "Your events" to enter an event - its the
      // same" → "Yes to all"). Before, Organisers and Admins were skipped here
      // (since v1.7.0), so an Admin who only ever opened the event from
      // "Your events" was missing from Manage Guests and, after Delete
      // Account, from the Unknown User count.
      if (profile) {
        try {
          const deviceId = await getDeviceId();
          const userResult = await joinEventUser(entry.slug, `${profile.firstName} ${profile.lastName}`, profile.mobile, deviceId);
          if (userResult.error?.includes('removed from this event')) {
            showAlert('Access removed', userResult.error);
            return;
          }
          if (userResult.eventUserId) await saveEventUserId(userResult.eventUserId);
        } catch {}
      }
      router.replace({
        pathname: '/event',
        params: {
          slug: entry.slug,
          name: entry.name,
          expiresAt: entry.expiresAt,
          createdAt: entry.createdAt,
          isAdmin: isAdmin ? 'true' : 'false',
          adminPhone: isAdmin ? (profile?.mobile ?? '') : '',
          allowGuestDelete: entry.allowGuestDelete ? 'true' : 'false',
          viewOnly: entry.viewOnly ? 'true' : 'false',
          joinCode: entry.joinCode,
          role: adminRole,
          ownerPhone,
        },
      });
    } catch {
      showAlert('Error', 'Could not open event. Please try again.');
    } finally {
      setRejoining(null);
    }
  }

  function renderEventCard(item: JoinedEventEntry) {
    const expired = isExpired(item.expiresAt);
    const isCoadminCard = item.role === 'coadmin';
    // ⭐ "Invited" means the organiser added this number to an invite-only
    // event and the person has not opened it yet. Tapping the card enters the
    // event, which registers them in `event_users` — so the label becomes
    // "Guest" by itself on the next load. Nothing clears it manually.
    const roleLabel = item.isOrganiser ? 'Organiser'
      : isCoadminCard ? 'Admin'
      : item.invited ? 'Invited' : 'Guest';
    const canOpen = !expired || item.isOrganiser || isCoadminCard;
    return (
      <TouchableOpacity
        key={item.slug}
        style={[styles.eventCard, expired && !canOpen && styles.eventCardExpired]}
        onPress={() => {
          if (canOpen) {
            setEventsModalVisible(false);
            setTimeout(() => handleRejoin(item), 300);
          }
        }}
        disabled={!canOpen || rejoining === item.slug}
        activeOpacity={canOpen ? 0.7 : 1}
      >
        <View style={styles.eventCardLeft}>
          {/* ⚠ A ROW, not one Text, so a long event name TRUNCATES and the
              INVITED tag always stays visible. Putting the tag inside the name
              Text would let `numberOfLines={1}` cut the tag off instead. */}
          <View style={styles.eventNameRow}>
            <Text style={[styles.eventName, expired && !canOpen && styles.eventNameExpired]} numberOfLines={1}>
              {item.name}
            </Text>
            {item.invited && <Text style={styles.invitedTag}> · INVITED</Text>}
          </View>
          <Text style={styles.eventExpiry}>Event Code: {item.joinCode}</Text>
          <Text style={styles.eventExpiry}>
            {/* ⛔ NO ROLE WORD WHEN INVITED. The status already sits beside the
                name, and the alternative would be calling them a "Guest" —
                which they are not until they open the event. */}
            {item.invited
              ? (expired ? 'Expired' : `expires ${formatExpiry(item.expiresAt)}`)
              : !item.isOrganiser && item.role !== 'coadmin'
              ? `${roleLabel} · ${expired ? 'Expired' : `expires ${formatExpiry(item.expiresAt)}`}`
              : <><Text style={styles.organiserPrefix}>{roleLabel}</Text>{` · ${expired ? 'Expired' : `expires ${formatExpiry(item.expiresAt)}`}`}</>
            }
          </Text>
        </View>
        {rejoining === item.slug
          ? <ActivityIndicator size="small" color={Colors.accent} />
          : canOpen && <Chevron style={styles.eventArrow} />
        }
        {expired && <View style={styles.expiredBadge}><Text style={styles.expiredBadgeText}>Expired</Text></View>}
      </TouchableOpacity>
    );
  }

  async function handleOpenEvents() {
    tripLine({ kind: 'button', op: 'your-events', scr: '(auth)/join-event' }); // ⏱ TRIP LOG
    if (visibleEvents.length === 0) return;
    setCheckingEvents(true);
    const profile = await getUserProfile();
    const guestEvents = visibleEvents.filter(e => !e.isOrganiser);
    // ⭐ The NETWORK calls still run in parallel — that is the slow part and
    // it is safe. Only the CACHE WRITES are collected and applied once, which
    // is what the race needed. Same wall-clock, no lost events.
    // ⭐ G2 #7 (2026-12-13, the user: "Yes"): each check waits at most 10 s; a
    // check that fails or gives no role KEEPS the saved event and its saved role
    // (an Admin stays Admin), and the list always opens. [Was: the Admin check
    // broke off with no signal, so the spinner never stopped; an error answer
    // turned a saved Admin into 'user'.]
    const checks = await Promise.all(guestEvents.map(async (e) => {
      try {
        const exists = await checkEventExists(e.slug);
        if (!exists) return { remove: e.slug };
        if (!profile?.mobile) return {};
        const adminCheck = await checkAdminStatus(e.slug, profile.mobile, 10000);
        // A role = Organiser / Admin; isAdmin false WITHOUT an error = a plain
        // guest; an answer carrying an error (the server's "try again" also says
        // isAdmin false, check-admin/route.ts :27) = could not check -> keep
        // what is saved. (Independent review, 2026-12-13.)
        const answer = adminCheck as { isAdmin?: boolean; role?: string; error?: string } | undefined;
        const freshRole = answer?.error ? undefined : answer?.role ?? (answer?.isAdmin === false ? 'user' : undefined);
        if (!freshRole) return {};
        return { save: { ...e, role: freshRole, isOrganiser: e.isOrganiser || freshRole === 'organiser' } };
      } catch { return {}; }
    }));
    await removeJoinedEvents(checks.map(c => c.remove).filter(Boolean) as string[]);
    await saveJoinedEvents(checks.map(c => c.save).filter(Boolean) as JoinedEventEntry[]);
    setJoinedEvents(await getJoinedEvents());
    setCheckingEvents(false);
    setEventsModalVisible(true);
  }

  async function openScanner() {
    tripLine({ kind: 'button', op: 'qr-open', scr: '(auth)/join-event' }); // ⏱ TRIP LOG
    if (!cameraPermission?.granted) {
      const result = await requestCameraPermission();
      if (!result.granted) {
        showAlert('Camera access needed', 'Please allow camera access in Settings to scan QR codes.');
        return;
      }
    }
    setScanned(false);
    setScannerVisible(true);
  }

  function handleBarCodeScanned({ data }: { data: string }) {
    if (scanned) return;
    tripLine({ kind: 'button', op: 'qr-scanned', scr: '(auth)/join-event', code: /^\d{6}$/.test(data.trim()) ? 'code' : 'not-a-code' }); // ⏱ TRIP LOG (never the code)
    const trimmed = data.trim();
    if (/^\d{6}$/.test(trimmed)) {
      setScanned(true);
      setScannerVisible(false);
      setCode(trimmed);
      attemptJoin(trimmed);
    } else {
      showAlert('Invalid QR code', 'This QR code does not contain a valid event code.');
    }
  }

  async function scanFromGallery() {
    tripLine({ kind: 'button', op: 'qr-gallery', scr: '(auth)/join-event' }); // ⏱ TRIP LOG
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false });
    if (result.canceled || !result.assets?.[0]?.uri) return;
    try {
      const scannedCodes = await Camera.scanFromURLAsync(result.assets[0].uri, ['qr']);
      if (!scannedCodes.length) {
        showAlert('No QR code found', 'Could not find a QR code in the selected image.');
        return;
      }
      const trimmed = scannedCodes[0].data.trim();
      if (/^\d{6}$/.test(trimmed)) {
        setScannerVisible(false);
        setCode(trimmed);
        attemptJoin(trimmed);
      } else {
        showAlert('Invalid QR code', 'This QR code does not contain a valid event code.');
      }
    } catch {
      showAlert('Error', 'Could not read the QR code. Please try again.');
    }
  }

  const roleOrder = (e: JoinedEventEntry) => e.isOrganiser ? 0 : e.role === 'coadmin' ? 1 : 2;
  const visibleEvents = joinedEvents
    .filter(e => !isExpired(e.expiresAt) || e.isOrganiser || e.role === 'coadmin')
    .sort((a, b) => roleOrder(a) - roleOrder(b));
  // The event whose code is in the box, if it is one of "Your events" —
  // its name shows above the box (2026-11-07). Not a hook.
  const codeEvent = code.length === 6 ? visibleEvents.find(e => e.joinCode === code) : undefined;

  return (
    <SafeAreaView style={styles.container}>
      {/* Current Event modal */}
      <Modal
        visible={eventsModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setEventsModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setEventsModalVisible(false)}
        >
          <View
            style={[styles.eventsSheet, { paddingBottom: insets.bottom + 16 }]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Your Events</Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              {visibleEvents.map(renderEventCard)}
            </ScrollView>
            <TouchableOpacity style={styles.cancelBtn} onPress={() => setEventsModalVisible(false)}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <View style={styles.back}>
        <TouchableOpacity onPress={() => router.back()}>
          <BackArrow style={styles.backText} />
        </TouchableOpacity>
        <Text style={styles.appName}>MomentsInFrame</Text>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Guest login</Text>
        <Text style={styles.subtitle}>Enter a 6-digit event code to join{visibleEvents.length > 0 ? ', or open a previous event.' : '.'}</Text>

        <Text style={styles.sectionLabel}>CURRENT EVENT</Text>
        <TouchableOpacity
          style={[styles.currentEventRow, visibleEvents.length === 0 && { opacity: 0.4 }]}
          onPress={handleOpenEvents}
          activeOpacity={visibleEvents.length > 0 ? 0.7 : 1}
          disabled={checkingEvents || visibleEvents.length === 0}
        >
          <Text style={styles.currentEventText}>Your events ({visibleEvents.length})</Text>
          {checkingEvents
            ? <ActivityIndicator size="small" color={Colors.accent} />
            : visibleEvents.length > 0 && <Chevron style={styles.eventArrow} />
          }
        </TouchableOpacity>
        {/* One line, "Try again" as the last words (the user, 2026-11-05:
            "Can we just say 'Couldn't check for new events' Try again?"). */}
        {refreshFailed && (
          <Text style={styles.refreshHint}>
            Couldn't check for new events.{' '}
            <Text
              style={[styles.refreshRetry, retryingRefresh && { color: Colors.textMuted }]}
              onPress={handleRetryRefresh}
            >
              Try again
            </Text>
          </Text>
        )}

        <Text style={[styles.sectionLabel, { marginTop: 20 }]}>JOIN A NEW EVENT</Text>
        <Text style={[styles.label, codeEvent && { marginBottom: 6 }]}>EVENT CODE</Text>
        {codeEvent && <Text style={styles.codeEventName} numberOfLines={1}>{codeEvent.name}</Text>}
        <TextInput
          style={styles.codeInput}
          value={code}
          onChangeText={handleCodeChange}
          keyboardType="number-pad"
          maxLength={6}
          placeholder="– – – – – –"
          placeholderTextColor="#333"
          textAlign="center"
        />

        <TouchableOpacity
          style={[styles.joinBtn, (code.length !== 6 || loading) && { opacity: 0.4 }]}
          onPress={() => attemptJoin(code)}
          disabled={code.length !== 6 || loading}
        >
          {loading
            ? <ActivityIndicator color={Colors.background} />
            : <Text style={styles.joinBtnText}>Join Event</Text>
          }
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity style={styles.qrButton} onPress={openScanner}>
          <AppIcon name="camera" style={styles.qrIcon} />
          <Text style={styles.qrText}>Scan QR code instead</Text>
        </TouchableOpacity>
      </ScrollView>
      {alertOverlay}

      <Modal visible={scannerVisible} animationType="slide" onRequestClose={() => setScannerVisible(false)}>
        <View style={styles.scannerContainer}>
          <CameraView
            style={StyleSheet.absoluteFillObject}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={handleBarCodeScanned}
          />
          <View style={styles.scannerOverlay}>
            <View style={styles.scannerFrame} />
            <Text style={styles.scannerHint}>Point at an event QR code</Text>
            <TouchableOpacity style={styles.galleryBtn} onPress={scanFromGallery}>
              <Text style={styles.galleryBtnText}>📷 Scan from Gallery</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={[styles.scannerClose, { top: insets.top + 16 }]}
            onPress={() => setScannerVisible(false)}
          >
            <Text style={styles.scannerCloseText}>✕</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  back: { paddingTop: 16, paddingHorizontal: 16, paddingBottom: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  backText: { fontSize: 24, color: Colors.textMuted },
  appName: { fontSize: 18, fontWeight: '800', color: Colors.white, letterSpacing: 0.3 },
  scroll: { padding: 24, paddingTop: 8 },
  title: { ...Typography.heading, color: Colors.white, marginBottom: 8 },
  subtitle: { ...Typography.body, color: Colors.textMuted, marginBottom: 28 },
  sectionLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: Colors.accent, marginBottom: 12, marginTop: 4 },

  currentEventRow: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  currentEventText: { fontSize: 15, fontWeight: '600', color: Colors.white },
  refreshHint: { fontSize: 12, color: Colors.textMuted, marginTop: 8 },
  refreshRetry: { fontSize: 12, fontWeight: '700', color: Colors.accent },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  eventsSheet: {
    backgroundColor: '#1C1C1C',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '75%',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    backgroundColor: '#444',
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
  },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: Colors.white, textAlign: 'center', marginBottom: 16 },
  cancelBtn: {
    backgroundColor: '#2A2A2A',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 12,
  },
  cancelBtnText: { fontSize: 15, fontWeight: '600', color: Colors.textMuted },

  eventCard: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  eventCardExpired: { opacity: 0.45 },
  eventCardLeft: { flex: 1 },
  eventNameRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 3 },
  // ⚠ flexShrink lets the NAME give way, never the tag.
  eventName: { fontSize: 15, fontWeight: '700', color: Colors.white, flexShrink: 1 },
  // ⭐ GREEN, and deliberately not the accent gold: gold already means
  // Organiser and Co-Admin in this very list, and a third gold label would
  // blur into them. Red is 'blocked' everywhere else, so it is out too.
  invitedTag: { fontSize: 11, fontWeight: '800', color: Colors.success },
  eventNameExpired: { color: Colors.textMuted },
  eventExpiry: { fontSize: 12, color: Colors.textMuted },
  eventArrow: { fontSize: 22, color: Colors.accent, marginLeft: 8 },
  organiserPrefix: { color: Colors.accent, fontWeight: '700' },
  expiredBadge: {
    backgroundColor: '#2a1a1a',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginLeft: 8,
  },
  expiredBadgeText: { fontSize: 11, fontWeight: '700', color: '#c0392b' },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: Colors.accent, marginBottom: 12 },
  codeEventName: { fontSize: 15, fontWeight: '600', color: Colors.accent, textAlign: 'center', marginBottom: 10 },
  codeInput: {
    backgroundColor: Colors.card,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    borderRadius: 16,
    padding: 20,
    fontSize: 32,
    fontWeight: '800',
    color: Colors.white,
    letterSpacing: 12,
    marginBottom: 20,
  },
  joinBtn: {
    backgroundColor: Colors.accent,
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    marginBottom: 20,
  },
  joinBtnText: { ...Typography.buttonText, color: Colors.background },
  divider: { height: 0.5, backgroundColor: '#222', marginVertical: 24 },
  scannerContainer: { flex: 1, backgroundColor: '#000' },
  scannerOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scannerFrame: {
    width: 240,
    height: 240,
    borderWidth: 2,
    borderColor: '#fff',
    borderRadius: 16,
    backgroundColor: 'transparent',
  },
  scannerHint: {
    marginTop: 20,
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  scannerClose: {
    position: 'absolute',
    right: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scannerCloseText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  galleryBtn: {
    marginTop: 24,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 20,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  galleryBtnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  qrButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.card,
    borderWidth: 0.5,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    padding: 16,
  },
  qrIcon: { fontSize: 20 },
  qrText: { fontSize: 14, color: Colors.white, fontWeight: '600' },
});
