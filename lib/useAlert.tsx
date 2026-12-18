import { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, BackHandler, Platform } from 'react-native';
import { Colors } from '../constants/colors';
import { noFontPadding } from '../constants/typography';
import { POPUP_BUTTON, POPUP_BUTTON_TEXT, QUIET_BUTTON } from '../constants/buttons';
import { ScaledSheet, sz } from '../constants/scale';
import { tripLine } from './tripLog'; // ⏱ TRIP LOG (2026-12-12) — remove after the trip

// ⏱ 2026-12-12 THE TRIP LOG: every pop-up shown and the button tapped — the
// heading ONLY when it is one of these fixed headings (anything else, e.g. a
// heading with a name or a number in it, is "other"), the button only by its
// place and style. Never the message. Recording can never stop a button from
// closing the pop-up and doing its job.
const KNOWN_HEADINGS = new Set([
  "Access removed",
  "Already reported", // 2026-12-14
  "Block User?", // 2026-12-15 (Manage Guests asks first)
  "Unblock User?", // 2026-12-15
  "Photos restored", // 2026-12-16 (the Recycle bin restore message)
  "Some photos were deleted", // 2026-12-14 (the bell check, the user: "Yes to all")
  "Account not deleted",
  "Add Guest",
  "Already added",
  "Already in event",
  "Already in list",
  "Already in the event",
  "Already uploaded",
  "Camera access needed",
  "Cancel upload?",
  "Cannot Delete Account",
  "Cannot Log Out",
  "Cannot restore",
  "Code expired",
  "Copied!",
  "Could not join",
  "Could not log out other devices",
  "Couldn't check your events",
  "Couldn't connect",
  "Couldn't clear", // G2 #23
  "Couldn't confirm", // G2 #6, #8
  "Couldn't load", // G2 #13 (Recycle bin refresh)
  "Couldn't load the list", // G2 #15
  "Couldn't send the request",
  "Delete Account",
  "Delete permanently?",
  "Done",
  "Download cancelled",
  "Download complete",
  "Download failed",
  "Download link on its way",
  "Download photo",
  "Downloaded",
  "Enter your password",
  "Error",
  "Event expired",
  "Find My Photos",
  "Guest is blocked",
  // 2026-12-16: Allowed Guests → From contacts, several at once (the user: "Yes to both").
  "Discard your selection?",
  "Couldn't unblock",
  "How would you like to download?",
  "How would you like your ZIP?",
  "Incorrect code",
  "Incorrect password",
  "Invalid QR code",
  "Invalid code",
  "Invalid number",
  "Log out?",
  "Missing date",
  "Missing details",
  "Missing name",
  "Name not changed",
  "No QR code found",
  "No contacts",
  "No photos found",
  "Not all photos were deleted",
  "Not all photos were moved",
  "Not allowed",
  "Not uploaded",
  "Organiser",
  "Password too short",
  "Passwords do not match",
  "Permission Required",
  "Please agree to continue",
  "Save as a ZIP file?",
  "Search stopped part-way",
  "Sending…",
  "Sent",
  "Session expired",
  "Setup failed",
  "Share failed",
  "Some photos could not be checked",
  "Something went wrong",
  "Start upload?",
  "Turn off Invite only?",
  "Turn on Invite only?",
  "Unblock & Add?",
  "Up to date",
  "Update available",
  "Updates disabled",
  "Upload by date",
  "Upload cancelled",
  "Upload complete",
  "Upload failed",
  "Upload in progress",
  "Upload photos",
  "Upload stopped",
]);
// Headings with a number or a name in them: saved by their kind only, never the
// number or the name (2026-12-12, fix 1 — the user: "Yes").
const HEADING_PATTERNS: [RegExp, string][] = [
  [/^\d+-photo limit reached$/, 'photo-limit-reached'],
  [/^Download \d+ photos?$/, 'download-photos'],
  [/^Save \d+ photos one by one\?$/, 'save-one-by-one'],
  [/^Save as \d+ ZIP files\?$/, 'save-as-zip-files'],
  [/^Make .+ an Admin\?$/, 'make-admin'],
  [/^Remove .+\?$/, 'remove-person'],
];
// G2 #39 (2026-12-13, the user: "Yes"): many different pop-ups share one heading
// ("Error"), so the review could not tell them apart. For the app's OWN fixed
// messages below, the line also says which one (a short word). A message from
// the server, or anything not on this list, adds nothing — so no name, number
// or other personal text can ever be recorded.
const KNOWN_MESSAGES: Record<string, string> = {
  "Something went wrong. Please check your connection and try again.": 'wrong-connection',
  "Something went wrong. Please try again.": 'wrong',
  "Could not send OTP. Please try again.": 'send-code',
  "Could not resend OTP. Please try again.": 'resend-code',
  "Could not read the QR code. Please try again.": 'qr-read',
  "Could not open event. Please try again.": 'open-event',
  "Could not load your profile. Please restart the app.": 'profile',
  "Could not load the guest list. Please try again.": 'guest-list',
  "Could not load photos. Check your connection.": 'photos-list',
  "Could not check for updates. Make sure you are connected to the internet.": 'update-check',
  "Couldn't connect. Please check your connection and try again.": 'no-connection',
  "Couldn't save. Please check your connection and try again.": 'not-saved',
  "Couldn't confirm the delete. Please check your connection, then open My Events — if the event is gone, it was deleted.": 'delete-event-unconfirmed',
  "Couldn't send the code on WhatsApp. Please try again in a moment.": 'whatsapp-failed',
  "Please check your connection and pull down to refresh.": 'unconfirmed',
  "Please check your connection and try again.": 'connection',
};
function popupCode(title: string, message?: string): string {
  const base = headingCode(title);
  try {
    const m = message ? KNOWN_MESSAGES[message] : undefined;
    return m ? `${base}:${m}` : base;
  } catch { return base; }
}

function headingCode(title: string): string {
  try {
    if (KNOWN_HEADINGS.has(title)) return title.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '') || 'other';
    for (const [re, code] of HEADING_PATTERNS) if (re.test(title)) return code;
    return 'other';
  } catch { return 'other'; }
}

export type AlertButton = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
};

type AlertConfig = {
  title: string;
  message?: string;
  detail?: string;
  buttons: AlertButton[];
  rowButtons?: boolean;
  justify?: boolean;
  backCloses?: boolean;
  tip?: string;
};

// ⭐ 2026-12-14 (the user: "Yes to all"): which two buttons go side by side, and
// which on which side. Exactly 2 buttons; one Cancel-style → it goes LEFT, the
// choice RIGHT; neither Cancel-style (e.g. "Retry 3" + "OK") → the first (the
// main) goes RIGHT; both Cancel-style → stacked. A label longer than
// PAIR_MAX_CHARS does not fit half a phone pop-up on one line (e.g. "Delete
// permanently") → stacked, choice on top (as before).
const PAIR_MAX_CHARS = 13;
function twoSideBySide(buttons: AlertButton[], rowButtons: boolean): { left: AlertButton; right: AlertButton } | null {
  if (rowButtons || buttons.length !== 2) return null;
  if (buttons.some(b => (b.text ?? '').length > PAIR_MAX_CHARS)) return null;
  const cancels = buttons.filter(b => b.style === 'cancel');
  if (cancels.length === 2) return null;
  if (cancels.length === 1) return { left: cancels[0], right: buttons.find(b => b.style !== 'cancel')! };
  return { left: buttons[1], right: buttons[0] };
}

// Android only: short pop-up messages left-aligned (point 27).
const SHORT_LEFT = Platform.OS === 'android';

export function useAlert() {
  const [config, setConfig] = useState<AlertConfig | null>(null);
  // ANDROID ONLY (2026-12-17, the Look group, point 27; the user: "Yes to all"):
  // how many lines the message takes. A short message (1-2 lines) is not
  // justified, so its first line is never stretched across the card. Longer
  // messages stay justified (the 2026-11-27 decision). The iPhone is unchanged.
  const [msgLines, setMsgLines] = useState(0);

  // ⭐ ANDROID BACK ON A POP-UP (2026-12-17, point 35; the user: "Yes to all" —
  // widening the 2026-11-30 S11 "other pop-ups unchanged"): Back = Cancel on
  // EVERY pop-up. A pop-up with a Cancel button: Back presses Cancel (its own
  // onPress runs, so a waiting question gets its "no"). A pop-up with ONE button
  // (e.g. OK): Back presses it. A pop-up with 2+ buttons and no Cancel: Back
  // does nothing, as before (no choice is made for the person). `backCloses`
  // pop-ups keep their 2026-11-30 behaviour (close without pressing a button).
  // The iPhone has no Back button — unchanged.
  function handleBack(cfg: AlertConfig): boolean {
    if (cfg.backCloses) { setConfig(null); return true; }
    const cancel = cfg.buttons.find(b => b.style === 'cancel');
    const pick = cancel ?? (cfg.buttons.length === 1 ? cfg.buttons[0] : null);
    if (!pick) return false;
    try { tripLine({ kind: 'popup', op: 'back-' + (pick.style ?? 'default'), code: popupCode(cfg.title, cfg.message), n: { i: cfg.buttons.indexOf(pick) } }); } catch { /* never fail */ } // ⏱ TRIP LOG
    setConfig(null); pick.onPress?.();
    return true;
  }

  useEffect(() => {
    if (!config) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleBack(config);
      return true; // a pop-up is open: Back never reaches the screen behind it
    });
    return () => sub.remove();
  }, [config]); // eslint-disable-line react-hooks/exhaustive-deps

  // `justify` (2026-11-07, the user's yes): justified message text — used by
  // the download pop-ups. Since 2026-11-27 EVERY message is justified (see
  // alertStyles.message), so this option no longer changes anything.
  // `backCloses` (2026-11-30, S11): Android's back button closes this pop-up
  // without pressing any of its buttons — used only by the delete question
  // that follows the Reported viewer. Every other pop-up ignores it, as before.
  // `tip` (2026-12-07, the user: "Yes, go ahead for both"): an optional line
  // under the message, starting with "Tip:" in yellow — used only by the ZIP
  // question (lib/zipChoice.ts). Every other pop-up passes nothing and is
  // drawn exactly as before.
  function showAlert(title: string, message?: string, buttons: AlertButton[] = [{ text: 'OK' }], detail?: string, rowButtons?: boolean, justify?: boolean, backCloses?: boolean, tip?: string) {
    try { tripLine({ kind: 'popup', op: 'shown', code: popupCode(title, message), n: { buttons: buttons.length } }); } catch { /* never fail */ } // ⏱ TRIP LOG
    setMsgLines(0);
    setConfig({ title, message, detail, buttons, rowButtons, justify, backCloses, tip });
  }

  // For a screen that handles Android's back button itself (the Event screen,
  // the full-screen photo): true = it closed a pop-up that back may close.
  function backAlert(): boolean {
    if (!config) return false;
    return handleBack(config);
  }

  const alertOverlay = config ? (() => {
    const primaryIdx = config.buttons.findIndex(b => b.style !== 'cancel' && b.style !== 'destructive');
    const cancelBtns = config.rowButtons ? config.buttons.filter(b => b.style === 'cancel') : [];
    const actionBtns = config.rowButtons ? config.buttons.filter(b => b.style !== 'cancel') : config.buttons;
    const pair = twoSideBySide(config.buttons, !!config.rowButtons);

    const renderBtn = (btn: AlertButton, i: number, globalIdx: number) => (
      <TouchableOpacity
        key={i}
        style={[
          alertStyles.btn,
          globalIdx === primaryIdx && alertStyles.btnPrimary,
          btn.style === 'destructive' && alertStyles.btnDestructive,
          btn.style === 'cancel' && alertStyles.btnCancel,
        ]}
        onPress={() => {
          try { tripLine({ kind: 'popup', op: 'tap-' + (btn.style ?? 'default'), code: popupCode(config.title, config.message), n: { i: globalIdx } }); } catch { /* never fail */ } // ⏱ TRIP LOG
          setConfig(null); btn.onPress?.();
        }}
      >
        <Text style={[
          alertStyles.btnText,
          globalIdx === primaryIdx && alertStyles.btnPrimaryText,
          btn.style === 'cancel' && alertStyles.btnCancelText,
          btn.style === 'destructive' && alertStyles.btnDestructiveText,
        ]}>
          {btn.text}
        </Text>
      </TouchableOpacity>
    );

    return (
      <View style={alertStyles.overlay}>
        <View style={alertStyles.card}>
          {/* 2026-12-14 (the user: "Yes to all"): no grey line → the same space under the
              heading as above the buttons in a pop-up that has one. */}
          <Text style={[alertStyles.title, !config.message && { marginBottom: sz(16) }]}>{config.title}</Text>
          {config.message ? (
            // ⭐ BULLET POINTS (2026-10-30, the user's yes): a message with
            // "• " lines draws each point as the dot + its text in its own
            // column, so a wrapped line sits under the first WORD, not under
            // the dot. Messages without bullets are drawn exactly as before.
            config.message.split('\n').some(l => l.startsWith('• ')) ? (
              <View style={alertStyles.messageBlock}>
                {config.message.split('\n').map((line, i) =>
                  line.startsWith('• ') ? (
                    <View key={i} style={alertStyles.bulletRow}>
                      <Text style={[alertStyles.message, alertStyles.messageLine]}>•</Text>
                      <Text style={[alertStyles.message, alertStyles.messageLine, alertStyles.bulletText]}>{line.slice(2)}</Text>
                    </View>
                  ) : line === '' ? (
                    <View key={i} style={alertStyles.blankLine} />
                  ) : (
                    <Text key={i} style={[alertStyles.message, alertStyles.messageLine]}>{line}</Text>
                  )
                )}
              </View>
            ) : (
              <Text
                style={[alertStyles.message, config.justify && alertStyles.messageJustify, SHORT_LEFT && msgLines > 0 && msgLines <= 2 && alertStyles.messageShort]}
                onTextLayout={SHORT_LEFT ? (e) => setMsgLines(e.nativeEvent.lines.length) : undefined}>{config.message}</Text>
            )
          ) : null}
          {config.tip ? (
            <Text style={alertStyles.message}>
              <Text style={alertStyles.tipLabel}>Tip: </Text>{config.tip}
            </Text>
          ) : null}
          {config.detail ? (
            <View style={alertStyles.detailCard}>
              <Text style={alertStyles.detailText}>{config.detail}</Text>
            </View>
          ) : null}
          <View style={alertStyles.buttons}>
            {config.rowButtons ? (
              <>
                <View style={{ flexDirection: 'row', gap: sz(8) }}>
                  {actionBtns.map((btn, i) => {
                    const globalIdx = config.buttons.indexOf(btn);
                    return <View key={i} style={{ flex: 1 }}>{renderBtn(btn, i, globalIdx)}</View>;
                  })}
                </View>
                {cancelBtns.map((btn, i) => {
                  const globalIdx = config.buttons.indexOf(btn);
                  return renderBtn(btn, i, globalIdx);
                })}
              </>
            ) : pair ? (
              // ⭐ 2026-12-14 (the user's suggestion → "Yes to all"): TWO buttons side
              // by side — Cancel (or the closing button) on the LEFT, the choice on the
              // RIGHT, same width. A label too long for half the width keeps them stacked.
              <View style={{ flexDirection: 'row', gap: sz(8) }}>
                {[pair.left, pair.right].map((btn, i) => (
                  <View key={i} style={{ flex: 1 }}>{renderBtn(btn, i, config.buttons.indexOf(btn))}</View>
                ))}
              </View>
            ) : (
              // ⭐ 2026-12-14 (the user: "Yes to both"): Cancel is ALWAYS the last
              // button, whatever order a screen passes; the other choices keep their
              // order (the 2026-10-30 rule: main button first, Cancel last).
              [...config.buttons.filter(x => x.style !== 'cancel'), ...config.buttons.filter(x => x.style === 'cancel')]
                .map((btn, i) => renderBtn(btn, i, config.buttons.indexOf(btn)))
            )}
          </View>
        </View>
      </View>
    );
  })() : null;

  return { showAlert, alertOverlay, isAlertVisible: config !== null, backAlert };
}

export const alertStyles = ScaledSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.65)', zIndex: 300, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32 },
  card: { width: '100%', backgroundColor: '#1c1c1e', borderRadius: 16, padding: 24, borderWidth: 0.5, borderColor: '#333' },
  title: { ...noFontPadding, fontSize: 18, fontWeight: '600', color: Colors.white, textAlign: 'center', marginBottom: 8 },
  // ⭐ Every pop-up message is justified (2026-11-27, the user's "Yes" — was
  // left-aligned, with `justify` only on the download pop-ups since 2026-11-07).
  message: { ...noFontPadding, fontSize: 15, color: Colors.textMuted, lineHeight: 21, textAlign: 'justify', marginBottom: 16 },
  messageShort: { textAlign: 'left' },
  messageJustify: { textAlign: 'justify' },
  tipLabel: { color: Colors.accent, fontWeight: '700' },
  // Bulleted messages: the block keeps the message's bottom gap; its lines do not.
  messageBlock: { marginBottom: 16 },
  messageLine: { marginBottom: 0 },
  bulletRow: { flexDirection: 'row' },
  bulletText: { flex: 1, paddingLeft: 6 },
  blankLine: { height: 21 },
  buttons: { gap: 8 },
  btn: { backgroundColor: '#2a2a2a', borderRadius: 12, paddingVertical: 14, alignItems: 'center', borderWidth: 0.5, borderColor: '#3a3a3a', ...POPUP_BUTTON },
  btnPrimary: { backgroundColor: Colors.accent, borderColor: Colors.accent },
  btnCancel: { ...QUIET_BUTTON },
  // Red pop-up buttons (2026-11-10, the user's "Yes"): solid red, bold white
  // text — the same look as Continue, Delete Account and Delete Event.
  btnDestructive: { backgroundColor: Colors.danger, borderColor: Colors.danger },
  btnText: { ...noFontPadding, fontSize: 16, fontWeight: '600', color: Colors.white, ...POPUP_BUTTON_TEXT },
  btnPrimaryText: { color: Colors.background },
  btnCancelText: { color: Colors.textMuted, fontWeight: '400' },
  btnDestructiveText: { color: '#fff', fontWeight: '800' },
  detailCard: { backgroundColor: '#111', borderRadius: 12, padding: 14, marginBottom: 16 },
  detailText: { ...noFontPadding, fontSize: 15, fontWeight: '600', color: Colors.white, textAlign: 'center', lineHeight: 22 },
});
