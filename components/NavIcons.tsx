import React from 'react';
import { Animated, Platform, StyleProp, StyleSheet, Text, TextStyle, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

// ⭐ THE BACK ARROW (←) AND THE CHEVRON (›) — ONE place for every screen
// (2026-12-17, the Look group, point 24; the user: "any universal function to
// be used for this change must be used so there is only 1 place to change
// anything if I want to later" → "Yes to all").
//
// iPhone: EXACTLY as before — the typed ← / › in the caller's own text style
// (the user, 2026-12-17: "I really like the UI for the iPhone as is").
// Android: drawn by the app (react-native-svg, already in the installed app),
// because Samsung's font draws the typed ← › thin and small. The drawing takes
// its size and colour from the same text style, so a screen passes the style it
// already had and nothing else changes.
//
// To change how the arrow / chevron looks, or to draw it on the iPhone too:
// change it HERE, once. The full-screen photo's ‹ › are drawn by the protected
// components/PhotoViewer.tsx (P5 / P15) and are NOT part of this file.

const DRAW = Platform.OS === 'android';

type Props = {
  style?: StyleProp<TextStyle>;
  /** Optional rotation for an animated chevron (SettingsRows' slide-open row). */
  animatedTransform?: any;
};

// The text style's size + colour, and the layout parts (margins, padding,
// opacity…) kept on a wrapper so the drawn shape sits where the character sat.
function readStyle(style: StyleProp<TextStyle>) {
  const s = (StyleSheet.flatten(style) || {}) as TextStyle;
  const size = typeof s.fontSize === 'number' ? s.fontSize : 14;
  const color = typeof s.color === 'string' ? s.color : '#FFFFFF';
  const box = typeof s.lineHeight === 'number' ? s.lineHeight : Math.round(size * 1.2);
  const {
    margin, marginTop, marginBottom, marginLeft, marginRight, marginHorizontal, marginVertical,
    padding, paddingTop, paddingBottom, paddingLeft, paddingRight, paddingHorizontal, paddingVertical,
    opacity, alignSelf, position, top, left, right, bottom,
  } = s as any;
  const layout = {
    margin, marginTop, marginBottom, marginLeft, marginRight, marginHorizontal, marginVertical,
    padding, paddingTop, paddingBottom, paddingLeft, paddingRight, paddingHorizontal, paddingVertical,
    opacity, alignSelf, position, top, left, right, bottom,
  };
  return { size, color, box, layout };
}

function Drawn({ style, animatedTransform, kind }: Props & { kind: 'back' | 'chevron' }) {
  const { size, color, box, layout } = readStyle(style);
  const stroke = Math.max(1.6, size / 11);
  const width = kind === 'back' ? Math.round(size * 0.95) : Math.round(size * 0.5);
  // Both drawn in a 24-unit square, centred in the text's own line height.
  const d = kind === 'back'
    ? 'M20 12H5 M11 5.5L4.5 12L11 18.5'
    : 'M9 5.5L15.5 12L9 18.5';
  const viewBox = kind === 'back' ? '0 0 24 24' : '5 0 14 24';
  const shape = (
    <Svg width={width} height={box} viewBox={viewBox} preserveAspectRatio="xMidYMid meet">
      <Path d={d} stroke={color} strokeWidth={stroke * (24 / box)} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
  if (animatedTransform) {
    return <Animated.View style={[layout, { transform: animatedTransform }]}>{shape}</Animated.View>;
  }
  return <View style={layout}>{shape}</View>;
}

/** ← — the back arrow. iPhone: the typed character; Android: drawn. */
export function BackArrow({ style }: Props) {
  if (!DRAW) return <Text style={style}>←</Text>;
  return <Drawn style={style} kind="back" />;
}

/** › — the chevron. iPhone: the typed character; Android: drawn. */
export function Chevron({ style, animatedTransform }: Props) {
  if (!DRAW) {
    return animatedTransform
      ? <Animated.Text style={[style, { transform: animatedTransform }]}>›</Animated.Text>
      : <Text style={style}>›</Text>;
  }
  return <Drawn style={style} animatedTransform={animatedTransform} kind="chevron" />;
}
