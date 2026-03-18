import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, TextInput } from 'react-native';
import Slider from '@react-native-community/slider';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { PDFDocument, EncryptedPDFError } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, saveAndShare, saveToCache, S, usePreloadedFile,
} from '@/components/ToolShell';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#EA580C';

const PAGE_SIZES = [
  { key: 'a4p', label: 'A4', sub: 'Portrait', w: 595, h: 842 },
  { key: 'a4l', label: 'A4', sub: 'Landscape', w: 842, h: 595 },
  { key: 'letp', label: 'Letter', sub: 'Portrait', w: 612, h: 792 },
  { key: 'letl', label: 'Letter', sub: 'Landscape', w: 792, h: 612 },
  { key: 'a5p', label: 'A5', sub: 'Portrait', w: 420, h: 595 },
  { key: 'a3p', label: 'A3', sub: 'Portrait', w: 842, h: 1191 },
  { key: 'b5p', label: 'B5', sub: 'Portrait', w: 499, h: 708 },
  { key: 'sqr', label: 'Square', sub: '210×210mm', w: 595, h: 595 },
];

const SCALE_MODES: { key: 'fit' | 'fill' | 'none'; label: string; desc: string }[] = [
  { key: 'fit', label: '📐 Fit', desc: 'সম্পূর্ণ পেজ দেখায়, প্রয়োজনে ফাঁকা থাকে' },
  { key: 'fill', label: '⬛ Fill', desc: 'পেজ পূর্ণ করে, প্রয়োজনে ক্রপ হয়' },
  { key: 'none', label: '↕ None', desc: 'কন্টেন্ট স্কেল হয় না, শুধু পেজ সাইজ বদলায়' },
];

type HAlign = 'left' | 'center' | 'right';
type VAlign = 'top' | 'middle' | 'bottom';
type ResizeTab = 'pagesize' | 'scalepct';

const H_ALIGNS: { key: HAlign; label: string; icon: string }[] = [
  { key: 'left', label: 'বাম', icon: '⬅' },
  { key: 'center', label: 'মাঝ', icon: '↔' },
  { key: 'right', label: 'ডান', icon: '➡' },
];

const V_ALIGNS: { key: VAlign; label: string; icon: string }[] = [
  { key: 'top', label: 'উপরে', icon: '⬆' },
  { key: 'middle', label: 'মাঝে', icon: '↕' },
  { key: 'bottom', label: 'নিচে', icon: '⬇' },
];

function parsePageRange(str: string, max: number): number[] {
  if (!str.trim()) return Array.from({ length: max }, (_, i) => i);
  const result: number[] = [];
  str.split(',').forEach(part => {
    const trimmed = part.trim();
    const dashIdx = trimmed.indexOf('-');
    if (dashIdx > 0) {
      const a = parseInt(trimmed.slice(0, dashIdx), 10) - 1;
      const b = parseInt(trimmed.slice(dashIdx + 1), 10) - 1;
      for (let i = Math.min(a, b); i <= Math.max(a, b) && i < max; i++) {
        if (i >= 0 && !result.includes(i)) result.push(i);
      }
    } else {
      const n = parseInt(trimmed, 10) - 1;
      if (n >= 0 && n < max && !result.includes(n)) result.push(n);
    }
  });
  return result.sort((a, b) => a - b);
}

export default function ResizeScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const countPages = usePdfjsPageCount();

  const [file, setFile] = useState<{ name: string; uri: string; pageCount?: number } | null>(null);
  const [tab, setTab] = useState<ResizeTab>('pagesize');
  const [size, setSize] = useState(PAGE_SIZES[0]);
  const [scaleMode, setScaleMode] = useState<'fit' | 'fill' | 'none'>('fit');
  const [hAlign, setHAlign] = useState<HAlign>('center');
  const [vAlign, setVAlign] = useState<VAlign>('middle');
  const [contentScale, setContentScale] = useState(100);
  const [pageRange, setPageRange] = useState('');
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

  const handleEditMore = async () => {
    try {
      const path = await saveToCache(outB64, outName);
      setContinueFile({ name: outName, uri: path });
      router.push('/');
    } catch (e: any) { Alert.alert('ত্রুটি', e.message); }
  };

  const loadPdfFile = async (uri: string, name: string) => {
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
      }
    }
    setFile({ name, uri, pageCount });
    setPhase('idle');
  };

  usePreloadedFile((uri, name) => loadPdfFile(uri, name));

  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (!r.canceled) {
      const a = r.assets[0];
      await loadPdfFile(a.uri, a.name);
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
      setShowPasswordModal(false);
      setPasswordError('');
      pendingUri.current = null;
      pendingName.current = null;
    } catch {
      setPasswordError('ভুল পাসওয়ার্ড। আবার চেষ্টা করুন।');
    }
  };

  const computeXY = (drawW: number, drawH: number, pageW: number, pageH: number): { x: number; y: number } => {
    let x = 0;
    let y = 0;
    if (hAlign === 'left') x = 0;
    else if (hAlign === 'center') x = (pageW - drawW) / 2;
    else x = pageW - drawW;
    if (vAlign === 'bottom') y = 0;
    else if (vAlign === 'middle') y = (pageH - drawH) / 2;
    else y = pageH - drawH;
    return { x, y };
  };

  const processPageSize = async () => {
    if (!file) return;
    setPhase('processing'); setProgress(5); setStatus('PDF লোড হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const bytes = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      const src = await PDFDocument.load(bytes);
      const out = await PDFDocument.create();
      const srcPages = src.getPages();
      const n = srcPages.length;
      const targetPages = parsePageRange(pageRange, n);
      const targetSet = new Set(targetPages);

      setProgress(15); setStatus(`${targetPages.length}/${n} পেজ → ${size.label} ${size.sub}-এ রিসাইজ হচ্ছে...`);
      await new Promise(r => setTimeout(r, 0));

      for (let i = 0; i < n; i++) {
        if (targetSet.has(i)) {
          const newPage = out.addPage([size.w, size.h]);
          if (scaleMode !== 'none') {
            const [emb] = await out.embedPages([srcPages[i]]);
            const scaleX = size.w / emb.width;
            const scaleY = size.h / emb.height;
            let drawW: number, drawH: number;
            if (scaleMode === 'fit') {
              const scale = Math.min(scaleX, scaleY);
              drawW = emb.width * scale; drawH = emb.height * scale;
            } else {
              const scale = Math.max(scaleX, scaleY);
              drawW = emb.width * scale; drawH = emb.height * scale;
            }
            const { x, y } = computeXY(drawW, drawH, size.w, size.h);
            newPage.drawPage(emb, { x, y, width: drawW, height: drawH });
          }
        } else {
          const copied = await out.copyPages(src, [i]);
          out.addPage(copied[0]);
        }
        const pct = 15 + Math.round(((i + 1) / n) * 70);
        setProgress(pct); setStatus(`পেজ ${i + 1}/${n} প্রসেস হচ্ছে`);
        if (i % 3 === 0) await new Promise(r => setTimeout(r, 0));
      }

      setProgress(90); setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outBytes = await out.saveAsBase64();
      const name = `resized_${size.key}_${file.name}`;
      setOutB64(outBytes); setOutName(name);
      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || 'Resize করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const processContentScale = async () => {
    if (!file) return;
    setPhase('processing'); setProgress(5); setStatus('PDF লোড হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const bytes = await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 });
      const src = await PDFDocument.load(bytes);
      const out = await PDFDocument.create();
      const srcPages = src.getPages();
      const n = srcPages.length;
      const factor = contentScale / 100;
      const targetPages = parsePageRange(pageRange, n);
      const targetSet = new Set(targetPages);

      setProgress(15); setStatus(`${targetPages.length}/${n} পেজ × ${contentScale}% স্কেল হচ্ছে...`);
      await new Promise(r => setTimeout(r, 0));

      for (let i = 0; i < n; i++) {
        if (targetSet.has(i)) {
          const { width, height } = srcPages[i].getSize();
          const newW = width * factor;
          const newH = height * factor;
          const newPage = out.addPage([newW, newH]);
          const [emb] = await out.embedPages([srcPages[i]]);
          newPage.drawPage(emb, { x: 0, y: 0, width: newW, height: newH });
        } else {
          const copied = await out.copyPages(src, [i]);
          out.addPage(copied[0]);
        }
        const pct = 15 + Math.round(((i + 1) / n) * 70);
        setProgress(pct); setStatus(`পেজ ${i + 1}/${n} × ${contentScale}% স্কেল হচ্ছে`);
        if (i % 3 === 0) await new Promise(r => setTimeout(r, 0));
      }

      setProgress(90); setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outBytes = await out.saveAsBase64();
      const name = `scaled_${contentScale}pct_${file.name}`;
      setOutB64(outBytes); setOutName(name);
      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || 'Scale করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const process = () => tab === 'scalepct' ? processContentScale() : processPageSize();
  const startOver = () => { setFile(null); setPhase('idle'); setProgress(0); setStatus(''); setError(''); };

  const scaleLabel = contentScale > 150 ? 'অনেক বড়' : contentScale > 110 ? 'বড়' : contentScale === 100 ? 'মূল সাইজ' : contentScale > 70 ? 'ছোট' : 'অনেক ছোট';
  const resultSubtitle = tab === 'scalepct'
    ? `কন্টেন্ট ${contentScale}% স্কেল করা হয়েছে`
    : `${size.label} ${size.sub} (${size.w}×${size.h} pt)`;

  return (
    <ScrollView style={S.container} contentContainerStyle={S.content}>
      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="পেজ রিসাইজ হচ্ছে..." accentColor={COLOR} />}
      {phase === 'result' && (
        <ResultView title="Resize সম্পন্ন!" subtitle={resultSubtitle} outputFileName={outName} onFileNameChange={setOutName}
          onShare={() => saveAndShare(outB64, outName).catch(e => Alert.alert('ত্রুটি', e.message))}
          onStartOver={startOver} onEditMore={handleEditMore} accentColor={COLOR} />
      )}
      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}

      {phase === 'idle' && (
        <>
          <Text style={S.desc}>PDF-এর পেজকে নির্দিষ্ট সাইজে রিসাইজ বা স্কেল করুন</Text>
          <FilePicker onPick={pickFile} color={COLOR}
            fileName={file ? `${file.name}${file.pageCount ? ` (${file.pageCount} পেজ)` : ''}` : undefined} />

          {/* Approach Tabs */}
          <View style={{ flexDirection: 'row', backgroundColor: '#F1F5F9', borderRadius: 12, padding: 4, marginBottom: 12 }}>
            <TouchableOpacity
              onPress={() => setTab('pagesize')}
              style={{ flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center',
                backgroundColor: tab === 'pagesize' ? '#fff' : 'transparent',
                elevation: tab === 'pagesize' ? 2 : 0 }}
              activeOpacity={0.7}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: tab === 'pagesize' ? COLOR : '#64748B' }}>📄 পেজ সাইজ</Text>
              <Text style={{ fontSize: 10, color: tab === 'pagesize' ? COLOR + 'AA' : '#94A3B8' }}>A4, Letter, A5...</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setTab('scalepct')}
              style={{ flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center',
                backgroundColor: tab === 'scalepct' ? '#fff' : 'transparent',
                elevation: tab === 'scalepct' ? 2 : 0 }}
              activeOpacity={0.7}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: tab === 'scalepct' ? COLOR : '#64748B' }}>📐 কন্টেন্ট %</Text>
              <Text style={{ fontSize: 10, color: tab === 'scalepct' ? COLOR + 'AA' : '#94A3B8' }}>10–200% স্কেল</Text>
            </TouchableOpacity>
          </View>

          {tab === 'pagesize' && (
            <>
              <SectionCard>
                <Text style={S.label}>পেজ সাইজ</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {PAGE_SIZES.map(ps => (
                    <TouchableOpacity
                      key={ps.key}
                      onPress={() => setSize(ps)}
                      style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, borderWidth: 1.5,
                        borderColor: size.key === ps.key ? COLOR : '#E2E8F0',
                        backgroundColor: size.key === ps.key ? COLOR + '14' : '#F8FAFC', alignItems: 'center', minWidth: 70 }}
                      activeOpacity={0.7}
                    >
                      <Text style={{ fontSize: 14, fontWeight: '800', color: size.key === ps.key ? COLOR : '#334155' }}>{ps.label}</Text>
                      <Text style={{ fontSize: 11, color: size.key === ps.key ? COLOR + 'AA' : '#94A3B8' }}>{ps.sub}</Text>
                      <Text style={{ fontSize: 10, color: '#CBD5E1', marginTop: 1 }}>{ps.w}×{ps.h}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </SectionCard>

              <SectionCard>
                <Text style={S.label}>কন্টেন্ট স্কেলিং</Text>
                {SCALE_MODES.map(sm => (
                  <TouchableOpacity
                    key={sm.key}
                    onPress={() => setScaleMode(sm.key)}
                    style={{ flexDirection: 'row', alignItems: 'center', padding: 10, borderRadius: 8, borderWidth: 1.5,
                      borderColor: scaleMode === sm.key ? COLOR : '#E2E8F0',
                      backgroundColor: scaleMode === sm.key ? COLOR + '10' : '#F8FAFC', marginBottom: 6 }}
                    activeOpacity={0.7}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: scaleMode === sm.key ? COLOR : '#334155' }}>{sm.label}</Text>
                      <Text style={{ fontSize: 11, color: '#94A3B8' }}>{sm.desc}</Text>
                    </View>
                    {scaleMode === sm.key && <Text style={{ color: COLOR }}>✓</Text>}
                  </TouchableOpacity>
                ))}
              </SectionCard>

              {scaleMode !== 'none' && (
                <SectionCard>
                  <Text style={S.label}>কন্টেন্ট অ্যালাইনমেন্ট</Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                    {H_ALIGNS.map(a => (
                      <TouchableOpacity key={a.key} onPress={() => setHAlign(a.key)}
                        style={{ flex: 1, paddingVertical: 8, borderRadius: 8, borderWidth: 1.5,
                          borderColor: hAlign === a.key ? COLOR : '#E2E8F0',
                          backgroundColor: hAlign === a.key ? COLOR + '14' : '#F8FAFC', alignItems: 'center' }}>
                        <Text style={{ fontSize: 16 }}>{a.icon}</Text>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: hAlign === a.key ? COLOR : '#64748B', marginTop: 2 }}>{a.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {V_ALIGNS.map(a => (
                      <TouchableOpacity key={a.key} onPress={() => setVAlign(a.key)}
                        style={{ flex: 1, paddingVertical: 8, borderRadius: 8, borderWidth: 1.5,
                          borderColor: vAlign === a.key ? COLOR : '#E2E8F0',
                          backgroundColor: vAlign === a.key ? COLOR + '14' : '#F8FAFC', alignItems: 'center' }}>
                        <Text style={{ fontSize: 16 }}>{a.icon}</Text>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: vAlign === a.key ? COLOR : '#64748B', marginTop: 2 }}>{a.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </SectionCard>
              )}
            </>
          )}

          {tab === 'scalepct' && (
            <SectionCard>
              <Text style={S.label}>কন্টেন্ট স্কেল %</Text>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <View>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#334155' }}>পেজের আকার পরিবর্তন</Text>
                  <Text style={{ fontSize: 12, color: '#94A3B8' }}>কন্টেন্ট সহ পেজ সাইজ স্কেল হবে</Text>
                </View>
                <View style={{ alignItems: 'center', backgroundColor: COLOR + '15', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Text style={{ fontSize: 22, fontWeight: '800', color: COLOR }}>{contentScale}%</Text>
                  <Text style={{ fontSize: 10, color: COLOR + 'CC', fontWeight: '600' }}>{scaleLabel}</Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 }}>
                <Text style={{ fontSize: 10, color: '#94A3B8' }}>10%</Text>
                <Text style={{ fontSize: 10, color: '#94A3B8' }}>200%</Text>
              </View>
              <Slider
                minimumValue={10}
                maximumValue={200}
                step={5}
                value={contentScale}
                onValueChange={(v) => setContentScale(Math.round(v))}
                minimumTrackTintColor={COLOR}
                maximumTrackTintColor="#E2E8F0"
                thumbTintColor={COLOR}
              />
              <View style={{ flexDirection: 'row', marginTop: 8, gap: 6 }}>
                {[25, 50, 75, 100, 125, 150, 200].map(v => (
                  <TouchableOpacity key={v} onPress={() => setContentScale(v)}
                    style={{ flex: 1, paddingVertical: 5, borderRadius: 6, borderWidth: 1,
                      borderColor: contentScale === v ? COLOR : '#E2E8F0',
                      backgroundColor: contentScale === v ? COLOR + '15' : '#F8FAFC', alignItems: 'center' }}>
                    <Text style={{ fontSize: 9, fontWeight: '700', color: contentScale === v ? COLOR : '#94A3B8' }}>{v}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {contentScale !== 100 && (
                <View style={{ marginTop: 10, backgroundColor: contentScale < 100 ? '#FFF7ED' : '#F0FDF4', borderRadius: 8, padding: 10 }}>
                  <Text style={{ fontSize: 12, color: contentScale < 100 ? '#C2410C' : '#16A34A', fontWeight: '600' }}>
                    {contentScale < 100
                      ? `পেজ সাইজ কমবে → ফাইল সাইজও কমতে পারে (compression প্রভাব)`
                      : `পেজ সাইজ বাড়বে → উচ্চ রেজোলিউশন আউটপুট`
                    }
                  </Text>
                </View>
              )}
            </SectionCard>
          )}

          <SectionCard>
            <Text style={S.label}>পেজ রেঞ্জ (ঐচ্ছিক)</Text>
            <Text style={{ fontSize: 12, color: '#94A3B8', marginBottom: 8 }}>
              ফাঁকা রাখলে সব পেজ রিসাইজ হবে। উদাহরণ: 1-3, 5, 8-10
            </Text>
            <TextInput
              style={{ borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 8, paddingHorizontal: 12,
                paddingVertical: 10, fontSize: 14, color: '#1E293B', backgroundColor: '#FAFAFA' }}
              value={pageRange}
              onChangeText={setPageRange}
              placeholder={file?.pageCount ? `1-${file.pageCount} (সব পেজ)` : 'যেমন: 1-3, 5, 8-10'}
              placeholderTextColor="#94A3B8"
            />
            {file?.pageCount && pageRange.trim() && (() => {
              const pages = parsePageRange(pageRange, file.pageCount!);
              return pages.length > 0 ? (
                <Text style={{ fontSize: 12, color: COLOR, marginTop: 6, fontWeight: '600' }}>
                  ✓ {pages.length}টি পেজ রিসাইজ হবে, বাকিগুলো অপরিবর্তিত থাকবে
                </Text>
              ) : null;
            })()}
          </SectionCard>

          {file && (
            <TouchableOpacity style={[S.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
              <Text style={S.actionBtnText}>
                {tab === 'scalepct' ? `${contentScale}% স্কেল করে Save করুন` : 'Resize ও Save করুন'}
              </Text>
            </TouchableOpacity>
          )}
        </>
      )}
    </ScrollView>
  );
}
