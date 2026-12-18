import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  KeyboardAvoidingView, Platform, ScrollView, Modal, Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { getOrganiserPassword, openOrganiserLoginExpired, saveOrganiserSession } from '../../lib/auth';
import { phoneDateString, pickerFarFuture } from '../../lib/pickerLimits';
import { getUserProfile, saveJoinedEvent } from '../../lib/storage';
import { createEvent, organiserLogin } from '../../lib/api';
import { Colors } from '../../constants/colors';
import { Typography } from '../../constants/typography';
import { useAlert } from '../../lib/useAlert';
import { SwitchRow, BulletLines } from '../../components/SettingsRows';
import { ALBUM_EVENT_NAME, ALBUM_EVENT_BULLETS_CREATE } from '../../constants/albumEvent';

import { BackArrow } from '../../components/NavIcons';
import AppIcon from '../../components/AppIcons';
import ButtonRow from '../../components/ButtonRow';
import { PAGE_BUTTON, PAGE_BUTTON_TEXT, POPUP_BUTTON, POPUP_BUTTON_TEXT, QUIET_BUTTON } from '../../constants/buttons';
import { ScaledSheet, sz } from '../../constants/scale';
// Shown on both create pop-ups (2026-12-16): no route can rename an event.
const NAME_CANNOT_CHANGE = 'The event name cannot be changed later.';

function formatDisplay(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}


export default function CreateEventScreen() {
  const router = useRouter();
  const { showAlert, alertOverlay } = useAlert();
  const [name, setName] = useState('');
  const [expiryDate, setExpiryDate] = useState<Date | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  // ⭐ 2026-12-11 (the user: "Yes" — h9): the iPhone calendar's own date while it is
  // open — Done sets the expiry, Cancel leaves it as it was (like Extend expiry).
  const [iosPickerDate, setIosPickerDate] = useState<Date>(new Date());
  const [loading, setLoading] = useState(false);
  // ⭐ "Photographer's photos event" (2026-11-11, the user): ONE switch, off by
  // default, chosen here and never changed afterwards (the server refuses it).
  const [photographersPhotos, setPhotographersPhotos] = useState(false);
  const [albumInfoOpen, setAlbumInfoOpen] = useState(false); // the ⓘ's points (2026-12-10)

  // ⭐ Invite only and View only are NOT chosen here any more (2026-11-06,
  // the user's decision): every new event starts open with uploads allowed,
  // and both are on/off switches in Manage Event.

  // The two-step password + confirm, same shape as Delete Event; it guards CREATE.
  const [createStep, setCreateStep] = useState<null | 'password' | 'confirm'>(null);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  function handleCreate() {
    if (!name.trim()) {
      showAlert('Missing name', 'Please enter an event name.');
      return;
    }
    if (!expiryDate) {
      showAlert('Missing date', 'Please select an expiry date.');
      return;
    }
    setPassword('');
    setPasswordError(null);
    setCreateStep('password');
  }

  async function handlePasswordSubmit() {
    const profile = await getUserProfile();
    if (!profile) return;
    setVerifying(true);
    setPasswordError(null);
    try {
      // 2026-12-04: through lib/api, so it carries this phone's sign-in (the server
      // now checks the password only from a phone signed in with that number).
      const data = await organiserLogin(profile.mobile, password.trim());
      if (!data.success) { setPasswordError(data.error || 'Incorrect password.'); return; }
      // ⭐ 2026-12-11 (the user: "Yes" — h6): save the password just confirmed, as
      // Organiser Login does — the next step uses the saved one, and a run-out saved
      // password used to send the Organiser to Login right after typing the right one.
      await saveOrganiserSession(password.trim());
      setCreateStep('confirm');
    } catch { setPasswordError('Could not verify. Try again.'); }
    finally { setVerifying(false); }
  }

  async function handleConfirmCreate() {
    setCreateStep(null);
    setLoading(true);
    try {
      const profile = await getUserProfile();
      const organiserPassword = await getOrganiserPassword();
      // ⭐ 2026-12-11 (the user: "Yes"): a run-out saved password → the one shared step (lib/auth.ts).
      if (!organiserPassword) { openOrganiserLoginExpired(router); return; }
      if (!profile) {
        showAlert('Session expired', 'Please log in again.');
        router.replace('/(auth)/home');
        return;
      }

      const result = await createEvent(profile.mobile, organiserPassword, name.trim(), phoneDateString(expiryDate!), photographersPhotos);
      if (result.error) {
        showAlert('Error', result.error);
        return;
      }

      if (result.event) {
        await saveJoinedEvent({
          slug: result.event.slug,
          name: result.event.name,
          expiresAt: result.event.expires_at,
          joinCode: result.event.join_code ?? '',
          createdAt: result.event.created_at ?? new Date().toISOString(),
          allowGuestDelete: result.event.allow_guest_delete ?? false,
          isOrganiser: true,
        });
      }

      router.replace('/(master)/dashboard');
    } catch {
      showAlert('Error', 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <TouchableOpacity style={styles.back} onPress={() => router.back()}>
            <BackArrow style={styles.backText} />
          </TouchableOpacity>

          <View style={styles.body}>
            <Text style={styles.title}>New event</Text>
            <Text style={styles.subtitle}>Fill in the details below to create a new event.</Text>

            <Text style={styles.label}>EVENT NAME</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={(v) => setName(v.slice(0, 50))}
              maxLength={50}
            />
            <Text style={styles.charCount}>{name.length}/50</Text>

            <Text style={styles.label}>EXPIRY DATE</Text>
            <TouchableOpacity style={styles.dateBtn} onPress={() => { Keyboard.dismiss(); if (Platform.OS === 'ios') setIosPickerDate(expiryDate ?? tomorrow); setShowPicker(true); }}>
              <Text style={expiryDate ? styles.dateBtnText : styles.dateBtnPlaceholder}>
                {expiryDate ? formatDisplay(expiryDate) : 'Select date'}
              </Text>
              <AppIcon name="calendar" style={styles.dateIcon} />
            </TouchableOpacity>
            <Text style={styles.hint}>Guests lose access after this date.</Text>

            {/* ⭐ Album event (2026-11-11, the user's name and wording —
                constants/albumEvent.ts). No line under the name while OFF
                (2026-11-16, the user: "Manage Event → Event Settings is only
                mentioned once" — the info box below says it). */}
            <View style={{ marginBottom: sz(12) }}>
            {/* ⭐ 2026-12-10 (the user: "I want a superscript \"i\" to be displayed here also for
                \"Complete event photos\" so any one knows when turned on what will it do and that
                they cannot change it later" → "3. Yes"): the ⓘ opens the points whether the
                switch is on or off (as Event Settings); when on they show as before. */}
            <SwitchRow
              label={ALBUM_EVENT_NAME}
              infoNode={<BulletLines lines={ALBUM_EVENT_BULLETS_CREATE} />}
              infoOpen={albumInfoOpen && !photographersPhotos}
              onInfoPress={() => setAlbumInfoOpen(o => !o)}
              extra={photographersPhotos ? <BulletLines lines={ALBUM_EVENT_BULLETS_CREATE} /> : undefined}
              value={photographersPhotos}
              onValueChange={setPhotographersPhotos}
            />
            </View>

            {showPicker && Platform.OS === 'android' && (
              <DateTimePicker
                value={expiryDate ?? tomorrow}
                mode="date"
                display="default"
                minimumDate={today}
                onChange={(event, selected) => {
                  setShowPicker(false);
                  // 2026-12-15 (#21): Cancel hands back the date shown, not a choice —
                  // keep the earlier date (as Extend expiry does in event-detail.tsx).
                  if (event.type === 'set' && selected) setExpiryDate(selected);
                }}
              />
            )}
            {Platform.OS === 'ios' && (
              <Modal transparent animationType="fade" visible={showPicker} onRequestClose={() => setShowPicker(false)}>
                <View style={styles.iosPickerOverlay}>
                  <View style={styles.iosPickerCard}>
                    <Text style={styles.iosPickerTitle}>Select expiry date</Text>
                    <View style={{ alignItems: 'center' }}>
                      <DateTimePicker
                        value={iosPickerDate}
                        mode="date"
                        display="inline"
                        minimumDate={today}
                        maximumDate={pickerFarFuture()}
                        onChange={(_, selected) => { if (selected) setIosPickerDate(selected); }}
                      />
                    </View>
                    <View style={styles.iosPickerBtns}>
                      <TouchableOpacity style={styles.iosPickerCancelBtn} onPress={() => setShowPicker(false)}>
                        <Text style={styles.iosPickerCancelText}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.iosPickerConfirmBtn} onPress={() => { setExpiryDate(iosPickerDate); setShowPicker(false); }}>
                        <Text style={styles.iosPickerConfirmText}>Done</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              </Modal>
            )}

            <View style={styles.noteCard}>
              <Text style={styles.noteIcon}>ℹ️</Text>
              <Text style={styles.noteText}>An event code will be auto-generated. You can share it with guests, and change the event settings any time, from Manage Event.</Text>
            </View>

            <View style={styles.divider} />

            {/* 2026-12-16 (the user: "Cancel on the left and remove the arrow in the create
                event button" → "Yes to both"): Cancel goes back like the ← at the top. */}
            <ButtonRow style={styles.bottomButtons}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => router.back()} disabled={loading}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.createBtn, styles.createBtnHalf]} onPress={handleCreate} disabled={loading}>
                <Text style={styles.createBtnText}>{loading ? 'Creating...' : 'Create event'}</Text>
              </TouchableOpacity>
            </ButtonRow>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      {/* Step 1 — the password, in the same two-step shape as Delete Event. */}
      <Modal visible={createStep === 'password'} transparent animationType="fade" onRequestClose={() => setCreateStep(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            {/* 2026-12-16 (the user: "Yes for all"): heading "Create Event?" centred,
                the name on its own line, the name-can't-change line, a label over the box. */}
            <Text style={[styles.modalTitle, styles.modalTitleCenter]}>Create Event?</Text>
            <Text style={styles.modalName}>{name.trim()}</Text>
            <Text style={[styles.modalWarning, styles.modalNameNote]}>{NAME_CANNOT_CHANGE}</Text>
            {photographersPhotos && (
              <View style={{ marginBottom: sz(12) }}>
                <Text style={styles.modalStrong}>{ALBUM_EVENT_NAME}</Text>
                <BulletLines lines={ALBUM_EVENT_BULLETS_CREATE} size="large" />
              </View>
            )}
            <Text style={styles.modalLabel}>Enter your password</Text>
            <TextInput
              style={styles.modalInput}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter your password"
              placeholderTextColor="#444"
              secureTextEntry
              autoCapitalize="none"
            />
            {passwordError && <Text style={styles.modalError}>{passwordError}</Text>}
            <ButtonRow style={styles.modalButtons}>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setCreateStep(null)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalConfirm, (!password.trim() || verifying) && { opacity: 0.5 }]}
                disabled={!password.trim() || verifying}
                onPress={handlePasswordSubmit}
              >
                <Text style={styles.modalConfirmText}>{verifying ? 'Verifying...' : 'Continue'}</Text>
              </TouchableOpacity>
            </ButtonRow>
          </View>
        </View>
      </Modal>

      {/* Step 2 — a last confirm before the event is created. */}
      <Modal visible={createStep === 'confirm'} transparent animationType="fade" onRequestClose={() => setCreateStep(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={[styles.modalTitle, styles.modalTitleCenter]}>Create “{name.trim()}”?</Text>
            <Text style={[styles.modalWarning, styles.modalNameNote]}>{NAME_CANNOT_CHANGE}</Text>
            <Text style={styles.modalWarning}>
              {ALBUM_EVENT_NAME}: <Text style={styles.modalStrong}>{photographersPhotos ? 'On' : 'Off'}</Text>
            </Text>
            {photographersPhotos && (
              <View style={{ marginBottom: sz(12), marginTop: sz(-4) }}>
                <BulletLines lines={ALBUM_EVENT_BULLETS_CREATE} size="large" />
              </View>
            )}
            <ButtonRow style={styles.modalButtons}>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setCreateStep(null)}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirm} onPress={handleConfirmCreate}>
                <Text style={styles.modalConfirmText}>Create event</Text>
              </TouchableOpacity>
            </ButtonRow>
          </View>
        </View>
      </Modal>

      {alertOverlay}
    </SafeAreaView>
  );
}

const styles = ScaledSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  back: { padding: 20, paddingBottom: 0 },
  backText: { fontSize: 24, color: Colors.textMuted },
  body: { padding: 24, paddingTop: 16 },
  title: { ...Typography.heading, color: Colors.white, marginBottom: 8 },
  subtitle: { ...Typography.body, color: Colors.textMuted, marginBottom: 28 },
  label: { ...Typography.inputLabel, color: Colors.accent, marginBottom: 8 },
  input: {
    backgroundColor: Colors.card,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    color: Colors.white,
    marginBottom: 4,
  },
  charCount: { fontSize: 11, color: '#444', textAlign: 'right', marginBottom: 20 },
  dateBtn: {
    backgroundColor: Colors.card,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  dateBtnText: { fontSize: 15, color: Colors.white, fontWeight: '600' },
  dateBtnPlaceholder: { fontSize: 15, color: '#444' },
  dateIcon: { fontSize: 18 },
  hint: { ...Typography.caption, color: '#444', marginBottom: 20 },
  toggleCard: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: Colors.card, borderWidth: 1.5, borderColor: Colors.cardBorder,
    borderRadius: 12, padding: 14, marginBottom: 20,
  },
  toggleInfo: { flex: 1, marginRight: 12 },
  toggleLabel: { fontSize: 15, fontWeight: '700', color: Colors.white },
  toggleDesc: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
  noteCard: {
    backgroundColor: Colors.card,
    borderWidth: 0.5,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 24,
  },
  noteIcon: { fontSize: 16 },
  noteText: { ...Typography.caption, flex: 1, color: Colors.textMuted },
  divider: { height: 0.5, backgroundColor: '#222', marginBottom: 20 },
  createBtn: {
    backgroundColor: Colors.accent,
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    borderColor: Colors.accent, ...PAGE_BUTTON,
  },
  createBtnText: { ...Typography.buttonText, color: Colors.background, ...PAGE_BUTTON_TEXT },
  bottomButtons: { flexDirection: 'row', gap: 10 },
  createBtnHalf: { flex: 1 },
  cancelBtn: { flex: 1, borderWidth: 1.5, borderColor: '#333', borderRadius: 14, padding: 16, alignItems: 'center', ...PAGE_BUTTON, ...QUIET_BUTTON },
  cancelBtnText: { ...Typography.buttonText, color: '#999', ...PAGE_BUTTON_TEXT },
  modalNameNote: { color: Colors.accent },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', padding: 24 },
  modalCard: { width: '100%', backgroundColor: '#1C1C1C', borderRadius: 16, padding: 24, borderWidth: 0.5, borderColor: '#333' },
  modalTitle: { fontSize: 16, fontWeight: '800', color: Colors.white, marginBottom: 8 },
  modalWarning: { fontSize: 13, color: '#888780', lineHeight: 20, marginBottom: 12 },
  modalTitleCenter: { textAlign: 'center' },
  modalName: { fontSize: 15, fontWeight: '700', color: Colors.white, marginBottom: 6 },
  modalLabel: { fontSize: 12, color: '#888780', marginBottom: 6 },
  modalStrong: { color: Colors.white, fontWeight: '700' },
  modalBullets: { fontSize: 13, color: Colors.white, lineHeight: 22 },
  modalBulletBlock: { marginBottom: 12 },
  modalBulletRow: { flexDirection: 'row' },
  modalBulletText: { flex: 1, paddingLeft: 6 },
  modalInput: { backgroundColor: '#111', borderWidth: 0.5, borderColor: '#333', borderRadius: 10, padding: 14, fontSize: 15, color: Colors.white, marginBottom: 10 },
  modalError: { fontSize: 13, color: '#E53935', marginBottom: 10 },
  modalButtons: { flexDirection: 'row', gap: 10 },
  modalCancel: { flex: 1, borderWidth: 1.5, borderColor: '#333', borderRadius: 10, padding: 14, alignItems: 'center', ...POPUP_BUTTON, ...QUIET_BUTTON },
  modalCancelText: { fontSize: 15, fontWeight: '700', color: '#888780', ...POPUP_BUTTON_TEXT },
  modalConfirm: { flex: 1, backgroundColor: Colors.accent, borderRadius: 10, padding: 14, alignItems: 'center', borderColor: Colors.accent, ...POPUP_BUTTON },
  modalConfirmText: { fontSize: 15, fontWeight: '800', color: Colors.background, ...POPUP_BUTTON_TEXT },
  iosPickerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  iosPickerCard: { backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 20, paddingBottom: 40, paddingHorizontal: 8 },
  iosPickerTitle: { color: '#111', fontSize: 16, fontWeight: '600', textAlign: 'center', marginBottom: 4 },
  iosPickerBtns: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12, paddingHorizontal: 12 },
  iosPickerCancelBtn: { padding: 12, flex: 1, alignItems: 'center' },
  iosPickerCancelText: { color: '#555', fontSize: 15 },
  iosPickerConfirmBtn: { padding: 12, flex: 1, alignItems: 'center', backgroundColor: Colors.accent, borderRadius: 10 },
  iosPickerConfirmText: { color: Colors.background, fontSize: 15, fontWeight: '700' },
});
