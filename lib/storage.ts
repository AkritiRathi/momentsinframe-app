import * as SecureStore from 'expo-secure-store';
import * as Application from 'expo-application';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { clearOrganiserSession } from './auth';

const KEYS = {
  FIRST_NAME: 'user_first_name',
  LAST_NAME: 'user_last_name',
  MOBILE: 'user_mobile',
  LAST_EVENT_CODE: 'last_event_code',
  EVENT_USER_ID: 'event_user_id',
  SESSION_TOKEN: 'session_token',
  SESSION_EXPIRES: 'session_expires',
};

// ── Login session token ───────────────────────────────────────────────────────
// Issued by the server when an OTP is verified, and sent with every request so
// the server reads the caller's number from the token instead of trusting the
// number in the request. Expiry is fixed at login and never extended.

export async function saveSessionToken(token: string, expiresAt: string): Promise<void> {
  await SecureStore.setItemAsync(KEYS.SESSION_TOKEN, token);
  await SecureStore.setItemAsync(KEYS.SESSION_EXPIRES, expiresAt);
}

export async function getSessionToken(): Promise<string | null> {
  const token = await SecureStore.getItemAsync(KEYS.SESSION_TOKEN);
  if (!token) return null;
  const expiresAt = await SecureStore.getItemAsync(KEYS.SESSION_EXPIRES);
  if (expiresAt && new Date(expiresAt) < new Date()) {
    await clearSessionToken();
    return null;
  }
  return token;
}

// When this device's login ends (ISO string), or null when there is no login.
// Read by the Home screen's "Your login ends on…" strip (2026-10-30).
export async function getSessionExpiry(): Promise<string | null> {
  const token = await SecureStore.getItemAsync(KEYS.SESSION_TOKEN);
  if (!token) return null;
  return SecureStore.getItemAsync(KEYS.SESSION_EXPIRES);
}

export async function clearSessionToken(): Promise<void> {
  await SecureStore.deleteItemAsync(KEYS.SESSION_TOKEN);
  await SecureStore.deleteItemAsync(KEYS.SESSION_EXPIRES);
}

export type UserProfile = {
  firstName: string;
  lastName: string;
  mobile: string;
};

export async function getDeviceId(): Promise<string> {
  if (Platform.OS === 'android') {
    return Application.getAndroidId() ?? 'unknown-android';
  }
  return (await Application.getIosIdForVendorAsync()) ?? 'unknown-ios';
}

export async function saveEventUserId(id: string): Promise<void> {
  await SecureStore.setItemAsync(KEYS.EVENT_USER_ID, id);
}

export async function getEventUserId(): Promise<string | null> {
  return SecureStore.getItemAsync(KEYS.EVENT_USER_ID);
}

export async function saveUserProfile(profile: UserProfile): Promise<void> {
  await SecureStore.setItemAsync(KEYS.FIRST_NAME, profile.firstName.trim());
  await SecureStore.setItemAsync(KEYS.LAST_NAME, profile.lastName.trim());
  await SecureStore.setItemAsync(KEYS.MOBILE, profile.mobile.trim());
}

export async function getUserProfile(): Promise<UserProfile | null> {
  const [firstName, lastName, mobile] = await Promise.all([
    SecureStore.getItemAsync(KEYS.FIRST_NAME),
    SecureStore.getItemAsync(KEYS.LAST_NAME),
    SecureStore.getItemAsync(KEYS.MOBILE),
  ]);

  if (!firstName || !lastName || !mobile) return null;
  return { firstName, lastName, mobile };
}

export async function saveLastEventCode(code: string): Promise<void> {
  await SecureStore.setItemAsync(KEYS.LAST_EVENT_CODE, code);
}

export async function getLastEventCode(): Promise<string | null> {
  return SecureStore.getItemAsync(KEYS.LAST_EVENT_CODE);
}


export async function clearUserProfile(): Promise<void> {
  // ⭐ 2026-12-15 (overnight #4, the user: "Yes to all"): the LAST OPENED EVENT goes too — the app
  // opens it straight away at start (app/index.tsx), so on a shared phone the next person signed
  // in would land in the previous person's event. FIRST, so a failure below cannot skip it
  // (clearLastEvent never throws). 'Your events' needs nothing here: every sign-out empties
  // AsyncStorage, where that list lives.
  await clearLastEvent();
  await SecureStore.deleteItemAsync(KEYS.FIRST_NAME);
  await SecureStore.deleteItemAsync(KEYS.LAST_NAME);
  await SecureStore.deleteItemAsync(KEYS.MOBILE);
  // Logout and account deletion both come through here — the login token must
  // go with the profile, never outlive it on the device.
  await clearSessionToken();
  // ⛔ And so must the Organiser password (2026-10-23, the user's yes). It used
  // to survive logout for up to 24h, so the next person to log in on this phone
  // inherited the previous Organiser's saved password.
  await clearOrganiserSession();
  // ⛔ And the remembered event code (2026-11-27, the user: "1. Yes, both."
  // — Log out AND Delete Account). It lives in SecureStore, which
  // AsyncStorage.clear() does not touch, so after a Delete Account the next
  // sign-in on this phone found the previous person's event code pre-filled.
  await SecureStore.deleteItemAsync(KEYS.LAST_EVENT_CODE);
}

// ── Last Event ────────────────────────────────────────────────────────────────

export type SavedEventParams = {
  slug: string;
  name: string;
  expiresAt: string;
  createdAt: string;
  isAdmin: string;
};

export async function saveLastEvent(params: SavedEventParams): Promise<void> {
  try {
    await SecureStore.setItemAsync('last_event_params', JSON.stringify(params));
  } catch {}
}

export async function getLastEvent(): Promise<SavedEventParams | null> {
  try {
    const raw = await SecureStore.getItemAsync('last_event_params');
    if (!raw) return null;
    return JSON.parse(raw) as SavedEventParams;
  } catch { return null; }
}

export async function clearLastEvent(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync('last_event_params');
  } catch {}
}

// ── Joined Events List ────────────────────────────────────────────────────────

export type JoinedEventEntry = {
  slug: string;
  name: string;
  expiresAt: string;
  joinCode: string;
  createdAt: string;
  allowGuestDelete: boolean;
  viewOnly?: boolean;
  isOrganiser?: boolean;
  ownerPhone?: string;
  role?: string;
  // On the event's allowed list but not yet entered. Computed by the server
  // on every load, never persisted as state — see my-events.
  invited?: boolean;
};

const JOINED_EVENTS_KEY = 'joined_events_list';
const MAX_JOINED_EVENTS = 10;

export async function saveJoinedEvent(entry: JoinedEventEntry): Promise<void> {
  try {
    const existing = await getJoinedEvents();
    const filtered = existing.filter(e => e.slug !== entry.slug);
    const role = entry.isOrganiser ? 'organiser' : (entry.role ?? 'user');
    const updated = [{ ...entry, role }, ...filtered].slice(0, MAX_JOINED_EVENTS);
    await AsyncStorage.setItem(JOINED_EVENTS_KEY, JSON.stringify(updated));
  } catch {}
}

export async function getJoinedEvents(): Promise<JoinedEventEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(JOINED_EVENTS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as JoinedEventEntry[];
  } catch { return []; }
}

// ⛔ THE LIST IS READ-MODIFY-WRITE, SO NEVER WRITE IT CONCURRENTLY.
// Until 2026-10-22, five places did `Promise.all(events.map(saveJoinedEvent))`.
// Every writer read the SAME starting list, each built its own version, and
// the last to finish overwrote the others. The server returned two events and
// one survived — proven on device: "server returned 2 … cached: 1".
// ⚠ It stayed hidden for months because every other event is ALSO in the
// cache from joining it, so the race just rewrote what was already there.
// An INVITED event exists only on the server, so it was the first thing the
// race could actually destroy.
// ⭐ These two read once, merge everything, and write once. The fault is not
// avoided, it is unrepresentable — which is what matters at 300 guests.
export async function saveJoinedEvents(entries: JoinedEventEntry[]): Promise<void> {
  if (entries.length === 0) return;
  try {
    const existing = await getJoinedEvents();
    const incoming = new Set(entries.map(e => e.slug));
    const merged = [
      ...entries.map(e => ({ ...e, role: e.isOrganiser ? 'organiser' : (e.role ?? 'user') })),
      ...existing.filter(e => !incoming.has(e.slug)),
    ].slice(0, MAX_JOINED_EVENTS);
    await AsyncStorage.setItem(JOINED_EVENTS_KEY, JSON.stringify(merged));
  } catch {}
}

export async function removeJoinedEvents(slugs: string[]): Promise<void> {
  if (slugs.length === 0) return;
  try {
    const gone = new Set(slugs);
    const existing = await getJoinedEvents();
    await AsyncStorage.setItem(
      JOINED_EVENTS_KEY, JSON.stringify(existing.filter(e => !gone.has(e.slug))));
  } catch {}
}

export async function removeJoinedEvent(slug: string): Promise<void> {
  try {
    const existing = await getJoinedEvents();
    await AsyncStorage.setItem(JOINED_EVENTS_KEY, JSON.stringify(existing.filter(e => e.slug !== slug)));
  } catch {}
}

// ── Upload Notifications ──────────────────────────────────────────────────────

export type UploadNotificationEntry = {
  // removed (2026-12-01): refused, because the Organiser removed that photo.
  status: 'success' | 'duplicate' | 'upgraded' | 'failed' | 'cancelled' | 'removed';
  section: 'main' | 'other' | null;
  existingPhotoId?: string;
  newPhotoId?: string;
  uri: string;
  filename: string;
  // The photo's ID on the phone (2026-12-01): a Retry reads the photo again by it.
  // None in older entries, or when Android's photo picker gave none.
  assetId?: string;
};

export type UploadNotification = {
  id: string;
  timestamp: string;
  source: 'individual' | 'by_date';
  photosAdded: number;
  duplicatesSkipped: number;
  upgradesFound: number;
  failedCount: number;
  // Photos skipped because already uploaded: by_date, or a Retry after choosing
  // photos that found all of them in the event (2026-12-01).
  preSkipped?: number;
  duplicateData: UploadNotificationEntry[];
  failedData: UploadNotificationEntry[];
  // Refused because the Organiser removed them (2026-12-01); none in older entries.
  removedData?: UploadNotificationEntry[];
  uploadDate?: string; // ISO string, by_date uploads only
  read: boolean;
};

function notifKey(slug: string) {
  return `upload_notifications_${slug}`;
}

export async function saveUploadNotification(slug: string, notif: Omit<UploadNotification, 'id' | 'read'>): Promise<void> {
  try {
    const existing = await getUploadNotifications(slug);
    const entry: UploadNotification = { ...notif, id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, read: false };
    await AsyncStorage.setItem(notifKey(slug), JSON.stringify([entry, ...existing]));
  } catch {}
  // ⏱ 2026-12-12 THE TRIP LOG: the END of an upload (every upload saves one
  // bell entry here) — counts only, never file names. Recorded here, not
  // inside the protected upload code. Required lazily: lib/tripLog.ts imports
  // this file, so a top-level import would make a loop.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { tripLine } = require('./tripLog') as typeof import('./tripLog');
    tripLine({
      kind: 'upload', op: 'end-' + notif.source, code: notif.failedCount > 0 ? 'some-failed' : 'ok',
      n: { added: notif.photosAdded, dups: notif.duplicatesSkipped, upgraded: notif.upgradesFound, failed: notif.failedCount, skipped: notif.preSkipped ?? 0, removed: notif.removedData?.length ?? 0 },
      fail: notif.failedCount > 0,
    });
  } catch { /* never fail */ }
}

export async function getUploadNotifications(slug: string): Promise<UploadNotification[]> {
  try {
    const raw = await AsyncStorage.getItem(notifKey(slug));
    if (!raw) return [];
    return JSON.parse(raw) as UploadNotification[];
  } catch { return []; }
}

export async function markNotificationsRead(slug: string): Promise<void> {
  try {
    const existing = await getUploadNotifications(slug);
    const updated = existing.map(n => ({ ...n, read: true }));
    await AsyncStorage.setItem(notifKey(slug), JSON.stringify(updated));
  } catch {}
}

export async function deleteUploadNotification(slug: string, id: string): Promise<void> {
  try {
    const existing = await getUploadNotifications(slug);
    const updated = existing.filter(n => n.id !== id);
    await AsyncStorage.setItem(notifKey(slug), JSON.stringify(updated));
  } catch {}
}

export async function clearAllUploadNotifications(slug: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(notifKey(slug));
  } catch {}
}

// Removes notifications older than 48 hours or where the event has already expired
export async function pruneUploadNotifications(slug: string, eventExpiresAt: string | null): Promise<void> {
  try {
    const existing = await getUploadNotifications(slug);
    const now = Date.now();
    const FORTY_EIGHT_HOURS = 48 * 60 * 60 * 1000;
    const eventExpired = eventExpiresAt ? new Date(eventExpiresAt).getTime() < now : false;
    const pruned = existing.filter(n => {
      if (eventExpired) return false;
      return now - new Date(n.timestamp).getTime() < FORTY_EIGHT_HOURS;
    });
    await AsyncStorage.setItem(notifKey(slug), JSON.stringify(pruned));
  } catch {}
}

// ── New Photo Badge ───────────────────────────────────────────────────────────

export async function getLastVisitedAt(slug: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(`mif_last_visited_${slug}`);
  } catch { return null; }
}

export async function saveLastVisitedAt(slug: string, isoTimestamp: string): Promise<void> {
  try {
    await AsyncStorage.setItem(`mif_last_visited_${slug}`, isoTimestamp);
  } catch {}
}

// finished = the photos (by their address on the phone, never the name) that this
// Retry got an answer for, not the cancelled ones. Their newest answer counts:
// a refused photo must be counted once, and one that now uploads leaves the
// refused list. retry.failedData = everything still failed, with the photos a
// cancelled Retry did not reach (2026-12-01).
export async function mergeUploadNotification(
  slug: string,
  id: string,
  retry: Omit<UploadNotification, 'id' | 'read' | 'timestamp' | 'source' | 'uploadDate'>,
  finished: string[],
): Promise<void> {
  try {
    const existing = await getUploadNotifications(slug);
    const updated = existing.map(n => {
      if (n.id !== id) return n;
      return {
        ...n,
        photosAdded: n.photosAdded + retry.photosAdded,
        duplicatesSkipped: n.duplicatesSkipped + retry.duplicatesSkipped,
        upgradesFound: n.upgradesFound + retry.upgradesFound,
        failedCount: retry.failedCount,
        preSkipped: retry.preSkipped ? (n.preSkipped ?? 0) + retry.preSkipped : n.preSkipped,
        duplicateData: [...n.duplicateData, ...retry.duplicateData],
        failedData: retry.failedData,
        removedData: [
          ...(n.removedData ?? []).filter(r => !finished.includes(r.uri)),
          ...(retry.removedData ?? []),
        ],
      };
    });
    await AsyncStorage.setItem(notifKey(slug), JSON.stringify(updated));
  } catch {}
}

// ⭐ 2026-12-18 (the user: "the event name and the all the lines under it are not loaded as
// soon as the event screen opens - it then shown on the screen later and then the screen slides
// down a little" → "Yes to all"): the Event screen's header details remembered per event, shown
// at once on the next opening and updated in place when the fresh list arrives. On this phone
// only; emptied with everything else at sign-out (AsyncStorage.clear).
export type EventHeaderMemo = { main: number; other: number; fmp: boolean; pp: boolean; vis: string; evCount: number | null; myCount: number | null };
export async function saveEventHeaderMemo(slug: string, m: EventHeaderMemo): Promise<void> {
  try { await AsyncStorage.setItem(`event_header_${slug}`, JSON.stringify(m)); } catch { /* only a nicety */ }
}
export async function getEventHeaderMemo(slug: string): Promise<EventHeaderMemo | null> {
  try { const raw = await AsyncStorage.getItem(`event_header_${slug}`); return raw ? JSON.parse(raw) as EventHeaderMemo : null; } catch { return null; }
}
