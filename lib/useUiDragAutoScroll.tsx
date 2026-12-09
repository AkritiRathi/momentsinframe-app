// ⭐ SCROLL WHILE DRAGGING — ON THE PHONE'S UI (DISPLAY) THREAD (2026-12-09,
// [drag-scroll-smooth], the user: "Yes" — tried on the Event screen, smooth on both
// phones, then used by Event, Guest Uploads, Find My Photos and the Recycle bin; memory
// project_universal_grid.md). Same behaviour as lib/dragAutoScroll.ts — while a
// drag-to-select runs and the finger is near the top or bottom edge, the photos
// scroll by themselves, faster the closer to the edge — but the steps are taken
// by Reanimated on the UI thread every display frame (useFrameCallback +
// scrollTo), so a busy JavaScript thread can no longer hold them back.
// Measured why (2026-12-09): from the JavaScript thread the steps came every
// 20-65 ms on the Samsung instead of 16, whatever we did there; on the UI thread
// every ~5 ms (Samsung) / ~9 ms (iPhone), none later than 21 ms — smooth, no grey
// photos (tested on all four screens, both phones).
//
// How it fits: the screen's FlashList draws its rows inside OUR scroll view
// (renderScrollComponent = ScrollComponent below, created ONCE — a new one would
// rebuild the list); FlashList still gets every scroll report and draws the rows
// that come into view. The screen calls move(x, y) from its drag handlers (as
// before) and stop() when the drag ends; it re-checks the photo under the
// finger from its list's onScroll (onDragUpdate with the last finger position).
//
// ⛔ Protected item 5: NO gesture and NO touch setting changes here.
import { forwardRef, useCallback, useMemo, useRef } from 'react';
import Animated, { useAnimatedRef, useSharedValue, useFrameCallback, useScrollOffset, scrollTo } from 'react-native-reanimated';
import { EDGE_ZONE } from './dragAutoScroll';

const MIN_STEP = 3;      // px per 16 ms at the inner edge of the zone (the same speeds as before)
const MAX_STEP = 22;     // px per 16 ms at (or past) the screen edge
const TICK_MS = 16;
const MAX_FRAME_MS = 48; // a late frame counts as at most this long (no jump after a stall)

export type UiDragAutoScrollDeps = {
  /** The visible photo area on screen (screen coordinates), or null if unknown. */
  getArea: () => { top: number; bottom: number } | null;
  /** The furthest the list can scroll. */
  getMaxOffset: () => number;
};

export function useUiDragAutoScroll(d: UiDragAutoScrollDeps) {
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scrollRef);   // the list's position, kept on the UI thread
  const fingerY = useSharedValue(0);
  const top = useSharedValue(0);
  const bottom = useSharedValue(0);
  const maxOff = useSharedValue(0);
  const lastSet = useSharedValue(-1);          // where we last scrolled to (-1 = none yet)
  const depsRef = useRef(d);
  depsRef.current = d;
  const activeRef = useRef(false);

  // The step, made ONCE (review 2026-12-09: a new function on every redraw made
  // useFrameCallback re-register it each time — the frame loop restarted).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const onFrame = useCallback((f: { timeSincePreviousFrame: number | null }) => {
    'worklet';
    const y = fingerY.value;
    let into = 0;
    let dir = 0;
    if (y > bottom.value - EDGE_ZONE) { into = y - (bottom.value - EDGE_ZONE); dir = 1; }
    else if (y < top.value + EDGE_ZONE) { into = top.value + EDGE_ZONE - y; dir = -1; }
    if (dir === 0) { lastSet.value = -1; return; }
    const dt = f.timeSincePreviousFrame ?? TICK_MS;
    const r = Math.min(1, Math.max(0, into / EDGE_ZONE));
    const speed = MIN_STEP + (MAX_STEP - MIN_STEP) * r;
    const delta = dir * speed * Math.min(Math.max(0, dt), MAX_FRAME_MS) / TICK_MS;
    // The list's report of where it is can arrive a frame late; never step from an
    // older place than we already sent it to (in the direction we are going), but
    // do follow the list if it moved further itself (its own corrections).
    const reported = offset.value;
    // A big difference is the list itself moving (e.g. keeping the photos in view
    // while rows above get their real height) — follow it, never undo it (review
    // 2026-12-09). A small one is just a late report — keep going from where we were.
    const cur = lastSet.value < 0 || Math.abs(reported - lastSet.value) > 100
      ? reported
      : dir > 0 ? Math.max(reported, lastSet.value) : Math.min(reported, lastSet.value);
    const next = Math.min(Math.max(0, maxOff.value), Math.max(0, cur + delta));
    if (next === cur) return; // at the top or bottom of the list
    scrollTo(scrollRef, 0, next, false);
    lastSet.value = next;
  }, []);
  const frame = useFrameCallback(onFrame, false);

  const move = useCallback((x: number, y: number) => {
    const a = depsRef.current.getArea();
    if (!a) return;
    top.value = a.top;
    bottom.value = a.bottom;
    maxOff.value = depsRef.current.getMaxOffset();
    fingerY.value = y;
    if (!activeRef.current) {
      activeRef.current = true;
      lastSet.value = -1;
      frame.setActive(true);
    }
  }, [frame]); // eslint-disable-line react-hooks/exhaustive-deps

  const stop = useCallback(() => {
    if (!activeRef.current) return;
    activeRef.current = false;
    frame.setActive(false);
    lastSet.value = -1;
  }, [frame]); // eslint-disable-line react-hooks/exhaustive-deps

  // The list's scroll view, made ONCE: Reanimated's ref and FlashList's own ref
  // both point at it (FlashList hands its ref through, hooks/useSecondaryProps.tsx).
  const ScrollComponent = useMemo(() => {
    const C = forwardRef<any, any>(function UiDragScrollView(props, ref) {
      const setRef = useCallback((node: any) => {
        // A list drawn FRESH (delete mode / My Uploads switched, or a reload) always
        // starts at the top: say so at once — the position reader keeps the old
        // place until the first scroll, and a drag before that would jump there
        // (2026-12-09, [mode-switch-blank], the user: "Yes").
        if (node) { offset.value = 0; lastSet.value = -1; }
        scrollRef(node);
        if (typeof ref === 'function') ref(node);
        else if (ref) (ref as { current: any }).current = node;
      }, [ref]);
      return <Animated.ScrollView {...props} ref={setRef} />;
    });
    return C;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return { move, stop, isActive: () => activeRef.current, ScrollComponent };
}

