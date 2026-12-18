// Allowed Guests → Add Guest → From contacts: pick SEVERAL people at once.
// 2026-12-16 (the user, Points 1-8, each "Yes" — memory: project_allowed_guests_multi_select.md):
// - a one-number contact: name, the number in grey, a tick box on the right (tap the row);
// - a two-number contact: "2 numbers" + ▼, each number with its own tick box;
// - ADDED (already on Allowed Guests) and YOU (the Organiser): no tick box;
//   BLOCKED: can still be ticked; the marks sit on the NUMBER they belong to;
// - [2026-12-16 later, the user: "Yes to all"] ticked rows STAY where they are, ticked
//   (was: moved to a "SELECTED (n)" group at the top — confusing far down the list);
//   a "Selected: names…" line above the buttons, newest first, always visible;
// - search by name or number; ticked rows show ticked in the results;
// - the gold "Add n people" → a confirmation (name order) → "Add n people" / Cancel
//   (Cancel keeps every tick); × or Android Back with ticks → "Discard your selection?";
//   the bottom bar: Cancel (left, as ×) + "Add n people" (right), only when ticked.
// The add itself (one request, then each blocked number unblocked) is done by the
// screen that opens this (onAdd), which returns true when the people were added.
// Review fixes (2026-12-16, the user: "1. Yes … 3. Yes", "1. No - \"Add n people\""):
// a number is ticked ONCE wherever it is saved (two contacts with the same number
// are ticked together, sent and counted once); unticking always works; one add per
// tap; a contact with no name is sent with an empty name, as before; a search
// with +91 / 0 in front still finds the number; Android Back never swaps a pop-up.
import { useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import SearchBox from './SearchBox';
import { Colors } from '../constants/colors';
import SelectionBar, { SELECTION_BAR_SPACE } from './SelectionBar';
import ConfirmListCard from './ConfirmListCard';
import { ScaledSheet } from '../constants/scale';
import { tripLine } from '../lib/tripLog'; // ⏱ TRIP LOG (2026-12-16) — remove after the trip

export type PickerContact = { name: string; phones: string[] };
export type PickedGuest = { phone: string; name: string; blocked: boolean };
type AlertButton = { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void };

type Props = {
  contacts: PickerContact[];
  allowedPhones: Set<string>;
  blockedPhones: Set<string>;
  ownPhone: string;
  onClose: () => void;
  onAdd: (people: PickedGuest[]) => Promise<boolean>;
  showAlert: (title: string, message?: string, buttons?: AlertButton[]) => void;
  alertOverlay: React.ReactNode;
  alertVisible: boolean;
  backAlert: () => boolean;
};

const peopleWord = (n: number) => (n === 1 ? '1 person' : `${n} people`);

// The digits to search numbers with. "+91 98765…" or "0 98765…" typed in front
// are dropped (stored numbers are the 10 digits), even when only partly typed;
// a plain 91… without "+" is dropped only past 10 digits (it may be a number).
function searchDigits(q: string): string {
  const s = q.trim();
  let d = s.replace(/\D/g, '');
  if (/^\+\s*91/.test(s)) d = d.slice(2);
  else if (d.length > 10 && d.startsWith('91')) d = d.slice(2);
  else if (/^0/.test(s) && d.startsWith('0')) d = d.slice(1);
  return d;
}

export default function ContactMultiPicker({ contacts, allowedPhones, blockedPhones, ownPhone, onClose, onAdd, showAlert, alertOverlay, alertVisible, backAlert }: Props) {
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  // The ticks, newest first: each NUMBER once, credited to the contact row it
  // was tapped on (a number saved under two contacts shows ticked under both,
  // but is sent, listed and counted once, under the row that was tapped).
  const [ticks, setTicks] = useState<{ phone: string; idx: number }[]>([]);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [adding, setAdding] = useState(false);
  const addingRef = useRef(false);

  const tickedSet = useMemo(() => new Set(ticks.map(k => k.phone)), [ticks]);
  // The "Selected:" order: every contact credited with a tick, by its FIRST tick,
  // newest first (a second number ticked later does not move the person).
  const order = useMemo(() => {
    const seen = new Set<number>();
    const oldestFirst: number[] = [];
    [...ticks].reverse().forEach(k => { if (!seen.has(k.idx)) { seen.add(k.idx); oldestFirst.push(k.idx); } });
    return oldestFirst.reverse();
  }, [ticks]);

  const statusOf = (phone: string): 'you' | 'added' | 'blocked' | null =>
    phone === ownPhone ? 'you' : allowedPhones.has(phone) ? 'added' : blockedPhones.has(phone) ? 'blocked' : null;
  const tickable = (phone: string) => { const s = statusOf(phone); return s === null || s === 'blocked'; };

  function toggle(index: number, phone: string) {
    if (adding) return;
    // Unticking always works (a mark may have changed after the tick), from any row.
    if (!tickedSet.has(phone) && !tickable(phone)) return;
    setTicks(prev => (prev.some(k => k.phone === phone) ? prev.filter(k => k.phone !== phone) : [{ phone, idx: index }, ...prev]));
  }

  function toggleExpanded(index: number) {
    setExpanded(prev => {
      const copy = new Set(prev);
      if (copy.has(index)) copy.delete(index); else copy.add(index);
      return copy;
    });
  }

  // The confirmation lists people in NAME order (the user: "Name order"), each
  // with the numbers credited to that row; every number appears once.
  const picked = useMemo(() => order
    .map(i => ({ idx: i, shown: contacts[i]?.name || contacts[i]?.phones[0] || '', name: contacts[i]?.name ?? '', phones: ticks.filter(k => k.idx === i).map(k => k.phone) }))
    .filter(r => r.phones.length > 0)
    .sort((x, y) => x.shown.localeCompare(y.shown)), [order, ticks, contacts]);
  const count = picked.length;
  const blockedCount = picked.reduce((n, p) => n + p.phones.filter(ph => blockedPhones.has(ph)).length, 0);
  // The "Selected:" line — newest tick first (the user: "Yes to all"), a few names
  // then "+n more"; the full list is in the confirmation.
  const selectedNames = order.map(i => contacts[i]?.name || contacts[i]?.phones[0] || '');

  // Search by name or number (rule G25); every contact stays in its place.
  const shownContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digits = searchDigits(q);
    return contacts
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => !q
        || c.name.toLowerCase().includes(q)
        || (digits.length > 0 && c.phones.some(p => p.includes(digits))));
  }, [contacts, search]);

  function requestClose() {
    if (adding) return;
    if (count === 0) { onClose(); return; }
    showAlert('Discard your selection?', `The ${peopleWord(count)} you ticked will not be added.`, [
      { text: 'Keep selecting', style: 'cancel', onPress: () => { try { tripLine({ kind: 'button', op: 'contacts-keep' }); } catch { /* never fail */ } } }, // ⏱ TRIP LOG
      { text: 'Discard', style: 'destructive', onPress: () => { try { tripLine({ kind: 'button', op: 'contacts-discard', n: { people: count } }); } catch { /* never fail */ } onClose(); } }, // ⏱ TRIP LOG
    ]);
  }

  function openConfirm() {
    if (count === 0 || adding) return;
    try { tripLine({ kind: 'button', op: 'contacts-confirm', n: { people: count, blocked: blockedCount } }); } catch { /* never fail */ } // ⏱ TRIP LOG
    setConfirming(true);
  }

  async function addAll() {
    if (addingRef.current) return; // one add per tap, even a very fast double tap
    addingRef.current = true;
    const people: PickedGuest[] = picked.flatMap(p => p.phones.map(phone => ({ phone, name: p.name, blocked: blockedPhones.has(phone) })));
    try { tripLine({ kind: 'button', op: 'contacts-add-all', n: { people: picked.length, numbers: people.length, blocked: blockedCount } }); } catch { /* never fail */ } // ⏱ TRIP LOG
    setAdding(true);
    let ok = false;
    try { ok = await onAdd(people); } catch { ok = false; }
    addingRef.current = false;
    setAdding(false);
    setConfirming(false);
    if (ok) onClose();
  }

  function renderNumberRow(index: number, phone: string) {
    const st = statusOf(phone);
    const on = tickedSet.has(phone);
    return (
      <TouchableOpacity key={phone} style={styles.numberRow} activeOpacity={tickable(phone) || tickedSet.has(phone) ? 0.6 : 1} onPress={() => toggle(index, phone)}>
        <Text style={styles.numberText}>{phone}</Text>
        <View style={styles.right}>
          {st === 'blocked' && <Text style={[styles.mark, styles.markBlocked]}>BLOCKED</Text>}
          {st === 'added' && <Text style={[styles.mark, styles.markAdded]}>ADDED</Text>}
          {st === 'you' && <Text style={[styles.mark, styles.markYou]}>YOU</Text>}
          {(tickable(phone) || on) && <View style={[styles.box, on && styles.boxOn]}>{on && <Text style={styles.tick}>✓</Text>}</View>}
        </View>
      </TouchableOpacity>
    );
  }

  function renderContact(index: number) {
    const c = contacts[index];
    if (!c) return null;
    const name = c.name || c.phones[0];
    if (c.phones.length === 1) {
      const phone = c.phones[0];
      const st = statusOf(phone);
      const on = tickedSet.has(phone);
      return (
        <TouchableOpacity key={index} style={styles.row} activeOpacity={tickable(phone) || tickedSet.has(phone) ? 0.6 : 1} onPress={() => toggle(index, phone)}>
          <View style={styles.rowText}>
            <Text style={styles.name} numberOfLines={1}>{name}</Text>
            <Text style={styles.sub}>{phone}</Text>
          </View>
          <View style={styles.right}>
            {st === 'blocked' && <Text style={[styles.mark, styles.markBlocked]}>BLOCKED</Text>}
            {st === 'added' && <Text style={[styles.mark, styles.markAdded]}>ADDED</Text>}
            {st === 'you' && <Text style={[styles.mark, styles.markYou]}>YOU</Text>}
            {(tickable(phone) || on) && <View style={[styles.box, on && styles.boxOn]}>{on && <Text style={styles.tick}>✓</Text>}</View>}
          </View>
        </TouchableOpacity>
      );
    }
    // Two or more numbers: ▼ opens them (a ticked number shows when open).
    const open = expanded.has(index);
    return (
      <View key={index} style={styles.multi}>
        <TouchableOpacity style={styles.row} onPress={() => toggleExpanded(index)}>
          <View style={styles.rowText}>
            <Text style={styles.name} numberOfLines={1}>{name}</Text>
            <Text style={styles.sub}>{c.phones.length} numbers</Text>
          </View>
          <Text style={styles.chevron}>{open ? '▲' : '▼'}</Text>
        </TouchableOpacity>
        {open && c.phones.map(phone => renderNumberRow(index, phone))}
      </View>
    );
  }

  return (
    <Modal
      visible
      animationType="slide"
      onRequestClose={() => {
        // Android Back: a pop-up on top keeps it (or closes, if that pop-up allows it).
        if (alertVisible) { backAlert(); return; }
        if (confirming) { if (!adding) setConfirming(false); } else requestClose();
      }}
    >
      <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.header}>
          <Text style={styles.title}>Select Contact</Text>
          <TouchableOpacity onPress={requestClose}>
            <Text style={styles.close}>×</Text>
          </TouchableOpacity>
        </View>
        <SearchBox value={search} onChangeText={setSearch} hint="Search by name or number" />
        <ScrollView contentContainerStyle={[styles.scroll, count > 0 && { paddingBottom: SELECTION_BAR_SPACE }]} keyboardShouldPersistTaps="handled">
          {shownContacts.map(({ i }) => renderContact(i))}
          {shownContacts.length === 0 && search.trim() !== '' && <Text style={styles.noMatch}>No one matches that search.</Text>}
        </ScrollView>
        {/* The shared bottom bar and confirmation (2026-12-17): the same pieces as Remove. */}
        {count > 0 && (
          <SelectionBar names={selectedNames} actionLabel={`Add ${peopleWord(count)}`} onCancel={requestClose} onAction={openConfirm} bottomInset={insets.bottom} />
        )}

        {confirming && (
          <ConfirmListCard
            title={`Add ${peopleWord(picked.length)}?`}
            subtitle="They will be added to Allowed Guests."
            people={picked.map(p => ({ name: p.shown, numbers: p.phones.map(phone => ({ phone, note: blockedPhones.has(phone) ? 'BLOCKED · will be unblocked' : undefined })) }))}
            actionLabel={`Add ${peopleWord(picked.length)}`}
            busyLabel="Adding..."
            busy={adding}
            onAction={addAll}
            onCancel={() => { try { tripLine({ kind: 'button', op: 'contacts-cancel' }); } catch { /* never fail */ } setConfirming(false); }} // ⏱ TRIP LOG
          />
        )}
        {alertOverlay}
      </View>
    </Modal>
  );
}

const styles = ScaledSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 0.5, borderBottomColor: '#222' },
  title: { fontSize: 18, fontWeight: '700', color: Colors.white },
  close: { fontSize: 28, color: Colors.textMuted, paddingHorizontal: 4 },
  scroll: { padding: 16 },
  multi: { borderBottomWidth: 0.5, borderBottomColor: '#1E1E1E' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 4, borderBottomWidth: 0.5, borderBottomColor: '#1E1E1E' },
  rowText: { flex: 1, paddingRight: 8 },
  name: { fontSize: 15, fontWeight: '700', color: Colors.white },
  sub: { fontSize: 13, color: Colors.textMuted, marginTop: 2 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chevron: { fontSize: 11, color: Colors.textMuted, marginLeft: 8 },
  numberRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 11, paddingLeft: 16, paddingRight: 4, backgroundColor: '#141414' },
  numberText: { fontSize: 14, color: Colors.accent },
  mark: { fontSize: 10, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, borderWidth: 1, overflow: 'hidden' },
  markBlocked: { color: Colors.danger, borderColor: Colors.danger },
  markAdded: { color: Colors.success, borderColor: Colors.success },
  markYou: { color: Colors.textMuted, borderColor: Colors.textMuted },
  box: { width: 22, height: 22, borderRadius: 5, borderWidth: 1.5, borderColor: '#666', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  tick: { fontSize: 14, fontWeight: '900', color: Colors.background, lineHeight: 16 },
  noMatch: { fontSize: 13, color: '#555', paddingHorizontal: 4, paddingTop: 12 },
});
