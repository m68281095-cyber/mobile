import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, StyleSheet } from 'react-native';
import Slider from '@react-native-community/slider';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { PDFDocument, rgb, EncryptedPDFError } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, useToolStyles, usePreloadedFile, readFileAsUint8Array, saveFile, ToolState,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#7C3AED';

const PRESETS = [
  { label: '🔅 হালকা (+20%)', value: 0.07, pct: 120 },
  { label: '🔆 মাঝারি (+40%)', value: 0.13, pct: 140 },
  { label: '⚡ শক্তিশালী (+60%)', value: 0.20, pct: 160 },
  { label: '🌑 সর্বোচ্চ (+80%)', value: 0.28, pct: 180 },
];

const TIPS = [
  { range: [0, 0.1], text: 'হালকা কন্ট্রাস্ট — সামান্য ঝাপসা টেক্সট উন্নত করে' },
  { range: [0.1, 0.2], text: 'মাঝারি কন্ট্রাস্ট — স্ক্যানের ম্লান ছাপ স্পষ্ট করে' },
  { range: [0.2, 0.3], text: 'শক্তিশালী কন্ট্রাস্ট — ফটোকপির মতো গাঢ় হবে' },
  { range: [0.3, 1], text: 'সর্বোচ্চ কন্ট্রাস্ট — হালকা পেন্সিলের লেখা স্পষ্ট হবে' },
];

export default function EnhanceContrastScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const { colors } = useTheme();
  const countPages = usePdfjsPageCount();
  const ts = useToolStyles();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [opacity, setOpacity] = useState(0.13);
  const [phase, setPhase] = useState<ToolState>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [outUri, setOutUri] = useState<string | null>(null);
  const [outName, setOutName] = useState('');

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const pendingUri = useRef<string | null>(null);
  const pendingName = useRef<string | null>(null);

  const loadPdfFile = async (uri: string, name: string) => {
    setFile({ name, uri });
    setPhase('idle');
    try {
      const bytes = await readFileAsUint8Array(uri);
      const b64 = await convertUint8ArrayToBase64(bytes);
      const password = getPassword(name);
      await countPages(b64, password);
    } catch (e: any) {
      const emsg = (e?.message || '').toLowerCase();
      if (emsg.includes('password') || emsg.includes('encrypt')) {
        pendingUri.current = uri;
        pendingName.current = name;
        setPasswordError('');
        setShowPasswordModal(true);
      }
    }
  };

  usePreloadedFile((uri, name) => loadPdfFile(uri, name));

  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (!r.canceled) { await loadPdfFile(r.assets[0].uri, r.assets[0].name); }
  };

  const handlePasswordSubmit = async (pwd: string) => {
    const uri = pendingUri.current;
    const name = pendingName.current;
    if (!uri || !name) return;
    try {
      const bytes = await readFileAsUint8Array(uri);
      const b64 = await convertUint8ArrayToBase64(bytes);
      await countPages(b64, pwd);
      setPassword(name, pwd);
      setShowPasswordModal(false);
      setPasswordError('');
      pendingUri.current = null;
      pendingName.current = null;
    } catch {
      setPasswordError('ভুল পাসওয়ার্ড। আবার চেষ্টা করুন।');
    }
  };

  const process = async () => {
    if (!file) return;
    setPhase('processing'); setProgress(5); setStatus('PDF লোড হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const bytes = await readFileAsUint8Array(file.uri);
      const password = getPassword(file.name);
      const doc = await PDFDocument.load(bytes, (password ? { password } : {}) as any);
      const pages = doc.getPages();
      const total = pages.length;
      for (let i = 0; i < total; i++) {
        const { width, height } = pages[i].getSize();
        pages[i].drawRectangle({ x: 0, y: 0, width, height, color: rgb(0, 0, 0), opacity });
        setProgress(10 + Math.round(((i + 1) / total) * 80));
        setStatus(`পেজ ${i + 1}/${total} প্রসেস হচ্ছে`);
        if (i % 5 === 0) await new Promise(r => setTimeout(r, 0));
      }
      setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outBytes = await doc.save();
      const name = `enhanced_${file.name}`;
      const uri = await saveFile(outBytes, name);
      setOutUri(uri); setOutName(name); setProgress(100); setPhase('result');
    } catch (e: any) { 
        console.warn(e);
        setError(e.message || 'Enhance করতে সমস্যা হয়েছে'); 
        setPhase('error'); 
    }
  };

  const handleEditMore = async () => {
    if (outUri) {
      setContinueFile({ name: outName, uri: outUri });
      router.push('/');
    }
  };

  const onShare = async () => {
    if (outUri) {
      await Sharing.shareAsync(outUri, { mimeType: 'application/pdf' });
    }
  };

  const startOver = () => { setFile(null); setPhase('idle'); setProgress(0); setStatus(''); setError(''); setOutUri(null); };

  const currentTip = TIPS.find(t => opacity >= t.range[0] && opacity < t.range[1]) || TIPS[TIPS.length - 1];
  const pctDisplay = Math.round(100 + (opacity / 0.35) * 80);
  const activePreset = PRESETS.find(p => Math.abs(p.value - opacity) < 0.01);
  const contrastBarFill = Math.min(1, opacity / 0.35);

  const s = styles(colors);

  return (
    <ScrollView style={ts.container} contentContainerStyle={ts.content}>
      <PasswordModal
        visible={showPasswordModal}
        fileName={pendingName.current || file?.name || ''}
        onSubmit={handlePasswordSubmit}
        onCancel={() => { setShowPasswordModal(false); setPasswordError(''); }}
        error={passwordError}
      />

      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="কন্ট্রাস্ট বাড়ানো হচ্ছে..." accentColor={COLOR} />}
      {phase === 'result' && (
        <ResultView
          title="Enhance সম্পন্ন!"
          outputFileName={outName}
          onFileNameChange={setOutName}
          onShare={onShare}
          onStartOver={startOver}
          onEditMore={handleEditMore}
          accentColor={COLOR}
        />
      )}
      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}
      {phase === 'idle' && (
        <>
          <Text style={ts.desc}>PDF এর কন্ট্রাস্ট বাড়িয়ে পাঠযোগ্যতা উন্নত করুন — ঝাপসা স্ক্যান স্পষ্ট হবে</Text>
          <FilePicker onPick={pickFile} color={COLOR} fileName={file?.name} />
          {file && (
            <>
              <SectionCard>
                <Text style={s.label}>Preset বেছে নিন</Text>
                <View style={{ gap: 6 }}>
                  {PRESETS.map(p => (
                    <TouchableOpacity key={p.label} onPress={() => setOpacity(p.value)}
                      style={{ flexDirection: 'row', alignItems: 'center', padding: 10, borderRadius: 10,
                        borderWidth: 1.5, borderColor: activePreset?.pct === p.pct ? COLOR : colors.cardBorder,
                        backgroundColor: activePreset?.pct === p.pct ? COLOR + '14' : colors.bg }}
                      activeOpacity={0.7}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: activePreset?.pct === p.pct ? COLOR : colors.text }}>
                          {p.label}
                        </Text>
                      </View>
                      <View style={{ backgroundColor: activePreset?.pct === p.pct ? COLOR + '20' : colors.cardBorder, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: activePreset?.pct === p.pct ? COLOR : colors.textSub }}>
                          {p.pct}%
                        </Text>
                      </View>
                      {activePreset?.pct === p.pct && <Text style={{ color: COLOR, fontSize: 16, marginLeft: 8 }}>✓</Text>}
                    </TouchableOpacity>
                  ))}
                </View>
              </SectionCard>

              <SectionCard>
                <Text style={s.label}>কাস্টম কন্ট্রাস্ট — {pctDisplay}%</Text>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>100% (মূল)</Text>
                  <Text style={{ color: COLOR, fontWeight: '700', fontSize: 14 }}>{pctDisplay}%</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>~180%</Text>
                </View>
                <Slider minimumValue={0.02} maximumValue={0.35} step={0.01} value={opacity} onValueChange={setOpacity}
                  minimumTrackTintColor={COLOR} maximumTrackTintColor={colors.cardBorder} thumbTintColor={COLOR} />

                <View style={{ marginTop: 10, backgroundColor: COLOR + '14', borderRadius: 8, padding: 10 }}>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: COLOR }}>📊 কন্ট্রাস্ট ভিজ্যুয়াল:</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-end' }}>
                    {[0.2, 0.4, 0.6, 0.8, 1.0].map((lvl, idx) => (
                      <View key={idx} style={{
                        flex: 1, height: 20 + idx * 8, borderRadius: 4,
                        backgroundColor: contrastBarFill >= lvl
                          ? `rgba(124,58,237,${0.3 + idx * 0.15})`
                          : colors.cardBorder,
                      }} />
                    ))}
                  </View>
                  <Text style={{ color: COLOR, fontSize: 11, marginTop: 8 }}>💡 {currentTip.text}</Text>
                </View>
              </SectionCard>

              <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
                <Text style={ts.actionBtnText}>Enhance ও Save করুন ({pctDisplay}%)</Text>
              </TouchableOpacity>
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

// Helper to convert Uint8Array to B64 for countPages (required by webview)
async function convertUint8ArrayToBase64(uint8: Uint8Array): Promise<string> {
    const CHUNK_SIZE = 0x8000;
    let b64 = "";
    for (let i = 0; i < uint8.length; i += CHUNK_SIZE) {
        b64 += String.fromCharCode.apply(null, uint8.subarray(i, i + CHUNK_SIZE) as any);
    }
    return btoa(b64);
}

const styles = (colors: any) => StyleSheet.create({
    label: { fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 10 },
});

