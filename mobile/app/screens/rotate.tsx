import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, TextInput, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { PDFDocument, degrees, EncryptedPDFError } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, ChipButton,
  saveAndShare, saveToCache, S, usePreloadedFile,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import PdfThumbnail from '@/components/PdfThumbnail';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#0891B2';

const ANGLES = [
  { label: '↻ 90° ডানে', value: 90 },
  { label: '⟳ 180°', value: 180 },
  { label: '↺ 270° বামে', value: 270 },
];

const PAGE_MODES = [
  { label: 'সব পেজ', value: 'all' },
  { label: 'জোড় পেজ', value: 'even' },
  { label: 'বিজোড়', value: 'odd' },
  { label: '🎯 প্রতিটি আলাদা', value: 'custom' },
  { label: '👁 Tap ঘোরান', value: 'visual' },
];

interface CustomEntry { id: string; pageRange: string; angle: number }

const parsePageRange = (rangeStr: string, total: number): Set<number> => {
  const result = new Set<number>();
  rangeStr.split(',').forEach(part => {
    const trimmed = part.trim();
    if (trimmed.includes('-')) {
      const [s, e] = trimmed.split('-').map(n => parseInt(n.trim(), 10));
      if (!isNaN(s) && !isNaN(e)) {
        for (let i = Math.max(1, s); i <= Math.min(total, e); i++) result.add(i);
      }
    } else {
      const n = parseInt(trimmed, 10);
      if (!isNaN(n) && n >= 1 && n <= total) result.add(n);
    }
  });
  return result;
};

function rotationLabel(deg: number): string {
  if (deg === 0) return '';
  if (deg === 90) return '+90°';
  if (deg === 180) return '+180°';
  if (deg === 270) return '+270°';
  return `+${deg}°`;
}

export default function RotateScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const { colors } = useTheme();
  const countPages = usePdfjsPageCount();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [pdfB64, setPdfB64] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [visualRotations, setVisualRotations] = useState<number[]>([]);
  const [angle, setAngle] = useState(90);
  const [pageMode, setPageMode] = useState('all');
  const [customEntries, setCustomEntries] = useState<CustomEntry[]>([{ id: '1', pageRange: '', angle: 90 }]);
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

  const loadPdfFile = async (uri: string, name: string) => {
    setFile({ name, uri });
    setPhase('idle');
    try {
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(name);
      const n = await countPages(bytes, password);
      setPdfB64(bytes);
      setPageCount(n);
      setVisualRotations(Array(n).fill(0));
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
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const n = await countPages(bytes, pwd);
      setPassword(name, pwd);
      setPdfB64(bytes);
      setPageCount(n);
      setVisualRotations(Array(n).fill(0));
      setFile({ name, uri });
      setShowPasswordModal(false);
      setPasswordError('');
      pendingUri.current = null;
      pendingName.current = null;
    } catch {
      setPasswordError('ভুল পাসওয়ার্ড। আবার চেষ্টা করুন।');
    }
  };

  const tapRotate = (i: number) => {
    setVisualRotations(prev => {
      const arr = [...prev];
      arr[i] = (arr[i] + 90) % 360;
      return arr;
    });
  };

  const resetAllRotations = () => setVisualRotations(Array(pageCount).fill(0));

  const addEntry = () => {
    setCustomEntries(prev => [...prev, { id: Date.now().toString(), pageRange: '', angle: 90 }]);
  };
  const removeEntry = (id: string) => {
    setCustomEntries(prev => prev.filter(e => e.id !== id));
  };
  const updateEntry = (id: string, field: 'pageRange' | 'angle', value: string | number) => {
    setCustomEntries(prev => prev.map(e => e.id === id ? { ...e, [field]: value } : e));
  };

  const process = async () => {
    if (!file) return;
    setPhase('processing'); setProgress(5); setStatus('PDF লোড হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const bytes = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(file.name);
      const doc = await PDFDocument.load(bytes, (password ? { password } : {}) as any);
      const pages = doc.getPages();
      const total = pages.length;
      setProgress(15); setStatus(`${total} পেজ পাওয়া গেছে`);

      if (pageMode === 'visual') {
        for (let i = 0; i < total; i++) {
          const addDeg = visualRotations[i] ?? 0;
          if (addDeg > 0) {
            const cur = pages[i].getRotation().angle;
            pages[i].setRotation(degrees((cur + addDeg) % 360));
          }
          setProgress(15 + Math.round(((i + 1) / total) * 75));
          setStatus(`পেজ ${i + 1}/${total} প্রসেস হচ্ছে`);
          if (i % 3 === 0) await new Promise(r => setTimeout(r, 0));
        }
      } else if (pageMode === 'custom') {
        const rotationMap = new Map<number, number>();
        for (const entry of customEntries) {
          if (!entry.pageRange.trim()) continue;
          const pageSet = parsePageRange(entry.pageRange, total);
          pageSet.forEach(pageNum => rotationMap.set(pageNum, entry.angle));
        }
        for (let i = 0; i < total; i++) {
          const pageNum = i + 1;
          if (rotationMap.has(pageNum)) {
            const cur = pages[i].getRotation().angle;
            pages[i].setRotation(degrees((cur + rotationMap.get(pageNum)!) % 360));
          }
          setProgress(15 + Math.round(((i + 1) / total) * 75));
          setStatus(`পেজ ${pageNum}/${total} প্রসেস হচ্ছে`);
          if (i % 3 === 0) await new Promise(r => setTimeout(r, 0));
        }
      } else {
        for (let i = 0; i < total; i++) {
          const ok = pageMode === 'all'
            || (pageMode === 'even' && (i + 1) % 2 === 0)
            || (pageMode === 'odd' && (i + 1) % 2 === 1);
          if (ok) { const cur = pages[i].getRotation().angle; pages[i].setRotation(degrees((cur + angle) % 360)); }
          setProgress(15 + Math.round(((i + 1) / total) * 75));
          setStatus(`পেজ ${i + 1}/${total} ঘোরানো হচ্ছে`);
          await new Promise(r => setTimeout(r, 0));
        }
      }

      setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const out = await doc.saveAsBase64();
      const name = `rotated_${file.name}`;
      setOutB64(out); setOutName(name); setProgress(100); setPhase('result');
    } catch (e: any) { setError(e.message || 'Rotate করতে সমস্যা হয়েছে'); setPhase('error'); }
  };

  const handleEditMore = async () => {
    try {
      const path = await saveToCache(outB64, outName);
      setContinueFile({ name: outName, uri: path });
      router.push('/');
    } catch (e: any) { Alert.alert('ত্রুটি', e.message); }
  };

  const startOver = () => {
    setFile(null); setPdfB64(null); setPageCount(0); setVisualRotations([]);
    setPhase('idle'); setProgress(0); setStatus(''); setError('');
  };

  const rotatedCount = visualRotations.filter(r => r > 0).length;

  return (
    <ScrollView style={S.container} contentContainerStyle={S.content}>
      <PasswordModal
        visible={showPasswordModal}
        fileName={pendingName.current || file?.name || ''}
        onSubmit={handlePasswordSubmit}
        onCancel={() => { setShowPasswordModal(false); setPasswordError(''); }}
        error={passwordError}
      />

      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="পেজ ঘোরানো হচ্ছে..." accentColor={COLOR} />}
      {phase === 'result' && (
        <ResultView
          title="Rotate সম্পন্ন!"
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
          <Text style={S.desc}>PDF পেজ নির্বাচিত কোণে ঘোরান — প্রতিটি পেজ আলাদাভাবেও করা যাবে</Text>
          <FilePicker onPick={pickFile} color={COLOR} fileName={file?.name} />
          {file && (
            <>
              <SectionCard>
                <Text style={S.label}>কোন পেজ?</Text>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {PAGE_MODES.map(m => (
                    <ChipButton key={m.value} label={m.label} active={pageMode === m.value} color={COLOR} onPress={() => setPageMode(m.value)} />
                  ))}
                </View>
              </SectionCard>

              {pageMode === 'visual' ? (
                <SectionCard>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <View>
                      <Text style={S.label}>পেজ thumbnail</Text>
                      <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>ট্যাপ করুন → ৯০° করে ঘোরাবে</Text>
                    </View>
                    {rotatedCount > 0 && (
                      <TouchableOpacity onPress={resetAllRotations}
                        style={{ backgroundColor: '#F0FDF4', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: COLOR + '40' }}>
                        <Text style={{ color: COLOR, fontSize: 12, fontWeight: '700' }}>↺ রিসেট</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {pdfB64 ? (
                    <>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-start' }}>
                        {Array.from({ length: pageCount }, (_, i) => {
                          const rot = visualRotations[i] ?? 0;
                          return (
                            <TouchableOpacity key={i} onPress={() => tapRotate(i)} activeOpacity={0.8}>
                              <View style={{ position: 'relative' }}>
                                <PdfThumbnail
                                  pdfBase64={pdfB64}
                                  pageNum={i + 1}
                                  width={96}
                                  height={126}
                                  selected={rot > 0}
                                  accentColor={COLOR}
                                  showPageNum={true}
                                  label={`পেজ ${i + 1}`}
                                />
                                {rot > 0 && (
                                  <View style={rtStyles.rotBadge}>
                                    <Text style={rtStyles.rotBadgeText}>{rotationLabel(rot)}</Text>
                                  </View>
                                )}
                                <View style={rtStyles.tapHint}>
                                  <Text style={{ color: COLOR, fontSize: 14 }}>↻</Text>
                                </View>
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      {rotatedCount > 0 && (
                        <Text style={{ fontSize: 12, color: COLOR, fontWeight: '700', marginTop: 10, textAlign: 'center' }}>
                          {rotatedCount}টি পেজে rotation সেট হয়েছে
                        </Text>
                      )}
                      {rotatedCount === 0 && (
                        <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 10, textAlign: 'center' }}>
                          কোনো পেজে ট্যাপ করুন — প্রতিটি ট্যাপে ৯০° যোগ হবে
                        </Text>
                      )}
                    </>
                  ) : (
                    <Text style={{ color: '#94A3B8', fontSize: 13 }}>PDF লোড হচ্ছে...</Text>
                  )}
                </SectionCard>
              ) : pageMode !== 'custom' ? (
                <SectionCard>
                  <Text style={S.label}>কত ডিগ্রি?</Text>
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {ANGLES.map(a => <ChipButton key={a.value} label={a.label} active={angle === a.value} color={COLOR} onPress={() => setAngle(a.value)} />)}
                  </View>
                </SectionCard>
              ) : (
                <SectionCard>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                    <Text style={S.label}>প্রতিটি পেজের Rotation</Text>
                    <TouchableOpacity onPress={addEntry}
                      style={{ backgroundColor: COLOR + '20', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: COLOR + '60' }}>
                      <Text style={{ color: COLOR, fontSize: 12, fontWeight: '700' }}>+ যোগ করুন</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={{ fontSize: 11, color: '#94A3B8', marginBottom: 8 }}>পেজ নম্বর বা রেঞ্জ দিন — যেমন: 1, 3-5, 7</Text>
                  {customEntries.map((entry, idx) => (
                    <View key={entry.id} style={{ backgroundColor: colors.bg, borderRadius: 10, padding: 10, marginBottom: 8, borderWidth: 1, borderColor: colors.cardBorder }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                        <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: COLOR, alignItems: 'center', justifyContent: 'center', marginRight: 8 }}>
                          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>{idx + 1}</Text>
                        </View>
                        <TextInput
                          style={{ flex: 1, borderWidth: 1.5, borderColor: colors.inputBorder, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, fontSize: 14, color: colors.text, backgroundColor: colors.input }}
                          value={entry.pageRange}
                          onChangeText={(v: string) => updateEntry(entry.id, 'pageRange', v)}
                          placeholder="যেমন: 1-3, 5, 7-9"
                          placeholderTextColor={colors.textMuted}
                        />
                        {customEntries.length > 1 && (
                          <TouchableOpacity onPress={() => removeEntry(entry.id)}
                            style={{ marginLeft: 8, width: 28, height: 28, borderRadius: 14, backgroundColor: '#FEE2E2', alignItems: 'center', justifyContent: 'center' }}>
                            <Text style={{ color: '#EF4444', fontSize: 14, fontWeight: '700' }}>×</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        {ANGLES.map(a => (
                          <TouchableOpacity key={a.value} onPress={() => updateEntry(entry.id, 'angle', a.value)}
                            style={{ flex: 1, padding: 6, borderRadius: 8, borderWidth: 1.5, borderColor: entry.angle === a.value ? COLOR : colors.cardBorder, backgroundColor: entry.angle === a.value ? COLOR + '14' : colors.bg, alignItems: 'center' }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: entry.angle === a.value ? COLOR : colors.textSub }}>{a.label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  ))}
                </SectionCard>
              )}

              <TouchableOpacity
                style={[S.actionBtn, { backgroundColor: COLOR, opacity: pageMode === 'visual' && rotatedCount === 0 ? 0.5 : 1 }]}
                onPress={process}
                disabled={pageMode === 'visual' && rotatedCount === 0}
              >
                <Text style={S.actionBtnText}>
                  {pageMode === 'visual'
                    ? (rotatedCount > 0 ? `${rotatedCount} পেজ Rotate করে Save করুন` : 'পেজ বাছুন (ট্যাপ করুন)')
                    : 'Rotate ও Save করুন'}
                </Text>
              </TouchableOpacity>
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

const rtStyles = StyleSheet.create({
  rotBadge: { position: 'absolute', top: 4, left: 4, backgroundColor: '#0891B2', borderRadius: 6, paddingHorizontal: 5, paddingVertical: 2 },
  rotBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  tapHint: { position: 'absolute', bottom: 26, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: '#0891B222', alignItems: 'center', justifyContent: 'center' },
});
