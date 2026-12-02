import * as SecureStore from 'expo-secure-store';

const ORGANISER_PASSWORD_KEY = 'organiser_password';
const ORGANISER_SAVED_AT_KEY = 'organiser_saved_at';

const SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours

export async function saveOrganiserSession(password: string): Promise<void> {
  await SecureStore.setItemAsync(ORGANISER_PASSWORD_KEY, password);
  await SecureStore.setItemAsync(ORGANISER_SAVED_AT_KEY, Date.now().toString());
}

// Returns password if session is within 24 hours, null if expired or not set.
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
