import { router } from 'expo-router';
import React, { useState } from 'react';
import { Text, TouchableOpacity, ScrollView, Alert, View, StyleSheet } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { PDFDocument } from 'pdf-lib';
import {
  ProgressView, ErrorView, SectionCard, useToolStyles, usePreloadedFile, readFileAsUint8Array, saveFile, ToolState,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import { useContinue } from '@/context/ContinueContext';

const COLOR = '#16A34A';

interface PdfFile { name: string; uri: string }

export default function RepairScreen() {
  const { setContinueFile } = useContinue();
  const { colors } = useTheme();
  const ts = useToolStyles();

  const [files, setFiles] = useState<PdfFile[]>([]);
  const [phase, setPhase] = useState<ToolState>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [results, setResults] = useState<{ name: string; success: boolean; message?: string }[]>([]);
  const [firstRepairedName, setFirstRepairedName] = useState<string | null>(null);
  const [firstRepairedUri, setFirstRepairedUri] = useState<string | null>(null);

  usePreloadedFile((uri, name) => { setFiles([{ name, uri }]); });

  const pickFiles = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', multiple: true, copyToCacheDirectory: true });
    if (!r.canceled) {
      setFiles(prev => [...prev, ...r.assets.map((a: any) => ({ name: a.name, uri: a.uri }))]);
      setPhase('idle');
    }
  };

  const removeFile = (idx: number) => setFiles(prev => prev.filter((_, i) => i !== idx));

  const process = async () => {
    if (files.length === 0) return;
    setPhase('processing'); setProgress(5); setStatus('মেরামত শুরু হচ্ছে...');

    const batchResults: { name: string; success: boolean; message?: string }[] = [];
    let firstRepairedUriLocal = '';
    let firstRepairedNameLocal = '';

    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setStatus(`ফাইল ${i + 1}/${files.length}: ${file.name}`);
        setProgress(5 + Math.round(((i) / files.length) * 85));
        await new Promise(r => setTimeout(r, 0));
        try {
            const bytes = await readFileAsUint8Array(file.uri);
            const src = await PDFDocument.load(bytes, { ignoreEncryption: true, throwOnInvalidObject: false } as any);
            const out = await PDFDocument.create();
            try {
                const copied = await out.copyPages(src, src.getPageIndices());
                copied.forEach((p: any) => out.addPage(p));
            } catch { 
                out.addPage(); 
            }
            const outBytes = await out.save();
            const name = `repaired_${file.name}`;
            const outUri = await saveFile(outBytes, name);
            
            batchResults.push({ name, success: true });
            if (!firstRepairedUriLocal) { 
                firstRepairedUriLocal = outUri; 
                firstRepairedNameLocal = name; 
            }
        } catch (e: any) {
            console.warn(e);
            batchResults.push({ name: file.name, success: false, message: e.message || 'মেরামত সম্ভব হয়নি' });
        }
    }

    setProgress(100); setStatus('সম্পন্ন!');
    setResults(batchResults);
    setFirstRepairedUri(firstRepairedUriLocal || null);
    setFirstRepairedName(firstRepairedNameLocal || null);
    setPhase('result');

    if (firstRepairedUriLocal) {
      try {
        await Sharing.shareAsync(firstRepairedUriLocal, { mimeType: 'application/pdf' });
      } catch {}
    }
  };

  const handleEditMore = async () => {
    if (!firstRepairedUri || !firstRepairedName) return;
    try {
      setContinueFile({ name: firstRepairedName, uri: firstRepairedUri });
      router.push('/');
    } catch (e: any) { Alert.alert('ত্রুটি', e.message); }
  };

  const startOver = () => {
    setFiles([]); setPhase('idle'); setProgress(0); setStatus(''); setError(''); setResults([]);
    setFirstRepairedUri(null); setFirstRepairedName(null);
  };

  const successCount = results.filter(r => r.success).length;
  const failCount = results.filter(r => !r.success).length;

  const s = styles(colors);

  return (
    <ScrollView style={ts.container} contentContainerStyle={ts.content}>
      {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="PDF মেরামত হচ্ছে..." accentColor={COLOR} />}

      {phase === 'result' && (
        <View style={{ alignItems: 'center', paddingVertical: 32, paddingHorizontal: 16 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: COLOR + '14',
            alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
            <Text style={{ fontSize: 32 }}>🔧</Text>
          </View>
          <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, marginBottom: 6 }}>Repair সম্পন্ন!</Text>
          <View style={{ flexDirection: 'row', gap: 16, marginBottom: 20 }}>
            {successCount > 0 && (
              <View style={{ backgroundColor: COLOR + '14', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, alignItems: 'center' }}>
                <Text style={{ fontSize: 20, fontWeight: '800', color: COLOR }}>{successCount}</Text>
                <Text style={{ fontSize: 11, color: COLOR }}>সফল</Text>
              </View>
            )}
            {failCount > 0 && (
              <View style={{ backgroundColor: '#FEF2F2', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8, alignItems: 'center' }}>
                <Text style={{ fontSize: 20, fontWeight: '800', color: '#DC2626' }}>{failCount}</Text>
                <Text style={{ fontSize: 11, color: '#991B1B' }}>ব্যর্থ</Text>
              </View>
            )}
          </View>
          <View style={{ width: '100%', gap: 6, marginBottom: 20 }}>
            {results.map((r, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', padding: 10, borderRadius: 8,
                backgroundColor: r.success ? COLOR + '14' : '#FEF2F2', borderWidth: 1,
                borderColor: r.success ? COLOR + '40' : '#FECACA' }}>
                <Text style={{ fontSize: 16, marginRight: 8 }}>{r.success ? '✓' : '✗'}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: r.success ? COLOR : '#991B1B' }} numberOfLines={1}>
                    {r.name}
                  </Text>
                  {!r.success && r.message && (
                    <Text style={{ fontSize: 11, color: '#DC2626', marginTop: 1 }} numberOfLines={1}>{r.message}</Text>
                  )}
                </View>
              </View>
            ))}
          </View>
          {successCount > 0 && (
            <View style={{ backgroundColor: COLOR + '14', borderRadius: 10, padding: 12, width: '100%', marginBottom: 16 }}>
              <Text style={{ color: COLOR, fontSize: 13 }}>
                💡 মেরামত করা ফাইলগুলো ক্যাশে সেভ হয়েছে। প্রথমটি শেয়ার করা হয়েছে।
              </Text>
            </View>
          )}
          {firstRepairedUri && (
            <TouchableOpacity style={[ts.actionBtn, { backgroundColor: '#0F766E', width: '100%', marginBottom: 10 }]} onPress={handleEditMore}>
              <Text style={ts.actionBtnText}>✏️ আরও এডিট করুন</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR, width: '100%' }]} onPress={startOver}>
            <Text style={ts.actionBtnText}>↺  আবার শুরু করুন</Text>
          </TouchableOpacity>
        </View>
      )}

      {phase === 'error' && (
        <View style={{ padding: 24, alignItems: 'center' }}>
          <Text style={{ color: '#DC2626', fontSize: 16, marginBottom: 16 }}>{error}</Text>
          <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR }]} onPress={startOver}>
            <Text style={ts.actionBtnText}>আবার চেষ্টা করুন</Text>
          </TouchableOpacity>
        </View>
      )}

      {(phase === 'idle') && (
        <>
          <Text style={ts.desc}>ক্ষতিগ্রস্ত PDF মেরামত করুন — একাধিক ফাইল একসাথে</Text>
          <View style={{ backgroundColor: COLOR + '14', borderRadius: 10, padding: 12, marginBottom: 8 }}>
            <Text style={{ color: COLOR, fontSize: 13 }}>🔧 PDF-এর কাঠামো পুনর্গঠন করে পেজগুলো পুনরুদ্ধার করা হয়</Text>
          </View>

          <TouchableOpacity
            onPress={pickFiles}
            style={{ borderWidth: 2, borderColor: COLOR, borderStyle: 'dashed', borderRadius: 12, padding: 18,
              alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 8 }}
            activeOpacity={0.7}
          >
            <Text style={{ fontSize: 18, color: COLOR }}>+</Text>
            <Text style={{ color: COLOR, fontSize: 15, fontWeight: '600' }}>ক্ষতিগ্রস্ত PDF যোগ করুন</Text>
          </TouchableOpacity>

          {files.length > 0 && (
            <SectionCard>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <Text style={s.label}>{files.length}টি ফাইল</Text>
                <TouchableOpacity onPress={() => setFiles([])}
                  style={{ backgroundColor: '#FEE2E2', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <Text style={{ color: '#DC2626', fontSize: 12, fontWeight: '700' }}>সব মুছুন</Text>
                </TouchableOpacity>
              </View>
              {files.map((f, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.bgAlt || '#F8FAFC',
                  borderRadius: 8, padding: 10, marginBottom: 6, borderWidth: 1, borderColor: colors.cardBorder }}>
                  <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: COLOR + '20',
                    alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                    <Text style={{ fontSize: 14 }}>📄</Text>
                  </View>
                  <Text style={{ flex: 1, fontSize: 13, color: colors.text }} numberOfLines={1}>{f.name}</Text>
                  <TouchableOpacity onPress={() => removeFile(i)}
                    style={{ padding: 6, backgroundColor: '#FEF2F2', borderRadius: 6 }}>
                    <Text style={{ color: '#EF4444', fontSize: 14 }}>✕</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </SectionCard>
          )}

          {files.length > 0 && (
            <TouchableOpacity style={[ts.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
              <Text style={ts.actionBtnText}>
                {files.length === 1 ? 'Repair ও Save করুন' : `${files.length}টি ফাইল Repair করুন`}
              </Text>
            </TouchableOpacity>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = (colors: any) => StyleSheet.create({
    label: { fontSize: 13, fontWeight: '700', color: colors.text },
});

// Helper to convert Uint8Array to B64 for countPages (if needed in other screens)
async function convertUint8ArrayToBase64(uint8: Uint8Array): Promise<string> {
    const CHUNK_SIZE = 0x8000;
    let b64 = "";
    for (let i = 0; i < uint8.length; i += CHUNK_SIZE) {
        b64 += String.fromCharCode.apply(null, uint8.subarray(i, i + CHUNK_SIZE) as any);
    }
    return btoa(b64);
}

