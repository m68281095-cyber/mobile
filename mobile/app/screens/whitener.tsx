import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Alert, TextInput, StyleSheet } from 'react-native';
import Slider from '@react-native-community/slider';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { PDFDocument, rgb, EncryptedPDFError } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, useToolStyles, usePreloadedFile, readFileAsUint8Array, saveFile, ToolState,
} from '@/components/ToolShell';
import { useTheme } from '@/context/ThemeContext';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';

const COLOR = '#0EA5E9';
const AI_COLOR = '#6366F1';

type WhitenMode = 'standard' | 'aggressive';
type AppMode = 'offline' | 'ai';

const PRESETS: { label: string; value: number; desc: string }[] = [
  { label: '🌤️ হালকা', value: 0.15, desc: 'সামান্য হলুদ ভাব দূর করে' },
  { label: '☀️ মাঝারি', value: 0.30, desc: 'স্ক্যানের ধূসরতা সরায়' },
  { label: '🌟 শক্তিশালী', value: 0.45, desc: 'গাঢ় পটভূমি প্রায় সাদা করে' },
  { label: '⚡ সর্বোচ্চ', value: 0.60, desc: 'খুব গাঢ় ব্যাকগ্রাউন্ডের জন্য' },
];

const MODES: { key: WhitenMode; label: string; icon: string; desc: string }[] = [
  { key: 'standard', label: 'স্ট্যান্ডার্ড', icon: '🌕', desc: 'সাদা স্তর দিয়ে পটভূমি হালকা করে' },
  { key: 'aggressive', label: 'অ্যাগ্রেসিভ', icon: '⚡', desc: 'দুটি স্তর — প্রথমে সাদা, তারপর উজ্জ্বলতা বাড়ায়' },
];

export default function WhitenerScreen() {
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const { colors } = useTheme();
  const countPages = usePdfjsPageCount();
  const ts = useToolStyles();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [appMode, setAppMode] = useState<AppMode>('offline');
  const [opacity, setOpacity] = useState(0.25);
  const [mode, setMode] = useState<WhitenMode>('standard');
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [phase, setPhase] = useState<ToolState>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [outUri, setOutUri] = useState<string | null>(null);
  const [outName, setOutName] = useState('');
  const [aiRecommendation, setAiRecommendation] = useState<{ opacity: number; mode: WhitenMode } | null>(null);

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const pendingUri = useRef<string | null>(null);
  const pendingName = useRef<string | null>(null);

  const loadPdfFile = async (uri: string, name: string) => {
    setFile({ name, uri });
    setPhase('idle');
    setAiRecommendation(null);
    try {
      const bytes = await readFileAsUint8Array(uri);
      const b64 = await convertUint8ArrayToBase64(bytes);
      const password = getPassword(name);
      await countPages(b64, password);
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
    if (!r.canceled) { await loadPdfFile(r.assets[0].uri, r.assets[0].name); }
  };

  const handlePasswordSubmit = async (pwd: string) => {
    const uri = pendingUri.current;
    const name = pendingName.current;
    if (!uri || !name) return;
    try {
      const bytes = await readFileAsUint8Array(uri);
      const b64 = await convertUint8ArrayToBase64(bytes);
      await countPages(b64, pwd);
      setPassword(name, pwd);
      setShowPasswordModal(false);
      setPasswordError('');
      pendingUri.current = null;
      pendingName.current = null;
    } catch {
      setPasswordError('ভুল পাসওয়ার্ড। আবার চেষ্টা করুন।');
    }
  };

  const processOffline = async () => {
    if (!file) return;
    setPhase('processing'); setProgress(5); setStatus('PDF লোড হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const bytes = await readFileAsUint8Array(file.uri);
      const password = getPassword(file.name);
      const doc = await PDFDocument.load(bytes, (password ? { password } : {}) as any);
      const pages = doc.getPages();
      const total = pages.length;
      const effectiveOpacity = aiRecommendation ? aiRecommendation.opacity : opacity;
      const effectiveMode = aiRecommendation ? aiRecommendation.mode : mode;
      for (let i = 0; i < total; i++) {
        const { width, height } = pages[i].getSize();
        pages[i].drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 1, 1), opacity: effectiveOpacity });
        if (effectiveMode === 'aggressive') {
          pages[i].drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 1, 0.9), opacity: effectiveOpacity * 0.4 });
          pages[i].drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 1, 1), opacity: effectiveOpacity * 0.2 });
        }
        setProgress(10 + Math.round(((i + 1) / total) * 80));
        setStatus(`পেজ ${i + 1}/${total} হোয়াইটেন হচ্ছে`);
        if (i % 5 === 0) await new Promise(r => setTimeout(r, 0));
      }
      setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outBytes = await doc.save();
      const suffix = aiRecommendation ? '_ai_whitened' : '_whitened';
      const name = `${file.name.replace(/\.pdf$/i, '')}${suffix}.pdf`;
      const uri = await saveFile(outBytes, name);
      setOutUri(uri); setOutName(name); setProgress(100); setPhase('result');
    } catch (e: any) { 
        console.warn(e);
        setError(e.message || 'Whiten করতে সমস্যা হয়েছে'); 
        setPhase('error'); 
    }
  };

  const processWithGemini = async () => {
    if (!file) return;
    if (!apiKey.trim()) {
      Alert.alert('API Key দরকার', 'Gemini API key দিন। Google AI Studio থেকে বিনামূল্যে পাবেন: aistudio.google.com');
      return;
    }
    setPhase('processing'); setProgress(5); setStatus('Gemini AI-এ সংযোগ হচ্ছে...');
    try {
      await new Promise(r => setTimeout(r, 0));
      const bytes = await readFileAsUint8Array(file.uri);
      setProgress(20); setStatus('PDF বিশ্লেষণ হচ্ছে...');
      await new Promise(r => setTimeout(r, 0));

      const password = getPassword(file.name);
      const doc = await PDFDocument.load(bytes, (password ? { password } : {}) as any);
      const pageCount = doc.getPageCount();
      const firstPage = doc.getPage(0);
      const { width, height } = firstPage.getSize();

      const prompt = `আমার একটি স্ক্যান করা PDF আছে। এতে ${pageCount}টি পেজ আছে। প্রতিটি পেজের সাইজ ${Math.round(width)}x${Math.round(height)} পয়েন্ট। PDF-এর পটভূমি হলুদাভ বা ধূসর হতে পারে।

Background whitening-এর জন্য সঠিক প্যারামিটার recommend করুন। শুধু JSON-এ উত্তর দিন:
{"opacity": <0.1 থেকে 0.6 এর মধ্যে একটি সংখ্যা>, "mode": <"standard" অথবা "aggressive">, "reason": "<কেন এই মান>"}

opacity: কম মান = হালকা whitening, বেশি মান = শক্তিশালী whitening
mode: standard = একটি স্তর, aggressive = দুটি স্তর (ছায়া বেশি হলে)`;

      setProgress(35); setStatus('AI বিশ্লেষণ করছে...');
      await new Promise(r => setTimeout(r, 0));

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey.trim()}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 200 },
          }),
        }
      );

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error?.message || `API Error: ${response.status}`);
      }

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';

      let rec = { opacity: 0.3, mode: 'standard' as WhitenMode };
      try {
        const jsonMatch = text.match(/\{[^}]+\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          rec.opacity = Math.min(0.65, Math.max(0.05, parseFloat(parsed.opacity) || 0.3));
          rec.mode = parsed.mode === 'aggressive' ? 'aggressive' : 'standard';
        }
      } catch {}

      setAiRecommendation(rec);
      setProgress(55); setStatus(`AI সুপারিশ: opacity=${Math.round(rec.opacity * 100)}%, mode=${rec.mode}`);
      await new Promise(r => setTimeout(r, 0));

      const pages = doc.getPages();
      const total = pages.length;
      for (let i = 0; i < total; i++) {
        const { width: pw, height: ph } = pages[i].getSize();
        pages[i].drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: rgb(1, 1, 1), opacity: rec.opacity });
        if (rec.mode === 'aggressive') {
          pages[i].drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: rgb(1, 1, 0.9), opacity: rec.opacity * 0.4 });
          pages[i].drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: rgb(1, 1, 1), opacity: rec.opacity * 0.2 });
        }
        setProgress(55 + Math.round(((i + 1) / total) * 35));
        setStatus(`AI প্যারামিটারে পেজ ${i + 1}/${total} হোয়াইটেন হচ্ছে`);
        if (i % 5 === 0) await new Promise(r => setTimeout(r, 0));
      }

      setStatus('সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const outBytes = await doc.save();
      const name = `${file.name.replace(/\.pdf$/i, '')}_ai_whitened.pdf`;
      const uri = await saveFile(outBytes, name);
      setOutUri(uri); setOutName(name); setProgress(100); setPhase('result');
    } catch (e: any) {
      console.warn(e);
      setError(e.message || 'AI Whiten করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const startProcess = () => appMode === 'ai' ? processWithGemini() : processOffline();
  const startOver = () => { setFile(null); setPhase('idle'); setProgress(0); setStatus(''); setError(''); setAiRecommendation(null); setOutUri(null); };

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

  const activePreset = PRESETS.find(p => Math.abs(p.value - opacity) < 0.01);
  const accentColor = appMode === 'ai' ? AI_COLOR : COLOR;

  const s = styles(colors);

  return (
    <ScrollView style={ts.container} contentContainerStyle={ts.content}>
      <PasswordModal
        visible={showPasswordModal}
        fileName={pendingName.current || file?.name || ''}
        onSubmit={handlePasswordSubmit}
        onCancel={() => { setShowPasswordModal(false); setPasswordError(''); }}
        error={passwordError}
      />
      {phase === 'processing' && (
        <ProgressView progress={progress} statusText={status}
          label={appMode === 'ai' ? 'AI দিয়ে হোয়াইটেন হচ্ছে...' : 'পেজ হোয়াইটেন হচ্ছে...'}
          accentColor={accentColor} />
      )}
      {phase === 'result' && (
        <ResultView title="Whiten সম্পন্ন!" outputFileName={outName} onFileNameChange={setOutName}
          onShare={onShare}
          onStartOver={startOver} onEditMore={handleEditMore} accentColor={accentColor}
          extraInfo={aiRecommendation ? (
            <View style={{ backgroundColor: AI_COLOR + '14', borderRadius: 10, padding: 10, marginBottom: 12, borderWidth: 1, borderColor: AI_COLOR + '40' }}>
              <Text style={{ color: AI_COLOR, fontSize: 12, fontWeight: '700' }}>
                🤖 AI সুপারিশ ব্যবহার হয়েছে: opacity={Math.round(aiRecommendation.opacity * 100)}%, mode={aiRecommendation.mode}
              </Text>
            </View>
          ) : undefined}
        />
      )}
      {phase === 'error' && <ErrorView message={error} onRetry={startProcess} onStartOver={startOver} />}

      {phase === 'idle' && (
        <>
          <Text style={ts.desc}>স্ক্যান করা PDF-এর পটভূমি হালকা করুন — হলুদ ও ধূসরভাব দূর করুন</Text>
          <FilePicker onPick={pickFile} color={accentColor} fileName={file?.name} />

          {/* App Mode Tabs */}
          <View style={{ flexDirection: 'row', backgroundColor: colors.bgAlt || '#F1F5F9', borderRadius: 12, padding: 4, marginBottom: 12 }}>
            <TouchableOpacity
              onPress={() => setAppMode('offline')}
              style={{ flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center',
                backgroundColor: appMode === 'offline' ? colors.card : 'transparent',
                elevation: appMode === 'offline' ? 2 : 0 }}
              activeOpacity={0.7}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: appMode === 'offline' ? COLOR : colors.textSub }}>⚡ অফলাইন</Text>
              <Text style={{ fontSize: 10, color: appMode === 'offline' ? COLOR + 'AA' : colors.textMuted }}>দ্রুত, অফলাইন</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setAppMode('ai')}
              style={{ flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center',
                backgroundColor: appMode === 'ai' ? colors.card : 'transparent',
                elevation: appMode === 'ai' ? 2 : 0 }}
              activeOpacity={0.7}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: appMode === 'ai' ? AI_COLOR : colors.textSub }}>🤖 AI / Gemini</Text>
              <Text style={{ fontSize: 10, color: appMode === 'ai' ? AI_COLOR + 'AA' : colors.textMuted }}>স্মার্ট, অনলাইন</Text>
            </TouchableOpacity>
          </View>

          {file && (
            <>
              {appMode === 'offline' && (
                <>
                  <SectionCard>
                    <Text style={s.label}>মোড বেছে নিন</Text>
                    {MODES.map(m => (
                      <TouchableOpacity key={m.key} onPress={() => setMode(m.key)}
                        style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 10,
                          borderWidth: 1.5, borderColor: mode === m.key ? COLOR : colors.cardBorder,
                          backgroundColor: mode === m.key ? COLOR + '14' : colors.bg, marginBottom: 8 }}
                        activeOpacity={0.7}>
                        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: mode === m.key ? COLOR + '20' : colors.cardBorder,
                          alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                          <Text style={{ fontSize: 16 }}>{m.icon}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 14, fontWeight: '700', color: mode === m.key ? COLOR : colors.text }}>{m.label}</Text>
                          <Text style={{ fontSize: 12, color: colors.textMuted }}>{m.desc}</Text>
                        </View>
                        {mode === m.key && <Text style={{ color: COLOR, fontSize: 16 }}>✓</Text>}
                      </TouchableOpacity>
                    ))}
                  </SectionCard>

                  <SectionCard>
                    <Text style={s.label}>Preset বেছে নিন</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                      {PRESETS.map(p => (
                        <TouchableOpacity key={p.label} onPress={() => setOpacity(p.value)}
                          style={{ paddingVertical: 7, paddingHorizontal: 12, borderRadius: 20,
                            borderWidth: 1.5, borderColor: Math.abs(opacity - p.value) < 0.01 ? COLOR : colors.cardBorder,
                            backgroundColor: Math.abs(opacity - p.value) < 0.01 ? COLOR + '14' : colors.bg }}
                          activeOpacity={0.7}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: Math.abs(opacity - p.value) < 0.01 ? COLOR : colors.textSub }}>
                            {p.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {activePreset && (
                      <View style={{ backgroundColor: COLOR + '14', borderRadius: 8, padding: 8, marginBottom: 10 }}>
                        <Text style={{ color: COLOR, fontSize: 12 }}>💡 {activePreset.desc}</Text>
                      </View>
                    )}
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Text style={{ color: colors.textMuted, fontSize: 12 }}>হালকা</Text>
                      <Text style={{ color: COLOR, fontWeight: '700', fontSize: 14 }}>{Math.round(opacity * 100)}%</Text>
                      <Text style={{ color: colors.textMuted, fontSize: 12 }}>বেশি</Text>
                    </View>
                    <Slider minimumValue={0.05} maximumValue={0.65} step={0.05} value={opacity} onValueChange={setOpacity}
                      minimumTrackTintColor={COLOR} maximumTrackTintColor={colors.cardBorder} thumbTintColor={COLOR} />
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10, backgroundColor: colors.bgAlt || '#F8FAFC', borderRadius: 8, padding: 8, gap: 6 }}>
                      <View style={{ width: 28, height: 28, borderRadius: 6, backgroundColor: `rgba(255,255,255,${opacity})`, borderWidth: 1, borderColor: colors.cardBorder }} />
                      <Text style={{ color: colors.textSub, fontSize: 12 }}>এই মাত্রায় পটভূমির উপর সাদা আবরণ পড়বে</Text>
                    </View>
                  </SectionCard>
                </>
              )}

              {appMode === 'ai' && (
                <SectionCard>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                    <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: AI_COLOR + '20', alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                      <Text style={{ fontSize: 18 }}>🤖</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: '800', color: AI_COLOR }}>Gemini AI মোড</Text>
                      <Text style={{ fontSize: 12, color: colors.textSub }}>AI বিশ্লেষণ করে সেরা প্যারামিটার নির্ধারণ করবে</Text>
                    </View>
                  </View>

                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 6 }}>Gemini API Key</Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                    <TextInput
                      style={{ flex: 1, borderWidth: 1.5, borderColor: apiKey ? AI_COLOR : colors.cardBorder, borderRadius: 8,
                        paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, color: colors.text, backgroundColor: colors.input }}
                      value={apiKey}
                      onChangeText={setApiKey}
                      placeholder="AIza..."
                      placeholderTextColor={colors.textMuted}
                      secureTextEntry={!showApiKey}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <TouchableOpacity onPress={() => setShowApiKey(!showApiKey)}
                      style={{ borderWidth: 1, borderColor: colors.cardBorder, borderRadius: 8, paddingHorizontal: 12, justifyContent: 'center', backgroundColor: colors.bg }}>
                      <Text style={{ fontSize: 12, color: colors.textSub }}>{showApiKey ? 'লুকান' : 'দেখান'}</Text>
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity onPress={() => Alert.alert('API Key কোথায় পাবেন?',
                    '১. aistudio.google.com এ যান\n২. "Get API Key" বাটনে চাপুন\n৩. বিনামূল্যে API Key তৈরি করুন\n\nKey এই অ্যাপে সেভ হয় না, শুধু এই সেশনের জন্য।')}
                    style={{ marginBottom: 12 }}>
                    <Text style={{ color: AI_COLOR, fontSize: 12, fontWeight: '600' }}>💡 API Key কোথায় পাবেন? →</Text>
                  </TouchableOpacity>

                  <View style={{ backgroundColor: AI_COLOR + '14', borderRadius: 8, padding: 10, gap: 4 }}>
                    <Text style={{ color: AI_COLOR, fontSize: 12, fontWeight: '700' }}>AI মোড কীভাবে কাজ করে:</Text>
                    <Text style={{ color: colors.textSub, fontSize: 11, lineHeight: 17 }}>
                      ১. PDF-এর তথ্য Gemini-কে পাঠানো হয়{'\n'}
                      ২. AI সেরা whitening প্যারামিটার নির্ধারণ করে{'\n'}
                      ৩. সেই প্যারামিটার দিয়ে অফলাইনে প্রসেস হয়
                    </Text>
                  </View>
                </SectionCard>
              )}

              <TouchableOpacity style={[ts.actionBtn, { backgroundColor: accentColor }]} onPress={startProcess}>
                <Text style={ts.actionBtnText}>
                  {appMode === 'ai' ? '🤖 AI দিয়ে Whiten করুন' : 'Whiten ও Save করুন'}
                </Text>
              </TouchableOpacity>
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

// Helper to convert Uint8Array to B64 for countPages (required by webview)
async function convertUint8ArrayToBase64(uint8: Uint8Array): Promise<string> {
    const CHUNK_SIZE = 0x8000;
    let b64 = "";
    for (let i = 0; i < uint8.length; i += CHUNK_SIZE) {
        b64 += String.fromCharCode.apply(null, uint8.subarray(i, i + CHUNK_SIZE) as any);
    }
    return btoa(b64);
}

const styles = (colors: any) => StyleSheet.create({
    label: { fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 10 },
});

