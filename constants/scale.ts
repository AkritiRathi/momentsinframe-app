import { Dimensions, PixelRatio, StyleSheet } from 'react-native';

// ⭐ THE ONE SIZE RULE (2026-12-18, the user: "Yes to all" — the Samsung UI round).
//
// Why: every size in the app was chosen by eye on the owner's iPhone, which is
// 440 points wide (the largest iPhone). The Samsung S25 Ultra gives apps 384
// units (measured over USB, density 450), so the same sizes filled ~15% more of
// its screen and it looked crowded. Sizes now follow the screen width, halfway
// (the "moderate scale" way, react-native-size-matters: size + (scaled - size) × 0.5):
//   440 wide or wider (the owner's iPhone, iPads)  → unchanged
//   393 (a normal iPhone) → ~5% smaller · 384 (the Samsung) → ~6% · 360 → ~9%
//
// Safety: a width of 0 or unknown → no change; never more than 15% smaller.
// The width is read once, when the app starts (as lib/photoGrid.ts already does).
//
// HOW TO USE
//   sz(16)                       — one size (inline styles)
//   ScaledSheet.create({...})    — instead of StyleSheet.create: every size key
//                                  (text size, line height, spacing, gaps, corners,
//                                  widths, heights, positions) goes through sz.
//   ScaledSheet.create({...}, { photoRow: true, dateHeaderText: ['lineHeight'] })
//                                — KEEP list: these entries (or only these keys)
//                                  stay exactly as written. Use it for every size
//                                  other code calculates with (drag-to-select,
//                                  crop maths, screen-width sizes). The names are
//                                  checked by the typecheck.
// Never put an already-scaled number into a ScaledSheet (it would shrink twice):
// the shared constants (Typography, buttons, SETTINGS_PAGE_MARGIN) stay plain.

const BASE_WIDTH = 440;
const STRENGTH = 0.5;
const MIN_FACTOR = 0.85;

function factorFor(width: number): number {
  if (!(width > 0)) return 1;
  const f = 1 + STRENGTH * (width / BASE_WIDTH - 1);
  return Math.min(1, Math.max(MIN_FACTOR, f));
}

export const SIZE_FACTOR = factorFor(Dimensions.get('window').width);

// One size. Values under 1 (hairlines, half-point margins) are left as they are;
// negative values round like their positive twin.
export function sz(n: number): number {
  if (SIZE_FACTOR === 1 || !Number.isFinite(n) || Math.abs(n) < 1) return n;
  const r = PixelRatio.roundToNearestPixel(Math.abs(n) * SIZE_FACTOR);
  return n < 0 ? -r : r;
}

const SCALED_KEYS = new Set([
  'fontSize', 'lineHeight',
  'padding', 'paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight',
  'paddingHorizontal', 'paddingVertical', 'paddingStart', 'paddingEnd',
  'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight',
  'marginHorizontal', 'marginVertical', 'marginStart', 'marginEnd',
  'gap', 'rowGap', 'columnGap',
  'borderRadius', 'borderTopLeftRadius', 'borderTopRightRadius',
  'borderBottomLeftRadius', 'borderBottomRightRadius',
  'width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight',
  'top', 'bottom', 'left', 'right',
]);

type Keep<T> = { [K in keyof T]?: true | string[] };

function scaleEntry(entry: Record<string, unknown>, keepKeys: true | string[] | undefined) {
  if (keepKeys === true) return entry;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(entry)) {
    const kept = Array.isArray(keepKeys) && keepKeys.includes(k);
    if (typeof v === 'number' && !kept) {
      if (SCALED_KEYS.has(k)) out[k] = sz(v);
      else if (k === 'letterSpacing') out[k] = v * SIZE_FACTOR; // not rounded: tiny values
      else out[k] = v;
    } else {
      out[k] = v;
    }
  }
  return out;
}

export const ScaledSheet = {
  create<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(styles: T & StyleSheet.NamedStyles<any>, keep?: Keep<T>): T {
    if (__DEV__ && keep) {
      for (const name of Object.keys(keep)) {
        if (!(name in styles)) console.warn(`ScaledSheet: keep-list name "${name}" is not a style in this sheet`);
      }
    }
    if (SIZE_FACTOR === 1) return StyleSheet.create(styles);
    const out: Record<string, unknown> = {};
    for (const name of Object.keys(styles)) {
      out[name] = scaleEntry((styles as Record<string, Record<string, unknown>>)[name], keep?.[name as keyof T]);
    }
    return StyleSheet.create(out as T);
  },
};
