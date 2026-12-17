// ⭐ THE TWO BUTTON SIZES (2026-12-18, the user: "All buttons should have the same corners and
// size also (page/popup wise)" → "Do it now"; the numbers are Claude's: "the code is your part").
// Every PAGE button (bottom of a page, a page's main actions) and every POP-UP button uses one
// of these, so they have the same corners, height and text size. Colours stay each button's
// own (gold, red, grey). Small row buttons (Remove / Undo / Block, the full-screen photo's
// chips) and text links (←, ×, Try again) are a different kind and do not use these.
// The outline is always the same thickness, so a button with an outline is the same size as
// one without (a filled button's outline is drawn in its own colour or transparent).
// Change a number here and every page / pop-up button follows.
import { TextStyle, ViewStyle } from 'react-native';

export const PAGE_BUTTON: ViewStyle = { borderRadius: 14, paddingVertical: 16, borderWidth: 1.5 };
export const PAGE_BUTTON_TEXT: TextStyle = { fontSize: 16, fontWeight: '700' };

export const POPUP_BUTTON: ViewStyle = { borderRadius: 12, paddingVertical: 14, borderWidth: 1.5 };
export const POPUP_BUTTON_TEXT: TextStyle = { fontSize: 16, fontWeight: '700' };

// The quiet button (Cancel, Close, Keep editing …) is a SOLID grey block, never only an outline
// (2026-12-18, the user: "the cancel button still looks smaller than the create event button" →
// "Yes"): a thin line round a dark inside looks smaller than a solid gold or red block beside it.
// The same grey as Manage Event's tiles. On a white sheet (the Upload by date calendar) the light one.
export const QUIET_BUTTON: ViewStyle = { backgroundColor: '#252525', borderColor: '#333' };
export const QUIET_BUTTON_FILL: ViewStyle = { backgroundColor: '#252525' };      // keeps its own (gold) outline
export const QUIET_BUTTON_LIGHT: ViewStyle = { backgroundColor: '#EEEEEE', borderColor: '#ccc' };
