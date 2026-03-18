import { router } from 'expo-router';
import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, Alert, TextInput, StyleSheet,
} from 'react-native';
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

const COLOR = '#0284C7';
const A4_L = { w: 842, h: 595 };
const A4_P = { w: 595, h: 842 };

type NUpMode = '2-up' | '3-up' | '4-up' | 'custom' | 'booklet' | '4-up-booklet';
type FourUpLayout = '2x2' | '4_horizontal' | '4_vertical';
type Orientation = 'landscape' | 'portrait';
type Arrangement = 'horizontal' | 'vertical';
type PresetType = 'Z' | 'N' | 'Rev-Z' | 'Rev-N' | 'Snake-Z' | 'Snake-N';

interface GridPos { r: number; c: number; }

function buildCellOrder(type: PresetType, rows: number, cols: number): GridPos[] {
  const total = rows * cols;
  const order: GridPos[] = [];
  for (let i = 0; i < total; i++) {
    let r = 0, c = 0;
    if (type === 'Z') { r = Math.floor(i / cols); c = i % cols; }
    else if (type === 'N') { c = Math.floor(i / rows); r = i % rows; }
    else if (type === 'Rev-Z') { r = Math.floor(i / cols); c = cols - 1 - (i % cols); }
    else if (type === 'Rev-N') { c = cols - 1 - Math.floor(i / rows); r = i % rows; }
    else if (type === 'Snake-Z') {
      r = Math.floor(i / cols);
      c = r % 2 === 0 ? i % cols : cols - 1 - (i % cols);
    } else if (type === 'Snake-N') {
      c = Math.floor(i / rows);
      r = c % 2 === 0 ? i % rows : rows - 1 - (i % rows);
    }
    order.push({ r, c });
  }
  return order;
}

function cellOrderToString(order: GridPos[], rows: number, cols: number): string {
  const total = rows * cols;
  const grid = new Array(total).fill(0);
  order.forEach((pos, seqIdx) => {
    const gridIdx = pos.r * cols + pos.c;
    if (gridIdx >= 0 && gridIdx < total) grid[gridIdx] = seqIdx + 1;
  });
  return grid.join(', ');
}

function getBookletSpreads(count: number): { left: number; right: number }[] {
  const spreads = [];
  const sheets = count / 4;
  for (let s = 0; s < sheets; s++) {
    spreads.push({ left: count - 1 - 2 * s, right: 2 * s });
    spreads.push({ left: 2 * s + 1, right: count - 2 - 2 * s });
  }
  return spreads;
}

function build4UpChunks(n: number): number[][] {
  let padded = n;
  while (padded % 8 !== 0) padded++;
  const allSpreads: { l: number; r: number }[] = [];
  const sheets = padded / 4;
  for (let s = 0; s < sheets; s++) {
    allSpreads.push({ l: padded - 1 - 2 * s, r: 2 * s });
    allSpreads.push({ l: 2 * s + 1, r: padded - 2 - 2 * s });
  }
  const half = allSpreads.length / 2;
  const A = allSpreads.slice(0, half);
  const B = allSpreads.slice(half);
  return A.map((a, i) => [a.l, a.r, B[i].l, B[i].r]);
}

export default function NUpScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const { colors } = useTheme();
  const countPages = usePdfjsPageCount();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const pendingUri = useRef<string | null>(null);
  const pendingName = useRef<string | null>(null);
  const [mode, setMode] = useState<NUpMode>('2-up');
  const [orientation, setOrientation] = useState<Orientation>('landscape');
  const [arrangement, setArrangement] = useState<Arrangement>('horizontal');
  const [fourUpLayout, setFourUpLayout] = useState<FourUpLayout>('2x2');

  const [customRows, setCustomRows] = useState(2);
  const [customCols, setCustomCols] = useState(2);
  const [cellOrder, setCellOrder] = useState<GridPos[]>(() => buildCellOrder('Z', 2, 2));
  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [manualSeq, setManualSeq] = useState('1, 2, 3, 4');

  const [phase, setPhase] = useState<'idle' | 'processing' | 'result' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [outB64, setOutB64] = useState('');
  const [outName, setOutName] = useState('');

  const resetCellOrder = useCallback((rows: number, cols: number) => {
    const order = buildCellOrder('Z', rows, cols);
    setCellOrder(order);
    setSelectedCell(null);
    setManualSeq(cellOrderToString(order, rows, cols));
  }, []);

  const applyPreset = (type: PresetType) => {
    const order = buildCellOrder(type, customRows, customCols);
    setCellOrder(order);
    setSelectedCell(null);
    setManualSeq(cellOrderToString(order, customRows, customCols));
  };

  const handleCellTap = (r: number, c: number) => {
    const idx = cellOrder.findIndex(pos => pos.r === r && pos.c === c);
    if (selectedCell === null) {
      setSelectedCell(idx);
    } else {
      if (selectedCell !== idx) {
        const newOrder = [...cellOrder];
        const tmp = newOrder[selectedCell];
        newOrder[selectedCell] = newOrder[idx];
        newOrder[idx] = tmp;
        setCellOrder(newOrder);
        setManualSeq(cellOrderToString(newOrder, customRows, customCols));
      }
      setSelectedCell(null);
    }
  };

  const handleManualInput = (val: string) => {
    setManualSeq(val);
    const parts = val.split(/[,\s]+/).filter(s => s !== '').map(s => parseInt(s, 10));
    const total = customRows * customCols;
    if (parts.length === total) {
      const unique = new Set(parts);
      const inRange = parts.every(p => p >= 1 && p <= total);
      if (unique.size === total && inRange) {
        const newOrder = new Array(total).fill(null);
        parts.forEach((pageNum, gridIdx) => {
          const r = Math.floor(gridIdx / customCols);
          const c = gridIdx % customCols;
          newOrder[pageNum - 1] = { r, c };
        });
        setCellOrder(newOrder);
      }
    }
  };

  const loadFile = async (uri: string, name: string) => {
    setFile({ name, uri });
    setPhase('idle');
    setNumPages(0);
    try {
      const bytes = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(name);
      setNumPages(await countPages(bytes, password));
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

  usePreloadedFile(loadFile);

  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (!r.canceled) {
      const asset = r.assets[0];
      await loadFile(asset.uri, asset.name);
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
      setNumPages(n);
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

  const getGridConfig = (): { cols: number; rows: number } => {
    if (mode === '2-up') return arrangement === 'horizontal' ? { cols: 2, rows: 1 } : { cols: 1, rows: 2 };
    if (mode === '3-up') return arrangement === 'horizontal' ? { cols: 3, rows: 1 } : { cols: 1, rows: 3 };
    if (mode === '4-up') {
      if (fourUpLayout === '2x2') return { cols: 2, rows: 2 };
      if (fourUpLayout === '4_horizontal') return { cols: 4, rows: 1 };
      return { cols: 1, rows: 4 };
    }
    return { cols: customCols, rows: customRows };
  };

  const getModeLabel = (): string => {
    if (mode === '2-up') return '2-Up';
    if (mode === '3-up') return '3-Up';
    if (mode === '4-up') return fourUpLayout === '2x2' ? '4-Up (2×2)' : fourUpLayout === '4_horizontal' ? '4-Up (4H)' : '4-Up (4V)';
    if (mode === 'booklet') return 'Booklet';
    if (mode === '4-up-booklet') return '4-Up Booklet';
    return `Custom (${customRows}×${customCols})`;
  };

  const previewChunks = useMemo((): { pages: number[]; label: string }[] => {
    if (numPages === 0) return [];
    const n = numPages;

    if (mode === 'booklet') {
      let padded = n;
      while (padded % 4 !== 0) padded++;
      const spreads = getBookletSpreads(padded);
      return spreads.map((s, i) => {
        const physicalSheet = Math.ceil((i + 1) / 2);
        const side = (i + 1) % 2 === 1 ? 'Front' : 'Back';
        return {
          pages: [s.left + 1, s.right + 1],
          label: `শীট ${physicalSheet} (${side})`,
        };
      });
    }

    if (mode === '4-up-booklet') {
      const chunks = build4UpChunks(n);
      return chunks.map((chunk, i) => {
        const physicalSheet = Math.ceil((i + 1) / 2);
        const side = (i + 1) % 2 === 1 ? 'Front' : 'Back';
        return {
          pages: chunk.map(p => p + 1),
          label: `শীট ${physicalSheet} (${side})`,
        };
      });
    }

    const { cols, rows } = getGridConfig();
    const perSheet = cols * rows;
    const chunks: { pages: number[]; label: string }[] = [];
    for (let i = 0; i < n; i += perSheet) {
      const pages: number[] = [];
      for (let j = 0; j < perSheet; j++) {
        pages.push(i + j + 1 <= n ? i + j + 1 : 0);
      }
      chunks.push({ pages, label: `শীট ${chunks.length + 1}` });
    }
    return chunks;
  }, [numPages, mode, orientation, arrangement, fourUpLayout, customRows, customCols, cellOrder]);

  const seqAtCell = (r: number, c: number) =>
    cellOrder.findIndex(pos => pos.r === r && pos.c === c);

  const btnStyle = (active: boolean): any => ({
    flex: 1, padding: 10, borderRadius: 8, borderWidth: 1.5,
    borderColor: active ? COLOR : colors.cardBorder,
    backgroundColor: active ? COLOR + '14' : colors.chip,
    alignItems: 'center' as const,
  });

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

      if (mode === 'booklet') {
        let padded = n;
        while (padded % 4 !== 0) padded++;
        const spreads = getBookletSpreads(padded);
        const totalSheets = spreads.length;
        setStatus(`${n} পেজ → ${totalSheets} শীটে Booklet সাজানো হচ্ছে...`);
        setProgress(15); await new Promise(r => setTimeout(r, 0));

        for (let i = 0; i < spreads.length; i++) {
          const { left, right } = spreads[i];
          const pw = left < n ? srcPages[left].getWidth() : (srcPages[0]?.getWidth() ?? 595);
          const ph = left < n ? srcPages[left].getHeight() : (srcPages[0]?.getHeight() ?? 842);
          const sheet = out.addPage([pw * 2, ph]);
          if (left < n) {
            const [e] = await out.embedPages([srcPages[left]]);
            sheet.drawPage(e, { x: 0, y: 0, width: pw, height: ph });
          }
          if (right < n) {
            const [e] = await out.embedPages([srcPages[right]]);
            sheet.drawPage(e, { x: pw, y: 0, width: pw, height: ph });
          }
          const pct = 15 + Math.round(((i + 1) / spreads.length) * 70);
          setProgress(Math.min(85, pct));
          setStatus(`শীট ${Math.ceil((i + 1) / 2)} (${(i + 1) % 2 === 1 ? 'Front' : 'Back'}) তৈরি হচ্ছে`);
          await new Promise(r => setTimeout(r, 0));
        }

      } else if (mode === '4-up-booklet') {
        const chunks = build4UpChunks(n);
        const totalSheets = chunks.length;
        const PW = A4_L.w; const PH = A4_L.h;
        const cellW = PW / 2; const cellH = PH / 2;
        const quadrant = [[0, PH / 2], [PW / 2, PH / 2], [0, 0], [PW / 2, 0]];
        setStatus(`${n} পেজ → ${totalSheets} শীটে 4-Up Booklet সাজানো হচ্ছে...`);
        setProgress(15); await new Promise(r => setTimeout(r, 0));

        for (let i = 0; i < chunks.length; i++) {
          const sheet = out.addPage([PW, PH]);
          for (let j = 0; j < 4; j++) {
            const pageIdx = chunks[i][j];
            if (pageIdx < n) {
              const [e] = await out.embedPages([srcPages[pageIdx]]);
              const scale = Math.min(cellW / e.width, cellH / e.height) * 0.95;
              const w = e.width * scale; const h = e.height * scale;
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

      } else {
        const sheet = orientation === 'landscape' ? A4_L : A4_P;
        const PAGE_W = sheet.w; const PAGE_H = sheet.h;
        const { cols, rows } = getGridConfig();
        const cellW = PAGE_W / cols; const cellH = PAGE_H / rows;
        const perSheet = cols * rows;
        const totalSheets = Math.ceil(n / perSheet);

        setProgress(15);
        setStatus(`${n} পেজ → ${totalSheets} শীটে ${getModeLabel()} সাজানো হচ্ছে...`);
        await new Promise(r => setTimeout(r, 0));

        if (mode === 'custom') {
          for (let sheetIdx = 0; sheetIdx < totalSheets; sheetIdx++) {
            const outPage = out.addPage([PAGE_W, PAGE_H]);
            const base = sheetIdx * perSheet;
            for (let seqIdx = 0; seqIdx < perSheet; seqIdx++) {
              const docIdx = base + seqIdx;
              if (docIdx >= n) continue;
              const pos = cellOrder[seqIdx];
              const [emb] = await out.embedPages([srcPages[docIdx]]);
              const scale = Math.min(cellW / emb.width, cellH / emb.height) * 0.95;
              const w = emb.width * scale; const h = emb.height * scale;
              const x = pos.c * cellW + (cellW - w) / 2;
              const y = (rows - 1 - pos.r) * cellH + (cellH - h) / 2;
              outPage.drawPage(emb, { x, y, width: w, height: h });
            }
            setProgress(Math.min(85, 15 + Math.round(((sheetIdx + 1) / totalSheets) * 70)));
            setStatus(`শীট ${sheetIdx + 1}/${totalSheets} তৈরি হচ্ছে`);
            await new Promise(r => setTimeout(r, 0));
          }
        } else {
          const isHoriz = arrangement === 'horizontal';
          for (let i = 0; i < n; i += perSheet) {
            const outPage = out.addPage([PAGE_W, PAGE_H]);
            for (let j = 0; j < perSheet && i + j < n; j++) {
              let col: number, row: number;
              if (mode === '4-up' && fourUpLayout === '2x2') {
                col = j % 2; row = Math.floor(j / 2);
              } else if (mode === '4-up' && fourUpLayout === '4_horizontal') {
                col = j; row = 0;
              } else if (mode === '4-up' && fourUpLayout === '4_vertical') {
                col = 0; row = j;
              } else {
                col = isHoriz ? j % cols : Math.floor(j / rows);
                row = isHoriz ? Math.floor(j / cols) : j % rows;
              }
              const [emb] = await out.embedPages([srcPages[i + j]]);
              const scale = Math.min(cellW / emb.width, cellH / emb.height) * 0.95;
              const w = emb.width * scale; const h = emb.height * scale;
              const x = col * cellW + (cellW - w) / 2;
              const y = (rows - 1 - row) * cellH + (cellH - h) / 2;
              outPage.drawPage(emb, { x, y, width: w, height: h });
            }
            setProgress(Math.min(85, 15 + Math.round(((i + perSheet) / n) * 70)));
            setStatus(`শীট ${Math.floor(i / perSheet) + 1}/${totalSheets} তৈরি হচ্ছে`);
            await new Promise(r => setTimeout(r, 0));
          }
        }
      }

      setProgress(90); setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outBytes = await out.saveAsBase64();
      const key = mode === 'custom' ? `custom_${customRows}x${customCols}` : mode;
      const name = `${key}_${file.name}`;
      setOutB64(outBytes); setOutName(name);
      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || 'N-Up তৈরি করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const startOver = () => {
    setFile(null); setNumPages(0); setPhase('idle');
    setProgress(0); setStatus(''); setError('');
  };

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
        <ProgressView progress={progress} statusText={status} label="N-Up তৈরি হচ্ছে..." accentColor={COLOR} />
      )}
      {phase === 'result' && (
        <ResultView
          title="N-Up সম্পন্ন!"
          subtitle={`${getModeLabel()} লেআউটে তৈরি হয়েছে`}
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
          <Text style={s.desc}>একটি শীটে একাধিক পেজ সাজিয়ে কাগজ বাঁচান বা বুকলেট তৈরি করুন</Text>
          <FilePicker
            onPick={pickFile}
            color={COLOR}
            fileName={file ? `${file.name}${numPages > 0 ? ` (${numPages} পেজ)` : ''}` : undefined}
          />

          {/* Mode Selector */}
          <SectionCard>
            <Text style={s.label}>মোড বেছে নিন</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(
                [
                  { id: '2-up', label: '2-Up' },
                  { id: '3-up', label: '3-Up' },
                  { id: '4-up', label: '4-Up' },
                  { id: 'custom', label: 'Custom' },
                  { id: 'booklet', label: '📖 Booklet' },
                  { id: '4-up-booklet', label: '📚 4-Up Booklet' },
                ] as { id: NUpMode; label: string }[]
              ).map(m => (
                <TouchableOpacity
                  key={m.id}
                  onPress={() => setMode(m.id)}
                  style={{
                    paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20,
                    borderWidth: 1.5,
                    borderColor: mode === m.id ? COLOR : colors.cardBorder,
                    backgroundColor: mode === m.id ? COLOR + '14' : colors.chip,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '700', color: mode === m.id ? COLOR : colors.textSub }}>
                    {m.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </SectionCard>

          {/* 2-Up / 3-Up options */}
          {(mode === '2-up' || mode === '3-up') && (
            <>
              <SectionCard>
                <Text style={s.label}>শীটের Orientation</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['landscape', 'portrait'] as Orientation[]).map(o => (
                    <TouchableOpacity key={o} onPress={() => setOrientation(o)} style={btnStyle(orientation === o)}>
                      <Text style={{ fontSize: 16 }}>{o === 'landscape' ? '📋' : '📄'}</Text>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: orientation === o ? COLOR : colors.textSub, marginTop: 2 }}>
                        {o === 'landscape' ? 'Landscape' : 'Portrait'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </SectionCard>
              <SectionCard>
                <Text style={s.label}>পেজ সাজানোর ধরন</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity onPress={() => setArrangement('horizontal')} style={btnStyle(arrangement === 'horizontal')}>
                    <Text style={{ fontSize: 16 }}>→</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: arrangement === 'horizontal' ? COLOR : colors.textSub, marginTop: 2 }}>Horizontal</Text>
                    <Text style={{ fontSize: 10, color: colors.textMuted }}>পাশাপাশি</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setArrangement('vertical')} style={btnStyle(arrangement === 'vertical')}>
                    <Text style={{ fontSize: 16 }}>↓</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: arrangement === 'vertical' ? COLOR : colors.textSub, marginTop: 2 }}>Vertical</Text>
                    <Text style={{ fontSize: 10, color: colors.textMuted }}>উপর-নিচে</Text>
                  </TouchableOpacity>
                </View>
              </SectionCard>
            </>
          )}

          {/* 4-Up options */}
          {mode === '4-up' && (
            <>
              <SectionCard>
                <Text style={s.label}>4-Up লেআউট</Text>
                {[
                  { key: '2x2' as FourUpLayout, label: '2×2 Grid', desc: '২ সারি × ২ কলাম — সবচেয়ে সাধারণ', icon: '⬛⬛\n⬛⬛' },
                  { key: '4_horizontal' as FourUpLayout, label: '4 Horizontal', desc: '৪টি পেজ একই সারিতে পাশাপাশি', icon: '⬛⬛⬛⬛' },
                  { key: '4_vertical' as FourUpLayout, label: '4 Vertical', desc: '৪টি পেজ একই কলামে উপর-নিচে', icon: '⬛\n⬛\n⬛\n⬛' },
                ].map(l => (
                  <TouchableOpacity
                    key={l.key}
                    onPress={() => setFourUpLayout(l.key)}
                    style={{
                      flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 10,
                      borderWidth: 1.5, borderColor: fourUpLayout === l.key ? COLOR : colors.cardBorder,
                      backgroundColor: fourUpLayout === l.key ? COLOR + '14' : colors.chip, marginBottom: 8,
                    }}
                    activeOpacity={0.7}
                  >
                    <View style={{
                      width: 44, height: 44, borderRadius: 8,
                      backgroundColor: fourUpLayout === l.key ? COLOR + '20' : colors.cardBorder,
                      alignItems: 'center', justifyContent: 'center', marginRight: 12,
                    }}>
                      <Text style={{ fontSize: 9, color: fourUpLayout === l.key ? COLOR : colors.textSub, textAlign: 'center' }}>{l.icon}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: '700', color: fourUpLayout === l.key ? COLOR : colors.text }}>{l.label}</Text>
                      <Text style={{ fontSize: 12, color: colors.textMuted }}>{l.desc}</Text>
                    </View>
                    {fourUpLayout === l.key && <Text style={{ color: COLOR, fontSize: 18 }}>✓</Text>}
                  </TouchableOpacity>
                ))}
              </SectionCard>
              <SectionCard>
                <Text style={s.label}>শীটের Orientation</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['landscape', 'portrait'] as Orientation[]).map(o => (
                    <TouchableOpacity key={o} onPress={() => setOrientation(o)} style={btnStyle(orientation === o)}>
                      <Text style={{ fontSize: 16 }}>{o === 'landscape' ? '📋' : '📄'}</Text>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: orientation === o ? COLOR : colors.textSub, marginTop: 2 }}>
                        {o === 'landscape' ? 'Landscape' : 'Portrait'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </SectionCard>
            </>
          )}

          {/* Booklet options */}
          {mode === 'booklet' && (
            <SectionCard>
              <View style={{ backgroundColor: colors.sectionHeader, borderRadius: 10, padding: 12, borderLeftWidth: 3, borderLeftColor: COLOR }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 6 }}>📖 Saddle Stitch Booklet</Text>
                <Text style={{ fontSize: 12, color: colors.textSub, marginBottom: 8 }}>
                  পেজগুলো Printer Imposition-এ সাজানো হবে — প্রিন্ট করে মাঝখান থেকে ভাঁজ করলে বই হবে।
                </Text>
                <Text style={{ fontSize: 11, color: colors.textMuted }}>
                  📌 পেজ সংখ্যা ৪-এর গুণিতক না হলে ফাঁকা পেজ যোগ হয়{'\n'}
                  📌 Duplex প্রিন্ট করুন (Short Edge flip){'\n'}
                  📌 শীটগুলো একসাথে মাঝখান থেকে ভাঁজ করুন
                </Text>
              </View>
              <View style={{ marginTop: 10, gap: 6 }}>
                {numPages > 0 && [0, 1].map(i => {
                  const padded = Math.ceil(numPages / 4) * 4;
                  const totalSheets = padded / 4;
                  if (i === 0) return (
                    <View key={i} style={{ flexDirection: 'row', borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: colors.cardBorder }}>
                      <View style={{ flex: 1, backgroundColor: COLOR + '14', padding: 10, alignItems: 'center' }}>
                        <Text style={{ fontSize: 16, fontWeight: '800', color: COLOR }}>{padded}</Text>
                        <Text style={{ fontSize: 9, color: colors.textSub, marginTop: 2 }}>পেজ {padded} (শেষ)</Text>
                      </View>
                      <View style={{ width: 2, backgroundColor: COLOR + '40' }} />
                      <View style={{ flex: 1, backgroundColor: COLOR + '08', padding: 10, alignItems: 'center' }}>
                        <Text style={{ fontSize: 16, fontWeight: '800', color: COLOR }}>1</Text>
                        <Text style={{ fontSize: 9, color: colors.textSub, marginTop: 2 }}>পেজ ১ (প্রথম)</Text>
                      </View>
                      <View style={{ width: 60, justifyContent: 'center', paddingHorizontal: 8 }}>
                        <Text style={{ fontSize: 9, color: colors.textMuted, textAlign: 'center' }}>শীট ১ Front</Text>
                      </View>
                    </View>
                  );
                  return (
                    <View key={i} style={{ flexDirection: 'row', borderRadius: 8, overflow: 'hidden', borderWidth: 1, borderColor: colors.cardBorder }}>
                      <View style={{ flex: 1, backgroundColor: COLOR + '08', padding: 10, alignItems: 'center' }}>
                        <Text style={{ fontSize: 16, fontWeight: '800', color: COLOR }}>2</Text>
                        <Text style={{ fontSize: 9, color: colors.textSub, marginTop: 2 }}>পেজ ২</Text>
                      </View>
                      <View style={{ width: 2, backgroundColor: COLOR + '40' }} />
                      <View style={{ flex: 1, backgroundColor: COLOR + '14', padding: 10, alignItems: 'center' }}>
                        <Text style={{ fontSize: 16, fontWeight: '800', color: COLOR }}>{padded - 1}</Text>
                        <Text style={{ fontSize: 9, color: colors.textSub, marginTop: 2 }}>পেজ {padded - 1}</Text>
                      </View>
                      <View style={{ width: 60, justifyContent: 'center', paddingHorizontal: 8 }}>
                        <Text style={{ fontSize: 9, color: colors.textMuted, textAlign: 'center' }}>শীট ১ Back</Text>
                      </View>
                    </View>
                  );
                })}
                <Text style={{ fontSize: 11, color: colors.textMuted, textAlign: 'center' }}>... এভাবে চলবে</Text>
              </View>
            </SectionCard>
          )}

          {/* 4-Up Booklet options */}
          {mode === '4-up-booklet' && (
            <SectionCard>
              <View style={{ backgroundColor: colors.sectionHeader, borderRadius: 10, padding: 12, borderLeftWidth: 3, borderLeftColor: COLOR }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 6 }}>📚 4-Up Booklet (Nested)</Text>
                <Text style={{ fontSize: 12, color: colors.textSub, marginBottom: 8 }}>
                  প্রতিটি শীটে ২×২ গ্রিডে ৪টি পেজ — Nested Imposition। কেটে ভেতরে ঢোকালে বই হয়।
                </Text>
                <Text style={{ fontSize: 11, color: colors.textMuted }}>
                  📌 পেজ সংখ্যা ৮-এর গুণিতক না হলে ফাঁকা পেজ যোগ হয়{'\n'}
                  📌 Duplex প্রিন্ট করুন (Short Edge flip){'\n'}
                  📌 অনুভূমিকভাবে কেটে নিচের স্তুপ উপরেরটার ভেতরে রাখুন, তারপর ভাঁজ করুন
                </Text>
              </View>
              <View style={{ marginTop: 10, flexDirection: 'row', gap: 4 }}>
                {['Top-Left\n(শেষ পেজ)', 'Top-Right\n(প্রথম পেজ)', 'Bottom-Left\n(ভেতরের শেষ)', 'Bottom-Right\n(ভেতরের প্রথম)'].map((label, i) => (
                  <View key={i} style={{
                    flex: 1, borderWidth: 1, borderColor: colors.cardBorder, borderRadius: 6,
                    padding: 6, alignItems: 'center', backgroundColor: colors.chip,
                  }}>
                    <Text style={{ fontSize: 9, color: colors.textSub, textAlign: 'center' }}>{label}</Text>
                  </View>
                ))}
              </View>
            </SectionCard>
          )}

          {/* Custom mode options */}
          {mode === 'custom' && (
            <>
              <SectionCard>
                <Text style={s.label}>গ্রিড সাইজ (Row × Col)</Text>
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 10 }}>
                  {[
                    { label: 'সারি (Rows)', val: customRows, set: setCustomRows },
                    { label: 'কলাম (Cols)', val: customCols, set: setCustomCols },
                  ].map((item, idx) => (
                    <React.Fragment key={idx}>
                      {idx === 1 && <Text style={{ fontSize: 20, color: colors.textMuted, marginTop: 16 }}>×</Text>}
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 11, color: colors.textSub, marginBottom: 4 }}>{item.label}</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <TouchableOpacity
                            onPress={() => { const v = Math.max(1, item.val - 1); item.set(v); resetCellOrder(idx === 0 ? v : customRows, idx === 1 ? v : customCols); }}
                            style={s.counterBtn}>
                            <Text style={s.counterBtnText}>−</Text>
                          </TouchableOpacity>
                          <Text style={{ fontSize: 20, fontWeight: '700', color: COLOR, minWidth: 24, textAlign: 'center' }}>{item.val}</Text>
                          <TouchableOpacity
                            onPress={() => { const v = Math.min(6, item.val + 1); item.set(v); resetCellOrder(idx === 0 ? v : customRows, idx === 1 ? v : customCols); }}
                            style={s.counterBtn}>
                            <Text style={s.counterBtnText}>+</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    </React.Fragment>
                  ))}
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {([[2, 2], [2, 3], [3, 2], [3, 3], [2, 4], [4, 2]] as [number, number][]).map(([r, c]) => (
                    <TouchableOpacity
                      key={`${r}x${c}`}
                      onPress={() => { setCustomRows(r); setCustomCols(c); resetCellOrder(r, c); }}
                      style={{
                        paddingVertical: 5, paddingHorizontal: 10, borderRadius: 6,
                        borderWidth: 1,
                        borderColor: customRows === r && customCols === c ? COLOR : colors.cardBorder,
                        backgroundColor: customRows === r && customCols === c ? COLOR + '14' : colors.chip,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '600', color: customRows === r && customCols === c ? COLOR : colors.textSub }}>{r}×{c}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </SectionCard>

              <SectionCard>
                <Text style={s.label}>সিকোয়েন্স প্রিসেট</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {(['Z', 'N', 'Rev-Z', 'Rev-N', 'Snake-Z', 'Snake-N'] as PresetType[]).map(p => (
                    <TouchableOpacity key={p} onPress={() => applyPreset(p)}
                      style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8,
                        backgroundColor: COLOR + '14', borderWidth: 1, borderColor: COLOR + '40' }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: COLOR }}>{p}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={{ marginTop: 8, backgroundColor: colors.sectionHeader, borderRadius: 8, padding: 8 }}>
                  <Text style={{ fontSize: 11, color: colors.textSub }}>
                    Z: বাম→ডান, উপর→নিচে  •  N: উপর→নিচে, বাম→ডানে{'\n'}
                    Rev-Z: ডান→বামে  •  Rev-N: ডান কলাম→বামে{'\n'}
                    Snake-Z: সারিতে জিগজ্যাগ  •  Snake-N: কলামে জিগজ্যাগ
                  </Text>
                </View>
              </SectionCard>

              <SectionCard>
                <Text style={s.label}>গ্রিড প্রিভিউ — ট্যাপ করে পেজ সোয়াপ করুন</Text>
                {selectedCell !== null && (
                  <View style={{ backgroundColor: '#FEF9C3', borderRadius: 8, padding: 8, marginBottom: 8 }}>
                    <Text style={{ fontSize: 12, color: '#854D0E', textAlign: 'center' }}>
                      পেজ {selectedCell + 1} সিলেক্ট — অন্য সেলে ট্যাপ করুন সোয়াপ করতে
                    </Text>
                  </View>
                )}
                <View style={{ alignSelf: 'center' }}>
                  {Array.from({ length: customRows }, (_, r) => (
                    <View key={r} style={{ flexDirection: 'row' }}>
                      {Array.from({ length: customCols }, (_, c) => {
                        const seqIdx = seqAtCell(r, c);
                        const isSelected = selectedCell === seqIdx;
                        return (
                          <TouchableOpacity
                            key={c}
                            onPress={() => handleCellTap(r, c)}
                            style={{
                              width: 52, height: 52, margin: 3, borderRadius: 8,
                              borderWidth: isSelected ? 2.5 : 1.5,
                              borderColor: isSelected ? '#F59E0B' : COLOR + '60',
                              backgroundColor: isSelected ? '#FEF9C3' : COLOR + '10',
                              alignItems: 'center', justifyContent: 'center',
                            }}
                            activeOpacity={0.7}
                          >
                            <Text style={{ fontSize: 16, fontWeight: '800', color: isSelected ? '#92400E' : COLOR }}>
                              {seqIdx + 1}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ))}
                </View>
              </SectionCard>

              <SectionCard>
                <Text style={s.label}>ম্যানুয়াল সিকোয়েন্স ইনপুট</Text>
                <TextInput
                  value={manualSeq}
                  onChangeText={handleManualInput}
                  style={[s.input, { fontFamily: 'monospace' }]}
                  placeholder={`উদাহরণ: 1, 2, 3, 4 (মোট ${customRows * customCols}টি সংখ্যা)`}
                  placeholderTextColor={colors.textMuted}
                  keyboardType="default"
                />
                <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 6 }}>
                  গ্রিডের বাম-উপর থেকে ডান-নিচে পেজ নম্বর লিখুন — কমা দিয়ে আলাদা করুন
                </Text>
              </SectionCard>

              <SectionCard>
                <Text style={s.label}>শীটের Orientation</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['landscape', 'portrait'] as Orientation[]).map(o => (
                    <TouchableOpacity key={o} onPress={() => setOrientation(o)} style={btnStyle(orientation === o)}>
                      <Text style={{ fontSize: 16 }}>{o === 'landscape' ? '📋' : '📄'}</Text>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: orientation === o ? COLOR : colors.textSub, marginTop: 2 }}>
                        {o === 'landscape' ? 'Landscape' : 'Portrait'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </SectionCard>
            </>
          )}

          {/* ─── Schematic Preview ─── */}
          {numPages > 0 && previewChunks.length > 0 && (
            <SectionCard>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <Text style={s.label}>পেজ বিন্যাস প্রিভিউ</Text>
                <View style={{ backgroundColor: COLOR + '14', borderRadius: 12, paddingVertical: 3, paddingHorizontal: 8 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: COLOR }}>মোট {previewChunks.length} শীট</Text>
                </View>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 10, paddingBottom: 4 }}>
                  {previewChunks.slice(0, 12).map((chunk, idx) => (
                    <View key={idx} style={{ alignItems: 'center' }}>
                      <View style={{
                        width: 72, borderRadius: 6,
                        backgroundColor: colors.card,
                        borderWidth: 1, borderColor: colors.cardBorder,
                        padding: 4,
                        aspectRatio: mode === 'booklet' || mode === '4-up-booklet' ? 1.414 : (orientation === 'landscape' ? 1.414 : 1 / 1.414),
                        flexWrap: 'wrap',
                        flexDirection: 'row',
                      }}>
                        {chunk.pages.map((pg, pIdx) => (
                          <View
                            key={pIdx}
                            style={{
                              width: `${100 / (mode === 'booklet' ? 2 : mode === '4-up-booklet' ? 2 : getGridConfig().cols)}%`,
                              height: `${100 / (mode === 'booklet' ? 1 : mode === '4-up-booklet' ? 2 : getGridConfig().rows)}%`,
                              alignItems: 'center',
                              justifyContent: 'center',
                              backgroundColor: pg === 0 ? 'transparent' : COLOR + '18',
                              borderWidth: pg === 0 ? 1 : 0,
                              borderColor: colors.cardBorder,
                              borderStyle: 'dashed',
                              borderRadius: 2,
                            }}
                          >
                            <Text style={{ fontSize: 8, fontWeight: '700', color: pg === 0 ? colors.textMuted : COLOR }}>
                              {pg === 0 ? '—' : pg > numPages ? 'B' : pg}
                            </Text>
                          </View>
                        ))}
                      </View>
                      <Text style={{ fontSize: 9, color: colors.textMuted, marginTop: 4, textAlign: 'center', maxWidth: 72 }}>
                        {chunk.label}
                      </Text>
                    </View>
                  ))}
                  {previewChunks.length > 12 && (
                    <View style={{ alignItems: 'center', justifyContent: 'center', width: 60 }}>
                      <Text style={{ fontSize: 12, color: colors.textMuted }}>+{previewChunks.length - 12}</Text>
                      <Text style={{ fontSize: 10, color: colors.textMuted }}>আরও</Text>
                    </View>
                  )}
                </View>
              </ScrollView>
              <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 6 }}>
                * B = ফাঁকা পেজ (padding), — = খালি ঘর
              </Text>
            </SectionCard>
          )}

          {file && (
            <TouchableOpacity style={[s.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
              <Text style={s.actionBtnText}>{getModeLabel()} তৈরি করুন</Text>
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
  input: {
    borderWidth: 1.5, borderColor: colors.inputBorder, borderRadius: 8,
    padding: 10, fontSize: 14, color: colors.text, backgroundColor: colors.input,
  },
  actionBtn: {
    padding: 16, borderRadius: 12, alignItems: 'center', marginTop: 8, marginBottom: 20,
  },
  actionBtnText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  counterBtn: { width: 32, height: 32, borderRadius: 8, backgroundColor: colors.cardBorder, alignItems: 'center', justifyContent: 'center' },
  counterBtnText: { fontSize: 18, color: colors.text },
});
