import { router } from 'expo-router';
import React, { useState, useRef } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, TextInput, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { PDFDocument, EncryptedPDFError } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, ChipButton, saveAndShare, saveToCache, useToolStyles, usePreloadedFile,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import PdfThumbnail from '@/components/PdfThumbnail';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#DB2777';

function parseRangeInput(str: string, max: number): Set<number> {
  const result = new Set<number>();
  str.split(',').forEach(part => {
    const trimmed = part.trim();
    if (!trimmed) return;
    const dash = trimmed.indexOf('-');
    if (dash > 0) {
      const a = parseInt(trimmed.slice(0, dash), 10);
      const b = parseInt(trimmed.slice(dash + 1), 10);
      if (!isNaN(a) && !isNaN(b)) {
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
          if (i >= 1 && i <= max) result.add(i - 1);
        }
      }
    } else {
      const n = parseInt(trimmed, 10);
      if (!isNaN(n) && n >= 1 && n <= max) result.add(n - 1);
    }
  });
  return result;
}

export default function RemovePagesScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const countPages = usePdfjsPageCount();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [pdfB64, setPdfB64] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [mode, setMode] = useState<'remove' | 'extract'>('remove');
  const [phase, setPhase] = useState<'idle' | 'processing' | 'result' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [outB64, setOutB64] = useState('');
  const [outName, setOutName] = useState('');
  const [rangeText, setRangeText] = useState('');
  const [selectMode, setSelectMode] = useState<'visual' | 'range'>('visual');
  const [lastTapped, setLastTapped] = useState<number | null>(null);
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
      setPdfB64(bytes);
      setPageCount(n); setSelected(new Set()); setRangeText(''); setPhase('idle');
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
      setPdfB64(bytes);
      setFile({ name, uri });
      setPageCount(n); setSelected(new Set()); setRangeText(''); setPhase('idle');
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

  const toggle = (i: number) => {
    setSelected(prev => { const n = new Set(prev); n.has(i) ? n.delete(i) : n.add(i); return n; });
    setLastTapped(i);
  };

  const longPressSelect = (i: number) => {
    if (lastTapped === null) { toggle(i); return; }
    const from = Math.min(lastTapped, i);
    const to = Math.max(lastTapped, i);
    setSelected(prev => {
      const n = new Set(prev);
      for (let j = from; j <= to; j++) n.add(j);
      return n;
    });
    setLastTapped(i);
  };

  const applyRangeText = () => {
    const sel = parseRangeInput(rangeText, pageCount);
    setSelected(sel);
  };

  const selectAll = () => setSelected(new Set(Array.from({ length: pageCount }, (_, i) => i)));
  const clearAll = () => { setSelected(new Set()); setLastTapped(null); };

  const process = async () => {
    if (!file || selected.size === 0) { Alert.alert('ত্রুটি', 'কমপক্ষে একটি পেজ বাছুন'); return; }
    setPhase('processing'); setProgress(5); setStatus('PDF লোড হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const bytes = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(file.name);
      const src = await PDFDocument.load(bytes, (password ? { password } : {}) as any);
      const out = await PDFDocument.create();
      const keepPages = mode === 'remove'
        ? Array.from({ length: pageCount }, (_, i) => i).filter(i => !selected.has(i))
        : Array.from(selected).sort((a, b) => a - b);
      setProgress(25); setStatus(`${keepPages.length} পেজ কপি হচ্ছে...`);
      await new Promise(r => setTimeout(r, 0));
      const copied = await out.copyPages(src, keepPages);
      copied.forEach((p: any) => out.addPage(p));
      setProgress(85); setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outBytes = await out.saveAsBase64();
      const prefix = mode === 'remove' ? 'removed_' : 'extracted_';
      setOutB64(outBytes); setOutName(`${prefix}${file.name}`);
      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || 'পেজ প্রসেস করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const startOver = () => {
    setFile(null); setPdfB64(null); setSelected(new Set()); setPageCount(0);
    setPhase('idle'); setProgress(0); setStatus(''); setError(''); setRangeText(''); setLastTapped(null);
  };
  const resultTitle = mode === 'remove' ? `${selected.size} পেজ বাদ দেওয়া সম্পন্ন!` : `${selected.size} পেজ এক্সট্র্যাক্ট সম্পন্ন!`;

  return (
    <ScrollView style={ts.container} contentContainerStyle={ts.content}>
      <PasswordModal
        visible={showPasswordModal}
        fileName={pendingName.current || file?.name || ''}
        onSubmit={handlePasswordSubmit}
        onCancel={() => { setShowPasswordModal(false); setPasswordError(''); }}
        error={passwordError}
      />
      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="পেজ প্রসেস হচ্ছে..." accentColor={COLOR} />}
      {phase === 'result' && (
        <ResultView title={resultTitle} outputFileName={outName} onFileNameChange={setOutName}
          onShare={() => saveAndShare(outB64, outName).catch(e => Alert.alert('ত্রুটি', e.message))}
          onStartOver={startOver} onEditMore={handleEditMore} accentColor={COLOR} />
      )}
      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}
      {phase === 'idle' && (
        <>
          <Text style={ts.desc}>অপ্রয়োজনীয় পেজ মুছুন বা নির্দিষ্ট পেজ এক্সট্র্যাক্ট করুন</Text>
          <FilePicker onPick={pickFile} color={COLOR} fileName={file?.name} />
          {pageCount > 0 && (
            <>
              <SectionCard>
                <Text style={ts.label}>মোড</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 4 }}>
                  <ChipButton label="🗑️ পেজ মুছুন" active={mode === 'remove'} color={COLOR} onPress={() => setMode('remove')} />
                  <ChipButton label="📄 পেজ বের করুন" active={mode === 'extract'} color={COLOR} onPress={() => setMode('extract')} />
                </View>
                <Text style={{ fontSize: 12, color: colors.textSub, marginTop: 4 }}>
                  {mode === 'remove' ? 'বাছাই করা পেজগুলো মুছে বাকিগুলো রাখবে' : 'শুধু বাছাই করা পেজগুলো নিয়ে নতুন PDF তৈরি করবে'}
                </Text>
              </SectionCard>

              <View style={[rmStyles.tabRow, { backgroundColor: colors.sectionHeader }]}>
                <TouchableOpacity onPress={() => setSelectMode('visual')}
                  style={[rmStyles.tab, { backgroundColor: selectMode === 'visual' ? colors.card : 'transparent', elevation: selectMode === 'visual' ? 2 : 0 }]}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: selectMode === 'visual' ? COLOR : colors.textSub }}>🖼️ পেজ প্রিভিউ</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setSelectMode('range')}
                  style={[rmStyles.tab, { backgroundColor: selectMode === 'range' ? colors.card : 'transparent', elevation: selectMode === 'range' ? 2 : 0 }]}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: selectMode === 'range' ? COLOR : colors.textSub }}>📝 রেঞ্জ টাইপ করুন</Text>
                </TouchableOpacity>
              </View>

              <SectionCard>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <Text style={ts.label}>{selected.size}/{pageCount} পেজ বাছাই</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TouchableOpacity onPress={selectAll} style={{ backgroundColor: COLOR + '18', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 }}>
                      <Text style={{ color: COLOR, fontSize: 12, fontWeight: '700' }}>সব</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={clearAll} style={{ backgroundColor: colors.sectionHeader, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 }}>
                      <Text style={{ color: colors.textSub, fontSize: 12, fontWeight: '700' }}>বাদ</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {selectMode === 'range' ? (
                  <View>
                    <Text style={{ fontSize: 12, color: colors.textSub, marginBottom: 6 }}>
                      পেজ নম্বর বা রেঞ্জ লিখুন (যেমন: 1, 3-5, 8)
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                      <TextInput
                        style={[rmStyles.rangeInput, { borderColor: colors.inputBorder, color: colors.text, backgroundColor: colors.input, flex: 1 }]}
                        value={rangeText}
                        onChangeText={setRangeText}
                        placeholder="1, 3-5, 8"
                        placeholderTextColor={colors.textMuted}
                        keyboardType="numbers-and-punctuation"
                      />
                      <TouchableOpacity onPress={applyRangeText} style={{ backgroundColor: COLOR, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10 }}>
                        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>প্রয়োগ</Text>
                      </TouchableOpacity>
                    </View>
                    {selected.size > 0 && (
                      <Text style={{ fontSize: 11, color: colors.textSub, marginTop: 6 }}>
                        বাছাই: পেজ {Array.from(selected).sort((a,b)=>a-b).map(i=>i+1).join(', ')}
                      </Text>
                    )}
                  </View>
                ) : pdfB64 ? (
                  <>
                    <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 10 }}>
                      ট্যাপ করে বাছুন • দীর্ঘক্ষণ ধরলে রেঞ্জ সিলেক্ট হবে
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-start' }}>
                      {Array.from({ length: pageCount }, (_, i) => (
                        <View key={i} style={{ position: 'relative' }}>
                          <PdfThumbnail
                            pdfBase64={pdfB64}
                            pageNum={i + 1}
                            width={96}
                            height={126}
                            selected={selected.has(i)}
                            onPress={() => toggle(i)}
                            accentColor={COLOR}
                            showPageNum={true}
                          />
                          {selected.has(i) && (
                            <View style={{ position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, backgroundColor: COLOR, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' }}>
                              <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>✓</Text>
                            </View>
                          )}
                          <TouchableOpacity
                            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
                            onPress={() => toggle(i)}
                            onLongPress={() => longPressSelect(i)}
                            activeOpacity={0.1}
                          />
                        </View>
                      ))}
                    </View>
                  </>
                ) : (
                  <>
                    <Text style={{ fontSize: 11, color: colors.textMuted, marginBottom: 8 }}>
                      দীর্ঘক্ষণ চাপলে রেঞ্জ সিলেক্ট হবে
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {Array.from({ length: pageCount }, (_, i) => (
                        <TouchableOpacity
                          key={i}
                          onPress={() => toggle(i)}
                          onLongPress={() => longPressSelect(i)}
                          style={[rmStyles.pageBtn, { borderColor: selected.has(i) ? COLOR : colors.cardBorder, backgroundColor: selected.has(i) ? COLOR : colors.card }]}
                          activeOpacity={0.7}
                        >
                          <Text style={{ fontSize: 13, fontWeight: '800', color: selected.has(i) ? '#fff' : colors.textSub }}>{i + 1}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                )}
              </SectionCard>

              {selected.size > 0 && (
                <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
                  <Text style={ts.actionBtnText}>
                    {mode === 'remove' ? `${selected.size} পেজ মুছে Save করুন` : `${selected.size} পেজ এক্সট্র্যাক্ট করুন`}
                  </Text>
                </TouchableOpacity>
              )}
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

const rmStyles = StyleSheet.create({
  tabRow: { flexDirection: 'row', borderRadius: 10, padding: 3, marginBottom: 8 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  rangeInput: { borderWidth: 1.5, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  pageBtn: { width: 52, height: 52, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
