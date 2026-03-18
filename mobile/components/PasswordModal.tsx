import React, { useState } from 'react';
import {
  Modal, View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform,
} from 'react-native';
import { useTheme } from '@/context/ThemeContext';

interface PasswordModalProps {
  visible: boolean;
  fileName: string;
  error?: string;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}

export default function PasswordModal({ visible, fileName, error, onSubmit, onCancel }: PasswordModalProps) {
  const { colors } = useTheme();
  const [pwd, setPwd] = useState('');
  const [show, setShow] = useState(false);

  const handleSubmit = () => {
    onSubmit(pwd);
    setPwd('');
  };

  const handleCancel = () => {
    onCancel();
    setPwd('');
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleCancel}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={styles.overlay}>
          <View style={[styles.box, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.icon]}>🔒</Text>
            <Text style={[styles.title, { color: colors.text }]}>পাসওয়ার্ড প্রয়োজন</Text>
            <Text style={[styles.sub, { color: colors.textSub }]} numberOfLines={2}>{fileName}</Text>
            <View style={[styles.inputRow, { borderColor: error ? colors.danger : colors.inputBorder, backgroundColor: colors.input }]}>
              <TextInput
                style={[styles.input, { color: colors.text }]}
                value={pwd}
                onChangeText={setPwd}
                placeholder="পাসওয়ার্ড"
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!show}
                autoFocus
                onSubmitEditing={handleSubmit}
              />
              <TouchableOpacity onPress={() => setShow(s => !s)} style={styles.eyeBtn}>
                <Text style={{ fontSize: 16 }}>{show ? '🙈' : '👁️'}</Text>
              </TouchableOpacity>
            </View>
            {!!error && <Text style={[styles.error, { color: colors.danger }]}>{error}</Text>}
            <View style={styles.btnRow}>
              <TouchableOpacity style={[styles.btn, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderWidth: 1.5 }]} onPress={handleCancel}>
                <Text style={{ color: colors.textSub, fontWeight: '700' }}>বাতিল</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, { backgroundColor: '#2563EB' }]} onPress={handleSubmit}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>ঠিক আছে</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center', alignItems: 'center', padding: 24,
  },
  box: {
    width: '100%', borderRadius: 20, padding: 24, borderWidth: 1,
    alignItems: 'center', maxWidth: 400,
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 20, elevation: 10,
  },
  icon: { fontSize: 36, marginBottom: 12 },
  title: { fontSize: 18, fontWeight: '800', marginBottom: 4 },
  sub: { fontSize: 12, marginBottom: 16, textAlign: 'center' },
  inputRow: {
    flexDirection: 'row', alignItems: 'center', borderWidth: 1.5,
    borderRadius: 10, width: '100%', marginBottom: 8, overflow: 'hidden',
  },
  input: { flex: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  eyeBtn: { paddingHorizontal: 12, paddingVertical: 12 },
  error: { fontSize: 12, marginBottom: 12 },
  btnRow: { flexDirection: 'row', gap: 10, width: '100%', marginTop: 8 },
  btn: { flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
});
