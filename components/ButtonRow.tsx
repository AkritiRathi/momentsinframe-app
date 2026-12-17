// ⭐ THE ONE ROW OF SIDE-BY-SIDE BUTTONS (2026-12-18, the user: "Yes to all" — point 34,
// before the trip; the user's rule, 2026-12-17: "if its in the same row the width has to be
// the same").
// Each button sits in its OWN equal box (flex: 1), so two buttons are exactly the same width
// whatever their outline — React Native counts an outline before sharing the width. The same
// method the app's pop-ups (lib/useAlert.tsx) use.
// ⚠ Fixed 2026-12-18 (the user's screenshots: the words were cut off in pop-ups): a button's own
// `flex: 1` inside its box made it squash to its padding in a pop-up (which takes its height
// from what is inside). Each button now keeps its natural height (flexBasis 'auto', no
// shrinking) and grows to the taller one, so both are the same height too.
// Sizes and corners: constants/buttons.ts (PAGE_BUTTON / POPUP_BUTTON).
import { Children, ReactNode, cloneElement, isValidElement, ReactElement } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

// `flex: 0` first: in React Native a positive `flex` forces a zero starting height whatever
// flexBasis says, so the button's own `flex: 1` is turned off here and it grows from its natural height.
const FILL: ViewStyle = { flex: 0, flexGrow: 1, flexShrink: 0 };

export default function ButtonRow({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const buttons = Children.toArray(children).filter(Boolean);
  return (
    <View style={[styles.row, style]}>
      {buttons.map((b, i) => (
        <View key={i} style={styles.box}>
          {isValidElement(b)
            ? cloneElement(b as ReactElement<{ style?: StyleProp<ViewStyle> }>, { style: [(b as ReactElement<{ style?: StyleProp<ViewStyle> }>).props.style, FILL] })
            : b}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  box: { flex: 1, minWidth: 0 },
});
