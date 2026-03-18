import { router } from 'expo-router';
import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Switch, TextInput, Alert, Modal } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { documentDirectory, EncodingType } from 'expo-file-system/legacy';
import * as PDFLib from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, saveAndShare, saveToCache, useToolStyles, S, fromUint8Array, usePreloadedFile,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import { useContinue } from '@/context/ContinueContext';

const COLOR = '#2563EB';
const PRESET_FILE = documentDirectory + 'autopipeline_presets.json';

type OpKey = 'compress' | 'rotate' | 'whiten' | 'invert' | 'contrast' | 'grayscale' | 'remove_pages' | 'rotate180' | 'rotate270' | 'metadata' | 'resize' | 'nup' | 'booklet' | 'repair';

interface Operation {
  key: OpKey;
  label: string;
  icon: string;
  desc: string;
  default: boolean;
  category: 'visual' | 'structure' | 'optimize';
  hasConfig?: boolean;
}

const ALL_OPERATIONS: Operation[] = [
  { key: 'compress',    label: 'Compress',          icon: '🗜️', desc: 'Object streams দিয়ে ফাইল সাইজ কমায়',       default: true,  category: 'optimize' },
  { key: 'metadata',    label: 'Metadata সরান',     icon: '🧹', desc: 'Author, title, timestamp পরিষ্কার করে',     default: false, category: 'optimize' },
  { key: 'repair',      label: 'PDF মেরামত',        icon: '🔧', desc: 'ক্ষতিগ্রস্ত বা অনিয়মিত PDF পুনরুদ্ধার করে', default: false, category: 'optimize' },
  { key: 'rotate',      label: '90° ঘোরান (→)',     icon: '↻',  desc: 'সব পেজ ডানে ৯০° ঘোরায়',                  default: false, category: 'structure' },
  { key: 'rotate180',   label: '180° উল্টান',       icon: '↕',  desc: 'সব পেজ ১৮০° ঘোরায়',                       default: false, category: 'structure' },
  { key: 'rotate270',   label: '270° ঘোরান (←)',    icon: '↺',  desc: 'সব পেজ বামে ৯০° ঘোরায়',                  default: false, category: 'structure' },
  { key: 'remove_pages',label: 'পেজ মুছুন',         icon: '🗑️', desc: 'নির্দিষ্ট পেজ বাদ দিয়ে সেভ করে',          default: false, category: 'structure', hasConfig: true },
  { key: 'resize',      label: 'A4 রিসাইজ',         icon: '📐', desc: 'সব পেজ A4 সাইজে পুনর্নির্ধারণ করে',        default: false, category: 'structure' },
  { key: 'nup',         label: '2-Up Layout',       icon: '⊞',  desc: 'দুটি পেজ পাশাপাশি রেখে একটি শিটে',         default: false, category: 'structure' },
  { key: 'booklet',     label: 'Booklet সাজান',     icon: '📚', desc: 'পেজের ক্রম booklet ফরম্যাটে পুনর্বিন্যাস করে', default: false, category: 'structure' },
  { key: 'whiten',      label: 'পটভূমি সাদা',       icon: '🌕', desc: 'হলুদাভ / ধূসর পটভূমি হালকা করে',           default: false, category: 'visual' },
  { key: 'invert',      label: 'রঙ উল্টান',          icon: '🌑', desc: 'Dark mode-এর মতো রঙ বিপরীত করে',            default: false, category: 'visual' },
  { key: 'contrast',    label: 'কন্ট্রাস্ট বাড়ান',   icon: '⚡', desc: 'কালো স্তর যোগ করে পাঠযোগ্যতা বাড়ায়',     default: false, category: 'visual' },
  { key: 'grayscale',   label: 'Grayscale',          icon: '🩶', desc: 'পেজে হালকা ধূসর আবরণ যোগ করে',             default: false, category: 'visual' },
];

const CATEGORY_LABELS: Record<string, string> = {
  optimize: '⚡ অপটিমাইজ',
  structure: '📄 কাঠামো',
  visual: '🎨 ভিজ্যুয়াল',
};

interface PipelineStep {
  key: OpKey;
  enabled: boolean;
}

interface Preset {
  name: string;
  steps: PipelineStep[];
  createdAt: number;
}

function parsePageRanges(str: string, max: number): Set<number> {
  const result = new Set<number>();
  str.split(',').forEach(part => {
    const trimmed = part.trim();
    if (!trimmed) return;
    const dashIdx = trimmed.indexOf('-');
    if (dashIdx > 0) {
      const a = parseInt(trimmed.slice(0, dashIdx), 10);
      const b = parseInt(trimmed.slice(dashIdx + 1), 10);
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

type ViewTab = 'pipeline' | 'add';

export default function AutoProcessScreen() {
  const { setContinueFile } = useContinue();
  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [pipeline, setPipeline] = useState<PipelineStep[]>([{ key: 'compress', enabled: true }]);
  const [removePageRange, setRemovePageRange] = useState('');
  const [phase, setPhase] = useState<'idle' | 'processing' | 'result' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [outB64, setOutB64] = useState('');
  const [outName, setOutName] = useState('');
  const [viewTab, setViewTab] = useState<ViewTab>('pipeline');
  const [search, setSearch] = useState('');
  const [presets, setPresets] = useState<Preset[]>([]);
  const [showPresetModal, setShowPresetModal] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [showPresetsPanel, setShowPresetsPanel] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const ts = useToolStyles();
  const { colors } = useTheme();

  const handleEditMore = async () => {
    try {
      const path = await saveToCache(outB64, outName);
      setContinueFile({ name: outName, uri: path });
      router.push('/');
    } catch (e: any) { Alert.alert('ত্রুটি', e.message); }
  };

  const addLog = (msg: string) => setLogs((prev: string[]) => [...prev.slice(-30), msg]);

  useEffect(() => { loadPresets(); }, []);

  const loadPresets = async () => {
    try {
      const info = await FileSystem.getInfoAsync(PRESET_FILE);
      if (info.exists) {
        const json = await FileSystem.readAsStringAsync(PRESET_FILE);
        setPresets(JSON.parse(json));
      }
    } catch {}
  };

  const savePresetsToFile = async (p: Preset[]) => {
    try {
      await FileSystem.writeAsStringAsync(PRESET_FILE, JSON.stringify(p));
    } catch {}
  };

  const saveCurrentAsPreset = async () => {
    const name = newPresetName.trim();
    if (!name) { Alert.alert('নাম দিন', 'Preset-এর জন্য একটি নাম লিখুন'); return; }
    const preset: Preset = { name, steps: [...pipeline], createdAt: Date.now() };
    const updated = [preset, ...presets.filter((p: Preset) => p.name !== name)];
    setPresets(updated);
    await savePresetsToFile(updated);
    setShowPresetModal(false);
    setNewPresetName('');
    Alert.alert('সেভ হয়েছে', `"${name}" preset সেভ হয়েছে`);
  };

  const loadPreset = (preset: Preset) => {
    setPipeline([...preset.steps]);
    setShowPresetsPanel(false);
    setViewTab('pipeline');
  };

  const deletePreset = async (name: string) => {
    Alert.alert('মুছবেন?', `"${name}" preset মুছে ফেলবেন?`, [
      { text: 'না', style: 'cancel' },
      {
        text: 'মুছুন', style: 'destructive',
        onPress: async () => {
          const updated = presets.filter((p: Preset) => p.name !== name);
          setPresets(updated);
          await savePresetsToFile(updated);
        }
      }
    ]);
  };

  usePreloadedFile((uri, name) => { setFile({ name, uri }); setPhase('idle'); });

  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (!r.canceled) { setFile({ name: r.assets[0].name, uri: r.assets[0].uri }); setPhase('idle'); }
  };

  const moveStep = (idx: number, direction: 'up' | 'down') => {
    const newPipeline = [...pipeline];
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= newPipeline.length) return;
    [newPipeline[idx], newPipeline[swapIdx]] = [newPipeline[swapIdx], newPipeline[idx]];
    setPipeline(newPipeline);
  };

  const toggleStep = (idx: number) => {
    const newPipeline = [...pipeline];
    newPipeline[idx] = { ...newPipeline[idx], enabled: !newPipeline[idx].enabled };
    setPipeline(newPipeline);
  };

  const removeStep = (idx: number) => {
    setPipeline(pipeline.filter((_: PipelineStep, i: number) => i !== idx));
  };

  const addOperation = (key: OpKey) => {
    if (pipeline.some((s: PipelineStep) => s.key === key)) {
      Alert.alert('ইতিমধ্যে আছে', 'এই অপারেশন pipeline-এ ইতিমধ্যে যোগ করা হয়েছে');
      return;
    }
    setPipeline([...pipeline, { key, enabled: true }]);
    setViewTab('pipeline');
  };

  const getOpInfo = (key: OpKey) => ALL_OPERATIONS.find(o => o.key === key);

  const filteredOps = ALL_OPERATIONS.filter(op =>
    (op.label.toLowerCase().includes(search.toLowerCase()) ||
     op.desc.toLowerCase().includes(search.toLowerCase()))
  );

  const groupedOps: Record<string, Operation[]> = {};
  filteredOps.forEach(op => {
    if (!groupedOps[op.category]) groupedOps[op.category] = [];
    groupedOps[op.category].push(op);
  });

  const activeCount = pipeline.filter((s: PipelineStep) => s.enabled).length;

  const process = async () => {
    if (!file) return;
    const activeSteps = pipeline.filter((s: PipelineStep) => s.enabled);
    if (activeSteps.length === 0) { Alert.alert('ত্রুটি', 'কমপক্ষে একটি অপারেশন চালু রাখুন'); return; }

    const hasRemovePages = activeSteps.some((s: PipelineStep) => s.key === 'remove_pages');
    if (hasRemovePages && !removePageRange.trim()) {
      Alert.alert('ত্রুটি', 'কোন পেজ মুছবেন তা লিখুন (যেমন: 1, 3-5)');
      return;
    }

    setLogs([]);
    setPhase('processing'); setProgress(5); setStatus('PDF লোড হচ্ছে...');
    addLog('[শুরু] Pipeline চলছে...');
    try {
      await new Promise(r => setTimeout(r as any, 0));
      const bytes = await FileSystem.readAsStringAsync(file.uri, { encoding: EncodingType.Base64 });
      let doc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
      let pages = doc.getPages();
      let total = pages.length;
      addLog(`[লোড] ${total} পেজ লোড হয়েছে`);
      const stepPerOp = Math.floor(80 / Math.max(activeSteps.length, 1));
      let currentProgress = 10;

      for (const step of activeSteps) {
        const opInfo = getOpInfo(step.key);
        const stepName = `${opInfo?.icon || ''} ${opInfo?.label || step.key}`;
        setStatus(`${stepName} প্রয়োগ হচ্ছে... (${total} পেজ)`);
        addLog(`[${stepName}] শুরু...`);
        await new Promise(r => setTimeout(r as any, 0));

        if (step.key === 'repair') {
          const repaired = await PDFLib.PDFDocument.create();
          const idxArr = Array.from({ length: total }, (_, i) => i);
          const copiedPages = await repaired.copyPages(doc, idxArr);
          copiedPages.forEach((p: any) => repaired.addPage(p));
          doc = repaired;
          pages = doc.getPages();
          addLog(`[মেরামত] ${total} পেজ পুনর্নির্মাণ করা হয়েছে`);
        } else if (step.key === 'resize') {
          const A4_W = 595.28, A4_H = 841.89;
          const resized = await PDFLib.PDFDocument.create();
          for (let i = 0; i < total; i++) {
            const srcPage = pages[i];
            const { width: sw, height: sh } = srcPage.getSize();
            const embedded = await resized.embedPage(srcPage);
            const newPage = resized.addPage([A4_W, A4_H]);
            const scale = Math.min(A4_W / sw, A4_H / sh);
            const dw = sw * scale, dh = sh * scale;
            const dx = (A4_W - dw) / 2, dy = (A4_H - dh) / 2;
            newPage.drawPage(embedded, { x: dx, y: dy, width: dw, height: dh });
            if (i % 2 === 0) { setProgress(Math.min(88, currentProgress + 2)); await new Promise(r => setTimeout(r as any, 0)); }
          }
          doc = resized;
          pages = doc.getPages();
          addLog(`[A4 রিসাইজ] ${total} পেজ A4-এ রিসাইজ করা হয়েছে`);
        } else if (step.key === 'nup') {
          const A4_L_W = 841.89, A4_L_H = 595.28;
          const nupDoc = await PDFLib.PDFDocument.create();
          for (let i = 0; i < total; i += 2) {
            const sheet = nupDoc.addPage([A4_L_W, A4_L_H]);
            const cellW = A4_L_W / 2, cellH = A4_L_H;
            for (let j = 0; j < 2 && i + j < total; j++) {
              const srcPage = pages[i + j];
              const { width: sw, height: sh } = srcPage.getSize();
              const embedded = await nupDoc.embedPage(srcPage);
              const scale = Math.min(cellW / sw, cellH / sh) * 0.95;
              const dw = sw * scale, dh = sh * scale;
              const cx = j * cellW + (cellW - dw) / 2;
              const cy = (cellH - dh) / 2;
              sheet.drawPage(embedded, { x: cx, y: cy, width: dw, height: dh });
              sheet.drawLine({ start: { x: A4_L_W / 2, y: 20 }, end: { x: A4_L_W / 2, y: A4_L_H - 20 }, thickness: 0.5, color: PDFLib.rgb(0.7, 0.7, 0.7) });
            }
            if (i % 4 === 0) { setProgress(Math.min(88, currentProgress + 3)); await new Promise(r => setTimeout(r as any, 0)); }
          }
          doc = nupDoc;
          pages = doc.getPages();
          total = pages.length;
          addLog(`[2-Up] ${total} শিট তৈরি হয়েছে`);
        } else if (step.key === 'booklet') {
          const bookletDoc = await PDFLib.PDFDocument.create();
          const padded = total % 4 !== 0 ? [...Array.from({length: total}, (_,i)=>i), ...Array(4 - total % 4).fill(-1)] : Array.from({length: total}, (_,i)=>i);
          const sheets = padded.length / 2;
          const bookletOrder: number[] = [];
          for (let i = 0; i < sheets / 2; i++) {
            bookletOrder.push(padded[padded.length - 1 - i]);
            bookletOrder.push(padded[i * 2]);
            bookletOrder.push(padded[i * 2 + 1]);
            bookletOrder.push(padded[padded.length - 2 - i]);
          }
          for (let si = 0; si < bookletOrder.length; si += 2) {
            const A4_L_W = 841.89, A4_L_H = 595.28;
            const sheet = bookletDoc.addPage([A4_L_W, A4_L_H]);
            const cellW = A4_L_W / 2, cellH = A4_L_H;
            for (let j = 0; j < 2; j++) {
              const pageIdx = bookletOrder[si + j];
              if (pageIdx >= 0 && pageIdx < total) {
                const srcPage = pages[pageIdx];
                const { width: sw, height: sh } = srcPage.getSize();
                const embedded = await bookletDoc.embedPage(srcPage);
                const scale = Math.min(cellW / sw, cellH / sh) * 0.95;
                const dw = sw * scale, dh = sh * scale;
                const cx = j * cellW + (cellW - dw) / 2;
                const cy = (cellH - dh) / 2;
                sheet.drawPage(embedded, { x: cx, y: cy, width: dw, height: dh });
              }
            }
          }
          doc = bookletDoc;
          pages = doc.getPages();
          total = pages.length;
          addLog(`[Booklet] ${total} শিট তৈরি হয়েছে`);
        } else if (step.key === 'remove_pages') {
          const toRemove = parsePageRanges(removePageRange, total);
          if (toRemove.size > 0 && toRemove.size < total) {
            const keepPages = Array.from({ length: total }, (_, i) => i).filter(i => !toRemove.has(i));
            const newDoc = await PDFLib.PDFDocument.create();
            const copied = await newDoc.copyPages(doc, keepPages);
            copied.forEach((p: any) => newDoc.addPage(p));
            doc = newDoc;
            pages = doc.getPages();
            total = pages.length;
            addLog(`[পেজ মুছুন] ${toRemove.size}টি পেজ মুছা হয়েছে, ${total}টি বাকি`);
          }
        } else if (step.key === 'metadata') {
          doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setKeywords([]); doc.setCreator(''); doc.setProducer('');
          addLog('[Metadata] পরিষ্কার করা হয়েছে');
        } else {
          for (let i = 0; i < total; i++) {
            const p = pages[i];
            const { width, height } = p.getSize();
            if (step.key === 'rotate') p.setRotation(PDFLib.degrees(90));
            else if (step.key === 'rotate180') p.setRotation(PDFLib.degrees(180));
            else if (step.key === 'rotate270') p.setRotation(PDFLib.degrees(270));
            else if (step.key === 'whiten') p.drawRectangle({ x: 0, y: 0, width, height, color: PDFLib.rgb(1, 1, 1), opacity: 0.3 });
            else if (step.key === 'invert') p.drawRectangle({ x: 0, y: 0, width, height, color: PDFLib.rgb(0, 0, 0), blendMode: 'Difference' as any });
            else if (step.key === 'contrast') p.drawRectangle({ x: 0, y: 0, width, height, color: PDFLib.rgb(0, 0, 0), opacity: 0.12 });
            else if (step.key === 'grayscale') p.drawRectangle({ x: 0, y: 0, width, height, color: PDFLib.rgb(0.5, 0.5, 0.5), opacity: 0.08 });
            if (i % 3 === 0) { setProgress(Math.min(88, currentProgress + 1)); await new Promise(r => setTimeout(r as any, 0)); }
          }
          addLog(`[${stepName}] ${total} পেজে প্রয়োগ হয়েছে`);
        }

        currentProgress = Math.min(88, currentProgress + stepPerOp);
        setProgress(currentProgress);
      }

      setProgress(93); setStatus('সেভ হচ্ছে...'); addLog('[সেভ] PDF সেভ হচ্ছে...');
      await new Promise(r => setTimeout(r as any, 0));
      const useStreams = activeSteps.some((s: PipelineStep) => s.key === 'compress');
      const outBytes = await doc.save({ useObjectStreams: useStreams });
      const out = fromUint8Array(outBytes);
      const name = `auto_${file.name}`;
      setOutB64(out); setOutName(name);
      setProgress(100); setStatus('সম্পন্ন!');
      addLog('[সম্পন্ন] Pipeline সফলভাবে সম্পন্ন হয়েছে!');
      setPhase('result');
    } catch (e: any) {
      addLog(`[ত্রুটি] ${e.message}`);
      setError(e.message || 'Process করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const startOver = () => { setFile(null); setPhase('idle'); setProgress(0); setStatus(''); setError(''); };

  return (
    <ScrollView style={ts.container} contentContainerStyle={ts.content}>
      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="Pipeline চলছে..." accentColor={COLOR} logs={logs} />}
      {phase === 'result' && (
        <ResultView title="Pipeline সম্পন্ন!" outputFileName={outName} onFileNameChange={setOutName}
          onShare={() => saveAndShare(outB64, outName).catch(e => Alert.alert('ত্রুটি', e.message))}
          onStartOver={startOver} onEditMore={handleEditMore} accentColor={COLOR} />
      )}
      {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}

      {phase === 'idle' && (
        <>
          <Text style={ts.desc}>PDF অপারেশনের pipeline তৈরি করুন — ক্রম পরিবর্তন করুন, preset সেভ করুন</Text>
          <FilePicker onPick={pickFile} color={COLOR} fileName={file?.name} />

          {/* Header: Presets button */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textSub, textTransform: 'uppercase', letterSpacing: 0.4 }}>
              Pipeline ({pipeline.length} ধাপ, {activeCount} চালু)
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity
                onPress={() => setShowPresetsPanel(!showPresetsPanel)}
                style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#EFF6FF', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, gap: 4, borderWidth: 1, borderColor: '#BFDBFE' }}
                activeOpacity={0.7}
              >
                <Text style={{ color: COLOR, fontSize: 12 }}>📋</Text>
                <Text style={{ color: COLOR, fontSize: 12, fontWeight: '700' }}>Presets {presets.length > 0 ? `(${presets.length})` : ''}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShowPresetModal(true)}
                style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLOR, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, gap: 4 }}
                activeOpacity={0.7}
              >
                <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>💾 সেভ</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Presets Panel */}
          {showPresetsPanel && (
            <SectionCard style={{ marginBottom: 8 }}>
              <Text style={S.label}>সেভ করা Presets</Text>
              {presets.length === 0 ? (
                <Text style={{ color: '#94A3B8', fontSize: 12, textAlign: 'center', paddingVertical: 12 }}>
                  কোনো preset সেভ করা হয়নি। উপরের "💾 সেভ" বাটন ব্যবহার করুন।
                </Text>
              ) : presets.map((preset: Preset) => (
                <View key={preset.name} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8,
                  borderBottomWidth: 1, borderBottomColor: '#F1F5F9' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: '#334155' }}>{preset.name}</Text>
                    <Text style={{ fontSize: 11, color: '#94A3B8' }}>
                      {preset.steps.filter((s: PipelineStep) => s.enabled).length}টি চালু • {preset.steps.length}টি মোট ধাপ
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => loadPreset(preset)}
                    style={{ backgroundColor: COLOR + '18', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, marginRight: 6 }}>
                    <Text style={{ color: COLOR, fontSize: 12, fontWeight: '700' }}>লোড</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => deletePreset(preset.name)}
                    style={{ backgroundColor: '#FEE2E2', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 }}>
                    <Text style={{ color: '#DC2626', fontSize: 12, fontWeight: '700' }}>মুছুন</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </SectionCard>
          )}

          {/* Tab: Pipeline / Add */}
          <View style={{ flexDirection: 'row', backgroundColor: '#F1F5F9', borderRadius: 12, padding: 4, marginBottom: 10 }}>
            <TouchableOpacity onPress={() => setViewTab('pipeline')}
              style={{ flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center',
                backgroundColor: viewTab === 'pipeline' ? '#fff' : 'transparent', elevation: viewTab === 'pipeline' ? 2 : 0 }}
              activeOpacity={0.7}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: viewTab === 'pipeline' ? COLOR : '#64748B' }}>
                ⚙️ Pipeline ({pipeline.length})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setViewTab('add')}
              style={{ flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center',
                backgroundColor: viewTab === 'add' ? '#fff' : 'transparent', elevation: viewTab === 'add' ? 2 : 0 }}
              activeOpacity={0.7}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: viewTab === 'add' ? COLOR : '#64748B' }}>
                ➕ যোগ করুন
              </Text>
            </TouchableOpacity>
          </View>

          {/* Pipeline View */}
          {viewTab === 'pipeline' && (
            <SectionCard>
              {pipeline.length === 0 ? (
                <View style={{ paddingVertical: 24, alignItems: 'center' }}>
                  <Text style={{ fontSize: 32, marginBottom: 8 }}>📭</Text>
                  <Text style={{ color: '#94A3B8', fontSize: 14, fontWeight: '700' }}>Pipeline খালি</Text>
                  <Text style={{ color: '#CBD5E1', fontSize: 12, marginTop: 4 }}>"যোগ করুন" ট্যাবে গিয়ে অপারেশন যোগ করুন</Text>
                </View>
              ) : (
                pipeline.map((step: PipelineStep, idx: number) => {
                  const op = getOpInfo(step.key);
                  if (!op) return null;
                  return (
                    <View key={`${step.key}-${idx}`}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10,
                        borderBottomWidth: idx < pipeline.length - 1 ? 1 : 0, borderBottomColor: '#F1F5F9',
                        opacity: step.enabled ? 1 : 0.45 }}>
                        {/* Step number */}
                        <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: step.enabled ? COLOR + '18' : '#E2E8F0',
                          alignItems: 'center', justifyContent: 'center', marginRight: 8 }}>
                          <Text style={{ fontSize: 12, fontWeight: '800', color: step.enabled ? COLOR : '#94A3B8' }}>
                            {idx + 1}
                          </Text>
                        </View>
                        {/* Icon */}
                        <Text style={{ fontSize: 16, marginRight: 8 }}>{op.icon}</Text>
                        {/* Info */}
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 13, fontWeight: '700', color: step.enabled ? '#334155' : '#94A3B8' }}>
                            {op.label}
                          </Text>
                          <Text style={{ fontSize: 11, color: '#94A3B8' }}>{op.desc}</Text>
                        </View>
                        {/* Controls */}
                        <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
                          {/* Up/Down arrows */}
                          <View style={{ flexDirection: 'column', gap: 2 }}>
                            <TouchableOpacity onPress={() => moveStep(idx, 'up')} disabled={idx === 0}
                              style={{ width: 24, height: 20, borderRadius: 4, backgroundColor: idx === 0 ? '#F1F5F9' : '#E2E8F0',
                                alignItems: 'center', justifyContent: 'center' }}>
                              <Text style={{ fontSize: 10, color: idx === 0 ? '#CBD5E1' : '#475569' }}>▲</Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => moveStep(idx, 'down')} disabled={idx === pipeline.length - 1}
                              style={{ width: 24, height: 20, borderRadius: 4, backgroundColor: idx === pipeline.length - 1 ? '#F1F5F9' : '#E2E8F0',
                                alignItems: 'center', justifyContent: 'center' }}>
                              <Text style={{ fontSize: 10, color: idx === pipeline.length - 1 ? '#CBD5E1' : '#475569' }}>▼</Text>
                            </TouchableOpacity>
                          </View>
                          <Switch value={step.enabled} onValueChange={() => toggleStep(idx)}
                            trackColor={{ false: '#E2E8F0', true: COLOR }} thumbColor="#fff"
                            style={{ transform: [{ scale: 0.8 }] }} />
                          <TouchableOpacity onPress={() => removeStep(idx)}
                            style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: '#FEE2E2',
                              alignItems: 'center', justifyContent: 'center' }}>
                            <Text style={{ color: '#DC2626', fontSize: 12 }}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                      {/* remove_pages config */}
                      {step.key === 'remove_pages' && step.enabled && (
                        <View style={{ paddingVertical: 8, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' }}>
                          <Text style={{ fontSize: 12, color: '#475569', marginBottom: 6 }}>কোন পেজ মুছবেন? (যেমন: 1, 3-5, 8)</Text>
                          <TextInput
                            style={{ borderWidth: 1, borderColor: '#BFDBFE', borderRadius: 8, paddingHorizontal: 12,
                              paddingVertical: 8, fontSize: 14, color: '#1E293B', backgroundColor: '#F0F9FF' }}
                            value={removePageRange}
                            onChangeText={setRemovePageRange}
                            placeholder="1, 3-5, 8"
                            placeholderTextColor="#94A3B8"
                          />
                        </View>
                      )}
                    </View>
                  );
                })
              )}
            </SectionCard>
          )}

          {/* Add Operations View */}
          {viewTab === 'add' && (
            <>
              <TextInput
                style={{ backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#E2E8F0', borderRadius: 10,
                  paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, color: '#1E293B', marginBottom: 10 }}
                value={search}
                onChangeText={setSearch}
                placeholder="অপারেশন খুঁজুন..."
                placeholderTextColor="#94A3B8"
              />
              {Object.keys(groupedOps).length === 0 ? (
                <View style={{ backgroundColor: '#fff', borderRadius: 14, padding: 24, alignItems: 'center', marginBottom: 12 }}>
                  <Text style={{ fontSize: 32, marginBottom: 8 }}>✅</Text>
                  <Text style={{ color: '#94A3B8', fontSize: 14, fontWeight: '700' }}>সব অপারেশন যোগ করা হয়েছে</Text>
                </View>
              ) : (
                Object.entries(groupedOps).map(([category, ops]) => (
                  <SectionCard key={category} style={{ marginBottom: 10 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#7C3AED', marginBottom: 8,
                      textTransform: 'uppercase', letterSpacing: 0.4 }}>
                      {CATEGORY_LABELS[category] || category}
                    </Text>
                    {ops.map((op: Operation) => (
                      <TouchableOpacity key={op.key} onPress={() => addOperation(op.key)}
                        style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10,
                          borderBottomWidth: 1, borderBottomColor: '#F1F5F9' }}
                        activeOpacity={0.7}>
                        <Text style={{ fontSize: 18, marginRight: 10 }}>{op.icon}</Text>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 13, fontWeight: '700', color: '#334155' }}>{op.label}</Text>
                          <Text style={{ fontSize: 11, color: '#94A3B8' }}>{op.desc}</Text>
                        </View>
                        <View style={{ backgroundColor: COLOR + '18', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 }}>
                          <Text style={{ color: COLOR, fontSize: 12, fontWeight: '700' }}>+ যোগ</Text>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </SectionCard>
                ))
              )}
            </>
          )}

          {/* Pipeline preview if on add tab */}
          {viewTab === 'pipeline' && activeCount > 0 && (
            <View style={{ backgroundColor: '#EFF6FF', borderRadius: 10, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: '#BFDBFE' }}>
              <Text style={{ color: '#1E40AF', fontSize: 12, fontWeight: '600', marginBottom: 4 }}>📋 চালু অপারেশনের ক্রম:</Text>
              {pipeline.filter((s: PipelineStep) => s.enabled).map((step: PipelineStep, i: number) => {
                const op = getOpInfo(step.key);
                return (
                  <Text key={step.key} style={{ color: '#3B82F6', fontSize: 12, marginTop: 2 }}>
                    {i + 1}. {op?.icon} {op?.label}
                  </Text>
                );
              })}
            </View>
          )}

          {file && (
            <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR, opacity: activeCount === 0 ? 0.5 : 1 }]}
              onPress={process} disabled={activeCount === 0}>
              <Text style={ts.actionBtnText}>
                {activeCount > 0 ? `${activeCount}টি অপারেশন চালিয়ে Save করুন` : 'অপারেশন চালু করুন'}
              </Text>
            </TouchableOpacity>
          )}
        </>
      )}

      {/* Save Preset Modal */}
      <Modal visible={showPresetModal} transparent animationType="fade" onRequestClose={() => setShowPresetModal(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 24, width: '100%', maxWidth: 400 }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: '#1E293B', marginBottom: 4 }}>💾 Preset সেভ করুন</Text>
            <Text style={{ fontSize: 13, color: '#64748B', marginBottom: 16 }}>
              বর্তমান {pipeline.length}টি ধাপের pipeline সেভ করুন
            </Text>
            <TextInput
              style={{ borderWidth: 1.5, borderColor: '#BFDBFE', borderRadius: 8, paddingHorizontal: 12,
                paddingVertical: 10, fontSize: 14, color: '#1E293B', backgroundColor: '#F0F9FF', marginBottom: 16 }}
              value={newPresetName}
              onChangeText={setNewPresetName}
              placeholder="Preset-এর নাম (যেমন: স্ট্যান্ডার্ড ক্লিনআপ)"
              placeholderTextColor="#94A3B8"
              autoFocus
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TouchableOpacity onPress={() => setShowPresetModal(false)}
                style={{ flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: '#F1F5F9', alignItems: 'center' }}>
                <Text style={{ color: '#64748B', fontWeight: '700' }}>বাতিল</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={saveCurrentAsPreset}
                style={{ flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: COLOR, alignItems: 'center' }}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>সেভ করুন</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}
