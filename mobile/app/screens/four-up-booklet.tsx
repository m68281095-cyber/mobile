import { router } from 'expo-router';
import React, { useState, useRef } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { PDFDocument, EncryptedPDFError } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, saveAndShare, saveToCache, usePreloadedFile,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#BE185D';

const PAPER_SIZES = [
  { key: 'a4l', label: 'A4 Landscape', w: 842, h: 595 },
  { key: 'letl', label: 'Letter Landscape', w: 792, h: 612 },
  { key: 'a3l', label: 'A3 Landscape', w: 1191, h: 842 },
];

function getSpreads(startIdx: number, count: number) {
  const spreads: { l: number; r: number }[] = [];
  const sheets = count / 4;
  for (let s = 0; s < sheets; s++) {
    spreads.push({ l: startIdx + count - 1 - 2 * s, r: startIdx + 2 * s });
    spreads.push({ l: startIdx + 2 * s + 1, r: startIdx + count - 1 - 2 * s - 1 });
  }
  return spreads;
}

function buildBookletChunks(n: number): number[][] {
  let padded = n;
  while (padded % 8 !== 0) padded++;
  const allSpreads = getSpreads(0, padded);
  const halfCount = allSpreads.length / 2;
  const spreadsA = allSpreads.slice(0, halfCount);
  const spreadsB = allSpreads.slice(halfCount);
  const chunks: number[][] = [];
  for (let i = 0; i < spreadsA.length; i++) {
    chunks.push([spreadsA[i].l, spreadsA[i].r, spreadsB[i].l, spreadsB[i].r]);
  }
  return chunks;
}

export default function FourUpBookletScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const { colors } = useTheme();
  const countPages = usePdfjsPageCount();

  const [file, setFile] = useState<{ name: string; uri: string; pageCount?: number } | null>(null);
  const [paper, setPaper] = useState(PAPER_SIZES[0]);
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
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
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
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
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
      const bytes = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(file.name);
      const src = await PDFDocument.load(bytes, (password ? { password } : {}) as any);
      const srcPages = src.getPages();
      const n = srcPages.length;
      const out = await PDFDocument.create();

      const chunks = buildBookletChunks(n);
      const totalSheets = chunks.length;

      setProgress(15);
      setStatus(`${n} পেজ → ${totalSheets} শীটে 4-Up Booklet সাজানো হচ্ছে...`);
      await new Promise(r => setTimeout(r, 0));

      const cellW = paper.w / 2;
      const cellH = paper.h / 2;
      const quadrant = [
        [0, paper.h / 2],
        [paper.w / 2, paper.h / 2],
        [0, 0],
        [paper.w / 2, 0],
      ];

      for (let i = 0; i < chunks.length; i++) {
        const sheet = out.addPage([paper.w, paper.h]);
        const chunk = chunks[i];
        for (let j = 0; j < 4; j++) {
          const pageIdx = chunk[j];
          if (pageIdx < n) {
            const [e] = await out.embedPages([srcPages[pageIdx]]);
            const scale = Math.min(cellW / e.width, cellH / e.height) * 0.95;
            const w = e.width * scale;
            const h = e.height * scale;
            const x = quadrant[j][0] + (cellW - w) / 2;
            const y = quadrant[j][1] + (cellH - h) / 2;
            sheet.drawPage(e, { x, y, width: w, height: h });
          }
        }
        const physicalSheet = Math.ceil((i + 1) / 2);
        const side = (i + 1) % 2 === 1 ? 'Front' : 'Back';
        const pct = 15 + Math.round(((i + 1) / totalSheets) * 70);
        setProgress(Math.min(85, pct));
        setStatus(`শীট ${physicalSheet} (${side}) তৈরি হচ্ছে — ${i + 1}/${totalSheets}`);
        await new Promise(r => setTimeout(r, 0));
      }

      setProgress(90); setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outBytes = await out.saveAsBase64();
      const name = `4up_booklet_${file.name}`;
      setOutB64(outBytes); setOutName(name);
      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || '4-Up Booklet তৈরি করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const startOver = () => { setFile(null); setPhase('idle'); setProgress(0); setStatus(''); setError(''); };

  const totalSheets = file?.pageCount ? buildBookletChunks(file.pageCount).length : null;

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
        <ProgressView progress={progress} statusText={status} label="4-Up Booklet তৈরি হচ্ছে..." accentColor={COLOR} />
      )}
      {phase === 'result' && (
        <ResultView
          title="4-Up Booklet সম্পন্ন!"
          subtitle="প্রিন্ট করে ভাঁজ ও কেটে A6 বুকলেট তৈরি করুন"
          outputFileName={outName}
          onFileNameChange={setOutName}
          onShare={() => saveAndShare(outB64, outName).catch(e => Alert.alert('ত্রুটি', e.message))}
          onEditMore={handleEditMore}
          onStartOver={startOver}
          accentColor={COLOR}
        />
      )}
      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}

      {phase === 'idle' && (
        <>
          <Text style={s.desc}>
            প্রতিটি শীটে ৪টি পেজ বুকলেট ইম্পোজিশন সিকোয়েন্সে সাজান — প্রিন্ট করে ভাঁজ করলে বই হবে
          </Text>
          <FilePicker
            onPick={pickFile}
            color={COLOR}
            fileName={file ? `${file.name}${file.pageCount ? ` (${file.pageCount} পেজ)` : ''}` : undefined}
          />

          <SectionCard>
            <Text style={s.label}>পেজ সিকোয়েন্স নিয়ম</Text>
            <View style={[s.ruleBox, { borderLeftColor: COLOR }]}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: COLOR, marginBottom: 8 }}>
                প্রতিটি শীটে ২×২ গ্রিড:
              </Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
                {[
                  { pos: 'Top-Left', desc: 'শেষ পেজ দিক' },
                  { pos: 'Top-Right', desc: 'প্রথম পেজ দিক' },
                ].map((cell, i) => (
                  <View key={i} style={[s.gridCell, { borderColor: COLOR + '50' }]}>
                    <Text style={{ fontSize: 11, color: COLOR, fontWeight: '700' }}>{cell.pos}</Text>
                    <Text style={{ fontSize: 10, color: colors.textSub }}>{cell.desc}</Text>
                  </View>
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {[
                  { pos: 'Bottom-Left', desc: 'ভেতরের শেষ দিক' },
                  { pos: 'Bottom-Right', desc: 'ভেতরের প্রথম দিক' },
                ].map((cell, i) => (
                  <View key={i} style={[s.gridCell, { borderColor: COLOR + '50' }]}>
                    <Text style={{ fontSize: 11, color: COLOR, fontWeight: '700' }}>{cell.pos}</Text>
                    <Text style={{ fontSize: 10, color: colors.textSub }}>{cell.desc}</Text>
                  </View>
                ))}
              </View>
              <Text style={{ fontSize: 11, color: COLOR, marginTop: 10, opacity: 0.85 }}>
                💡 ৮ পেজ উদাহরণ:{'\n'}
                শীট ১ Front: ৮, ১, ৬, ৩{'\n'}
                শীট ১ Back: ২, ৭, ৪, ৫
              </Text>
              <Text style={{ fontSize: 11, color: colors.textSub, marginTop: 6 }}>
                পেজ সংখ্যা ৮-এর গুণিতক না হলে ফাঁকা পেজ স্বয়ংক্রিয়ভাবে যোগ হয়
              </Text>
            </View>

            {file?.pageCount && totalSheets !== null && (
              <View style={[s.infoBox, { borderLeftColor: COLOR }]}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: COLOR, marginBottom: 4 }}>
                  📊 আপনার ফাইল ({file.pageCount} পেজ):
                </Text>
                <Text style={{ fontSize: 12, color: COLOR, opacity: 0.85 }}>
                  → {totalSheets} শীট (ফ্রন্ট+ব্যাক) তৈরি হবে
                </Text>
              </View>
            )}
          </SectionCard>

          <SectionCard>
            <Text style={s.label}>কাগজের সাইজ</Text>
            {PAPER_SIZES.map(ps => (
              <TouchableOpacity
                key={ps.key}
                onPress={() => setPaper(ps)}
                style={[s.paperRow, {
                  borderColor: paper.key === ps.key ? COLOR : colors.cardBorder,
                  backgroundColor: paper.key === ps.key ? COLOR + '12' : colors.chip,
                }]}
                activeOpacity={0.7}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: paper.key === ps.key ? COLOR : colors.text }}>
                    {ps.label}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.textMuted }}>{ps.w} × {ps.h} pt</Text>
                </View>
                {paper.key === ps.key && <Text style={{ color: COLOR, fontSize: 18 }}>✓</Text>}
              </TouchableOpacity>
            ))}
          </SectionCard>

          <View style={[s.tipBox, { borderLeftColor: COLOR }]}>
            <Text style={{ fontSize: 12, color: COLOR, opacity: 0.9 }}>
              💡 প্রিন্ট নির্দেশ: Duplex (Short Edge flip) প্রিন্ট করুন → অনুভূমিকভাবে কাটুন → নিচের স্তুপ উপরেরটার ভেতরে রাখুন → মাঝখান থেকে ভাঁজ করুন
            </Text>
          </View>

          {file && (
            <TouchableOpacity style={[s.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
              <Text style={s.actionBtnText}>4-Up Booklet তৈরি করুন</Text>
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
  ruleBox: {
    backgroundColor: COLOR + '08', borderRadius: 10, padding: 12, borderLeftWidth: 3,
  },
  gridCell: {
    flex: 1, borderWidth: 1, borderRadius: 6, padding: 8, alignItems: 'center',
    backgroundColor: colors.chip,
  },
  infoBox: {
    backgroundColor: COLOR + '10', borderRadius: 8, padding: 10,
    borderLeftWidth: 3, marginTop: 12,
  },
  paperRow: {
    flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 10,
    borderWidth: 1.5, marginBottom: 8,
  },
  tipBox: {
    borderRadius: 10, padding: 12, borderLeftWidth: 3,
    backgroundColor: COLOR + '10', marginBottom: 12,
  },
  actionBtn: { padding: 16, borderRadius: 12, alignItems: 'center', marginTop: 8, marginBottom: 20 },
  actionBtnText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
});
