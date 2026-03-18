import { router } from 'expo-router';
import React, { useState, useRef } from 'react';
import { View, Text, TouchableOpacity, ScrollView, TextInput, Alert } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { PDFDocument, EncryptedPDFError } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, ChipButton, saveAndShare, saveToCache, S, usePreloadedFile,
} from '@/components/ToolShell';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#9333EA';

const RATIO_PRESETS = [
  { label: '1/4', value: 0.25 },
  { label: '1/3', value: 0.333 },
  { label: '1/2', value: 0.5 },
  { label: '2/3', value: 0.667 },
  { label: '3/4', value: 0.75 },
];

interface PageOverride { id: string; pageNum: string; ratio: number; axis: 'vertical' | 'horizontal' }

export default function SplitByLineScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const countPages = usePdfjsPageCount();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [pageCount, setPageCount] = useState(0);

  const [mainTab, setMainTab] = useState<'range' | 'visual'>('range');

  const [ranges, setRanges] = useState('');
  const [splitMode, setSplitMode] = useState<'ranges' | 'every'>('ranges');
  const [everyN, setEveryN] = useState('1');

  const [globalRatio, setGlobalRatio] = useState(0.5);
  const [globalAxis, setGlobalAxis] = useState<'vertical' | 'horizontal'>('vertical');
  const [pageOverrides, setPageOverrides] = useState<PageOverride[]>([]);
  const [showAddOverride, setShowAddOverride] = useState(false);
  const [newOverridePage, setNewOverridePage] = useState('');
  const [newOverrideRatio, setNewOverrideRatio] = useState(0.5);
  const [newOverrideAxis, setNewOverrideAxis] = useState<'vertical' | 'horizontal'>('vertical');

  const [phase, setPhase] = useState<'idle' | 'processing' | 'result' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [outB64, setOutB64] = useState('');
  const [outName, setOutName] = useState('');
  const [partsCount, setPartsCount] = useState(0);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const pendingUri = useRef<string | null>(null);
  const pendingName = useRef<string | null>(null);

  const loadFile = async (uri: string, name: string) => {
    setFile({ name, uri });
    try {
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(name);
      const n = await countPages(bytes, password);
      setPageCount(n); setRanges(`1-${Math.ceil(n / 2)}, ${Math.ceil(n / 2) + 1}-${n}`); setPhase('idle');
    } catch (e: any) {
      const emsg = (e?.message || '').toLowerCase();
      if (emsg.includes('password') || emsg.includes('encrypt')) {
        pendingUri.current = uri;
        pendingName.current = name;
        setPasswordError('');
        setShowPasswordModal(true);
      } else {
        Alert.alert('ত্রুটি', 'PDF লোড করতে সমস্যা হয়েছে');
      }
    }
  };

  usePreloadedFile(loadFile);

  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (r.canceled) return;
    const a = r.assets[0];
    await loadFile(a.uri, a.name);
  };

  const handlePasswordSubmit = async (pwd: string) => {
    const uri = pendingUri.current;
    const name = pendingName.current;
    if (!uri || !name) return;
    try {
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const n = await countPages(bytes, pwd);
      setPassword(name, pwd);
      setFile({ name, uri });
      setPageCount(n); setRanges(`1-${Math.ceil(n / 2)}, ${Math.ceil(n / 2) + 1}-${n}`); setPhase('idle');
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

  const parseRanges = (rangeStr: string, total: number): number[][] => {
    return rangeStr.split(',').map(r => {
      const parts = r.trim().split('-');
      const s = Math.max(1, parseInt(parts[0] || '1')) - 1;
      const e = Math.min(total, parseInt(parts[1] || parts[0] || '1')) - 1;
      return s <= e ? Array.from({ length: e - s + 1 }, (_, i) => s + i) : [];
    }).filter(arr => arr.length > 0);
  };

  const buildEveryNRanges = (total: number, n: number): number[][] => {
    const result: number[][] = [];
    for (let i = 0; i < total; i += n) {
      const end = Math.min(i + n - 1, total - 1);
      result.push(Array.from({ length: end - i + 1 }, (_, j) => i + j));
    }
    return result;
  };

  const addOverride = () => {
    const pageNum = parseInt(newOverridePage, 10);
    if (isNaN(pageNum) || pageNum < 1 || pageNum > pageCount) {
      Alert.alert('ত্রুটি', `পেজ নম্বর ১ থেকে ${pageCount} এর মধ্যে হতে হবে`);
      return;
    }
    const id = Date.now().toString();
    setPageOverrides(prev => [...prev, { id, pageNum: newOverridePage, ratio: newOverrideRatio, axis: newOverrideAxis }]);
    setNewOverridePage('');
    setShowAddOverride(false);
  };

  const processRangeSplit = async () => {
    if (!file) return;
    setPhase('processing'); setProgress(5); setStatus('PDF লোড হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const bytes = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(file.name);
      const src = await PDFDocument.load(bytes, (password ? { password } : {}) as any);

      const allRanges = splitMode === 'ranges'
        ? parseRanges(ranges, pageCount)
        : buildEveryNRanges(pageCount, Math.max(1, parseInt(everyN) || 1));

      if (allRanges.length === 0) { setError('কোনো বৈধ পেজ রেঞ্জ পাওয়া যায়নি'); setPhase('error'); return; }

      setProgress(15); setStatus(`${allRanges.length}টি ভাগে Split হচ্ছে...`);
      await new Promise(r => setTimeout(r, 0));
      setPartsCount(allRanges.length);

      const firstPart = await PDFDocument.create();
      const firstCopied = await firstPart.copyPages(src, allRanges[0]);
      firstCopied.forEach((p: any) => firstPart.addPage(p));

      for (let i = 1; i < allRanges.length; i++) {
        setProgress(15 + Math.round((i / allRanges.length) * 70));
        setStatus(`ভাগ ${i + 1}/${allRanges.length} তৈরি হচ্ছে...`);
        await new Promise(r => setTimeout(r, 0));
        const part = await PDFDocument.create();
        const copied = await part.copyPages(src, allRanges[i]);
        copied.forEach((p: any) => part.addPage(p));
        const partB64 = await part.saveAsBase64();
        const dir = FileSystem.documentDirectory;
        if (!dir) throw new Error('Storage unavailable');
        await FileSystem.writeAsStringAsync(dir + `part_${i + 1}_${file.name}`, partB64, { encoding: FileSystem.EncodingType.Base64 });
      }

      setProgress(90); setStatus('প্রথম ভাগ সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const firstB64 = await firstPart.saveAsBase64();
      const name = `part_1_${file.name}`;
      setOutB64(firstB64); setOutName(name);
      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || 'Split করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const processVisualSplit = async () => {
    if (!file) return;
    setPhase('processing'); setProgress(5); setStatus('PDF লোড হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const bytes = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(file.name);
      const src = await PDFDocument.load(bytes, (password ? { password } : {}) as any);
      const out = await PDFDocument.create();
      const n = src.getPageCount();

      const overrideMap = new Map<number, { ratio: number; axis: 'vertical' | 'horizontal' }>();
      pageOverrides.forEach(ov => {
        const p = parseInt(ov.pageNum, 10);
        if (!isNaN(p)) overrideMap.set(p - 1, { ratio: ov.ratio, axis: ov.axis });
      });

      setProgress(15); setStatus(`${n} পেজ ভিজ্যুয়ালি বিভাজন হচ্ছে...`);
      await new Promise(r => setTimeout(r, 0));

      for (let i = 0; i < n; i++) {
        const settings = overrideMap.has(i) ? overrideMap.get(i)! : { ratio: globalRatio, axis: globalAxis };
        const { ratio, axis } = settings;

        const [pageA, pageB] = await out.copyPages(src, [i, i]);
        const { width, height } = pageA.getSize();

        if (axis === 'vertical') {
          const splitX = width * ratio;
          pageA.setCropBox(0, 0, splitX, height);
          pageB.setCropBox(splitX, 0, width - splitX, height);
        } else {
          const splitY = height * (1 - ratio);
          pageA.setCropBox(0, splitY, width, height - splitY);
          pageB.setCropBox(0, 0, width, splitY);
        }

        out.addPage(pageA);
        out.addPage(pageB);

        setProgress(15 + Math.round(((i + 1) / n) * 75));
        setStatus(`পেজ ${i + 1}/${n} বিভাজন হচ্ছে${overrideMap.has(i) ? ' (কাস্টম)' : ''}`);
        if (i % 3 === 0) await new Promise(r => setTimeout(r, 0));
      }

      setProgress(92); setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outB = await out.saveAsBase64();
      const name = `splitline_${file.name}`;
      setOutB64(outB); setOutName(name);
      setPartsCount(n * 2);
      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || 'Visual Split করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const process = () => mainTab === 'range' ? processRangeSplit() : processVisualSplit();
  const startOver = () => { setFile(null); setPageCount(0); setPhase('idle'); setProgress(0); setStatus(''); setError(''); setPageOverrides([]); };

  const subtitle = mainTab === 'visual'
    ? `${partsCount}টি পেজ তৈরি হয়েছে (প্রতিটি পেজ ২ ভাগে)`
    : (partsCount > 1 ? `${partsCount}টি ভাগ — প্রথম ভাগ শেয়ার করুন` : '১টি ভাগ তৈরি হয়েছে');

  return (
    <ScrollView style={S.container} contentContainerStyle={S.content}>
      <PasswordModal
        visible={showPasswordModal}
        fileName={pendingName.current || file?.name || ''}
        onSubmit={handlePasswordSubmit}
        onCancel={() => { setShowPasswordModal(false); setPasswordError(''); }}
        error={passwordError}
      />
      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="PDF Split হচ্ছে..." accentColor={COLOR} />}
      {phase === 'result' && (
        <ResultView title="Split সম্পন্ন!" subtitle={subtitle} outputFileName={outName} onFileNameChange={setOutName}
          onShare={() => saveAndShare(outB64, outName).catch(e => Alert.alert('ত্রুটি', e.message))}
          onStartOver={startOver} onEditMore={handleEditMore} accentColor={COLOR} />
      )}
      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}
      {phase === 'idle' && (
        <>
          <Text style={S.desc}>PDF ভাগ করুন — রেঞ্জ বা ভিজ্যুয়াল লাইনে</Text>

          <View style={{ flexDirection: 'row', backgroundColor: '#F1F5F9', borderRadius: 10, padding: 4, marginBottom: 16 }}>
            <TouchableOpacity onPress={() => setMainTab('range')} style={{ flex: 1, paddingVertical: 8, borderRadius: 8, backgroundColor: mainTab === 'range' ? '#fff' : 'transparent', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: mainTab === 'range' ? COLOR : '#64748B' }}>📋 পেজ রেঞ্জে ভাগ</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMainTab('visual')} style={{ flex: 1, paddingVertical: 8, borderRadius: 8, backgroundColor: mainTab === 'visual' ? '#fff' : 'transparent', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: mainTab === 'visual' ? COLOR : '#64748B' }}>✂️ ভিজ্যুয়াল স্প্লিট</Text>
            </TouchableOpacity>
          </View>

          <FilePicker onPick={pickFile} color={COLOR} fileName={file ? `${file.name} (${pageCount} পেজ)` : undefined} />

          {pageCount > 0 && mainTab === 'range' && (
            <>
              <SectionCard>
                <Text style={S.label}>Split মোড</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  <ChipButton label="📋 রেঞ্জ দিয়ে" active={splitMode === 'ranges'} color={COLOR} onPress={() => setSplitMode('ranges')} />
                  <ChipButton label="🔢 প্রতি N পেজে" active={splitMode === 'every'} color={COLOR} onPress={() => setSplitMode('every')} />
                </View>
                {splitMode === 'ranges' ? (
                  <>
                    <Text style={{ fontSize: 12, color: '#64748B', marginBottom: 6 }}>পেজ রেঞ্জ দিন — মোট: {pageCount} পেজ</Text>
                    <Text style={{ fontSize: 11, color: '#94A3B8', marginBottom: 8 }}>উদাহরণ: 1-3, 4-6, 7-{pageCount}</Text>
                    <TextInput
                      style={{ borderWidth: 1.5, borderColor: '#CBD5E1', borderRadius: 8, padding: 12, fontSize: 15, color: '#1E293B', backgroundColor: '#fff' }}
                      value={ranges} onChangeText={setRanges}
                      placeholder="1-5, 6-10, 11-..." placeholderTextColor="#94A3B8"
                    />
                  </>
                ) : (
                  <>
                    <Text style={{ fontSize: 12, color: '#64748B', marginBottom: 8 }}>প্রতি কত পেজে একটি ভাগ করবেন?</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {['1', '2', '5', '10'].map(n => (
                        <ChipButton key={n} label={`${n} পেজ`} active={everyN === n} color={COLOR} onPress={() => setEveryN(n)} />
                      ))}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
                      <Text style={{ fontSize: 13, color: '#475569' }}>কাস্টম:</Text>
                      <TextInput
                        style={{ borderWidth: 1.5, borderColor: '#CBD5E1', borderRadius: 8, padding: 8, fontSize: 15, color: '#1E293B', backgroundColor: '#fff', width: 70, textAlign: 'center' }}
                        value={everyN} onChangeText={setEveryN} keyboardType="numeric" placeholder="N" placeholderTextColor="#94A3B8"
                      />
                      <Text style={{ fontSize: 13, color: '#475569' }}>পেজ প্রতি ভাগ</Text>
                    </View>
                    <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 6 }}>
                      → {Math.ceil(pageCount / (Math.max(1, parseInt(everyN) || 1)))}টি ভাগ তৈরি হবে
                    </Text>
                  </>
                )}
              </SectionCard>
              <TouchableOpacity style={[S.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
                <Text style={S.actionBtnText}>Split করুন</Text>
              </TouchableOpacity>
            </>
          )}

          {pageCount > 0 && mainTab === 'visual' && (
            <>
              <SectionCard>
                <Text style={S.label}>বিভাজন অক্ষ (সব পেজে প্রযোজ্য)</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  <TouchableOpacity onPress={() => setGlobalAxis('vertical')}
                    style={{ flex: 1, padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: globalAxis === 'vertical' ? COLOR : '#E2E8F0', backgroundColor: globalAxis === 'vertical' ? COLOR + '14' : '#F8FAFC', alignItems: 'center' }}>
                    <Text style={{ fontSize: 20 }}>⬜ | ⬜</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: globalAxis === 'vertical' ? COLOR : '#64748B', marginTop: 4 }}>Vertical (বাম/ডান)</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setGlobalAxis('horizontal')}
                    style={{ flex: 1, padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: globalAxis === 'horizontal' ? COLOR : '#E2E8F0', backgroundColor: globalAxis === 'horizontal' ? COLOR + '14' : '#F8FAFC', alignItems: 'center' }}>
                    <Text style={{ fontSize: 20 }}>⬛</Text>
                    <Text style={{ fontSize: 8, color: COLOR }}>———</Text>
                    <Text style={{ fontSize: 20 }}>⬛</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: globalAxis === 'horizontal' ? COLOR : '#64748B', marginTop: 4 }}>Horizontal (উপর/নিচ)</Text>
                  </TouchableOpacity>
                </View>
                <Text style={S.label}>বিভাজন অবস্থান (Ratio)</Text>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {RATIO_PRESETS.map(p => (
                    <ChipButton key={p.label} label={`${p.label} (${Math.round(p.value * 100)}%)`}
                      active={Math.abs(globalRatio - p.value) < 0.01} color={COLOR} onPress={() => setGlobalRatio(p.value)} />
                  ))}
                </View>
                <Text style={{ fontSize: 11, color: '#64748B', marginTop: 8 }}>
                  বিভাজন রেখা: {Math.round(globalRatio * 100)}% — প্রথম অংশ {Math.round(globalRatio * 100)}%, দ্বিতীয় {Math.round((1 - globalRatio) * 100)}%
                </Text>
              </SectionCard>

              <SectionCard>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                  <View>
                    <Text style={S.label}>পেজ-ভিত্তিক ওভাররাইড</Text>
                    <Text style={{ fontSize: 11, color: '#94A3B8' }}>নির্দিষ্ট পেজে আলাদা সেটিং</Text>
                  </View>
                  <TouchableOpacity onPress={() => setShowAddOverride(!showAddOverride)}
                    style={{ backgroundColor: COLOR + '20', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: COLOR + '60' }}>
                    <Text style={{ color: COLOR, fontSize: 12, fontWeight: '700' }}>{showAddOverride ? '✕ বাতিল' : '+ যোগ করুন'}</Text>
                  </TouchableOpacity>
                </View>

                {showAddOverride && (
                  <View style={{ backgroundColor: '#F8F0FF', borderRadius: 10, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: COLOR + '30' }}>
                    <Text style={{ fontSize: 12, color: '#64748B', marginBottom: 6 }}>পেজ নম্বর (১–{pageCount})</Text>
                    <TextInput
                      style={{ borderWidth: 1.5, borderColor: '#CBD5E1', borderRadius: 8, padding: 8, fontSize: 15, color: '#1E293B', backgroundColor: '#fff', marginBottom: 8, textAlign: 'center' }}
                      value={newOverridePage} onChangeText={setNewOverridePage}
                      keyboardType="numeric" placeholder="যেমন: 3" placeholderTextColor="#94A3B8"
                    />
                    <Text style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>অক্ষ</Text>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                      <ChipButton label="Vertical" active={newOverrideAxis === 'vertical'} color={COLOR} onPress={() => setNewOverrideAxis('vertical')} />
                      <ChipButton label="Horizontal" active={newOverrideAxis === 'horizontal'} color={COLOR} onPress={() => setNewOverrideAxis('horizontal')} />
                    </View>
                    <Text style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Ratio</Text>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                      {RATIO_PRESETS.map(p => (
                        <ChipButton key={p.label} label={p.label} active={Math.abs(newOverrideRatio - p.value) < 0.01} color={COLOR} onPress={() => setNewOverrideRatio(p.value)} />
                      ))}
                    </View>
                    <TouchableOpacity onPress={addOverride}
                      style={{ backgroundColor: COLOR, borderRadius: 8, padding: 10, alignItems: 'center' }}>
                      <Text style={{ color: '#fff', fontWeight: '700', fontSize: 14 }}>এই ওভাররাইড যোগ করুন</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {pageOverrides.length === 0 ? (
                  <Text style={{ fontSize: 12, color: '#CBD5E1', textAlign: 'center', paddingVertical: 8 }}>
                    কোনো ওভাররাইড নেই — সব পেজে Global সেটিং প্রযোজ্য
                  </Text>
                ) : (
                  pageOverrides.map(ov => (
                    <View key={ov.id} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#F8FAFC', borderRadius: 8, padding: 10, marginBottom: 6, borderWidth: 1, borderColor: '#E2E8F0' }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: '#334155' }}>পেজ {ov.pageNum}</Text>
                        <Text style={{ fontSize: 12, color: '#94A3B8' }}>{ov.axis === 'vertical' ? 'Vertical' : 'Horizontal'} • {Math.round(ov.ratio * 100)}%</Text>
                      </View>
                      <TouchableOpacity onPress={() => setPageOverrides(prev => prev.filter(o => o.id !== ov.id))}
                        style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#FEE2E2', alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ color: '#EF4444', fontSize: 14, fontWeight: '700' }}>×</Text>
                      </TouchableOpacity>
                    </View>
                  ))
                )}
              </SectionCard>

              <View style={{ backgroundColor: '#F5F0FF', borderRadius: 10, padding: 12, marginBottom: 12 }}>
                <Text style={{ fontSize: 12, color: '#7C3AED' }}>
                  💡 প্রতিটি পেজ ২টিতে পরিণত হবে — {pageCount} পেজ → {pageCount * 2} পেজ
                </Text>
              </View>

              <TouchableOpacity style={[S.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
                <Text style={S.actionBtnText}>ভিজ্যুয়াল Split করুন</Text>
              </TouchableOpacity>
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}
