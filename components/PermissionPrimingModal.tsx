import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../constants/colors';
import { POPUP_BUTTON, POPUP_BUTTON_TEXT } from '../constants/buttons';
import { ScaledSheet } from '../constants/scale';

interface Props {
  visible: boolean;
  icon: string;
  title: string;
  description: string;
  onContinue: () => void;
  onDismiss: () => void;
}

export default function PermissionPrimingModal({ visible, icon, title, description, onContinue, onDismiss }: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.icon}>{icon}</Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.description}>{description}</Text>
          <TouchableOpacity style={styles.continueBtn} onPress={onContinue}>
            <Text style={styles.continueText}>Continue</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.notNowBtn} onPress={onDismiss}>
            <Text style={styles.notNowText}>Not now</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = ScaledSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  card: {
    backgroundColor: '#1a1a1a',
    borderRadius: 16,
    padding: 28,
    alignItems: 'center',
    width: '100%',
  },
  icon: {
    fontSize: 48,
    marginBottom: 16,
  },
  title: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 12,
  },
  description: {
    color: '#aaa',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  continueBtn: {
    backgroundColor: Colors.accent, // the app's gold (B4 point 20, 2026-12-17)
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 32,
    width: '100%',
    alignItems: 'center',
    marginBottom: 12,
    borderColor: Colors.accent, ...POPUP_BUTTON,
  },
  continueText: {
    color: '#000',
    fontWeight: '700',
    fontSize: 15,
    ...POPUP_BUTTON_TEXT,
  },
  notNowBtn: {
    paddingVertical: 8,
  },
  notNowText: {
    color: '#888',
    fontSize: 14,
  },
});
