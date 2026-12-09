// ⭐ SCROLL WHILE DRAGGING — the ONE shared piece for drag-to-select on the
// Event screen, Guest Uploads, Find My Photos and the Recycle bin
// (2026-12-08, [event-scroll-change] point 5, the user's "Yes"; memory
// project_drag_select_fix.md + project_event_scroll_change.md).
//
// While a drag-to-select is running and the finger is near the top or bottom
// edge of the photo area, the photos scroll by themselves — faster the closer
// the finger is to the edge — and the screen re-checks which photo is under
// the (still) finger, so the selection keeps growing. Moving back from the
// edge, or lifting the finger (stop), ends it. It stops at the list's ends.
//
// ⛔ Protected item 5: this changes NO gesture and NO touch setting. It only
// scrolls the list while a drag that already started is running; the screen
// calls move() from its drag handlers and stop() when the drag ends.

export const EDGE_ZONE = 80;   // px from the edge where scrolling starts

// ⏸ DEAD 2026-12-09 — review after 2027-02-09; delete ONLY after the user confirms.
// Everything below is the JavaScript-thread scroller, unused since all four photo screens
// moved to the shared UI-thread one (lib/useUiDragAutoScroll.tsx — the user: "Yes";
// tested smooth on both phones 2026-12-09). EDGE_ZONE above stays: that scroller uses it.
// const MIN_STEP = 3;            // px per tick at the inner edge of the zone
// const MAX_STEP = 22;           // px per tick at (or past) the screen edge
// const TICK_MS = 16;            // about one screen frame

// export type DragAutoScrollDeps = {
//   /** The visible photo area on screen (screen coordinates), or null if unknown. */
//   getArea: () => { top: number; bottom: number } | null;
//   /** The list's current scroll position. */
//   getOffset: () => number;
//   /** The furthest the list can scroll. */
//   getMaxOffset: () => number;
//   /** Scroll the list (no animation) and keep the screen's own position in step. */
//   scrollTo: (offset: number) => void;
//   /** After a scroll step: re-check the photo under the finger (x, y on screen). */
//   onScrolled: (x: number, y: number) => void;
// };

// export type DragAutoScroll = { move: (x: number, y: number) => void; stop: () => void };

// export function createDragAutoScroll(d: DragAutoScrollDeps): DragAutoScroll {
//   let timer: ReturnType<typeof setInterval> | null = null;
//   let fx = 0;
//   let fy = 0;

//   const speed = (into: number) => {
//     const r = Math.min(1, Math.max(0, into / EDGE_ZONE));
//     return Math.round(MIN_STEP + (MAX_STEP - MIN_STEP) * r);
//   };

//   function step() {
//     const a = d.getArea();
//     if (!a) return;
//     let delta = 0;
//     if (fy > a.bottom - EDGE_ZONE) delta = speed(fy - (a.bottom - EDGE_ZONE));
//     else if (fy < a.top + EDGE_ZONE) delta = -speed(a.top + EDGE_ZONE - fy);
//     if (delta === 0) return;
//     const cur = d.getOffset();
//     const next = Math.min(Math.max(0, d.getMaxOffset()), Math.max(0, cur + delta));
//     if (next === cur) return; // at the top or bottom of the list
//     d.scrollTo(next);
//     d.onScrolled(fx, fy);
//   }

//   return {
//     move(x: number, y: number) {
//       fx = x;
//       fy = y;
//       if (!timer) timer = setInterval(step, TICK_MS);
//     },
//     stop() {
//       if (timer) { clearInterval(timer); timer = null; }
//     },
//   };
// }
