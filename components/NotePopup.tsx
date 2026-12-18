import { useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, BackHandler, KeyboardAvoidingView, ScrollView, Keyboard,
} from 'react-native';
import HintTextInput from './HintTextInput';
import { alertStyles } from '../lib/useAlert';
import { Colors } from '../constants/colors';
import { NOTE_MAX } from '../lib/reports';
import { ScaledSheet } from '../constants/scale';

// ⭐ A POP-UP WITH A NOTE BOX (2026-11-30, Report a photo): the report pop-up
// and Keep / Remove in Reported Photos. The look is the app's standard pop-up
// (lib/useAlert styles). Drawn ON the page, like those pop-ups, never as its
// own Modal: an iPhone cannot show one over the full-screen photo.
//
// Android's back button = Cancel (S11). On a page this pop-up listens for it
// itself. Inside the full-screen photo (a Modal) the phone tells only the
// Modal, so that screen passes it on (PhotoLightbox `onBack`).

export type NoteButton = {
  text: string;
  style?: 'default' | 'destructive';
  /** Keep the pop-up (and its note) open behind a second question. */
  onPress: (note: string) => void;
};

export default function NotePopup({ title, message, hint, buttons, onCancel, busy = false }: {
  title: string;
  message?: string;
  hint: string;
  buttons: NoteButton[];
  onCancel: () => void;
  busy?: boolean;
}) {
  const [note, setNote] = useState('');
  // While typing, the card sits at the top: its buttons stay above the keyboard
  // even where the phone does not tell this pop-up about it (inside the
  // full-screen photo, a window of its own on Android).
  const [typing, setTyping] = useState(false);
  const cancelRef = useRef(() => {});
  cancelRef.current = () => { if (!busy) { Keyboard.dismiss(); onCancel(); } };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { cancelRef.current(); return true; });
    return () => sub.remove();
  }, []);

  return (
    <View style={[alertStyles.overlay, styles.overlay]}>
      {/* The card moves above the keyboard; on a small screen it scrolls. */}
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView contentContainerStyle={[styles.centre, typing && styles.top]} keyboardShouldPersistTaps="handled" bounces={false}>
          <View style={alertStyles.card}>
            <Text style={alertStyles.title}>{title}</Text>
            {message ? <Text style={alertStyles.message}>{message}</Text> : null}
            <HintTextInput
              hint={hint}
              hintColor="#777"
              hintLines={3}
              onFocus={() => setTyping(true)}
              onBlur={() => setTyping(false)}
              style={styles.input}
              value={note}
              onChangeText={setNote}
              maxLength={NOTE_MAX}
              multiline
              editable={!busy}
            />
            <Text style={styles.counter}>{note.length}/{NOTE_MAX}</Text>
            <View style={alertStyles.buttons}>
              {buttons.map((b, i) => (
                <TouchableOpacity
                  key={b.text}
                  disabled={busy}
                  style={[
                    alertStyles.btn,
                    i === 0 && b.style !== 'destructive' && alertStyles.btnPrimary,
                    b.style === 'destructive' && alertStyles.btnDestructive,
                    busy && styles.off,
                  ]}
                  onPress={() => { Keyboard.dismiss(); b.onPress(note); }}
                >
                  <Text style={[
                    alertStyles.btnText,
                    i === 0 && b.style !== 'destructive' && alertStyles.btnPrimaryText,
                    b.style === 'destructive' && alertStyles.btnDestructiveText,
                  ]}>{b.text}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                disabled={busy}
                style={[alertStyles.btn, alertStyles.btnCancel, busy && styles.off]}
                onPress={() => cancelRef.current()}
              >
                <Text style={[alertStyles.btnText, alertStyles.btnCancelText]}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = ScaledSheet.create({
  // Just under the standard pop-up (300), so a second question shows on top.
  overlay: { zIndex: 290, alignItems: 'stretch' },
  fill: { flex: 1 },
  centre: { flexGrow: 1, justifyContent: 'center', paddingVertical: 24 },
  top: { justifyContent: 'flex-start', paddingTop: 48 },
  input: {
    backgroundColor: '#111', borderWidth: 0.5, borderColor: '#333', borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 12, fontSize: 14, color: Colors.white,
    // Room for the whole hint on a narrow phone, also with large text.
    minHeight: 84, maxHeight: 130, textAlignVertical: 'top',
  },
  counter: { fontSize: 12, color: Colors.textMuted, textAlign: 'right', marginTop: 4, marginBottom: 14 },
  off: { opacity: 0.4 },
});
