import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity, Switch, Alert, ActivityIndicator, Linking } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { getApiKeys, addApiKey, toggleApiKey, deleteApiKey, validateApiKey, ApiKey, ApiValidationStatus } from '@/utils/apiKeys';
import AsyncStorage from '@react-native-async-storage/async-storage';

const ACCENT = '#7C3AED';

export default function SettingsScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [newName, setNewName] = useState('');
  const [newKeyInput, setNewKeyInput] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [showKeyId, setShowKeyId] = useState<string | null>(null);
  const [chunkSizeInput, setChunkSizeInput] = useState('10');

  useEffect(() => {
    loadKeys();
    loadChunkSize();
  }, []);

  const loadChunkSize = async () => {
    try {
      const saved = await AsyncStorage.getItem('pdf_chunk_size');
      if (saved) setChunkSizeInput(saved);
    } catch (e) {}
  };

  const handleChunkSizeChange = async (val: string) => {
    setChunkSizeInput(val);
    const num = parseInt(val, 10);
    if (!isNaN(num) && num > 0 && num <= 500) {
      await AsyncStorage.setItem('pdf_chunk_size', num.toString());
    }
  };

  const quickSetChunkSize = (num: number) => {
    handleChunkSizeChange(num.toString());
  };

  const loadKeys = async () => {
    setKeys(await getApiKeys());
  };

  const handleAddKey = async () => {
    if (!newName.trim()) {
      Alert.alert('ত্রুটি', 'API Key এর একটি নাম দেওয়া আবশ্যক।');
      return;
    }
    if (!newKeyInput.trim()) {
      Alert.alert('ত্রুটি', 'API Key ফাঁকা রাখা যাবে না।');
      return;
    }
    
    setIsAdding(true);
    let status: ApiValidationStatus = 'network_error';
    
    try {
      status = await validateApiKey(newKeyInput.trim());
      if (status === 'invalid') {
        Alert.alert('ত্রুটি', 'API Key ভুল বা অবৈধ। অনুগ্রহ করে সঠিক Key দিন। এটি সংরক্ষিত হয়নি।');
        setIsAdding(false);
        return;
      } else if (status === 'network_error') {
        Alert.alert('সতর্কতা', 'নেটওয়ার্ক সমস্যায় যাচাই করা যায়নি। তবে Key সংরক্ষণ করা হচ্ছে।');
      } else {
        Alert.alert('সফল', 'API Key সফলভাবে যাচাই ও সংরক্ষণ করা হয়েছে।');
      }
    } catch (e) {
      status = 'network_error';
      Alert.alert('সতর্কতা', 'নেটওয়ার্ক সমস্যায় যাচাই করা যায়নি। তবে Key সংরক্ষণ করা হচ্ছে।');
    }

    await addApiKey(newName.trim(), newKeyInput.trim(), status);
    setNewName('');
    setNewKeyInput('');
    setIsAdding(false);
    loadKeys();
  };

  const handleToggle = async (id: string) => {
    await toggleApiKey(id);
    loadKeys();
  };

  const handleDelete = async (id: string) => {
    Alert.alert('Key মুছুন', 'আপনি কি নিশ্চিত যে এই API Key মুছে ফেলতে চান?', [
      { text: 'বাতিল', style: 'cancel' },
      { text: 'মুছুন', style: 'destructive', onPress: async () => {
        await deleteApiKey(id);
        loadKeys();
      }}
    ]);
  };

  const openGoogleAIStudio = () => {
    Linking.openURL('https://aistudio.google.com/app/apikey');
  };

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}>
      
      {/* ── Instruction Banner ── */}
      <View style={[styles.card, { backgroundColor: colors.logBox, borderColor: colors.accent + '44' }]}>
        <Text style={[styles.cardTitle, { color: colors.accent }]}>🔑 Google AI Studio থেকে Key নিন</Text>
        <Text style={{ fontSize: 14, color: colors.accent, lineHeight: 20 }}>
          OCR এবং অন্যান্য AI সুবিধার জন্য আপনার একটি বিনামূল্যে Gemini API Key লাগবে।
        </Text>
        <TouchableOpacity style={styles.linkBtn} onPress={openGoogleAIStudio}>
          <Text style={styles.linkBtnText}>aistudio.google.com এ যান ↗</Text>
        </TouchableOpacity>
      </View>

      {/* ── Add New Key ── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <Text style={[styles.cardTitle, { color: colors.text }]}>➕ নতুন API Key যোগ করুন</Text>
        
        <Text style={[styles.label, { color: colors.textSub }]}>নাম (ঐচ্ছিক):</Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text }]}
          placeholder="যেমন: My Gemini Key"
          placeholderTextColor={colors.textMuted}
          value={newName}
          onChangeText={setNewName}
        />

        <Text style={[styles.label, { color: colors.textSub }]}>API Key:</Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text }]}
          placeholder="AIzaSy..."
          placeholderTextColor={colors.textMuted}
          secureTextEntry // hides it locally when typing
          value={newKeyInput}
          onChangeText={setNewKeyInput}
        />

        <TouchableOpacity 
          style={[styles.saveBtn, { backgroundColor: (newKeyInput.trim() && newName.trim()) ? ACCENT : colors.progressBg }]}
          disabled={!newKeyInput.trim() || !newName.trim() || isAdding}
          onPress={handleAddKey}
        >
          {isAdding ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveBtnText}>সংরক্ষণ ও যাচাই করুন</Text>}
        </TouchableOpacity>
      </View>

      {/* ── PDF Chunk Size Settings ── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <Text style={[styles.cardTitle, { color: colors.text }]}>📄 PDF Chunk সাইজ (প্রতি অংশে পেজ)</Text>
        <Text style={{ fontSize: 13, color: colors.textSub, marginBottom: 12, lineHeight: 18 }}>
          বড় PDF-কে ছোট ছোট অংশে ভাগ করে প্রসেস করতে Chunk সাইজ নির্ধারণ করুন (১ থেকে ৫০০)।
        </Text>
        
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <TextInput
            style={[styles.input, { flex: 1, backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text, marginBottom: 0 }]}
            placeholder="১০"
            placeholderTextColor={colors.textMuted}
            keyboardType="number-pad"
            value={chunkSizeInput}
            onChangeText={handleChunkSizeChange}
          />
          <Text style={{ fontSize: 14, color: colors.text, fontWeight: '600' }}>পেজ/Chunk</Text>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {[1, 2, 5, 10, 15, 20].map((num) => (
            <TouchableOpacity 
              key={num} 
              style={[
                styles.quickBtn, 
                { borderColor: chunkSizeInput === num.toString() ? ACCENT : colors.cardBorder, backgroundColor: chunkSizeInput === num.toString() ? ACCENT : colors.chip }
              ]}
              onPress={() => quickSetChunkSize(num)}
            >
              <Text style={{ color: chunkSizeInput === num.toString() ? '#fff' : colors.textSub, fontWeight: '600' }}>{num}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* ── Saved Keys ── */}
      <Text style={[styles.sectionTitle, { color: colors.text }]}>আপনার সংরক্ষিত Keys ({keys.length})</Text>

      {keys.length === 0 ? (
        <Text style={{ textAlign: 'center', color: colors.textMuted, marginTop: 20 }}>কোনো Key সংরক্ষণ করা হয়নি।</Text>
      ) : (
        <View style={styles.list}>
          {keys.map((item) => (
            <View key={item.id} style={[styles.keyCard, { backgroundColor: colors.card, borderColor: item.isEnabled ? ACCENT : colors.cardBorder }]}>
              
              <View style={styles.keyHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.keyName, { color: colors.text }]}>{item.name}</Text>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                    {item.isValidated === 'valid' ? (
                      <Text style={{ color: '#059669', fontSize: 12, fontWeight: '700' }}>✅ যাচাইকৃত</Text>
                    ) : item.isValidated === 'network_error' ? (
                      <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700' }}>⚠️ যাচাই হয়নি</Text>
                    ) : (
                      <Text style={{ color: '#DC2626', fontSize: 12, fontWeight: '700' }}>❌ অবৈধ</Text>
                    )}
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{item.callCount || 0} কল</Text>
                    </View>
                  </View>
                </View>
                
                <Switch
                  value={item.isEnabled}
                  onValueChange={() => handleToggle(item.id)}
                  trackColor={{ false: colors.progressBg, true: ACCENT + '88' }}
                  thumbColor={item.isEnabled ? ACCENT : colors.textMuted}
                />
              </View>

              <View style={[styles.keyStringRow, { backgroundColor: colors.input, borderColor: colors.inputBorder }]}>
                <Text style={[styles.keyStringText, { color: colors.text }]} numberOfLines={1}>
                  {showKeyId === item.id ? item.key : item.key.slice(0, 8) + '••••••••••••'}
                </Text>
                
                <TouchableOpacity onPress={() => setShowKeyId(showKeyId === item.id ? null : item.id)} style={styles.iconBtn}>
                  <Text style={{ fontSize: 18 }}>{showKeyId === item.id ? '🙈' : '👁️'}</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.actionsRow}>
                <TouchableOpacity onPress={() => handleDelete(item.id)} style={styles.actionBtn}>
                  <Text style={{ color: colors.danger, fontWeight: '600', fontSize: 13 }}>🗑️ মুছে ফেলুন</Text>
                </TouchableOpacity>
              </View>

            </View>
          ))}
        </View>
      )}

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingTop: 20 },
  
  card: {
    padding: 16, borderRadius: 12, borderWidth: 1, marginBottom: 16,
    shadowColor: '#000', shadowOpacity: 0.05, shadowOffset: { width: 0, height: 2 }, shadowRadius: 4, elevation: 2,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', marginBottom: 10 },
  
  linkBtn: { marginTop: 12, backgroundColor: colors.logBox, alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.accent },
  linkBtnText: { color: colors.accent, fontWeight: '700', fontSize: 13 },

  label: { fontSize: 13, fontWeight: '600', marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 8, padding: 12, fontSize: 15, marginBottom: 14 },
  
  saveBtn: { padding: 14, borderRadius: 8, alignItems: 'center' },
  saveBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  quickBtn: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 8, borderWidth: 1 },

  sectionTitle: { fontSize: 18, fontWeight: '800', marginTop: 10, marginBottom: 16 },
  list: { gap: 12 },

  keyCard: { borderRadius: 12, borderWidth: 1, padding: 16 },
  keyHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  keyName: { fontSize: 16, fontWeight: '700' },
  
  keyStringRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, gap: 10 },
  keyStringText: { flex: 1, fontSize: 14, fontFamily: 'monospace' },
  iconBtn: { padding: 4 },

  actionsRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 16 },
  actionBtn: { paddingVertical: 6, paddingHorizontal: 10, backgroundColor: colors.dangerBg, borderRadius: 6 },
  
  badge: { backgroundColor: '#F1F5F9', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  badgeText: { fontSize: 11, fontWeight: '700', color: '#475569' }
});
