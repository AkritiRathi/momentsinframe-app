import { StyleProp, StyleSheet, Text, TextStyle, View } from 'react-native';
import { Colors } from '../constants/colors';
import { ScaledSheet, sz } from '../constants/scale';

// ⭐ THE ONE WAY THE APP DESCRIBES A PERSON IN A LIST (the user, 2026-10-31:
// "I want the display of the name in the Allowed Guests to be the same as in
// Manage Guests"). Three lines, always in this order:
//   1. the name they signed in with (bold) · N photos
//   2. the name saved in THIS phone's contacts, or "Number not in contacts"
//   3. their number, then "· BLOCKED" when blocked (or "· REMOVED", same place
//      and style, when taken off Allowed Guests — 2026-11-06; not dimmed)
// Used by Manage Guests, Allowed Guests, the Admins panel and the Add Admin
// picker, so the lists cannot describe the same person differently again
// (Allowed Guests and the Admins panel had lines 1 and 2 swapped).
// Dimmed means exactly one thing: blocked.
// ⭐ 2026-12-16 (the user: "Yes to all"): line 1 is decided HERE, once — every
// list passes only the name the person signed in with; none → "Not signed in
// yet" in the same white bold (it used to fall back, per screen, to the name
// they were added with — then lines 1 and 2 said the same). A long name wraps
// and "· N photos" moves under it, never over a button beside the row.

type Props = {
  /** The name they SIGNED IN with; empty / null → "Not signed in yet". */
  name?: string | null;
  contactName?: string | null;
  phone: string;
  /** Leave out to show no photo count. */
  photoCount?: number | null;
  blocked?: boolean;
  /** Taken off Allowed Guests (invite-only event). BLOCKED wins if both. */
  removed?: boolean;
  /** Optional overrides, for a list with its own sizes (the Add Admin picker). */
  nameStyle?: StyleProp<TextStyle>;
  subStyle?: StyleProp<TextStyle>;
};

export function PersonLines({ name, contactName, phone, photoCount, blocked, removed, nameStyle, subStyle }: Props) {
  const nameText = <Text style={[styles.name, nameStyle, blocked && styles.blocked]}>{name?.trim() ? name : 'Not signed in yet'}</Text>;
  return (
    <>
      {photoCount != null ? (
        <View style={styles.nameLine}>
          {nameText}
          <Text style={[styles.sub, { marginLeft: sz(6) }, subStyle, blocked && styles.blocked]}>· {photoCount} {photoCount === 1 ? 'photo' : 'photos'}</Text>
        </View>
      ) : nameText}
      <Text style={[styles.sub, subStyle, blocked && styles.blocked]}>{contactName || 'Number not in contacts'}</Text>
      <View style={styles.line}>
        <Text style={[styles.sub, subStyle, blocked && styles.blocked]}>{phone}</Text>
        {blocked && <Text style={[styles.badge, { marginLeft: sz(6) }]}>· BLOCKED</Text>}
        {!blocked && removed && <Text style={[styles.badge, { marginLeft: sz(6) }]}>· REMOVED</Text>}
      </View>
    </>
  );
}

const styles = ScaledSheet.create({
  line: { flexDirection: 'row', alignItems: 'center' },
  nameLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  name: { fontSize: 14, fontWeight: '700', color: Colors.white, flexShrink: 1 },
  sub: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
  blocked: { color: Colors.textMuted },
  badge: { fontSize: 10, fontWeight: '800', color: '#E53935' },
});
