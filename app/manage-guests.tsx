import { useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, BackHandler,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { markGalleryChanged } from '../lib/galleryRefresh';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Contacts from 'expo-contacts';
import { listJoinedGuestsForUser, QUICK_WAIT_MS, setGuestBlockedByUser } from '../lib/api';
import { WaitLine } from '../components/WaitLine';

// ⭐ THE ONLY "Manage Guests" IN THE APP (since 2026-10-23). It is opened
// from the Event screen's ⚙️ menu (Organiser and Admins) AND from the gear
// menu in app/(master)/event-detail.tsx (Organiser). That file used to carry
// its own copy as a panel; the two drifted apart several times, so it was
// removed. ⛔ Do not build a second copy — route here.
// The match rule below is deliberately IDENTICAL to the one in
// event-detail.tsx, which uses it for its other people-lists.
// ⭐ It matches anything a row can DISPLAY: the organiser's contact name, the
// name the guest registered with, and the number. If you can see it, you can
// search it.
function matchesPersonSearch(query: string, phone: string, ...names: (string | null | undefined)[]) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if ((phone ?? '').includes(q)) return true;
  return names.some(n => (n ?? '').toLowerCase().includes(q));
}
import { getUserProfile } from '../lib/storage';
import { Colors } from '../constants/colors';
import { useAlert } from '../lib/useAlert';
import { PersonLines } from '../components/PersonLines';
import { sortPeople, shownPersonName } from '../lib/personOrder';
import PeopleListPage, { usePeopleMarks, MarkButton, markedRowStyle } from '../components/PeopleListPage';
import { ScaledSheet, sz } from '../constants/scale';

type Guest = {
  name: string;
  mobile: string;
  is_blocked: boolean;
  is_removed?: boolean;
  photo_count?: number;
  role: 'organiser' | 'coadmin' | 'user';
};

function normalizeIndianPhone(raw: string): string {
  let n = raw.replace(/\D/g, '');
  if (n.startsWith('0091')) n = n.slice(4);
  else if (n.startsWith('91') && n.length === 12) n = n.slice(2);
  else if (n.startsWith('0') && n.length === 11) n = n.slice(1);
  return n;
}

export default function ManageGuestsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    slug: string;
    adminPhone: string;
    viewerRole: string;
    userMobile: string;
    eventName: string;
  }>();
  const { showAlert, alertOverlay, isAlertVisible, backAlert } = useAlert();

  const [guests, setGuests] = useState<Guest[]>([]);
  const [totalPhotos, setTotalPhotos] = useState<number | null>(null);
  // ⭐ UNKNOWN USER (2026-12-02, the user's decisions): people who deleted their
  // account (counted from that day on) and the photos with no uploader. null =
  // not known (or an older server): no row.
  const [unknown, setUnknown] = useState<{ people: number; photos: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // ⭐ 2026-12-11 (the user: "Yes" — overnight report low item #18): EVERY row
  // still being blocked / unblocked keeps its spinner (was one row only).
  // ⭐ BLOCK / UNBLOCK SEVERAL AT ONCE (2026-12-17, the user: "Yes to all" —
  // project_manage_guests_multi_block.md): tapping Block / Unblock MARKS the row
  // (the button becomes Undo); ONE kind at a time; run one after another.
  // The page itself (header, search, mark button, bar, card, Discard, × / Back)
  // is the shared components/PeopleListPage.tsx, also used by Allowed Guests.
  const [markKind, setMarkKind] = useState<'block' | 'unblock' | null>(null);
  const marks = usePeopleMarks(showAlert, markKind === 'unblock' ? 'unblocked' : 'blocked', () => router.back(), true);
  // REMOVED badge (2026-11-06): shown only while the event is invite-only.
  const [eventClosed, setEventClosed] = useState(false);
  const [contactMap, setContactMap] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');

  useEffect(() => { loadGuests(); }, []);

  // Back from a guest's photos: this screen stays alive now (root Stack,
  // 2026-11-01), so refresh the photo counts quietly — a delete there changes them.
  const focusedOnceRef = useRef(false);
  useFocusEffect(useCallback(() => {
    if (focusedOnceRef.current) loadGuests(true);
    focusedOnceRef.current = true;
  }, []));

  async function loadGuests(silent = false) {
    const phone = params.userMobile || params.adminPhone;
    if (!phone) return;
    if (!silent) setLoading(true);
    // G2 #20 (2026-12-13, the user: "Yes"): a QUIET refresh (back from a guest's
    // photos) that fails keeps the list on screen, like the Event screen's quiet
    // refresh. [Was: the list was replaced by "Network error".]
    if (!silent) setError(null);
    try {
      const result = await listJoinedGuestsForUser(params.slug, phone, silent ? undefined : QUICK_WAIT_MS);
      if (result.guests) {
        const ownerPhone = result.owner_phone ?? params.adminPhone;
        const roleOrder: Record<string, number> = { organiser: 0, coadmin: 1, user: 2 };
        let allGuests: Guest[] = [...result.guests].sort((a, b) =>
          (roleOrder[a.role] ?? 2) - (roleOrder[b.role] ?? 2)
        );
        if (!allGuests.some(g => g.role === 'organiser') && ownerPhone) {
          allGuests = [{ name: 'Organiser', mobile: ownerPhone, is_blocked: false, photo_count: 0, role: 'organiser' }, ...allGuests];
        }
        if (params.viewerRole === 'organiser') {
          const profile = await getUserProfile();
          if (profile) {
            const organiserName = `${profile.firstName} ${profile.lastName}`.trim();
            allGuests = allGuests.map(g => g.role === 'organiser' ? { ...g, name: organiserName } : g);
          }
        }
        setGuests(allGuests);
        setEventClosed(result.is_closed === true);
        setTotalPhotos(result.total_photo_count ?? null);
        setUnknown(typeof result.deleted_accounts === 'number' && typeof result.unknown_photo_count === 'number'
          ? { people: result.deleted_accounts, photos: result.unknown_photo_count } : null);
        try {
          const { status } = await Contacts.getPermissionsAsync();
          if (status === 'granted') {
            const { data: allContacts } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name] });
            const map: Record<string, string> = {};
            for (const guest of result.guests) {
              const match = allContacts.find(c =>
                (c.phoneNumbers ?? []).some(pn => normalizeIndianPhone(pn.number ?? '') === guest.mobile)
              );
              if (match?.name) map[guest.mobile] = match.name;
            }
            setContactMap(map);
          }
        } catch {}
      } else if (!silent) {
        setError(result.error ?? 'Could not load guests.');
      }
    } catch {
      if (!silent) setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function toggleMark(guest: Guest) {
    const kind: 'block' | 'unblock' = guest.is_blocked ? 'unblock' : 'block';
    if (markKind && markKind !== kind) return; // one kind at a time (the other buttons are greyed)
    const next = marks.toggle({ phone: guest.mobile, name: shownPersonName(guest.name, contactMap[guest.mobile], guest.mobile) });
    setMarkKind(next.length === 0 ? null : kind);
  }

  // Android Back: a pop-up on top = its Cancel (2026-12-18, the user: "Phones back button does nothing
  // on 'discard your selection'" → "Yes to all": this step is asked before the pop-up's own, so it
  // must pass Back on to it); otherwise the shared page decides.
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isAlertVisible) { backAlert(); return true; }
      marks.back();
      return true;
    });
    return () => sub.remove();
  }, [isAlertVisible, marks])); // eslint-disable-line react-hooks/exhaustive-deps

  // Run the marks one after another; read the list again after (point 38);
  // anyone who could not be changed is named.
  function runMarks() {
    const phone = params.userMobile || params.adminPhone;
    if (!phone || !markKind) return;
    const block = markKind === 'block';
    void marks.run(async list => {
      const failed: string[] = [];
      for (const m of list) {
        try {
          const result = await setGuestBlockedByUser(params.slug, m.phone, block, phone);
          if (result.error) failed.push(m.name);
        } catch {
          failed.push(m.name);
        }
      }
      markGalleryChanged(params.slug); // the event screen behind reloads on return
      marks.clear();
      setMarkKind(null);
      void loadGuests(true);
      if (failed.length > 0) {
        showAlert(block ? 'Not all were blocked' : 'Not all were unblocked',
          `${block ? "Couldn't block" : "Couldn't unblock"}: ${failed.join(', ')}. Please check your connection and try again.`);
      }
    });
  }

  // ⚠ A filtered COPY. `guests` keeps its real length, because the layout
  // below switches on how many guests there ARE — filtering to one result
  // must not flip a 300-guest event into the "single guest" layout.
  // Organiser, then Admins, then guests (as before); inside each group A to Z —
  // signed-in name first, then the contact name (lib/personOrder.ts, 2026-12-16).
  const roleRank: Record<string, number> = { organiser: 0, coadmin: 1, user: 2 };
  const shown = [0, 1, 2].flatMap(rank => sortPeople(
    guests.filter(g => (roleRank[g.role] ?? 2) === rank && matchesPersonSearch(search, g.mobile, contactMap[g.mobile], g.name)),
    { signedIn: g => g.name, contact: g => contactMap[g.mobile], phone: g => g.mobile }));

  // ⭐ UNKNOWN USER row (2026-12-02, the user: line 1 "Unknown User · <people> ·
  // <n> photos", line 2 "Deleted Accounts", the number line empty, no Block).
  // Only once at least 1 person has deleted their account (the user: "this row
  // will only appear in Manage Guest when at least 1 person has deleted their
  // account"). Search finds it by what it shows ("Unknown User", "Deleted
  // Accounts") — if you can see it, you can search it. Opens those photos in
  // Guest Uploads.
  // ⭐ 2026-12-10 (the user: "I do not want the Unknown User do be displayed until it has at-least 1
  // photo" → "4. Yes"): shown only when the deleted accounts left at least 1 photo.
  // [Was: unknown.people >= 1 — once at least 1 person deleted their account, 2026-12-02.]
  const unknownRow = unknown && unknown.photos >= 1 && matchesPersonSearch(search, '', 'Unknown User', 'Deleted Accounts') ? (
    <TouchableOpacity key="unknown-user" style={styles.row} activeOpacity={0.7}
      onPress={() => router.push({ pathname: '/guest-uploads', params: { slug: params.slug, adminPhone: params.userMobile || params.adminPhone || '', viewerRole: params.viewerRole, guestMobile: '', guestName: 'Unknown User', guestRole: 'user', guestContactName: 'Deleted Accounts', eventName: params.eventName ?? '', unknownUser: '1' } })}>
      <View style={styles.guestInfo}>
        <PersonLines name={`Unknown User · ${unknown.people}`} contactName="Deleted Accounts" phone="" photoCount={unknown.photos} />
      </View>
    </TouchableOpacity>
  ) : null;

  const guestCount = guests.filter(g => g.role !== 'organiser').length;

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      {/* Full-screen card, as it has always looked (the root layout became a
          Stack on 2026-11-01 — 'modal' would now make it a sliding sheet). */}
      <Stack.Screen options={{ headerShown: false }} />
      <PeopleListPage
        title={`Manage Guests${guestCount > 0 ? ` (${guestCount})` : ''}${totalPhotos != null ? ` · ${totalPhotos} ${totalPhotos === 1 ? 'photo' : 'photos'}` : ''}`}
        description="Block a guest to remove their access to this event. They will not be able to rejoin. You can unblock them at any time."
        search={search}
        onSearch={setSearch}
        searchWrapStyle={styles.searchWrap}
        searchInputStyle={styles.search}
        marks={marks}
        actionVerb={markKind === 'unblock' ? 'Unblock' : 'Block'}
        danger={markKind !== 'unblock'}
        confirmSubtitle={markKind === 'unblock'
          ? "They'll be able to open this event and see its photos again."
          : "They won't be able to open this event or see its photos. You can unblock them later."}
        busyLabel={markKind === 'unblock' ? 'Unblocking...' : 'Blocking...'}
        onRun={runMarks}
        bottomInset={insets.bottom}
      >
        {loading ? (
          <WaitLine small onCancel={() => router.back()} />
        ) : error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity onPress={() => loadGuests()} style={styles.retryBtn}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : guests.length <= 1 ? (
          <>
            {guests.map(guest => {
              const contactName = contactMap[guest.mobile] ?? null;
              const appName = guest.name; // line 1 = the signed-in name only (PersonLines decides the rest, 2026-12-16)
              return (
                <TouchableOpacity key={guest.mobile} style={styles.row} activeOpacity={0.7}
                  onPress={() => router.push({ pathname: '/guest-uploads', params: { slug: params.slug, adminPhone: params.userMobile || params.adminPhone || '', viewerRole: params.viewerRole, guestMobile: guest.mobile, guestName: guest.name || guest.mobile, guestRole: guest.role, guestContactName: contactMap[guest.mobile] ?? '', eventName: params.eventName ?? '' } })}>
                  <View style={styles.guestInfo}>
                    <PersonLines name={appName} contactName={contactName} phone={guest.mobile} photoCount={guest.photo_count ?? 0} />
                  </View>
                </TouchableOpacity>
              );
            })}
            {unknownRow}
            {/* Not shown beside the Unknown User row (2026-12-17, B2 point 13): those people DID join. */}
            {!unknownRow && <Text style={[styles.emptyText, { marginTop: sz(12) }]}>No guests have joined this event yet.</Text>}
          </>
        ) : shown.length === 0 && !unknownRow ? (
          <Text style={styles.noMatch}>No one matches that search.</Text>
        ) : (
          <>
          {shown.map(guest => {
            const contactName = contactMap[guest.mobile] ?? null;
            const appName = guest.name; // line 1 = the signed-in name only (PersonLines decides the rest, 2026-12-16)
            return (
              <TouchableOpacity key={guest.mobile} style={[styles.row, guest.is_blocked && styles.blockedRow]} activeOpacity={0.7}
                onPress={() => router.push({ pathname: '/guest-uploads', params: { slug: params.slug, adminPhone: params.userMobile || params.adminPhone || '', viewerRole: params.viewerRole, guestMobile: guest.mobile, guestName: guest.name || guest.mobile, guestRole: guest.role, guestContactName: contactMap[guest.mobile] ?? '', eventName: params.eventName ?? '' } })}>
                <View collapsable={false} style={[styles.guestInfo, marks.isMarked(guest.mobile) && markedRowStyle]}>
                  <PersonLines name={appName} contactName={contactName} phone={guest.mobile} photoCount={guest.photo_count ?? 0} blocked={guest.is_blocked} removed={eventClosed && guest.is_removed === true} />
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: sz(6) }}>
                  {guest.role === 'coadmin' && <Text style={styles.coadminBadge}>Admin</Text>}
                  {guest.role !== 'organiser' && guest.mobile !== params.userMobile && (params.viewerRole === 'organiser' || guest.role === 'user') && (() => {
                    const kind = guest.is_blocked ? 'unblock' : 'block';
                    return (
                      <MarkButton
                        marked={marks.isMarked(guest.mobile)}
                        label={guest.is_blocked ? 'Unblock' : 'Block'}
                        tone={guest.is_blocked ? 'green' : 'red'}
                        disabled={(markKind !== null && markKind !== kind) || marks.running}
                        onPress={() => toggleMark(guest)}
                      />
                    );
                  })()}
                </View>
              </TouchableOpacity>
            );
          })}
          {unknownRow}
          </>
        )}
      </PeopleListPage>
      {alertOverlay}
    </View>
  );
}

const styles = ScaledSheet.create({
  searchWrap: { paddingHorizontal: 16, paddingTop: 8 },
  search: { backgroundColor: Colors.card, borderWidth: 0.5, borderColor: Colors.cardBorder, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, color: Colors.white },
  noMatch: { fontSize: 13, color: '#555', paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#1A1A1A', borderRadius: 8, padding: 12, marginBottom: 8, borderWidth: 0.5, borderColor: '#2A2A2A' },
  guestInfo: { flex: 1 },
  guestName: { fontSize: 14, fontWeight: '700', color: Colors.white },
  guestSub: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
  blockedRow: { opacity: 0.6 },
  blockedText: { color: Colors.textMuted },
  blockedBadge: { fontSize: 10, fontWeight: '800', color: '#E53935' },
  coadminBadge: { fontSize: 11, fontWeight: '700', color: Colors.accent, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 0.5, borderColor: Colors.accent, overflow: 'hidden' },
  emptyText: { fontSize: 13, color: '#555', textAlign: 'center', marginTop: 32 },
  errorBox: { alignItems: 'center', paddingVertical: 24 },
  errorText: { fontSize: 13, color: '#E53935', textAlign: 'center', marginBottom: 12 },
  retryBtn: { borderWidth: 1, borderColor: '#444', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 8 },
  retryBtnText: { fontSize: 13, fontWeight: '600', color: Colors.textMuted },
});
