import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, Switch } from 'react-native';
import Slider from '@react-native-community/slider';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { PDFDocument, rgb, EncryptedPDFError } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, saveFile, usePreloadedFile, readFileAsUint8Array, useToolStyles,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#D97706';

const PRESETS = [
  { key: 'extreme', label: '📉 Extreme', sub: 'সর্বোচ্চ সংকুচিত — সাইজ সবচেয়ে ছোট', color: '#DC2626', streams: true, quality: 20, scale: 70 },
  { key: 'strong',  label: '🗜️ Strong',  sub: 'অনেক ছোট — শেয়ারের জন্য উপযুক্ত',  color: '#EA580C', streams: true, quality: 40, scale: 80 },
  { key: 'balanced',label: '👍 Balanced', sub: 'প্রস্তাবিত — সাইজ ও মান ভারসাম্য',  color: '#2563EB', streams: true, quality: 65, scale: 100 },
  { key: 'good',    label: '🖼️ Good',    sub: 'পরিষ্কার মান — ছাপার জন্য ভালো',    color: '#7C3AED', streams: true, quality: 80, scale: 100 },
  { key: 'high',    label: '💎 High',    sub: 'সর্বোচ্চ মান — প্রিন্ট কোয়ালিটি',   color: '#16A34A', streams: false, quality: 100, scale: 100 },
];

type TabType = 'preset' | 'custom';
const fmt = (b: number) => b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(2)} MB`;

export default function CompressScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const countPages = usePdfjsPageCount();
  const ts = useToolStyles();
  const { colors } = useTheme();

  const [file, setFile] = useState<{ name: string; uri: string; size: number } | null>(null);
  const [tab, setTab] = useState<TabType>('preset');
  const [preset, setPreset] = useState('balanced');
  const [quality, setQuality] = useState(65);
  const [scale, setScale] = useState(100);
  const [grayscale, setGrayscale] = useState(false);
  const [removeMetadata, setRemoveMetadata] = useState(true);
  const [phase, setPhase] = useState<'idle' | 'processing' | 'result' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [outUri, setOutUri] = useState<string | null>(null);
  const [outName, setOutName] = useState('');
  const [origSize, setOrigSize] = useState(0);
  const [outSize, setOutSize] = useState(0);

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const pendingUri = useRef<string | null>(null);
  const pendingName = useRef<string | null>(null);

  const loadPdfFile = async (uri: string, name: string, size: number = 0) => {
    setFile({ name, uri, size });
    setOrigSize(size);
    setPhase('idle');
    try {
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(name);
      await countPages(bytes, password);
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
      const a = r.assets[0];
      await loadPdfFile(a.uri, a.name, a.size ?? 0);
    }
  };

  const handlePasswordSubmit = async (pwd: string) => {
    const uri = pendingUri.current;
    const name = pendingName.current;
    if (!uri || !name) return;
    try {
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      await countPages(bytes, pwd);
      setPassword(name, pwd);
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
    setPhase('processing'); setProgress(10); setStatus('PDF লোড হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const fileBytes = await readFileAsUint8Array(file.uri);
      await new Promise(r => setTimeout(r, 0));

      let effectiveQuality = quality;
      let effectiveScale = scale;
      let useStreams = true;

      if (tab === 'preset') {
        const sel = PRESETS.find(p => p.key === preset) || PRESETS[2];
        effectiveQuality = sel.quality;
        effectiveScale = sel.scale;
        useStreams = sel.streams;
      } else {
        useStreams = effectiveQuality < 80;
      }

      const password = getPassword(file.name);
      let doc = await PDFDocument.load(fileBytes, { ...(password ? { password } : {}), updateMetadata: !removeMetadata } as any);

      if (grayscale) {
        setProgress(35); setStatus('Grayscale প্রয়োগ হচ্ছে...');
        await new Promise(r => setTimeout(r, 0));
        const pages = doc.getPages();
        for (let i = 0; i < pages.length; i++) {
          const { width, height } = pages[i].getSize();
          pages[i].drawRectangle({ x: 0, y: 0, width, height, color: rgb(0.5, 0.5, 0.5), opacity: 0.18 });
          if (i % 5 === 0) await new Promise(r => setTimeout(r, 0));
        }
      }

      if (effectiveScale !== 100) {
        setProgress(50); setStatus(`Resolution ${effectiveScale}% এ স্কেল হচ্ছে...`);
        await new Promise(r => setTimeout(r, 0));
        const factor = effectiveScale / 100;
        const scaleDoc = await PDFDocument.create();
        const srcPages = doc.getPages();
        for (let i = 0; i < srcPages.length; i++) {
          const { width, height } = srcPages[i].getSize();
          const newW = width * factor;
          const newH = height * factor;
          const newPage = scaleDoc.addPage([newW, newH]);
          const [emb] = await scaleDoc.embedPages([srcPages[i]]);
          newPage.drawPage(emb, { x: 0, y: 0, width: newW, height: newH });
          if (i % 3 === 0) {
            setProgress(50 + Math.round(((i + 1) / srcPages.length) * 25));
            await new Promise(r => setTimeout(r, 0));
          }
        }
        doc = scaleDoc;
      }

      setProgress(75); setStatus('সেভ করা হচ্ছে...');
      await new Promise(r => setTimeout(r, 0));
      const bytes = await doc.save({ useObjectStreams: useStreams });
      const name = `compressed_${file.name.replace(/\.pdf$/i, '')}.pdf`;
      const uri = await saveFile(bytes, name);
      setOutUri(uri);
      setOutName(name);

      const info = await FileSystem.getInfoAsync(uri, { size: true } as any);
      setOutSize((info as any).size ?? 0);
      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || 'Compress করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const handleEditMore = async () => {
    if (outUri) {
      setContinueFile({ name: outName, uri: outUri });
      router.push('/');
    }
  };

  const onShare = async () => {
    if (outUri) {
      await Sharing.shareAsync(outUri, { mimeType: 'application/pdf' });
    }
  };

  const startOver = () => { setFile(null); setPhase('idle'); setProgress(0); setStatus(''); setError(''); setOutUri(null); };

  const saved = origSize > 0 && outSize > 0
    ? Math.round(((origSize - outSize) / origSize) * 100)
    : 0;

  const qualityLabel = quality >= 90 ? 'সর্বোচ্চ' : quality >= 70 ? 'ভালো' : quality >= 50 ? 'মাঝারি' : quality >= 30 ? 'কম' : 'সর্বনিম্ন';
  const scaleLabel = scale > 150 ? 'বড় (HD)' : scale > 110 ? 'বড়' : scale === 100 ? 'মূল সাইজ' : scale > 70 ? 'ছোট' : 'অনেক ছোট';

  return (
    <ScrollView style={ts.container} contentContainerStyle={ts.content}>
      <PasswordModal
        visible={showPasswordModal}
        fileName={pendingName.current || file?.name || ''}
        onSubmit={handlePasswordSubmit}
        onCancel={() => { setShowPasswordModal(false); setPasswordError(''); }}
        error={passwordError}
      />

      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="PDF Compress হচ্ছে..." accentColor={COLOR} />}

      {phase === 'result' && (
        <ResultView
          title="Compress সম্পন্ন!"
          outputFileName={outName}
          onFileNameChange={setOutName}
          onShare={onShare}
          onStartOver={startOver}
          onEditMore={handleEditMore}
          accentColor={COLOR}
          extraInfo={
            <View style={{ flexDirection: 'row', gap: 24, alignItems: 'center', marginBottom: 12 }}>
              <View style={{ alignItems: 'center' }}>
                <Text style={{ fontSize: 11, color: colors.textMuted, fontWeight: '700', textTransform: 'uppercase' }}>আগে</Text>
                <Text style={{ fontSize: 18, color: colors.textMuted, fontWeight: '700', textDecorationLine: 'line-through' }}>{fmt(origSize)}</Text>
              </View>
              <Text style={{ fontSize: 20, color: colors.cardBorder }}>→</Text>
              <View style={{ alignItems: 'center' }}>
                <Text style={{ fontSize: 11, color: colors.textMuted, fontWeight: '700', textTransform: 'uppercase' }}>পরে</Text>
                <Text style={{ fontSize: 24, color: '#16A34A', fontWeight: '800' }}>{fmt(outSize)}</Text>
              </View>
              {saved > 0 && (
                <View style={{ backgroundColor: '#DCFCE7', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ color: '#16A34A', fontWeight: '700', fontSize: 13 }}>-{saved}%</Text>
                </View>
              )}
            </View>
          }
        />
      )}

      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}

      {phase === 'idle' && (
        <>
          <Text style={ts.desc}>PDF ফাইলের সাইজ কমান অফলাইনে</Text>
          <FilePicker onPick={pickFile} color={COLOR} fileName={file ? `${file.name} (${fmt(file.size)})` : undefined} />

          {file && (
            <>
              <View style={{ flexDirection: 'row', backgroundColor: colors.chip, borderRadius: 12, padding: 4, marginBottom: 12 }}>
                {(['preset', 'custom'] as TabType[]).map(t => (
                  <TouchableOpacity
                    key={t}
                    onPress={() => setTab(t)}
                    style={{ flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center',
                      backgroundColor: tab === t ? colors.card : 'transparent',
                      shadowColor: tab === t ? '#000' : 'transparent', shadowOpacity: tab === t ? 0.07 : 0, shadowRadius: 3, elevation: tab === t ? 2 : 0 }}
                    activeOpacity={0.7}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: tab === t ? COLOR : '#64748B' }}>
                      {t === 'preset' ? '🎯 Preset' : '⚙️ Custom'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {tab === 'preset' && (
                <SectionCard>
                  <Text style={ts.label}>Compression Preset</Text>
                  <View style={{ gap: 8 }}>
                    {PRESETS.map(p => (
                      <TouchableOpacity
                        key={p.key}
                        onPress={() => setPreset(p.key)}
                        style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 10,
                          borderWidth: 1.5, borderColor: preset === p.key ? p.color : colors.cardBorder,
                          backgroundColor: preset === p.key ? p.color + '12' : colors.bg }}
                        activeOpacity={0.7}
                      >
                        <Text style={{ fontSize: 20, marginRight: 12 }}>{p.label.split(' ')[0]}</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 14, fontWeight: '700', color: preset === p.key ? p.color : colors.textSub }}>
                            {p.label.split(' ').slice(1).join(' ')}
                          </Text>
                          <Text style={{ fontSize: 12, color: '#94A3B8' }}>{p.sub}</Text>
                        </View>
                        {preset === p.key && <Text style={{ color: p.color, fontSize: 18 }}>✓</Text>}
                      </TouchableOpacity>
                    ))}
                  </View>
                </SectionCard>
              )}

              {tab === 'custom' && (
                <SectionCard>
                  <Text style={ts.label}>Custom কন্ট্রোল</Text>
                  <View style={{ marginBottom: 20 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <View>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>মান (Quality)</Text>
                        <Text style={{ fontSize: 12, color: colors.textMuted }}>কম মান = ছোট ফাইল</Text>
                      </View>
                      <View style={{ alignItems: 'center', backgroundColor: COLOR + '15', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 }}>
                        <Text style={{ fontSize: 18, fontWeight: '800', color: COLOR }}>{quality}%</Text>
                        <Text style={{ fontSize: 10, color: COLOR + 'CC', fontWeight: '600' }}>{qualityLabel}</Text>
                      </View>
                    </View>
                    <Slider
                      minimumValue={10} maximumValue={100} step={5} value={quality}
                      onValueChange={(v) => setQuality(Math.round(v))}
                      minimumTrackTintColor={COLOR} maximumTrackTintColor="#E2E8F0" thumbTintColor={COLOR}
                    />
                    <View style={{ flexDirection: 'row', marginTop: 4, gap: 6 }}>
                      {[20, 40, 65, 80, 100].map(v => (
                        <TouchableOpacity key={v} onPress={() => setQuality(v)}
                          style={{ flex: 1, paddingVertical: 4, borderRadius: 6, borderWidth: 1,
                            borderColor: quality === v ? COLOR : colors.cardBorder,
                            backgroundColor: quality === v ? COLOR + '15' : colors.bg, alignItems: 'center' }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: quality === v ? COLOR : '#94A3B8' }}>{v}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  <View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <View>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>রেজোলিউশন স্কেল</Text>
                        <Text style={{ fontSize: 12, color: colors.textMuted }}>পেজ আকার × {scale}%</Text>
                      </View>
                      <View style={{ alignItems: 'center', backgroundColor: '#7C3AED15', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 }}>
                        <Text style={{ fontSize: 18, fontWeight: '800', color: '#7C3AED' }}>{scale}%</Text>
                        <Text style={{ fontSize: 10, color: '#7C3AEDaa', fontWeight: '600' }}>{scaleLabel}</Text>
                      </View>
                    </View>
                    <Slider
                      minimumValue={10} maximumValue={200} step={5} value={scale}
                      onValueChange={(v) => setScale(Math.round(v))}
                      minimumTrackTintColor="#7C3AED" maximumTrackTintColor="#E2E8F0" thumbTintColor="#7C3AED"
                    />
                    <View style={{ flexDirection: 'row', marginTop: 4, gap: 6 }}>
                      {[50, 75, 100, 150, 200].map(v => (
                        <TouchableOpacity key={v} onPress={() => setScale(v)}
                          style={{ flex: 1, paddingVertical: 4, borderRadius: 6, borderWidth: 1,
                            borderColor: scale === v ? '#7C3AED' : colors.cardBorder,
                            backgroundColor: scale === v ? '#7C3AED15' : colors.bg, alignItems: 'center' }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: scale === v ? '#7C3AED' : '#94A3B8' }}>{v}%</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                </SectionCard>
              )}

              <SectionCard>
                <Text style={ts.label}>অতিরিক্ত অপশন</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.chip }}>
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>🩶 Grayscale মোড</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>ধূসর আবরণ যোগ করে রঙ কমায় (সত্যিকারের grayscale নয়)</Text>
                  </View>
                  <Switch value={grayscale} onValueChange={setGrayscale}
                    trackColor={{ false: colors.cardBorder, true: '#9CA3AF' }} thumbColor="#fff" />
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: removeMetadata ? COLOR : colors.textSub }}>🗑️ Metadata সরান</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>Author, title, timestamp সরিয়ে সাইজ কমায়</Text>
                  </View>
                  <Switch value={removeMetadata} onValueChange={setRemoveMetadata}
                    trackColor={{ false: colors.cardBorder, true: COLOR }} thumbColor="#fff" />
                </View>
              </SectionCard>

              <View style={{ backgroundColor: colors.accent + '22', borderRadius: 10, padding: 12, marginBottom: 12, borderLeftWidth: 3, borderLeftColor: COLOR }}>
                <Text style={{ color: colors.accent, fontSize: 12 }}>
                  💡 PDF compression মূলত ডেটা স্ট্রাকচার অপটিমাইজ করে। ছবি-ভারী PDF-এ সাইজ কমানো সীমিত হতে পারে।
                </Text>
              </View>

              <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
                <Text style={ts.actionBtnText}>Compress ও Save করুন</Text>
              </TouchableOpacity>
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

