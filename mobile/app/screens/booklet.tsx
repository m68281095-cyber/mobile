import { router } from 'expo-router';
import React, { useState, useRef } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { documentDirectory, EncodingType } from 'expo-file-system/legacy';
import * as PDFLib from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, saveAndShare, saveToCache, usePreloadedFile,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#F59E0B';

const BOOKLET_TYPES = [
  {
    key: 'saddle',
    label: '📖 Saddle Stitch',
    desc: 'মাঝখান থেকে ভাঁজ করে সেলাই — সবচেয়ে সাধারণ বুকলেট',
    detail: 'পেজের ক্রম: শেষ/প্রথম, ২য়/শেষ-১ম...',
    useCase: 'ব্রোশার, ম্যাগাজিন, A5 বুকলেট',
    diagram: [
      { left: '4', right: '1', note: 'বাইরের শীট' },
      { left: '2', right: '3', note: 'ভেতরের শীট' },
    ],
  },
  {
    key: 'perfect',
    label: '📚 Perfect Binding',
    desc: 'পেজগুলো সিকোয়েন্সে রেখে আলাদা ভাঁজ করুন',
    detail: 'পেজের ক্রম: ১,২ | ৩,৪ | ৫,৬...',
    useCase: 'বড় বই, ম্যানুয়াল, রিপোর্ট',
    diagram: [
      { left: '1', right: '2', note: 'প্রথম শীট' },
      { left: '3', right: '4', note: 'দ্বিতীয় শীট' },
    ],
  },
];

export default function BookletScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const { colors } = useTheme();
  const countPages = usePdfjsPageCount();

  const [file, setFile] = useState<{ name: string; uri: string; pageCount?: number } | null>(null);
  const [bookletType, setBookletType] = useState('saddle');
  const [phase, setPhase] = useState<'idle' | 'processing' | 'result' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [outB64, setOutB64] = useState('');
  const [outName, setOutName] = useState('');
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const pendingUri = useRef<string | null>(null);
  const pendingName = useRef<string | null>(null);

  const loadFile = async (uri: string, name: string) => {
    let pageCount: number | undefined;
    try {
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: EncodingType.Base64 });
      const password = getPassword(name);
      pageCount = await countPages(bytes, password);
    } catch (e: any) {
      const emsg = (e?.message || '').toLowerCase();
      if (emsg.includes('password') || emsg.includes('encrypt')) {
        pendingUri.current = uri;
        pendingName.current = name;
        setPasswordError('');
        setShowPasswordModal(true);
        setFile({ name, uri });
        return;
      }
    }
    setFile({ name, uri, pageCount });
    setPhase('idle');
  };

  usePreloadedFile(loadFile);

  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (!r.canceled) {
      const a = r.assets[0];
      await loadFile(a.uri, a.name);
    }
  };

  const handlePasswordSubmit = async (pwd: string) => {
    const uri = pendingUri.current;
    const name = pendingName.current;
    if (!uri || !name) return;
    try {
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: EncodingType.Base64 });
      const pageCount = await countPages(bytes, pwd);
      setPassword(name, pwd);
      setFile({ name, uri, pageCount });
      setPhase('idle');
      setShowPasswordModal(false);
      setPasswordError('');
      pendingUri.current = null;
      pendingName.current = null;
    } catch {
      setPasswordError('ভুল পাসওয়ার্ড। আবার চেষ্টা করুন।');
    }
  };

  const handleEditMore = async () => {
    try {
      const path = await saveToCache(outB64, outName);
      setContinueFile({ name: outName, uri: path });
      router.push('/');
    } catch (e: any) { Alert.alert('ত্রুটি', e.message); }
  };

  const process = async () => {
    if (!file) return;
    setPhase('processing'); setProgress(5); setStatus('PDF লোড হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const bytes = await FileSystem.readAsStringAsync(file.uri, { encoding: EncodingType.Base64 });
      const password = getPassword(file.name);
      const src = await PDFLib.PDFDocument.load(bytes, password ? { password } as any : {});
      const n = src.getPageCount();
      const out = await PDFLib.PDFDocument.create();
      const srcPages = src.getPages();

      setProgress(20); setStatus(`${n} পেজ থেকে Booklet তৈরি হচ্ছে...`);
      await new Promise(r => setTimeout(r, 0));

      if (bookletType === 'saddle') {
        const totalSheets = Math.ceil(n / 4) * 4;
        const order: (number | null)[] = [];
        for (let i = 0; i < totalSheets / 4; i++) {
          order.push(totalSheets - 1 - i * 2, i * 2, i * 2 + 1, totalSheets - 2 - i * 2);
        }
        for (let i = 0; i < order.length; i += 2) {
          const first = order[i]; const second = order[i + 1];
          const pw = (first !== null && first < n) ? srcPages[first].getWidth() : 595;
          const ph = (first !== null && first < n) ? srcPages[first].getHeight() : 842;
          const sheet = out.addPage([pw * 2, ph]);
          if (first !== null && first < n) {
            const [e] = await out.embedPages([srcPages[first]]);
            sheet.drawPage(e, { x: 0, y: 0, width: pw, height: ph });
          }
          if (second !== null && second < n) {
            const [e] = await out.embedPages([srcPages[second]]);
            sheet.drawPage(e, { x: pw, y: 0, width: pw, height: ph });
          }
          const pct = 20 + Math.round(((i + 2) / order.length) * 65);
          setProgress(pct);
          setStatus(`শীট ${Math.floor(i / 2) + 1}/${Math.floor(order.length / 2)} তৈরি হচ্ছে`);
          await new Promise(r => setTimeout(r, 0));
        }
      } else {
        for (let i = 0; i < n; i++) {
          const copied = await out.copyPages(src, [i]);
          out.addPage(copied[0]);
          const pct = 20 + Math.round(((i + 1) / n) * 65);
          setProgress(pct);
          setStatus(`পেজ ${i + 1}/${n} কপি হচ্ছে`);
          if (i % 3 === 0) await new Promise(r => setTimeout(r, 0));
        }
      }

      setProgress(90); setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outBytes = await out.saveAsBase64();
      const name = `booklet_${file.name}`;
      setOutB64(outBytes); setOutName(name);
      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || 'Booklet তৈরি করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const startOver = () => { setFile(null); setPhase('idle'); setProgress(0); setStatus(''); setError(''); };

  const selectedType = BOOKLET_TYPES.find(t => t.key === bookletType)!;
  const sheetCount = file?.pageCount ? Math.ceil(file.pageCount / 4) : null;

  const s = styles(colors);

  return (
    <ScrollView style={s.container} contentContainerStyle={s.content}>
      <PasswordModal
        visible={showPasswordModal}
        fileName={pendingName.current || file?.name || ''}
        onSubmit={handlePasswordSubmit}
        onCancel={() => { setShowPasswordModal(false); setPasswordError(''); }}
        error={passwordError}
      />
      {phase === 'processing' && (
        <ProgressView progress={progress} statusText={status} label="Booklet তৈরি হচ্ছে..." accentColor={COLOR} />
      )}
      {phase === 'result' && (
        <ResultView
          title="Booklet তৈরি সম্পন্ন!"
          subtitle="প্রিন্ট করে মাঝ থেকে ভাঁজ করুন"
          outputFileName={outName}
          onFileNameChange={setOutName}
          onShare={() => saveAndShare(outB64, outName).catch(e => Alert.alert('ত্রুটি', e.message))}
          onStartOver={startOver}
          onEditMore={handleEditMore}
          accentColor={COLOR}
        />
      )}
      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}

      {phase === 'idle' && (
        <>
          <Text style={s.desc}>প্রিন্ট করে ভাঁজ করলে বই হবে এমন PDF তৈরি করুন</Text>
          <FilePicker
            onPick={pickFile}
            color={COLOR}
            fileName={file ? `${file.name}${file.pageCount ? ` (${file.pageCount} পেজ)` : ''}` : undefined}
          />

          <SectionCard>
            <Text style={s.label}>Booklet ধরন</Text>
            {BOOKLET_TYPES.map(t => (
              <TouchableOpacity
                key={t.key}
                onPress={() => setBookletType(t.key)}
                style={[s.typeRow, {
                  borderColor: bookletType === t.key ? COLOR : colors.cardBorder,
                  backgroundColor: bookletType === t.key ? COLOR + '12' : colors.chip,
                }]}
                activeOpacity={0.7}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: bookletType === t.key ? COLOR : colors.text }}>{t.label}</Text>
                  <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>{t.desc}</Text>
                  <Text style={{ fontSize: 11, color: colors.textSub, marginTop: 4 }}>📌 {t.useCase}</Text>
                </View>
                {bookletType === t.key && <Text style={{ color: COLOR, fontSize: 18 }}>✓</Text>}
              </TouchableOpacity>
            ))}
          </SectionCard>

          <SectionCard>
            <Text style={s.label}>📄 পেজ সাজানোর প্রিভিউ</Text>
            <Text style={{ fontSize: 12, color: colors.textSub, marginBottom: 10 }}>{selectedType.detail}</Text>
            <View style={{ gap: 8 }}>
              {selectedType.diagram.map((sheet, idx) => (
                <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <View style={{ flex: 1, flexDirection: 'row', borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: colors.cardBorder }}>
                    <View style={{ flex: 1, backgroundColor: COLOR + '20', padding: 10, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontSize: 18, fontWeight: '800', color: COLOR }}>{sheet.left}</Text>
                      <Text style={{ fontSize: 9, color: COLOR, marginTop: 2, opacity: 0.8 }}>পেজ {sheet.left}</Text>
                    </View>
                    <View style={{ width: 2, backgroundColor: COLOR + '50' }} />
                    <View style={{ flex: 1, backgroundColor: COLOR + '08', padding: 10, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontSize: 18, fontWeight: '800', color: COLOR }}>{sheet.right}</Text>
                      <Text style={{ fontSize: 9, color: COLOR, marginTop: 2, opacity: 0.8 }}>পেজ {sheet.right}</Text>
                    </View>
                  </View>
                  <View style={{ width: 60 }}>
                    <Text style={{ fontSize: 10, color: colors.textMuted, textAlign: 'center' }}>{sheet.note}</Text>
                  </View>
                </View>
              ))}
              <Text style={{ fontSize: 11, color: colors.textMuted, textAlign: 'center', marginTop: 4 }}>... এভাবে চলবে</Text>
            </View>

            {file?.pageCount && sheetCount !== null && (
              <View style={[s.infoBox, { borderLeftColor: COLOR }]}>
                <Text style={{ fontSize: 12, color: COLOR, fontWeight: '700', marginBottom: 2 }}>
                  📊 আপনার ফাইল ({file.pageCount} পেজ):
                </Text>
                <Text style={{ fontSize: 12, color: COLOR, opacity: 0.85 }}>
                  → {bookletType === 'saddle'
                    ? `${sheetCount} শীটে প্রিন্ট করুন, মাঝ থেকে ভাঁজ করুন`
                    : `${Math.ceil(file.pageCount / 2)} শীট — একে একে ভাঁজ করুন`}
                </Text>
              </View>
            )}
          </SectionCard>

          <View style={[s.tipBox, { borderLeftColor: COLOR }]}>
            <Text style={{ fontSize: 12, color: COLOR, opacity: 0.9 }}>
              💡 Saddle Stitch: A4 পেপারে প্রিন্ট করে মাঝখান থেকে ভাঁজ করুন — A5 সাইজের বুকলেট হবে। দুই পিঠে প্রিন্ট করুন।
            </Text>
          </View>

          {file && (
            <TouchableOpacity style={[s.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
              <Text style={s.actionBtnText}>Booklet তৈরি করুন</Text>
            </TouchableOpacity>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = (colors: any) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40 },
  desc: { fontSize: 14, color: colors.textSub, marginBottom: 16, lineHeight: 20 },
  label: { fontSize: 13, fontWeight: '700', color: colors.label, marginBottom: 10 },
  typeRow: {
    flexDirection: 'row', alignItems: 'flex-start', padding: 12,
    borderRadius: 10, borderWidth: 1.5, marginBottom: 8,
  },
  infoBox: {
    backgroundColor: COLOR + '10', borderRadius: 8, padding: 10,
    borderLeftWidth: 3, marginTop: 12,
  },
  tipBox: {
    borderRadius: 10, padding: 12, borderLeftWidth: 3,
    backgroundColor: COLOR + '10', marginBottom: 12,
  },
  actionBtn: { padding: 16, borderRadius: 12, alignItems: 'center', marginTop: 8, marginBottom: 20 },
  actionBtnText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
});
