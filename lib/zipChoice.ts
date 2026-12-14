import { getMyEmail, requestZipEmail } from './api';
import { tripLine } from './tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip

// ⭐ THE ZIP CHOICE — ONE PIECE FOR ALL THREE SCREENS (2026-12-06, the user's
// Point 3 — memory project_email_download_link.md). Event, Guest Uploads and
// Find My Photos call this when "Save as ZIP" is tapped. The website's event
// page does the same (src/app/e/[slug]/page.tsx).
//   - An email saved in Your Details → "How would you like your ZIP?":
//     Download on phone / Email me the download link / Cancel — for ANY number
//     of photos, even 1.
//   - No email → exactly as before: "Save as N ZIP files?" (50 a ZIP), plus
//     the tip line when 2 or more ZIPs are needed.
//   - Download on phone → that same "Save as N ZIP files?", unchanged.
//   - Email me the download link → the server checks access ONCE and builds
//     the ZIP in the background; an OK-only message says the link is coming.
// The email is read from the account each time (nothing guessed: if it cannot
// be read, the screen behaves as if there is none — the normal ZIP).

type ShowAlert = (
  title: string,
  message?: string,
  buttons?: { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void }[],
  detail?: string,
  rowButtons?: boolean,
  justify?: boolean,
  backCloses?: boolean,
  tip?: string,
) => void;

// Shown on its own line under the message, "Tip:" in yellow (lib/useAlert.tsx
// adds the label) — 2026-12-07, the user: "Yes, go ahead for both".
const TIP = 'add your email in Your Details to get one download link instead.';

// One emailed-ZIP request at a time from this phone (review, 2026-12-06): a
// second tap while the first is still being sent does not make a second one.
let sending = false;

/**
 * The ids in the order the screen shows them (the grid's rows), others last.
 * A row holds either `photos` (Event, Guest Uploads) or photo `ids` (Find My
 * Photos — 2026-12-06, overnight B1, the user: "Yes for all").
 */
function inScreenOrder(ids: string[], rows: unknown[]): string[] {
  const pos = new Map<string, number>();
  for (const r of rows) {
    const row = r as { type?: string; photos?: { id?: string }[]; ids?: unknown[] };
    if (Array.isArray(row?.photos)) for (const p of row.photos) if (p?.id && !pos.has(p.id)) pos.set(p.id, pos.size);
    if (row?.type === 'photo_row' && Array.isArray(row.ids)) {
      for (const id of row.ids) if (typeof id === 'string' && !pos.has(id)) pos.set(id, pos.size);
    }
  }
  return [...ids].sort((a, b) => (pos.get(a) ?? Number.MAX_SAFE_INTEGER) - (pos.get(b) ?? Number.MAX_SAFE_INTEGER));
}

export async function chooseZip(o: {
  ids: string[];
  slug: string;
  showAlert: ShowAlert;
  saveOnPhone: (ids: string[]) => void;
  // The screen's grid rows, so the emailed ZIP keeps the screen's order
  // (selection order is the order photos were tapped — review, 2026-12-06).
  rows?: unknown[];
  // Leaves select mode once the person taps OK on "Download link on its way"
  // (2026-12-06, overnight B12, the user: "Yes for all") — as after any download.
  onEmailed?: () => void;
}): Promise<void> {
  const { ids, slug, showAlert, saveOnPhone } = o;
  tripLine({ kind: 'button', op: 'zip-choice', n: { n: ids.length } }); // ⏱ TRIP LOG (every screen's ZIP comes here)
  const zipCount = Math.ceil(ids.length / 50);
  // '' = none, undefined = could not read (or no answer in 4 seconds — B4).
  const email = await getMyEmail(4000);

  const askZip = (withTip: boolean) => {
    const base = zipCount > 1
      ? `A ZIP holds up to 50 photos, so your ${ids.length} photos will be saved as ${zipCount} ZIP files.`
      : `A ZIP holds up to 50 photos, so your ${ids.length} photo${ids.length === 1 ? '' : 's'} will be saved as one ZIP file.`;
    showAlert(
      zipCount > 1 ? `Save as ${zipCount} ZIP files?` : 'Save as a ZIP file?',
      base,
      [
        { text: 'Save as ZIP', onPress: () => saveOnPhone(ids) },
        { text: 'Cancel', style: 'cancel' },
      ],
      undefined, false, true, undefined,
      withTip && zipCount > 1 ? TIP : undefined
    );
  };

  // No email → the tip; could not read → no tip (they may have one).
  if (!email) { askZip(email === ''); return; }

  showAlert(
    'How would you like your ZIP?',
    // 2026-12-14 (the user: "Yes to all"): every pop-up has a grey line.
    'Download it to this phone now, or get a download link by email.',
    [
      { text: 'Download on phone', onPress: () => askZip(false) },
      {
        text: 'Email me the download link',
        onPress: async () => {
          if (sending) return;
          sending = true;
          // 2026-12-10 overnight check (the user: "Yes"): something shows at once while it
          // sends (up to 20 s), like the website's "Sending…". No buttons: it closes when the
          // answer comes.
          showAlert('Sending…', 'Sending your request for the download link.', []);
          let r: { success?: boolean; email?: string; error?: string } | null = null;
          try {
            r = await requestZipEmail(slug, inScreenOrder(ids, o.rows ?? []));
          } finally {
            sending = false;
          }
          if (r?.success) {
            showAlert(
              'Download link on its way',
              `Your download link will be emailed to ${r.email || email} shortly. You can close the app. Please do not reply to that email; replies are not read.`,
              [{ text: 'OK', onPress: () => o.onEmailed?.() }],
              undefined, false, true
            );
          } else {
            showAlert("Couldn't send the request", r?.error || 'Please check your connection and try again.', [{ text: 'OK' }]);
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ],
    undefined, false, true
  );
}
