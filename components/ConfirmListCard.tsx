// ⭐ THE ONE "CONFIRM SEVERAL PEOPLE" POP-UP (2026-12-17, the user: "Yes to all").
// Used by Allowed Guests → From contacts ("Add n people?") and Allowed Guests →
// Remove ("Remove n guests?"): a centred heading, a grey line, the people A to Z
// with their numbers (a red note under a number when needed), a scrolling list
// whose scroll bar shows on the dark card, then the action and Cancel (stacked).
// Drawn as an overlay INSIDE the screen's own page (a second Modal cannot open
// over an open one on iPhone). Cancel keeps every selection.
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../constants/colors';
import { POPUP_BUTTON, POPUP_BUTTON_TEXT, QUIET_BUTTON } from '../constants/buttons';
import { ScaledSheet } from '../constants/scale';

export type ConfirmPerson = { name: string; numbers: { phone: string; note?: string }[] };

type Props = {
  title: string;
  subtitle: string;
  people: ConfirmPerson[];      // already in the order to show (A to Z)
  actionLabel: string;
  busyLabel: string;
  busy: boolean;
  danger?: boolean;
  onAction: () => void;
  onCancel: () => void;
};

export default function ConfirmListCard({ title, subtitle, people, actionLabel, busyLabel, busy, danger, onAction, onCancel }: Props) {
  return (
    <View style={styles.overlay}>
      <View style={styles.card}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.sub}>{subtitle}</Text>
        <ScrollView style={styles.list} indicatorStyle="white" persistentScrollbar>
          {people.map((p, k) => (
            <View key={k} style={styles.person}>
              <Text style={styles.name}>{p.name}</Text>
              {p.numbers.map(n => (
                <View key={n.phone}>
                  <Text style={styles.phone}>{n.phone}</Text>
                  {!!n.note && <Text style={styles.note}>{n.note}</Text>}
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
        <TouchableOpacity style={[styles.action, danger && styles.danger, busy && styles.dim]} disabled={busy} onPress={onAction}>
          <Text style={[styles.actionText, danger && styles.dangerText]}>{busy ? busyLabel : actionLabel}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.cancel, busy && styles.dim]} disabled={busy} onPress={onCancel}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = ScaledSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: '#1C1C1C', borderRadius: 16, padding: 20, borderWidth: 0.5, borderColor: '#333', maxHeight: '85%' },
  title: { fontSize: 16, fontWeight: '800', color: Colors.white, textAlign: 'center' },
  sub: { fontSize: 13, color: Colors.textMuted, textAlign: 'center', marginTop: 4 },
  list: { flexGrow: 0, maxHeight: 300, marginVertical: 12, borderTopWidth: 0.5, borderBottomWidth: 0.5, borderColor: '#333' },
  person: { paddingVertical: 8, borderBottomWidth: 0.5, borderBottomColor: '#262626' },
  name: { fontSize: 14, fontWeight: '700', color: Colors.white },
  phone: { fontSize: 13, color: Colors.textMuted, lineHeight: 19 },
  note: { fontSize: 12, fontWeight: '700', color: Colors.danger },
  action: { backgroundColor: Colors.accent, borderRadius: 10, padding: 13, alignItems: 'center', marginBottom: 8, borderColor: Colors.accent, ...POPUP_BUTTON },
  actionText: { fontSize: 15, fontWeight: '800', color: Colors.background, ...POPUP_BUTTON_TEXT },
  danger: { backgroundColor: 'rgba(229,57,53,0.12)', borderWidth: 1, borderColor: Colors.danger },
  dangerText: { color: Colors.danger },
  cancel: { borderWidth: 1.5, borderColor: '#333', borderRadius: 10, padding: 13, alignItems: 'center', ...POPUP_BUTTON, ...QUIET_BUTTON },
  cancelText: { fontSize: 15, fontWeight: '700', color: '#999', ...POPUP_BUTTON_TEXT },
  dim: { opacity: 0.5 },
});
