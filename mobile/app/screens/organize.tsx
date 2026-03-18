import { router } from 'expo-router';
import React, { useState, useRef } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, TextInput, StyleSheet } from 'react-native';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { PDFDocument, EncryptedPDFError } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, saveAndShare, saveToCache, useToolStyles, usePreloadedFile,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import PdfThumbnail from '@/components/PdfThumbnail';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#DC2626';
const ITEM_H = 86;

export default function OrganizeScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const countPages = usePdfjsPageCount();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [pdfB64, setPdfB64] = useState<string | null>(null);
  const [order, setOrder] = useState<number[]>([]);
  const [pageCount, setPageCount] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'processing' | 'result' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [outB64, setOutB64] = useState('');
  const [outName, setOutName] = useState('');
  const [posInputs, setPosInputs] = useState<string[]>([]);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const pendingUri = useRef<string | null>(null);
  const pendingName = useRef<string | null>(null);
  const ts = useToolStyles();
  const { colors } = useTheme();

  const loadFile = async (uri: string, name: string) => {
    setFile({ name, uri });
    try {
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(name);
      const n = await countPages(bytes, password);
      const arr = Array.from({ length: n }, (_, i) => i);
      setPdfB64(bytes);
      setPageCount(n); setOrder(arr); setPosInputs(arr.map((_, i) => String(i + 1))); setPhase('idle');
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
      const arr = Array.from({ length: n }, (_, i) => i);
      setPassword(name, pwd);
      setPdfB64(bytes);
      setFile({ name, uri });
      setPageCount(n); setOrder(arr); setPosInputs(arr.map((_, i) => String(i + 1))); setPhase('idle');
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

  const move = (i: number, dir: -1 | 1) => {
    const arr = [...order]; const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    setOrder(arr);
    setPosInputs(arr.map((_, idx) => String(idx + 1)));
  };

  const doReorder = (from: number, to: number) => {
    if (from === to) return;
    setOrder(prev => {
      const arr = [...prev];
      const [item] = arr.splice(from, 1);
      arr.splice(to, 0, item);
      setPosInputs(arr.map((_, idx) => String(idx + 1)));
      return arr;
    });
  };

  const moveToPosition = (i: number, newPosStr: string) => {
    const newPos = parseInt(newPosStr, 10) - 1;
    if (isNaN(newPos) || newPos < 0 || newPos >= order.length || newPos === i) return;
    const arr = [...order];
    const [moved] = arr.splice(i, 1);
    arr.splice(newPos, 0, moved);
    setOrder(arr);
    setPosInputs(arr.map((_, idx) => String(idx + 1)));
  };

  const reverse = () => {
    const arr = [...order].reverse();
    setOrder(arr);
    setPosInputs(arr.map((_, i) => String(i + 1)));
  };

  const sortAsc = () => {
    const arr = Array.from({ length: pageCount }, (_, i) => i);
    setOrder(arr);
    setPosInputs(arr.map((_, i) => String(i + 1)));
  };

  const process = async () => {
    if (!file) return;
    setPhase('processing'); setProgress(5); setStatus('PDF লোড হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const bytes = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(file.name);
      const src = await PDFDocument.load(bytes, (password ? { password } : {}) as any);
      const out = await PDFDocument.create();
      setProgress(20); setStatus(`${pageCount} পেজ নতুন ক্রমে সাজানো হচ্ছে...`);
      await new Promise(r => setTimeout(r, 0));
      const copied = await out.copyPages(src, order);
      copied.forEach((p: any) => { out.addPage(p); });
      setProgress(85); setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outBytes = await out.saveAsBase64();
      const name = `organized_${file.name}`;
      setOutB64(outBytes); setOutName(name);
      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || 'Organize করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const startOver = () => {
    setFile(null); setPdfB64(null); setOrder([]); setPosInputs([]);
    setPageCount(0); setPhase('idle'); setProgress(0); setStatus(''); setError('');
  };

  return (
    <ScrollView style={ts.container} contentContainerStyle={ts.content} scrollEnabled={scrollEnabled}>
      <PasswordModal
        visible={showPasswordModal}
        fileName={pendingName.current || file?.name || ''}
        onSubmit={handlePasswordSubmit}
        onCancel={() => { setShowPasswordModal(false); setPasswordError(''); }}
        error={passwordError}
      />
      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="পেজ সাজানো হচ্ছে..." accentColor={COLOR} />}
      {phase === 'result' && (
        <ResultView title="পেজ পুনর্বিন্যাস সম্পন্ন!" outputFileName={outName} onFileNameChange={setOutName}
          onShare={() => saveAndShare(outB64, outName).catch(e => Alert.alert('ত্রুটি', e.message))}
          onStartOver={startOver} onEditMore={handleEditMore} accentColor={COLOR} />
      )}
      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}
      {phase === 'idle' && (
        <>
          <Text style={ts.desc}>পেজের ক্রম পরিবর্তন করুন — ⠿ ধরে টানুন বা পজিশন নম্বর দিন</Text>
          <FilePicker onPick={pickFile} color={COLOR} fileName={file?.name} />
          {order.length > 0 && (
            <>
              <SectionCard>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <Text style={ts.label}>{pageCount} পেজ</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity onPress={reverse} style={{ backgroundColor: colors.dangerBg, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
                      <Text style={{ color: COLOR, fontSize: 12, fontWeight: '700' }}>↕ উল্টান</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={sortAsc} style={{ backgroundColor: colors.sectionHeader, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
                      <Text style={{ color: colors.textSub, fontSize: 12, fontWeight: '700' }}>↺ রিসেট</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {draggingIdx !== null && (
                  <View style={{ backgroundColor: COLOR + '10', borderRadius: 8, padding: 8, marginBottom: 8, borderWidth: 1, borderColor: COLOR + '30' }}>
                    <Text style={{ color: COLOR, fontSize: 11, fontWeight: '600', textAlign: 'center' }}>
                      ⠿ টেনে নিন — ছেড়ে দিলে সরে যাবে
                    </Text>
                  </View>
                )}

                {order.map((pageIdx, i) => {
                  const isDragging = draggingIdx === i;
                  const isHover = hoverIdx === i && draggingIdx !== null && draggingIdx !== i;

                  const dragGesture = Gesture.Pan()
                    .activateAfterLongPress(500)
                    .onBegin(() => {
                      setDraggingIdx(i);
                      setHoverIdx(i);
                      setScrollEnabled(false);
                    })
                    .onUpdate((e) => {
                      const newIdx = Math.max(0, Math.min(order.length - 1, Math.round(i + e.translationY / ITEM_H)));
                      setHoverIdx(newIdx);
                    })
                    .onEnd((e) => {
                      const newIdx = Math.max(0, Math.min(order.length - 1, Math.round(i + e.translationY / ITEM_H)));
                      doReorder(i, newIdx);
                      setDraggingIdx(null);
                      setHoverIdx(null);
                      setScrollEnabled(true);
                    })
                    .onFinalize(() => {
                      setDraggingIdx(null);
                      setHoverIdx(null);
                      setScrollEnabled(true);
                    });

                  return (
                    <View key={i} style={[orgStyles.row, {
                      backgroundColor: isDragging ? COLOR + '10' : isHover ? '#FEF2F2' : colors.bg,
                      borderColor: isDragging ? COLOR : isHover ? COLOR : colors.cardBorder,
                      borderWidth: isHover ? 2 : 1,
                      elevation: isDragging ? 4 : 1,
                    }]}>
                      <GestureDetector gesture={dragGesture}>
                        <View style={{ paddingHorizontal: 4, paddingVertical: 10 }}>
                          <Text style={{ fontSize: 16, color: isDragging ? COLOR : colors.textMuted }}>⠿</Text>
                        </View>
                      </GestureDetector>

                      {pdfB64 ? (
                        <PdfThumbnail
                          pdfBase64={pdfB64}
                          pageNum={pageIdx + 1}
                          width={44}
                          height={58}
                          accentColor={COLOR}
                          showPageNum={false}
                        />
                      ) : (
                        <View style={[orgStyles.badge, { backgroundColor: COLOR + '18' }]}>
                          <Text style={{ fontSize: 12, fontWeight: '800', color: COLOR }}>{pageIdx + 1}</Text>
                        </View>
                      )}

                      <Text style={{ flex: 1, fontSize: 14, color: colors.text, fontWeight: '600', marginLeft: 6 }}>পেজ {pageIdx + 1}</Text>

                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Text style={{ fontSize: 11, color: colors.textMuted }}>→</Text>
                        <TextInput
                          style={[orgStyles.posInput, { borderColor: colors.inputBorder, color: colors.text, backgroundColor: colors.input }]}
                          value={posInputs[i] ?? String(i + 1)}
                          onChangeText={(v) => {
                            const arr = [...posInputs]; arr[i] = v; setPosInputs(arr);
                          }}
                          onSubmitEditing={() => moveToPosition(i, posInputs[i] ?? '')}
                          onBlur={() => moveToPosition(i, posInputs[i] ?? '')}
                          keyboardType="numeric"
                          selectTextOnFocus
                        />
                      </View>

                      <View style={{ flexDirection: 'row', gap: 4 }}>
                        <TouchableOpacity onPress={() => move(i, -1)} disabled={i === 0}
                          style={{ backgroundColor: i === 0 ? colors.sectionHeader : colors.dangerBg, borderRadius: 6, width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>
                          <Text style={{ fontSize: 16, color: i === 0 ? colors.textMuted : COLOR }}>↑</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => move(i, 1)} disabled={i === order.length - 1}
                          style={{ backgroundColor: i === order.length - 1 ? colors.sectionHeader : colors.dangerBg, borderRadius: 6, width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>
                          <Text style={{ fontSize: 16, color: i === order.length - 1 ? colors.textMuted : COLOR }}>↓</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}

                <Text style={{ fontSize: 11, color: colors.textMuted, textAlign: 'center', marginTop: 6 }}>
                  ⠿ ধরে টানুন, ↑↓ চাপুন, বা নম্বর দিন
                </Text>
              </SectionCard>
              <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
                <Text style={ts.actionBtnText}>নতুন ক্রমে Save করুন</Text>
              </TouchableOpacity>
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

const orgStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: 8, padding: 8, marginBottom: 6, borderWidth: 1, elevation: 1, shadowOpacity: 0.04, shadowRadius: 2, gap: 6 },
  badge: { width: 44, height: 58, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  posInput: { width: 44, height: 32, borderWidth: 1.5, borderRadius: 6, textAlign: 'center', fontSize: 13, fontWeight: '700' },
});
