import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, TextInput, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { PDFDocument, EncryptedPDFError } from 'pdf-lib';
import JSZip from 'jszip';
import {
  ProgressView, ErrorView, FilePicker, SectionCard, ChipButton, useToolStyles, usePreloadedFile, readFileAsUint8Array, saveFile, ResultView, ToolState,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

function parseRanges(str: string, max: number): number[][] {
  return str.split(',').map(part => {
    const [a, b] = part.trim().split('-').map(Number);
    if (b) return Array.from({ length: b - a + 1 }, (_, i) => a + i - 1).filter(x => x >= 0 && x < max);
    return [a - 1].filter(x => x >= 0 && x < max);
  }).filter(arr => arr.length > 0);
}

const COLOR = '#059669';

export default function SplitScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const ts = useToolStyles();
  const { colors } = useTheme();
  const countPages = usePdfjsPageCount();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [mode, setMode] = useState<'count' | 'range'>('count');
  const [pagesPerSplit, setPagesPerSplit] = useState('1');
  const [ranges, setRanges] = useState('');
  const [outputMode, setOutputMode] = useState<'separate' | 'zip'>('separate');
  const [phase, setPhase] = useState<ToolState>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [partCount, setPartCount] = useState(0);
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
      // countPages currently needs b64 for WebView-based counter
      const b64 = await convertUint8ArrayToBase64(bytes);
      const password = getPassword(name);
      setPageCount(await countPages(b64, password));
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
    if (!r.canceled) {
      await loadPdfFile(r.assets[0].uri, r.assets[0].name);
    }
  };

  const handlePasswordSubmit = async (pwd: string) => {
    const uri = pendingUri.current;
    const name = pendingName.current;
    if (!uri || !name) return;
    try {
      const bytes = await readFileAsUint8Array(uri);
      const b64 = await convertUint8ArrayToBase64(bytes);
      const n = await countPages(b64, pwd);
      setPassword(name, pwd);
      setPageCount(n);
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
      const src = await PDFDocument.load(bytes, (password ? { password } : {}) as any);
      const total = src.getPageCount();
      let parts: number[][] = [];

      if (mode === 'range') {
        parts = parseRanges(ranges, total);
      } else {
        const n = Math.max(1, parseInt(pagesPerSplit, 10) || 1);
        for (let i = 0; i < total; i += n) {
          parts.push(Array.from({ length: Math.min(n, total - i) }, (_, k) => i + k));
        }
      }

      if (parts.length === 0) throw new Error('কোন ভ্যালিড রেঞ্জ পাওয়া যায়নি');
      setPartCount(parts.length);
      const baseName = file.name.replace(/\.pdf$/i, '');

      const zip = outputMode === 'zip' ? new JSZip() : null;
      let firstPartUri = '';
      let firstPartName = '';

      for (let i = 0; i < parts.length; i++) {
        setStatus(`Part ${i + 1}/${parts.length} তৈরি হচ্ছে`);
        setProgress(10 + Math.round((i / parts.length) * 70));
        await new Promise(r => setTimeout(r, 0));

        const part = await PDFDocument.create();
        const copied = await part.copyPages(src, parts[i]);
        copied.forEach((p: any) => part.addPage(p));
        const partBytes = await part.save();
        const partFileName = `${baseName}_part${i + 1}.pdf`;

        if (zip) {
          zip.file(partFileName, partBytes);
        } else {
          const uri = await saveFile(partBytes, partFileName);
          if (!firstPartUri) {
            firstPartUri = uri;
            firstPartName = partFileName;
          }
        }
      }

      if (zip) {
        setStatus('ZIP ফাইল তৈরি হচ্ছে...');
        setProgress(85);
        await new Promise(r => setTimeout(r, 0));
        const zipContent = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
        const name = `${baseName}_split.zip`;
        const uri = await saveFile(zipContent, name);
        setOutUri(uri); setOutName(name);
      } else {
        setOutUri(firstPartUri);
        setOutName(firstPartName);
      }

      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');

      // Auto-share
      const finalUri = zip ? (await (async () => { const name2 = baseName + '_split.zip'; const zipContent2 = await zip.generateAsync({ type: 'uint8array' }); return await saveFile(zipContent2, name2); })()) : firstPartUri;
      const finalName = zip ? (baseName + '_split.zip') : firstPartName;
      if (finalUri) {
        const mime = finalName.endsWith('.zip') ? 'application/zip' : 'application/pdf';
        await Sharing.shareAsync(finalUri, { mimeType: mime });
      }
    } catch (e: any) {
      console.warn(e);
      setError(e.message || 'Split করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const handleEditMore = async () => {
    if (outUri && !outName.endsWith('.zip')) {
      setContinueFile({ name: outName, uri: outUri });
      router.push('/');
    } else {
      Alert.alert('অসম্ভব', 'ZIP ফাইল এডিট করা যাবে না। অনুগ্রহ করে একটি PDF পার্ট ব্যবহার করুন।');
    }
  };

  const onShare = async () => {
    if (outUri) {
      const mime = outName.endsWith('.zip') ? 'application/zip' : 'application/pdf';
      await Sharing.shareAsync(outUri, { mimeType: mime });
    }
  };

  const startOver = () => {
    setFile(null); setPageCount(0); setPhase('idle');
    setProgress(0); setStatus(''); setError(''); setOutUri(null);
  };

  return (
    <ScrollView style={ts.container} contentContainerStyle={ts.content}>
      <PasswordModal
        visible={showPasswordModal}
        fileName={pendingName.current || file?.name || ''}
        onSubmit={handlePasswordSubmit}
        onCancel={() => { setShowPasswordModal(false); setPasswordError(''); }}
        error={passwordError}
      />

      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="PDF Split হচ্ছে..." accentColor={COLOR} />}

      {phase === 'result' && (
        <ResultView title="Split সম্পন্ন!" outputFileName={outName} onFileNameChange={setOutName}
          onShare={onShare} onStartOver={startOver} onEditMore={outName.endsWith('.zip') ? undefined : handleEditMore} accentColor={COLOR}
          extraInfo={
            <View style={[spStyles.infoBox, { backgroundColor: COLOR + '14', marginBottom: 12 }]}>
              {outName.endsWith('.zip') ? (
                <Text style={{ color: COLOR, fontSize: 13, textAlign: 'center' }}>
                  সব ফাইল একটি ZIP-এ প্যাক করা হয়েছে
                </Text>
              ) : (
                <Text style={{ color: COLOR, fontSize: 13, textAlign: 'center' }}>
                  💡 সব পার্ট ডিভাইসের ক্যাশে সেভ হয়েছে। প্রথম পার্টটি প্রিভিউ দেখাচ্ছে।
                </Text>
              )}
            </View>
          } />
      )}

      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}

      {phase === 'idle' && (
        <>
          <Text style={ts.desc}>PDF একাধিক ফাইলে ভাগ করুন</Text>
          <FilePicker onPick={pickFile} color={COLOR} fileName={file ? `${file.name} (${pageCount} পেজ)` : undefined} />
          {file && pageCount > 0 && (
            <>
              <SectionCard>
                <Text style={s.label}>Split পদ্ধতি</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <ChipButton label="পেজ সংখ্যায়" active={mode === 'count'} color={COLOR} onPress={() => setMode('count')} />
                  <ChipButton label="নির্দিষ্ট রেঞ্জে" active={mode === 'range'} color={COLOR} onPress={() => setMode('range')} />
                </View>
              </SectionCard>

              <SectionCard>
                <Text style={s.label}>আউটপুট ফরম্যাট</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <ChipButton label="📄 আলাদা PDF" active={outputMode === 'separate'} color={COLOR} onPress={() => setOutputMode('separate')} />
                  <ChipButton label="📦 একটি ZIP" active={outputMode === 'zip'} color={COLOR} onPress={() => setOutputMode('zip')} />
                </View>
                <Text style={{ fontSize: 11, color: colors.textSub, marginTop: 6 }}>
                  {outputMode === 'zip' ? 'সব ভাগ একটি ZIP ফাইলে প্যাক হবে' : 'প্রতিটি ভাগ আলাদা PDF ফাইলে সেভ হবে (প্রথমটি প্রিভিউ দেখাবে)'}
                </Text>
              </SectionCard>

              {mode === 'count' ? (
                <SectionCard>
                  <Text style={s.label}>প্রতি ফাইলে কত পেজ?</Text>
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    {['1', '2', '3', '5', '10'].map(n => (
                      <ChipButton key={n} label={n} active={pagesPerSplit === n} color={COLOR} onPress={() => setPagesPerSplit(n)} />
                    ))}
                  </View>
                  <TextInput
                    style={[spStyles.input, { borderColor: colors.inputBorder, color: colors.text, backgroundColor: colors.input }]}
                    value={pagesPerSplit} onChangeText={setPagesPerSplit} keyboardType="numeric"
                    placeholder="কাস্টম সংখ্যা" placeholderTextColor={colors.textMuted}
                  />
                </SectionCard>
              ) : (
                <SectionCard>
                  <Text style={s.label}>পেজ রেঞ্জ (কমা দিয়ে আলাদা করুন)</Text>
                  <Text style={{ color: colors.textSub, fontSize: 12, marginBottom: 8 }}>উদাহরণ: 1-3, 4-6, 7-{pageCount}</Text>
                  <TextInput
                    style={[spStyles.input, { borderColor: colors.inputBorder, color: colors.text, backgroundColor: colors.input }]}
                    value={ranges} onChangeText={setRanges} placeholder="1-5, 6-10"
                    placeholderTextColor={colors.textMuted} keyboardType="numbers-and-punctuation"
                  />
                </SectionCard>
              )}

              <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
                <Text style={ts.actionBtnText}>Split করুন {outputMode === 'zip' ? '(ZIP)' : ''}</Text>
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

const s = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '700', marginBottom: 10 },
});

const spStyles = StyleSheet.create({
  input: { borderWidth: 1.5, borderRadius: 8, padding: 12, fontSize: 14, textAlign: 'center' },
  infoBox: { borderRadius: 12, padding: 16, width: '100%', alignItems: 'center' },
});

