// ⭐ THE ONE PEOPLE-LIST PAGE (2026-12-17, the user: "if both these pages (manage
// guest and allowed guest) have the same design why can we not make a shared
// function for the entire page - what will change is just the functions on each
// page." → "Yes to all").
// Used by Manage Guests (app/manage-guests.tsx — Block / Unblock several) and
// Allowed Guests (app/(master)/event-detail.tsx — Remove several).
// What lives HERE, once:
//   the header (title + ×), the grey description, the search box, the list area,
//   the row's mark button (Block / Unblock / Remove → Undo), the dimmed marked row,
//   the shown name of a marked person (sign-in name, else contact name, else the
//   number — lib/personOrder.ts shownPersonName), the bottom bar (SelectionBar),
//   the confirmation card (ConfirmListCard), "Discard your selection?", and what
//   × / Android Back do (card → discard question → close).
// What each page passes: its rows, anything under the search box (Allowed
// Guests' Add Guest), the action word, the card's sentence, and the step that
// runs the marks.
import { ReactNode, useRef, useState } from 'react';
import { ScrollView, StyleProp, StyleSheet, Text, TextStyle, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Colors } from '../constants/colors';
import SearchBox from './SearchBox';
import SelectionBar, { SELECTION_BAR_SPACE } from './SelectionBar';
import ConfirmListCard from './ConfirmListCard';
import type { AlertButton } from '../lib/useAlert';
import { ScaledSheet } from '../constants/scale';

export type PersonMark = { phone: string; name: string };

type ShowAlert = (title: string, message?: string, buttons?: AlertButton[]) => void;

/**
 * The marks of one page. `pastVerb` is the word for the Discard question
 * ("removed", "blocked", "unblocked"); `onClose` leaves the page.
 */
// ⛔ `leavesScreen` (2026-12-18): true when onClose leaves a whole SCREEN (Manage
// Guests). The marks are then NOT cleared on Discard — the page is going anyway.
// Clearing them un-dims the rows in the same step as the screen closes, and on
// Android that blanked the whole app ("addViewAt … View already has a parent",
// the Samsung's log 2026-12-18; react-native-screens issue #4677). A panel
// (Allowed Guests) stays in memory, so there the marks are cleared as before.
export function usePeopleMarks(showAlert: ShowAlert, pastVerb: string, onClose: () => void, leavesScreen = false) {
  const [marks, setMarks] = useState<PersonMark[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false); // one run per tap, even a very fast double tap

  function isMarked(phone: string) {
    return marks.some(m => m.phone === phone);
  }

  /** Mark / unmark a person; the newest mark comes first (the Selected line). */
  function toggle(mark: PersonMark): PersonMark[] {
    if (runningRef.current) return marks;
    const next = isMarked(mark.phone) ? marks.filter(m => m.phone !== mark.phone) : [mark, ...marks];
    setMarks(next);
    return next;
  }

  function clear() {
    setMarks([]);
    setConfirming(false);
  }

  function askDiscard(thenClose: boolean) {
    const n = marks.length;
    showAlert('Discard your selection?', `The ${n === 1 ? '1 guest' : `${n} guests`} you marked will not be ${pastVerb}.`, [
      { text: 'Keep selecting', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => { if (!(thenClose && leavesScreen)) setMarks([]); if (thenClose) onClose(); } },
    ]);
  }

  /** × : with marks ask first, else leave the page. */
  function close() {
    if (runningRef.current) return;
    if (marks.length > 0) { askDiscard(true); return; }
    onClose();
  }

  /** Android Back (no pop-up on top): the card first, then the same as ×. */
  function back() {
    if (confirming) { if (!runningRef.current) setConfirming(false); return; }
    close();
  }

  /** Runs the page's step once; the marks are cleared after it (success or not). */
  async function run(step: (marks: PersonMark[]) => Promise<void>) {
    if (runningRef.current || marks.length === 0) return;
    runningRef.current = true;
    setRunning(true);
    try {
      await step(marks);
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }

  return { marks, setMarks, confirming, setConfirming, running, isMarked, toggle, clear, askDiscard, close, back, run };
}

export type PeopleMarks = ReturnType<typeof usePeopleMarks>;

/** The row's mark button: Block / Unblock / Remove, and Undo once marked. */
export function MarkButton({ marked, label, tone, disabled, onPress }: {
  marked: boolean;
  label: string;
  tone: 'red' | 'green';
  disabled?: boolean;     // the other kind while marking (greyed)
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={[marked ? styles.undoBtn : [styles.markBtn, tone === 'green' && styles.markBtnGreen], disabled && styles.greyed]}
      disabled={disabled}
      onPress={(e) => { e.stopPropagation(); onPress(); }}
    >
      <Text style={marked ? styles.undoBtnText : [styles.markBtnText, tone === 'green' && styles.markBtnTextGreen]}>
        {marked ? 'Undo' : label}
      </Text>
    </TouchableOpacity>
  );
}

/** A marked row's person lines are dimmed (the button stays clear). ⛔ The box that takes this
 *  style needs collapsable={false}: Android must not rebuild it when the dimming switches. */
export const markedRowStyle: ViewStyle = { opacity: 0.45 };

type Props = {
  title: string;
  description: string;
  search: string;
  onSearch: (text: string) => void;
  searchWrapStyle?: StyleProp<ViewStyle>;
  searchInputStyle?: StyleProp<TextStyle>;
  belowSearch?: ReactNode;          // Allowed Guests: the Add Guest button
  children: ReactNode;              // the rows
  marks: PeopleMarks;
  actionVerb: string;               // "Remove" / "Block" / "Unblock"
  danger: boolean;                  // red action (Remove, Block) or gold (Unblock)
  confirmSubtitle: string;
  busyLabel: string;
  onRun: () => void;
  bottomInset: number;
};

export default function PeopleListPage(p: Props) {
  const n = p.marks.marks.length;
  const label = `${p.actionVerb} ${n === 1 ? '1 guest' : `${n} guests`}`;
  return (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>{p.title}</Text>
        <TouchableOpacity onPress={p.marks.close}>
          <Text style={styles.close}>×</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.desc}>{p.description}</Text>
      <SearchBox value={p.search} onChangeText={p.onSearch} wrapStyle={p.searchWrapStyle ?? styles.searchWrap} inputStyle={p.searchInputStyle} />
      {p.belowSearch}
      <ScrollView contentContainerStyle={styles.scroll}>
        {p.children}
        {n > 0 && <View style={{ height: SELECTION_BAR_SPACE }} />}
      </ScrollView>
      {n > 0 && (
        <SelectionBar
          names={p.marks.marks.map(m => m.name)}
          actionLabel={label}
          danger={p.danger}
          onCancel={() => p.marks.askDiscard(false)}
          onAction={() => p.marks.setConfirming(true)}
          bottomInset={p.bottomInset}
        />
      )}
      {p.marks.confirming && (
        <ConfirmListCard
          title={`${label}?`}
          subtitle={p.confirmSubtitle}
          people={[...p.marks.marks].sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' })).map(m => ({ name: m.name, numbers: [{ phone: m.phone }] }))}
          actionLabel={label}
          busyLabel={p.busyLabel}
          busy={p.marks.running}
          danger={p.danger}
          onAction={p.onRun}
          onCancel={() => p.marks.setConfirming(false)}
        />
      )}
    </>
  );
}

const styles = ScaledSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 0.5, borderBottomColor: '#222' },
  title: { fontSize: 18, fontWeight: '700', color: Colors.white, flex: 1 },
  close: { fontSize: 28, color: Colors.textMuted, paddingHorizontal: 4 },
  desc: { fontSize: 13, color: Colors.textMuted, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, lineHeight: 19 },
  searchWrap: { paddingHorizontal: 16, paddingVertical: 10 },
  scroll: { padding: 16, gap: 8 },
  markBtn: { paddingHorizontal: 10, paddingVertical: 6, backgroundColor: 'rgba(229,57,53,0.1)', borderRadius: 6, borderWidth: 0.5, borderColor: 'rgba(229,57,53,0.4)' },
  markBtnText: { fontSize: 12, fontWeight: '700', color: '#E53935' },
  markBtnGreen: { backgroundColor: 'rgba(100,220,100,0.08)', borderColor: 'rgba(100,220,100,0.3)' },
  markBtnTextGreen: { color: '#4CAF50' },
  undoBtn: { paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#252525', borderRadius: 6, borderWidth: 0.5, borderColor: '#444' },
  undoBtnText: { fontSize: 12, fontWeight: '700', color: '#BBB' },
  greyed: { opacity: 0.35 },
});
