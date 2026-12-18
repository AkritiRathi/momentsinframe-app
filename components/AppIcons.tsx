import React from 'react';
import { Platform, StyleProp, StyleSheet, Text, TextStyle, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Colors } from '../constants/colors';
import { sz } from '../constants/scale';

// ⭐ THE APP'S ICONS — ONE place for every screen (2026-12-17, the Look group,
// point 30; the user: "any universal function to be used for this change must
// be used so there is only 1 place to change anything" → "Yes to all").
//
// iPhone: EXACTLY as before — the same emoji, in the caller's own text style
// (the user: "I really like the UI for the iPhone as is").
// Android: simple line icons drawn by the app (react-native-svg, already in the
// installed app), because each Android phone draws emoji in its own style. Size
// comes from the caller's text style; colour from `color`, else each icon's own.
//
// To change an icon, or to draw it on the iPhone too: change it HERE, once.
// (Line shapes after the open "Lucide" icon set, ISC licence.)
// Emoji written INSIDE a sentence (e.g. "Open ⚙️ → My Settings") stay as text.

export type IconName = 'gear' | 'bell' | 'camera' | 'clapper' | 'eye' | 'eyeOff' | 'calendar' | 'lock';

// The iPhone's emoji — exactly the characters the screens showed before.
const EMOJI: Record<IconName, string> = {
  gear: '⚙️',
  bell: '🔔',
  camera: '📷',
  clapper: '🎬',
  eye: '👁️',
  eyeOff: '🙈',
  calendar: '📅',
  lock: '🔒',
};

// Android: each icon's own colour unless the screen passes one.
const COLOUR: Record<IconName, string> = {
  gear: Colors.textMuted,
  bell: Colors.accent,
  camera: Colors.white,
  clapper: Colors.white,
  eye: Colors.textMuted,
  eyeOff: Colors.textMuted,
  calendar: Colors.textMuted,
  lock: Colors.accent,
};

function shapes(name: IconName, c: string) {
  const p = { stroke: c, strokeWidth: 2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (name) {
    case 'gear': return (<>
      <Path {...p} d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <Circle {...p} cx={12} cy={12} r={3} /></>);
    case 'bell': return (<>
      <Path {...p} d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <Path {...p} d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>);
    case 'camera': return (<>
      <Path {...p} d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
      <Circle {...p} cx={12} cy={13} r={3} /></>);
    case 'clapper': return (<>
      <Path {...p} d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z" />
      <Path {...p} d="m6.2 5.3 3.1 3.9" />
      <Path {...p} d="m12.4 3.4 3.1 4" />
      <Path {...p} d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /></>);
    case 'eye': return (<>
      <Path {...p} d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <Circle {...p} cx={12} cy={12} r={3} /></>);
    case 'eyeOff': return (<>
      <Path {...p} d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <Path {...p} d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <Path {...p} d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <Path {...p} d="m2 2 20 20" /></>);
    case 'calendar': return (<>
      <Path {...p} d="M8 2v4" /><Path {...p} d="M16 2v4" />
      <Rect {...p} x={3} y={4} width={18} height={18} rx={2} />
      <Path {...p} d="M3 10h18" /></>);
    case 'lock': return (<>
      <Rect {...p} x={3} y={11} width={18} height={11} rx={2} />
      <Path {...p} d="M7 11V7a5 5 0 0 1 10 0v4" /></>);
  }
}

type Props = { name: IconName; style?: StyleProp<TextStyle>; /** Android colour (the iPhone shows the emoji). */ color?: string };

export default function AppIcon({ name, style, color }: Props) {
  if (Platform.OS !== 'android') return <Text style={style}>{EMOJI[name]}</Text>;
  const s = (StyleSheet.flatten(style) || {}) as TextStyle;
  // A passed fontSize is already through the size rule (the caller's ScaledSheet); only the
  // fallback needs it (2026-12-18, constants/scale.ts).
  const size = typeof s.fontSize === 'number' ? s.fontSize : sz(16);
  const box = Math.round(size * 1.15);
  const { margin, marginTop, marginBottom, marginLeft, marginRight, marginHorizontal, marginVertical, opacity } = s as any;
  return (
    <View style={{ margin, marginTop, marginBottom, marginLeft, marginRight, marginHorizontal, marginVertical, opacity }}>
      <Svg width={box} height={box} viewBox="0 0 24 24">{shapes(name, color ?? COLOUR[name])}</Svg>
    </View>
  );
}
