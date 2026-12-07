// ⭐ LONG-PRESS PULSE — the ONE shared piece (2026-12-08). The user: "on long press
// there is no slight blink that the selection has started - can this be done" →
// "Yes for all" (memory project_event_scroll_change.md).
//
// When a long press STARTS select mode, the photo under the finger gives a quick,
// visible pulse: it shrinks a little and springs back (about a fifth of a second),
// while its tick appears. Used by the photo tiles of the Event screen, Guest
// Uploads, Find My Photos and the Recycle bin; the website's matching piece is
// pulseTile in onealbum-trial src/app/e/[slug]/page.tsx.
//
// ⛔ VISUAL ONLY. RULES G67: haptic feedback (vibration) is NEVER to be added.
// ⛔ Protected item 5: this changes no gesture and no touch setting — the tile's
// own long press calls pulse(); nothing here handles touches.

import React, { forwardRef, useImperativeHandle } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withSequence, withTiming, withSpring } from 'react-native-reanimated';

export type PulseHandle = { pulse: () => void };

export const LongPressPulse = forwardRef<PulseHandle, { children: React.ReactNode; style?: StyleProp<ViewStyle> }>(
  function LongPressPulse({ children, style }, ref) {
    const scale = useSharedValue(1);
    useImperativeHandle(ref, () => ({
      pulse: () => {
        scale.value = withSequence(
          withTiming(0.9, { duration: 90 }),
          withSpring(1, { damping: 12, stiffness: 260 }),
        );
      },
    }), [scale]);
    const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
    return <Animated.View style={[{ flex: 1 }, style, animated]}>{children}</Animated.View>;
  },
);
