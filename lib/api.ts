import { Platform } from 'react-native';
import { router } from 'expo-router';
import { API_BASE_URL } from '../constants/config';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSessionToken, saveSessionToken, clearUserProfile } from './storage';
import { forgetOrganiserPassword } from './auth';
import type { EventRole, ReportMarks, ReportStatus } from './reports';
import { tripLine, routePattern, uploadCode, TRIP_PATH, wentToBackgroundSince } from './tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip

// ⏱ 2026-12-12 THE TRIP LOG: each server call's result — its address PATTERN,
// method, answer and time — WATCHING ONLY: the request, its answer, its errors
// and its timing are exactly as before (the line is recorded beside them).
// No answer: 'cancelled' = the person's own Cancel (the caller's signal),
// 'timeout' = our time limit ran out, 'network' = no connection / other.
function tripCall(path: string, method: string, t0: number, status: number | null, error?: unknown, cancelledByPerson?: boolean): void {
  try {
    if (path.startsWith(TRIP_PATH)) return;
    const aborted = (error as { name?: string } | undefined)?.name === 'AbortError';
    let code = status !== null ? String(status) : aborted ? (cancelledByPerson ? 'cancelled' : 'timeout') : 'network';
    let fail = status === null ? code !== 'cancelled' : status >= 500 || status === 401;
    // Fix 6 (2026-12-12): no answer AND the app went to the background meanwhile
    // (the phone was locked / another app opened) — marked "-bg", not a failure.
    if (status === null && wentToBackgroundSince(t0)) { code += '-bg'; fail = false; }
    tripLine({ kind: 'call', op: method, scr: routePattern(path), code, n: { ms: Date.now() - t0 }, fail });
  } catch { /* never fail */ }
}

// The short screen tags lib/perf.ts uses → the app's screen names.
const TRIP_SCREENS: Record<string, string> = { ev: 'event', gu: 'guest-uploads', fmp: 'my-photos', bin: 'recycle-bin', rep: 'reported-photos' };

// Every request carries the login token issued at OTP verification, so the
// server can read the caller's number from the token instead of trusting the
// number in the request body. Added in one place on purpose — a call that
// forgot the header would start failing once the server requires it.
async function authHeaders(base: Record<string, string> = {}): Promise<Record<string, string>> {
  try {
    const token = await getSessionToken();
    if (token) return { ...base, Authorization: `Bearer ${token}` };
  } catch { /* no token — behaves exactly as before */ }
  return base;
}

// One bounce at a time: several parallel requests failing at once must not fire
// several navigations. ⭐ Reset when a new code is verified (verifyOtp), so a
// LATER refusal in the same app run bounces again — before 2026-10-30 this was
// never reset, and a second refusal left the user stranded.
let handlingExpiry = false;

/**
 * The server refused our token: the 30-day login ended, the account was
 * deleted, or "Log out from all devices" was chosen on another device.
 * ⭐ 2026-11-27 (the user: "When a user logs out it should just comeback to the
 * login page", then "1. Yes 2. Yes" — app too, 30-day limit too): clear this
 * phone exactly like Log out (profile, login, remembered event code, saved
 * lists) and open the plain sign-in page ("Let's get started"), no message.
 * [Was: kept the profile and opened name-entry with renew=expired — the
 * "Log in again / Your login has ended…" screen, now unused.]
 * ⛔ 2026-10-30: never go to `/(auth)/login` — it only redirects to Home.
 */
async function handleUnauthorised(res: Response): Promise<void> {
  if (res.status !== 401 || handlingExpiry) return;
  handlingExpiry = true;
  try { await clearUserProfile(); } catch { /* keep going — the bounce matters more */ }
  try { await AsyncStorage.clear(); } catch { /* same */ }
  try { router.replace('/(auth)/name-entry'); } catch { /* no navigator yet */ }
}

/**
 * Reads the answer. ⭐ 2026-12-01: when the server says the saved Organiser
 * password is wrong, only that password is forgotten; the login stays.
 * ⛔ `sentPassword` = the password this request carried, if any. The password
 * box (organiserLogin, change password) never sends it here and never gets
 * `wrongPassword`, so a typing mistake forgets nothing.
 */
async function readAnswer(res: Response, sentPassword?: unknown): Promise<any> {
  // ⭐ Point 47 (2026-12-18, the user: "Yes to all"): an answer that is not data
  // (a server crash page, a gateway time-out page) is "no usable answer" — never
  // read as a reason such as "The OTP you entered is incorrect". `noAnswer: true`
  // lets Delete Event / Delete Account still say "Couldn't confirm…" (the delete
  // may have happened). getWithStatus has its own catch (status 0) and is unchanged.
  const text = await res.text();
  let data: any;
  try { data = JSON.parse(text); } catch { return { error: TRY_AGAIN_SOON, noAnswer: true }; }
  if (res.status === 403 && data?.wrongPassword === true && typeof sentPassword === 'string') {
    try { await forgetOrganiserPassword(sentPassword); } catch { /* it ends by itself after 72 hours (lib/auth.ts) */ }
  }
  return data;
}

/** A plain fetch with the shared quick limit, for screens outside this file (Privacy / Terms).
 *  `external` = the screen's own stop (leaving the page, Try again). */
export async function fetchTextWithLimit(url: string, init: RequestInit = {}, external?: AbortSignal, ms = QUICK_WAIT_MS): Promise<{ ok: boolean; text: string }> {
  const { signal, clear, controller } = makeTimeout(ms);
  const relay = () => controller.abort();
  if (external) { if (external.aborted) controller.abort(); else external.addEventListener('abort', relay); }
  try {
    const res = await fetch(url, { ...init, signal });
    const text = await res.text(); // the limit covers reading the text too
    return { ok: res.ok, text };
  } finally {
    clear();
    if (external) external.removeEventListener('abort', relay);
  }
}

function makeTimeout(ms: number) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), ms);
  // `controller` is returned so a caller's own abort signal can be relayed
  // into this same request — see `post`'s `external` parameter.
  return { signal: controller.signal, controller, clear: () => clearTimeout(id) };
}

// ⭐ 2026-12-13 (overnight list G2, the user: "Yes" — #5, #6, #14, #15): with no
// connection a request used to BREAK OFF (throw), and the Organiser screens had
// no catch, so a spinner never stopped and nothing was said. These calls now
// always come back with an answer the screen already knows how to show:
// { error } (+ noAnswer: true, so a screen can word it its own way).
// The Organiser actions wait 10 s (the user: "15 seconds is too long to wait");
// the shared 15 s of post/get stays for everything else, uploads included.
export const NO_CONNECTION = "Couldn't connect. Please check your connection and try again.";
export const TRY_AGAIN_SOON = 'Please try again in a moment.';
// ⭐ THE ONE LIMIT FOR EVERY QUICK WAIT (2026-12-18, the user: "Yes to all"): opening a
// screen, the bell, checks, sign-in, Organiser actions, Privacy / Terms. Big jobs keep
// their own longer limits (upload save, many-photo Restore / Delete, the selfie search,
// Find My Photos opening, Delete Event; Delete Account has none). The "Slow connection —
// still trying…" line after 5 s is components/WaitLine.tsx.
export const QUICK_WAIT_MS = 10000;
const ORGANISER_MS = QUICK_WAIT_MS;
// G2 #11 (2026-12-13, the user: "Yes"): true when a request got NO answer at
// all (no signal, or our time limit ran out) — as opposed to the server
// answering with a reason. Sign-in uses it so a lost connection is no longer
// shown as "The OTP you entered is incorrect".
export function isNoConnection(err: unknown): boolean {
  const e = err as { name?: string; message?: string } | null;
  if (!e) return false;
  if (e.name === 'AbortError' || e instanceof TypeError) return true;
  return /network request failed|failed to fetch|network error/i.test(e.message ?? '');
}
// The server's own words when WhatsApp itself failed (otp/send/route.ts).
export const WHATSAPP_SEND_FAILED = 'Failed to send WhatsApp message.';
/** The message for a code that could not be SENT (sign-in + the Organiser
 *  password pop-up): no connection / WhatsApp failed / anything else. */
export function codeSendProblem(err: unknown, fallback: string): string {
  if (isNoConnection(err)) return NO_CONNECTION;
  if ((err as { message?: string } | null)?.message === WHATSAPP_SEND_FAILED) return "Couldn't send the code on WhatsApp. Please try again in a moment.";
  return fallback;
}

async function orNoConnection<T>(request: Promise<T>, offline = NO_CONNECTION): Promise<T | { error: string; noAnswer: true }> {
  try { return await request; } catch { return { error: offline, noAnswer: true }; }
}

// `external` lets a CALLER cancel a request that is already in flight — the
// Cancel button on the ZIP dialog. It is separate from the timeout: either
// one aborting is enough, so the caller's signal is wired to the timeout's
// controller rather than replacing it.
// ⚠ A request aborted this way rejects with an AbortError. Callers that pass
// a signal must expect that and treat it as "cancelled", not as a failure.
async function post(path: string, body: object, ms = 15000, external?: AbortSignal) {
  const { signal, clear, controller } = makeTimeout(ms);
  const relay = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener('abort', relay);
  }
  try {
    const tripT0 = Date.now(); // ⏱ TRIP LOG
    let res: Response;
    try {
      res = await fetch(`${API_BASE_URL}${path}`, {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
        signal,
      });
    } catch (e) { tripCall(path, 'POST', tripT0, null, e, !!external?.aborted); throw e; }
    tripCall(path, 'POST', tripT0, res.status);
    await handleUnauthorised(res);
    return await readAnswer(res, (body as { organiserPassword?: unknown }).organiserPassword);
  } finally {
    clear();
    // Drop the relay, or every cancelled download leaves a listener on a
    // signal that outlives the request.
    if (external) external.removeEventListener('abort', relay);
  }
}

async function get(path: string, headers: Record<string, string> = {}, ms = 15000) {
  const { signal, clear } = makeTimeout(ms);
  try {
    const tripT0 = Date.now(); // ⏱ TRIP LOG
    let res: Response;
    try {
      res = await fetch(`${API_BASE_URL}${path}`, { headers: await authHeaders(headers), signal });
    } catch (e) { tripCall(path, 'GET', tripT0, null, e); throw e; }
    tripCall(path, 'GET', tripT0, res.status);
    await handleUnauthorised(res);
    return await readAnswer(res, headers['x-organiser-password']);
  } finally {
    clear();
  }
}

// Like `get`, but the caller also needs the status: "no access" (403 / 404) is
// not the same as "could not be read". Never throws: status 0 = no answer.
async function getWithStatus(path: string, ms = 15000): Promise<{ status: number; data: any }> {
  const { signal, clear } = makeTimeout(ms);
  try {
    const tripT0 = Date.now(); // ⏱ TRIP LOG
    let res: Response;
    try {
      res = await fetch(`${API_BASE_URL}${path}`, { headers: await authHeaders(), signal });
    } catch (e) { tripCall(path, 'GET', tripT0, null, e); throw e; }
    tripCall(path, 'GET', tripT0, res.status);
    await handleUnauthorised(res);
    return { status: res.status, data: await res.json() };
  } catch {
    return { status: 0, data: null };
  } finally {
    clear();
  }
}

// ⭐ 2026-12-13 (overnight list G2 #8, the user: "Yes"): a delete waits at most
// `ms` (20 s by default; Android never gave up on a stalled line before). It still
// breaks off (throws) when there is no answer — every caller already catches that.
// `null` = no time limit, as before (Delete Account and the Review login delete:
// not part of this change).
async function del(path: string, body: object, ms: number | null = 20000) {
  const limit = ms === null ? null : makeTimeout(ms);
  try {
    const tripT0 = Date.now(); // ⏱ TRIP LOG
    let res: Response;
    try {
      res = await fetch(`${API_BASE_URL}${path}`, {
        method: 'DELETE',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
        ...(limit ? { signal: limit.signal } : {}),
      });
    } catch (e) { tripCall(path, 'DELETE', tripT0, null, e); throw e; }
    tripCall(path, 'DELETE', tripT0, res.status);
    await handleUnauthorised(res);
    return await readAnswer(res, (body as { organiserPassword?: unknown }).organiserPassword);
  } finally {
    limit?.clear();
  }
}

// Organiser API
export async function organiserSetup(phone: string, name: string, password: string) {
  return post('/api/native/organiser/setup', { phone, name, password });
}

export async function organiserLogin(phone: string, password: string): Promise<{ success?: boolean; name?: string; error?: string }> {
  return post('/api/native/organiser/login', { phone, password }, QUICK_WAIT_MS); // point 45: the shared 10 s
}

export async function organiserChangePassword(phone: string, currentPassword: string, newPassword: string) {
  return post('/api/native/organiser/change-password', { phone, currentPassword, newPassword });
}

export async function organiserExists(phone: string, ms = 15000): Promise<{ exists: boolean; error?: string }> {
  return post('/api/native/organiser/exists', { phone }, ms);
}

export async function organiserResetPassword(phone: string, newPassword: string) {
  return post('/api/native/organiser/reset-password', { phone, newPassword });
}

// null = COULD NOT CHECK (the request failed or the server sent no count).
// ⛔ Never turn that into 0 (2026-11-02): 0 lets an Organiser who still owns
// events log out or delete the account.
export async function getOrganiserEventCount(phone: string): Promise<number | null> {
  // No ?phone= in the address (2026-11-05): the server reads the number from
  // the login token only, and an address with the number ends up in request
  // logs. `phone` is kept so the callers do not change.
  void phone;
  const result = await get('/api/native/organiser/event-count');
  return typeof result?.count === 'number' ? result.count : null;
}

// ⭐ YOUR DETAILS (2026-12-05): change your own name. The server takes the
// number from the sign-in; it updates the account, every event entry and the
// name on every photo in one step. Answer: { success, firstName, lastName } or { error }.
export async function changeUserName(firstName: string, lastName: string): Promise<{ success?: boolean; firstName?: string; lastName?: string; error?: string }> {
  return post('/api/native/users/name', { firstName, lastName });
}

// This person's name as the ACCOUNT holds it (null = could not read).
export async function getMyName(): Promise<{ firstName: string; lastName: string } | null> {
  try {
    const d = await get('/api/native/users/name');
    return d?.firstName && d?.lastName ? { firstName: String(d.firstName), lastName: String(d.lastName) } : null;
  } catch {
    return null;
  }
}

// ⭐ THE EMAIL IN YOUR DETAILS (2026-12-06, the user's Point 1 —
// project_email_download_link.md). The account's email ('' = none), read with
// the name. undefined = could not read (the box waits; nothing is guessed).
// `ms`: how long to wait. The ZIP choice waits only 4 seconds (2026-12-06,
// the user: "Yes for all" — overnight B4), so "Save as ZIP" never looks dead.
export async function getMyEmail(ms = 15000): Promise<string | undefined> {
  try {
    const d = await get('/api/native/users/name', {}, ms);
    if (!d || !('email' in d)) return undefined;
    return typeof d.email === 'string' ? d.email : '';
  } catch {
    return undefined;
  }
}

// One request with a timeout, for the email steps (PUT / DELETE have no helper above).
// offline: the message when there is no answer (2026-12-10: the ZIP email request says "send", not "save").
async function sendJson(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: object, offline = "Couldn't save. Please check your connection and try again."): Promise<any> {
  const { signal, clear } = makeTimeout(20000);
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: await authHeaders({ 'Content-Type': 'application/json' }),
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal,
    });
    await handleUnauthorised(res);
    return await res.json().catch(() => ({ error: 'Please try again in a moment.' }));
  } catch {
    return { error: offline };
  } finally {
    clear();
  }
}

// A 6-digit code is emailed to a new or changed address. { success } or { error }.
export async function sendEmailCode(email: string): Promise<{ success?: boolean; email?: string; error?: string }> {
  return sendJson('POST', '/api/native/users/email', { email });
}

// The code is checked; right → the email is saved. { success, email } or { error }.
export async function checkEmailCode(code: string): Promise<{ success?: boolean; email?: string; error?: string }> {
  return sendJson('PUT', '/api/native/users/email', { code });
}

// The saved email is removed (no code needed). { success } or { error }.
export async function removeMyEmail(): Promise<{ success?: boolean; error?: string }> {
  return sendJson('DELETE', '/api/native/users/email');
}

// ⭐ "EMAIL ME THE DOWNLOAD LINK" (2026-12-06, the user's Point 3): the server
// checks access once and builds the ZIP in the background. { success, email } or { error }.
export async function requestZipEmail(slug: string, photoIds: string[]): Promise<{ success?: boolean; email?: string; error?: string }> {
  // The website's wording when offline (2026-12-10 overnight check, the user: "Yes").
  return sendJson('POST', `/api/native/events/${encodeURIComponent(slug)}/zip-email`, { photoIds },
    "Couldn't send the request. Please check your connection and try again.");
}

export async function checkWhitelist(phone: string): Promise<{ whitelisted: boolean }> {
  return post('/api/native/whitelist/check', { phone });
}

export async function checkUserStatus(phone: string): Promise<{ active: boolean }> {
  // No ?phone= in the address (2026-11-05) — same reason as the event count.
  void phone;
  return get('/api/native/users/status');
}

// The Organisers list (master only): 10 s, always an answer (G2 #15).
export async function listWhitelist(phone: string, password: string): Promise<{ phones?: { phone: string; added_at: string }[]; error?: string }> {
  return orNoConnection(get('/api/native/whitelist', {
    'x-organiser-phone': phone,
    'x-organiser-password': password,
  }, ORGANISER_MS));
}

export async function addToWhitelist(callerPhone: string, password: string, newPhone: string): Promise<{ success?: boolean; error?: string }> {
  return orNoConnection(post('/api/native/whitelist', { callerPhone, password, newPhone }, ORGANISER_MS));
}

export async function removeFromWhitelist(callerPhone: string, password: string, targetPhone: string): Promise<{ success?: boolean; error?: string }> {
  return orNoConnection(del(`/api/native/whitelist/${targetPhone}`, { callerPhone, password }, ORGANISER_MS));
}

// ⭐ 2026-12-13 THE REVIEW LOGIN PAGE (master only; the user: "Yes to all", part 5).
export type ReviewLoginData = {
  number?: string; blocked?: boolean; switchMissing?: boolean; onOrganiserList?: boolean;
  events?: { slug: string; name: string; createdAt: string | null; expiresAt: string | null; photoCount: number }[];
  signIns?: { at: string; platform: string | null; device: string | null }[];
  error?: string;
};
export async function getReviewLogin(phone: string, password: string): Promise<ReviewLoginData> {
  return get('/api/native/review-login', { 'x-organiser-phone': phone, 'x-organiser-password': password }, QUICK_WAIT_MS);
}
export async function reviewLoginAction(phone: string, password: string, action: 'block' | 'unblock' | 'clear-signins'): Promise<{ success?: boolean; blocked?: boolean; error?: string }> {
  return post('/api/native/review-login', { callerPhone: phone, password, action });
}
export async function deleteReviewEvent(slug: string, phone: string, password: string): Promise<{ success?: boolean; error?: string }> {
  return del(`/api/native/review-login/events/${encodeURIComponent(slug)}`, { callerPhone: phone, password }, null);
}

export async function listEvents(organiserPhone: string, organiserPassword: string) {
  return get('/api/native/events', {
    'x-organiser-phone': organiserPhone,
    'x-organiser-password': organiserPassword,
  }, QUICK_WAIT_MS);
}

// Every event this number belongs to, in any role — organiser, co-admin or
// guest. Identity comes from the session token that `get` attaches, never from
// a number in the request, so there is nothing to pass. Returns 401 when the
// token is missing or expired; callers fall back to the cached list.
export async function listMyEvents() {
  return get('/api/my-events');
}

// ⛔ isClosed and viewOnly can ONLY be set here, at creation. The settings
// route REFUSES both: an event is invite-only or view-only from the moment
// it is created and never changes (the user's decision, 2026-10-20).
// Every new event starts open with uploads allowed (2026-11-06); Invite only
// and View only are switches in Manage Event.
// ⭐ photographersPhotos (2026-11-11): a "Photographer's photos event" is chosen
// HERE, once, and can never be changed afterwards (the server refuses it).
export async function createEvent(organiserPhone: string, organiserPassword: string, name: string, expiresAt: string, photographersPhotos = false) {
  return post('/api/native/events', { organiserPhone, organiserPassword, name, expiresAt, ...(photographersPhotos ? { photographersPhotos: true } : {}) });
}

export async function extendEvent(slug: string, organiserPhone: string, organiserPassword: string, newExpiresAt: string) {
  return orNoConnection(post(`/api/native/events/${slug}/extend`, { organiserPhone, organiserPassword, newExpiresAt }, ORGANISER_MS));
}

// G2 #6 (the user: "Yes" — 20 s, "60 seconds is too long"): the server may still
// finish deleting after the phone stops waiting, so it never says "failed".
export const DELETE_EVENT_NO_ANSWER = "Couldn't confirm the delete. Please check your connection, then open My Events — if the event is gone, it was deleted.";
export async function deleteEvent(slug: string, organiserPhone: string, organiserPassword: string) {
  const result = await orNoConnection(del(`/api/native/events/${slug}`, { organiserPhone, organiserPassword }, 20000), DELETE_EVENT_NO_ANSWER);
  // A crash page (no usable answer, point 47) is the same as no answer: the event MAY be gone.
  if (result && typeof result === 'object' && 'noAnswer' in result && result.noAnswer) return { error: DELETE_EVENT_NO_ANSWER, noAnswer: true as const };
  return result;
}

export async function joinEventUser(slug: string, name: string, mobile: string, deviceId: string) {
  return post(`/api/native/events/${slug}/join-user`, { name, mobile, deviceId }, QUICK_WAIT_MS); // point 48
}

// G2 #7 (the user: "Yes"): at most 10 s — "Your events" waited forever on a
// stalled line. No answer still means "keep it" (never drop an event on a doubt).
export async function checkEventExists(slug: string): Promise<boolean> {
  const { signal, clear } = makeTimeout(ORGANISER_MS);
  try {
    const res = await fetch(`${API_BASE_URL}/api/native/events/${encodeURIComponent(slug)}`, { headers: await authHeaders(), signal });
    return res.status !== 404; // only a real "not found" drops the event; a server error must not
  } catch { return true; } // assume exists on network error — don't delete from cache
  finally { clear(); }
}

// `ms`: "Your events" passes 10 s (G2 #7); the Event screen keeps the usual 15 s.
export async function checkAdminStatus(slug: string, phone: string, ms = 15000): Promise<{ isAdmin: boolean; role?: string }> {
  return post(`/api/native/events/${slug}/check-admin`, { phone }, ms);
}

// Photo endpoints
// ⭐ 2026-12-15 (overnight #31, the user: "Yes"): no phone numbers in the address any more —
// left over from before login tokens (2026-09-19); the server takes the number from the login
// token and reads no address values (events/[slug]/photos/route.ts). The two parameters stay,
// unused, so the callers need no change.
// `ms`: a page that shows the waiting circle passes QUICK_WAIT_MS (2026-12-19, the user: "Yes"); quiet reads keep 15 s.
export async function getEventPhotos(slug: string, _adminPhone?: string, _userMobile?: string, ms = 15000) {
  return get(`/api/events/${slug}/photos`, {}, ms);
}

export async function getPhotoUrls(slug: string, ids: string[], adminPhone?: string) {
  return post(`/api/events/${slug}/photo-urls`, { ids, ...(adminPhone ? { adminPhone } : {}) });
}

// ⏱ TEMPORARY upload timer (2026-11-02, the user's yes): one line per photo
// to /api/upload-timing (logged by the server, nothing stored). Fire and
// forget — never awaited by the upload, any failure is ignored. Remove once
// the upload slowdown is understood.
export function reportUploadTiming(line: Record<string, string | number | null>): void {
  // ⏱ 2026-12-12 THE TRIP LOG (the user's principle: the protected upload code
  // that calls this is unchanged and still gets nothing back): the line now
  // goes into the trip-log queue (lib/tripLog.ts), kept on the phone until the
  // server confirms it, instead of one send lost without a connection.
  // ⛔ The iPhone failure text (err) is reduced to a short code here — never sent.
  try {
    const n: Record<string, number> = {};
    for (const [k, v] of Object.entries(line)) if (typeof v === 'number') n[k] = v;
    const src = typeof line.src === 'string' ? line.src : '';
    const isUpload = typeof line.kind !== 'string' || line.kind === 'upload';
    tripLine(isUpload
      ? { kind: 'upload', op: 'photo-' + (src.split('-')[1] ?? ''), code: uploadCode(line.status, line.err), n, fail: line.status === 'failed' }
      : { kind: line.kind as string, op: typeof line.op === 'string' ? line.op : null, scr: (() => { const s = src.split('-').slice(1).join('-'); return TRIP_SCREENS[s] ?? (s || null); })(), n, fail: typeof line.fails === 'number' && line.fails > 0 });
  } catch { /* never fail */ }
}

export async function getUploadUrl(eventSlug: string, filename: string, contentType: string, uploaderMobile?: string) {
  return post('/api/upload-url', { eventSlug, filename, contentType, uploaderMobile });
}

export async function processUpload(eventSlug: string, stagingKey: string, originalFilename: string, eventUserId?: string, sourceModifiedAt?: number | null, phoneDate?: number | null) {
  // uploaderMobile and uploaderName are deliberately NOT sent: since
  // 2026-10-08 the server takes the uploader from the login token and looks
  // the name up from app_users, so sending them implied identity came from
  // the client. eventUserId IS still read by the route, so it stays.
  // sourceModifiedAt: the phone's "last changed" time for the photo (2026-10-29)
  // — stored so the already-uploaded check can tell an EDIT from the same photo.
  const timed = typeof sourceModifiedAt === 'number' && sourceModifiedAt > 0 ? { sourceModifiedAt } : {};
  // phoneDate: the date the photo has ON THE PHONE (2026-11-08, the user's "Yes")
  // — the server shows Other Photos (no camera information) by it; display only,
  // never part of duplicate detection.
  const dated = typeof phoneDate === 'number' && phoneDate > 0 ? { phoneDate } : {};
  return post('/api/upload', { eventSlug, stagingKey, originalFilename, eventUserId, ...timed, ...dated }, 60000);
}

// Only the ids are sent. The route takes the caller from the login token and
// decides EVERYTHING through getUserRole — expiry, view-only,
// allow-guest-delete, per-photo ownership, and the rule that a co-admin cannot
// delete the organiser's or another co-admin's photos. It reads nothing else
// from the body (enforced 2026-10-08, e44f822).
//
// It used to take uploaderMobile, eventUserId, deviceId and adminPhone. All
// four were dead, and they were worse than clutter: the route USED to decide
// who you were from WHICH FIELD you sent, so a caller picked their own
// privilege level by choosing a field name. Removing all four rather than some
// of them is deliberate — they were all `string | undefined`, so a missed call
// site would have slid its arguments silently into the wrong positions with no
// type error. Dropping to two arguments makes every stale call a compile error.
// recycle: true → "Move to Recycle bin"; without it → "Delete permanently"
// (today's delete, unchanged). Called only through lib/deletePrompt.ts.
// reviewed (2026-11-30, the Organiser only): the reported photos they chose to
// delete in the Reported viewer. The answer's `skipped` = reported photos that
// were left alone, still waiting for the Organiser.
export async function deletePhotos(slug: string, photoIds: string[], recycle = false, reviewed: string[] = []): Promise<{ success?: boolean; skipped?: string[]; error?: string; partial?: boolean; done?: string[]; failed?: boolean }> {
  return del(`/api/native/events/${slug}/photos`, {
    photoIds,
    ...(recycle ? { recycle: true } : {}),
    ...(reviewed.length > 0 ? { reviewed } : {}),
  });
}

// ── Report a photo (2026-11-30, the user's yes) ──────────────────────────────
// Who the person is and what they may do always comes from the login token.
export async function reportPhoto(slug: string, photoId: string, note: string): Promise<{ success?: boolean; error?: string }> {
  return post(`/api/native/events/${slug}/reports`, { photoId, note });
}
export async function withdrawReport(slug: string, photoId: string): Promise<{ success?: boolean; error?: string }> {
  return del(`/api/native/events/${slug}/reports`, { photoId });
}
export async function decideReport(slug: string, photoId: string, decision: { decision: 'keep' } | { decision: 'remove'; how: 'bin' | 'delete' }, note: string): Promise<{ success?: boolean; error?: string }> {
  return post(`/api/native/events/${slug}/reports/${photoId}/decision`, { ...decision, note }, 60000);
}

// 'refused' = the server answered that this person has no access (or the event
// is gone): nothing to try again. 'failed' = no usable answer: try again.
type Answer<T> = ({ kind: 'ok' } & T) | { kind: 'refused'; error: string } | { kind: 'failed' };
const notOk = (status: number, data: any): { kind: 'refused'; error: string } | { kind: 'failed' } =>
  (status === 403 || status === 404) && typeof data?.error === 'string'
    ? { kind: 'refused', error: data.error } : { kind: 'failed' };
const isRole = (v: unknown): v is EventRole => v === 'organiser' || v === 'coadmin' || v === 'user';

/** Which photos carry a mark for this person, and their role now. Never throws. */
export async function getReportMarks(slug: string): Promise<Answer<{ role: EventRole; marks: ReportMarks }>> {
  const { status, data } = await getWithStatus(`/api/native/events/${slug}/reports?marks=1`);
  return status === 200 && isRole(data?.role) && data.marks && typeof data.marks === 'object'
    ? { kind: 'ok', role: data.role, marks: data.marks as ReportMarks } : notOk(status, data);
}

/** How many photos wait (the Organiser). null = could not be read: show no number. */
export async function getReportedCount(slug: string): Promise<number | null> {
  const { status, data } = await getWithStatus(`/api/native/events/${slug}/reports?count=1`);
  return status === 200 && typeof data?.waiting === 'number' ? data.waiting : null;
}

// thumbUrl can be null (no small picture). `uploaded` never says who, how many or when.
// displayUrl / takenAt (2026-12-03): the full-screen photo on Reported Photos.
// Optional: a server from before that change does not send them.
type ReportPicture = { thumbUrl: string | null; displayUrl?: string | null; takenAt?: string | null };
export type OrganiserReport = ReportPicture & {
  photoId: string; status: ReportStatus; uploaderName: string | null; count: number;
  reports: { name: string; note: string | null; organiserNote: string | null; reportedAt: string }[];
};
export type MyReport = ReportPicture & {
  photoId: string; status: ReportStatus; uploaderName?: string | null; note: string | null; organiserNote: string | null;
};
export type MyReportedPhoto = ReportPicture & { photoId: string; status: ReportStatus };
export type ReportedPhotosData =
  | { role: 'organiser'; photos: OrganiserReport[] }
  | { role: 'coadmin' | 'user'; findMyPhotos: boolean; photosShown: boolean; reported: MyReport[]; uploaded: MyReportedPhoto[] };

/** Reported Photos, for the person asking. Never throws. */
export async function getReportedPhotos(slug: string): Promise<Answer<{ data: ReportedPhotosData }>> {
  const { status, data } = await getWithStatus(`/api/native/events/${slug}/reports`, QUICK_WAIT_MS);
  const usable = status === 200 && isRole(data?.role) && (data.role === 'organiser'
    ? Array.isArray(data.photos)
    : Array.isArray(data.reported) && Array.isArray(data.uploaded)
      && typeof data.findMyPhotos === 'boolean' && typeof data.photosShown === 'boolean');
  return usable ? { kind: 'ok', data: data as ReportedPhotosData } : notOk(status, data);
}

// ── Recycle bin (2026-10-30) ─────────────────────────────────────────────────
// Only the photos THIS person moved to the bin in this event (the server takes
// who they are from the login token).
// deletedBy (2026-11-01): "me" = I moved it to the bin (I can Restore / Delete
// permanently); "organiser" / "admin" = MY upload that they moved there —
// shown read-only. Missing (an older server) = "me".
// uploaderName (2026-11-01): set when I deleted a photo SOMEONE ELSE uploaded.
// handedOver / handedOverFromName: it came to my (the Organiser's) bin from an
// Admin who was removed or deleted their account; name null = "an Admin".
export type RecycleBinPhoto = {
  id: string; deletedAt: string; goneAt: string; takenAt: string | null; thumbUrl: string | null; displayUrl: string;
  deletedBy?: 'me' | 'organiser' | 'admin';
  uploaderName?: string | null;
  handedOver?: boolean;
  handedOverFromName?: string | null;
};
export async function getRecycleBin(slug: string): Promise<{ photos?: RecycleBinPhoto[]; canRestore?: boolean; error?: string }> {
  return get(`/api/native/events/${slug}/recycle-bin`, {}, QUICK_WAIT_MS);
}
export async function recycleBinRestore(slug: string, photoIds: string[]): Promise<{ restored?: string[]; alreadyInEvent?: string[]; error?: string }> {
  return post(`/api/native/events/${slug}/recycle-bin`, { action: 'restore', photoIds }, 60000);
}
export async function recycleBinDeletePermanently(slug: string, photoIds: string[]): Promise<{ deleted?: string[]; error?: string; partial?: boolean; failed?: boolean }> {
  return post(`/api/native/events/${slug}/recycle-bin`, { action: 'delete', photoIds }, 60000);
}

export async function getPhotoDownloadUrl(photoId: string, adminPhone?: string): Promise<{ url: string; filename: string; error?: string }> {
  return post(`/api/native/photos/${photoId}/download-url`, { ...(adminPhone ? { adminPhone } : {}) });
}

// Photos that did NOT make it into the zip. The server used to drop them
// silently, so a download of 47 out of 50 reported success.
// ⛔ THE TWO REASONS MUST NOT BE MERGED:
//   missingIds    — deleted from the event. Gone for good; NEVER offer a retry,
//                   it asks for a list the server cannot fill and fails.
//   unreadableIds — bytes unavailable, usually transient. Retry is worth it.
// `skippedIds` is the combined list, kept for anything already reading it.
// All optional: an older server build simply omits them.
// ⚠ `signal` is how the ZIP dialog's Cancel button stops a build that is
// already running on the server. Without it the button could only be read
// BETWEEN parts, so on the last part it did nothing at all (2026-10-18).
// Pass a signal and expect an AbortError when the user cancels.
// `ms` (2026-12-07, [universal-zip] decision f, the user's "Yes"): how long to
// wait for the server to build one ZIP — the shared ZIP step (lib/zipDownload.ts)
// passes 2 minutes; left out = the usual 15 seconds.
export async function prepareZip(slug: string, photoIds: string[], adminPhone?: string, signal?: AbortSignal, ms?: number): Promise<{ zipUrl: string; filename: string; skippedIds?: string[]; missingIds?: string[]; unreadableIds?: string[]; error?: string }> {
  return post(`/api/native/events/${slug}/prepare-zip`, { photoIds, ...(adminPhone ? { adminPhone } : {}) }, ms, signal);
}

// ⭐ The order of a ZIP download (2026-12-07, the user: "I want Part 1 to have
// the oldest photos first no matter the sort order"): the server puts the
// chosen photos in the one shared order (Photo Gallery oldest → newest, then
// Other Photos; file-name order in a Complete event photos event) before the
// screen cuts them into ZIPs of 50. null = no usable answer (no signal, 10 s,
// or a list that is not exactly the photos sent) → the caller keeps its own
// order; a download is never stopped by this.
// `signal`: the screen's Cancel stops this wait at once (review, 2026-12-07).
export async function getZipOrder(slug: string, photoIds: string[], signal?: AbortSignal): Promise<string[] | null> {
  try {
    const r = await post(`/api/native/events/${slug}/zip-order`, { photoIds }, 10000, signal);
    const got: unknown = r?.photoIds;
    if (!Array.isArray(got)) return null;
    const sent = new Set(photoIds);
    if (got.length !== sent.size || !got.every((id) => typeof id === 'string' && sent.has(id))) return null;
    return got as string[];
  } catch {
    return null;
  }
}

// Co-admin API
// Admins + Allowed Guests (Manage Event): 10 s, always an answer (G2 #14).
export async function listCoadmins(slug: string, organiserPhone: string, organiserPassword: string): Promise<{ coadmins?: { phone: string; name: string | null; added_at: string }[]; error?: string }> {
  return orNoConnection(get(`/api/native/events/${slug}/coadmins`, {
    'x-organiser-phone': organiserPhone,
    'x-organiser-password': organiserPassword,
  }, ORGANISER_MS));
}

export async function addCoadmin(slug: string, organiserPhone: string, organiserPassword: string, phone: string, name?: string) {
  return orNoConnection(post(`/api/native/events/${slug}/coadmins`, { organiserPhone, organiserPassword, phone, name }, ORGANISER_MS));
}

export async function removeCoadmin(slug: string, organiserPhone: string, organiserPassword: string, phone: string) {
  return orNoConnection(del(`/api/native/events/${slug}/coadmins`, { organiserPhone, organiserPassword, phone }, ORGANISER_MS));
}

export async function lookupUsers(phones: string[]): Promise<{ registered: string[]; users: { phone: string; name: string }[] }> {
  return post('/api/native/users/lookup', { phones });
}

// ⛔ true = SAVED. Never go on without it (2026-12-01): a new person, or one who
// is back after Delete Account, has no account then, and Home signs them out.
export async function registerUser(phone: string, name: string): Promise<boolean> {
  const result = await post('/api/native/users/register', { phone, name });
  return result?.success === true;
}

// allDevices: "Log out from all devices" (2026-10-30) — the server ends every
// login for the number in THIS device's token. A plain fetch, not `post`, on
// purpose: a refused token here must not trigger the expiry bounce in the
// middle of logging out. Returns whether the server confirmed it.
export async function logoutUser(phone: string, allDevices = false): Promise<boolean> {
  const { signal, clear } = makeTimeout(15000);
  try {
    const res = await fetch(`${API_BASE_URL}/api/native/users/logout`, {
      method: 'POST',
      headers: await authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(allDevices ? { phone, all: true } : { phone }),
      signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clear();
  }
}

export async function sendOtp(phone: string): Promise<void> {
  const data = await post('/api/native/otp/send', { phone });
  if (data?.error) throw new Error(data.error);
}

// A plain label for the user's own device list, e.g. "iPhone 13 Pro" or
// "Samsung SM-G991B".
//
// expo-device is read LAZILY, inside this function, on purpose. It calls
// requireNativeModule('ExpoDevice') the moment it loads, and on a build that
// does not contain the module that is a NATIVE crash which no try/catch can
// stop — it killed iOS logins on 2026-09-29 when it arrived as an OTA. Keeping
// the require in here rather than at the top of the file confines any such
// failure to this one call at login instead of taking down app startup.
//
// Safe from 2.0.6 onward: the module is compiled into that build, and a 2.0.5
// app can never receive a 2.0.6 OTA (runtimeVersion policy is appVersion), so
// the 2026-09-29 mismatch cannot recur.
// NEVER ship this file as an OTA to a build older than 2.0.6.
//
// Platform.constants already gives Android a real brand + model, so the gain
// here is iPhone: "iPhone (iOS 18.1)" becomes "iPhone 13 Pro". Anything
// unexpected falls through to the old label rather than failing.
function describeThisDevice(): string {
  // iOS ONLY. On Android expo-device.modelName returns just the model code
  // ("SM-G991B"), while the Platform.constants path below builds the better
  // "Samsung SM-G991B" from brand + model. Using it on Android would LOSE the
  // brand, so Android keeps its existing label untouched.
  if (Platform.OS === 'ios') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Device = require('expo-device') as { modelName?: string | null };
      const name = Device?.modelName?.trim();
      if (name) return name;
    } catch {
      // Module missing or unreadable — fall through to the Platform label.
    }
  }
  try {
    if (Platform.OS === 'android') {
      const c = Platform.constants as { Brand?: string; Model?: string };
      const brand = c.Brand ? c.Brand.charAt(0).toUpperCase() + c.Brand.slice(1) : '';
      const model = c.Model ?? '';
      return `${brand} ${model}`.trim() || 'Android phone';
    }
    const kind = Platform.OS === 'ios' ? (Platform.isPad ? 'iPad' : 'iPhone') : 'Phone';
    return `${kind} (iOS ${Platform.Version})`;
  } catch { return 'Phone'; }
}

export async function verifyOtp(phone: string, code: string): Promise<void> {
  const data = await post('/api/native/otp/verify', {
    phone, code, platform: 'Mobile', deviceLabel: describeThisDevice(),
  });
  if (data?.error) throw new Error(data.error);
  // Keep the login token issued with the OTP. ⛔ Never go on without it
  // (2026-12-01, the user's yes): an older login still on this phone would be
  // used instead, and the new name could be saved on THAT person's account.
  // The code is used up, so the message MUST contain "expired": both screens
  // then say to tap Resend.
  try {
    if (!data?.token || !data?.expiresAt) throw new Error('no login in the answer');
    await saveSessionToken(data.token, data.expiresAt);
  } catch {
    throw new Error('The login could not be saved. This code has expired, tap Resend.');
  }
  handlingExpiry = false; // a fresh login: the next refusal may bounce again
}

// Allowed guests API
export async function listAllowedGuests(slug: string, organiserPhone: string, organiserPassword: string): Promise<{ guests?: { phone: string; name: string | null; appName: string | null; added_at: string; photo_count: number }[]; error?: string }> {
  return orNoConnection(get(`/api/native/events/${slug}/allowed-guests`, {
    'x-organiser-phone': organiserPhone,
    'x-organiser-password': organiserPassword,
  }, ORGANISER_MS));
}

export async function addAllowedGuests(slug: string, organiserPhone: string, organiserPassword: string, guests: { phone: string; name?: string }[]) {
  return orNoConnection(post(`/api/native/events/${slug}/allowed-guests`, { organiserPhone, organiserPassword, guests }, ORGANISER_MS));
}

export async function removeAllowedGuest(slug: string, organiserPhone: string, organiserPassword: string, phone: string) {
  return orNoConnection(del(`/api/native/events/${slug}/allowed-guests`, { organiserPhone, organiserPassword, phone }, ORGANISER_MS));
}

// 2026-12-17 (the user: "Yes to all"): several numbers in ONE request (server
// accepts `phones` since onealbum-trial 6f2ceca); each is marked REMOVED as one is.
export async function removeAllowedGuests(slug: string, organiserPhone: string, organiserPassword: string, phones: string[]) {
  return orNoConnection(del(`/api/native/events/${slug}/allowed-guests`, { organiserPhone, organiserPassword, phones }, ORGANISER_MS));
}

export async function clearAllowedGuests(slug: string, organiserPhone: string, organiserPassword: string) {
  return del(`/api/native/events/${slug}/allowed-guests`, { organiserPhone, organiserPassword });
}

// ⛔ `clearJoinedGuests` was removed on 2026-10-21 together with the backend
// handler it called. It purged every joined guest except the organiser, for a
// "close the event and remove everyone" option that was itself deleted on
// 2026-10-20 when invite-only became a creation-only setting. Do not add it
// back: removing guests should be per guest, through block/unblock.

export async function setGuestBlocked(slug: string, mobile: string, isBlocked: boolean, organiserPhone: string, organiserPassword: string): Promise<{ success?: boolean; error?: string }> {
  // 2026-12-05 (fix 1): a 15 s timeout + safe read, so a dead-but-open
  // connection can never leave Block/Unblock hanging or throw unhandled.
  const { signal, clear } = makeTimeout(15000);
  try {
    const res = await fetch(`${API_BASE_URL}/api/native/events/${slug}/guests/${mobile}`, {
      method: 'PATCH',
      headers: await authHeaders({
        'Content-Type': 'application/json',
        'x-organiser-phone': organiserPhone,
        'x-organiser-password': organiserPassword,
      }),
      body: JSON.stringify({ is_blocked: isBlocked }),
      signal,
    });
    return await readAnswer(res, organiserPassword);
  } catch {
    return { error: "Couldn't update. Please check your connection and try again." };
  } finally {
    clear();
  }
}

export async function listJoinedGuestsForUser(slug: string, userPhone: string, ms = 15000): Promise<{ guests?: { name: string; mobile: string; is_blocked: boolean; is_removed?: boolean; photo_count: number; role: 'organiser' | 'coadmin' | 'user' }[]; owner_phone?: string; is_closed?: boolean; total_photo_count?: number; deleted_accounts?: number | null; unknown_photo_count?: number | null; error?: string }> {
  return get(`/api/native/events/${slug}/joined-guests`, { 'x-user-phone': userPhone }, ms);
}

export async function setGuestBlockedByUser(slug: string, mobile: string, isBlocked: boolean, userPhone: string): Promise<{ success?: boolean; error?: string }> {
  // 2026-12-05 (fix 1): a 15 s timeout + safe read. It used to be a bare
  // fetch + res.json(), so a stalled connection hung forever and a non-JSON
  // reply threw — leaving Block/Unblock spinning with no message.
  const { signal, clear } = makeTimeout(15000);
  try {
    const res = await fetch(`${API_BASE_URL}/api/native/events/${slug}/guests/${mobile}`, {
      method: 'PATCH',
      headers: await authHeaders({ 'Content-Type': 'application/json', 'x-user-phone': userPhone }),
      body: JSON.stringify({ is_blocked: isBlocked }),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: (data && data.error) || "Couldn't update. Please check your connection and try again." };
    return data;
  } catch {
    return { error: "Couldn't update. Please check your connection and try again." };
  } finally {
    clear();
  }
}

export async function joinEvent(joinCode: string, phone?: string) {
  return post('/api/native/events/join', { joinCode, phone }, QUICK_WAIT_MS); // point 48
}

export async function updateEventSettings(slug: string, organiserPhone: string, organiserPassword: string, settings: { allowGuestDelete?: boolean; isClosed?: boolean; closeMode?: 'keep' | 'fresh'; viewOnly?: boolean; findMyPhotosEnabled?: boolean; showAllPhotos?: boolean }) {
  // G2 #5 (the user: "Yes but make it 10 seconds"): the switch's spinner used to
  // spin until the Organiser left; now 10 s, then "Couldn't save…".
  const { signal, clear } = makeTimeout(ORGANISER_MS);
  try {
    const res = await fetch(`${API_BASE_URL}/api/native/events/${slug}/settings`, {
      method: 'PATCH',
      headers: await authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ organiserPhone, organiserPassword, ...settings }),
      signal,
    });
    return await readAnswer(res, organiserPassword);
  } catch {
    return { error: "Couldn't save. Please check your connection and try again.", noAnswer: true };
  } finally {
    clear();
  }
}

// ⭐ ONE CHUNK of the face search (2026-11-01): pass `after` = the previous
// chunk's `next` until `next` is null. `total` comes on the first chunk only;
// `failed` = photos that could not be checked even after a retry.
export async function findMyPhotos(slug: string, selfieBase64: string, adminPhone?: string, userMobile?: string, after?: string | null, external?: AbortSignal): Promise<{ photos?: { id: string; taken_at: string; uploaded_by_name?: string; download_name?: string | null; mine?: boolean }[]; otherPhotos?: { id: string; taken_at: string; uploaded_by_name?: string; download_name?: string | null; mine?: boolean }[]; total?: number | null; checked?: number; failed?: number; next?: string | null; preparing?: number; error?: string }> {
  // MUST go through authHeaders: this route requires the login token since
  // 2026-10-08. It used a bare fetch and broke the moment the server started
  // enforcing — the exact trap the token work warned about.
  // 2026-12-05 (fix 2): a 20 s timeout per chunk + an optional Cancel signal,
  // so the search can never hang and Cancel stops the current chunk at once.
  const { signal, clear, controller } = makeTimeout(20000);
  const relay = () => controller.abort();
  if (external) { if (external.aborted) controller.abort(); else external.addEventListener('abort', relay); }
  try {
    const res = await fetch(`${API_BASE_URL}/api/native/events/${slug}/find-my-photos`, {
      method: 'POST',
      headers: await authHeaders({ 'Content-Type': 'application/json' }),
      // keep: true — the person has agreed (Agree screen, 2026-11-10): the server
      // keeps the face from this selfie for THIS event only (RULES G56), replacing
      // any earlier one. This app only ever sends a selfie after that agreement.
      body: JSON.stringify({ selfieBase64, keep: true, ...(after ? { after } : {}), ...(adminPhone ? { adminPhone } : {}), ...(userMobile ? { userMobile } : {}) }),
      signal,
    });
    const text = await res.text();
    try { return JSON.parse(text); } catch { return { error: 'Server returned an unexpected response. Please try again.' }; }
  } catch (e) {
    return { error: external && external.aborted ? '__cancelled__' : fmpNoAnswer(e) };
  } finally {
    clear();
    if (external) external.removeEventListener('abort', relay);
  }
}

// ⭐ FIND MY PHOTOS REMEMBERS YOU (2026-11-10, the user's decisions): opening
// the screen. needsSelfie: true → no kept face in this event yet (show the
// Agree screen). Otherwise the saved results — with one search by the kept
// face first on the server when new photos were scanned since the last look.
// Point 49 (c) (2026-12-18, the user: "Yes to all"): our own time limit running out
// means the server is slow — not that the phone has no connection.
function fmpNoAnswer(e: unknown): string {
  if ((e as { name?: string } | null)?.name === 'AbortError') return 'The server is taking too long. Please try again in a moment.';
  return 'Could not reach the server. Please check your connection and try again.';
}

export async function findMyPhotosOpen(slug: string): Promise<{ needsSelfie?: boolean; photos?: { id: string; taken_at: string; uploaded_by_name?: string; download_name?: string | null; mine?: boolean }[]; otherPhotos?: { id: string; taken_at: string; uploaded_by_name?: string; download_name?: string | null; mine?: boolean }[]; preparing?: number; error?: string }> {
  // 2026-12-05 (fix 2): a 20 s timeout so opening Find My Photos can't hang.
  const { signal, clear } = makeTimeout(20000);
  try {
    const res = await fetch(`${API_BASE_URL}/api/native/events/${slug}/find-my-photos`, {
      method: 'POST',
      headers: await authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ open: true }),
      signal,
    });
    const text = await res.text();
    try { return JSON.parse(text); } catch { return { error: 'Server returned an unexpected response. Please try again.' }; }
  } catch (e) {
    return { error: fmpNoAnswer(e) };
  } finally {
    clear();
  }
}

// ⭐ B9.5 (2026-11-04, the user's yes): is Find my photos ready for this event?
// Asked when the guest taps "View My Photos", before the camera opens.
// ready: false + error = "getting ready" (many photos still being scanned).
// Any failure answers ready: true — the search itself then decides.
// Point 41 (2026-12-18): the shared 10 s; before, no time limit at all.
// `noConnection` (2026-12-18, the user: "Yes to all"): the phone has no connection at all —
// the Event screen says so instead of opening Find My Photos. A slow answer (our limit) still opens.
export async function findMyPhotosReady(slug: string): Promise<{ ready: boolean; error?: string; noConnection?: boolean }> {
  const { signal, clear } = makeTimeout(QUICK_WAIT_MS);
  try {
    const res = await fetch(`${API_BASE_URL}/api/native/events/${slug}/find-my-photos`, {
      method: 'POST',
      headers: await authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ checkOnly: true }),
      signal,
    });
    const data = JSON.parse(await res.text());
    return data?.ready === false ? { ready: false, error: data.error } : { ready: true };
  } catch (e) {
    if (isNoConnection(e) && (e as { name?: string } | null)?.name !== 'AbortError') return { ready: true, noConnection: true };
    return { ready: true };
  } finally {
    clear();
  }
}

// ⭐ The Organiser's progress line in Manage Event (the user's "Yes",
// 2026-11-04): how many of the event's photos Find my photos has prepared.
// Counts only. Any failure answers null — the screen then shows no line
// (never a wrong number).
export type FindMyPhotosStatus = { enabled: boolean; ready: number; waiting: number; failed: number; total: number };
export async function getFindMyPhotosStatus(slug: string): Promise<FindMyPhotosStatus | null> {
  try {
    const data = await get(`/api/native/events/${slug}/find-my-photos-status`);
    return typeof data?.ready === 'number' && typeof data?.waiting === 'number' && typeof data?.failed === 'number'
      ? data as FindMyPhotosStatus : null;
  } catch {
    return null;
  }
}

export async function deleteAccount(phone: string): Promise<{ success?: boolean; error?: string }> {
  return del('/api/native/users/delete', { phone }, null);
}

// Notifications API
export type ServerNotification = {
  id: string;
  type: string;
  message: string;
  event_slug: string;
  event_name: string;
  photo_id: string | null;
  photo_ids: string[] | null;
  created_at: string;
  read: boolean;
};

// Point 40 (2026-12-18, the user: "Yes to all"): the shared 10 s; null = could not
// load (no answer, a refusal, not data) — the bell then KEEPS what it shows. [Was: no
// time limit, and any failure answered [] — the list emptied to "No notifications yet."]
export async function fetchServerNotifications(slug: string): Promise<ServerNotification[] | null> {
  const { signal, clear } = makeTimeout(QUICK_WAIT_MS);
  try {
    const res = await fetch(`${API_BASE_URL}/api/native/notifications?slug=${encodeURIComponent(slug)}`, { headers: await authHeaders(), signal });
    if (!res.ok) return null;
    const data = JSON.parse(await res.text());
    return Array.isArray(data?.notifications) ? data.notifications : null;
  } catch {
    return null;
  } finally {
    clear();
  }
}

export async function markServerNotificationsRead(slug: string): Promise<void> {
  const { signal, clear } = makeTimeout(QUICK_WAIT_MS);
  try {
    await fetch(`${API_BASE_URL}/api/native/notifications`, {
      method: 'PATCH',
      headers: await authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ event_slug: slug }),
      signal,
    });
  } catch {
    // best-effort
  } finally {
    clear();
  }
}

// G2 #23 (2026-12-13, the user: "Yes"): true only when the server confirmed it;
// offline the bell keeps the notice and says "Couldn't clear…" (it used to vanish
// from the screen and come back the next time). 10 s at most.
export async function deleteServerNotification(id: string, slug: string): Promise<boolean> {
  const { signal, clear } = makeTimeout(ORGANISER_MS);
  try {
    const res = await fetch(`${API_BASE_URL}/api/native/notifications`, {
      method: 'DELETE',
      headers: await authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id, event_slug: slug }),
      signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clear();
  }
}

export async function deleteAllServerNotifications(slug: string): Promise<boolean> {
  const { signal, clear } = makeTimeout(ORGANISER_MS);
  try {
    const res = await fetch(`${API_BASE_URL}/api/native/notifications`, {
      method: 'DELETE',
      headers: await authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ event_slug: slug }),
      signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clear();
  }
}

// ⛔ WHY A PHOTO WAS MISSED DECIDES WHAT THE USER IS TOLD AND OFFERED.
// Used by BOTH the zip and the JPG download paths, on all three screens, so
// the six of them cannot drift apart on the wording or on what is retryable.
// A deleted photo can never be fetched again, so a retry for it is a button
// guaranteed to fail — device-proved 2026-10-16, when retrying one returned
// "ZIP failed: Could not find selected photos." An unreadable one is usually
// a transient storage blip and IS worth retrying.
// Returns the sentence to append (empty if nothing was skipped) and the ids
// that are actually worth retrying.
// ⛔ A PHOTO DELETED FROM THE EVENT ANSWERS 404, AND THAT IS NOT A FAILURE.
// Every download path throws `HTTP <status>` from its own non-200 check, so
// this one test classifies all of them. Without it a deleted photo lands in
// "failed" and the app offers a Retry that can only fail again — the user hit
// exactly that loop on 2026-10-16.
// ⚠ Errors from saving to disk (MediaStore, PhotoSaver) carry no HTTP code and
// correctly stay in "failed", which is what they are.
// Thrown when the USER cancelled a download, so the catch blocks can tell
// "they pressed Cancel" apart from "it failed". Shared by all three screens
// because all three have the same ZIP loop. ⚠ A cancelled request from
// `post` arrives as an AbortError and a cancelled file transfer resolves
// undefined — `isDownloadCancelled` folds all three into one question.
export class DownloadCancelled extends Error {
  constructor() { super('cancelled'); this.name = 'DownloadCancelled'; }
}

export function isDownloadCancelled(e: unknown): boolean {
  if (e instanceof DownloadCancelled) return true;
  const name = (e as { name?: string } | null)?.name;
  return name === 'AbortError' || name === 'DownloadCancelled';
}

export function isPhotoGoneError(e: unknown): boolean {
  return String((e as { message?: string } | null)?.message ?? '').includes('HTTP 404');
}

export function describeSkippedPhotos(
  missing: string[],
  unreadable: string[],
): { note: string; retryable: string[] } {
  const parts: string[] = [];
  if (missing.length > 0) {
    parts.push(`${missing.length} photo${missing.length > 1 ? 's are' : ' is'} no longer in the event.`);
  }
  if (unreadable.length > 0) {
    parts.push(`${unreadable.length} photo${unreadable.length > 1 ? 's' : ''} could not be read.`);
  }
  return { note: parts.join(' '), retryable: unreadable };
}
