import {
  View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView, ActivityIndicator, BackHandler, TextInput, Platform, Dimensions, LayoutAnimation,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useState, useEffect, useCallback, useRef } from 'react';
import { Clipboard } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import * as Contacts from 'expo-contacts';
import { getOrganiserPassword, openOrganiserLoginExpired, saveOrganiserSession } from '../../lib/auth';
import { phoneDateString, pickerFarFuture } from '../../lib/pickerLimits';
import { getUserProfile, saveJoinedEvent } from '../../lib/storage';
import { showPermissionDeniedAlert, shouldShowDeniedAlert } from '../../lib/priming';
import { useAppPermission } from '../../lib/permissions';
import { joinEvent, organiserLogin, extendEvent, deleteEvent, listCoadmins, addCoadmin, removeCoadmin, updateEventSettings, listAllowedGuests, addAllowedGuests, removeAllowedGuests, listJoinedGuestsForUser, setGuestBlocked, getFindMyPhotosStatus, getReportedCount, FindMyPhotosStatus } from '../../lib/api';
import { Colors } from '../../constants/colors';
import { eventEndText } from '../../lib/eventEndDate';
import { Typography } from '../../constants/typography';
import { useAlert } from '../../lib/useAlert';
import SearchBox from '../../components/SearchBox';
import ContactMultiPicker, { PickedGuest } from '../../components/ContactMultiPicker';
import SelectionBar, { SELECTION_BAR_SPACE } from '../../components/SelectionBar';
import ConfirmListCard from '../../components/ConfirmListCard';
import { sortPeople } from '../../lib/personOrder';
import { tripLine } from '../../lib/tripLog'; // ⏱ TRIP LOG (2026-12-16) — remove after the trip
import { PersonLines } from '../../components/PersonLines';
import { NavRow, SwitchRow, CardFooterRow, CardFooterSwitch, BulletLines, rowStyles } from '../../components/SettingsRows';
import { ALBUM_EVENT_NAME, ALBUM_EVENT_BULLETS_SETTINGS, ALBUM_EVENT_BULLETS_NOT_CHOSEN, ALBUM_EVENT_NOT_USED, ALBUM_EVENT_ADMIN_PANEL_LINE, ALBUM_EVENT_ADMIN_POWERS } from '../../constants/albumEvent';

import { BackArrow } from '../../components/NavIcons';
// ⛔ ONE MATCH RULE FOR EVERY PEOPLE-SEARCH ON THIS SCREEN. Three lists use
// it, so they cannot drift apart (app/manage-guests.tsx carries the same rule). It matches anything a row can DISPLAY: the
// name from the organiser's contacts, the name the person registered with,
// any name stored when they were invited, and the number.
// ⭐ The principle: IF YOU CAN SEE IT, YOU CAN SEARCH IT. A row that shows a
// name you cannot find by typing it reads as a broken search.
function matchesPersonSearch(query: string, phone: string, ...names: (string | null | undefined)[]) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if ((phone ?? '').includes(q)) return true;
  return names.some(n => (n ?? '').toLowerCase().includes(q));
}

// Every search box here is the app-wide SearchBox (components/SearchBox.tsx),
// whose hint is drawn by the app — never the phone's stretched placeholder.

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

// 1000 → "1,000" (the wording the user approved: "340 of 1,000 photos ready").
function formatCount(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function formatStorage(bytes: number): string {
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(1)} GB`;
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

type Coadmin = { phone: string; name: string | null; appName?: string | null; added_at: string };
type AllowedGuest = { phone: string; name: string | null; appName?: string | null; added_at: string; photo_count?: number };

export default function EventDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showAlert, alertOverlay, isAlertVisible, backAlert } = useAlert();
  const params = useLocalSearchParams<{
    id: string; name: string; slug: string; join_code: string;
    created_at: string; expires_at: string; photo_count: string; total_size_bytes: string;
    is_closed: string; allow_guest_delete: string; view_only: string; find_my_photos: string; organiserPhone: string;
    photographers_photos?: string; show_all_photos?: string;
  }>();
  // ⭐ Photographer's photos event (2026-11-11): chosen at creation, never
  // changed; "Show all photos to everyone" can be turned on and off any time.
  const photographersPhotos = params.photographers_photos === 'true';
  const [showAllPhotos, setShowAllPhotos] = useState(params.show_all_photos === 'true');

  const [showExtendPicker, setShowExtendPicker] = useState(false);
  const [extendPickerDate, setExtendPickerDate] = useState<Date>(new Date());
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteStep, setDeleteStep] = useState<null | 'password' | 'confirm'>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletePasswordError, setDeletePasswordError] = useState<string | null>(null);
  const [deletePasswordLoading, setDeletePasswordLoading] = useState(false);
  const [allowGuestDelete, setAllowGuestDelete] = useState(params.allow_guest_delete === 'true');
  // Open Event: ignores a second tap while the first is opening (2026-12-10).
  const openingEventRef = useRef(false);
  const [viewOnly, setViewOnly] = useState(params.view_only === 'true');
  const [isClosed, setIsClosed] = useState(params.is_closed === 'true');
  const [findMyPhotos, setFindMyPhotos] = useState(params.find_my_photos === 'true');
  const [fmpStatus, setFmpStatus] = useState<FindMyPhotosStatus | null>(null);
  const [settingsUpdating, setSettingsUpdating] = useState(false);
  const [coadmins, setCoadmins] = useState<Coadmin[]>([]);
  const [coadminsLoading, setCoadminsLoading] = useState(true);
  // G2 #14 (2026-12-13, the user: "yes"): the list could not be read — say so
  // with Try again, never "No Admins added yet." / "No guests added yet."
  const [coadminsFailed, setCoadminsFailed] = useState(false);
  const [allowedGuestsFailed, setAllowedGuestsFailed] = useState(false);
  const [addingCoadmin, setAddingCoadmin] = useState(false);
  const [showCoadminPanel, setShowCoadminPanel] = useState(false);
  const [allowedGuests, setAllowedGuests] = useState<AllowedGuest[]>([]);
  const [allowedGuestsLoading, setAllowedGuestsLoading] = useState(false);
  const [addingGuest, setAddingGuest] = useState(false);
  const [showGuestsPanel, setShowGuestsPanel] = useState(false);
  // Turning Invite only OFF while some people are marked REMOVED: they are
  // listed (each with a Block button) before the event opens (2026-11-06).
  const [inviteOffList, setInviteOffList] = useState<{ name: string; mobile: string }[] | null>(null);
  const [blockingPhone, setBlockingPhone] = useState<string | null>(null);

  // ⭐ EVENT SETTINGS PAGE (2026-11-06, the user's design): the four switches
  // live on their own page, opened from an 'Event Settings ›' row. It is a
  // second view of THIS screen (not a Modal), so the confirmations and the
  // panels keep showing over it. Tapping a name (or its ⓘ) opens a short
  // explanation under it; one open at a time. The ⚙️ gear (its only item was
  // Manage Guests) is gone — Manage Guests is a row on the page now.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [openInfo, setOpenInfo] = useState<string | null>(null);

  const [organiserDisplayName, setOrganiserDisplayName] = useState<string>('Organiser');

  // ⭐ FIND MY PHOTOS PROGRESS LINE (the user's "Yes", 2026-11-04): shown only
  // while the switch is ON ("Hidden" when off). Read when the screen comes into
  // view and when the switch turns on; while photos are still waiting it is
  // read again every 15 seconds, and it stops once nothing is waiting, when
  // the switch goes off, or when the screen is left.
  useFocusEffect(
    useCallback(() => {
      if (!findMyPhotos) { setFmpStatus(null); return; }
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const read = async () => {
        const s = await getFindMyPhotosStatus(params.slug);
        if (stopped) return;
        setFmpStatus(s);
        if (s && s.waiting > 0) timer = setTimeout(read, 15000);
      };
      read();
      return () => { stopped = true; if (timer) clearTimeout(timer); };
    }, [findMyPhotos, params.slug])
  );

  // ⭐ REPORTED PHOTOS (n) (2026-11-30): how many wait, read each time this
  // page comes into view. Could not be read = no number, never a wrong one.
  const [reportedCount, setReportedCount] = useState<number | null>(null);
  useFocusEffect(
    useCallback(() => {
      let left = false;
      getReportedCount(params.slug).then(n => { if (!left) setReportedCount(n); });
      return () => { left = true; };
    }, [params.slug])
  );

  useEffect(() => {
    getUserProfile().then(p => {
      if (p) setOrganiserDisplayName(`${p.firstName} ${p.lastName}`.trim());
    });
  }, []);

  type JoinedGuest = { name: string; mobile: string; is_blocked: boolean; is_removed?: boolean; photo_count?: number; role?: 'organiser' | 'coadmin' | 'user' };
  // `joinedGuests` still feeds the + Admins panel (its picker and BLOCKED
  // badges) and Allowed Guests. Manage Guests itself is app/manage-guests.tsx.
  const [joinedGuests, setJoinedGuests] = useState<JoinedGuest[]>([]);
  const [joinedGuestsLoading, setJoinedGuestsLoading] = useState(false);
  const [guestContactMap, setGuestContactMap] = useState<Record<string, string>>({});

  type PickerContact = { name: string; phones: string[] };
  const [showContactPicker, setShowContactPicker] = useState(false);
  const [showCoadminPicker, setShowCoadminPicker] = useState(false);
  // ⭐ Its OWN search state, deliberately not `contactSearch`: sharing it
  // would mean typing in one picker silently filtered the other.
  const [coadminSearch, setCoadminSearch] = useState('');
  const [coadminListSearch, setCoadminListSearch] = useState('');
  const [allowedSearch, setAllowedSearch] = useState('');
  // Allowed Guests → Remove several at once (2026-12-17, the user: "Yes to all"):
  // a row's Remove MARKS the person (newest first); the shared bottom bar and one
  // confirmation remove them all in one request.
  const [removeMarks, setRemoveMarks] = useState<{ phone: string; name: string }[]>([]);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [removingGuests, setRemovingGuests] = useState(false);
  const removingRef = useRef(false); // one removal per tap, even a very fast double tap (review fix 2026-12-17)
  // ⛔ DEFAULTS TO 'guest' SINCE 2026-10-20. 'coadmin' is no longer
  // displayable — its modals are gone — so starting there would mean a
  // future mistake produced a button that SILENTLY DID NOTHING. In a public
  // app that is the worst failure there is: unreportable and
  // unreproducible. The only reachable value is now the only default.
  const [contactPickerMode, setContactPickerMode] = useState<'coadmin' | 'guest'>('guest');
  const [contactsList, setContactsList] = useState<PickerContact[]>([]);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualInputMode, setManualInputMode] = useState<'coadmin' | 'guest'>('guest');
  const [manualPhone, setManualPhone] = useState('');

  const { requestAppPermission, primingOverlay } = useAppPermission();

  const loadCoadmins = useCallback(async () => {
    const pw = await getOrganiserPassword();
    if (!pw) { openOrganiserLoginExpired(router); return; }
    if (!params.organiserPhone) return;
    setCoadminsLoading(true);
    setCoadminsFailed(false);
    try {
      const result = await listCoadmins(params.slug, params.organiserPhone, pw);
      if (!result.coadmins) setCoadminsFailed(true);
      if (result.coadmins) {
        setCoadmins(result.coadmins);
        try {
          const { status } = await Contacts.getPermissionsAsync();
          if (status === 'granted') {
            const { data: allContacts } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name] });
            const map: Record<string, string> = {};
            for (const ca of result.coadmins) {
              const match = allContacts.find(c =>
                (c.phoneNumbers ?? []).some(pn => normalizeIndianPhone(pn.number ?? '') === ca.phone)
              );
              if (match?.name) map[ca.phone] = match.name;
            }
            setGuestContactMap(prev => ({ ...prev, ...map }));
          }
        } catch {}
      }
    } finally {
      setCoadminsLoading(false);
    }
  }, [params.slug, params.organiserPhone]);

  useEffect(() => { loadCoadmins(); }, [loadCoadmins]);

  // Only while Manage Event is the screen in front (2026-11-01): screens stay
  // alive behind others now, so an always-on rule fired from Manage Guests too.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (settingsOpen) { setSettingsOpen(false); setOpenInfo(null); return true; }
        router.replace('/(master)/dashboard');
        return true;
      });
      return () => sub.remove();
    }, [router, settingsOpen])
  );

  const loadAllowedGuests = useCallback(async () => {
    const pw = await getOrganiserPassword();
    if (!pw) { openOrganiserLoginExpired(router); return; }
    if (!params.organiserPhone) return;
    setAllowedGuestsLoading(true);
    setAllowedGuestsFailed(false);
    try {
      const [allowedResult, joinedResult] = await Promise.all([
        listAllowedGuests(params.slug, params.organiserPhone, pw),
        // A failed read of the guest list only leaves the names / counts out.
        listJoinedGuestsForUser(params.slug, params.organiserPhone).catch(() => ({} as Awaited<ReturnType<typeof listJoinedGuestsForUser>>)),
      ]);
      if (!allowedResult.guests) setAllowedGuestsFailed(true);
      if (joinedResult.guests) {
        // Built exactly as loadJoinedGuests builds it: UserProfile has no
        // `name` field, so reading one gave the Organiser an empty name.
        const profile = await getUserProfile();
        const organiserName = profile ? `${profile.firstName} ${profile.lastName}`.trim() : 'Organiser';
        const organiserPhone = params.organiserPhone;
        const organiserFromApi = joinedResult.guests.find(g => g.mobile === organiserPhone);
        const organiserEntry: JoinedGuest = { name: organiserName, mobile: organiserPhone, is_blocked: false, photo_count: organiserFromApi?.photo_count ?? 0, role: 'organiser' };
        const others = joinedResult.guests.filter(g => g.mobile !== organiserPhone);
        setJoinedGuests([organiserEntry, ...others]);
      }
      if (allowedResult.guests) {
        setAllowedGuests(allowedResult.guests);
        try {
          const { status } = await Contacts.getPermissionsAsync();
          if (status === 'granted') {
            const { data: allContacts } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name] });
            const map: Record<string, string> = {};
            // The Organiser's own row shows a contact line too (2026-10-31).
            const phones = [...allowedResult.guests.map(g => g.phone), params.organiserPhone];
            for (const phone of phones) {
              const match = allContacts.find(c =>
                (c.phoneNumbers ?? []).some(pn => normalizeIndianPhone(pn.number ?? '') === phone)
              );
              if (match?.name) map[phone] = match.name;
            }
            setGuestContactMap(prev => ({ ...prev, ...map }));
          }
        } catch {}
      }
    } finally {
      setAllowedGuestsLoading(false);
    }
  }, [params.slug, params.organiserPhone]);

  useEffect(() => { if (isClosed) loadAllowedGuests(); }, [isClosed, loadAllowedGuests]);

  // 2026-12-17 (the user: "the search box is cleared whenever a back button (x or
  // android back) is pressed. This has to be universal."): a panel's search is
  // emptied whenever the panel closes — by ×, Android Back or any other way out.
  // (The contact page and Manage Guests start empty anyway: they are closed for good.)
  useEffect(() => { if (!showGuestsPanel) { setAllowedSearch(''); setRemoveMarks([]); setConfirmingRemove(false); } }, [showGuestsPanel]);
  useEffect(() => { if (!showCoadminPanel) setCoadminListSearch(''); }, [showCoadminPanel]);
  useEffect(() => { if (!showCoadminPicker) setCoadminSearch(''); }, [showCoadminPicker]);

  const loadJoinedGuests = useCallback(async () => {
    const pw = await getOrganiserPassword();
    if (!pw) { openOrganiserLoginExpired(router); return; }
    if (!params.organiserPhone) return;
    setJoinedGuestsLoading(true);
    try {
      const result = await listJoinedGuestsForUser(params.slug, params.organiserPhone);
      if (result.guests) {
        // Pin organiser to top of the list, even if they haven't joined
        const organiserPhone = params.organiserPhone!;
        const profile = await getUserProfile();
        const organiserName = profile ? `${profile.firstName} ${profile.lastName}`.trim() : 'Organiser';
        setOrganiserDisplayName(organiserName);
        const others = result.guests.filter(g => g.mobile !== organiserPhone);
        const organiserFromApi = result.guests.find(g => g.mobile === organiserPhone);
        const organiserEntry: JoinedGuest = { name: organiserName, mobile: organiserPhone, is_blocked: false, photo_count: organiserFromApi?.photo_count ?? 0, role: 'organiser' };
        setJoinedGuests([organiserEntry, ...others]);
        // Look up each mobile in the organiser's contacts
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
            setGuestContactMap(prev => ({ ...prev, ...map }));
          }
        } catch {}
      }
      // A failed load leaves the list as it was. The error message lived only
      // in the removed Manage Guests panel; the panels still using this list
      // never showed it.
    } catch {
    } finally {
      setJoinedGuestsLoading(false);
    }
  }, [params.slug, params.organiserPhone]);

  async function handleToggleGuestDelete(value: boolean) {
    const pw = await getOrganiserPassword();
    if (!pw) { openOrganiserLoginExpired(router); return; }
    if (!params.organiserPhone) return;
    setSettingsUpdating(true);
    const result = await updateEventSettings(params.slug, params.organiserPhone, pw, { allowGuestDelete: value });
    setSettingsUpdating(false);
    if (result.error) {
      showAlert('Error', result.error);
    } else {
      setAllowGuestDelete(value);
    }
  }

  // ⭐ VIEW ONLY AND INVITE ONLY ARE SWITCHES AGAIN (2026-11-06, the user's
  // decision; 2026-10-20 → 2026-11-06 they were chosen at creation only).
  // Each asks first; nothing changes until the Organiser confirms.
  // The four explanations — wording approved by the user 2026-11-06 ("4. Yes").
  // ⭐ 2026-12-05 (the user: "Its looking very untidy" … "Yes"): no line under
  // the names any more; tapping a name shows what FLIPPING the switch would do
  // — OFF: what turning it on does; ON: what turning it off does.
  const SETTING_FLIP = {
    deleteOn: 'Turn on: guests can delete the photos they uploaded themselves, never anyone else\'s.',
    deleteOff: 'Turn off: guests can no longer delete their own uploaded photos. You and your Admins still can.',
    deleteViewOnly: "While View only is on, guests can't delete anything.",
    inviteOn: "Turn on: only people on your Allowed Guests list can open this event. New people can't join with the code unless you add them. You'll choose to keep everyone already in or start fresh.",
    inviteOff: 'Turn off: anyone with the event code can join again. Your Allowed Guests list is kept.',
    viewOn: "Turn on: guests can only view and download photos. They can't upload or delete. You and your Admins can still upload.",
    viewOff: 'Turn off: guests can upload photos again.',
    fmpOn: "Turn on: guests can take a selfie to find the photos they're in. All photos in this event are scanned for faces. Face data is kept until you delete the event. App only.",
    fmpOff: 'Turn off: guests can no longer search with a selfie. Face data already made is kept until you delete the event.',
    allOn: 'Turn on: everyone in this event sees all photos.',
    allOff: "Turn off: each guest sees only the photos they're in.",
  };
  // [Was until 2026-12-05: one fixed explanation per switch + a status line
  // always shown under the name. Kept below, unused, for reference.]
  const SETTING_INFO = {
    delete: "Guests can delete the photos they uploaded themselves, never anyone else's. You can delete any photo. Admins can delete guests' photos. While View only is on, guests can't delete anything.",
    invite: "Only people on your Allowed Guests list can open this event. New people can't join with the code unless you add them. When you turn it on, you choose to keep everyone already in or start fresh. Turn it off and anyone with the code can join again.",
    view: "Guests can only view and download photos. They can't upload or delete. You and your Admins can still upload.",
    fmp: "Guests can take a selfie to find the photos they're in. Faces in this event's photos are scanned, both the ones already uploaded and every new upload. Face data is kept until you delete the event. Works in the app only.",
  };
  function toggleInfo(key: string) {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpenInfo(prev => (prev === key ? null : key));
  }

  async function saveSettings(settings: { isClosed?: boolean; closeMode?: 'keep' | 'fresh'; viewOnly?: boolean }) {
    const pw = await getOrganiserPassword();
    if (!pw) { openOrganiserLoginExpired(router); return false; }
    if (!params.organiserPhone) return false;
    setSettingsUpdating(true);
    const result = await updateEventSettings(params.slug, params.organiserPhone, pw, settings);
    setSettingsUpdating(false);
    if (result.error) { showAlert('Error', result.error); return false; }
    return true;
  }

  function handleToggleViewOnly(value: boolean) {
    showAlert(
      value ? 'Turn on View only?' : 'Turn off View only?',
      value ? 'Guests will no longer be able to upload or delete photos.' : 'Guests will be able to upload photos again.',
      [
        { text: value ? 'Turn on' : 'Turn off', onPress: async () => { if (await saveSettings({ viewOnly: value })) setViewOnly(value); } },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }

  // Everyone who joined except the Organiser — Admins INCLUDED (2026-12-17, the
  // user: "all users including Admin except for the Organiser will be counted";
  // until then only plain guests were counted, which the server never did).
  async function readGuestsIn(): Promise<{ name: string; mobile: string; is_blocked: boolean; is_removed?: boolean; role?: string }[] | null> {
    if (!params.organiserPhone) return null;
    try {
      const res = await listJoinedGuestsForUser(params.slug, params.organiserPhone);
      if (!res.guests) { showAlert('Error', res.error ?? 'Could not load the guest list. Please try again.'); return null; }
      return res.guests.filter(g => g.role !== 'organiser' && g.mobile !== params.organiserPhone);
    } catch {
      showAlert('Error', 'Could not load the guest list. Please try again.');
      return null;
    }
  }

  async function turnInviteOnlyOn(closeMode?: 'keep' | 'fresh') {
    if (!(await saveSettings(closeMode ? { isClosed: true, closeMode } : { isClosed: true }))) return;
    setIsClosed(true);
    loadJoinedGuests();
    // Start fresh also took away every Admin's role (server, 2026-12-17).
    if (closeMode === 'fresh') loadCoadmins();
    await loadAllowedGuests();
    setShowGuestsPanel(true);
  }

  async function handleToggleInviteOnly(value: boolean) {
    const guests = await readGuestsIn();
    if (!guests) return;
    if (value) {
      const inNow = guests.filter(g => !g.is_blocked && !g.is_removed);
      // Nobody joined yet → it simply turns on.
      if (inNow.length === 0) { await turnInviteOnlyOn(); return; }
      // The Admins are named (2026-12-17, the user: "if there is a Admin in that
      // event then the popup can mention him … what will happen if he selects
      // Start fresh"): Start fresh takes away EVERY Admin's role on the server.
      // SIGN-IN NAME ONLY (2026-12-17, the user: "This pop has to use the login
      // name only - I can only make someone admin when they have entered an
      // event"): every Admin has joined, so the guest list holds their sign-in
      // name. Never the contact name. The number only if a name were missing.
      const signInName = new Map(guests.map(g => [g.mobile, g.name]));
      const nameOf = (phone: string) => signInName.get(phone) || phone;
      const adminsIn = inNow.filter(g => g.role === 'coadmin').map(g => nameOf(g.mobile));
      const allAdmins = coadmins.length > 0
        ? coadmins.map(ca => nameOf(ca.phone))
        : adminsIn;
      const listNames = (names: string[]) =>
        names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
      const inLine = adminsIn.length === 0 ? '.'
        : `, including ${adminsIn.length === 1 ? 'Admin' : 'Admins'} ${listNames(adminsIn)}.`;
      const freshAdmins = allAdmins.length === 0 ? ''
        : ` ${listNames(allAdmins)} also ${allAdmins.length === 1 ? 'stops' : 'stop'} being ${allAdmins.length === 1 ? 'an Admin' : 'Admins'}.`;
      showAlert(
        'Turn on Invite only?',
        `${inNow.length} ${inNow.length === 1 ? 'person is' : 'people are'} already in this event${inLine}\n\n` +
          '• Keep everyone: they stay in and are added to Allowed Guests.\n\n' +
          `• Start fresh: they lose access and are shown as Removed in Manage Guests.${freshAdmins} You can add anyone back${allAdmins.length > 0 ? ', and make them an Admin again' : ''}.`,
        [
          { text: 'Keep everyone', onPress: () => turnInviteOnlyOn('keep') },
          { text: 'Start fresh', style: 'destructive', onPress: () => turnInviteOnlyOn('fresh') },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }
    const removed = guests.filter(g => g.is_removed && !g.is_blocked).map(g => ({ name: guestContactMap[g.mobile] || g.name, mobile: g.mobile }));
    if (removed.length > 0) { setInviteOffList(removed); return; }
    showAlert(
      'Turn off Invite only?',
      'Anyone with the event code will be able to join. Your Allowed Guests list is kept.',
      [
        { text: 'Turn off', onPress: async () => { if (await saveSettings({ isClosed: false })) setIsClosed(false); } },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }

  async function blockFromInviteOffList(mobile: string) {
    const pw = await getOrganiserPassword();
    if (!pw) { setInviteOffList(null); openOrganiserLoginExpired(router); return; }
    if (!params.organiserPhone) return;
    setBlockingPhone(mobile);
    try {
      const res = await setGuestBlocked(params.slug, mobile, true, params.organiserPhone, pw);
      // Close the list first: an alert cannot show over an open Modal.
      if (res.error) { setInviteOffList(null); showAlert('Error', res.error); return; }
      setInviteOffList(prev => (prev ?? []).filter(p => p.mobile !== mobile));
      loadJoinedGuests();
    } finally {
      setBlockingPhone(null);
    }
  }

  async function confirmInviteOff() {
    setInviteOffList(null);
    if (await saveSettings({ isClosed: false })) setIsClosed(false);
  }

  // ⭐ FIND MY PHOTOS SWITCH (face codes step 7, decisions B7.1 + B7.2, the
  // user's yes): the summary is shown BEFORE anything changes — the switch only
  // moves when the Organiser taps "Turn on" / "Turn off"; Cancel saves nothing.
  // Wording as decided 2026-11-02 (set A), minus "Guests are told about this
  // the first time they upload" — that guest notice was dropped 2026-11-03.
  function handleToggleFindMyPhotos(value: boolean) {
    showAlert(
      value ? 'Turn on Find My Photos?' : 'Turn off Find My Photos?',
      value
        ? '• Guests can find photos of themselves with a selfie.\n' +
          '• Faces in this event\'s photos will be scanned: the photos already uploaded and every new upload.\n' +
          '• Face data is kept until you delete the event.'
        // Photographer's photos event with photos not shown to all (2026-11-11,
        // the user's "Yes"): guests would then see nothing — say so first.
        : photographersPhotos && !showAllPhotos
          ? 'Guests will not see any photos until you turn Find My Photos back on or turn on Show all photos to everyone.'
          : 'Guests can no longer search for their photos. Face data already made is kept until you delete the event.',
      [
        {
          text: value ? 'Turn on' : 'Turn off',
          onPress: async () => {
            const pw = await getOrganiserPassword();
            if (!pw) { openOrganiserLoginExpired(router); return; }
            if (!params.organiserPhone) return;
            setSettingsUpdating(true);
            const result = await updateEventSettings(params.slug, params.organiserPhone, pw, { findMyPhotosEnabled: value });
            setSettingsUpdating(false);
            if (result.error) {
              showAlert('Error', result.error);
            } else {
              setFindMyPhotos(value);
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }

  // ⭐ "Show all photos to everyone" (2026-11-11, the user's decisions): on/off
  // at any time, asks first; turning it on tells the event's guests (bell) —
  // the server sends that notice.
  function handleToggleShowAll(value: boolean) {
    showAlert(
      value ? 'Show all photos to everyone?' : 'Show guests only their own photos?',
      value
        ? 'Every guest in this event will see all photos. They can still use Find My Photos to find their own.'
        : 'Each guest will see only the photos they are in. Photos guests already downloaded stay on their phones.',
      [
        {
          text: value ? 'Show all' : 'Turn off',
          onPress: async () => {
            const pw = await getOrganiserPassword();
            if (!pw) { openOrganiserLoginExpired(router); return; }
            if (!params.organiserPhone) return;
            setSettingsUpdating(true);
            const result = await updateEventSettings(params.slug, params.organiserPhone, pw, { showAllPhotos: value });
            setSettingsUpdating(false);
            if (result.error) showAlert('Error', result.error);
            else setShowAllPhotos(value);
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }

  // ⭐ 2026-11-06: Invite only is a switch again — handleToggleInviteOnly above.
  // "Start fresh" now MARKS people Removed instead of deleting anything, which
  // answers the reason below. History, kept as written:
  // ⛔⛔ handleToggleIsClosed WAS REMOVED HERE on 2026-10-20, and with it the
  // "Close this event? → Remove all guests?" chain and the reopen branch.
  //
  // THE USER'S REASON, in their words: *"a Organiser makes an open event -
  // then after 2 days makes it private and removes everyone - its not fair to
  // the users."* The purge deleted every joined record with no undo, which
  // ALSO deleted a co-admin's record and so made them invisible in Manage
  // Guests and impossible to block. Freezing the setting removes the whole
  // class rather than patching it.
  //
  // The reopen branch is gone for the same reason: it deleted the entire
  // allowed-guest list, and `is_closed` can no longer change.
  // ✅ The purge is now gone end to end (2026-10-21): the backend DELETE
  // handler and `clearJoinedGuests` in lib/api were both removed after a
  // front-end sweep of both repos found no callers. It also held the last
  // unsafe `owner_phone &&` guard, which skipped the ownership check for an
  // event with a NULL owner.

  function copyCode() {
    const text = `You're invited to ${params.name}!\n\nEvent Code: ${params.join_code}\nJoin here: https://momentsinframe.com/join/${params.join_code}`;
    Clipboard.setString(text);
    showAlert('Copied!', text);
  }

  async function handleExtend() {
    const current = params.expires_at ? new Date(params.expires_at) : new Date();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const pickerDate = current > tomorrow ? current : tomorrow;
    if (Platform.OS === 'ios') {
      setExtendPickerDate(pickerDate);
      setShowExtendPicker(true);
    } else {
      DateTimePickerAndroid.open({
        value: pickerDate,
        mode: 'date',
        minimumDate: today,
        onChange: async (event, date) => {
          if (event.type !== 'set' || !date) return;
          const iso = phoneDateString(date);
          const profile = await getUserProfile();
          const pw = await getOrganiserPassword();
          if (!pw) { openOrganiserLoginExpired(router); return; }
          if (!profile) return;
          const result = await extendEvent(params.slug, profile.mobile, pw, iso);
          if (result.error) {
            showAlert('Error', result.error);
          } else {
            showAlert('Done', 'Expiry date updated.', [{ text: 'OK', onPress: () => router.back() }]);
          }
        },
      });
    }
  }

  async function confirmExtendIos() {
    setShowExtendPicker(false);
    const iso = phoneDateString(extendPickerDate);
    const profile = await getUserProfile();
    const pw = await getOrganiserPassword();
    if (!pw) { openOrganiserLoginExpired(router); return; }
    if (!profile) return;
    const result = await extendEvent(params.slug, profile.mobile, pw, iso);
    if (result.error) {
      showAlert('Error', result.error);
    } else {
      showAlert('Done', 'Expiry date updated.', [{ text: 'OK', onPress: () => router.back() }]);
    }
  }

  function handleDelete() {
    setDeletePassword('');
    setDeletePasswordError(null);
    setDeleteStep('password');
  }

  async function handleDeletePasswordSubmit() {
    const profile = await getUserProfile();
    if (!profile) return;
    setDeletePasswordLoading(true);
    setDeletePasswordError(null);
    try {
      // 2026-12-04: through lib/api, so it carries this phone's sign-in (the server
      // now checks the password only from a phone signed in with that number).
      const data = await organiserLogin(profile.mobile, deletePassword.trim());
      if (!data.success) { setDeletePasswordError(data.error || 'Incorrect password.'); return; }
      // ⭐ 2026-12-11 (the user: "Yes" — h6): save the password just confirmed, as
      // Organiser Login does — the next step uses the saved one, and a run-out saved
      // password used to send the Organiser to Login right after typing the right one.
      await saveOrganiserSession(deletePassword.trim());
      setDeleteStep('confirm');
    } catch { setDeletePasswordError('Could not verify. Try again.'); }
    finally { setDeletePasswordLoading(false); }
  }

  async function handleDeleteConfirm() {
    const profile = await getUserProfile();
    const pw = await getOrganiserPassword();
    if (!pw) { setDeleteStep(null); openOrganiserLoginExpired(router); return; }
    if (!profile) return;
    setDeleteLoading(true);
    const result = await deleteEvent(params.slug, profile.mobile, pw);
    setDeleteLoading(false);
    setDeleteStep(null);
    if (result.error) {
      // G2 #6: no answer in 20 s — the server may still be deleting.
      showAlert('noAnswer' in result && result.noAnswer ? "Couldn't confirm" : 'Error', result.error);
    } else {
      router.replace('/(master)/dashboard');
    }
  }

  function normalizeIndianPhone(raw: string): string {
    let n = raw.replace(/\D/g, '');
    if (n.startsWith('0091')) n = n.slice(4);
    else if (n.startsWith('91') && n.length === 12) n = n.slice(2);
    else if (n.startsWith('0') && n.length === 11) n = n.slice(1);
    return n;
  }

  function isIndianMobile(n: string): boolean {
    return n.length === 10 && /^[6-9]/.test(n);
  }

  async function loadContactsForPicker(mode: 'coadmin' | 'guest') {
    const permResult = await Contacts.requestPermissionsAsync();
    if (!permResult.granted) {
      if (shouldShowDeniedAlert(permResult.granted, permResult.canAskAgain)) {
        showPermissionDeniedAlert('Contacts');
      }
      return;
    }
    const { data: contacts } = await Contacts.getContactsAsync({
      fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name],
    });
    const processed: PickerContact[] = contacts
      .map(c => {
        const seen = new Set<string>();
        const phones = (c.phoneNumbers ?? [])
          .map(pn => normalizeIndianPhone(pn.number ?? ''))
          .filter(n => isIndianMobile(n) && !seen.has(n) && seen.add(n));
        return { name: c.name ?? '', phones };
      })
      .filter(c => c.phones.length > 0)
      .sort((a, b) => a.name.localeCompare(b.name));

    if (processed.length === 0) {
      showAlert('No contacts', 'No contacts with mobile numbers found.');
      return;
    }
    setContactsList(processed);
    setContactPickerMode(mode);
    setShowContactPicker(true);
    try { tripLine({ kind: 'button', op: 'contacts-open', n: { contacts: processed.length } }); } catch { /* never fail */ } // ⏱ TRIP LOG
    // The ADDED / BLOCKED marks: read the latest lists when the page opens (2026-12-16, Point 2).
    void loadAllowedGuests();
  }

  // ⛔ THE CONTACT PICKER IS GUESTS-ONLY NOW. Co-admins are chosen from the
  // people who have joined, so the 'coadmin' branch here could never run and
  // was removed on 2026-10-20 with the two modals it fed.
  // 2026-12-16 (the user, Points 1-8 — project_allowed_guests_multi_select.md):
  // several people at once. ONE add for every ticked number, then each ticked
  // BLOCKED number is unblocked (the same step as "Unblock & Add"). Returns true
  // when the add worked (the picker then closes); false keeps every tick.
  async function addSelectedGuests(people: PickedGuest[]): Promise<boolean> {
    if (!params.organiserPhone || people.length === 0) return false;
    const pw = await getOrganiserPassword();
    if (!pw) { setShowContactPicker(false); openOrganiserLoginExpired(router); return false; }
    // Review fix (2026-12-16, the user: "Yes"): who is blocked is read FRESH here,
    // as the one-at-a-time add does — the marks on the page may be out of date.
    // If it cannot be read, nothing is added (a blocked person must never be
    // added without the unblock, or they would quietly not appear).
    let blockedNow: Set<string>;
    try {
      const fresh = await listJoinedGuestsForUser(params.slug, params.organiserPhone);
      if (!fresh.guests) throw new Error('no list');
      blockedNow = new Set(fresh.guests.filter(g => g.is_blocked).map(g => g.mobile));
    } catch {
      showAlert('Error', "Couldn't add. Please check your connection and try again.");
      return false;
    }
    try {
      const res = await addAllowedGuests(params.slug, params.organiserPhone, pw, people.map(p => ({ phone: p.phone, name: p.name })));
      if (res?.error) { showAlert('Error', res.error); return false; }
    } catch {
      showAlert('Error', "Couldn't add. Please check your connection and try again.");
      return false;
    }
    const notUnblocked: PickedGuest[] = [];
    const unblocked: string[] = [];
    for (const p of people.filter(x => blockedNow.has(x.phone))) {
      try {
        const r = await setGuestBlocked(params.slug, p.phone, false, params.organiserPhone, pw);
        if (r?.error) notUnblocked.push(p); else unblocked.push(p.phone);
      } catch { notUnblocked.push(p); }
    }
    if (unblocked.length) setJoinedGuests(prev => prev.map(g => unblocked.includes(g.mobile) ? { ...g, is_blocked: false } : g));
    try { tripLine({ kind: 'button', op: 'contacts-added', n: { numbers: people.length, unblockFailed: notUnblocked.length }, fail: notUnblocked.length > 0 }); } catch { /* never fail */ } // ⏱ TRIP LOG
    await loadAllowedGuests();
    if (notUnblocked.length) {
      showAlert("Couldn't unblock", `Added, but couldn't unblock:\n${notUnblocked.map(p => (p.name ? `${p.name} · ${p.phone}` : p.phone)).join('\n')}\n\nUnblock them in Manage Guests.`);
    }
    return true;
  }

  // ⛔ A CO-ADMIN IS CHOSEN FROM THE PEOPLE WHO HAVE ALREADY JOINED —
  // 2026-10-20, the user's decision. It used to offer contacts or a typed
  // number, which could give full co-admin powers to someone with no
  // `event_users` row: they never appeared in Manage Guests, so they could
  // never be blocked. Picking from joined guests makes "everyone with access
  // is visible and blockable" true by construction. The backend refuses a
  // non-member too, so a stale build cannot get round it.
  async function handleAddCoadmin() {
    // ⚠ Clear the search EVERY time. A leftover term from last time would
    // show an empty list and read as "this is broken".
    setCoadminSearch('');
    setShowCoadminPicker(true);
    await loadJoinedGuests();
  }

  async function confirmAddCoadmin(phone: string, name: string | null) {
    if (phone === params.organiserPhone) {
      showAlert('Not allowed', 'You cannot add yourself as an Admin.');
      return;
    }
    if (coadmins.some(c => c.phone === phone)) {
      showAlert('Already added', `${name ?? phone} is already an Admin.`);
      return;
    }
    // ⛔ ASK FIRST (2026-10-27 decided, wording approved; built 2026-10-30, the
    // user's yes). Picking a name used to make them an Admin on one tap, so a
    // mis-tap created an Admin who can delete guests' photos. No lock: the
    // Organiser can still remove or block them (project-admin-lock).
    showAlert(
      `Make ${name ?? phone} an Admin?`,
      // Wording re-approved 2026-10-30: the user found "manage guests" too
      // vague, so each power is spelled out. Keep in step with the server:
      // an Admin cannot delete the Organiser's or another Admin's photos.
      "An Admin can:\n" +
        (photographersPhotos
          ? ALBUM_EVENT_ADMIN_POWERS
          : "• Delete photos uploaded by guests (not yours or other Admins')\n" +
            "• Block a guest from this event\n" +
            "• See guests' names and phone numbers\n" +
            "• Upload even when the event is view-only\n\n") +
        "You can remove them as an Admin at any time.",
      [
        {
          text: 'Make Admin',
          onPress: async () => {
            const pw = await getOrganiserPassword();
            if (!pw) { setShowCoadminPicker(false); setShowCoadminPanel(false); openOrganiserLoginExpired(router); return; }
            if (!params.organiserPhone) return;
            const result = await addCoadmin(params.slug, params.organiserPhone, pw, phone, name);
            if (result.error) {
              showAlert('Error', result.error);
            } else {
              await loadCoadmins();
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }

  async function handleAddGuest() {
    showAlert(
      'Add Guest',
      'How would you like to add a guest?',
      [
        // The ONLY place contacts permission is asked for (with the priming
        // screen first). Every other screen opens without it and shows
        // names only when it has already been granted.
        { text: 'From contacts', onPress: () => requestAppPermission('contacts', () => loadContactsForPicker('guest'), params.organiserPhone) },
        { text: 'Enter number manually', onPress: () => { setManualInputMode('guest'); setManualPhone(''); setShowManualInput(true); } },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }

  async function confirmAddGuest(phone: string, name?: string) {
    if (phone === params.organiserPhone) {
      showAlert('Already in event', 'You are the Organiser of this event and always have access.');
      return;
    }
    const displayName = name ?? phone;
    const pw = await getOrganiserPassword();
    if (!pw) { openOrganiserLoginExpired(router); return; }
    if (!params.organiserPhone) return;
    // Fetch fresh joined guests to get reliable blocked status
    const freshJoined = await listJoinedGuestsForUser(params.slug, params.organiserPhone);
    const freshJoinedList = freshJoined.guests ?? [];
    const alreadyInList = allowedGuests.some(g => g.phone === phone);
    const blockedEntry = freshJoinedList.find(g => g.mobile === phone && g.is_blocked);
    if (alreadyInList) {
      if (blockedEntry) {
        showAlert('Already in list', `${displayName} is already in the list but is currently blocked. Tap Unblock next to their name.`);
      } else {
        showAlert('Already added', `${displayName} is already in the Allowed Guests list.`);
      }
      return;
    }
    if (blockedEntry) {
      showAlert(
        'Guest is blocked',
        `${displayName} is currently blocked. Adding them will also unblock them.`,
        [
          {
            text: 'Unblock & Add',
            onPress: async () => {
              // 2026-12-05 (side finding + gap fix): check BOTH the add and the
              // unblock, and catch a network failure in either, so nothing is
              // left showing as done when it was not.
              try {
                const [addRes, unblock] = await Promise.all([
                  addAllowedGuests(params.slug, params.organiserPhone!, pw, [{ phone, name }]),
                  setGuestBlocked(params.slug, phone, false, params.organiserPhone!, pw),
                ]);
                if (addRes?.error) { showAlert('Error', addRes.error); }
                else if (unblock?.error) { showAlert('Error', unblock.error); }
                else { setJoinedGuests(prev => prev.map(g => g.mobile === phone ? { ...g, is_blocked: false } : g)); }
              } catch {
                showAlert('Error', "Couldn't update. Please check your connection and try again.");
              }
              await loadAllowedGuests();
            },
          },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }
    const result = await addAllowedGuests(params.slug, params.organiserPhone, pw, [{ phone, name }]);
    if (result.error) {
      showAlert('Error', result.error);
    } else {
      await loadAllowedGuests();
    }
  }

  // ⭐ Remove several (2026-12-17, the user: "tapping the remove button opens a row at
  // the bottom like select from contacts" → "Yes to all"). Remove marks / Undo unmarks.
  function toggleRemoveMark(phone: string, name: string) {
    if (removingGuests) return;
    setRemoveMarks(prev => (prev.some(m => m.phone === phone) ? prev.filter(m => m.phone !== phone) : [{ phone, name }, ...prev]));
  }

  // Bar Cancel / × / Android Back with marks: ask first (as on the contact page).
  function askDiscardRemove(thenClose: boolean) {
    const n = removeMarks.length;
    showAlert('Discard your selection?', `The ${n === 1 ? '1 guest' : `${n} guests`} you marked will not be removed.`, [
      { text: 'Keep selecting', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => { setRemoveMarks([]); if (thenClose) setShowGuestsPanel(false); } },
    ]);
  }

  function closeGuestsPanel() {
    if (removingGuests) return;
    if (removeMarks.length > 0) { askDiscardRemove(true); return; }
    setShowGuestsPanel(false);
  }

  async function removeMarkedGuests() {
    if (removingRef.current || removeMarks.length === 0 || !params.organiserPhone) return;
    removingRef.current = true;
    setRemovingGuests(true);
    try {
      const pw = await getOrganiserPassword();
      if (!pw) { setConfirmingRemove(false); setShowGuestsPanel(false); openOrganiserLoginExpired(router); return; }
      const result = await removeAllowedGuests(params.slug, params.organiserPhone, pw, removeMarks.map(m => m.phone));
      if (result?.error) { setConfirmingRemove(false); showAlert('Error', result.error); return; }
      setRemoveMarks([]);
      setConfirmingRemove(false);
      await loadAllowedGuests();
    } catch {
      setConfirmingRemove(false);
      showAlert('Error', "Couldn't remove. Please check your connection and try again.");
    } finally {
      removingRef.current = false;
      setRemovingGuests(false);
    }
  }

  async function handleRemoveCoadmin(phone: string, name: string | null) {
    showAlert(
      `Remove ${name ?? phone}?`,
      'They will no longer have Admin access to this event.',
      [
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const pw = await getOrganiserPassword();
            if (!pw) { setShowCoadminPicker(false); setShowCoadminPanel(false); openOrganiserLoginExpired(router); return; }
            if (!params.organiserPhone) return;
            const result = await removeCoadmin(params.slug, params.organiserPhone, pw, phone);
            if (result.error) {
              showAlert('Error', result.error);
            } else {
              await loadCoadmins();
            }
          },
        },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }

  // ⚠ Filtered COPIES only. The real lists keep their own lengths, because
  // the layout switches on how many guests there ARE, not how many match a
  // search — filtering to one result must not flip a 300-guest event into the
  // "single guest" layout.
  // A to Z: signed-in name first, then the contact name (lib/personOrder.ts, 2026-12-16).
  const shownCoadmins = sortPeople(coadmins.filter(ca =>
    matchesPersonSearch(coadminListSearch, ca.phone, guestContactMap[ca.phone], ca.appName, ca.name)),
    { signedIn: ca => ca.appName || ca.name, contact: ca => guestContactMap[ca.phone], phone: ca => ca.phone });
  const shownAllowed = sortPeople(allowedGuests.filter(g =>
    matchesPersonSearch(allowedSearch, g.phone, guestContactMap[g.phone], g.appName, (g as { name?: string }).name)),
    { signedIn: g => g.appName, contact: g => guestContactMap[g.phone], phone: g => g.phone });
  const blockedNotAllowed = joinedGuests.filter(jg =>
    jg.is_blocked && jg.mobile !== params.organiserPhone && !allowedGuests.some(ag => ag.phone === jg.mobile));
  const shownBlockedNotAllowed = sortPeople(blockedNotAllowed.filter(jg =>
    matchesPersonSearch(allowedSearch, jg.mobile, guestContactMap[jg.mobile], jg.name)),
    { signedIn: jg => jg.name, contact: jg => guestContactMap[jg.mobile], phone: jg => jg.mobile });

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {settingsOpen ? (
        <>
        <View style={styles.pageHeader}>
          <TouchableOpacity onPress={() => { setSettingsOpen(false); setOpenInfo(null); }}>
            <BackArrow style={styles.back} />
          </TouchableOpacity>
          <Text style={styles.pageTitle}>Event Settings</Text>
        </View>
        {/* 2026-12-05 (the user: "Yes"): more room under the name here only. */}
        <Text style={[styles.eventName, { marginBottom: 24 }]}>{params.name}</Text>
        {/* ⭐ Photographer's photos (2026-11-11, the user): chosen when the event
            was created, shown here locked (never changed). In such an event,
            "Show all photos to everyone" sits under it like Allowed Guests
            under Invite only, and can be turned on and off at any time. */}
        {/* Named "Album event" (2026-11-11, the user); the bullets come from
            constants/albumEvent.ts so they match the New event screen. */}
        {/* Closed by default — only the name; tapping the name opens the
            bullets (normal event: the one line). The user, 2026-11-11: "It should
            show nothing - it should only expand when I press the name". */}
        <SwitchRow
          label={ALBUM_EVENT_NAME}
          // 2026-12-16 (the user: "Yes to all"): a normal event shows the same
          // bullets too, ending "This event was created without it…".
          infoNode={<BulletLines lines={photographersPhotos ? ALBUM_EVENT_BULLETS_SETTINGS : ALBUM_EVENT_BULLETS_NOT_CHOSEN} />}
          infoOpen={openInfo === 'album'} onInfoPress={() => toggleInfo('album')}
          value={photographersPhotos}
          disabled
          footer={photographersPhotos ? (
            <CardFooterSwitch
              label="Show all photos to everyone"
              info={showAllPhotos ? SETTING_FLIP.allOff : SETTING_FLIP.allOn}
              infoOpen={openInfo === 'all'} onInfoPress={() => toggleInfo('all')}
              value={showAllPhotos}
              busy={settingsUpdating}
              onValueChange={handleToggleShowAll}
            />
          ) : undefined}
        />
        {/* ⭐ The four switches use the shared SwitchRow (components/
            SettingsRows.tsx, 2026-11-10) — same card + Home's row font. */}
        {/* Photographer's photos event (2026-11-11, the user's "Yes"): guests
            cannot upload or delete there, so this switch and View only stay in
            place, greyed, with the reason (RULES D53). */}
        {/* Greyed in a Complete event photos event; the name can still be
            tapped to read why (the switch itself is disabled). */}
        <View style={photographersPhotos ? { opacity: 0.4 } : undefined}>
        <SwitchRow
          label="Allow guests to delete photos"
          info={photographersPhotos ? ALBUM_EVENT_NOT_USED : viewOnly ? SETTING_FLIP.deleteViewOnly : allowGuestDelete ? SETTING_FLIP.deleteOff : SETTING_FLIP.deleteOn}
          infoOpen={openInfo === 'delete'} onInfoPress={() => toggleInfo('delete')}
          busy={settingsUpdating}
          value={viewOnly || photographersPhotos ? false : allowGuestDelete}
          onValueChange={viewOnly || photographersPhotos ? undefined : handleToggleGuestDelete}
          disabled={viewOnly || photographersPhotos}
        />
        </View>
        <SwitchRow
          label="Invite only event"
          info={isClosed ? SETTING_FLIP.inviteOff : SETTING_FLIP.inviteOn}
          infoOpen={openInfo === 'invite'} onInfoPress={() => toggleInfo('invite')}
          busy={settingsUpdating}
          value={isClosed}
          onValueChange={handleToggleInviteOnly}
          // 2026-11-07 (the user): a full-width row under a divider —
          // "Allowed Guests (n)" in gold, (0) when empty, and a gold ›.
          footer={isClosed ? (
            <CardFooterRow label={`Allowed Guests (${allowedGuests.length})`} onPress={() => { loadAllowedGuests(); setShowGuestsPanel(true); }} />
          ) : undefined}
        />
        {/* ⚠ The View only status line used to be STATIC — it read "Guests can
            only view and download photos" even when the setting was OFF.
            Fixed 2026-10-20. */}
        <View style={photographersPhotos ? { opacity: 0.4 } : undefined}>
        <SwitchRow
          label="View only event"
          info={photographersPhotos ? ALBUM_EVENT_NOT_USED : viewOnly ? SETTING_FLIP.viewOff : SETTING_FLIP.viewOn}
          infoOpen={openInfo === 'view'} onInfoPress={() => toggleInfo('view')}
          busy={settingsUpdating}
          value={photographersPhotos ? false : viewOnly}
          onValueChange={photographersPhotos ? undefined : handleToggleViewOnly}
          disabled={photographersPhotos}
        />
        </View>
        <SwitchRow
          label="Find My Photos"
          info={findMyPhotos ? SETTING_FLIP.fmpOff : SETTING_FLIP.fmpOn}
          infoOpen={openInfo === 'fmp'} onInfoPress={() => toggleInfo('fmp')}
          extra={findMyPhotos && fmpStatus && fmpStatus.total > 0 ? (
            <>
              {fmpStatus.waiting > 0 && (
                <Text style={rowStyles.extraLine}>{`Preparing: ${formatCount(fmpStatus.ready)} of ${formatCount(fmpStatus.total)} ${fmpStatus.total === 1 ? 'photo' : 'photos'} ready`}</Text>
              )}
              {fmpStatus.waiting === 0 && fmpStatus.failed === 0 && (
                <Text style={rowStyles.extraLine}>All photos ready</Text>
              )}
              {fmpStatus.failed > 0 && (
                <Text style={rowStyles.extraLine}>{fmpStatus.failed === 1
                  ? '1 photo could not be prepared and won\'t appear in searches'
                  : `${formatCount(fmpStatus.failed)} photos could not be prepared and won't appear in searches`}</Text>
              )}
            </>
          ) : undefined}
          busy={settingsUpdating}
          value={findMyPhotos}
          onValueChange={handleToggleFindMyPhotos}
        />

        </>
        ) : (
        <>
        <View style={styles.pageHeader}>
          <TouchableOpacity onPress={() => router.back()}>
            <BackArrow style={styles.back} />
          </TouchableOpacity>
          <Text style={styles.pageTitle}>Manage Event</Text>
        </View>

        <Text style={styles.eventName}>{params.name}</Text>
        <Text style={[styles.eventSub, { marginBottom: 4 }]}>Created: {formatDate(params.created_at)} · Expires: {eventEndText(params.expires_at)}</Text>
        <Text style={styles.eventSub}>
          {params.photo_count} {Number(params.photo_count) === 1 ? 'photo' : 'photos'} · {formatStorage(parseInt(params.total_size_bytes ?? '0', 10))} · Event Code: <Text style={styles.codeHighlight}>{params.join_code}</Text>
        </Text>

        <Text style={styles.sectionLabel}>SHARE</Text>
        <View style={styles.row}>
          <TouchableOpacity style={styles.btn} onPress={copyCode}>
            <Text style={styles.btnText}>Event Code</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.btn}
            onPress={() => router.push({
              pathname: '/(master)/event-qr',
              params: { name: params.name, join_code: params.join_code },
            })}
          >
            <Text style={styles.btnText}>Show QR</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.sectionLabel}>ACTIONS</Text>
        <View style={styles.row}>
          <TouchableOpacity style={styles.btn} onPress={handleExtend}>
            <Text style={styles.btnText}>Extend expiry</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.btn, { borderColor: Colors.accent }]} // ⚠ `loadJoinedGuests` is needed for the BLOCKED badge on each row:
            // blocking lives in `event_users`, which the co-admin list does
            // not carry. Without it the panel renders before the status is
            // known and no badge appears.
            // Opens WITHOUT contacts permission: contacts only add names here.
            // Contacts are asked for only at "From contacts" (handleAddGuest).
            onPress={() => { loadCoadmins(); loadJoinedGuests(); setShowCoadminPanel(true); }}>
            <Text style={[styles.btnText, { color: Colors.accent }]}>+ Admins</Text>
          </TouchableOpacity>
        </View>

        <NavRow label="Event Settings" style={{ marginTop: 16 }} onPress={() => { setOpenInfo(null); setSettingsOpen(true); }} />
        {/* ONE Manage Guests for the whole app (2026-10-23): the same screen
            the Event screen's ⚙️ menu opens. (Until 2026-11-06 it was the only
            item in a ⚙️ gear menu at the top right.) */}
        <NavRow label="Manage Guests" onPress={() => {
          router.push({ pathname: '/manage-guests', params: { slug: params.slug, adminPhone: params.organiserPhone ?? '', viewerRole: 'organiser', userMobile: params.organiserPhone ?? '', eventName: params.name ?? '' } });
        }} />
        <NavRow label={reportedCount === null ? 'Reported Photos' : `Reported Photos (${reportedCount})`} onPress={() => {
          router.push({ pathname: '/reported-photos', params: { slug: params.slug } });
        }} />

        <View style={styles.divider} />

        <View style={styles.bottomBtnRow}>
        <TouchableOpacity style={styles.deleteBtn} onPress={handleDelete}>
          <Text style={styles.deleteBtnText}>Delete Event</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.openBtn}
          onPress={() => {
            // ⭐ 2026-12-10 overnight check (the user: "Yes"): opens AT ONCE — it used to wait
            // up to 15 s for the server, with no spinner, and a second tap opened the event
            // twice. A second tap within 1.5 s now does nothing.
            if (openingEventRef.current) return;
            openingEventRef.current = true;
            setTimeout(() => { openingEventRef.current = false; }, 1500);
            // The preparation the My Events card's "Open Event →" did (removed 2026-12-10)
            // now runs quietly in the background: the event saved to this phone's event
            // list with the owner read fresh. Nothing waits for it.
            void (async () => {
              try {
                const fresh = await joinEvent(params.join_code, params.organiserPhone || undefined);
                if (!fresh.error && fresh.event?.owner_phone) {
                  await saveJoinedEvent({
                    slug: params.slug,
                    name: params.name,
                    expiresAt: params.expires_at,
                    joinCode: params.join_code,
                    createdAt: params.created_at,
                    allowGuestDelete,
                    isOrganiser: true,
                    ownerPhone: fresh.event.owner_phone,
                  });
                }
              } catch {}
            })();
            router.push({
              pathname: '/event',
              params: {
                slug: params.slug,
                name: params.name,
                expiresAt: params.expires_at,
                createdAt: params.created_at,
                isAdmin: 'true',
                adminPhone: params.organiserPhone ?? '',
                allowGuestDelete: allowGuestDelete ? 'true' : 'false',
                viewOnly: viewOnly ? 'true' : 'false',
                role: 'organiser',
                joinCode: params.join_code,
                ownerPhone: params.organiserPhone ?? '',
              },
            });
          }}
        >
          <Text style={styles.openBtnText}>Open Event</Text>
        </TouchableOpacity>
        </View>
        </>
        )}
      </ScrollView>

      {deleteLoading && (
        <Modal transparent animationType="fade">
          <View style={styles.deletingOverlay}>
            <ActivityIndicator size="large" color={Colors.accent} />
            <Text style={styles.deletingText}>Deleting event...</Text>
          </View>
        </Modal>
      )}

      {/* Turning Invite only OFF with people marked Removed (2026-11-06):
          list them, each with a Block button, before the event opens. Mounted
          only while open, like the panels below. */}
      {inviteOffList && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setInviteOffList(null)}>
          <View style={styles.deletingOverlay}>
            <View style={styles.deleteModal}>
              <Text style={styles.deleteModalTitle}>Turn off Invite only?</Text>
              <Text style={styles.deleteModalWarning}>
                {inviteOffList.length > 0
                  ? 'These people were removed from Allowed Guests and will be able to get in again:'
                  : 'Anyone with the event code will be able to join. Your Allowed Guests list is kept.'}
              </Text>
              <ScrollView style={{ maxHeight: 260 }}>
                {inviteOffList.map(p => (
                  <View key={p.mobile} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
                    <View style={{ flex: 1, marginRight: 12 }}>
                      <Text style={{ color: Colors.white, fontSize: 14, fontWeight: '600' }}>{p.name}</Text>
                      <Text style={{ color: Colors.textMuted, fontSize: 12 }}>+91 {p.mobile}</Text>
                    </View>
                    {blockingPhone === p.mobile
                      ? <ActivityIndicator color={Colors.accent} />
                      : <TouchableOpacity style={styles.removeBtn} disabled={!!blockingPhone} onPress={() => blockFromInviteOffList(p.mobile)}>
                          <Text style={styles.removeBtnText}>Block</Text>
                        </TouchableOpacity>}
                  </View>
                ))}
              </ScrollView>
              {inviteOffList.length > 0 && (
                <Text style={[styles.deleteModalWarning, { marginTop: 8 }]}>Block anyone you want to keep out.</Text>
              )}
              <View style={styles.deleteModalButtons}>
                <TouchableOpacity style={styles.deleteModalCancel} onPress={() => setInviteOffList(null)}>
                  <Text style={styles.deleteModalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.deleteModalConfirm} disabled={!!blockingPhone} onPress={confirmInviteOff}>
                  <Text style={styles.deleteModalConfirmText}>Turn off</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* Delete Step 1: Password */}
      <Modal visible={deleteStep === 'password'} transparent animationType="fade" onRequestClose={() => setDeleteStep(null)}>
        <View style={styles.deletingOverlay}>
          <View style={styles.deleteModal}>
            <Text style={styles.deleteModalTitle}>Verify your password</Text>
            <Text style={styles.deleteModalWarning}>
              This action <Text style={{ color: '#E53935', fontWeight: '700' }}>cannot be undone</Text>. All photos in this event will be permanently deleted.
            </Text>
            <TextInput
              placeholder="Enter your password"
              placeholderTextColor="#555"
              secureTextEntry
              value={deletePassword}
              onChangeText={setDeletePassword}
              autoCapitalize="none"
              style={styles.deletePasswordInput}
            />
            {deletePasswordError && <Text style={styles.deletePasswordError}>{deletePasswordError}</Text>}
            <View style={styles.deleteModalButtons}>
              <TouchableOpacity style={styles.deleteModalCancel} onPress={() => setDeleteStep(null)}>
                <Text style={styles.deleteModalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.deleteModalConfirm, (!deletePassword.trim() || deletePasswordLoading) && { opacity: 0.5 }]}
                onPress={handleDeletePasswordSubmit}
                disabled={!deletePassword.trim() || deletePasswordLoading}
              >
                <Text style={styles.deleteModalConfirmText}>{deletePasswordLoading ? 'Verifying…' : 'Continue'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Delete Step 2: Final Confirm */}
      <Modal visible={deleteStep === 'confirm'} transparent animationType="fade" onRequestClose={() => setDeleteStep(null)}>
        <View style={styles.deletingOverlay}>
          <View style={styles.deleteModal}>
            <Text style={[styles.deleteModalTitle, { color: '#E53935' }]}>Delete "{params.name}"?</Text>
            <Text style={styles.deleteModalWarning}>
              You are about to permanently delete this event and all its photos. There is no way to recover them.
            </Text>
            <View style={styles.deleteModalButtons}>
              <TouchableOpacity style={styles.deleteModalCancel} onPress={() => setDeleteStep(null)}>
                <Text style={styles.deleteModalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.deleteModalConfirm} onPress={handleDeleteConfirm}>
                <Text style={styles.deleteModalConfirmText}>Yes, Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Co-Admin Panel */}
      {/* ⛔ MOUNTED ONLY WHILE OPEN — `{flag && <Modal visible>}`, NOT
          `<Modal visible={flag}>`. This is not a style preference.
          Until 2026-10-21 this panel was always mounted, and it was the ONLY
          panel in the file that kept a HIDDEN MODAL MOUNTED INSIDE ANOTHER
          MODAL'S TREE (the Add Co-Admin picker below). Its search box then
          rendered its placeholder stretched across the full width and
          clipped — "S e a r c h   b y   n a m e   o r   n u" — while the
          identical SearchBox rendered correctly everywhere else.
          ⭐ THE EVIDENCE, because the cause is not guessable from one screen:
            · Manage Guests  — always mounted, NO nested modal  → fine
            · Allowed Guests — conditionally mounted, 2 nested  → fine
            · Co-Admins      — always mounted, nested modal     → BROKEN
          Only the combination breaks, so neither nesting alone nor
          always-mounting alone is the cause.
          ⭐ Allowed Guests has had this exact shape since `7cd6d5c`
          (13 July), in a commit titled "...contact picker safe area fix" —
          the same family of iOS problem as
          [[feedback-ios-modal-safe-area]]: a Modal makes a new root view on
          iOS and context does not propagate into it cleanly.
          ⚠ THE NESTING ITSELF MUST STAY. React Native will not present a
          Modal over an already-open SIBLING modal; that was the 2026-10-20
          bug ("nothing happens until I close the Co-admins panel"). This
          changes WHEN the modal exists, never WHERE it sits. */}
      {showCoadminPanel && (
      <Modal visible animationType="slide" onRequestClose={() => setShowCoadminPanel(false)}>
        <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <View style={styles.panelHeader}>
            <Text style={styles.panelTitle}>Admins{coadmins.length > 0 ? ` (${coadmins.length})` : ''}</Text>
            <TouchableOpacity onPress={() => setShowCoadminPanel(false)}>
              <Text style={styles.panelClose}>×</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.panelDesc}>{photographersPhotos ? ALBUM_EVENT_ADMIN_PANEL_LINE : 'Admins can delete photos uploaded by guests, but not photos by you or other Admins. They join using the event code, just like other guests.'}</Text>
          <SearchBox value={coadminListSearch} onChangeText={setCoadminListSearch} />
          <ScrollView contentContainerStyle={styles.panelScroll}>
            {coadminsLoading ? (
              <ActivityIndicator color={Colors.accent} style={{ marginVertical: 20 }} />
            ) : coadminsFailed && coadmins.length === 0 ? (
              <TouchableOpacity onPress={() => { void loadCoadmins(); }}>
                <Text style={styles.emptyText}>Couldn't load. Please check your connection. <Text style={{ color: Colors.accent }}>Try again</Text></Text>
              </TouchableOpacity>
            ) : coadmins.length === 0 ? (
              <Text style={styles.emptyText}>No Admins added yet.</Text>
            ) : shownCoadmins.length === 0 ? (
              <Text style={styles.emptyText}>No one matches that search.</Text>
            ) : (
              shownCoadmins.map(ca => {
                const contactName = guestContactMap[ca.phone] ?? null;
                // Signed-in name first, as in Manage Guests (the user, 2026-10-31).
                const signedInName = ca.appName || ca.name; // signed-in name only; PersonLines shows "Not signed in yet" when none (2026-12-16)
                const joined = joinedGuests.find(g => g.mobile === ca.phone);
                // ⛔ BLOCKED STATUS COMES FROM `joinedGuests`, NOT FROM THE
                // CO-ADMIN LIST. `event_coadmins` has no `is_blocked` column —
                // blocking lives in `event_users` — so this panel could not tell
                // an active co-admin from a blocked one, and showed a plain row
                // with a Remove button either way. The user spotted it on device
                // (2026-10-21) while a blocked co-admin was on screen.
                // ⚠ Cross-referencing here keeps it an APP-ONLY fix: no backend
                // change, so no deploy had to be coordinated with this OTA.
                // ⚠ It needs `loadJoinedGuests()` to have run — it is now called
                // when this panel opens, beside `loadCoadmins()`.
                // ⚠ Absent from `joinedGuests` means UNKNOWN, so no badge: an old
                // co-admin promoted before joining was required has no
                // `event_users` row at all. Failing to "not blocked" is right —
                // a false BLOCKED would be worse than a missing one.
                const blocked = joinedGuests.some(g => g.mobile === ca.phone && g.is_blocked);
                return (
                  <View key={ca.phone} style={styles.coadminRow}>
                    <View style={styles.coadminInfo}>
                      {/* Same three lines as Manage Guests: the badge follows
                          the NUMBER. Photo count only when known. */}
                      <PersonLines name={signedInName} contactName={contactName} phone={ca.phone} photoCount={joined?.photo_count ?? null} blocked={blocked} />
                    </View>
                    <TouchableOpacity style={styles.removeBtn} onPress={() => handleRemoveCoadmin(ca.phone, ca.name)}>
                      <Text style={styles.removeBtnText}>Remove</Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
            <TouchableOpacity
              style={[styles.btn, { marginTop: 12, borderColor: Colors.accent, opacity: addingCoadmin ? 0.5 : 1 }]}
              onPress={handleAddCoadmin}
              disabled={addingCoadmin}
            >
              {addingCoadmin
                ? <ActivityIndicator color={Colors.accent} />
                : <Text style={[styles.btnText, { color: Colors.accent }]}>Add Admin</Text>
              }
            </TouchableOpacity>
          </ScrollView>
          {/* Manual Input — inside co-admin panel so it renders on top */}
          {/* ⛔ TWO MODALS WERE REMOVED HERE on 2026-10-20: the co-admin
              "Enter number manually" dialog and the co-admin contact picker.
              Both became unreachable when Add Co-Admin started choosing from
              the people who have JOINED — nothing set their mode to 'coadmin'
              any more, so neither could ever render. Verified by grep: zero
              call sites. The GUEST versions of both are alive and well in the
              Allowed Guests panel; only the co-admin twins went. */}

          {/* Co-Admin picker — only people who have actually joined.
              ⛔ IT MUST LIVE INSIDE THIS PANEL'S OWN MODAL, NOT BESIDE IT.
              React Native will not present a Modal over an already-open
              SIBLING Modal: it mounts underneath and appears only once the
              first is dismissed. Shipped that way on 2026-10-20 and the
              user found it immediately — "nothing happens until I close the
              Co-admins panel". The two modals above are nested for the same
              reason; the convention was already here. ⚠ No typecheck, hook
              check or string audit can see this. */}
          {/* ⚠ Conditionally mounted for the same reason as the panel above:
              a hidden Modal left mounted inside another Modal's tree is what
              broke the panel's search box. Still NESTED, which is what keeps
              it presenting over the panel rather than underneath it. */}
          {showCoadminPicker && (
          <Modal visible animationType="slide" onRequestClose={() => setShowCoadminPicker(false)}>
            <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
              <View style={styles.panelHeader}>
                <Text style={styles.panelTitle}>Add Admin</Text>
                <TouchableOpacity onPress={() => setShowCoadminPicker(false)}>
                  <Text style={styles.panelClose}>×</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.panelDesc}>Choose someone who has already joined this event. An Admin can manage photos, so they must be in the event first.</Text>
          {/* ⭐ SEARCH IS NOT OPTIONAL AT SCALE. With one test guest a plain
                  list looks fine; at a 300-guest wedding an organiser would scroll
                  300 names to find one person — and the contact picker this
                  replaced already had search. It searches ONLY the people who have
                  joined this event. */}
              <SearchBox value={coadminSearch} onChangeText={setCoadminSearch} />
              <ScrollView contentContainerStyle={styles.panelScroll}>
                {joinedGuestsLoading ? (
                  <ActivityIndicator color={Colors.accent} style={{ marginTop: 24 }} />
                ) : (() => {
                  // ⛔ EVERYONE WHO JOINED IS LISTED, MINUS THE ORGANISER.
                  // Status is SHOWN with a badge, never filtered out — see the
                  // rows below. Until 2026-10-21 this also dropped co-admins
                  // (`role === 'user'`) and blocked guests, and that was wrong
                  // in two ways the user found on device:
                  //   1. Searching an existing co-admin by name said "No one
                  //      matches that search" — which reads as "they are not in
                  //      this event" about someone who is, and is already a
                  //      co-admin. At 300 guests the organiser SEARCHES rather
                  //      than scrolls, so that lie is all they ever see.
                  //   2. Add the only joined guest as a co-admin and the list
                  //      emptied, firing "Guests need to join the event" at an
                  //      organiser whose guest HAD joined. Blocked guests did
                  //      the same.
                  // ⭐ Listing everyone does not just fix the message, it makes
                  // the whole class impossible: if nobody is hidden, the ONLY
                  // way this list can be empty is that nobody joined — so the
                  // empty state below is true again, always, and no third
                  // message is ever needed.
                  const eligible = joinedGuests.filter(g => g.mobile !== params.organiserPhone);
                  const q = coadminSearch.trim().toLowerCase();
                  // Matches anything shown in the row: the name they registered
                  // with, the name in YOUR contacts, and the number. Typing what
                  // you can see on screen must find it.
                  const shown = sortPeople(q
                    ? eligible.filter(g =>
                        (g.name ?? '').toLowerCase().includes(q)
                        || (guestContactMap[g.mobile] ?? '').toLowerCase().includes(q)
                        || g.mobile.includes(q))
                    : eligible, { signedIn: g => g.name, contact: g => guestContactMap[g.mobile], phone: g => g.mobile });
                  // ⭐ Now unambiguous: nothing is filtered, so an empty list
                  // can ONLY mean nobody has joined. This sentence was false
                  // twice before (see above).
                  if (eligible.length === 0) {
                    return <Text style={styles.panelEmpty}>Nobody is available. Guests need to join the event before they can be made an Admin.</Text>;
                  }
              // ⛔ A SECOND, DIFFERENT EMPTY STATE. Without it, searching a name
                  // that is not there would say "guests need to join" — which is
                  // FALSE, since they have joined, and sends the organiser to fix
                  // the wrong thing.
                  if (shown.length === 0) {
                    return <Text style={styles.panelEmpty}>No one matches that search.</Text>;
                  }
                  return shown.map(g => {
                    // Only a plain, unblocked guest can be promoted. Everyone
                    // else stays visible and carries the badge that says why.
                    const pickable = g.role === 'user' && !g.is_blocked;
                    return (
                    <TouchableOpacity
                      key={g.mobile}
                      // Same card as Manage Guests (the user, 2026-10-31: "Why
                      // is this different????") — it used to borrow the phone-
                      // contacts picker's look (bigger, yellow, no card).
                      style={styles.coadminRow}
                      disabled={!pickable}
                      // ⚠ No press highlight on a row that does nothing, and no
                      // alert on tap either: the badge already says why, and a
                      // popup repeating it is noise.
                      activeOpacity={pickable ? 0.2 : 1}
                      onPress={() => { setShowCoadminPicker(false); confirmAddCoadmin(g.mobile, g.name); }}
                    >
                      <>
                        {/* ⭐ THE SAME THREE LINES AS MANAGE GUESTS, IN THE SAME
                            ORDER, DIMMED THE SAME WAY, WITH "· BLOCKED" IN THE
                            SAME PLACE — after the NUMBER on the third line, not
                            off to the right. The two screens sit next to each
                            other and must not describe the same person
                            differently. The user compared them side by side on
                            device (2026-10-21) and the badge was in the wrong
                            place here.
                            ⚠ DIMMING MEANS EXACTLY ONE THING: BLOCKED. It briefly
                            meant "cannot be picked" here, so a co-admin looked
                            dimmed too — which reads as "blocked" on the screen
                            next door. A co-admin now renders at full strength and
                            the badge alone says why the row does nothing. */}
                        <View style={styles.coadminInfo}>
                          <PersonLines
                            name={g.name}
                            contactName={guestContactMap[g.mobile] ?? null}
                            phone={g.mobile}
                            photoCount={g.photo_count ?? 0}
                            blocked={g.is_blocked}
                          />
                        </View>
                        {/* ⭐ A blocked co-admin shows BOTH markers — the badge here
                            and "· BLOCKED" on the number line — because either one
                            alone hides half the reason they cannot be picked.
                            Blocking a co-admin became possible in 5823500. */}
                        {g.role === 'coadmin' && <Text style={styles.coadminBadge}>Admin</Text>}
                      </>
                    </TouchableOpacity>
                    );
                  });
                })()}
              </ScrollView>
              {alertOverlay}
            </View>
          </Modal>
          )}

          {alertOverlay}
        </View>
      </Modal>
      )}

      {/* Allowed Guests Panel */}
      {showGuestsPanel && (
        <Modal
          visible
          animationType="slide"
          onRequestClose={() => {
            // Android Back: a pop-up on top keeps it; then the Remove confirmation; then the Discard question.
            if (isAlertVisible) { backAlert(); return; }
            if (confirmingRemove) { if (!removingGuests) setConfirmingRemove(false); return; }
            closeGuestsPanel();
          }}
        >
          <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
            <View style={styles.panelHeader}>
              <Text style={styles.panelTitle}>Allowed Guests{allowedGuests.length > 0 ? ` (${allowedGuests.length})` : ''}</Text>
              <TouchableOpacity onPress={closeGuestsPanel}>
                <Text style={styles.panelClose}>×</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.panelDesc}>Only guests on this list can join the event. Add guests by their phone number and they'll be able to enter the event code and join.</Text>
            <SearchBox value={allowedSearch} onChangeText={setAllowedSearch} wrapStyle={styles.searchWrapNoLine} />
            {/* 2026-12-16 (the user: "Yes to all"): "Add Guest" (no "+") under the search
                box, always in view — it used to be at the very bottom of the list.
                2026-12-17: right under the box; the dividing line now sits under Add Guest. */}
            <View style={styles.addGuestBar}>
              <TouchableOpacity
                style={[styles.btn, { flex: 0, borderColor: Colors.accent, opacity: addingGuest ? 0.5 : 1 }]}
                onPress={handleAddGuest}
                disabled={addingGuest}
              >
                {addingGuest
                  ? <ActivityIndicator color={Colors.accent} />
                  : <Text style={[styles.btnText, { color: Colors.accent }]}>Add Guest</Text>
                }
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.panelScroll}>
              {allowedGuestsLoading ? (
                <ActivityIndicator color={Colors.accent} style={{ marginVertical: 20 }} />
              ) : (
                <>
                  {/* Organiser always pinned first, no Remove button. Same
                      three lines as Manage Guests (the user, 2026-10-31). */}
                  <View style={styles.coadminRow}>
                    <View style={styles.coadminInfo}>
                      <PersonLines
                        name={organiserDisplayName}
                        contactName={guestContactMap[params.organiserPhone ?? ''] ?? null}
                        phone={params.organiserPhone ?? ''}
                        photoCount={joinedGuests.find(g => g.mobile === params.organiserPhone)?.photo_count ?? 0}
                      />
                    </View>
                  </View>
                  {allowedGuestsFailed && allowedGuests.length === 0
                    ? <TouchableOpacity onPress={() => { void loadAllowedGuests(); }}>
                        <Text style={[styles.emptyText, { marginTop: 12 }]}>Couldn't load. Please check your connection. <Text style={{ color: Colors.accent }}>Try again</Text></Text>
                      </TouchableOpacity>
                    : allowedGuests.length === 0
                    ? <Text style={[styles.emptyText, { marginTop: 12 }]}>No guests added yet. Add guests to let them in.</Text>
                    : shownAllowed.length === 0 && shownBlockedNotAllowed.length === 0
                    ? <Text style={[styles.emptyText, { marginTop: 12 }]}>No one matches that search.</Text>
                    : shownAllowed.map(g => {
                        const contactName = guestContactMap[g.phone] ?? null;
                        // Signed-in name first, as in Manage Guests (the user,
                        // 2026-10-31). Someone who has not signed in yet has no
                        // signed-in name: PersonLines shows "Not signed in yet"
                        // (2026-12-16, the user: "Yes to all" — it used to fall back
                        // to the name added with, the same as line 2).
                        const signedInName = g.appName;
                        const marked = removeMarks.some(m => m.phone === g.phone);
                        return (
                          <View key={g.phone} style={styles.coadminRow}>
                            <View style={[styles.coadminInfo, marked && styles.markedRow]}>
                              <PersonLines name={signedInName} contactName={contactName} phone={g.phone} photoCount={g.photo_count ?? 0} />
                            </View>
                            {/* Remove marks the person; Undo unmarks (2026-12-17). */}
                            <TouchableOpacity
                              style={marked ? styles.undoBtn : styles.removeBtn}
                              onPress={() => toggleRemoveMark(g.phone, signedInName || contactName || 'Not signed in yet')}
                            >
                              <Text style={marked ? styles.undoBtnText : styles.removeBtnText}>{marked ? 'Undo' : 'Remove'}</Text>
                            </TouchableOpacity>
                          </View>
                        );
                      })
                  }
                  {/* Blocked guests not in allowed list */}
                  {shownBlockedNotAllowed
                    .map(jg => {
                      const contactName = guestContactMap[jg.mobile] ?? null;
                      return (
                        <View key={jg.mobile} style={styles.coadminRow}>
                          <View style={styles.coadminInfo}>
                            <PersonLines name={jg.name} contactName={contactName} phone={jg.mobile} photoCount={jg.photo_count ?? 0} blocked />
                          </View>
                          <TouchableOpacity
                            style={[styles.removeBtn, { backgroundColor: 'rgba(34,197,94,0.15)', borderColor: 'rgba(34,197,94,0.5)' }]}
                            onPress={async () => {
                              const pw = await getOrganiserPassword();
                              if (!pw) { setShowGuestsPanel(false); openOrganiserLoginExpired(router); return; }
                              if (!params.organiserPhone) return;
                              showAlert(
                                'Unblock & Add?',
                                `${contactName || jg.name || jg.mobile} is currently blocked. Adding them will also unblock them.`,
                                [
                                  {
                                    text: 'Unblock & Add',
                                    onPress: async () => {
                                      // 2026-12-05 (side finding + gap fix): check BOTH results and catch a network failure.
                                      try {
                                        const [addRes, unblock] = await Promise.all([
                                          addAllowedGuests(params.slug, params.organiserPhone!, pw, [{ phone: jg.mobile, name: jg.name ?? undefined }]),
                                          setGuestBlocked(params.slug, jg.mobile, false, params.organiserPhone!, pw),
                                        ]);
                                        if (addRes?.error) { showAlert('Error', addRes.error); }
                                        else if (unblock?.error) { showAlert('Error', unblock.error); }
                                        else { setJoinedGuests(prev => prev.map(g => g.mobile === jg.mobile ? { ...g, is_blocked: false } : g)); }
                                      } catch {
                                        showAlert('Error', "Couldn't update. Please check your connection and try again.");
                                      }
                                      await loadAllowedGuests();
                                    },
                                  },
                                  { text: 'Cancel', style: 'cancel' },
                                ]
                              );
                            }}
                          >
                            <Text style={[styles.removeBtnText, { color: '#22c55e' }]}>Unblock & Add</Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })
                  }
                </>
              )}
              {removeMarks.length > 0 && <View style={{ height: SELECTION_BAR_SPACE }} />}
            </ScrollView>
            {removeMarks.length > 0 && (
              <SelectionBar
                names={removeMarks.map(m => m.name)}
                actionLabel={`Remove ${removeMarks.length === 1 ? '1 guest' : `${removeMarks.length} guests`}`}
                danger
                onCancel={() => askDiscardRemove(false)}
                onAction={() => setConfirmingRemove(true)}
                bottomInset={insets.bottom}
              />
            )}
            {confirmingRemove && (
              <ConfirmListCard
                title={`Remove ${removeMarks.length === 1 ? '1 guest' : `${removeMarks.length} guests`}?`}
                subtitle="They will no longer be able to access this event."
                people={[...removeMarks].sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' })).map(m => ({ name: m.name, numbers: [{ phone: m.phone }] }))}
                actionLabel={`Remove ${removeMarks.length === 1 ? '1 guest' : `${removeMarks.length} guests`}`}
                busyLabel="Removing..."
                busy={removingGuests}
                danger
                onAction={removeMarkedGuests}
                onCancel={() => setConfirmingRemove(false)}
              />
            )}
            <Modal visible={showManualInput && manualInputMode === 'guest'} animationType="fade" transparent onRequestClose={() => setShowManualInput(false)}>
              <View style={styles.manualOverlay}>
                <View style={styles.manualCard}>
                  <Text style={styles.manualTitle}>Enter phone number</Text>
                  <TextInput
                    style={styles.manualInput}
                    value={manualPhone}
                    onChangeText={setManualPhone}
                    keyboardType="phone-pad"
                    placeholder="e.g. 9876543210"
                    placeholderTextColor="#555"
                    autoFocus
                  />
                  <View style={styles.manualBtns}>
                    <TouchableOpacity style={styles.manualCancel} onPress={() => setShowManualInput(false)}>
                      <Text style={styles.manualCancelText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.manualAdd, !manualPhone.trim() && { opacity: 0.4 }]}
                      disabled={!manualPhone.trim()}
                      onPress={async () => {
                        const clean = normalizeIndianPhone(manualPhone);
                        if (!isIndianMobile(clean)) {
                          showAlert('Invalid number', 'Please enter a valid 10-digit Indian mobile number (starting with 6, 7, 8, or 9).');
                          return;
                        }
                        setShowManualInput(false);
                        let name: string | undefined = contactsList.find(c => c.phones.includes(clean))?.name;
                        if (!name) {
                          try {
                            const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name] });
                            const match = data.find(c => (c.phoneNumbers ?? []).some(pn => normalizeIndianPhone(pn.number ?? '') === clean));
                            if (match?.name) name = match.name;
                          } catch {}
                        }
                        confirmAddGuest(clean, name);
                      }}
                    >
                      <Text style={styles.manualAddText}>Add</Text>
                    </TouchableOpacity>
                  </View>
                </View>
                {alertOverlay}
              </View>
            </Modal>
            {/* Contact Picker — nested inside guest modal so iOS can stack it */}
            {/* 2026-12-16: several people at once (components/ContactMultiPicker.tsx). Mounted
                only while open, so every opening starts with nothing ticked (Point 8). */}
            {showContactPicker && contactPickerMode === 'guest' && (
              <ContactMultiPicker
                contacts={contactsList}
                allowedPhones={new Set(allowedGuests.map(g => g.phone))}
                blockedPhones={new Set(joinedGuests.filter(g => g.is_blocked).map(g => g.mobile))}
                ownPhone={params.organiserPhone ?? ''}
                onClose={() => setShowContactPicker(false)}
                onAdd={addSelectedGuests}
                showAlert={showAlert}
                alertOverlay={alertOverlay}
                alertVisible={isAlertVisible}
                backAlert={backAlert}
              />
            )}
            {alertOverlay}
            {/* "From contacts" asks for permission from INSIDE this panel, so the
                priming screen must be rendered in here too — a modal will not
                present over an open sibling modal. Same pattern as alertOverlay. */}
            {primingOverlay}
          </View>
        </Modal>
      )}

      {alertOverlay}

      {Platform.OS === 'ios' && (
        <Modal transparent animationType="fade" visible={showExtendPicker} onRequestClose={() => setShowExtendPicker(false)}>
          <View style={styles.iosPickerOverlay}>
            <View style={styles.iosPickerCard}>
              <Text style={styles.iosPickerTitle}>Select new expiry date</Text>
              <View style={{ alignItems: 'center' }}>
                <DateTimePicker
                  value={extendPickerDate}
                  mode="date"
                  display="inline"
                  minimumDate={new Date()}
                  maximumDate={pickerFarFuture()}
                  onChange={(_, date) => { if (date) setExtendPickerDate(date); }}
                />
              </View>
              <View style={styles.iosPickerBtns}>
                <TouchableOpacity style={styles.iosPickerCancelBtn} onPress={() => setShowExtendPicker(false)}>
                  <Text style={styles.iosPickerCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.iosPickerConfirmBtn} onPress={confirmExtendIos}>
                  <Text style={styles.iosPickerConfirmText}>Done</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {primingOverlay}

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  scroll: { padding: 20 },
  pageHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16, paddingRight: 4 },
  pageTitle: { fontSize: 18, fontWeight: '500', color: Colors.white },
  back: { fontSize: 24, color: Colors.textMuted },
  eventName: { ...Typography.eventName, color: Colors.white, marginBottom: 4 },
  eventSub: { ...Typography.body, color: '#666', marginBottom: 24 },
  codeHighlight: { color: Colors.accent, fontWeight: '800', letterSpacing: 1 },
  sectionLabel: { ...Typography.inputLabel, color: Colors.accent, marginBottom: 8, marginTop: 4 },
  row: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  btn: { flex: 1, backgroundColor: '#252525', borderWidth: 0.5, borderColor: '#333', borderRadius: 8, padding: 11, alignItems: 'center' },
  btnText: { fontSize: 13, fontWeight: '700', color: '#CCC' },
  emptyText: { fontSize: 13, color: '#555', marginBottom: 10 },
  panelEmpty: { fontSize: 13, color: '#555', lineHeight: 20, paddingHorizontal: 4 },
  manageGuestsInline: { fontSize: 13, fontWeight: '600', color: Colors.accent, marginTop: 6 },
  // The settings rows (switch cards, Allowed Guests row, Event Settings ›,
  // Manage Guests ›) moved into the shared components/SettingsRows.tsx (2026-11-10).
  settingLocked: { fontSize: 11, color: '#555', marginTop: 4, fontStyle: 'italic' },
  coadminRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#1A1A1A', borderRadius: 8, padding: 12, marginBottom: 8,
    borderWidth: 0.5, borderColor: '#2A2A2A',
  },
  coadminInfo: { flex: 1 },
  addGuestBar: { paddingHorizontal: 16, paddingTop: 2, paddingBottom: 12, borderBottomWidth: 0.5, borderBottomColor: '#222' },
  searchWrapNoLine: { paddingHorizontal: 16, paddingVertical: 10 },
  coadminName: { fontSize: 14, fontWeight: '700', color: Colors.white },
  coadminPhone: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
  coadminBadge: { fontSize: 11, fontWeight: '700', color: Colors.accent, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 0.5, borderColor: Colors.accent, overflow: 'hidden' },
  removeBtn: { paddingHorizontal: 10, paddingVertical: 6, backgroundColor: 'rgba(229,57,53,0.1)', borderRadius: 6, borderWidth: 0.5, borderColor: 'rgba(229,57,53,0.4)' },
  removeBtnText: { fontSize: 12, fontWeight: '700', color: '#E53935' },
  undoBtn: { paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#252525', borderRadius: 6, borderWidth: 0.5, borderColor: '#444' },
  undoBtnText: { fontSize: 12, fontWeight: '700', color: '#BBB' },
  markedRow: { opacity: 0.45 },
  addCoadminBtn: { flex: 0, marginTop: 4, borderColor: Colors.accent },
  divider: { height: 0.5, backgroundColor: '#222', marginVertical: 20 },
  bottomBtnRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  openBtn: { flex: 1, backgroundColor: Colors.accent, borderRadius: 12, padding: 16, alignItems: 'center' },
  openBtnText: { ...Typography.buttonText, color: Colors.background },
  // Delete Event (2026-11-10, the user's "Yes for both"): solid red, bold white
  // text — the same look as its Continue button and Delete Account.
  deleteBtn: { flex: 1, backgroundColor: '#E53935', borderRadius: 8, padding: 12, alignItems: 'center', justifyContent: 'center' },
  deleteBtnText: { ...Typography.buttonText, fontWeight: '800', color: '#fff' },
  deletingOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', alignItems: 'center', gap: 16, padding: 24 },
  deletingText: { fontSize: 15, fontWeight: '700', color: Colors.white },
  deleteModal: { width: '100%', backgroundColor: '#1C1C1C', borderRadius: 16, padding: 24, borderWidth: 0.5, borderColor: '#333' },
  deleteModalTitle: { fontSize: 16, fontWeight: '800', color: Colors.white, marginBottom: 8 },
  deleteModalWarning: { fontSize: 13, color: '#888780', lineHeight: 20, marginBottom: 20 },
  deletePasswordInput: { backgroundColor: '#111', borderWidth: 0.5, borderColor: '#333', borderRadius: 10, padding: 14, fontSize: 15, color: Colors.white, marginBottom: 10 },
  deletePasswordError: { fontSize: 13, color: '#E53935', marginBottom: 10 },
  deleteModalButtons: { flexDirection: 'row', gap: 10 },
  deleteModalCancel: { flex: 1, borderWidth: 1.5, borderColor: '#333', borderRadius: 10, padding: 14, alignItems: 'center' },
  deleteModalCancelText: { fontSize: 15, fontWeight: '700', color: '#888780' },
  deleteModalConfirm: { flex: 1, backgroundColor: '#E53935', borderRadius: 10, padding: 14, alignItems: 'center' },
  deleteModalConfirmText: { fontSize: 15, fontWeight: '800', color: '#fff' },
  panelHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 0.5, borderBottomColor: '#222' },
  panelTitle: { fontSize: 18, fontWeight: '700', color: Colors.white },
  panelClose: { fontSize: 28, color: Colors.textMuted, paddingHorizontal: 4 },
  panelDesc: { fontSize: 13, color: Colors.textMuted, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, lineHeight: 19 },
  panelScroll: { padding: 16, gap: 8 },
  pickerBadgeRow: { flexDirection: 'row', alignItems: 'center', paddingRight: 4 },
  pickerBadgeText: { flex: 1 },
  manualOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', paddingHorizontal: 24 },
  manualCard: { backgroundColor: '#1A1A1A', borderRadius: 16, padding: 24, gap: 16 },
  manualTitle: { fontSize: 16, fontWeight: '700', color: Colors.white },
  manualInput: { backgroundColor: '#252525', borderWidth: 0.5, borderColor: '#333', borderRadius: 8, padding: 12, fontSize: 15, color: Colors.white },
  manualBtns: { flexDirection: 'row', gap: 10 },
  manualCancel: { flex: 1, padding: 12, borderRadius: 8, backgroundColor: '#252525', alignItems: 'center' },
  manualCancelText: { fontSize: 14, fontWeight: '700', color: Colors.textMuted },
  manualAdd: { flex: 1, padding: 12, borderRadius: 8, backgroundColor: Colors.accent, alignItems: 'center' },
  manualAddText: { fontSize: 14, fontWeight: '700', color: Colors.background },
  iosPickerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  iosPickerCard: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 20, paddingBottom: 40, paddingHorizontal: 8 },
  iosPickerTitle: { color: '#111', fontSize: 16, fontWeight: '600', textAlign: 'center', marginBottom: 4 },
  iosPickerBtns: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12, paddingHorizontal: 12 },
  iosPickerCancelBtn: { padding: 12, flex: 1, alignItems: 'center' },
  iosPickerCancelText: { color: '#555', fontSize: 15 },
  iosPickerConfirmBtn: { padding: 12, flex: 1, alignItems: 'center', backgroundColor: Colors.accent, borderRadius: 10 },
  iosPickerConfirmText: { color: Colors.background, fontSize: 15, fontWeight: '700' },
  headerGear: { marginLeft: 'auto', padding: 4 },
  headerGearIcon: { fontSize: 20 },
  dropBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  dropdown: { backgroundColor: '#1C1C1C', borderRadius: 12, borderWidth: 0.5, borderColor: '#333', overflow: 'hidden' },
  dropRow: { paddingHorizontal: 16, paddingVertical: 14 },
  dropText: { fontSize: 14, fontWeight: '600', color: Colors.white },
  blockedRow: { opacity: 0.6 },
  blockedText: { color: Colors.textMuted },
  blockedBadge: { fontSize: 10, fontWeight: '800', color: '#E53935', marginTop: 4 },
  unblockBtn: { backgroundColor: 'rgba(100,220,100,0.08)', borderColor: 'rgba(100,220,100,0.3)' },
  unblockBtnText: { color: '#4CAF50' },
  guestErrorBox: { alignItems: 'center', paddingVertical: 24 },
  guestErrorText: { fontSize: 13, color: '#E53935', textAlign: 'center', marginBottom: 12 },
  retryBtn: { borderWidth: 1, borderColor: '#444', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 8 },
  retryBtnText: { fontSize: 13, fontWeight: '600', color: Colors.textMuted },
});
