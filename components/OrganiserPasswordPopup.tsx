import { useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ActivityIndicator,
  TouchableWithoutFeedback, Keyboard, KeyboardAvoidingView, Platform, BackHandler,
} from 'react-native';
import { Colors } from '../constants/colors';
import HintTextInput from './HintTextInput';
import { saveOrganiserSession } from '../lib/auth';
import AppIcon from './AppIcons';
import {
  organiserSetup, organiserChangePassword, organiserResetPassword, sendOtp, verifyOtp,
  isNoConnection, codeSendProblem, NO_CONNECTION,
  TRY_AGAIN_SOON,
} from '../lib/api';
import ButtonRow from './ButtonRow';
import { POPUP_BUTTON, POPUP_BUTTON_TEXT, QUIET_BUTTON } from '../constants/buttons';
import { ScaledSheet } from '../constants/scale';

// ⭐ ONE Organiser password pop-up (2026-12-10, the user: "they should be the
// same - match it to the Your Details - its better" → "Yes"). Moved UNCHANGED
// out of components/YourDetailsPage.tsx (2026-12-05 design: Create / Change /
// Forgot — WhatsApp code → code → new password twice) so the Organiser Login's
// "Forgot password?" shows exactly the same pop-up. Used by:
//   - Your Details (Create password / Change password, and its Forgot)
//   - Organiser Login (Forgot password?, starts at 'forgot-send')
// ⛔ Drawn INSIDE the page (an absolute layer, not a Modal): Your Details is
// itself a Modal and a Modal cannot open over a sibling Modal (RULES B13).

export type PwStart = 'create' | 'change' | 'forgot-send';
type Pw = 'create' | 'change' | 'forgot-send' | 'forgot-verify' | 'forgot-reset';

export default function OrganiserPasswordPopup({ start, mobile, fullName, onClose, onSaved, onBusyChange }: {
  start: PwStart;
  mobile: string;
  // Only for Create (the account's name, as before).
  fullName?: string;
  onClose: () => void;
  // After the server saved it AND the phone's Organiser session was saved.
  onSaved: (kind: 'create' | 'change' | 'forgot') => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [pw, setPw] = useState<Pw>(start);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwOtp, setPwOtp] = useState('');
  const [show, setShow] = useState({ current: false, next: false, confirm: false });
  const [pwError, setPwError] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  useEffect(() => { onBusyChange?.(pwBusy); }, [pwBusy]);

  // Android back closes the pop-up (not while busy). Inside Your Details (a
  // Modal) this does not fire — that Modal's own back handling closes it.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!pwBusy) onClose();
      return true;
    });
    return () => sub.remove();
  }, [pwBusy, onClose]);

  function checkNewPassword(): boolean {
    if (!pwNew.trim() || !pwConfirm.trim()) { setPwError('Please fill in all fields.'); return false; }
    if (pwNew.trim().length < 6) { setPwError('New password must be at least 6 characters.'); return false; }
    if (pwNew.trim() !== pwConfirm.trim()) { setPwError('Passwords do not match.'); return false; }
    return true;
  }

  async function savePw() {
    setPwError('');
    if (pw === 'change' && !pwCurrent.trim()) { setPwError('Please fill in all fields.'); return; }
    if (!checkNewPassword()) return;
    setPwBusy(true);
    try {
      let result: { error?: string } | undefined;
      // As before: Change trimmed (old ⚙️ box); Create and Reset did not
      // (old Organiser login page) — kept exactly, so a password still matches
      // what is typed at Organiser login.
      const newPw = pw === 'change' ? pwNew.trim() : pwNew;
      if (pw === 'create') result = await organiserSetup(mobile, fullName ?? '', newPw);
      else if (pw === 'change') result = await organiserChangePassword(mobile, pwCurrent.trim(), newPw);
      else result = await organiserResetPassword(mobile, newPw);
      if (result?.error) { setPwError(result.error); return; }
      await saveOrganiserSession(newPw);
      onSaved(pw === 'create' ? 'create' : pw === 'change' ? 'change' : 'forgot');
    } catch {
      setPwError('Something went wrong. Please check your connection and try again.');
    } finally {
      setPwBusy(false);
    }
  }

  async function sendCode() {
    setPwError(''); setPwBusy(true);
    try {
      await sendOtp(`91${mobile}`);
      setPwOtp('');
      setPw('forgot-verify');
    } catch (err) {
      // G2 #11 (2026-12-13): no connection / WhatsApp failed / other.
      setPwError(codeSendProblem(err, 'Could not send OTP. Please try again.'));
    } finally {
      setPwBusy(false);
    }
  }

  async function checkCode() {
    if (pwOtp.length !== 6) { setPwError('Please enter the 6-digit code sent to your WhatsApp.'); return; }
    setPwError(''); setPwBusy(true);
    try {
      await verifyOtp(`91${mobile}`, pwOtp.trim());
      setPwNew(''); setPwConfirm('');
      setPw('forgot-reset');
    } catch (err: any) {
      const msg: string = err?.message ?? '';
      // Point 47: a crash page / the server's "try again" is not a wrong code.
      setPwError(isNoConnection(err) ? NO_CONNECTION : msg === TRY_AGAIN_SOON ? TRY_AGAIN_SOON : msg.toLowerCase().includes('expired')
        ? 'This OTP has expired. Tap Resend OTP to get a new one.'
        : 'The OTP you entered is incorrect. Please enter correct OTP.');
    } finally {
      setPwBusy(false);
    }
  }

  const eye = (key: 'current' | 'next' | 'confirm') => (
    <TouchableOpacity style={styles.pwEye} onPress={() => setShow(s => ({ ...s, [key]: !s[key] }))}>
      <AppIcon name={show[key] ? 'eyeOff' : 'eye'} />
    </TouchableOpacity>
  );

  function pwBox(value: string, set: (v: string) => void, hint: string, key: 'current' | 'next' | 'confirm', autoFocus = false) {
    return (
      <View style={styles.pwRow}>
        <HintTextInput
          containerStyle={{ flex: 1 }}
          style={styles.pwInput}
          value={value}
          onChangeText={v => { set(v); setPwError(''); }}
          hint={hint}
          secureTextEntry={!show[key]}
          autoCapitalize="none"
          autoFocus={autoFocus}
          // iPhone only (2026-12-05, the user: "why is there a pop up?????" → "Yes"):
          // tell the iPhone not to offer "Use Strong Password?" / fill these boxes.
          // (Android ignores textContentType.)
          textContentType="oneTimeCode"
          autoComplete="off"
        />
        {eye(key)}
      </View>
    );
  }

  const pwTitle = pw === 'create' ? 'Create Organiser Password'
    : pw === 'change' ? 'Change Organiser Password'
    : pw === 'forgot-send' ? 'Verify Identity'
    : pw === 'forgot-verify' ? 'Enter OTP'
    : 'Set New Password';

  return (
    <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.box}>
          <Text style={styles.pwTitle}>{pwTitle}</Text>
          {pw === 'forgot-send' && (
            <Text style={styles.pwText}>We'll send a one-time code to your registered WhatsApp number to verify it's you.</Text>
          )}
          {pw === 'forgot-verify' && (
            <>
              <Text style={styles.pwText}>Enter the 6-digit code sent to your WhatsApp number.</Text>
              <View style={styles.pwRow}>
                <HintTextInput
                  containerStyle={{ flex: 1 }}
                  style={styles.pwInput}
                  value={pwOtp}
                  onChangeText={v => { setPwOtp(v.replace(/[^0-9]/g, '')); setPwError(''); }}
                  hint="6-digit code"
                  keyboardType="number-pad"
                  maxLength={6}
                  autoFocus
                />
              </View>
            </>
          )}
          {pw === 'change' && pwBox(pwCurrent, setPwCurrent, 'Current password', 'current', true)}
          {(pw === 'create' || pw === 'change' || pw === 'forgot-reset') && (
            <>
              {pwBox(pwNew, setPwNew, 'New password', 'next', pw !== 'change')}
              {pwBox(pwConfirm, setPwConfirm, 'Confirm new password', 'confirm')}
            </>
          )}
          {!!pwError && <Text style={styles.pwError}>{pwError}</Text>}
          <ButtonRow style={styles.pwBtns}>
            <TouchableOpacity style={styles.pwCancel} disabled={pwBusy} onPress={() => { setPwError(''); onClose(); }}>
              <Text style={styles.pwCancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.pwPrimary, pwBusy && { opacity: 0.6 }]}
              disabled={pwBusy}
              onPress={pw === 'forgot-send' ? sendCode : pw === 'forgot-verify' ? checkCode : savePw}
            >
              {pwBusy
                ? <ActivityIndicator color={Colors.background} />
                : <Text style={styles.pwPrimaryText}>{pw === 'forgot-send' ? 'Send OTP' : pw === 'forgot-verify' ? 'Verify' : 'Save'}</Text>}
            </TouchableOpacity>
          </ButtonRow>
          {pw === 'change' && (
            <TouchableOpacity style={styles.pwLink} onPress={() => { setPwError(''); setPw('forgot-send'); }}>
              <Text style={styles.pwLinkText}>Forgot password?</Text>
            </TouchableOpacity>
          )}
          {pw === 'forgot-verify' && (
            <TouchableOpacity style={styles.pwLink} onPress={() => { setPwOtp(''); setPwError(''); setPw('forgot-send'); }}>
              <Text style={styles.pwLinkText}>Resend OTP</Text>
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoidingView>
    </TouchableWithoutFeedback>
  );
}

// The same look as Your Details (moved with it, values unchanged).
const styles = ScaledSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', padding: 24 },
  box: { backgroundColor: '#1C1C1C', borderRadius: 16, padding: 24, borderWidth: 0.5, borderColor: '#333' },
  pwTitle: { fontSize: 15, fontWeight: '700', color: Colors.white, marginBottom: 16 },
  pwText: { fontSize: 14, color: Colors.textMuted, lineHeight: 20, marginBottom: 12 },
  pwRow: { flexDirection: 'row', backgroundColor: '#111', borderWidth: 1, borderColor: '#333', borderRadius: 10, marginBottom: 12, alignItems: 'center' },
  pwInput: { padding: 12, fontSize: 15, color: Colors.white },
  pwEye: { padding: 12 },
  pwError: { fontSize: 13, color: '#E53935', marginBottom: 8 },
  pwBtns: { flexDirection: 'row', gap: 8, marginTop: 4 },
  pwPrimary: { flex: 1, backgroundColor: Colors.accent, borderRadius: 10, padding: 14, alignItems: 'center', borderColor: Colors.accent, ...POPUP_BUTTON },
  pwPrimaryText: { fontSize: 15, fontWeight: '700', color: Colors.background, ...POPUP_BUTTON_TEXT },
  pwCancel: { flex: 1, borderRadius: 10, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: '#333', ...POPUP_BUTTON, ...QUIET_BUTTON },
  pwCancelText: { fontSize: 15, fontWeight: '700', color: Colors.textMuted, ...POPUP_BUTTON_TEXT },
  pwLink: { alignItems: 'center', marginTop: 16 },
  pwLinkText: { fontSize: 13, fontWeight: '600', color: Colors.textMuted },
});
