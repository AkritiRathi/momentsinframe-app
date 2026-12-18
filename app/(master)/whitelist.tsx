import {
  View, Text, TouchableOpacity, StyleSheet, FlatList,
  Modal, TextInput, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { getOrganiserPassword, openOrganiserLoginExpired } from '../../lib/auth';
import { getUserProfile } from '../../lib/storage';
import { listWhitelist, addToWhitelist, removeFromWhitelist, organiserLogin } from '../../lib/api';
import { WaitLine } from '../../components/WaitLine';
import { Colors } from '../../constants/colors';
import { Typography } from '../../constants/typography';
import { useAlert } from '../../lib/useAlert';
import ButtonRow from '../../components/ButtonRow';
import { POPUP_BUTTON, POPUP_BUTTON_TEXT, QUIET_BUTTON } from '../../constants/buttons';
import { ScaledSheet, sz } from '../../constants/scale';

const MASTER_PHONE = '8826388888';

type Entry = { phone: string; added_at: string };

export default function WhitelistScreen() {
  const router = useRouter();
  const { showAlert, alertOverlay } = useAlert();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  // The list could not be read (B3 point 18, 2026-12-17): say so on the page with
  // Try again — never the empty-list line, which would say there are no numbers.
  const [loadFailed, setLoadFailed] = useState(false);
  const [organiserPhone, setOrganiserPhone] = useState('');
  const [organiserPassword, setOrganiserPassword] = useState('');

  const [addVisible, setAddVisible] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [addError, setAddError] = useState('');
  const [addLoading, setAddLoading] = useState(false);

  const [deleteStep, setDeleteStep] = useState<null | 'password' | 'confirm'>(null);
  const [deleteTarget, setDeleteTarget] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deletePasswordError, setDeletePasswordError] = useState('');
  const [deletePasswordLoading, setDeletePasswordLoading] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);

  useEffect(() => {
    (async () => {
      const profile = await getUserProfile();
      const pw = await getOrganiserPassword();
      if (!profile?.mobile || profile.mobile !== MASTER_PHONE) {
        router.back();
        return;
      }
      // ⭐ 2026-12-11 (the user: "Yes"): a run-out saved password → the one shared step (lib/auth.ts).
      if (!pw) { openOrganiserLoginExpired(router); return; }
      setOrganiserPhone(profile.mobile);
      setOrganiserPassword(pw);
      await loadList(profile.mobile, pw);
    })();
  }, []);

  async function loadList(phone: string, pw: string) {
    setLoading(true);
    setLoadFailed(false);
    const result = await listWhitelist(phone, pw);
    if (result.phones) setEntries(result.phones);
    // G2 #15 (2026-12-13, the user: "Yes"): offline the spinner used to stay;
    // now the list stops loading and says why — on the page since 2026-12-17.
    else setLoadFailed(true);
    setLoading(false);
  }

  async function handleAdd() {
    setAddError('');
    const cleaned = newPhone.replace(/\D/g, '');
    if (cleaned.length < 10) {
      setAddError('Enter a valid 10-digit mobile number.');
      return;
    }
    setAddLoading(true);
    const result = await addToWhitelist(organiserPhone, organiserPassword, cleaned);
    setAddLoading(false);
    if (result.error) {
      setAddError(result.error);
    } else {
      setAddVisible(false);
      setNewPhone('');
      await loadList(organiserPhone, organiserPassword);
    }
  }

  function handleRemove(phone: string) {
    setDeleteTarget(phone);
    setDeletePassword('');
    setDeletePasswordError('');
    setDeleteStep('password');
  }

  async function handleDeletePasswordSubmit() {
    if (!deletePassword.trim()) {
      setDeletePasswordError('Enter your password.');
      return;
    }
    setDeletePasswordLoading(true);
    setDeletePasswordError('');
    try {
      // 2026-12-04: through lib/api, so it carries this phone's sign-in (the server
      // now checks the password only from a phone signed in with that number).
      const data = await organiserLogin(organiserPhone, deletePassword);
      if (!data.success || data.error) {
        setDeletePasswordError(data.error || 'Incorrect password.');
      } else {
        setDeleteStep('confirm');
      }
    } catch {
      setDeletePasswordError('Network error. Try again.');
    } finally {
      setDeletePasswordLoading(false);
    }
  }

  async function handleDeleteConfirm() {
    setDeleteLoading(true);
    try {
      const result = await removeFromWhitelist(organiserPhone, organiserPassword, deleteTarget);
      if (result.error) {
        showAlert('Error', result.error);
      } else {
        setDeleteStep(null);
        await loadList(organiserPhone, organiserPassword);
      }
    } finally {
      setDeleteLoading(false);
    }
  }

  function renderEntry({ item }: { item: Entry }) {
    const isMaster = item.phone === MASTER_PHONE;
    return (
      <View style={styles.row}>
        <View style={styles.rowLeft}>
          <Text style={styles.rowPhone}>{item.phone}</Text>
          {isMaster && <Text style={styles.masterBadge}>MASTER</Text>}
        </View>
        {!isMaster && (
          <TouchableOpacity style={styles.removeBtn} onPress={() => handleRemove(item.phone)}>
            <Text style={styles.removeBtnText}>Remove</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Organiser Whitelist</Text>
        <TouchableOpacity style={styles.addBtn} onPress={() => { setNewPhone(''); setAddError(''); setAddVisible(true); }}>
          <Text style={styles.addBtnText}>+ Add</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.subtitle}>
        Only numbers on this list can register as Organisers.
      </Text>

      {loading ? (
        <View style={styles.loader}><WaitLine small onCancel={() => router.back()} /></View>
      ) : loadFailed ? (
        <View style={styles.failBox}>
          <Text style={styles.failText}>Couldn't load the list.</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => loadList(organiserPhone, organiserPassword)}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(item) => item.phone}
          renderItem={renderEntry}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <Text style={styles.emptyText}>No numbers whitelisted yet.</Text>
          }
        />
      )}

      {/* Add number modal */}
      {addVisible && (
        <Modal transparent animationType="fade" onRequestClose={() => setAddVisible(false)}>
          <View style={styles.overlay}>
            <View style={styles.box}>
              <Text style={styles.boxTitle}>Add number</Text>
              <TextInput
                style={styles.input}
                placeholder="10-digit mobile number"
                placeholderTextColor="#555"
                keyboardType="phone-pad"
                value={newPhone}
                onChangeText={setNewPhone}
                maxLength={10}
              />
              {addError ? <Text style={styles.errorText}>{addError}</Text> : null}
              <ButtonRow style={styles.btnRow}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setAddVisible(false)}>
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.confirmBtn} onPress={handleAdd} disabled={addLoading}>
                  {addLoading ? (
                    <ActivityIndicator size="small" color={Colors.background} style={{ height: sz(18) }} />
                  ) : (
                    <Text style={styles.confirmBtnText}>Add</Text>
                  )}
                </TouchableOpacity>
              </ButtonRow>
            </View>
          </View>
        </Modal>
      )}

      {/* Delete step 1 — password verify */}
      {deleteStep === 'password' && (
        <Modal transparent animationType="fade" onRequestClose={() => setDeleteStep(null)}>
          <View style={styles.deleteOverlay}>
            <View style={styles.deleteModal}>
              <Text style={styles.deleteModalTitle}>Confirm identity</Text>
              <Text style={styles.deleteModalWarning}>
                Enter your password to remove {deleteTarget} from the whitelist.
                {'\n\n'}This will permanently delete all their events and photos.
              </Text>
              <TextInput
                style={styles.deletePasswordInput}
                placeholder="Your password"
                placeholderTextColor="#555"
                secureTextEntry
                value={deletePassword}
                onChangeText={setDeletePassword}
                autoFocus
              />
              {deletePasswordError ? (
                <Text style={styles.deletePasswordError}>{deletePasswordError}</Text>
              ) : null}
              <ButtonRow style={styles.deleteModalButtons}>
                <TouchableOpacity style={styles.deleteModalCancel} onPress={() => setDeleteStep(null)}>
                  <Text style={styles.deleteModalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.deleteModalConfirm}
                  onPress={handleDeletePasswordSubmit}
                  disabled={deletePasswordLoading}
                >
                  {deletePasswordLoading ? (
                    <ActivityIndicator size="small" color={Colors.background} style={{ height: sz(18) }} />
                  ) : (
                    <Text style={styles.deleteModalConfirmText}>Next</Text>
                  )}
                </TouchableOpacity>
              </ButtonRow>
            </View>
          </View>
        </Modal>
      )}

      {/* Delete step 2 — final confirm */}
      {deleteStep === 'confirm' && (
        <Modal transparent animationType="fade" onRequestClose={() => setDeleteStep(null)}>
          <View style={styles.deleteOverlay}>
            <View style={styles.deleteModal}>
              <Text style={styles.deleteModalTitle}>Remove Organiser?</Text>
              <Text style={styles.deleteModalWarning}>
                {deleteTarget} will be removed from the whitelist.{'\n\n'}
                All their created events and every photo in those events will be permanently deleted.{'\n\n'}
                Their app account remains — they can still join events as a guest.{'\n\n'}
                This cannot be undone.
              </Text>
              <ButtonRow style={styles.deleteModalButtons}>
                <TouchableOpacity style={styles.deleteModalCancel} onPress={() => setDeleteStep(null)}>
                  <Text style={styles.deleteModalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.deleteModalConfirm} onPress={handleDeleteConfirm}>
                  <Text style={styles.deleteModalConfirmText}>Remove</Text>
                </TouchableOpacity>
              </ButtonRow>
            </View>
          </View>
        </Modal>
      )}

      {/* Deleting overlay */}
      {deleteLoading && (
        <Modal transparent animationType="fade">
          <View style={styles.deletingOverlay}>
            <ActivityIndicator size="large" color={Colors.accent} />
            <Text style={styles.deletingText}>Removing Organiser…</Text>
          </View>
        </Modal>
      )}

      {alertOverlay}
    </SafeAreaView>
  );
}

const styles = ScaledSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 0.5, borderBottomColor: '#222',
  },
  backBtn: { padding: 4 },
  backText: { fontSize: 14, color: Colors.accent, fontWeight: '600' },
  title: { fontSize: 16, fontWeight: '800', color: Colors.white },
  addBtn: { backgroundColor: Colors.accent, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  addBtnText: { fontSize: 12, fontWeight: '800', color: Colors.background },
  subtitle: { fontSize: 13, color: Colors.textMuted, paddingHorizontal: 20, paddingVertical: 12 },
  loader: { marginTop: 60 },
  list: { paddingHorizontal: 20, paddingTop: 8, gap: 8 },
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: Colors.card, borderRadius: 12, borderWidth: 0.5,
    borderColor: '#252525', paddingHorizontal: 16, paddingVertical: 14,
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowPhone: { fontSize: 15, fontWeight: '700', color: Colors.white },
  masterBadge: {
    fontSize: 10, fontWeight: '800', color: Colors.accent,
    borderWidth: 1, borderColor: Colors.accent, borderRadius: 4,
    paddingHorizontal: 5, paddingVertical: 2,
  },
  removeBtn: { borderWidth: 1, borderColor: '#444', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
  removeBtnText: { fontSize: 13, color: '#E53935', fontWeight: '600' },
  emptyText: { fontSize: 14, color: Colors.textMuted, textAlign: 'center', marginTop: 60 },
  failBox: { alignItems: 'center', marginTop: 60, gap: 14 },
  failText: { fontSize: 15, color: Colors.textMuted },
  retryBtn: { backgroundColor: Colors.accent, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 10 },
  retryText: { fontSize: 14, fontWeight: '800', color: Colors.background },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', alignItems: 'center', padding: 32 },
  box: { backgroundColor: '#1C1C1C', borderRadius: 16, padding: 24, width: '100%', borderWidth: 0.5, borderColor: '#333' },
  boxTitle: { fontSize: 15, fontWeight: '700', color: Colors.white, marginBottom: 16 },
  input: {
    backgroundColor: '#111', borderWidth: 1, borderColor: '#333',
    borderRadius: 10, padding: 12, fontSize: 15, color: Colors.white, marginBottom: 8,
  },
  errorText: { fontSize: 13, color: '#E53935', marginBottom: 8 },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  cancelBtn: { flex: 1, borderRadius: 10, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: '#333', ...POPUP_BUTTON, ...QUIET_BUTTON },
  cancelBtnText: { fontSize: 15, fontWeight: '700', color: Colors.textMuted, ...POPUP_BUTTON_TEXT },
  confirmBtn: { flex: 1, backgroundColor: Colors.accent, borderRadius: 10, padding: 14, alignItems: 'center', borderColor: Colors.accent, ...POPUP_BUTTON },
  confirmBtnText: { fontSize: 15, fontWeight: '700', color: Colors.background, ...POPUP_BUTTON_TEXT },
  deleteOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  deleteModal: { backgroundColor: '#1C1C1C', borderRadius: 16, padding: 24, width: '100%', borderWidth: 0.5, borderColor: '#333' },
  deleteModalTitle: { fontSize: 16, fontWeight: '800', color: Colors.white, marginBottom: 12 },
  deleteModalWarning: { fontSize: 13, color: Colors.textMuted, lineHeight: 20, marginBottom: 16 },
  deletePasswordInput: {
    backgroundColor: '#111', borderWidth: 1, borderColor: '#333',
    borderRadius: 10, padding: 12, fontSize: 15, color: Colors.white, marginBottom: 6,
  },
  deletePasswordError: { fontSize: 13, color: '#E53935', marginBottom: 8 },
  deleteModalButtons: { flexDirection: 'row', gap: 8, marginTop: 8 },
  deleteModalCancel: { flex: 1, borderRadius: 10, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: '#333', ...POPUP_BUTTON, ...QUIET_BUTTON },
  deleteModalCancelText: { fontSize: 15, fontWeight: '700', color: Colors.textMuted, ...POPUP_BUTTON_TEXT },
  deleteModalConfirm: { flex: 1, backgroundColor: '#E53935', borderRadius: 10, padding: 14, alignItems: 'center', borderColor: '#E53935', ...POPUP_BUTTON },
  deleteModalConfirmText: { fontSize: 15, fontWeight: '700', color: Colors.white, ...POPUP_BUTTON_TEXT },
  deletingOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', justifyContent: 'center', alignItems: 'center', gap: 16 },
  deletingText: { fontSize: 15, color: Colors.white, fontWeight: '600' },
});
