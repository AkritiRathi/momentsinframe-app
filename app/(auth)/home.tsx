import {
  View, Text, TouchableOpacity, StyleSheet, Modal,
  ActivityIndicator, Dimensions, TextInput, BackHandler,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { useEffect, useCallback, useState, useRef } from 'react';
import * as Updates from 'expo-updates';
import * as Application from 'expo-application';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getUserProfile, clearUserProfile, UserProfile, getSessionExpiry, saveUserProfile } from '../../lib/storage';
import { Colors } from '../../constants/colors';
import { Typography } from '../../constants/typography';
import { useAlert } from '../../lib/useAlert';
import * as Linking from 'expo-linking';
import { PRIVACY_URL, TERMS_URL } from '../../constants/config';
import { checkWhitelist, checkUserStatus, deleteAccount, organiserLogin, logoutUser, getOrganiserEventCount, getMyName } from '../../lib/api';
import { NavRow, ExpandRow, SubRow } from '../../components/SettingsRows';
import YourDetailsPage from '../../components/YourDetailsPage';
import { tripLine, pauseTripLog, resumeTripLog, clearTripLog } from '../../lib/tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip
import { Image as ExpoImage } from 'expo-image';

import { Chevron } from '../../components/NavIcons';
import { WaitCover } from '../../components/WaitLine';
import { QUICK_WAIT_MS, NO_CONNECTION } from '../../lib/api';
import AppIcon from '../../components/AppIcons';
import { POPUP_BUTTON, POPUP_BUTTON_TEXT } from '../../constants/buttons';
import { ScaledSheet, sz } from '../../constants/scale';
// ⭐ 2026-12-12 ([thumb-cache-name], the user: "on logout and Delete account
// only" → "Yes for all"): empty the app's photo store (small + full-screen
// copies) when the person logs out or deletes the account, so no event photos
// stay behind on a phone that is handed over. A failure is ignored — Log out
// and Delete Account always finish. The automatic sign-outs do NOT call this.
async function clearPhotoStore(): Promise<void> {
  try { await ExpoImage.clearMemoryCache(); } catch { /* never stops the sign-out */ }
  try { await ExpoImage.clearDiskCache(); } catch { /* never stops the sign-out */ }
}

// F-b (2026-12-11): the last "is this number an Organiser?" answer seen on this phone.
const LAST_WHITELIST_KEY = 'last_whitelist_answer';

export default function HomeScreen() {
  const router = useRouter();
  const { showAlert, alertOverlay } = useAlert();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isWhitelisted, setIsWhitelisted] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  // Privacy & Terms slide-open row: closed whenever Home is opened afresh.
  // (The turning › now lives in the shared ExpandRow, components/SettingsRows.tsx.)
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [userDetailsVisible, setUserDetailsVisible] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [dropPos, setDropPos] = useState({ top: 0, right: 0 });
  const [deletePasswordVisible, setDeletePasswordVisible] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletePasswordError, setDeletePasswordError] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  // Points 44 + 46 (2026-12-18, the user: "Yes to all"): a cover while the update
  // downloads ("Updating…") and while the account is deleted ("Deleting your
  // account…"). Neither can be stopped half-way, so no Cancel, and Android Back waits.
  const [busyCover, setBusyCover] = useState<string | null>(null);
  useEffect(() => {
    if (!busyCover) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [busyCover]);
  const gearRef = useRef<TouchableOpacity>(null);
  // ⭐ LOGIN-ENDS STRIP (2026-10-30, the user: option D, "3", "Only on the
  // Welcome <name> screen/Home screen"): from 3 days before this device's
  // 30-day login ends, a strip under "Welcome" offers Renew now. Shown here ONLY.
  const [loginEndsAt, setLoginEndsAt] = useState<Date | null>(null);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        getSessionExpiry().then(iso => {
          const at = iso ? new Date(iso) : null;
          const msLeft = at ? at.getTime() - Date.now() : -1;
          setLoginEndsAt(at && msLeft > 0 && msLeft <= 3 * 24 * 60 * 60 * 1000 ? at : null);
        }).catch(() => setLoginEndsAt(null));
        const p = await getUserProfile();
        if (!p?.mobile) { setProfile(p); return; }

        // Show name immediately from local storage, then verify in background
        setProfile(p);

        const [status, whitelistResult, accountName] = await Promise.all([
          checkUserStatus(p.mobile).catch(() => ({ active: true })),
          // ⭐ 2026-12-11 (the user: "Yes to both" — F-b): a check that could not be
          // answered (no connection, or the server's "try again") uses the LAST answer
          // saved on this phone instead of "no", so Organiser login does not vanish
          // offline. Saved in AsyncStorage, which Log out / sign-out clear. Only shows
          // the button — the server still checks everything.
          checkWhitelist(p.mobile)
            .then(async (r: any) => {
              if (r && !r.error && typeof r.whitelisted === 'boolean') {
                await AsyncStorage.setItem(LAST_WHITELIST_KEY, r.whitelisted ? '1' : '0').catch(() => {});
                return { whitelisted: r.whitelisted };
              }
              throw new Error('not answered');
            })
            .catch(async () => ({ whitelisted: (await AsyncStorage.getItem(LAST_WHITELIST_KEY).catch(() => null)) === '1' })),
          getMyName().catch(() => null),
        ]);

        // ⛔ Only a clear "not active" signs out; an answer without it does not.
        if (status.active === false) {
          await clearUserProfile();
          // ⭐ 2026-12-11 (the user: "Yes" — h5): also the phone's saved lists
          // (joined events, bell upload entries), exactly like Log out, so the next
          // person signing in on this phone never sees this person's lists.
          await AsyncStorage.clear();
          // ⭐ 2026-12-11 (the user: "Yes to all" — overnight report low item #7):
          // straight to sign-in, as the rest of the app does (lib/api.ts) — the old
          // '/(auth)/login' only redirected back to Home.
          router.replace('/(auth)/name-entry');
          return;
        }

        setIsWhitelisted(whitelistResult.whitelisted);

        // ⭐ 2026-12-05 (Your Details test step 26 failed, the user's "Yes"): Home
        // also reads the name the ACCOUNT holds, so a name changed on another phone
        // or browser shows here too; if it cannot be read, the saved name stays.
        if (accountName && (accountName.firstName !== p.firstName || accountName.lastName !== p.lastName)) {
          const next = { ...p, firstName: accountName.firstName, lastName: accountName.lastName };
          setProfile(next);
          saveUserProfile(next).catch(() => { /* shown now; saved again next time */ });
        }
      })();
    }, [])
  );

  async function checkForUpdates() {
    setSettingsVisible(false);
    await new Promise(r => setTimeout(r, 300));
    if (__DEV__) {
      showAlert('Updates disabled', 'Update checks only work in the built app, not in Expo Go.');
      return;
    }
    setCheckingUpdate(true);
    try {
      // The check gets the shared 10 s (point 44); no answer → the message below.
      const result = await Promise.race([
        Updates.checkForUpdateAsync(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), QUICK_WAIT_MS)),
      ]);
      if (result.isAvailable) {
        showAlert(
          'Update available',
          'A new version is ready. The app will restart to apply it.',
          [
            {
              text: 'Update Now',
              onPress: async () => {
                // Point 44: "Updating…" while it downloads; a failure is said, in the
                // launch screen's own words (app/_layout.tsx).
                setBusyCover('Updating…');
                try {
                  await Updates.fetchUpdateAsync();
                  await Updates.reloadAsync();
                } catch {
                  setBusyCover(null);
                  showAlert('Download failed', 'Download failed. Please check your connection and try again.');
                }
              },
            },
            { text: 'Later', style: 'cancel' },
          ]
        );
      } else {
        showAlert('Up to date', 'You already have the latest version.');
      }
    } catch {
      showAlert('Error', 'Could not check for updates. Make sure you are connected to the internet.');
    } finally {
      setCheckingUpdate(false);
    }
  }

  // null = could not check. ⛔ FAILS CLOSED (2026-11-02, the user's yes): it
  // used to `.catch(() => 0)`, so a failed request let an Organiser with
  // events log out or delete the account.
  async function checkOrganiserHasEvents(): Promise<number | null> {
    if (!profile?.mobile) return 0;
    return getOrganiserEventCount(profile.mobile).catch(() => null);
  }

  function showCouldNotCheck() {
    showAlert("Couldn't check your events", 'Please check your connection and try again.');
  }

  // The Logout steps (moved unchanged out of the old small Your Details box,
  // 2026-12-05): the Organiser-events check, then "Log out?".
  async function handleLogoutPress() {
    setUserDetailsVisible(false);
    const eventCount = await checkOrganiserHasEvents();
    if (eventCount === null) { showCouldNotCheck(); return; }
    if (eventCount > 0) {
      showAlert('Cannot Log Out', `You have ${eventCount} event${eventCount !== 1 ? 's' : ''}. Please delete all your events before logging out.`);
      return;
    }
    setTimeout(() => {
      // ⭐ "Log out from all devices" (2026-10-30, the user's yes):
      // also ends this number's login on every other phone and
      // browser. Main buttons first, Cancel last (app convention).
      const finishLocalLogout = async () => {
        await clearUserProfile();
        await AsyncStorage.clear();
        await clearPhotoStore();
        router.replace('/(auth)/name-entry');
      };
      showAlert(
        'Log out?',
        // Wording 2026-11-27 (the user's "Yes"): Log out only ends the sign-in — the
        // person stays in their events and Admin roles (server logout route, since 031ff45).
        'You will be logged out on this phone. You stay in all your events and keep any Admin roles — log in again with the same number to carry on.\n\n"Log out from all devices" also logs you out on your other phones and browsers.',
        [
          {
            text: 'Log out', onPress: async () => {
              const profile = await getUserProfile();
              if (profile?.mobile) await logoutUser(profile.mobile).catch(() => false);
              await finishLocalLogout();
            },
          },
          {
            text: 'Log out from all devices', onPress: async () => {
              const profile = await getUserProfile();
              const ok = profile?.mobile ? await logoutUser(profile.mobile, true).catch(() => false) : false;
              if (!ok) {
                // Stay logged in here, so they can try again.
                setTimeout(() => showAlert(
                  'Could not log out other devices',
                  'Please check your connection and try again. If your login has ended, renew it first.',
                ), 300);
                return;
              }
              await finishLocalLogout();
            },
          },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
    }, 300);
  }

  async function handleDeleteAccountPress() {
    setUserDetailsVisible(false);
    const eventCount = await checkOrganiserHasEvents();
    if (eventCount === null) { showCouldNotCheck(); return; }
    if (eventCount > 0) {
      showAlert('Cannot Delete Account', `You have ${eventCount} event${eventCount !== 1 ? 's' : ''}. Please delete all your events before deleting your account.`);
      return;
    }
    setTimeout(() => {
      if (isWhitelisted) {
        setDeletePassword('');
        setDeletePasswordError('');
        setDeletePasswordVisible(true);
      } else {
        showDeleteConfirmation();
      }
    }, 300);
  }

  function showDeleteConfirmation() {
    showAlert(
      'Delete Account',
      'You will be removed from all events, Admin roles, and Organiser access. Your photos will remain but show as Unknown User. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive', onPress: async () => {
            const p = await getUserProfile();
            if (!p) return;
            // ⛔ Only sign out locally once the SERVER confirms the delete
            // (2026-11-02). It ignored the answer, so a refused or failed
            // delete still cleared the phone as if the account were gone.
            let result: { success?: boolean; error?: string } | undefined;
            tripLine({ kind: 'button', op: 'delete-account' }); // ⏱ TRIP LOG
            pauseTripLog(); // ⏱ TRIP LOG: no send while the account is being deleted
            // Point 46: a cover while it runs (no time limit — a delete is never cut off).
            // No answer, or not a usable one: the server MAY have deleted it, so say
            // "Couldn't confirm" — never "not deleted". [Was: "Something went wrong /
            // Your account was not deleted. Please try again."]
            setBusyCover('Deleting your account…');
            try {
              result = await deleteAccount(p.mobile);
            } catch {
              result = { error: '', noAnswer: true } as typeof result & { noAnswer: true };
            } finally {
              setBusyCover(null);
            }
            if ((result as { noAnswer?: boolean } | undefined)?.noAnswer) {
              resumeTripLog(); // ⏱ TRIP LOG
              showAlert("Couldn't confirm", "Couldn't confirm your account was deleted. Please check your connection and try again.");
              return;
            }
            if (!result?.success) {
              resumeTripLog(); // ⏱ TRIP LOG: the account still exists
              showAlert('Account not deleted', result?.error ?? 'Please try again.');
              return;
            }
            await clearTripLog(); // ⏱ TRIP LOG: the account is gone — empty the phone's lines too
            await clearUserProfile();
            await AsyncStorage.clear();
            await clearPhotoStore();
            router.replace('/(auth)/name-entry');
          },
        },
      ]
    );
  }

  async function handleDeletePasswordConfirm() {
    if (!deletePassword.trim()) {
      setDeletePasswordError('Please enter your Organiser password.');
      return;
    }
    if (!profile) return;
    setDeletingAccount(true);
    setDeletePasswordError('');
    // Point 45: the shared 10 s (organiserLogin); no answer → say so, the spinner always stops.
    let result: { success?: boolean; error?: string; noAnswer?: boolean };
    try {
      result = await organiserLogin(profile.mobile, deletePassword);
    } catch {
      result = { error: NO_CONNECTION, noAnswer: true };
    } finally {
      setDeletingAccount(false);
    }
    if (result.noAnswer) { setDeletePasswordError(result.error || NO_CONNECTION); return; }
    if (!result.success) {
      // 2026-12-04: only a wrong password says so; other refusals show the server's words.
      setDeletePasswordError(!result.error || result.error === 'Incorrect password.' ? 'Incorrect password. Please try again.' : result.error);
      return;
    }
    setDeletePasswordVisible(false);
    setTimeout(() => showDeleteConfirmation(), 300);
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Password verification modal for organiser delete */}
      <Modal
        visible={deletePasswordVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setDeletePasswordVisible(false)}
      >
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setDeletePasswordVisible(false)}>
          <View style={styles.userDetailsSheet}>
            <Text style={styles.userDetailsTitle}>Confirm Password</Text>
            <Text style={styles.userDetailsText}>Enter your Organiser password to delete your account.</Text>
            <TextInput
              style={[styles.passwordInput, deletePasswordError ? styles.passwordInputError : null]}
              placeholder="Organiser password"
              placeholderTextColor="#555"
              secureTextEntry
              value={deletePassword}
              onChangeText={v => { setDeletePassword(v); setDeletePasswordError(''); }}
              autoFocus
            />
            {!!deletePasswordError && (
              <Text style={styles.passwordErrorText}>{deletePasswordError}</Text>
            )}
            <View style={styles.userDetailsButtons}>
              <TouchableOpacity style={styles.logoutBtn} onPress={() => setDeletePasswordVisible(false)}>
                <Text style={styles.logoutBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.okBtn} onPress={handleDeletePasswordConfirm} disabled={deletingAccount}>
                {deletingAccount
                  ? <ActivityIndicator size="small" color="#0F0F0F" style={{ height: sz(18) }} />
                  : <Text style={styles.okBtnText}>Confirm</Text>
                }
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ⭐ Your Details is a full page that slides in (2026-12-05, the user's
          "Yes" to the Your Details plan) — components/YourDetailsPage.tsx.
          Logout / Delete Account: the page closes first, then the same steps
          as before (a pop-up cannot open while the page is still sliding away). */}
      <YourDetailsPage
        visible={userDetailsVisible}
        profile={profile}
        isWhitelisted={isWhitelisted}
        onClose={() => setUserDetailsVisible(false)}
        onProfileSaved={p => setProfile(p)}
        onLogout={() => { setUserDetailsVisible(false); setTimeout(() => { void handleLogoutPress(); }, 400); }}
        onDelete={() => { setUserDetailsVisible(false); setTimeout(() => { void handleDeleteAccountPress(); }, 400); }}
      />

      {/* Settings modal */}
      <Modal
        visible={settingsVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setSettingsVisible(false)}
      >
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setSettingsVisible(false)}>
          <View style={[styles.settingsSheet, { position: 'absolute', top: dropPos.top, right: dropPos.right }]}>
            <TouchableOpacity style={styles.settingsRow} onPress={checkForUpdates} disabled={checkingUpdate}>
              <View style={styles.settingsRowBody}>
                <Text style={styles.settingsRowLabel}>Check for Updates</Text>
                <Text style={styles.settingsRowSub}>Version {Updates.runtimeVersion ?? '1.0.0'} ({Application.nativeBuildVersion})</Text>
              </View>
              {checkingUpdate && <ActivityIndicator size="small" color={Colors.accent} />}
            </TouchableOpacity>
            {/* "See user details" moved to the page as "Your Details ›"
                (2026-11-07, the user's yes); the gear keeps Check for Updates. */}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Text style={styles.appName}>MomentsInFrame</Text>
          <TouchableOpacity ref={gearRef} style={styles.settingsBtn} onPress={() => {
            gearRef.current?.measure((_x, _y, width, height, pageX, pageY) => {
              setDropPos({ top: pageY + height + 4, right: Dimensions.get('window').width - pageX - width });
              setSettingsVisible(true);
            });
          }}>
            <AppIcon name="gear" style={styles.settingsIcon} />
          </TouchableOpacity>
        </View>
        <Text style={styles.heading}>
          Welcome <Text style={styles.accent}>{profile?.firstName ?? '...'}</Text> 👋
        </Text>
        {loginEndsAt && (
          <View style={styles.loginStrip}>
            <Text style={styles.loginStripText}>Your login ends {describeLoginEnd(loginEndsAt)}.</Text>
            <TouchableOpacity
              style={styles.loginStripBtn}
              onPress={() => router.push({ pathname: '/(auth)/name-entry', params: { renew: 'renew' } })}
            >
              <Text style={styles.loginStripBtnText}>Renew now</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <View style={styles.body}>
        <Text style={styles.sectionLabel}>What would you like to do?</Text>

        <TouchableOpacity style={styles.cardPrimary} onPress={() => router.push('/(auth)/join-event')}>
          <View style={[styles.iconWrap, styles.iconPrimary]}>
            <AppIcon name="camera" style={styles.iconText} color={Colors.background} />
          </View>
          <View style={styles.cardBody}>
            <Text style={styles.cardTitleDark}>Guest login</Text>
            <Text style={styles.cardDescDark}>Enter an event code to view and share photos.</Text>
          </View>
          <Chevron style={styles.arrowDark} />
        </TouchableOpacity>

        {isWhitelisted && (
        <TouchableOpacity style={styles.cardSecondary} onPress={() => router.push('/(auth)/organiser-login')}>
          <View style={[styles.iconWrap, styles.iconSecondary]}>
            <AppIcon name="clapper" style={styles.iconText} />
          </View>
          <View style={styles.cardBody}>
            <Text style={styles.cardTitleLight}>Organiser login</Text>
            <Text style={styles.cardDescLight}>Create and manage your own events.</Text>
          </View>
          <Chevron style={styles.arrowLight} />
        </TouchableOpacity>
        )}

        {/* 2026-11-07 (the user's design, like Manage Event): rows under a
            divider instead of items hidden in the ⚙️ menu. */}
        <View style={styles.homeDivider} />
        {/* ⭐ These rows are THE master look for every options list (the user,
            2026-11-10) — drawn by the shared components/SettingsRows.tsx. */}
        <NavRow label="Your Details" onPress={() => setUserDetailsVisible(true)} />
        {/* Privacy & Terms slides open (2026-11-07, the user's design); both
            open the in-app page. */}
        <ExpandRow label="Privacy & Terms" open={privacyOpen} onToggle={() => setPrivacyOpen(o => !o)}>
          <SubRow label="Privacy Policy" onPress={() => router.push({ pathname: '/(auth)/legal', params: { doc: 'privacy' } })} />
          <SubRow label="Terms of Use" onPress={() => router.push({ pathname: '/(auth)/legal', params: { doc: 'terms' } })} />
        </ExpandRow>
      </View>

      {busyCover && <WaitCover label={busyCover} />}
      {alertOverlay}
    </SafeAreaView>
  );
}

// "today at 8:16 pm IST" / "tomorrow at 8:16 pm IST" / "on 2 Nov at 8:16 pm IST"
// On INDIA'S clock, the same in every country (2026-12-17, B4 point 23, the
// user: "Yes to all") — was the phone's own clock with no "IST".
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const INDIA_OFFSET_MS = 330 * 60 * 1000; // India is +5:30 all year
function describeLoginEnd(at: Date): string {
  const t = new Date(at.getTime() + INDIA_OFFSET_MS); // read with getUTC* = India's clock
  const h24 = t.getUTCHours();
  const time = `${h24 % 12 || 12}:${String(t.getUTCMinutes()).padStart(2, '0')} ${h24 < 12 ? 'am' : 'pm'} IST`;
  const dayNo = (ms: number) => Math.floor((ms + INDIA_OFFSET_MS) / 86400000); // India's calendar day
  const diff = dayNo(at.getTime()) - dayNo(Date.now());
  if (diff === 0) return `today at ${time}`;
  if (diff === 1) return `tomorrow at ${time}`;
  return `on ${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} at ${time}`;
}

const styles = ScaledSheet.create({
  loginStrip: { marginTop: 14, backgroundColor: '#1C1C1C', borderRadius: 12, borderWidth: 1, borderColor: Colors.accent, paddingVertical: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  loginStripText: { flex: 1, fontSize: 14, color: Colors.white, lineHeight: 20 },
  loginStripBtn: { backgroundColor: Colors.accent, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12 },
  loginStripBtnText: { fontSize: 14, fontWeight: '700', color: Colors.background },
  container: { flex: 1, backgroundColor: Colors.background },

  header: {
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 20,
    borderBottomWidth: 0.5,
    borderBottomColor: '#222',
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  appName: { fontSize: 18, fontWeight: '800', color: Colors.white, letterSpacing: 0.3 },
  settingsBtn: { padding: 4 },
  settingsIcon: { fontSize: 20 },
  heading: { ...Typography.heading, color: Colors.white },
  accent: { color: Colors.accent },

  body: { flex: 1, padding: 24 },
  sectionLabel: { ...Typography.inputLabel, color: Colors.accent, marginBottom: 16 },

  cardPrimary: {
    backgroundColor: Colors.accent,
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 12,
  },
  cardSecondary: {
    backgroundColor: Colors.card,
    borderWidth: 0.5,
    borderColor: Colors.cardBorder,
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 12,
  },
  iconWrap: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  iconPrimary: { backgroundColor: 'rgba(0,0,0,0.12)' },
  iconSecondary: { backgroundColor: '#2A2A2A' },
  iconText: { fontSize: 20 },
  cardBody: { flex: 1 },
  cardTitleDark: { fontSize: 15, fontWeight: '800', color: '#0F0F0F', marginBottom: 3 },
  cardTitleLight: { fontSize: 15, fontWeight: '800', color: Colors.white, marginBottom: 3 },
  cardDescDark: { fontSize: 12, color: 'rgba(0,0,0,0.55)', lineHeight: 16 },
  cardDescLight: { fontSize: 12, color: Colors.textMuted, lineHeight: 16 },
  arrowDark: { fontSize: 24, color: 'rgba(0,0,0,0.4)' },
  arrowLight: { fontSize: 24, color: '#333' },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  settingsSheet: {
    backgroundColor: '#1C1C1C',
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: '#333',
    overflow: 'hidden',
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  settingsDivider: { height: 0.5, backgroundColor: '#333' },
  settingsRowBody: {},
  settingsRowLabel: { fontSize: 14, fontWeight: '600', color: Colors.white },
  settingsRowSub: { fontSize: 11, color: '#555', marginTop: 1 },

  userDetailsSheet: {
    position: 'absolute',
    top: '35%',
    left: 32,
    right: 32,
    backgroundColor: '#1C1C1C',
    borderRadius: 20,
    padding: 24,
  },
  userDetailsTitle: { fontSize: 17, fontWeight: '700', color: Colors.white, textAlign: 'center', marginBottom: 16 },
  userDetailsText: { fontSize: 14, color: Colors.textMuted, textAlign: 'center', marginBottom: 6 },
  userDetailsButtons: { flexDirection: 'row', gap: 12, marginTop: 24 },
  logoutBtn: {
    flex: 1,
    backgroundColor: '#2A2A2A',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    borderColor: '#2A2A2A', ...POPUP_BUTTON,
  },
  logoutBtnText: { fontSize: 15, fontWeight: '700', color: Colors.danger, ...POPUP_BUTTON_TEXT },
  okBtn: {
    flex: 1,
    backgroundColor: Colors.accent,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    borderColor: Colors.accent, ...POPUP_BUTTON,
  },
  okBtnText: { fontSize: 15, fontWeight: '700', color: '#0F0F0F', ...POPUP_BUTTON_TEXT },
  // Logout (2026-11-10, the user's "Yes for both"): dark fill, red outline,
  // bold red text. Its own piece, so the Cancel button sharing logoutBtn is unchanged.
  // paddingVertical 13 (not 14) + the 1-point outline = exactly OK's height.
  logoutOutline: { borderWidth: 1, borderColor: 'rgba(229,57,53,0.6)', paddingVertical: 13 },
  // Delete Account (2026-11-10, the user's "Yes for both"): solid red with bold
  // white text — the same look as Continue on Manage Event's Delete Event and
  // as the Delete Event button itself.
  deleteAccountBtn: { marginTop: 12, alignItems: 'center', paddingVertical: 14, backgroundColor: Colors.danger, borderRadius: 12 },
  deleteAccountBtnText: { fontSize: 15, color: '#fff', fontWeight: '800' },
  homeDivider: { height: 0.5, backgroundColor: '#333', marginTop: 20, marginBottom: 16 },
  // The row styles moved into the shared components/SettingsRows.tsx (2026-11-10).
  legalRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 16 },
  legalLink: { fontSize: 13, color: Colors.textMuted, fontWeight: '600', textDecorationLine: 'underline' },
  legalDot: { fontSize: 13, color: Colors.textMuted },
  passwordInput: {
    backgroundColor: '#2A2A2A',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    color: Colors.white,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#333',
  },
  passwordInputError: { borderColor: Colors.danger },
  passwordErrorText: { fontSize: 12, color: Colors.danger, marginTop: 6 },
});
