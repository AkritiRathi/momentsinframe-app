import React, { useEffect, useRef } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Switch, SwitchProps } from 'react-native';
import { Colors } from '../constants/colors';
import { sz } from '../constants/scale';

// ⭐ THE ON/OFF SWITCH — ONE place for every screen (2026-12-17, the Look group,
// point 29; the user: "any universal function to be used for this change must
// be used so there is only 1 place to change anything" → "Yes to all").
//
// iPhone: EXACTLY as before — the phone's own switch, with the same props the
// screen passes (the user: "I really like the UI for the iPhone as is").
// Android: drawn by the app to look like the iPhone's — a pill the size of the
// iPhone switch, gold when on, a big white knob, greyed (not tappable) when it
// cannot be changed. Samsung's own switch was small and thin, and a switch you
// could not change looked like a normal "off".
//
// To change how the switch looks: change it HERE, once.

// The iPhone switch's size (51 x 31, knob 27), through the one size rule (constants/scale.ts,
// 2026-12-18) so the drawn switch matches the rest of the screen on a narrow Android phone.
// Scaled ONCE here (this file keeps a plain StyleSheet); H is built from the knob so the knob
// stays centred after rounding.
const KNOB = sz(27);
const PAD = sz(2);
const H = KNOB + PAD * 2;
const W = sz(51);

export default function AppSwitch(props: SwitchProps) {
  if (Platform.OS !== 'android') return <Switch {...props} />;
  return <DrawnSwitch {...props} />;
}

function DrawnSwitch({ value, onValueChange, disabled, trackColor, thumbColor }: SwitchProps) {
  const on = !!value;
  const x = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(x, { toValue: on ? 1 : 0, duration: 160, useNativeDriver: false }).start();
  }, [on, x]);
  const onColor = (trackColor?.true as string) ?? Colors.accent;
  const offColor = (trackColor?.false as string) ?? '#333';
  const bg = x.interpolate({ inputRange: [0, 1], outputRange: [offColor, onColor] });
  const left = x.interpolate({ inputRange: [0, 1], outputRange: [PAD, W - KNOB - PAD] });
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled: !!disabled }}
      disabled={!!disabled}
      onPress={() => onValueChange?.(!on)}
      hitSlop={8}
      style={disabled ? styles.disabled : undefined}
    >
      <Animated.View style={[styles.track, { backgroundColor: bg }]}>
        <Animated.View style={[styles.knob, { left, backgroundColor: (thumbColor as string) ?? Colors.white }]} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { width: W, height: H, borderRadius: H / 2, justifyContent: 'center' },
  knob: {
    position: 'absolute', top: PAD, width: KNOB, height: KNOB, borderRadius: KNOB / 2,
    elevation: 2,
  },
  disabled: { opacity: 0.4 },
});
