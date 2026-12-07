import { useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView, ActivityIndicator,
  TextInput, TouchableWithoutFeedback, Keyboard, KeyboardAvoidingView, Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../constants/colors';
import { SettingsHeader, NavRow, SETTINGS_PAGE_MARGIN } from './SettingsRows';
import HintTextInput from './HintTextInput';
import { saveUserProfile, UserProfile } from '../lib/storage';
import { saveOrganiserSession } from '../lib/auth';
import {
  changeUserName, getMyName, organiserExists, organiserSetup, organiserChangePassword,
  organiserResetPassword, sendOtp, verifyOtp,
  getMyEmail, sendEmailCode, checkEmailCode, removeMyEmail,
} from '../lib/api';

// ⭐ YOUR DETAILS — a full page that slides in (2026-12-05, the user's "Yes"
// to the Your Details plan, points 1, 2 and 5; memory
// project_your_details_page.md). Top to bottom:
//   - First / Last name: editable any time. Mobile: read only (it is the identity).
//   - Email (2026-12-06, the user's Point 1 — project_email_download_link.md):
//     optional; a new or changed email is saved only after the 6-digit code
//     sent to it is entered (10 minutes, Resend); the old email stays until
//     then; emptying the box and confirming removes it (no code). Read from
//     the ACCOUNT each time the page opens, like the name. Website: the same.
//   - A listed Organiser (app only): "Create password ›" (no password yet) or
//     "Change password ›" — each opens a pop-up in the style of the old My
//     Events ⚙️ "Change Organiser Password" box. "Forgot password?" sits under
//     the Change buttons and runs the SAME steps as before (WhatsApp code →
//     code → new password twice), inside the same pop-up.
//   - Ok / Confirm · Logout · Delete Account.
// Ok = every box matches what is saved (spaces at the ends and capital
// letters ignored) → closes the page. Any difference → "Confirm"; undoing it →
// "Ok" again. "Save your changes?" (old → new per changed box; Confirm /
// Discard / Keep editing) on Confirm, and when leaving with an unconfirmed
// change: the back arrow, Android back, Logout, Delete Account.
// ⛔ Pop-ups here are drawn INSIDE this page (not as separate Modals): a Modal
// cannot open over a sibling Modal (RULES B13).

// 2026-12-05 (the user: "the each should shown below the respective row" →
// "Yes for both"): one message under EACH empty box, instead of one line.
const FIRST_MISSING = 'Please enter your first name.';
const LAST_MISSING = 'Please enter your last name.';
const NO_CONNECTION = "Couldn't save. Please check your connection and try again.";
const EMAIL_INVALID = 'Please enter a valid email address.';
// The same shape check as the server (onealbum-trial src/lib/email.ts tidyEmail).
const tidyEmail = (v: string) => v.trim().toLowerCase();
const emailOk = (v: string) => v.length >= 6 && v.length <= 254 && /^[^\s@<>(),;:"\[\]\\]+@[^\s@<>(),;:"\[\]\\]+\.[a-z]{2,}$/.test(v);

function same(a: string, b: string): boolean {
  const n = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  return n(a) === n(b);
}
const lettersOnly = (v: string) => v.replace(/[^a-zA-Z ]/g, '');
// How the server will save it (capital first letters), for the pop-up.
const shown = (v: string) => v.replace(/\s+/g, ' ').trim().toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

type Leave = 'close' | 'logout' | 'delete';
type Pw = 'create' | 'change' | 'forgot-send' | 'forgot-verify' | 'forgot-reset' | null;

export default function YourDetailsPage({ visible, profile, isWhitelisted, onClose, onProfileSaved, onLogout, onDelete }: {
  visible: boolean;
  profile: UserProfile | null;
  isWhitelisted: boolean;
  onClose: () => void;
  onProfileSaved: (p: UserProfile) => void;
  onLogout: () => void;
  onDelete: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [saved, setSaved] = useState({ first: '', last: '' });
  // The email: '' = none. null = not read from the account yet (the box waits).
  const [email, setEmail] = useState('');
  const [savedEmail, setSavedEmail] = useState<string | null>(null);
  const [emailBad, setEmailBad] = useState(false);
  const [emailLoadFailed, setEmailLoadFailed] = useState(false);
  // Why an email change failed, shown UNDER the email box; the box then shows
  // the saved email again (2026-12-07, the user: "the red line message … should
  // be shown under the email box and when the email was not changed it should
  // have been changed to the old email" → "1. Yes 2. Yes" — every failed case).
  const [emailError, setEmailError] = useState('');
  // The code step: which address it went to, what was typed, its message.
  const [codeFor, setCodeFor] = useState<{ email: string; then: Leave | null; lines: { what: string; from: string; to: string }[] } | null>(null);
  const [code, setCode] = useState('');
  const [codeMsg, setCodeMsg] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [ask, setAsk] = useState<{ then: Leave | null } | null>(null);
  // ⭐ 2026-12-05 (the user: "option 3 with want was changed - first name,
  // last name, email then go to the Home screen" → "Yes for both"): after a
  // successful save, a pop-up lists what changed (old → new per box) with ONE
  // OK. OK → Home (from the Confirm button or the back arrow), or on to
  // Logout / Delete Account when that is where the person was going.
  // Replaces 'Name updated.' on the page.
  // `note` + `stay` (2026-12-06, overnight B2, the user: "Yes for all"): the name
  // saved but the email step failed — the box says why and OK keeps the person here.
  const [done, setDone] = useState<{ then: Leave | null; lines: { what: string; from: string; to: string }[]; note?: string; stay?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // null = not known (not a listed Organiser, or the check failed: no row).
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  // The Organiser check failed: say so instead of hiding the row silently.
  const [pwCheckFailed, setPwCheckFailed] = useState(false);

  // Password pop-up
  const [pw, setPw] = useState<Pw>(null);
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwOtp, setPwOtp] = useState('');
  const [show, setShow] = useState({ current: false, next: false, confirm: false });
  const [pwError, setPwError] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwDone, setPwDone] = useState('');

  // Fresh every time the page opens.
  useEffect(() => {
    if (!visible || !profile) return;
    setFirst(profile.firstName); setLast(profile.lastName);
    setSaved({ first: profile.firstName, last: profile.lastName });
    setAsk(null); setDone(null); setError(''); setNotice(''); setPw(null); setPwDone(''); setMissing({ first: false, last: false });
    setHasPassword(null); setPwCheckFailed(false);
    setEmail(''); setSavedEmail(null); setEmailBad(false); setEmailError(''); setEmailLoadFailed(false); setCodeFor(null); setCode(''); setCodeMsg('');
    getMyEmail().then(e => {
      if (e === undefined) { setEmailLoadFailed(true); return; } // could not read: the box stays greyed
      setSavedEmail(e); setEmail(e);
    });
    if (isWhitelisted) {
      organiserExists(profile.mobile)
        .then(r => {
          if (typeof r?.exists === 'boolean') setHasPassword(r.exists);
          else setPwCheckFailed(true);
        })
        .catch(() => setPwCheckFailed(true));
    }
    // The ACCOUNT's name (a name changed on another phone or browser must not
    // be undone by the old copy saved on this phone).
    const opened = profile;
    getMyName().then(n => {
      if (!n || (n.firstName === opened.firstName && n.lastName === opened.lastName)) return;
      const next = { ...opened, firstName: n.firstName, lastName: n.lastName };
      saveUserProfile(next).catch(() => {});
      onProfileSaved(next);
      setSaved({ first: next.firstName, last: next.lastName });
      setFirst(next.firstName); setLast(next.lastName);
    });
    // Only when the page OPENS: saving a name updates `profile` too, and that
    // must not reset the page while "Your details were updated" is showing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const emailChanged = savedEmail !== null && tidyEmail(email) !== savedEmail;
  const changed = !same(first, saved.first) || !same(last, saved.last) || emailChanged;
  // 2026-12-05 (step 14 failed, the user's "Yes" to the fix): an empty box
  // stops at once — no pop-up; the message sits right under the name boxes
  // and the empty box gets a red outline.
  const emptyName = !first.trim() || !last.trim();
  // Which boxes were empty when Confirm was tapped (cleared box by box on typing).
  const [missing, setMissing] = useState({ first: false, last: false });

  function carryOn(then: Leave | null) {
    if (then === 'close') onClose();
    else if (then === 'logout') onLogout();
    else if (then === 'delete') onDelete();
  }

  function leave(then: Leave) {
    Keyboard.dismiss();
    setError(''); setEmailError('');
    if (changed) setAsk({ then });
    else carryOn(then);
  }

  async function confirmChange(then: Leave | null) {
    if (!profile) return;
    const f = first.replace(/\s+/g, ' ').trim();
    const l = last.replace(/\s+/g, ' ').trim();
    if (!f || !l) { setAsk(null); setMissing({ first: !f, last: !l }); return; }
    const newEmail = tidyEmail(email);
    if (emailChanged && newEmail && !emailOk(newEmail)) { setAsk(null); setEmailBad(true); return; }
    setSaving(true); setError(''); setEmailError('');
    const changes: { what: string; from: string; to: string }[] = [];

    // 1. The name, if it changed.
    if (!same(f, saved.first) || !same(l, saved.last)) {
      let result: { success?: boolean; firstName?: string; lastName?: string; error?: string } | null = null;
      try { result = await changeUserName(f, l); } catch { result = null; }
      if (!result?.success || !result.firstName || !result.lastName) {
        setSaving(false); setAsk(null);
        setError(result?.error || NO_CONNECTION);
        return;
      }
      const next = { ...profile, firstName: result.firstName, lastName: result.lastName };
      if (next.firstName !== saved.first) changes.push({ what: 'First name', from: saved.first, to: next.firstName });
      if (next.lastName !== saved.last) changes.push({ what: 'Last name', from: saved.last, to: next.lastName });
      try { await saveUserProfile(next); } catch { /* the server has it; the phone catches up at the next sign-in */ }
      onProfileSaved(next);
      setSaved({ first: next.firstName, last: next.lastName });
      setFirst(next.firstName); setLast(next.lastName);
    }

    // 2. The email, if it changed.
    if (emailChanged) {
      if (!newEmail) {
        // Emptied → removed (no code needed).
        const r = await removeMyEmail();
        if (!r?.success) {
          setSaving(false); setAsk(null);
          setEmailError(r?.error || NO_CONNECTION);
          if (savedEmail !== null) setEmail(savedEmail);
          if (changes.length) setDone({ then: null, lines: changes, note: `Your email was not changed: ${r?.error || NO_CONNECTION}`, stay: true });
          return;
        }
        changes.push({ what: 'Email', from: savedEmail ?? '', to: '(removed)' });
        setSavedEmail(''); setEmail('');
      } else {
        // New or changed → a code goes to it; saved only once it is entered.
        const r = await sendEmailCode(newEmail);
        setSaving(false); setAsk(null);
        if (!r?.success) {
          setEmailError(r?.error || NO_CONNECTION);
          if (savedEmail !== null) setEmail(savedEmail);
          if (changes.length) setDone({ then: null, lines: changes, note: `Your email was not changed: ${r?.error || NO_CONNECTION}`, stay: true });
          return;
        }
        setCode(''); setCodeMsg('');
        setCodeFor({ email: newEmail, then, lines: changes });
        return;
      }
    }

    setSaving(false); setAsk(null);
    setDone({ then, lines: changes });
  }

  async function checkEmail() {
    if (!codeFor) return;
    const c = code.trim();
    if (!/^\d{6}$/.test(c)) { setCodeMsg('Please enter the 6-digit code.'); return; }
    Keyboard.dismiss();
    setCodeBusy(true); setCodeMsg('');
    const r = await checkEmailCode(c);
    setCodeBusy(false);
    if (!r?.success || !r.email) { setCodeMsg(r?.error || NO_CONNECTION); return; }
    const lines = [...codeFor.lines, { what: 'Email', from: savedEmail || '(none)', to: r.email }];
    setSavedEmail(r.email); setEmail(r.email);
    const then = codeFor.then;
    setCodeFor(null);
    setDone({ then, lines });
  }

  async function resendEmailCode() {
    if (!codeFor) return;
    setCodeBusy(true); setCodeMsg('');
    const r = await sendEmailCode(codeFor.email);
    setCodeBusy(false);
    setCode('');
    setCodeMsg(r?.success ? 'A new code was sent.' : (r?.error || NO_CONNECTION));
  }

  // Cancel on the code step: the email is not changed (the old one stays), and
  // the person carries on to where they were going — Log out, Delete Account or
  // Home (2026-12-06, overnight B3, the user: "Yes for all"); a saved name
  // change is shown first.
  function cancelEmailCode() {
    Keyboard.dismiss();
    const lines = codeFor?.lines ?? [];
    const then = codeFor?.then ?? null;
    setCodeFor(null);
    // The box shows the email the person really has again (2026-12-06, the user: "1. Yes").
    if (savedEmail !== null) setEmail(savedEmail);
    setEmailBad(false); setEmailError('');
    if (lines.length) setDone({ then, lines });
    else carryOn(then);
  }

  // OK on "Your details were updated": Home, or on to Logout / Delete Account.
  function finishDone() {
    const then = done?.then ?? null;
    const stay = !!done?.stay;
    setDone(null);
    if (stay) return; // the email step failed: stay here to try again (B2)
    if (then === null || then === 'close') onClose(); else carryOn(then);
  }

  function discard(then: Leave | null) {
    setFirst(saved.first); setLast(saved.last); setMissing({ first: false, last: false });
    if (savedEmail !== null) setEmail(savedEmail);
    setEmailBad(false); setEmailError('');
    setAsk(null); setError('');
    carryOn(then);
  }

  // ---- Password pop-ups (the same server steps as before) ----
  function openPw(kind: 'create' | 'change') {
    Keyboard.dismiss();
    setPwCurrent(''); setPwNew(''); setPwConfirm(''); setPwOtp('');
    setShow({ current: false, next: false, confirm: false });
    setPwError(''); setPwDone('');
    setPw(kind);
  }

  function checkNewPassword(): boolean {
    if (!pwNew.trim() || !pwConfirm.trim()) { setPwError('Please fill in all fields.'); return false; }
    if (pwNew.trim().length < 6) { setPwError('New password must be at least 6 characters.'); return false; }
    if (pwNew.trim() !== pwConfirm.trim()) { setPwError('Passwords do not match.'); return false; }
    return true;
  }

  async function savePw() {
    if (!profile) return;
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
      if (pw === 'create') result = await organiserSetup(profile.mobile, `${saved.first} ${saved.last}`, newPw);
      else if (pw === 'change') result = await organiserChangePassword(profile.mobile, pwCurrent.trim(), newPw);
      else result = await organiserResetPassword(profile.mobile, newPw);
      if (result?.error) { setPwError(result.error); return; }
      await saveOrganiserSession(newPw);
      setHasPassword(true);
      setPw(null);
      setPwDone(pw === 'create' ? 'Organiser password created.' : 'Organiser password updated successfully.');
    } catch {
      setPwError('Something went wrong. Please check your connection and try again.');
    } finally {
      setPwBusy(false);
    }
  }

  async function sendCode() {
    if (!profile) return;
    setPwError(''); setPwBusy(true);
    try {
      await sendOtp(`91${profile.mobile}`);
      setPwOtp('');
      setPw('forgot-verify');
    } catch {
      setPwError('Could not send OTP. Please try again.');
    } finally {
      setPwBusy(false);
    }
  }

  async function checkCode() {
    if (!profile) return;
    if (pwOtp.length !== 6) { setPwError('Please enter the 6-digit code sent to your WhatsApp.'); return; }
    setPwError(''); setPwBusy(true);
    try {
      await verifyOtp(`91${profile.mobile}`, pwOtp.trim());
      setPwNew(''); setPwConfirm('');
      setPw('forgot-reset');
    } catch (err: any) {
      const msg: string = err?.message ?? '';
      setPwError(msg.toLowerCase().includes('expired')
        ? 'This OTP has expired. Tap Resend OTP to get a new one.'
        : 'The OTP you entered is incorrect. Please enter correct OTP.');
    } finally {
      setPwBusy(false);
    }
  }

  const lines: { what: string; from: string; to: string }[] = [];
  if (!same(first, saved.first)) lines.push({ what: 'First name', from: saved.first, to: shown(first) });
  if (!same(last, saved.last)) lines.push({ what: 'Last name', from: saved.last, to: shown(last) });
  if (emailChanged) lines.push({ what: 'Email', from: savedEmail || '(none)', to: tidyEmail(email) || '(removed)' });

  const eye = (key: 'current' | 'next' | 'confirm') => (
    <TouchableOpacity style={styles.pwEye} onPress={() => setShow(s => ({ ...s, [key]: !s[key] }))}>
      <Text>{show[key] ? '🙈' : '👁️'}</Text>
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
    <Modal visible={visible} animationType="slide" onRequestClose={() => {
      if (saving || pwBusy || codeBusy) return;
      if (done) { finishDone(); return; }
      if (codeFor) { cancelEmailCode(); return; }
      if (pw) { setPw(null); return; }
      if (ask) { setAsk(null); return; }
      leave('close');
    }}>
      <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <SettingsHeader title="Your Details" onBack={() => leave('close')} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
          <Text style={styles.label}>FIRST NAME</Text>
          <HintTextInput
            style={[styles.input, missing.first && styles.inputMissing]}
            value={first}
            onChangeText={v => { setFirst(lettersOnly(v)); setNotice(''); setError(''); setMissing(m => ({ ...m, first: false })); }}
            hint="First name"
            maxLength={15}
            autoCorrect={false}
            autoCapitalize="words"
          />
          {missing.first && <Text style={styles.error}>{FIRST_MISSING}</Text>}
          <Text style={styles.label}>LAST NAME</Text>
          <HintTextInput
            style={[styles.input, missing.last && styles.inputMissing]}
            value={last}
            onChangeText={v => { setLast(lettersOnly(v)); setNotice(''); setError(''); setMissing(m => ({ ...m, last: false })); }}
            hint="Last name"
            maxLength={15}
            autoCorrect={false}
            autoCapitalize="words"
          />
          {missing.last && <Text style={styles.error}>{LAST_MISSING}</Text>}
          {!!error && <Text style={styles.error}>{error}</Text>}
          {/* Email (2026-12-06): optional; confirmed with a code before it is saved. */}
          <View style={{ opacity: savedEmail === null ? 0.4 : 1 }} pointerEvents={savedEmail === null ? 'none' : 'auto'}>
            <Text style={styles.label}>EMAIL</Text>
            <HintTextInput
              style={[styles.input, emailBad && styles.inputMissing]}
              value={email}
              onChangeText={v => { setEmail(v.replace(/\s/g, '')); setNotice(''); setError(''); setEmailBad(false); setEmailError(''); }}
              hint={savedEmail === null ? 'Loading…' : 'Add your email (optional)'}
              editable={savedEmail !== null}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              maxLength={254}
            />
            {emailBad && <Text style={styles.error}>{EMAIL_INVALID}</Text>}
            {!!emailError && <Text style={styles.error}>{emailError}</Text>}
            {emailLoadFailed && savedEmail === null && (
              <Text style={styles.error}>Couldn't load your email. Please check your connection, then close and open Your Details again.</Text>
            )}
          </View>
          <Text style={styles.label}>MOBILE</Text>
          <View style={[styles.input, styles.readOnly]}>
            <Text style={styles.readOnlyText}>+91 {profile?.mobile ?? ''}</Text>
          </View>

          {/* Listed Organisers only, app only (the website never shows it). */}
          {isWhitelisted && hasPassword !== null && (
            <View style={{ marginTop: 20 }}>
              <NavRow
                label={hasPassword ? 'Change password' : 'Create password'}
                onPress={() => openPw(hasPassword ? 'change' : 'create')}
              />
            </View>
          )}

          {isWhitelisted && pwCheckFailed && (
            <Text style={styles.error}>Couldn't load the Organiser password option. Please check your connection, then close and open Your Details again.</Text>
          )}
          {!error && !!notice && <Text style={styles.notice}>{notice}</Text>}
          {!!pwDone && <Text style={styles.notice}>{pwDone}</Text>}

          <View style={styles.buttons}>
            <TouchableOpacity style={styles.logoutBtn} onPress={() => leave('logout')}>
              <Text style={styles.logoutText}>Logout</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.okBtn, saving && { opacity: 0.6 }]}
              disabled={saving}
              onPress={() => {
                Keyboard.dismiss();
                if (changed && emptyName) { setNotice(''); setError(''); setEmailError(''); setMissing({ first: !first.trim(), last: !last.trim() }); return; }
                if (emailChanged && tidyEmail(email) && !emailOk(tidyEmail(email))) { setNotice(''); setError(''); setEmailError(''); setEmailBad(true); return; }
                if (changed) setAsk({ then: null }); else onClose();
              }}
            >
              <Text style={styles.okText}>{changed ? 'Confirm' : 'Ok'}</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.deleteBtn} onPress={() => leave('delete')}>
            <Text style={styles.deleteText}>Delete Account</Text>
          </TouchableOpacity>
        </ScrollView>

        {/* "Save your changes?" */}
        {ask && (
          <View style={styles.overlay}>
            <View style={styles.box}>
              <Text style={styles.boxTitle}>Save your changes?</Text>
              {lines.map(l => (
                <Text key={l.what} style={styles.changeLine}>
                  {l.what}: <Text style={styles.changeFrom}>{l.from}</Text> → <Text style={styles.changeTo}>{l.to}</Text>
                </Text>
              ))}
              <TouchableOpacity style={[styles.primary, saving && { opacity: 0.6 }]} disabled={saving} onPress={() => confirmChange(ask.then)}>
                {saving ? <ActivityIndicator color={Colors.background} /> : <Text style={styles.primaryText}>Confirm</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondary} disabled={saving} onPress={() => discard(ask.then)}>
                <Text style={styles.secondaryText}>Discard</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.tertiary} disabled={saving} onPress={() => setAsk(null)}>
                <Text style={styles.tertiaryText}>Keep editing</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* The email code step (2026-12-06) */}
        {codeFor && (
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
              <View style={styles.box}>
                <Text style={styles.boxTitle}>Confirm your email</Text>
                <Text style={[styles.pwText, { textAlign: 'center' }]}>
                  We sent a 6-digit code to <Text style={styles.changeTo}>{codeFor.email}</Text>. Enter it below. It works for 10 minutes.
                </Text>
                <View style={styles.pwRow}>
                  <HintTextInput
                    containerStyle={{ flex: 1 }}
                    style={[styles.pwInput, { textAlign: 'center', letterSpacing: 6, fontSize: 20 }]}
                    value={code}
                    onChangeText={v => { setCode(v.replace(/[^0-9]/g, '').slice(0, 6)); setCodeMsg(''); }}
                    hint="6-digit code"
                    keyboardType="number-pad"
                    maxLength={6}
                    autoFocus
                    textContentType="oneTimeCode"
                    autoComplete="one-time-code"
                  />
                </View>
                {!!codeMsg && <Text style={[codeMsg === 'A new code was sent.' ? styles.notice : styles.pwError, { textAlign: 'center' }]}>{codeMsg}</Text>}
                <TouchableOpacity style={[styles.primary, codeBusy && { opacity: 0.6 }]} disabled={codeBusy} onPress={checkEmail}>
                  {codeBusy ? <ActivityIndicator color={Colors.background} /> : <Text style={styles.primaryText}>Confirm</Text>}
                </TouchableOpacity>
                <TouchableOpacity style={styles.secondary} disabled={codeBusy} onPress={resendEmailCode}>
                  <Text style={styles.secondaryText}>Resend</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.tertiary} disabled={codeBusy} onPress={cancelEmailCode}>
                  <Text style={styles.tertiaryText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </KeyboardAvoidingView>
          </TouchableWithoutFeedback>
        )}

        {/* "Your details were updated" — what changed, then OK */}
        {done && (
          <View style={styles.overlay}>
            <View style={styles.box}>
              <Text style={styles.boxTitle}>Your details were updated</Text>
              {done.lines.map(l => (
                <Text key={l.what} style={styles.changeLine}>
                  {l.what}: <Text style={styles.changeFrom}>{l.from}</Text> → <Text style={styles.changeTo}>{l.to}</Text>
                </Text>
              ))}
              {done.note ? <Text style={styles.changeLine}>{done.note}</Text> : null}
              <TouchableOpacity style={styles.primary} onPress={finishDone}>
                <Text style={styles.primaryText}>OK</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Organiser password pop-up (Create / Change / Forgot) */}
        {pw && (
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
                <View style={styles.pwBtns}>
                  <TouchableOpacity style={styles.pwCancel} disabled={pwBusy} onPress={() => { setPw(null); setPwError(''); }}>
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
                </View>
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
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background, paddingHorizontal: SETTINGS_PAGE_MARGIN },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: Colors.accent, marginTop: 16, marginBottom: 6 },
  input: { backgroundColor: '#1A1A1A', borderWidth: 0.5, borderColor: '#2A2A2A', borderRadius: 8, paddingVertical: 14, paddingHorizontal: 12, fontSize: 16, color: Colors.white },
  readOnly: { justifyContent: 'center' },
  readOnlyText: { fontSize: 16, color: Colors.textMuted },
  error: { marginTop: 10, fontSize: 14, color: Colors.danger, lineHeight: 20 },
  inputMissing: { borderColor: Colors.danger, borderWidth: 1 },
  notice: { marginTop: 14, fontSize: 14, color: Colors.accent, lineHeight: 20 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 24, marginBottom: 8 },
  logoutBtn: { flex: 1, backgroundColor: '#2A2A2A', borderWidth: 1, borderColor: 'rgba(229,57,53,0.6)', borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  logoutText: { fontSize: 15, fontWeight: '700', color: Colors.danger },
  okBtn: { flex: 1, backgroundColor: Colors.accent, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  okText: { fontSize: 15, fontWeight: '700', color: Colors.background },
  deleteBtn: { backgroundColor: Colors.danger, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  deleteText: { fontSize: 15, fontWeight: '800', color: Colors.white },
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', padding: 24 },
  box: { backgroundColor: '#1C1C1C', borderRadius: 16, padding: 24, borderWidth: 0.5, borderColor: '#333' },
  boxTitle: { fontSize: 18, fontWeight: '600', color: Colors.white, textAlign: 'center', marginBottom: 12 },
  changeLine: { fontSize: 15, color: '#ccc', lineHeight: 21, marginBottom: 8 },
  changeFrom: { color: Colors.textMuted },
  changeTo: { color: Colors.white, fontWeight: '700' },
  primary: { backgroundColor: Colors.accent, borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 12 },
  primaryText: { fontSize: 16, fontWeight: '600', color: Colors.background },
  secondary: { backgroundColor: '#2a2a2a', borderWidth: 0.5, borderColor: '#3a3a3a', borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 8 },
  secondaryText: { fontSize: 16, fontWeight: '600', color: Colors.white },
  tertiary: { borderWidth: 0.5, borderColor: '#2a2a2a', borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 8 },
  tertiaryText: { fontSize: 16, color: Colors.textMuted },
  // The password pop-up: the old My Events ⚙️ "Change Organiser Password" look.
  pwTitle: { fontSize: 15, fontWeight: '700', color: Colors.white, marginBottom: 16 },
  pwText: { fontSize: 14, color: Colors.textMuted, lineHeight: 20, marginBottom: 12 },
  pwRow: { flexDirection: 'row', backgroundColor: '#111', borderWidth: 1, borderColor: '#333', borderRadius: 10, marginBottom: 12, alignItems: 'center' },
  pwInput: { padding: 12, fontSize: 15, color: Colors.white },
  pwEye: { padding: 12 },
  pwError: { fontSize: 13, color: '#E53935', marginBottom: 8 },
  pwBtns: { flexDirection: 'row', gap: 8, marginTop: 4 },
  pwPrimary: { flex: 1, backgroundColor: Colors.accent, borderRadius: 10, padding: 14, alignItems: 'center' },
  pwPrimaryText: { fontSize: 15, fontWeight: '700', color: Colors.background },
  pwCancel: { flex: 1, borderRadius: 10, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: '#333' },
  pwCancelText: { fontSize: 15, fontWeight: '700', color: Colors.textMuted },
  pwLink: { alignItems: 'center', marginTop: 16 },
  pwLinkText: { fontSize: 13, fontWeight: '600', color: Colors.textMuted },
});
