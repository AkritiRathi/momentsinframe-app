// ⭐ THE PHOTO ORDER CHOSEN ON THE EVENT SCREEN, FOR GUEST UPLOADS + FIND MY PHOTOS
// (2026-12-10, the user: "Guest Uploads and Find My Photos should follow the sorting the
// user has chosen on the Event Screen"; memory project_universal_grid.md). The Event
// screen's My Settings → Photo order is saved on the phone (one choice for every event on
// that phone); Newest first when never chosen — the Event screen's own default. These two
// screens read it each time they load and order BOTH galleries by it. A "Complete event
// photos" event keeps its file-name order (callers skip this for it).
import * as SecureStore from 'expo-secure-store';

export type PhotoOrder = 'asc' | 'desc';

/** The same key the Event screen writes (app/event.tsx, My Settings → Photo order). */
const ORDER_KEY = 'gallery_sort_order';

export async function readPhotoOrder(): Promise<PhotoOrder> {
  try {
    const v = await SecureStore.getItemAsync(ORDER_KEY);
    return v === 'asc' || v === 'desc' ? v : 'desc';
  } catch {
    return 'desc';
  }
}

/** Oldest → newest by the date shown, then reversed for Newest first. A new array. */
export function inPhotoOrder<T>(list: T[], order: PhotoOrder, dateOf: (item: T) => string | null | undefined): T[] {
  const time = (x: T) => new Date(dateOf(x) || 0).getTime();
  const asc = [...list].sort((a, b) => time(a) - time(b));
  return order === 'desc' ? asc.reverse() : asc;
}

/** The words for the grey lines: "newest first" / "oldest first". */
export function orderWords(order: PhotoOrder): string {
  return order === 'desc' ? 'newest first' : 'oldest first';
}
