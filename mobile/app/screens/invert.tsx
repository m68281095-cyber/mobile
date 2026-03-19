import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { PDFDocument, rgb, BlendMode, EncryptedPDFError } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, useToolStyles, usePreloadedFile, readFileAsUint8Array, saveFile, ToolState,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#4F46E5';

type InvertMode = 'full' | 'soft';

const MODES: { key: InvertMode; label: string; desc: string; bgColor: string; textColor: string }[] = [
  { key: 'full', label: '🌑 সম্পূর্ণ ইনভার্ট', desc: 'সাদা → কালো, কালো → সাদা (Difference blend)', bgColor: '#111827', textColor: '#F9FAFB' },
  { key: 'soft', label: '🌓 সফট ডার্ক মোড', desc: 'কালো আবরণ দিয়ে পেজ অন্ধকার করে', bgColor: '#1E293B', textColor: '#E2E8F0' },
];

export default function InvertScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const { colors } = useTheme();
  const countPages = usePdfjsPageCount();
  const ts = useToolStyles();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [mode, setMode] = useState<InvertMode>('full');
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
        if (mode === 'full') {
          pages[i].drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 1, 1), blendMode: BlendMode.Difference });
        } else {
          pages[i].drawRectangle({ x: 0, y: 0, width, height, color: rgb(0, 0, 0), opacity: 0.65 });
        }
        setProgress(10 + Math.round(((i + 1) / total) * 80));
        setStatus(`পেজ ${i + 1}/${total} ইনভার্ট হচ্ছে`);
        if (i % 5 === 0) await new Promise(r => setTimeout(r, 0));
      }
      setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outBytes = await doc.save();
      const name = `inverted_${file.name}`;
      const uri = await saveFile(outBytes, name);
      setOutUri(uri); setOutName(name); setProgress(100); setPhase('result');
    } catch (e: any) { 
        console.warn(e);
        setError(e.message || 'Invert করতে সমস্যা হয়েছে'); 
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

      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="রঙ উল্টানো হচ্ছে..." accentColor={COLOR} />}
      {phase === 'result' && (
        <ResultView
          title="Invert সম্পন্ন!"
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
          <Text style={ts.desc}>PDF এর রঙ উল্টে দিন — রাতের পড়ার জন্য Dark Mode তৈরি করুন</Text>

          <SectionCard>
            <Text style={s.label}>ইনভার্ট মোড বেছে নিন</Text>
            {MODES.map(m => (
              <TouchableOpacity key={m.key} onPress={() => setMode(m.key)}
                style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 10,
                  borderWidth: 1.5, borderColor: mode === m.key ? COLOR : colors.cardBorder,
                  backgroundColor: mode === m.key ? COLOR + '14' : colors.bg, marginBottom: 10 }}
                activeOpacity={0.7}>
                <View style={{ marginRight: 12 }}>
                  <View style={{ width: 52, height: 40, borderRadius: 6, backgroundColor: m.bgColor,
                    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#1E293B' }}>
                    <Text style={{ color: m.textColor, fontSize: 11, fontWeight: '700' }}>Aa</Text>
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: mode === m.key ? COLOR : colors.text }}>{m.label}</Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>{m.desc}</Text>
                </View>
                {mode === m.key && <Text style={{ color: COLOR, fontSize: 16 }}>✓</Text>}
              </TouchableOpacity>
            ))}

            <View style={{ marginTop: 4 }}>
              <Text style={{ fontSize: 12, color: COLOR, fontWeight: '600', marginBottom: 8 }}>📊 Before → After প্রিভিউ:</Text>
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <View style={{ flex: 1, borderRadius: 8, borderWidth: 1, borderColor: colors.cardBorder, overflow: 'hidden' }}>
                  <View style={{ backgroundColor: '#fff', padding: 10, alignItems: 'center' }}>
                    <Text style={{ fontSize: 10, color: '#94A3B8', marginBottom: 4 }}>Before</Text>
                    <View style={{ width: '100%', height: 3, backgroundColor: '#1E293B', borderRadius: 2, marginBottom: 3 }} />
                    <View style={{ width: '80%', height: 3, backgroundColor: '#334155', borderRadius: 2, marginBottom: 3 }} />
                    <View style={{ width: '90%', height: 3, backgroundColor: '#475569', borderRadius: 2 }} />
                  </View>
                </View>
                <Text style={{ fontSize: 18, color: COLOR }}>→</Text>
                <View style={{ flex: 1, borderRadius: 8, borderWidth: 1, borderColor: '#312E81', overflow: 'hidden' }}>
                  <View style={{ backgroundColor: mode === 'full' ? '#111827' : '#1E293B', padding: 10, alignItems: 'center' }}>
                    <Text style={{ fontSize: 10, color: '#94A3B8', marginBottom: 4 }}>After</Text>
                    <View style={{ width: '100%', height: 3, backgroundColor: mode === 'full' ? '#E2E8F0' : '#94A3B8', borderRadius: 2, marginBottom: 3 }} />
                    <View style={{ width: '80%', height: 3, backgroundColor: mode === 'full' ? '#CBD5E1' : '#64748B', borderRadius: 2, marginBottom: 3 }} />
                    <View style={{ width: '90%', height: 3, backgroundColor: mode === 'full' ? '#94A3B8' : '#475569', borderRadius: 2 }} />
                  </View>
                </View>
              </View>
            </View>
          </SectionCard>

          <FilePicker onPick={pickFile} color={COLOR} fileName={file?.name} />
          {file && (
            <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
              <Text style={ts.actionBtnText}>Invert ও Save করুন</Text>
            </TouchableOpacity>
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

