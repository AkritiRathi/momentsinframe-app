// ⏱ TEMPORARY — THE TRIP LOG, app side (2026-12-12, the user: "Lets start the
// trip log"). Keeps every timing / action line on the phone until the server
// confirms it was saved, then deletes it. Reviewed after the Europe trip;
// removed after it on the user's yes (memory: project_europe_trip_test.md).
//
// ⛔ RULES (the user's):
// - Never names, phone numbers, photo ids, event codes, addresses with their
//   query strings or free error text in a line. Server addresses go in only as
//   PATTERNS (routePattern below); the server cleans everything again.
// - Never fails, never slows anything: every call is wrapped, nothing waits on it.
// - Sends only when signed in, with its OWN fetch — never lib/api.ts (whose
//   401 handling signs the person out); the server never answers 401 here.
// - ⛔ This file must never import lib/api.ts (lib/api.ts imports this one).
// - No native module that the installed build lacks (P9): only
//   expo-file-system, expo-network, expo-updates and react-native, all in
//   build 2.0.6 (0b10c70).
//
// How it keeps the lines: in memory first; written to small files in the
// app's own folder (one JSON line per row, temp file then move) every 30 s, at
// 50 lines, and when the app goes to the background. Sent every 45 s at most,
// at app open, when the connection comes back and when the app is reopened.

import { AppState, Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Network from 'expo-network';
import * as Updates from 'expo-updates';
import { API_BASE_URL } from '../constants/config';
import { getSessionToken } from './storage';

export const TRIP_PATH = '/api/upload-timing';

type Line = {
  id: string; seq: number; at: number; tz: number; net: string; st: string;
  kind: string; op?: string | null; scr?: string | null; ev?: string | null; code?: string | null;
  n?: Record<string, number>; fail?: boolean;
};
export type TripInput = {
  kind: string; op?: string | null; scr?: string | null; ev?: string | null; code?: string | null;
  n?: Record<string, number | null | undefined>; fail?: boolean;
};

const DIR = (FileSystem.documentDirectory ?? '') + 'trip-log/';
const META = DIR + 'meta.json';
const MAX_LINES = 10000;
const BATCH = 200;
const MIN_GAP_MS = 45000;
const LOGIN_BACKOFF_MS = 5 * 60000;
// ⏱ 2026-12-14 (the user: "Yes" — record app errors): 30 s → 10 s, so fewer
// lines are lost when the app stops without warning (the Samsung blank screens).
const WRITE_EVERY_MS = 10000;
// ⏱ 2026-12-14: a small "the app is open" mark — still set at the next open =
// the app stopped while in use (a freeze, a blank screen swiped away).
const ALIVE = DIR + 'alive.json';
const WRITE_AT = 50;

let started = false;
let stopped = false;
let installId = '';
let seq = 0;
let metaLoaded: Promise<void> | null = null;
let pending: Line[] = [];          // not yet on file
let fileCount = 0;                 // lines on file (estimate, for the cap)
let chain: Promise<void> = Promise.resolve();   // ONE writer at a time
let sending = false;
let lastSendAt = 0;
let backoffUntil = 0;
let sendTimer: ReturnType<typeof setTimeout> | null = null;
let writeTimer: ReturnType<typeof setTimeout> | null = null;
let net = 'unknown';
let currentScreen = '';
let lastBackgroundAt = 0;           // when the app last went to the background (fix 6)
let leftScreen = '';                // ⏱ 2026-12-14: the screen the app was left on
let savedCount: number | null = null; // the count read from meta.json (fix F, 2026-12-13)
let recounted = false;              // the files were counted for real this run (fix F)

function randomId(): string {
  let s = '';
  for (let i = 0; i < 24; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

/** Runs file work one step at a time; a failure never breaks the next step. */
function serial(work: () => Promise<void>): Promise<void> {
  chain = chain.then(work, work).catch(() => {});
  return chain;
}

function loadMeta(): Promise<void> {
  if (!metaLoaded) {
    metaLoaded = (async () => {
      try {
        await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => {});
        const info = await FileSystem.getInfoAsync(META);
        if (info.exists) {
          const m = JSON.parse(await FileSystem.readAsStringAsync(META));
          if (typeof m?.install === 'string') installId = m.install;
          if (typeof m?.seq === 'number' && isFinite(m.seq)) seq = m.seq + seq; // lines made before the load follow on
          if (typeof m?.count === 'number' && isFinite(m.count) && m.count >= 0) savedCount = m.count;
        }
      } catch { /* a fresh start */ }
      if (!installId) installId = 'a' + randomId();
      // ⏱ 2026-12-13 (overnight Q7 fix F, the user: "Yes to all"): the count of
      // lines on file is kept in this small file, so opening the app no longer
      // reads every saved file. Only when it is missing (the first open after
      // this update) are the files counted once.
      if (savedCount !== null) fileCount = savedCount;
      else {
        try {
          const files = await chunkFiles();
          let n = 0;
          for (const f of files) n += (await readChunk(f)).length;
          fileCount = n;
        } catch { /* the count is only for the cap */ }
      }
    })();
  }
  return metaLoaded;
}

async function writeAtomic(path: string, text: string): Promise<void> {
  const tmp = path + '.tmp';
  await FileSystem.writeAsStringAsync(tmp, text);
  await FileSystem.deleteAsync(path, { idempotent: true });
  await FileSystem.moveAsync({ from: tmp, to: path });
}

async function chunkFiles(): Promise<string[]> {
  try {
    const names = await FileSystem.readDirectoryAsync(DIR);
    return names.filter((n) => /^c\d+-\d+\.jsonl$/.test(n)).sort().map((n) => DIR + n);
  } catch { return []; }
}

async function readChunk(path: string): Promise<Line[]> {
  try {
    const text = await FileSystem.readAsStringAsync(path);
    const out: Line[] = [];
    for (const row of text.split('\n')) {
      if (!row) continue;
      try { const l = JSON.parse(row); if (l && typeof l.id === 'string') out.push(l); } catch { /* a bad line is skipped */ }
    }
    return out;
  } catch { return []; }
}

let chunkN = 0;
/** Moves the in-memory lines to a new file (and saves install id + sequence). */
function writePending(): Promise<void> {
  if (writeTimer) { clearTimeout(writeTimer); writeTimer = null; }
  return serial(async () => {
    await loadMeta();
    if (stopped) return;
    const batch = pending; pending = [];
    try {
      if (batch.length) {
        const name = `${DIR}c${String(Date.now()).padStart(14, '0')}-${String(chunkN++).padStart(4, '0')}.jsonl`;
        await writeAtomic(name, batch.map((l) => JSON.stringify(l)).join('\n') + '\n');
        fileCount += batch.length;
      }
    } catch {
      // Not written: keep them for next time — at most 2,000 in memory (a full
      // phone), the oldest timing lines making room first.
      pending = batch.concat(pending);
      if (pending.length > 2000) {
        const drop = new Set(pending.filter((l) => !l.fail).slice(0, pending.length - 2000).map((l) => l.id));
        pending = pending.filter((l) => !drop.has(l.id));
      }
      return;
    }
    // The lines are on file now; these two may fail without writing them twice.
    try { await trimFiles(); } catch { /* next time */ }
    try { await writeMeta(); } catch { /* next time */ }
  });
}

/** install id, line number and (fix F) the count of lines on file. */
async function writeMeta(): Promise<void> {
  await writeAtomic(META, JSON.stringify({ install: installId, seq, count: fileCount }));
}

/** Over 10,000 lines on file: the oldest TIMING lines make room; failures stay.
 *  The kept count may be out of date (the app stopped before saving it), so
 *  before anything is removed the files are counted for real (fix F). */
async function trimFiles(): Promise<void> {
  if (fileCount <= MAX_LINES) return;
  // Recounted once per app run (the kept count is exact after that); review
  // fix 2026-12-13 — not on every write while the phone sits at the cap.
  if (!recounted) {
    let real = 0;
    for (const f of await chunkFiles()) real += (await readChunk(f)).length;
    fileCount = real;
    recounted = true;
    if (fileCount <= MAX_LINES) return;
  }
  let over = fileCount - MAX_LINES;
  for (const f of await chunkFiles()) {
    if (over <= 0) break;
    const lines = await readChunk(f);
    const keep: Line[] = [];
    for (const l of lines) { if (over > 0 && !l.fail) { over--; fileCount--; } else keep.push(l); }
    if (keep.length === lines.length) continue;
    if (keep.length) await writeAtomic(f, keep.map((l) => JSON.stringify(l)).join('\n') + '\n');
    else await FileSystem.deleteAsync(f, { idempotent: true });
  }
}

async function removeSaved(ids: Set<string>): Promise<void> {
  let left = ids.size;
  for (const f of await chunkFiles()) {
    if (left <= 0) break;              // all found: the rest of the files are not read
    const lines = await readChunk(f);
    const keep = lines.filter((l) => !ids.has(l.id));
    left -= lines.length - keep.length;
    if (keep.length === lines.length) continue;
    fileCount -= lines.length - keep.length;
    if (keep.length) await writeAtomic(f, keep.map((l) => JSON.stringify(l)).join('\n') + '\n');
    else await FileSystem.deleteAsync(f, { idempotent: true });
  }
}

function device(): { device: string; os: string } {
  try {
    if (Platform.OS === 'android') {
      const c = Platform.constants as { Brand?: string; Model?: string };
      // The version people know ("16"), not the API level (Platform.Version) —
      // fix 2, 2026-12-12 (the user: "I agree with all"). No Release → the API level, said so.
      const release = (Platform.constants as { Release?: string }).Release;
      const os = release && /^\d{1,3}(\.\d{1,3}){0,2}$/.test(release) ? `Android ${release}` : `Android API ${Platform.Version}`;
      return { device: `${c.Brand ?? ''} ${c.Model ?? ''}`.trim() || 'Android', os };
    }
    return { device: Platform.OS === 'ios' && Platform.isPad ? 'iPad' : 'iPhone', os: `iOS ${Platform.Version}` };
  } catch { return { device: Platform.OS, os: Platform.OS }; }
}

function updateId(): string | null {
  try { return Updates.updateId ? Updates.updateId.slice(0, 8) : null; } catch { return null; }
}

function netWord(s: Network.NetworkState | null | undefined): string {
  try {
    if (!s) return 'unknown';
    if (s.isConnected === false || s.isInternetReachable === false) return 'none';
    if (s.type === Network.NetworkStateType.WIFI || s.type === Network.NetworkStateType.ETHERNET) return 'wifi';
    if (s.type === Network.NetworkStateType.CELLULAR) return 'cellular';
    return 'unknown';
  } catch { return 'unknown'; }
}

/** One send: the oldest lines on file (written first). Never throws. */
async function sendNow(force = false): Promise<void> {
  if (stopped || sending) return;
  if (Date.now() < backoffUntil) return;
  if (!force && Date.now() - lastSendAt < MIN_GAP_MS) { scheduleSend(); return; }
  sending = true;
  try {
    const token = await getSessionToken().catch(() => null);
    if (!token) return;                      // only when signed in
    await writePending();
    let lines: Line[] = [];
    for (const f of await chunkFiles()) {
      lines = lines.concat(await readChunk(f));
      if (lines.length >= BATCH) break;
    }
    lines = lines.slice(0, BATCH);
    if (!lines.length || stopped) return;
    lastSendAt = Date.now();
    const d = device();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    let data: { saved?: unknown; reason?: unknown; tooBig?: unknown } | null = null;
    try {
      const res = await fetch(`${API_BASE_URL}${TRIP_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ src: 'app', install: installId, device: d.device, os: d.os, upd: updateId(), lines }),
        signal: controller.signal,
      });
      data = await res.json().catch(() => null);
    } finally { clearTimeout(timer); }
    if (data?.reason === 'login') { backoffUntil = Date.now() + LOGIN_BACKOFF_MS; return; }
    // ⏱ 2026-12-13 (fix C): too large for the server to read — these lines can
    // never be saved, so they are dropped instead of being sent again for ever.
    const doneIds = data?.tooBig === true
      ? lines.map((l) => l.id)
      : Array.isArray(data?.saved) ? data!.saved.filter((x): x is string => typeof x === 'string') : [];
    if (doneIds.length) {
      const ids = new Set(doneIds);
      await serial(async () => { await removeSaved(ids); try { await writeMeta(); } catch { /* next time */ } });
      if (fileCount > 0) scheduleSend();
    }
  } catch { /* offline or anything else: the lines stay and are tried again */ }
  finally { sending = false; }
}

function scheduleSend(): void {
  if (stopped || sendTimer) return;
  const wait = Math.max(2000, MIN_GAP_MS - (Date.now() - lastSendAt));
  sendTimer = setTimeout(() => { sendTimer = null; void sendNow(); }, wait);
}

/** ⏱ 2026-12-14: saves whether the app is in use, the screen and the time. */
function markAlive(open: boolean): Promise<void> {
  return serial(async () => {
    await loadMeta();
    if (stopped) return;
    try { await writeAtomic(ALIVE, JSON.stringify({ open, at: Date.now(), scr: currentScreen || null, seq, upd: updateId() })); } catch { /* next time */ }
  });
}

/** ⏱ 2026-12-14: at app open — did the last run stop while it was in use? */
function checkLastStop(): void {
  void serial(async () => {
    await loadMeta();
    try {
      const info = await FileSystem.getInfoAsync(ALIVE);
      if (!info.exists) return;
      const a = JSON.parse(await FileSystem.readAsStringAsync(ALIVE));
      // Review fix: an app update restarts the app while it is open (Update Now) —
      // a different update id now means that restart, not a stop.
      if (a?.open === true && typeof a.at === 'number' && (a.upd ?? null) === updateId()) {
        tripLine({
          kind: 'app-open', op: 'last-stop', code: 'while-in-use', fail: true,
          scr: typeof a.scr === 'string' ? a.scr : null,
          n: { agoMs: Date.now() - a.at, lastSeq: typeof a.seq === 'number' ? a.seq : null },
        });
      }
    } catch { /* never fail */ }
  });
  // ⏱ TRIP LOG 2026-12-14 (the user: "Yes to all"): "in use" only when the app
  // really starts on screen. An iPhone can start it in the BACKGROUND (to finish
  // a background upload); marking that "in use" gave a false "stopped while in
  // use" at the next open. In the background it is marked NOT in use (so the old
  // mark is not reported twice); coming to the front marks it in use (below).
  void markAlive(AppState.currentState !== 'background');
}

function start(): void {
  if (started) return;
  started = true;
  try {
    void loadMeta();
    checkLastStop();
    Network.getNetworkStateAsync().then((s) => { net = netWord(s); }, () => {});
    Network.addNetworkStateListener((s) => {
      const before = net; net = netWord(s);
      if (before === 'none' && net !== 'none') void sendNow(true);   // back online
    });
    AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        // ⏱ 2026-12-14 (the user: "Yes to all"): the app is back — and how long it was away.
        if (lastBackgroundAt > 0 && leftScreen !== '') {
          tripLine({ kind: 'app', op: 'back', scr: leftScreen, n: { awayMs: Date.now() - lastBackgroundAt } });
          leftScreen = '';
        }
        void markAlive(true); void sendNow(true); return;
      }
      // G2 #36 (2026-12-13, the user: "Yes"): an iPhone's brief 'inactive' moment
      // (Control Centre, a banner) is NOT leaving the app — only real background counts.
      if (s !== 'background') return;
      lastBackgroundAt = Date.now();                                  // fix 6
      // ⏱ 2026-12-14 (the user: "Yes to all"): the app was left (switched away, locked).
      leftScreen = currentScreen || '-';
      tripLine({ kind: 'app', op: 'left', scr: currentScreen || null });
      void markAlive(false);                                          // 2026-12-14: left normally
      // Keep them before the app sleeps, then try ONE quick send (fix 5,
      // 2026-12-12, the user: "I agree with all"). If the phone stops it, the
      // lines stay on file and go with the next send.
      void writePending().then(() => sendNow(true), () => {});
    });
    // ⏱ 2026-12-13 (fix F): the first send waits until the first screens have
    // settled (was 5 s), so it does not compete with them while the app opens.
    setTimeout(() => { void sendNow(true); }, 15000);                 // app open
  } catch { /* never fail */ }
}

// ── public ──

/** Records one line. Never throws, never waits. Starts the queue the first time. */
export function tripLine(input: TripInput): void {
  try {
    if (stopped) return;
    start();
    const n: Record<string, number> = {};
    for (const [k, v] of Object.entries(input.n ?? {})) if (typeof v === 'number' && isFinite(v)) n[k] = v;
    seq += 1;
    pending.push({
      id: randomId(), seq, at: Date.now(), tz: -new Date().getTimezoneOffset(),
      net, st: AppState.currentState === 'background' ? 'background' : 'active', // G2 #36
      kind: input.kind, op: input.op ?? null, scr: input.scr ?? (currentScreen || null),
      ev: input.ev ? String(input.ev).slice(0, 8) : null, code: input.code ?? null,
      n, fail: !!input.fail,
    });
    if (pending.length >= WRITE_AT) void writePending();
    else if (!writeTimer) writeTimer = setTimeout(() => { writeTimer = null; void writePending(); }, WRITE_EVERY_MS);
    scheduleSend();
  } catch { /* never fail */ }
}

// ⏱ 2026-12-14 (the user: "Yes" — record app errors in the trip log, after the
// Samsung's 4 blank Event screens): an error becomes ONE line, written to file at
// once. ⛔ Never the error's own text (it can hold names or numbers): only its
// kind as a fixed word, the code word it names (a property or function name),
// and where in the app's code it happened (line + column of the app bundle).
const seenErrors = new WeakSet<object>();

function errorCode(e: unknown): string {
  try {
    const err = e as { name?: unknown; message?: unknown };
    const name = typeof err?.name === 'string' ? err.name : typeof e;
    const short = name === 'TypeError' ? 'type' : name === 'ReferenceError' ? 'ref'
      : name === 'RangeError' ? 'range' : name === 'Error' ? 'error' : 'other';
    const msg = typeof err?.message === 'string' ? err.message.slice(0, 300) : typeof e === 'string' ? e.slice(0, 300) : '';
    // Review fix (2026-12-14): the name inside the message is NOT kept — it can
    // be data (an event code, a person's name used as a key). The bundle line +
    // column below find the exact place in the code instead.
    let cat = 'other';
    if (/Maximum update depth/i.test(msg)) cat = 'max-update-depth';
    else if (/Too many re-renders/i.test(msg)) cat = 'too-many-renders';
    else if (/Rendered (fewer|more) hooks/i.test(msg)) cat = 'hooks-order';
    else if (/Invalid hook call/i.test(msg)) cat = 'invalid-hook';
    else if (/Text strings must be rendered/i.test(msg)) cat = 'text-outside-text';
    else if (/not valid as a React child/i.test(msg)) cat = 'bad-child';
    else if (/out of memory/i.test(msg)) cat = 'out-of-memory';
    else if (/Cannot read propert/i.test(msg)) cat = 'read';
    else if (/is not a function/i.test(msg)) cat = 'not-function';
    else if (/is not defined/i.test(msg)) cat = 'not-defined';
    else if (/undefined is not an object|null is not an object/i.test(msg)) cat = 'not-object';
    return `${short}-${cat}`.slice(0, 32);
  } catch { return 'unknown'; }
}

/** The first line:column of the app bundle in the error's stack (numbers only). */
function stackPos(e: unknown): { line?: number; col?: number } {
  try {
    const stack = (e as { stack?: unknown })?.stack;
    if (typeof stack !== 'string') return {};
    // Review fix: the first line is the message (free text) — never read it.
    // A stack line ends "…:line:column" or "…:line:column)".
    const frames = stack.split('\n').slice(1).join('\n');
    const m = frames.match(/:(\d+):(\d+)\)?[ \t]*$/m);
    return m ? { line: Number(m[1]), col: Number(m[2]) } : {};
  } catch { return {}; }
}

/** Records an app error (where: 'render' — a screen could not be drawn; 'js' /
 *  'js-fatal' — any other uncaught error). Written to file at once. Never throws. */
export function tripError(where: string, e: unknown, fatal = false): Promise<void> {
  try {
    if (e && typeof e === 'object') {
      if (seenErrors.has(e)) return Promise.resolve();
      seenErrors.add(e);
    }
    const p = stackPos(e);
    tripLine({ kind: 'error', op: where, code: errorCode(e), fail: true, n: { fatal: fatal ? 1 : 0, line: p.line, col: p.col } });
    return writePending();
  } catch { return Promise.resolve(); }
}

/** ⏱ 2026-12-14: watches every uncaught error, then hands it on unchanged to
 *  React Native's own handler — the app behaves exactly as before. */
export function installTripErrorHandler(): void {
  try {
    const EU = (globalThis as { ErrorUtils?: { getGlobalHandler?: () => (e: unknown, f?: boolean) => void; setGlobalHandler?: (h: (e: unknown, f?: boolean) => void) => void } }).ErrorUtils;
    if (!EU?.getGlobalHandler || !EU.setGlobalHandler) return;
    const before = EU.getGlobalHandler();
    if ((before as { __trip?: boolean }).__trip) return;
    const handler = (e: unknown, isFatal?: boolean) => {
      let done = false;
      const pass = () => { if (done) return; done = true; try { before(e, isFatal); } catch { /* as before */ } };
      if (isFatal) {
        // A fatal error ends the app: give the line up to 1.5 s to reach the file first.
        void tripError('js-fatal', e, true).then(pass, pass);
        setTimeout(pass, 1500);
      } else {
        void tripError('js', e, false);
        done = true;
        before(e, isFatal); // review fix: not wrapped — if it throws, React Native's own fallback runs as before
      }
    };
    (handler as { __trip?: boolean }).__trip = true;
    EU.setGlobalHandler(handler);
  } catch { /* never fail */ }
}

/** True when the app went to the background after `since` (a call that spanned
 *  the phone being locked is not a real failure — fix 6). */
export function wentToBackgroundSince(since: number): boolean {
  return lastBackgroundAt >= since;
}

/** The screen now shown (from app/_layout.tsx), used as the default screen of later lines. */
export function tripScreen(name: string): void {
  try {
    currentScreen = name;
    tripLine({ kind: 'screen', op: 'open', scr: name });
    if (AppState.currentState !== 'background') void markAlive(true); // review fix: the stop names the screen it happened on
  } catch { /* never fail */ }
}

/** Delete Account, before asking the server: no send meanwhile. */
export function pauseTripLog(): void {
  try { stopped = true; if (sendTimer) { clearTimeout(sendTimer); sendTimer = null; } } catch { /* never fail */ }
}

/** Delete Account refused or failed: the account still exists — carry on. */
export function resumeTripLog(): void {
  try { stopped = false; scheduleSend(); } catch { /* never fail */ }
}

/** Delete Account done: empty everything on the phone, then start afresh. */
export async function clearTripLog(): Promise<void> {
  try {
    stopped = true;
    if (sendTimer) { clearTimeout(sendTimer); sendTimer = null; }
    if (writeTimer) { clearTimeout(writeTimer); writeTimer = null; }
    pending = [];
    backoffUntil = 0; // a new account must not wait for the old one's "not signed in"
    await serial(async () => {
      await FileSystem.deleteAsync(DIR, { idempotent: true });
      fileCount = 0; installId = ''; seq = 0; metaLoaded = null;
      savedCount = null; recounted = false;   // fix F: the old account's count is not carried over (review fix)
    });
  } catch { /* never fail */ }
  stopped = false;
}

// Fixed words of the server's addresses. Any other part (an event code, a
// photo id, a slug) becomes [x]; anything after ? is dropped.
// + review-login (G2 #40, 2026-12-13, the user: "Yes"): the master's Review login calls showed as [x].
const FIXED = new Set(('allowed-guests api change-password check check-admin coadmins cron decision delete download download-photo download-url download-zip e email event-count events exists extend face-scan find-my-photos find-my-photos-status guests join join-user joined-guests login logout lookup my-events name native notifications organiser otp photo-urls photos prepare-zip privacy purge-notifications recycle-bin register reports reset-password review-login send settings setup status terms upload upload-timing upload-url users verify webhook whatsapp whitelist zip-email zip-order').split(' '));

/** A server address → its pattern, e.g. "/api/native/events/ab12cd/photos?x=1" → "/api/native/events/[x]/photos". */
export function routePattern(address: string): string {
  try {
    const path = address.split('?')[0].split('#')[0].replace(/^https?:\/\/[^/]+/, '');
    return path.split('/').map((p) => (p === '' || FIXED.has(p) ? p : '[x]')).join('/').slice(0, 48) || '/';
  } catch { return 'other'; }
}

/** An upload line's result as a short code (same as the server's uploadCode):
 *  status + how many tries failed + the HTTP status. Never the error text.
 *  Since 2026-12-14 also the first failed try's fixed word (failWord) — the
 *  server's own uploadCode (old-shape lines only) does not add it. */
export function uploadCode(status: unknown, err: unknown): string {
  const st = typeof status === 'string' ? status.slice(0, 12) : 'unknown';
  if (typeof err !== 'string' || !err) return st;
  const parts = err.split(' / ').map((p) => p.trim());
  const http = parts.find((p) => /^HTTP \d{3}$/.test(p));
  const tries = parts.filter((p) => !/^HTTP \d{3}$/.test(p));
  // 2026-12-14 (the user: "Yes"): the FIRST failed try's reason, when it is one of
  // failWord's fixed words (older lines carry a raw code: left out, as before).
  const word = tries.find((p) => (FAIL_WORDS as readonly string[]).includes(p));
  return `${st}-f${tries.length}${word ? '-' + word : ''}${http ? '-h' + http.slice(5) : ''}`.slice(0, 32);
}

// ⏱ 2026-12-14 (the user: "Yes" — record WHY an upload send failed, iPhone and
// Android): the error turned into ONE fixed word. ⛔ Never the error's own text.
// The iPhone always reports the code ERR_FILESYSTEM_CANNOT_UPLOAD; the real
// reason is only in its message (expo-file-system EXSessionUploadTaskDelegate.m),
// so both are read here — and only matched, never kept.
export const FAIL_WORDS = ['timeout', 'no-internet', 'connection-lost', 'cancelled', 'other'] as const;
export function failWord(e: unknown): string {
  try {
    const x = e as { code?: unknown; message?: unknown };
    const s = `${typeof x?.code === 'string' ? x.code : ''} ${typeof x?.message === 'string' ? x.message : typeof e === 'string' ? e : ''}`.slice(0, 600);
    if (/-1001\b|timed out|timeout|SocketTimeout/i.test(s)) return 'timeout';
    if (/-1009\b|offline|not connected|Unable to resolve host|UnknownHost|No address associated|ENETUNREACH/i.test(s)) return 'no-internet';
    if (/-1005\b|connection was lost|connection reset|ECONNRESET|broken pipe|connection abort|unexpected end of stream/i.test(s)) return 'connection-lost';
    if (/-999\b|cancel/i.test(s)) return 'cancelled';
    return 'other';
  } catch { return 'other'; }
}
