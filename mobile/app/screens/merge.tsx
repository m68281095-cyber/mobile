import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Switch, Alert } from 'react-native';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { PDFDocument, BlendMode, rgb, EncryptedPDFError } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, SectionCard, saveFile, usePreloadedFile, fromUint8Array, readFileAsUint8Array, useToolStyles,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#7C3AED';
const ITEM_H = 80;

interface PdfFile {
  name: string;
  uri: string;
  size?: number;
  pageCount?: number;
  encrypted?: boolean;
}

function formatBytes(bytes?: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function MergeScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const countPages = usePdfjsPageCount();
  const ts = useToolStyles();
  const { colors } = useTheme();

  const [files, setFiles] = useState<PdfFile[]>([]);
  const [invertColors, setInvertColors] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'processing' | 'result' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [outB64, setOutB64] = useState('');
  const [outName, setOutName] = useState('merged.pdf');
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [scrollEnabled, setScrollEnabled] = useState(true);

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const pendingFile = useRef<PdfFile | null>(null);
  const pendingResolve = useRef<((pwd: string | null) => void) | null>(null);

  usePreloadedFile(async (uri, name) => {
    await loadSingleFile({ name, uri });
  });

  const loadPageCount = async (f: PdfFile): Promise<number> => {
    try {
      const b64 = await FileSystem.readAsStringAsync(f.uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(f.name);
      return await countPages(b64, password);
    } catch (e: any) {
      const emsg = (e?.message || '').toLowerCase();
      if (emsg.includes('password') || emsg.includes('encrypt')) return -1;
      return 0;
    }
  };

  const loadSingleFile = async (a: { name: string; uri: string; size?: number }) => {
    const fileInfo: PdfFile = { name: a.name, uri: a.uri, size: a.size };
    try {
      const b64 = await FileSystem.readAsStringAsync(a.uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(a.name);
      fileInfo.pageCount = await countPages(b64, password);
    } catch (e: any) {
      const emsg = (e?.message || '').toLowerCase();
      if (emsg.includes('password') || emsg.includes('encrypt')) {
        fileInfo.encrypted = true;
        fileInfo.pageCount = undefined;
      }
    }
    setFiles((prev: PdfFile[]) => [...prev, fileInfo]);
  };

  const pickFiles = async () => {
    const r = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf', multiple: true, copyToCacheDirectory: true,
    });
    if (r.canceled) return;
    for (const a of r.assets) {
      await loadSingleFile(a);
    }
  };

  const handlePasswordSubmit = async (pwd: string) => {
    const f = pendingFile.current;
    if (!f) return;
    try {
      const b64 = await FileSystem.readAsStringAsync(f.uri, { encoding: FileSystem.EncodingType.Base64 });
      await countPages(b64, pwd);
      setPassword(f.name, pwd);
      setFiles((prev: PdfFile[]) => prev.map((pf: PdfFile) =>
        pf.uri === f.uri ? { ...pf, encrypted: false, pageCount: undefined } : pf
      ));
      setShowPasswordModal(false);
      setPasswordError('');
      pendingFile.current = null;
      if (pendingResolve.current) { pendingResolve.current(pwd); pendingResolve.current = null; }
      const count = await loadPageCount({ ...f });
      setFiles((prev: PdfFile[]) => prev.map((pf: PdfFile) =>
        pf.uri === f.uri ? { ...pf, pageCount: count > 0 ? count : undefined } : pf
      ));
    } catch {
      setPasswordError('ভুল পাসওয়ার্ড। আবার চেষ্টা করুন।');
    }
  };

  const unlockFile = (f: PdfFile) => {
    pendingFile.current = f;
    setPasswordError('');
    setShowPasswordModal(true);
  };

  const move = (i: number, dir: -1 | 1) => {
    const arr = [...files]; const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]]; setFiles(arr);
  };

  const doReorder = (from: number, to: number) => {
    if (from === to) return;
    setFiles((prev: PdfFile[]) => {
      const arr = [...prev];
      const [item] = arr.splice(from, 1);
      arr.splice(to, 0, item);
      return arr;
    });
  };

  const sortAZ = () => setFiles((prev: PdfFile[]) => [...prev].sort((a, b) => a.name.localeCompare(b.name)));
  const sortZA = () => setFiles((prev: PdfFile[]) => [...prev].sort((a, b) => b.name.localeCompare(a.name)));
  const reverseOrder = () => setFiles((prev: PdfFile[]) => [...prev].reverse());

  const process = async () => {
    if (files.length < 2) { Alert.alert('ত্রুটি', 'কমপক্ষে ২টি PDF ফাইল যোগ করুন'); return; }
    setPhase('processing'); setProgress(5); setStatus('Merge শুরু হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r as any, 0));
      const merged = await PDFDocument.create();
      const mergeSpan = invertColors ? 78 : 88;
      for (let i = 0; i < files.length; i++) {
        setStatus(`ফাইল ${i + 1}/${files.length} লোড হচ্ছে: ${files[i].name}`);
        setProgress(5 + Math.round((i / files.length) * mergeSpan));
        await new Promise(r => setTimeout(r as any, 0));
        const bytes = await readFileAsUint8Array(files[i].uri);
        const password = getPassword(files[i].name);
        const doc = await PDFDocument.load(bytes, (password ? { password } : { ignoreEncryption: true }) as any);
        const pages = await merged.copyPages(doc, doc.getPageIndices());
        pages.forEach((p: any) => merged.addPage(p));
      }
      if (invertColors) {
        setProgress(83); setStatus('রং উল্টানো হচ্ছে...');
        await new Promise(r => setTimeout(r as any, 0));
        const allPages = merged.getPages();
        for (let i = 0; i < allPages.length; i++) {
          const { width, height } = allPages[i].getSize();
          allPages[i].drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 1, 1), blendMode: BlendMode.Difference });
          if (i % 5 === 0) { setProgress(83 + Math.round((i / allPages.length) * 9)); await new Promise(r => setTimeout(r as any, 0)); }
        }
      }
      setStatus('সেভ হচ্ছে...'); setProgress(93); await new Promise(r => setTimeout(r as any, 0));
      const outBytes = await merged.save();
      const out = fromUint8Array(outBytes);
      setOutB64(out);
      setOutName(invertColors ? 'merged_inverted.pdf' : 'merged.pdf');
      setProgress(100); setPhase('result');
    } catch (e: any) { setError(e.message || 'Merge করতে সমস্যা হয়েছে'); setPhase('error'); }
  };

  const handleEditMore = async () => {
    try {
      const path = await saveFile(outB64, outName);
      setContinueFile({ name: outName, uri: path });
      router.push('/');
    } catch (e: any) { Alert.alert('ত্রুটি', e.message); }
  };

  const startOver = () => { setFiles([]); setPhase('idle'); setProgress(0); setStatus(''); setError(''); };

  const totalPages = files.reduce((s: number, f: PdfFile) => s + (f.pageCount ?? 0), 0);

  return (
    <ScrollView style={ts.container} contentContainerStyle={ts.content} scrollEnabled={scrollEnabled}>
      <PasswordModal
        visible={showPasswordModal}
        fileName={pendingFile.current?.name || ''}
        onSubmit={handlePasswordSubmit}
        onCancel={() => { setShowPasswordModal(false); setPasswordError(''); }}
        error={passwordError}
      />

      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="PDF Merge হচ্ছে..." accentColor={COLOR} />}
      {phase === 'result' && (
        <ResultView
          title="Merge সম্পন্ন!"
          subtitle={`${files.length}টি ফাইল একত্রিত হয়েছে`}
          outputFileName={outName}
          onFileNameChange={setOutName}
          onShare={() => saveFile(outB64, outName).catch(e => Alert.alert('ত্রুটি', e.message))}
          onStartOver={startOver}
          onEditMore={handleEditMore}
          accentColor={COLOR}
        />
      )}
      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}
      {phase === 'idle' && (
        <>
          <Text style={ts.desc}>একাধিক PDF ফাইল একটিতে একত্র করুন</Text>
          <TouchableOpacity
            style={{ borderWidth: 2, borderColor: COLOR, borderStyle: 'dashed', borderRadius: 12, padding: 18, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8, backgroundColor: colors.card }}
            onPress={pickFiles} activeOpacity={0.7}
          >
            <Text style={{ fontSize: 20, color: COLOR }}>+</Text>
            <Text style={{ color: COLOR, fontSize: 15, fontWeight: '600' }}>PDF ফাইল যোগ করুন</Text>
          </TouchableOpacity>

          {files.length > 0 && (
            <SectionCard>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <View>
                  <Text style={ts.label}>{files.length}টি ফাইল</Text>
                  {totalPages > 0 && (
                    <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 1 }}>মোট {totalPages} পেজ</Text>
                  )}
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TouchableOpacity onPress={sortAZ}
                    style={{ backgroundColor: colors.accent + '18', borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4, borderWidth: 1, borderColor: colors.accent + '40' }}>
                    <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>A→Z</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={sortZA}
                    style={{ backgroundColor: colors.accent + '18', borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4, borderWidth: 1, borderColor: colors.accent + '40' }}>
                    <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '700' }}>Z→A</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={reverseOrder}
                    style={{ backgroundColor: colors.progressBg, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4 }}>
                    <Text style={{ color: colors.textSub, fontSize: 11, fontWeight: '700' }}>↕ উল্টান</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {draggingIdx !== null && (
                <View style={{ backgroundColor: colors.accent + '18', borderRadius: 8, padding: 8, marginBottom: 8, borderWidth: 1, borderColor: colors.accent + '40' }}>
                  <Text style={{ color: colors.accent, fontSize: 11, fontWeight: '600', textAlign: 'center' }}>
                    ⠿ টেনে নিন — ছেড়ে দিলে সরে যাবে
                  </Text>
                </View>
              )}

              {files.map((f: PdfFile, i: number) => {
                const isDragging = draggingIdx === i;
                const isHover = hoverIdx === i && draggingIdx !== null && draggingIdx !== i;
                const dragGesture = Gesture.Pan()
                  .activateAfterLongPress(500)
                  .onBegin(() => { setDraggingIdx(i); setHoverIdx(i); setScrollEnabled(false); })
                  .onUpdate((e: any) => {
                    const newIdx = Math.max(0, Math.min(files.length - 1, Math.round(i + e.translationY / ITEM_H)));
                    setHoverIdx(newIdx);
                  })
                  .onEnd((e: any) => {
                    const newIdx = Math.max(0, Math.min(files.length - 1, Math.round(i + e.translationY / ITEM_H)));
                    doReorder(i, newIdx);
                    setDraggingIdx(null); setHoverIdx(null); setScrollEnabled(true);
                  })
                  .onFinalize(() => { setDraggingIdx(null); setHoverIdx(null); setScrollEnabled(true); });

                return (
                  <View key={f.uri + '-' + i} style={{
                    flexDirection: 'row', alignItems: 'center',
                    backgroundColor: isDragging ? COLOR + '12' : isHover ? COLOR + '18' : colors.card,
                    borderRadius: 8, padding: 10, marginBottom: 6,
                    borderWidth: isHover ? 2 : 1,
                    borderColor: isDragging ? COLOR : isHover ? COLOR : colors.cardBorder,
                    elevation: isDragging ? 4 : 1,
                  }}>
                    <GestureDetector gesture={dragGesture}>
                      <View style={{ paddingHorizontal: 6, paddingVertical: 8, marginRight: 4 }}>
                        <Text style={{ fontSize: 18, color: isDragging ? COLOR : '#94A3B8', lineHeight: 22 }}>⠿</Text>
                      </View>
                    </GestureDetector>
                    <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: isDragging ? COLOR : COLOR + 'CC', alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                      <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{i + 1}</Text>
                    </View>
                    <View style={{ flex: 1, marginRight: 6 }}>
                      <Text style={{ fontSize: 13, color: colors.text, fontWeight: '600' }} numberOfLines={1}>{f.name}</Text>
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
                        {f.encrypted && (
                          <TouchableOpacity onPress={() => unlockFile(f)}
                            style={{ backgroundColor: colors.dangerBg, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, borderWidth: 1, borderColor: colors.danger + '40' }}>
                            <Text style={{ fontSize: 10, color: colors.danger, fontWeight: '700' }}>🔒 পাসওয়ার্ড দিন</Text>
                          </TouchableOpacity>
                        )}
                        {f.pageCount !== undefined && !f.encrypted && (
                          <Text style={{ fontSize: 11, color: COLOR }}>{f.pageCount} পেজ</Text>
                        )}
                        {f.size !== undefined && (
                          <Text style={{ fontSize: 11, color: colors.textMuted }}>{formatBytes(f.size)}</Text>
                        )}
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      <TouchableOpacity onPress={() => move(i, -1)} disabled={i === 0}
                        style={{ padding: 6, backgroundColor: i === 0 ? '#F1F5F9' : '#EDE9FE', borderRadius: 6 }}>
                        <Text style={{ color: i === 0 ? '#CBD5E1' : COLOR, fontSize: 14 }}>↑</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => move(i, 1)} disabled={i === files.length - 1}
                        style={{ padding: 6, backgroundColor: i === files.length - 1 ? '#F1F5F9' : '#EDE9FE', borderRadius: 6 }}>
                        <Text style={{ color: i === files.length - 1 ? '#CBD5E1' : COLOR, fontSize: 14 }}>↓</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setFiles((prev: PdfFile[]) => prev.filter((_: PdfFile, fi: number) => fi !== i))}
                        style={{ padding: 6, backgroundColor: colors.dangerBg, borderRadius: 6 }}>
                        <Text style={{ color: colors.danger, fontSize: 14 }}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}

              {files.length > 1 && (
                <Text style={{ fontSize: 11, color: colors.textMuted, textAlign: 'center', marginTop: 4 }}>
                  ⠿ আইকন ধরে টানুন বা ↑↓ বাটন দিয়ে ক্রম বদলান
                </Text>
              )}
            </SectionCard>
          )}

          <SectionCard>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={[ts.label, { marginBottom: 2 }]}>Merge শেষে রং উল্টানো</Text>
                <Text style={{ fontSize: 12, color: colors.textMuted }}>সব পেজের রং ইনভার্ট করবে (Difference blend)</Text>
              </View>
              <Switch
                value={invertColors}
                onValueChange={setInvertColors}
                trackColor={{ false: '#CBD5E1', true: COLOR + '80' }}
                thumbColor={invertColors ? COLOR : '#94A3B8'}
              />
            </View>
          </SectionCard>

          {files.length >= 2 && (
            <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
              <Text style={ts.actionBtnText}>Merge করুন ({files.length}টি ফাইল{invertColors ? ' + Invert' : ''})</Text>
            </TouchableOpacity>
          )}
        </>
      )}
    </ScrollView>
  );
}

