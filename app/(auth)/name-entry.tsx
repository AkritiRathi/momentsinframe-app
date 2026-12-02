import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  KeyboardAvoidingView, Platform, ScrollView, StatusBar, ActivityIndicator,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useState, useEffect, useRef } from 'react';
import { saveUserProfile, getUserProfile, getSessionToken } from '../../lib/storage';
import { registerUser, lookupUsers, sendOtp, verifyOtp } from '../../lib/api';
import { Colors } from '../../constants/colors';
import { Typography } from '../../constants/typography';
import { useAlert } from '../../lib/useAlert';
import * as Linking from 'expo-linking';
import { PRIVACY_URL, TERMS_URL } from '../../constants/config';

type Step = 'phone' | 'details';

// "MARY jane" -> "Mary Jane". Applied on save only, never while typing.
function toTitleCase(value: string): string {
  return value.trim().toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}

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

  async function handleContinue() {
    if (!/^\d{10}$/.test(mobile.trim())) {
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

      if (existing) {
        const userRecord = lookupResult.users.find(u => u.phone === phone10);
        if (userRecord?.name) {
          const parts = userRecord.name.split(' ');
          setFirstName(parts[0] ?? '');
          setLastName(parts.slice(1).join(' ') ?? '');
        }
      }

      setStep('details');
    } catch {
      showAlert('Error', 'Could not send OTP. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit() {
    if (!isExisting && (!firstName.trim() || !lastName.trim())) {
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
      if (msg.toLowerCase().includes('expired')) {
        showAlert('Code expired', 'This OTP has expired. Tap Resend to get a new one.');
      } else {
        showAlert('Incorrect code', 'The OTP you entered is incorrect. Please enter correct OTP.');
      }
      setSubmitting(false);
      return;
    }

    try {
      const first = toTitleCase(firstName);
      const last = toTitleCase(lastName);
      const name = `${first} ${last}`;
      // ⛔ The account first (2026-12-01): it used to go on even when it was not
      // saved, and then Home signed a new person out. Submit tries again.
      if (!(await registerUser(mobile.trim(), name))) throw new Error('the account was not saved');
      await saveUserProfile({ firstName: first, lastName: last, mobile: mobile.trim() });
      router.replace('/(auth)/home');
    } catch {
      showAlert('Error', 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    try {
      await sendOtp(`91${mobile.trim()}`);
      showAlert('Sent', 'A new code has been sent to your WhatsApp.');
    } catch {
      showAlert('Error', 'Could not resend OTP. Please try again.');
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
          <Text style={styles.appName}>MomentsInFrame</Text>
          <Text style={styles.title}>{renewMode ? (renew === 'expired' ? 'Log in again' : 'Renew your login') : "Let's get started"}</Text>
          {renewMode ? (
            <Text style={styles.renewNote}>
              {renew === 'expired'
                ? 'Your login has ended. Tap Go to get a new code on WhatsApp — your events and photos are safe.'
                : 'Tap Go to get a new code on WhatsApp. Your login will then last another 30 days.'}
            </Text>
          ) : (
            !isExisting && <Text style={styles.warning}>Details once entered cannot be changed.</Text>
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
                  style={[styles.input, isExisting && styles.inputDisabled]}
                  placeholder="First name"
                  placeholderTextColor="#555"
                  value={firstName}
                  onChangeText={v => setFirstName(v.replace(/[^a-zA-Z ]/g, ''))}
                  autoCorrect={false}
                  autoCapitalize="words"
                  maxLength={15}
                  editable={!isExisting}
                />

                {/* Last name */}
                <Text style={styles.label}>LAST NAME</Text>
                <TextInput
                  style={[styles.input, isExisting && styles.inputDisabled]}
                  placeholder="Last name"
                  placeholderTextColor="#555"
                  value={lastName}
                  onChangeText={v => setLastName(v.replace(/[^a-zA-Z ]/g, ''))}
                  autoCorrect={false}
                  autoCapitalize="words"
                  maxLength={15}
                  editable={!isExisting}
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
                <TouchableOpacity onPress={handleResend} style={styles.resendRow}>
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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  container: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 64, paddingBottom: 40 },
  appName: { fontSize: 13, fontWeight: '700', color: Colors.accent, letterSpacing: 1.5, marginBottom: 16, textTransform: 'uppercase' },
  title: { fontSize: 30, fontWeight: '800', color: Colors.white, lineHeight: 36, marginBottom: 10 },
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
  button: {
    backgroundColor: Colors.accent,
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    marginTop: 4,
  },
  buttonText: { ...Typography.buttonText, color: Colors.background },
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
