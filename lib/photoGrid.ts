// ⭐ THE ONE PHOTO GRID SIZE (2026-12-09, [universal-grid] stage 1 — the user:
// "Yes for all 4"; memory project_universal_grid.md). Event, Guest Uploads,
// Find My Photos and the Recycle bin all draw 3 photos per row with 2-pixel
// gaps, the size the Event screen has always used. Change it here and every
// grid follows — and so does every drag-to-select, which reads these numbers
// to find the photo under the finger (protected item 5).
import { Dimensions } from 'react-native';

export const GRID_COLS = 3;
export const GRID_GAP = 2;
export const GRID_THUMB_SIZE = (Dimensions.get('window').width - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS;
