import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, StyleSheet,
  Share, ActivityIndicator, TextInput, Switch, Alert, Modal,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { WebView } from 'react-native-webview';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '@/context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  isPdfjsCached, ensurePdfjsCached,
} from '@/utils/pdfjs-cache';
import {
  callGeminiOcr, buildPageImageHtml, blocksToPlainText,
  type DocumentBlock, type Language, LANGUAGES,
} from '@/utils/geminiOcr';
import { buildDocxHtml } from '@/utils/buildDocxHtml';
import {
  useToolStyles, readFileAsUint8Array, saveFile, ToolState,
} from '@/components/ToolShell';

const ACCENT = '#7C3AED';
const API_KEY_STORAGE = 'gemini_api_key_ocr';

type Phase =
  | 'idle'
  | 'downloading'
  | 'rendering'
  | 'gemini'
  | 'result'
  | 'docx'
  | 'error';

type Scope = 'current' | 'range' | 'all';
type RefineLevel = 0 | 1 | 2;

const SCOPE_OPTIONS: { id: Scope; label: string; desc: string }[] = [
  { id: 'current', label: 'নির্দিষ্ট পেজ', desc: 'একটি পেজ' },
  { id: 'range', label: 'পেজ রেঞ্জ', desc: 'শুরু–শেষ' },
  { id: 'all', label: 'সম্পূর্ণ PDF', desc: 'সব পেজ' },
];

const REFINE_OPTIONS: { id: RefineLevel; label: string; desc: string }[] = [
  { id: 0, label: 'দ্রুত', desc: '১ধাপ (কম API খরচ)' },
  { id: 1, label: 'স্ট্যান্ডার্ড', desc: '২ধাপ (উচ্চ নির্ভুলতা)' },
  { id: 2, label: 'নির্ভুল', desc: '৩ধাপ (সর্বোচ্চ নির্ভুলতা)' },
];




export default function OcrScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const ts = useToolStyles();
  const params = useLocalSearchParams<{ uri?: string; name?: string; page?: string }>();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(
    params.uri && params.name ? { uri: params.uri, name: params.name } : null,
  );
  const [scope, setScope] = useState<Scope>('current');
  const [startPageInput, setStartPageInput] = useState(params.page || '1');
  const [endPageInput, setEndPageInput] = useState(params.page || '1');
  const [language, setLanguage] = useState<Language>('bengali');
  const [refineLevel, setRefineLevel] = useState<RefineLevel>(0);
  const [useColoredBullets, setUseColoredBullets] = useState(true);
  const [includePageBreaks, setIncludePageBreaks] = useState(false);

  const [apiKey, setApiKey] = useState('');
  const [showApiModal, setShowApiModal] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);

  const [phase, setPhase] = useState<Phase>('idle');
  const [progressPct, setProgressPct] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [geminiStep, setGeminiStep] = useState(0);
  const [geminiTotalSteps, setGeminiTotalSteps] = useState(1);

  const [pageImages, setPageImages] = useState<{ pageNum: number; base64: string }[]>([]);
  const [blocks, setBlocks] = useState<DocumentBlock[]>([]);
  const [processedPages, setProcessedPages] = useState<number[]>([]);
  const [totalPagesInPdf, setTotalPagesInPdf] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [renderHtmlPath, setRenderHtmlPath] = useState<string | null>(null);
  const [docxHtmlPath, setDocxHtmlPath] = useState<string | null>(null);

  const renderWebViewRef = useRef<WebView>(null);
  const docxWebViewRef = useRef<WebView>(null);
  const collectedImages = useRef<{ pageNum: number; base64: string }[]>([]);

  useEffect(() => {
    AsyncStorage.getItem(API_KEY_STORAGE).then((k: string | null) => { if (k) setApiKey(k); });
  }, []);

  const saveApiKey = async (key: string) => {
    const trimmed = key.trim();
    await AsyncStorage.setItem(API_KEY_STORAGE, trimmed);
    setApiKey(trimmed);
    setShowApiModal(false);
    setApiKeyInput('');
  };

  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (r.canceled) return;
    setFile({ name: r.assets[0].name, uri: r.assets[0].uri });
    resetResult();
  };

  const resetResult = () => {
    setPhase('idle');
    setBlocks([]);
    setPageImages([]);
    setProcessedPages([]);
    setProgressPct(0);
    setStatusText('');
    setErrorMsg('');
    setRenderHtmlPath(null);
    setDocxHtmlPath(null);
    collectedImages.current = [];
  };

  const startOcr = async () => {
    if (!file) return;
    if (!apiKey) { setShowApiModal(true); return; }

    resetResult();

    const startPage = parseInt(startPageInput, 10) || 1;
    const endPage = scope === 'all' ? -1
      : scope === 'current' ? startPage
        : (parseInt(endPageInput, 10) || startPage);

    try {
      const cached = await isPdfjsCached();
      if (!cached) {
        setPhase('downloading');
        setStatusText('PDF.js লাইব্রেরি ডাউনলোড হচ্ছে...');
        await ensurePdfjsCached((f: number) => {
          setProgressPct(Math.round(f * 100));
          setStatusText(`ডাউনলোড হচ্ছে — ${Math.round(f * 100)}%`);
        });
      }

      setPhase('rendering');
      setProgressPct(0);
      setStatusText('PDF পেজ ইমেজে রূপান্তর হচ্ছে...');

      const renderHtml = buildPageImageHtml(file.uri, startPage, endPage);
      const renderHtmlPath = FileSystem.cacheDirectory + 'ocr_render.html';
      await FileSystem.writeAsStringAsync(renderHtmlPath, renderHtml, { encoding: FileSystem.EncodingType.UTF8 });
      collectedImages.current = [];
      setRenderHtmlPath(renderHtmlPath);
    } catch (e: unknown) {
      const err = e as Error;
      console.warn(err);
      setPhase('error');
      setErrorMsg(err.message || 'ফাইল পড়তে সমস্যা হয়েছে');
    }
  };

  const handleRenderMessage = async (event: any) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'init') {
        setTotalPagesInPdf(msg.numPages);
        setStatusText(`${msg.count} পেজ রেন্ডার হচ্ছে...`);
      } else if (msg.type === 'page') {
        collectedImages.current.push({ pageNum: msg.pageNum, base64: msg.base64 });
        const pct = Math.round((collectedImages.current.length / msg.count) * 50);
        setProgressPct(pct);
        setStatusText(`পেজ ${msg.pageNum} রেন্ডার হয়েছে (${collectedImages.current.length}/${msg.count})`);
      } else if (msg.type === 'done') {
        setRenderHtmlPath(null);
        const images = [...collectedImages.current];
        setPageImages(images);
        setProgressPct(50);
        await runGeminiPhase(images);
      } else if (msg.type === 'error') {
        setRenderHtmlPath(null);
        setPhase('error');
        setErrorMsg(msg.message || 'PDF রেন্ডার ব্যর্থ হয়েছে');
      }
    } catch (e: unknown) {
      console.warn('Render Message Error:', e);
    }
  };

  const runGeminiPhase = async (images: { pageNum: number; base64: string }[]) => {
    const BATCH = 8;
    const totalSteps = 1 + refineLevel;
    setPhase('gemini');
    setGeminiTotalSteps(totalSteps);
    setStatusText('Gemini AI তে পাঠানো হচ্ছে...');

    try {
      const allBlocks: DocumentBlock[] = [];
      const batches: { pageNum: number; base64: string }[][] = [];
      for (let i = 0; i < images.length; i += BATCH) batches.push(images.slice(i, i + BATCH));

      for (let bi = 0; bi < batches.length; bi++) {
        const batch = batches[bi];
        const batchBlocks = await callGeminiOcr(
          apiKey,
          batch,
          language,
          includePageBreaks,
          refineLevel,
          (step: number, total: number, msg: string) => {
            setGeminiStep(step);
            setGeminiTotalSteps(total);
            const base = 50 + Math.round((bi / batches.length) * 40);
            const stepPct = Math.round(((step - 1) / total) * (40 / batches.length));
            setProgressPct(Math.min(90, base + stepPct));
            setStatusText(batches.length > 1 ? `ব্যাচ ${bi + 1}/${batches.length}: ${msg}` : msg);
          },
        );
        allBlocks.push(...batchBlocks);
        setProcessedPages((prev: number[]) => [...prev, ...batch.map(b => b.pageNum)]);
      }

      setBlocks(allBlocks);
      setProgressPct(100);
      setPhase('result');
    } catch (e: unknown) {
      const err = e as Error;
      const msg = err.message || 'Gemini AI ত্রুটি';
      if (msg.toLowerCase().includes('api key') || msg.toLowerCase().includes('api_key') || msg.includes('400')) {
        setErrorMsg(`API Key সমস্যা: ${msg}\n\nঅনুগ্রহ করে নিচে গিয়ে API Key পরিবর্তন করুন।`);
      } else {
        setErrorMsg(msg);
      }
      setPhase('error');
    }
  };

  const exportWord = async () => {
    if (blocks.length === 0) return;
    setPhase('docx');
    setStatusText('Word ডকুমেন্ট তৈরি হচ্ছে...');
    const html = buildDocxHtml(blocks, useColoredBullets, file?.name || 'document');
    const htmlPath = FileSystem.documentDirectory! + 'docx_gen.html';
    await FileSystem.writeAsStringAsync(htmlPath, html, { encoding: FileSystem.EncodingType.UTF8 });
    setDocxHtmlPath(htmlPath);
  };

  const handleDocxMessage = async (event: any) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      setDocxHtmlPath(null);
      if (msg.type === 'done') {
        const base64 = msg.data;
        const filename = (file?.name.replace(/\.pdf$/i, '') || 'document') + '_ocr.docx';
        const uri = await saveFile(base64, filename);
        setPhase('result');
        await Sharing.shareAsync(uri, { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
      } else if (msg.type === 'error') {
        setPhase('error');
        setErrorMsg(msg.message || 'Word রেন্ডার ব্যর্থ হয়েছে');
      }
    } catch (e: unknown) {
      const err = e as Error;
      console.warn(err);
      setPhase('error');
      setErrorMsg(err.message || 'Word তৈরিতে সমস্যা হয়েছে');
    }
  };

  const shareText = async () => {
    const text = blocksToPlainText(blocks);
    if (!text.trim()) return;
    try {
      const uri = await saveFile(new TextEncoder().encode(text), 'ocr_text.txt');
      await Sharing.shareAsync(uri, { mimeType: 'text/plain' });
    } catch (e: unknown) {
      const err = e as Error;
      Alert.alert('ত্রুটি', err.message || 'শেয়ার করতে সমস্যা হয়েছে');
    }
  };

  const totalTextLen = blocksToPlainText(blocks).trim().length;
  const isProcessing = phase === 'downloading' || phase === 'rendering' || phase === 'gemini';

  return (
    <View style={[styles.container, { backgroundColor: colors.bg, paddingBottom: insets.bottom }]}>

      {/* Hidden render WebView */}
      {renderHtmlPath && (
        <WebView
          ref={renderWebViewRef}
          source={{ uri: renderHtmlPath }}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
          javaScriptEnabled
          allowFileAccess
          allowFileAccessFromFileURLs
          allowUniversalAccessFromFileURLs
          originWhitelist={['file://*', '*']}
          onMessage={handleRenderMessage}
          onError={() => { setPhase('error'); setErrorMsg('WebView ত্রুটি'); setRenderHtmlPath(null); }}
        />
      )}

      {/* Hidden docx WebView */}
      {docxHtmlPath && (
        <WebView
          ref={docxWebViewRef}
          source={{ uri: docxHtmlPath }}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
          javaScriptEnabled
          onMessage={handleDocxMessage}
          onError={() => { setPhase('error'); setErrorMsg('Word তৈরিতে WebView ত্রুটি'); setDocxHtmlPath(null); }}
        />
      )}

      {/* API Key Modal */}
      <Modal visible={showApiModal} transparent animationType="fade" onRequestClose={() => setShowApiModal(false)}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <TouchableOpacity style={StyleSheet.absoluteFillObject} activeOpacity={1} onPress={() => setShowApiModal(false)} />
          <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>🔑 Gemini API Key</Text>
            <Text style={[styles.modalSub, { color: colors.textSub }]}>
              Google AI Studio থেকে API Key নিন:{'\n'}aistudio.google.com
            </Text>
            <View style={[styles.apiKeyRow, { backgroundColor: colors.input, borderColor: colors.inputBorder }]}>
              <TextInput
                style={[styles.apiKeyInput, { color: colors.text }]}
                value={apiKeyInput}
                onChangeText={setApiKeyInput}
                placeholder="AIza..."
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showApiKey}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TouchableOpacity onPress={() => setShowApiKey((v: boolean) => !v)} style={styles.eyeBtn}>
                <Text style={{ fontSize: 18 }}>{showApiKey ? '🙈' : '👁️'}</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.chip }]}
                onPress={() => setShowApiModal(false)}
              >
                <Text style={[styles.modalBtnText, { color: colors.text }]}>বাতিল</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: ACCENT, opacity: apiKeyInput.trim().length < 10 ? 0.5 : 1 }]}
                disabled={apiKeyInput.trim().length < 10}
                onPress={() => saveApiKey(apiKeyInput)}
              >
                <Text style={[styles.modalBtnText, { color: '#fff' }]}>সংরক্ষণ করুন</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">

        {/* ── API Key Banner ── */}
        <TouchableOpacity
          style={[styles.apiBanner, { backgroundColor: apiKey ? colors.successBg : '#FEF3C7', borderColor: apiKey ? colors.success + '44' : '#F59E0B44' }]}
          onPress={() => { setApiKeyInput(apiKey); setShowApiModal(true); }}
        >
          <Text style={{ fontSize: 18 }}>{apiKey ? '✅' : '🔑'}</Text>
          <View style={{ flex: 1 }}>
            <Text style={[styles.apiKeyLabel, { color: apiKey ? colors.success : '#92400E' }]}>
              {apiKey ? 'Gemini API Key সংরক্ষিত আছে' : 'API Key দেওয়া হয়নি — ট্যাপ করুন'}
            </Text>
            {apiKey ? (
              <Text style={[styles.apiKeyMasked, { color: colors.textSub }]}>
                {apiKey.slice(0, 6)}••••••{apiKey.slice(-4)}
              </Text>
            ) : (
              <Text style={[styles.apiKeyMasked, { color: '#92400E' }]}>Google AI Studio থেকে পান</Text>
            )}
          </View>
          <Text style={{ color: ACCENT, fontWeight: '700' }}>পরিবর্তন</Text>
        </TouchableOpacity>

        {/* ── File Card ── */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>📄 PDF ফাইল</Text>
          {file ? (
            <View style={styles.fileRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.fileName, { color: colors.text }]} numberOfLines={2}>{file.name}</Text>
                {totalPagesInPdf && (
                  <Text style={[styles.fileSub, { color: colors.textSub }]}>মোট পেজ: {totalPagesInPdf}</Text>
                )}
              </View>
              <TouchableOpacity
                onPress={pickFile}
                style={[styles.changeBtnOuter, { borderColor: colors.inputBorder }]}
              >
                <Text style={[styles.changeBtnText, { color: ACCENT }]}>পরিবর্তন</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity style={[styles.bigBtn, { backgroundColor: ACCENT }]} onPress={pickFile}>
              <Text style={styles.bigBtnText}>📂 ফাইল বাছাই করুন</Text>
            </TouchableOpacity>
          )}
        </View>

        {file && (
          <>
            {/* ── Scope Card ── */}
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>📋 কোন অংশ?</Text>
              <View style={styles.chipRow}>
                {SCOPE_OPTIONS.map(opt => (
                  <TouchableOpacity
                    key={opt.id}
                    style={[styles.chip, { borderColor: scope === opt.id ? ACCENT : colors.cardBorder }, scope === opt.id && { backgroundColor: ACCENT }]}
                    onPress={() => setScope(opt.id)}
                  >
                    <Text style={[styles.chipText, { color: scope === opt.id ? '#fff' : colors.textSub }]}>{opt.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {scope === 'current' && (
                <View style={styles.pageInputRow}>
                  <Text style={[styles.pageLabel, { color: colors.text }]}>পেজ নম্বর:</Text>
                  <TextInput
                    style={[styles.pageInput, { backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text }]}
                    keyboardType="number-pad"
                    value={startPageInput}
                    onChangeText={setStartPageInput}
                    placeholder="১"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              )}
              {scope === 'range' && (
                <View style={styles.pageInputRow}>
                  <Text style={[styles.pageLabel, { color: colors.text }]}>শুরু:</Text>
                  <TextInput
                    style={[styles.pageInput, { backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text }]}
                    keyboardType="number-pad"
                    value={startPageInput}
                    onChangeText={setStartPageInput}
                    placeholder="১"
                    placeholderTextColor={colors.textMuted}
                  />
                  <Text style={[styles.pageLabel, { color: colors.text }]}>শেষ:</Text>
                  <TextInput
                    style={[styles.pageInput, { backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text }]}
                    keyboardType="number-pad"
                    value={endPageInput}
                    onChangeText={setEndPageInput}
                    placeholder="৫"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              )}
              {scope === 'all' && (
                <Text style={[styles.scopeNote, { color: colors.textSub }]}>
                  📌 সম্পূর্ণ PDF প্রসেস হবে। বড় PDF এ বেশি সময় লাগবে।
                </Text>
              )}
            </View>

            {/* ── Language Card ── */}
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>🌐 ভাষা</Text>
              <View style={styles.chipRow}>
                {LANGUAGES.map(l => (
                  <TouchableOpacity
                    key={l.id}
                    style={[styles.chip, { borderColor: language === l.id ? ACCENT : colors.cardBorder }, language === l.id && { backgroundColor: ACCENT }]}
                    onPress={() => setLanguage(l.id)}
                  >
                    <Text style={[styles.chipText, { color: language === l.id ? '#fff' : colors.textSub }]}>{l.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* ── Quality Card ── */}
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>⚙️ মান ও বিকল্প</Text>
              <Text style={[styles.subLabel, { color: colors.textSub }]}>নির্ভুলতার স্তর:</Text>
              <View style={styles.chipRow}>
                {REFINE_OPTIONS.map(opt => (
                  <TouchableOpacity
                    key={opt.id}
                    style={[styles.chip, { borderColor: refineLevel === opt.id ? ACCENT : colors.cardBorder }, refineLevel === opt.id && { backgroundColor: ACCENT }]}
                    onPress={() => setRefineLevel(opt.id)}
                  >
                    <Text style={[styles.chipText, { color: refineLevel === opt.id ? '#fff' : colors.textSub }]}>{opt.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={[styles.refineDesc, { color: colors.textMuted }]}>
                {REFINE_OPTIONS.find(o => o.id === refineLevel)?.desc}
              </Text>

              <View style={styles.toggleRow}>
                <Text style={[styles.toggleLabel, { color: colors.text }]}>রঙিন বুলেট পয়েন্ট</Text>
                <Switch
                  value={useColoredBullets}
                  onValueChange={setUseColoredBullets}
                  trackColor={{ false: colors.progressBg, true: ACCENT + '88' }}
                  thumbColor={useColoredBullets ? ACCENT : colors.textMuted}
                />
              </View>
              <View style={styles.toggleRow}>
                <Text style={[styles.toggleLabel, { color: colors.text }]}>পেজ বিভাজক অন্তর্ভুক্ত করুন</Text>
                <Switch
                  value={includePageBreaks}
                  onValueChange={setIncludePageBreaks}
                  trackColor={{ false: colors.progressBg, true: ACCENT + '88' }}
                  thumbColor={includePageBreaks ? ACCENT : colors.textMuted}
                />
              </View>
            </View>

            {/* ── Start Button ── */}
            {!isProcessing && phase !== 'result' && phase !== 'docx' && (
              <TouchableOpacity
                style={[styles.bigBtn, { backgroundColor: ACCENT, opacity: !apiKey ? 0.6 : 1 }]}
                onPress={startOcr}
              >
                <Text style={styles.bigBtnText}>
                  {!apiKey ? '🔑 API Key দিন' : '🔍 OCR শুরু করুন'}
                </Text>
              </TouchableOpacity>
            )}
          </>
        )}

        {/* ── Progress Card ── */}
        {(isProcessing || phase === 'docx') && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.progressHeader}>
              <ActivityIndicator size="small" color={ACCENT} />
              <Text style={[styles.statusText, { color: colors.text }]} numberOfLines={3}>{statusText}</Text>
            </View>

            {/* Phase indicators */}
            {phase !== 'docx' && (
              <View style={styles.phaseRow}>
                {[
                  { key: 'rendering', icon: '🖼️', label: 'রেন্ডার' },
                  { key: 'gemini', icon: '🤖', label: 'Gemini AI' },
                ].map((p, idx) => {
                  const isActive = phase === p.key;
                  const isDone =
                    (p.key === 'rendering' && (phase === 'gemini' || phase === 'result')) ||
                    false;
                  return (
                    <View key={p.key} style={styles.phaseStep}>
                      <View style={[styles.phaseCircle, {
                        backgroundColor: isDone ? colors.success : isActive ? ACCENT : colors.chip,
                      }]}>
                        <Text style={styles.phaseIcon}>{isDone ? '✓' : p.icon}</Text>
                      </View>
                      <Text style={[styles.phaseLabel, { color: isActive ? ACCENT : colors.textSub }]}>{p.label}</Text>
                      {idx < 1 && <View style={[styles.phaseLine, { backgroundColor: colors.progressBg }]} />}
                    </View>
                  );
                })}
              </View>
            )}

            {phase === 'gemini' && geminiTotalSteps > 1 && (
              <Text style={[styles.geminiStepText, { color: colors.textSub }]}>
                ধাপ {geminiStep} / {geminiTotalSteps}
              </Text>
            )}

            <View style={[styles.progressTrack, { backgroundColor: colors.progressBg }]}>
              <View style={[styles.progressFill, { width: `${progressPct}%`, backgroundColor: ACCENT }]} />
            </View>
            <Text style={[styles.pctText, { color: colors.textSub }]}>{progressPct}%</Text>
          </View>
        )}

        {/* ── Error Card ── */}
        {phase === 'error' && (
          <View style={[styles.card, { backgroundColor: colors.dangerBg, borderColor: colors.danger + '44' }]}>
            <Text style={[styles.cardTitle, { color: colors.danger }]}>⚠️ ত্রুটি</Text>
            <Text style={[styles.errorText, { color: colors.danger }]}>{errorMsg}</Text>
            <View style={styles.errorBtns}>
              <TouchableOpacity
                style={[styles.bigBtn, { backgroundColor: colors.danger, flex: 1 }]}
                onPress={startOcr}
              >
                <Text style={styles.bigBtnText}>🔄 আবার চেষ্টা</Text>
              </TouchableOpacity>
              {errorMsg.toLowerCase().includes('api key') && (
                <TouchableOpacity
                  style={[styles.bigBtn, { backgroundColor: ACCENT, flex: 1 }]}
                  onPress={() => { setApiKeyInput(apiKey); setShowApiModal(true); }}
                >
                  <Text style={styles.bigBtnText}>🔑 Key পরিবর্তন</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {/* ── Result ── */}
        {phase === 'result' && blocks.length > 0 && (
          <>
            {/* Summary */}
            <View style={[styles.card, { backgroundColor: colors.successBg, borderColor: colors.success + '44' }]}>
              <View style={styles.resultHeader}>
                <Text style={{ fontSize: 28 }}>✅</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { color: colors.success }]}>OCR সম্পন্ন</Text>
                  <Text style={[styles.resultSub, { color: colors.textSub }]}>
                    {processedPages.length > 1
                      ? `পেজ ${processedPages[0]}–${processedPages[processedPages.length - 1]}`
                      : `পেজ ${processedPages[0]}`}
                    {' '}· {blocks.length} ব্লক · {totalTextLen.toLocaleString()} অক্ষর
                  </Text>
                </View>
              </View>
            </View>

            {/* Export buttons */}
            <View style={styles.exportRow}>
              <TouchableOpacity style={[styles.exportBtn, { backgroundColor: '#059669' }]} onPress={shareText}>
                <Text style={styles.exportBtnText}>📤 টেক্সট শেয়ার</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.exportBtn, { backgroundColor: '#2563EB' }]} onPress={exportWord}>
                <Text style={styles.exportBtnText}>📝 Word ডাউনলোড</Text>
              </TouchableOpacity>
            </View>

            {/* Block viewer */}
            {blocks.map((block: DocumentBlock, idx: number) => (
              <BlockView key={idx} block={block} colors={colors} />
            ))}

            <TouchableOpacity
              style={[styles.bigBtn, { backgroundColor: colors.chip, marginBottom: 20 }]}
              onPress={resetResult}
            >
              <Text style={[styles.bigBtnText, { color: colors.text }]}>🔄 নতুন OCR করুন</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function BlockView({ block, colors }: { block: DocumentBlock; colors: any; key?: any }) {
  if (block.type === 'separator') {
    return <View style={[styles.separatorLine, { borderColor: colors.cardBorder }]} />;
  }
  if (block.type === 'page_break') {
    return (
      <View style={[styles.pageBreakRow, { borderColor: colors.cardBorder }]}>
        <View style={[styles.pageBreakLine, { backgroundColor: colors.cardBorder }]} />
        <Text style={[styles.pageBreakText, { color: colors.textMuted }]}>পেজ বিভাজক</Text>
        <View style={[styles.pageBreakLine, { backgroundColor: colors.cardBorder }]} />
      </View>
    );
  }
  if (block.type === 'table' && block.data) {
    return (
      <View style={[styles.blockCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <View style={[styles.blockBadge, { backgroundColor: '#0EA5E922' }]}>
          <Text style={{ color: '#0EA5E9', fontSize: 11, fontWeight: '700' }}>📊 টেবিল</Text>
        </View>
        <View style={[styles.tableWrapper, { borderColor: colors.cardBorder }]}>
          {block.data.map((row, ri) => (
            <View key={ri} style={[styles.tableRow, ri < block.data!.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.cardBorder }]}>
              {row.map((cell, ci) => (
                <Text
                  key={ci}
                  style={[styles.tableCell, { color: colors.text, borderRightWidth: ci < row.length - 1 ? 1 : 0, borderRightColor: colors.cardBorder }]}
                  selectable
                >
                  {cell}
                </Text>
              ))}
            </View>
          ))}
        </View>
      </View>
    );
  }
  if (block.type === 'list' && block.items) {
    return (
      <View style={[styles.blockCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <View style={[styles.blockBadge, { backgroundColor: '#F59E0B22' }]}>
          <Text style={{ color: '#F59E0B', fontSize: 11, fontWeight: '700' }}>• তালিকা</Text>
        </View>
        {block.items.map((item, i) => (
          <Text key={i} style={[styles.listItem, { color: colors.text }]} selectable>• {item}</Text>
        ))}
      </View>
    );
  }

  const isHeader = block.type === 'header';
  const isFooter = block.type === 'footer';
  const badgeColor = isHeader ? '#7C3AED' : isFooter ? '#6B7280' : '#10B981';
  const badgeLabel = isHeader ? 'শিরোনাম' : isFooter ? 'ফুটার' : '';

  return (
    <View style={[styles.blockCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      {(isHeader || isFooter) && (
        <View style={[styles.blockBadge, { backgroundColor: badgeColor + '22' }]}>
          <Text style={{ color: badgeColor, fontSize: 11, fontWeight: '700' }}>{badgeLabel}</Text>
        </View>
      )}
      <Text
        style={[
          styles.blockText,
          { color: colors.text },
          block.is_bold && { fontWeight: '700' },
          block.is_italic && { fontStyle: 'italic' },
          block.is_underline && { textDecorationLine: 'underline' },
          isHeader && { fontSize: 16, fontWeight: '700', textAlign: 'center' },
          isFooter && { fontSize: 12, color: colors.textSub, textAlign: 'center' },
          block.alignment === 'center' && { textAlign: 'center' },
          block.alignment === 'right' && { textAlign: 'right' },
        ]}
        selectable
      >
        {block.content}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 16, gap: 12 },

  apiBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 12, borderWidth: 1, padding: 14,
  },
  apiKeyLabel: { fontSize: 13, fontWeight: '700' },
  apiKeyMasked: { fontSize: 12, marginTop: 2 },

  card: {
    borderRadius: 14, borderWidth: 1, padding: 16,
    shadowColor: '#000', shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 1 }, shadowRadius: 3, elevation: 2,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', marginBottom: 12 },
  subLabel: { fontSize: 12, marginBottom: 8, fontWeight: '600' },

  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fileName: { fontSize: 14, fontWeight: '600' },
  fileSub: { fontSize: 12, marginTop: 2 },
  changeBtnOuter: { borderWidth: 1, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 12 },
  changeBtnText: { fontSize: 13, fontWeight: '600' },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: {
    paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1.5,
  },
  chipText: { fontSize: 13, fontWeight: '600' },

  scopeNote: { fontSize: 13, lineHeight: 18, marginTop: -4 },
  refineDesc: { fontSize: 12, marginTop: -4, marginBottom: 12 },

  pageInputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
  pageLabel: { fontSize: 14, fontWeight: '600' },
  pageInput: {
    borderWidth: 1, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10,
    fontSize: 16, fontWeight: '700', width: 70, textAlign: 'center',
  },

  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  toggleLabel: { fontSize: 14 },

  bigBtn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  bigBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  progressHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 14 },
  statusText: { flex: 1, fontSize: 13, lineHeight: 20 },
  phaseRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 14, gap: 0 },
  phaseStep: { alignItems: 'center', gap: 4 },
  phaseCircle: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  phaseIcon: { fontSize: 16 },
  phaseLabel: { fontSize: 11, fontWeight: '600' },
  phaseLine: { width: 40, height: 2, marginBottom: 20, marginHorizontal: 4 },
  geminiStepText: { fontSize: 12, textAlign: 'center', marginBottom: 8 },
  progressTrack: { height: 8, borderRadius: 4, overflow: 'hidden', marginBottom: 6 },
  progressFill: { height: 8, borderRadius: 4 },
  pctText: { fontSize: 12, textAlign: 'right' },

  errorText: { fontSize: 14, lineHeight: 20, marginBottom: 12 },
  errorBtns: { flexDirection: 'row', gap: 10 },

  resultHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  resultSub: { fontSize: 13, marginTop: 2 },

  exportRow: { flexDirection: 'row', gap: 12 },
  exportBtn: { flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  exportBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },

  blockCard: {
    borderRadius: 12, borderWidth: 1, padding: 14, gap: 6,
    shadowColor: '#000', shadowOpacity: 0.03,
    shadowOffset: { width: 0, height: 1 }, shadowRadius: 2, elevation: 1,
  },
  blockBadge: {
    alignSelf: 'flex-start', borderRadius: 6,
    paddingVertical: 3, paddingHorizontal: 8,
  },
  blockText: { fontSize: 14, lineHeight: 22 },
  listItem: { fontSize: 14, lineHeight: 22, paddingLeft: 4 },
  separatorLine: { borderBottomWidth: 1, marginVertical: 4 },
  pageBreakRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  pageBreakLine: { flex: 1, height: 1 },
  pageBreakText: { fontSize: 11, fontWeight: '600' },

  tableWrapper: { borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  tableRow: { flexDirection: 'row' },
  tableCell: { flex: 1, padding: 8, fontSize: 13, lineHeight: 18 },

  modalOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  modalCard: {
    width: '90%', maxWidth: 360, borderRadius: 18, padding: 24, gap: 12,
    shadowColor: '#000', shadowOpacity: 0.2, shadowOffset: { width: 0, height: 4 }, shadowRadius: 10, elevation: 10,
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalSub: { fontSize: 13, lineHeight: 18 },
  apiKeyRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  apiKeyInput: { flex: 1, paddingVertical: 12, fontSize: 14 },
  eyeBtn: { padding: 8 },
  modalButtons: { flexDirection: 'row', gap: 12 },
  modalBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  modalBtnText: { fontSize: 15, fontWeight: '700' },
});

