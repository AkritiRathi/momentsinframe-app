import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  KeyboardAvoidingView, Platform, ScrollView, StatusBar, ActivityIndicator, BackHandler,
} from 'react-native';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useState, useEffect, useRef, useCallback } from 'react';
import { saveUserProfile, getUserProfile, getSessionToken } from '../../lib/storage';
import { registerUser, lookupUsers, sendOtp, verifyOtp, changeUserName, isNoConnection, codeSendProblem, NO_CONNECTION, TRY_AGAIN_SOON } from '../../lib/api';
import { NAME_MAX, lettersOnly, titleCase, sameName, splitName } from '../../lib/nameRules';
import { Colors } from '../../constants/colors';
import { Typography } from '../../constants/typography';
import { useAlert } from '../../lib/useAlert';
import * as Linking from 'expo-linking';
import { PRIVACY_URL, TERMS_URL } from '../../constants/config';
import { BackArrow } from '../../components/NavIcons';
import { PAGE_BUTTON, PAGE_BUTTON_TEXT } from '../../constants/buttons';
import { ScaledSheet, sz } from '../../constants/scale';
import { tripLine } from '../../lib/tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip

type Step = 'phone' | 'details';

// Name rules (letters only, 15 per box, "Mary Jane" on save): the shared lib/nameRules.ts (2026-12-10).

export default function NameEntryScreen() {
  const router = useRouter();
  const { showAlert, alertOverlay } = useAlert();

  const [step, setStep] = useState<Step>('phone');
  const [mobile, setMobile] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [otp, setOtp] = useState('');
  const [isExisting, setIsExisting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // The number whose code was already accepted: a code works only once, so a
  // second try after a failed save must not ask the server to check it again.
  const verifiedFor = useRef<string | null>(null);
  // A returning person's name as the account holds it (2026-12-10) — '' for a new person.
  const accountName = useRef('');
  // ⭐ CONSENT (2026-11-02, the user's yes): no login until the box under the
  // code is ticked. Starts unticked every time this screen opens.
  const [agreed, setAgreed] = useState(false);

  // ⭐ RENEW MODE (2026-10-30, the user's yes): `renew=renew` from the Home
  // screen's "Renew now", `renew=expired` when the server refused the login.
  // ⏸ UNUSED since 2026-11-27: nothing sends `renew=expired` any more — a
  // refused login now opens this page plainly (lib/api.ts handleUnauthorised).
  // Left in place for the pre-launch tidy-up (project_prelaunch_tidyup.md).
  // The user's own number is filled in and locked — this is a new code for the
  // same person, not a different login. The user still taps Go (no code is
  // sent without a tap).
  const { renew } = useLocalSearchParams<{ renew?: string }>();
  const renewMode = renew === 'renew' || renew === 'expired';
  const [renewNumberLocked, setRenewNumberLocked] = useState(false);
  useEffect(() => {
    if (!renewMode) return;
    getUserProfile().then(p => {
      if (p?.mobile) { setMobile(p.mobile); setRenewNumberLocked(true); }
    }).catch(() => {});
  }, [renewMode]);

  // ⭐ 2026-12-15 (the user: "can we just have a text under the OTP input box … and add a back
  // arrow on the top left" → "Yes to all"): after the code was sent, ← goes back to the number
  // step on this same screen. Not while the code is being checked (the check would still finish
  // for the OLD number), and not when the number is locked (renewing a login).
  // Everything about the old number is cleared, the consent tick too (it starts unticked —
  // a different number may be a different person; the user: "1. Yes").
  const canGoBack = step === 'details' && !renewNumberLocked;
  function goBackToNumber() {
    if (submitting) return;
    tripLine({ kind: 'button', op: 'signin-back', scr: '(auth)/name-entry' }); // ⏱ TRIP LOG
    setStep('phone');
    setOtp('');
    setFirstName('');
    setLastName('');
    setIsExisting(false);
    setAgreed(false);
    accountName.current = '';
    verifiedFor.current = null;
  }
  // The phone's own Back on the code step does the same as ← (the user: "2. Yes"). Only while
  // THIS screen is in front (review fix): with the Privacy / Terms page open on top, Back must
  // close that page, not reset the sign-in behind it.
  useFocusEffect(
    useCallback(() => {
      if (!canGoBack) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        goBackToNumber();
        return true;
      });
      return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [canGoBack, submitting])
  );

  async function handleContinue() {
    tripLine({ kind: 'button', op: 'signin-go', scr: '(auth)/name-entry' }); // ⏱ TRIP LOG
    // 2026-12-10 (the user's "Yes"): an Indian mobile number starts with 6-9 - the same rule as the
    // server (onealbum-trial src/lib/sign-in-number.ts); 0-5 used to reach the server and show
    // "Could not send OTP", which could never work.
    // ⭐ 2026-12-13 (the user: "Yes to all"): also exactly the Apple review number 5000000000
    // (server sign-in-number.ts REVIEW_NUMBER); every other 0-5 number still refused.
    if (!/^[6-9]\d{9}$/.test(mobile.trim()) && mobile.trim() !== '5000000000') {
      showAlert('Invalid number', 'Please enter a valid 10-digit mobile number.');
      return;
    }
    setLoading(true);
    try {
      const phone10 = mobile.trim();
      const phone91 = `91${phone10}`;

      const [lookupResult] = await Promise.all([
        lookupUsers([phone10]),
        sendOtp(phone91),
      ]);

      const existing = lookupResult.registered.includes(phone10);
      setIsExisting(existing);
      accountName.current = '';

      // ⭐ 2026-12-10 (the user: "if user is already registered then the First and the Last name box
      // should be filled with their name but not locked so they can change it if they want" → "1. Yes").
      // The boxes stay editable; the name on the account is kept here to see whether it was changed.
      if (existing) {
        const userRecord = lookupResult.users.find(u => u.phone === phone10);
        if (userRecord?.name) {
          accountName.current = userRecord.name;
          const parts = splitName(userRecord.name);
          setFirstName(parts.first);
          setLastName(parts.last);
        }
      }

      setStep('details');
    } catch (err) {
      // G2 #11 (2026-12-13): no connection / WhatsApp failed / other, each said plainly.
      showAlert('Error', codeSendProblem(err, 'Could not send OTP. Please try again.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit() {
    tripLine({ kind: 'button', op: 'signin-submit', scr: '(auth)/name-entry' }); // ⏱ TRIP LOG
    // Both boxes are needed by everyone now — a returning person can change them (2026-12-10).
    if (!firstName.trim() || !lastName.trim()) {
      showAlert('Missing details', 'Please enter your first and last name.');
      return;
    }
    if (otp.length !== 6) {
      showAlert('Invalid code', 'Please enter the 6-digit code sent to your WhatsApp.');
      return;
    }
    if (!agreed) {
      showAlert('Please agree to continue', 'Please tick the box to agree to the Privacy Policy and Terms of Use.');
      return;
    }

    setSubmitting(true);
    try {
      if (verifiedFor.current !== mobile.trim() || !(await getSessionToken())) {
        verifiedFor.current = null;
        await verifyOtp(`91${mobile.trim()}`, otp.trim());
        verifiedFor.current = mobile.trim();
      }
    } catch (err: any) {
      const msg: string = err?.message ?? '';
      if (isNoConnection(err)) {
        // G2 #11: a lost connection is not a wrong code.
        showAlert("Couldn't connect", NO_CONNECTION);
      } else if (msg === TRY_AGAIN_SOON) {
        // Point 47: a crash page / the server's own "try again" is not a wrong code.
        showAlert("Couldn't check the code", TRY_AGAIN_SOON);
      } else if (msg.toLowerCase().includes('expired')) {
        showAlert('Code expired', 'This OTP has expired. Tap Resend to get a new one.');
      } else {
        showAlert('Incorrect code', 'The OTP you entered is incorrect. Please enter correct OTP.');
      }
      setSubmitting(false);
      return;
    }

    try {
      const first = titleCase(firstName);
      const last = titleCase(lastName);
      const name = `${first} ${last}`;
      const kept = accountName.current;
      // ⛔ The account first (2026-12-01): it used to go on even when it was not
      // saved, and then Home signed a new person out. Submit tries again.
      // A returning person signs in with the name the account ALREADY has; a changed
      // name then goes through the SAME change as Your Details (account + every event +
      // every photo they uploaded — users/name), never through sign-in, which would
      // change the account only (2026-12-10).
      if (!(await registerUser(mobile.trim(), kept || name))) throw new Error('the account was not saved');
      let profile = kept
        ? { firstName: splitName(kept).first, lastName: splitName(kept).last, mobile: mobile.trim() }
        : { firstName: first, lastName: last, mobile: mobile.trim() };
      let nameNotSaved = false;
      if (kept && !sameName(name, kept)) {
        let result: { success?: boolean; firstName?: string; lastName?: string } | null = null;
        try { result = await changeUserName(first, last); } catch { result = null; }
        if (result?.success && result.firstName && result.lastName) {
          profile = { firstName: result.firstName, lastName: result.lastName, mobile: mobile.trim() };
        } else {
          nameNotSaved = true;
        }
      }
      await saveUserProfile(profile);
      if (nameNotSaved) {
        // The user's wording (2026-12-10: "2. Yes"). Signed in with the old name.
        showAlert('Name not changed', "Signed in, but your new name couldn't be saved. You can change it in Your Details.",
          [{ text: 'OK', onPress: () => router.replace('/(auth)/home') }]);
        return;
      }
      router.replace('/(auth)/home');
    } catch {
      showAlert('Error', 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    tripLine({ kind: 'button', op: 'signin-resend', scr: '(auth)/name-entry' }); // ⏱ TRIP LOG
    try {
      await sendOtp(`91${mobile.trim()}`);
      showAlert('Sent', 'A new code has been sent to your WhatsApp.');
    } catch (err) {
      showAlert('Error', codeSendProblem(err, 'Could not resend OTP. Please try again.'));
    }
  }

  const isPhoneStep = step === 'phone';

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.background} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* The ← sits in the label's row (review fix: drawn on top it covered the label on
              phones with a notch, and the form could scroll under it). */}
          <View style={styles.topRow}>
            {canGoBack && (
              // Kept in place (invisible, not tappable) while the code is checked, so nothing jumps.
              <TouchableOpacity
                disabled={submitting}
                onPress={goBackToNumber}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="button"
                accessibilityLabel="Back to the number"
                style={[styles.backButton, submitting && { opacity: 0 }]}
              >
                <BackArrow style={styles.backText} />
              </TouchableOpacity>
            )}
            <Text style={[styles.appName, styles.appNameInRow]}>MomentsInFrame</Text>
          </View>
          <Text style={styles.title}>{renewMode ? (renew === 'expired' ? 'Log in again' : 'Renew your login') : "Let's get started"}</Text>
          {renewMode ? (
            <Text style={styles.renewNote}>
              {renew === 'expired'
                ? 'Your login has ended. Tap Go to get a new code on WhatsApp — your events and photos are safe.'
                : 'Tap Go to get a new code on WhatsApp. Your login will then last another 30 days.'}
            </Text>
          ) : (
            /* "Details once entered cannot be changed." REMOVED 2026-12-10 (the user: "1. Yes") — no longer true: the name can be changed at sign-in and in Your Details. */
            <View style={{ height: sz(24) }} />
          )}

          <View style={styles.form}>
            {/* Mobile number */}
            <Text style={styles.label}>ENTER WHATSAPP NUMBER FOR OTP VERIFICATION</Text>
            <View style={[styles.phoneRow, !isPhoneStep && styles.disabled]}>
              <View style={styles.countryCode}>
                <Text style={styles.countryCodeText}>🇮🇳 +91</Text>
              </View>
              <TextInput
                style={styles.phoneInput}
                placeholder=""
                placeholderTextColor="#777"
                value={mobile}
                onChangeText={setMobile}
                keyboardType="phone-pad"
                maxLength={10}
                editable={isPhoneStep && !renewNumberLocked}
              />
              {isPhoneStep && (
                <TouchableOpacity style={styles.goButton} onPress={handleContinue} disabled={loading}>
                  {loading
                    ? <ActivityIndicator color={Colors.background} size="small" />
                    : <Text style={styles.goButtonText}>Go</Text>
                  }
                </TouchableOpacity>
              )}
            </View>

            {/* First name — only shown after OTP is sent */}
            {!isPhoneStep && (
              <>
                <Text style={styles.label}>FIRST NAME</Text>
                <TextInput
                  // Editable for a returning person too (2026-12-10) — filled with their name.
                  style={styles.input}
                  placeholder="First name"
                  placeholderTextColor="#555"
                  value={firstName}
                  onChangeText={v => setFirstName(lettersOnly(v))}
                  autoCorrect={false}
                  autoCapitalize="words"
                  maxLength={NAME_MAX}
                />

                {/* Last name */}
                <Text style={styles.label}>LAST NAME</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Last name"
                  placeholderTextColor="#555"
                  value={lastName}
                  onChangeText={v => setLastName(lettersOnly(v))}
                  autoCorrect={false}
                  autoCapitalize="words"
                  maxLength={NAME_MAX}
                />
              </>
            )}

            {/* OTP */}
            {!isPhoneStep && (
              <>
                <Text style={styles.label}>VERIFICATION CODE</Text>
                <TextInput
                  style={styles.input}
                  placeholder="6-digit code from WhatsApp"
                  placeholderTextColor="#555"
                  value={otp}
                  onChangeText={setOtp}
                  keyboardType="number-pad"
                  maxLength={6}
                />
                {canGoBack && (
                  <Text style={styles.backNote}>
                    Code not arrived? Check the number above. If it's wrong, tap ← at the top to go back and change it.
                  </Text>
                )}
                <TouchableOpacity onPress={handleResend} style={[styles.resendRow, canGoBack && styles.resendRowAfterNote]}>
                  <Text style={styles.resendText}>Didn't receive it? Resend →</Text>
                </TouchableOpacity>

                {/* Consent — the button stays dimmed until this is ticked */}
                <View style={styles.consentRow}>
                  <TouchableOpacity
                    onPress={() => setAgreed(a => !a)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: agreed }}
                  >
                    <View style={[styles.checkbox, agreed && styles.checkboxOn]}>
                      {agreed && <Text style={styles.checkmark}>✓</Text>}
                    </View>
                  </TouchableOpacity>
                  <Text style={styles.consentText} onPress={() => setAgreed(a => !a)}>
                    By continuing you agree to our{' '}
                    <Text style={styles.consentLink} onPress={() => router.push({ pathname: '/(auth)/legal', params: { doc: 'privacy' } })}>Privacy Policy</Text>
                    {' '}and{' '}
                    <Text style={styles.consentLink} onPress={() => router.push({ pathname: '/(auth)/legal', params: { doc: 'terms' } })}>Terms of Use</Text>
                  </Text>
                </View>
              </>
            )}

            {/* Button — only shown after Go is pressed */}
            {!isPhoneStep && (
              <TouchableOpacity style={[styles.button, !agreed && styles.buttonDimmed]} onPress={handleSubmit} disabled={submitting}>
                {submitting
                  ? <ActivityIndicator color={Colors.background} />
                  : <Text style={styles.buttonText}>{isExisting ? 'Enter →' : 'Get started →'}</Text>
                }
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      {alertOverlay}
    </View>
  );
}

const styles = ScaledSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  container: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 64, paddingBottom: 40 },
  appName: { fontSize: 13, fontWeight: '700', color: Colors.accent, letterSpacing: 1.5, marginBottom: 16, textTransform: 'uppercase' },
  title: { fontSize: 30, fontWeight: '800', color: Colors.white, lineHeight: 36, marginBottom: 10 },
  // ⏸ DEAD 2026-12-10 — review after 2027-02-10; delete ONLY after the user confirms (its line was removed).
  warning: { fontSize: 13, fontWeight: '700', color: Colors.accent, marginBottom: 24 },
  renewNote: { fontSize: 14, color: Colors.textMuted, lineHeight: 20, marginBottom: 24 },
  form: { marginTop: 8 },
  label: { ...Typography.inputLabel, color: Colors.accent, marginBottom: 8 },
  input: {
    backgroundColor: Colors.card,
    borderWidth: 1.5,
    borderColor: Colors.inputBorder,
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    color: Colors.white,
    marginBottom: 20,
  },
  // ⏸ DEAD 2026-12-10 — review after 2027-02-10; delete ONLY after the user confirms (the name boxes are no longer locked).
  inputDisabled: { opacity: 0.35 },
  disabled: { opacity: 0.35 },
  phoneRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  countryCode: {
    backgroundColor: Colors.card,
    borderWidth: 1.5,
    borderColor: Colors.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  countryCodeText: { fontSize: 15, color: Colors.white },
  phoneInput: {
    flex: 1,
    backgroundColor: Colors.card,
    borderWidth: 1.5,
    borderColor: Colors.inputBorder,
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    color: Colors.white,
  },
  mobileHint: { fontSize: 13, fontWeight: '700', color: Colors.accent, marginBottom: 20 },
  resendRow: { alignItems: 'flex-end', marginTop: -12, marginBottom: 20 },
  resendText: { fontSize: 13, color: Colors.accent, fontWeight: '600' },
  // 2026-12-15: the note under the code box, and the ← at the top left (Organiser login's look).
  backNote: { fontSize: 13, lineHeight: 19, color: Colors.textMuted, marginTop: -12, marginBottom: 8 },
  resendRowAfterNote: { marginTop: 0 },
  topRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  appNameInRow: { marginBottom: 0 },
  backButton: { marginRight: 12 },
  backText: { fontSize: 24, lineHeight: 26, color: Colors.textMuted },
  button: {
    backgroundColor: Colors.accent,
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    marginTop: 4,
    borderColor: Colors.accent, ...PAGE_BUTTON,
  },
  buttonText: { ...Typography.buttonText, color: Colors.background, ...PAGE_BUTTON_TEXT },
  buttonDimmed: { opacity: 0.4 },
  consentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 20 },
  checkbox: {
    width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: Colors.accent,
    alignItems: 'center', justifyContent: 'center', marginTop: 1,
  },
  checkboxOn: { backgroundColor: Colors.accent },
  checkmark: { color: Colors.background, fontSize: 14, fontWeight: '800', lineHeight: 16 },
  consentText: { flex: 1, fontSize: 13, lineHeight: 20, color: Colors.textMuted },
  consentLink: { color: Colors.accent, fontWeight: '700', textDecorationLine: 'underline' },
  goButton: {
    backgroundColor: Colors.accent,
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 48,
  },
  goButtonText: { ...Typography.buttonText, color: Colors.background, fontSize: 15 },
});
