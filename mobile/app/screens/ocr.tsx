import React, { useState, useRef } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, Image, Alert,
  StyleSheet, Platform, Clipboard,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { ProgressView, ErrorView, SectionCard, ChipButton } from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';

const COLOR = '#7C3AED';

type Phase = 'idle' | 'processing' | 'result' | 'error';
type Lang = { key: string; label: string; tesseractCode: string };

const LANGUAGES: Lang[] = [
  { key: 'eng', label: '🇬🇧 English', tesseractCode: 'eng' },
  { key: 'ben', label: '🇧🇩 বাংলা', tesseractCode: 'ben' },
  { key: 'eng+ben', label: '🇧🇩+🇬🇧 বাংলা+English', tesseractCode: 'ben+eng' },
  { key: 'hin', label: '🇮🇳 हिन्दी', tesseractCode: 'hin' },
  { key: 'ara', label: '🇸🇦 العربية', tesseractCode: 'ara' },
];

interface ImgItem {
  uri: string;
  id: string;
  name: string;
}

export default function OcrScreen() {
  const { colors } = useTheme();
  const [images, setImages] = useState<ImgItem[]>([]);
  const [lang, setLang] = useState<string>('eng');
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [error, setError] = useState('');
  const [extractedText, setExtractedText] = useState('');
  const [copied, setCopied] = useState(false);
  const workerRef = useRef<any>(null);

  const pickImages = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('অনুমতি প্রয়োজন', 'ছবি দেখার অনুমতি দিন সেটিংসে গিয়ে');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 1,
    });
    if (!result.canceled) {
      const newImgs: ImgItem[] = result.assets.map((a: any) => ({
        uri: a.uri,
        id: Date.now().toString() + Math.random().toString(36).substr(2, 6),
        name: a.fileName || a.uri.split('/').pop() || 'ছবি',
      }));
      setImages(prev => [...prev, ...newImgs]);
    }
  };

  const pickCamera = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('অনুমতি প্রয়োজন', 'ক্যামেরা ব্যবহারের অনুমতি দিন');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 1 });
    if (!result.canceled) {
      const a = result.assets[0];
      const newImg: ImgItem = {
        uri: a.uri,
        id: Date.now().toString() + Math.random().toString(36).substr(2, 6),
        name: a.fileName || 'camera_' + Date.now() + '.jpg',
      };
      setImages(prev => [...prev, newImg]);
    }
  };

  const removeImage = (id: string) => setImages(prev => prev.filter(i => i.id !== id));

  const runOcr = async () => {
    if (images.length === 0) return;
    if (Platform.OS !== 'web') {
      Alert.alert(
        'Web-এ চালু করুন',
        'OCR ফিচার এই মুহূর্তে শুধুমাত্র ওয়েব ব্রাউজারে সাপোর্টেড। Expo Go-তে ওয়েব ভার্সন ব্যবহার করুন।',
      );
      return;
    }

    setPhase('processing');
    setProgress(5);
    setStatusText('Tesseract OCR ইঞ্জিন লোড হচ্ছে...');

    try {
      const { createWorker } = await import('tesseract.js');
      const selectedLang = LANGUAGES.find(l => l.key === lang)!;
      const worker = await createWorker(selectedLang.tesseractCode, 1, {
        logger: (m: any) => {
          if (m.status === 'recognizing text') {
            const pct = Math.round(m.progress * 100);
            setProgress(10 + Math.round(pct * 0.8));
            setStatusText(`টেক্সট চেনা হচ্ছে... ${pct}%`);
          } else if (m.status) {
            setStatusText(m.status);
          }
        },
      });
      workerRef.current = worker;

      let allText = '';
      for (let i = 0; i < images.length; i++) {
        setStatusText(`ছবি ${i + 1}/${images.length} প্রসেস হচ্ছে...`);
        setProgress(10 + Math.round(((i) / images.length) * 80));

        const { data } = await worker.recognize(images[i].uri);
        if (i > 0) allText += '\n\n--- পরের ছবি ---\n\n';
        allText += data.text;
      }

      await worker.terminate();
      workerRef.current = null;

      setExtractedText(allText.trim());
      setProgress(100);
      setStatusText('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || 'OCR করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const copyText = async () => {
    if (Platform.OS === 'web') {
      try {
        await navigator.clipboard.writeText(extractedText);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        Alert.alert('কপি করুন', extractedText);
      }
    } else {
      Clipboard.setString(extractedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const saveAsText = async () => {
    if (Platform.OS === 'web') {
      const blob = new Blob([extractedText], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ocr_result_${Date.now()}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const dir = FileSystem.documentDirectory;
    if (!dir) return;
    const path = dir + `ocr_result_${Date.now()}.txt`;
    await FileSystem.writeAsStringAsync(path, extractedText, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    await Sharing.shareAsync(path, { mimeType: 'text/plain' });
  };

  const startOver = () => {
    setImages([]);
    setPhase('idle');
    setProgress(0);
    setStatusText('');
    setError('');
    setExtractedText('');
    setCopied(false);
    if (workerRef.current) {
      workerRef.current.terminate().catch(() => {});
      workerRef.current = null;
    }
  };

  const s = styles(colors);

  return (
    <ScrollView style={s.container} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
      {phase === 'processing' && (
        <ProgressView
          progress={progress}
          statusText={statusText}
          label="OCR চলছে..."
          accentColor={COLOR}
        />
      )}

      {phase === 'error' && (
        <ErrorView
          message={error}
          onRetry={runOcr}
          onStartOver={startOver}
        />
      )}

      {phase === 'result' && (
        <View>
          <View style={s.resultHeader}>
            <View style={[s.resultIconCircle, { backgroundColor: COLOR + '22' }]}>
              <Text style={{ fontSize: 30 }}>📝</Text>
            </View>
            <Text style={[s.resultTitle, { color: colors.text }]}>OCR সম্পন্ন!</Text>
            <Text style={[s.resultSub, { color: colors.textSub }]}>
              {images.length}টি ছবি থেকে টেক্সট বের করা হয়েছে
            </Text>
          </View>

          <SectionCard>
            <View style={s.textHeader}>
              <Text style={[s.sectionLabel, { color: colors.textMuted }]}>
                বের হওয়া টেক্সট ({extractedText.length} অক্ষর)
              </Text>
              <TouchableOpacity
                onPress={copyText}
                style={[s.copyBtn, { backgroundColor: copied ? '#16A34A' : COLOR }]}>
                <Text style={s.copyBtnText}>{copied ? '✓ কপি হয়েছে' : '📋 কপি করুন'}</Text>
              </TouchableOpacity>
            </View>
            <View style={[s.textBox, { backgroundColor: colors.logBox, borderColor: colors.cardBorder }]}>
              <Text
                style={[s.extractedText, { color: colors.text }]}
                selectable>
                {extractedText || '(কোনো টেক্সট পাওয়া যায়নি)'}
              </Text>
            </View>
          </SectionCard>

          <TouchableOpacity
            style={[s.actionBtn, { backgroundColor: COLOR }]}
            onPress={saveAsText}>
            <Text style={s.actionBtnText}>⬇  .txt ফাইল সেভ / শেয়ার করুন</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[s.startOverBtn, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
            onPress={startOver}>
            <Text style={[s.startOverText, { color: colors.textSub }]}>↺  আবার শুরু করুন</Text>
          </TouchableOpacity>
        </View>
      )}

      {phase === 'idle' && (
        <>
          <Text style={[s.desc, { color: colors.textSub }]}>
            ছবি থেকে লেখা বের করুন (OCR) — ছবি বেছে নিন, ভাষা সেট করুন, তারপর রান করুন
          </Text>

          {Platform.OS !== 'web' && (
            <View style={s.webNotice}>
              <Text style={s.webNoticeText}>
                ℹ️ OCR ফিচার ওয়েব ব্রাউজারে সম্পূর্ণ সাপোর্টেড। মোবাইলে ওয়েব ভার্সন চালু রাখুন।
              </Text>
            </View>
          )}

          <View style={s.pickRow}>
            <TouchableOpacity
              onPress={pickImages}
              style={[s.pickBtn, { borderColor: COLOR, backgroundColor: COLOR + '0D', flex: 1 }]}
              activeOpacity={0.7}>
              <Text style={{ fontSize: 24, marginBottom: 4 }}>🖼️</Text>
              <Text style={[s.pickBtnText, { color: COLOR }]}>গ্যালারি থেকে</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={pickCamera}
              style={[s.pickBtn, { borderColor: '#059669', backgroundColor: '#0596690D', flex: 1 }]}
              activeOpacity={0.7}>
              <Text style={{ fontSize: 24, marginBottom: 4 }}>📷</Text>
              <Text style={[s.pickBtnText, { color: '#059669' }]}>ক্যামেরা</Text>
            </TouchableOpacity>
          </View>

          {images.length > 0 && (
            <>
              <SectionCard>
                <View style={s.imgListHeader}>
                  <Text style={[s.sectionLabel, { color: colors.textMuted }]}>
                    {images.length}টি ছবি নির্বাচিত
                  </Text>
                  <TouchableOpacity onPress={() => setImages([])}
                    style={[s.clearBtn, { backgroundColor: '#FEE2E2' }]}>
                    <Text style={{ color: '#DC2626', fontSize: 11, fontWeight: '700' }}>সব মুছুন</Text>
                  </TouchableOpacity>
                </View>
                <View style={s.imgGrid}>
                  {images.map((img) => (
                    <View key={img.id} style={[s.imgCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                      <Image source={{ uri: img.uri }} style={s.imgThumb} />
                      <Text style={[s.imgName, { color: colors.textSub }]} numberOfLines={1}>
                        {img.name}
                      </Text>
                      <TouchableOpacity
                        onPress={() => removeImage(img.id)}
                        style={s.imgRemoveBtn}>
                        <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              </SectionCard>

              <SectionCard>
                <Text style={[s.sectionLabel, { color: colors.textMuted }]}>ভাষা নির্বাচন করুন</Text>
                <View style={s.langRow}>
                  {LANGUAGES.map(l => (
                    <ChipButton
                      key={l.key}
                      label={l.label}
                      active={lang === l.key}
                      color={COLOR}
                      onPress={() => setLang(l.key)}
                    />
                  ))}
                </View>
                <Text style={[s.langHint, { color: colors.textMuted }]}>
                  ℹ️ প্রথমবার চালালে OCR মডেল ডাউনলোড হবে (ইন্টারনেট প্রয়োজন)
                </Text>
              </SectionCard>

              <TouchableOpacity
                style={[s.actionBtn, { backgroundColor: COLOR }]}
                onPress={runOcr}>
                <Text style={s.actionBtnText}>🔍  OCR শুরু করুন ({images.length}টি ছবি)</Text>
              </TouchableOpacity>
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = (colors: any) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40 },
  desc: { fontSize: 14, marginBottom: 14, lineHeight: 21 },
  webNotice: {
    backgroundColor: '#EFF6FF', borderRadius: 10, padding: 12,
    marginBottom: 14, borderWidth: 1, borderColor: '#BFDBFE',
  },
  webNoticeText: { fontSize: 12, color: '#1E40AF', lineHeight: 18 },
  pickRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  pickBtn: {
    borderWidth: 2, borderStyle: 'dashed', borderRadius: 12,
    paddingVertical: 18, alignItems: 'center', justifyContent: 'center',
  },
  pickBtnText: { fontSize: 13, fontWeight: '700' },
  imgListHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  clearBtn: { borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4 },
  imgGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  imgCard: {
    width: 90, borderRadius: 10, borderWidth: 1,
    overflow: 'hidden', position: 'relative',
  },
  imgThumb: { width: 90, height: 80, backgroundColor: '#E2E8F0' },
  imgName: { fontSize: 9, paddingHorizontal: 5, paddingVertical: 4 },
  imgRemoveBtn: {
    position: 'absolute', top: 4, right: 4,
    backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 10,
    width: 18, height: 18, alignItems: 'center', justifyContent: 'center',
  },
  sectionLabel: {
    fontSize: 11, fontWeight: '700', textTransform: 'uppercase',
    letterSpacing: 0.5, marginBottom: 8,
  },
  langRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  langHint: { fontSize: 11, lineHeight: 16, marginTop: 4 },
  actionBtn: { borderRadius: 12, paddingVertical: 16, alignItems: 'center', marginTop: 4, marginBottom: 10 },
  actionBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  resultHeader: { alignItems: 'center', paddingVertical: 24 },
  resultIconCircle: {
    width: 72, height: 72, borderRadius: 36,
    alignItems: 'center', justifyContent: 'center', marginBottom: 12,
  },
  resultTitle: { fontSize: 22, fontWeight: '800', marginBottom: 4 },
  resultSub: { fontSize: 13, textAlign: 'center' },
  textHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  copyBtn: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  copyBtnText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  textBox: {
    borderWidth: 1, borderRadius: 10, padding: 12,
    minHeight: 160, maxHeight: 400,
  },
  extractedText: { fontSize: 13, lineHeight: 22, fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace' },
  startOverBtn: {
    borderWidth: 1, borderRadius: 12, paddingVertical: 12,
    alignItems: 'center', marginTop: 4,
  },
  startOverText: { fontSize: 14, fontWeight: '600' },
});
