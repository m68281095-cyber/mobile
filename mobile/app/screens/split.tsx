import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, TextInput, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { PDFDocument, EncryptedPDFError } from 'pdf-lib';
import JSZip from 'jszip';
import {
  ProgressView, ErrorView, FilePicker, SectionCard, ChipButton, useToolStyles, usePreloadedFile,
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
  const [phase, setPhase] = useState<'idle' | 'processing' | 'result' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [partCount, setPartCount] = useState(0);
  const [zipPath, setZipPath] = useState('');
  const [firstPartPath, setFirstPartPath] = useState('');
  const [firstPartName, setFirstPartName] = useState('');

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const pendingUri = useRef<string | null>(null);
  const pendingName = useRef<string | null>(null);

  const loadPdfFile = async (uri: string, name: string) => {
    setFile({ name, uri });
    setPhase('idle');
    try {
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(name);
      setPageCount(await countPages(bytes, password));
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
      const b = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const n = await countPages(b, pwd);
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
      const bytes = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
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

      setPartCount(parts.length);
      const dir = FileSystem.documentDirectory!;
      const baseName = file.name.replace(/\.pdf$/i, '');
      const partBytesArr: { name: string; b64: string }[] = [];

      for (let i = 0; i < parts.length; i++) {
        setStatus(`Part ${i + 1}/${parts.length} তৈরি হচ্ছে`);
        setProgress(10 + Math.round((i / parts.length) * 70));
        await new Promise(r => setTimeout(r, 0));
        const part = await PDFDocument.create();
        const copied = await part.copyPages(src, parts[i]);
        copied.forEach((p: any) => part.addPage(p));
        const partB64 = await part.saveAsBase64();
        const partFileName = `${baseName}_part${i + 1}.pdf`;
        partBytesArr.push({ name: partFileName, b64: partB64 });
      }

      if (outputMode === 'zip') {
        setStatus('ZIP ফাইল তৈরি হচ্ছে...');
        setProgress(85);
        await new Promise(r => setTimeout(r, 0));
        const zip = new JSZip();
        for (const { name, b64 } of partBytesArr) {
          zip.file(name, b64, { base64: true });
        }
        const zipB64 = await zip.generateAsync({ type: 'base64', compression: 'DEFLATE', compressionOptions: { level: 6 } });
        const zipFilePath = dir + `${baseName}_split.zip`;
        await FileSystem.writeAsStringAsync(zipFilePath, zipB64, { encoding: FileSystem.EncodingType.Base64 });
        setZipPath(zipFilePath);
        setProgress(100); setStatus('সম্পন্ন!');
        setPhase('result');
        await Sharing.shareAsync(zipFilePath, { mimeType: 'application/zip' });
      } else {
        let firstPath = '';
        let firstName = '';
        for (const { name, b64 } of partBytesArr) {
          const partPath = dir + name;
          await FileSystem.writeAsStringAsync(partPath, b64, { encoding: FileSystem.EncodingType.Base64 });
          if (!firstPath) { firstPath = partPath; firstName = name; }
        }
        setFirstPartPath(firstPath);
        setFirstPartName(firstName);
        setProgress(100); setStatus('সম্পন্ন!');
        setPhase('result');
        if (firstPath) await Sharing.shareAsync(firstPath, { mimeType: 'application/pdf' });
      }
    } catch (e: any) { setError(e.message || 'Split করতে সমস্যা হয়েছে'); setPhase('error'); }
  };

  const handleEditMore = async () => {
    const path = firstPartPath || zipPath;
    const name = firstPartName || (file ? `${file.name.replace(/\.pdf$/i, '')}_split.zip` : 'split.zip');
    if (path) {
      setContinueFile({ name, uri: path });
    }
    router.push('/');
  };

  const startOver = () => {
    setFile(null); setPageCount(0); setPhase('idle');
    setProgress(0); setStatus(''); setError(''); setZipPath('');
    setFirstPartPath(''); setFirstPartName('');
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
        <View style={{ alignItems: 'center', paddingVertical: 40, paddingHorizontal: 24 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: COLOR + '22', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <Text style={{ fontSize: 32 }}>✓</Text>
          </View>
          <Text style={{ fontSize: 24, fontWeight: '800', color: colors.text, marginBottom: 6 }}>Split সম্পন্ন!</Text>
          <Text style={{ fontSize: 14, color: colors.textSub, marginBottom: 20, textAlign: 'center' }}>
            {partCount}টি PDF ফাইল তৈরি হয়েছে{outputMode === 'zip' ? ' এবং ZIP শেয়ার করা হয়েছে' : ' এবং প্রথমটি শেয়ার করা হয়েছে'}
          </Text>
          <View style={[spStyles.infoBox, { backgroundColor: COLOR + '14' }]}>
            {outputMode === 'zip' ? (
              <>
                <Text style={{ fontSize: 20, marginBottom: 4 }}>📦</Text>
                <Text style={{ color: COLOR, fontSize: 13, textAlign: 'center' }}>
                  সব ফাইল একটি ZIP-এ প্যাক করা হয়েছে
                </Text>
                {!!zipPath && (
                  <TouchableOpacity onPress={() => Sharing.shareAsync(zipPath, { mimeType: 'application/zip' })} style={[spStyles.reshareBtn, { borderColor: COLOR }]}>
                    <Text style={{ color: COLOR, fontWeight: '700' }}>📤 ZIP আবার শেয়ার করুন</Text>
                  </TouchableOpacity>
                )}
              </>
            ) : (
              <Text style={{ color: COLOR, fontSize: 13, textAlign: 'center' }}>
                💡 সব পার্ট ডিভাইসের Documents ফোল্ডারে সেভ হয়েছে
              </Text>
            )}
          </View>
          <TouchableOpacity
            style={[ts.actionBtn, { borderColor: COLOR + '55', borderWidth: 1.5, backgroundColor: colors.card, width: '100%', marginTop: 12 }]}
            onPress={handleEditMore}
          >
            <Text style={{ color: COLOR, fontSize: 15, fontWeight: '700' }}>✏️  অন্য টুলে আরও সম্পাদনা করুন</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR, width: '100%', marginTop: 10 }]} onPress={startOver}>
            <Text style={ts.actionBtnText}>↺  আবার শুরু করুন</Text>
          </TouchableOpacity>
        </View>
      )}

      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}

      {phase === 'idle' && (
        <>
          <Text style={ts.desc}>PDF একাধিক ফাইলে ভাগ করুন</Text>
          <FilePicker onPick={pickFile} color={COLOR} fileName={file ? `${file.name} (${pageCount} পেজ)` : undefined} />
          {file && pageCount > 0 && (
            <>
              <SectionCard>
                <Text style={ts.label}>Split পদ্ধতি</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <ChipButton label="পেজ সংখ্যায়" active={mode === 'count'} color={COLOR} onPress={() => setMode('count')} />
                  <ChipButton label="নির্দিষ্ট রেঞ্জে" active={mode === 'range'} color={COLOR} onPress={() => setMode('range')} />
                </View>
              </SectionCard>

              <SectionCard>
                <Text style={ts.label}>আউটপুট ফরম্যাট</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <ChipButton label="📄 আলাদা PDF" active={outputMode === 'separate'} color={COLOR} onPress={() => setOutputMode('separate')} />
                  <ChipButton label="📦 একটি ZIP" active={outputMode === 'zip'} color={COLOR} onPress={() => setOutputMode('zip')} />
                </View>
                <Text style={{ fontSize: 11, color: colors.textSub, marginTop: 6 }}>
                  {outputMode === 'zip' ? 'সব ভাগ একটি ZIP ফাইলে প্যাক হবে' : 'প্রতিটি ভাগ আলাদা PDF ফাইলে সেভ হবে'}
                </Text>
              </SectionCard>

              {mode === 'count' ? (
                <SectionCard>
                  <Text style={ts.label}>প্রতি ফাইলে কত পেজ?</Text>
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    {['1','2','3','5','10'].map(n => (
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
                  <Text style={ts.label}>পেজ রেঞ্জ (কমা দিয়ে আলাদা করুন)</Text>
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

const spStyles = StyleSheet.create({
  input: { borderWidth: 1.5, borderRadius: 8, padding: 12, fontSize: 14, textAlign: 'center' },
  infoBox: { borderRadius: 12, padding: 16, width: '100%', alignItems: 'center' },
  reshareBtn: { marginTop: 10, borderWidth: 1.5, borderRadius: 8, paddingHorizontal: 16, paddingVertical: 8 },
});
