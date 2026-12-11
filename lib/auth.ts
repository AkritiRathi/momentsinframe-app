import * as SecureStore from 'expo-secure-store';

const ORGANISER_PASSWORD_KEY = 'organiser_password';
const ORGANISER_SAVED_AT_KEY = 'organiser_saved_at';

// ⭐ 72 hours since 2026-12-11 (the user: "Yes" — "I want to increase the
// saved password only lasts 24 hours to around 48 or 72 hours"): an event runs
// 2–3 days. Was 24 hours (7f97e67, 2026-07-10).
const SESSION_DURATION_MS = 72 * 60 * 60 * 1000; // 72 hours

export async function saveOrganiserSession(password: string): Promise<void> {
  await SecureStore.setItemAsync(ORGANISER_PASSWORD_KEY, password);
  await SecureStore.setItemAsync(ORGANISER_SAVED_AT_KEY, Date.now().toString());
}

// Returns password if session is within 72 hours, null if expired or not set.
export async function getOrganiserPassword(): Promise<string | null> {
  const password = await SecureStore.getItemAsync(ORGANISER_PASSWORD_KEY);
  if (!password) return null;

  const savedAt = parseInt((await SecureStore.getItemAsync(ORGANISER_SAVED_AT_KEY)) ?? '0', 10);
  if (Date.now() - savedAt > SESSION_DURATION_MS) {
    await clearOrganiserSession();
    return null;
  }

  return password;
}

// ── A saved password that is no longer right ─────────────────────────────────
// ⭐ 2026-12-01, the user's yes. The Organiser changed the password on another
// phone, so the one saved here is refused. Only that password is forgotten: the
// login stays. The Organiser screens then ask for it again ((master)/_layout).
const forgottenListeners = new Set<() => void>();

/** Runs when the server refused the saved password. Returns how to stop listening. */
export function onOrganiserPasswordForgotten(listener: () => void): () => void {
  forgottenListeners.add(listener);
  return () => { forgottenListeners.delete(listener); };
}

// ⛔ Never a saved password that is not the one that was SENT: an older request
// can be answered after the new password was typed and saved.
// With nothing saved, the screens are still told: My Events keeps its own copy.
export async function forgetOrganiserPassword(sent: string): Promise<void> {
  const saved = await SecureStore.getItemAsync(ORGANISER_PASSWORD_KEY);
  if (saved && saved !== sent) return;
  if (saved) await clearOrganiserSession();
  forgottenListeners.forEach(listener => listener());
}

export async function clearOrganiserSession(): Promise<void> {
  await SecureStore.deleteItemAsync(ORGANISER_PASSWORD_KEY);
  await SecureStore.deleteItemAsync(ORGANISER_SAVED_AT_KEY);
}

// ── The saved password has run out (72 hours) ─────────────────────────────────
// ⭐ 2026-12-11 (the user: "Yes" — overnight report low item #14): ONE step for
// every Organiser screen. Before, Manage Event's buttons quietly did nothing.
// Organiser Login opens and says "Session expired / Please log in again." there,
// on a screen of its own (a message on the old screen could sit under a pop-up).
// Two loads on one screen can both find it run out at once: open Login ONCE.
let lastOpenedAt = 0;
export function openOrganiserLoginExpired(router: { replace: (href: any) => void }): void {
  if (Date.now() - lastOpenedAt < 1500) return;
  lastOpenedAt = Date.now();
  router.replace({ pathname: '/(auth)/organiser-login', params: { expired: '1' } });
}
