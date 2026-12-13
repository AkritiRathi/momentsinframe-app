import { deletePhotos } from './api';
import { notDeletedText } from './reports';

// ⭐ THE APP'S ONE DELETE QUESTION + ACTION (2026-10-30, the user's yes: "make
// delete universal"). ALL FOUR Delete buttons call this — event screen
// lightbox and select-many, Guest Uploads lightbox and select-many — so the
// choices and wording cannot drift apart. Same code on iPhone and Android;
// the website has its twin (onealbum-trial src/lib/delete-photos-prompt.ts) —
// keep the wording in step. Each screen keeps its own after-delete steps.
//
// The three choices (the user, 2026-10-30), in this order:
//   Move to Recycle bin — main button (first). Restorable for 30 days from
//                         the event's ⚙️ menu → Recycle bin.
//   Delete permanently  — red. TODAY'S delete, unchanged.
//   Cancel              — last.
//
// ⭐ 2026-11-30 (Report a photo): the Delete buttons now call it through
// lib/useDeletePhotos.tsx, which shows the Organiser the Reported viewer first.
// The question, its words and its order are unchanged. New: `skipped` — photos
// the server left alone because they still wait for the Organiser (they must
// stay on screen) — and V3 after the delete when any were left.

type AlertButton = { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void };
type ShowAlert = (title: string, message?: string, buttons?: AlertButton[], detail?: string, rowButtons?: boolean, justify?: boolean, backCloses?: boolean) => void;

export type DeleteRequest = {
  slug: string;
  photoIds: string[];
  showAlert: ShowAlert;
  /**
   * Runs only after the server confirmed the delete. ⛔ `skipped` = photos that
   * were NOT deleted: a screen that removes photos itself must keep these.
   */
  onDeleted: (mode: 'recycle' | 'permanent', skipped: string[]) => void | Promise<void>;
  /** Busy on/off while the request runs (optional). */
  setBusy?: (busy: boolean) => void;
  /** The Reported viewer was shown: the reported photos chosen to delete, … */
  reviewed?: string[];
  /** … and how many were kept there (counted in V3). */
  keptInReview?: number;
  /** After every answer, also a refusal: what is on screen may be old. */
  afterAnswer?: () => void;
  /** 2026-12-04: a button on the "not deleted" message (Open Reported Photos). */
  notDeletedButton?: AlertButton;
};

export function askAndDeletePhotos(opts: DeleteRequest): void {
  const { slug, photoIds, showAlert, onDeleted, setBusy, reviewed, keptInReview = 0, afterAnswer, notDeletedButton } = opts;
  // S11: Android's back button closes the question that follows the Reported
  // viewer (= Cancel). Every other time it works as before.
  // [2026-12-04: the viewer is no longer used, so `reviewed` is never sent
  // and this is always the ordinary question.]
  const ask = (title: string, message: string, buttons: AlertButton[]) =>
    showAlert(title, message, buttons, undefined, undefined, undefined, reviewed !== undefined);
  if (photoIds.length === 0) return;
  const one = photoIds.length === 1;

  const run = async (recycle: boolean) => {
    setBusy?.(true);
    try {
      // One call; the server reads the caller from the login token and
      // decides every permission itself.
      const result = await deletePhotos(slug, photoIds, recycle, reviewed);
      // ⭐ 2026-12-11 (the user: "Yes"): a long list stopped part-way — some
      // photos were already moved or deleted. Refresh the screen, then say so.
      if (result?.partial && Array.isArray(result.done) && result.done.length > 0) {
        await onDeleted(recycle ? 'recycle' : 'permanent', result.skipped ?? []);
        if (recycle) showAlert('Not all photos were moved', 'Some photos were moved to the Recycle bin before something went wrong. Please try again for the rest.');
        else showAlert('Not all photos were deleted', 'Some photos were deleted before something went wrong. Please try again for the rest.');
        return;
      }
      if (result?.failed) { showAlert('Something went wrong', 'Please try again.'); return; }
      if (result?.error) { showAlert('Error', result.error); return; }
      const skipped = result?.skipped ?? [];
      await onDeleted(recycle ? 'recycle' : 'permanent', skipped);
      const notDeleted = keptInReview + skipped.length;
      if (notDeleted > 0) {
        if (notDeletedButton) showAlert(...notDeletedText(notDeleted), [notDeletedButton, { text: 'OK', style: 'cancel' }]);
        else showAlert(...notDeletedText(notDeleted));
      }
    } catch {
      // G2 #8 (2026-12-13, the user: "Yes"): no answer within 20 s — the server
      // may still have done it, so never "failed"; the refresh below shows it.
      showAlert("Couldn't confirm", 'Please check your connection and pull down to refresh.');
    } finally {
      setBusy?.(false);
      afterAnswer?.();
    }
  };

  ask(
    one ? 'Delete this photo?' : `Delete ${photoIds.length} photos?`,
    // Short on purpose (the user, 2026-10-31: "everyone knows what Recycle bin is").
    'Deleting permanently cannot be undone.',
    [
      { text: 'Move to Recycle bin', onPress: () => { void run(true); } },
      // ⛔ ASKS AGAIN before a permanent delete (the user, 2026-10-31: "When I
      // select Delete permanently, the user is not given a choice"). Same
      // question as the Recycle bin page. Move to Recycle bin stays one tap.
      { text: 'Delete permanently', style: 'destructive', onPress: () => {
        ask('Delete permanently?', 'This cannot be undone.', [
          { text: 'Delete permanently', style: 'destructive', onPress: () => { void run(false); } },
          { text: 'Cancel', style: 'cancel' },
        ]);
      } },
      { text: 'Cancel', style: 'cancel' },
    ],
  );
}
