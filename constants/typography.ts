// ⭐ ANDROID TEXT SPACING — ONE place (2026-12-17, the Look group, point 25;
// the user: "only 1 place to change anything" → "Yes to all"). Android adds
// extra space above and below text, so buttons and rows look taller than on the
// iPhone. This switches it off. The iPhone ignores this setting, so the iPhone
// does not change. Used by every style below, by the pop-ups (lib/useAlert.tsx)
// and — when it is built — by the shared button (point 34).
export const noFontPadding = { includeFontPadding: false } as const;

export const Typography = {
  heading:        { ...noFontPadding, fontSize: 26, fontWeight: '800' as const },
  eventName:      { ...noFontPadding, fontSize: 22, fontWeight: '600' as const },
  sectionHeading: { ...noFontPadding, fontSize: 18, fontWeight: '500' as const },
  inputLabel:     { ...noFontPadding, fontSize: 12, fontWeight: '700' as const, letterSpacing: 1 },
  body:           { ...noFontPadding, fontSize: 14, lineHeight: 20 },
  buttonText:     { ...noFontPadding, fontSize: 15, fontWeight: '700' as const },
  caption:        { ...noFontPadding, fontSize: 12, lineHeight: 18 },
};
