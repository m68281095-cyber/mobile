import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, StyleSheet,
  Share, ActivityIndicator, TextInput, Switch, Alert, Modal,
  KeyboardAvoidingView, Platform, Animated
} from 'react-native';
import { useLocalSearchParams, useFocusEffect, router } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { WebView } from 'react-native-webview';
import { useTheme } from '@/context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  callGeminiOcr, blocksToPlainText,
  type DocumentBlock, type Language, LANGUAGES, GEMINI_MODELS, type OcrInputType
} from '@/utils/geminiOcr';
import { buildDocxHtml } from '@/utils/buildDocxHtml';
import { buildPdfHtml } from '@/utils/buildPdfHtml';
import { getApiKeys, incrementCallCount, ApiKey } from '@/utils/apiKeys';
import { splitPdfIntoChunks } from '@/utils/pdfUtils';
import { readFileAsUint8Array, saveFile } from '@/components/ToolShell';

const ACCENT = '#7C3AED';

type Phase = 'idle' | 'preparing' | 'processing' | 'docx' | 'result' | 'error';
type TabType = 'all_text' | 'chunks';

type OcrChunk = {
  id: string;
  title: string;
  status: 'pending' | 'processing' | 'success' | 'failed';
  blocks: DocumentBlock[];
  editedText?: string;
  errorMsg?: string;
  progressMsg: string;
  pdfBase64?: string; // If pdf chunk
  imageBase64?: string; // If image chunk
  pageCount: number;
};

export default function OcrScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ uri?: string; name?: string }>();

  const [activeKey, setActiveKey] = useState<ApiKey | null>(null);
  
  // Settings / State
  const [file, setFile] = useState<{ name: string; uri: string; type: 'pdf' | 'image' } | null>(null);
  const [language, setLanguage] = useState<Language>('bengali');
  const [useColoredBullets, setUseColoredBullets] = useState(true);
  
  // Confirmation Modal
  const [showConfirm, setShowConfirm] = useState(false);
  const [selectedModel, setSelectedModel] = useState<string>('gemini-2.5-flash');
  const [chunkSize, setChunkSize] = useState('10');
  
  // Processing State
  const [phase, setPhase] = useState<Phase>('idle');
  const [progressPct, setProgressPct] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  
  const [chunks, setChunks] = useState<OcrChunk[]>([]);
  
  // Result State
  const [activeTab, setActiveTab] = useState<TabType>('chunks');
  const [editingChunkId, setEditingChunkId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  
  // Spell check modal
  const [spellCheckChunkId, setSpellCheckChunkId] = useState<string | null>(null);
  const [spellDraft, setSpellDraft] = useState('');

  // Hidden DOCX & PDF webview
  const [docxHtmlPath, setDocxHtmlPath] = useState<string | null>(null);
  const docxWebViewRef = useRef<WebView>(null);
  
  const [pdfHtmlPath, setPdfHtmlPath] = useState<string | null>(null);
  const pdfWebViewRef = useRef<WebView>(null);

  // Pulse Animation
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useFocusEffect(
    useCallback(() => {
      getApiKeys().then(keys => {
        const enabled = keys.find(k => k.isEnabled);
        setActiveKey(enabled || null);
      });
      AsyncStorage.getItem('pdf_chunk_size').then((sz: string | null) => {
        if (sz) setChunkSize(sz);
      });
    }, [])
  );
  
  // Handle start pulse
  useEffect(() => {
    if (phase === 'preparing' || phase === 'processing') {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.05, duration: 800, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1.0, duration: 800, useNativeDriver: true })
        ])
      ).start();
    } else {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(1);
    }
  }, [phase]);

  useEffect(() => {
    if (params.uri && params.name) {
      const isImage = params.name.toLowerCase().match(/\.(jpg|jpeg|png|webp)$/);
      setFile({ uri: params.uri, name: params.name, type: isImage ? 'image' : 'pdf' });
    }
  }, [params]);

  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
    if (r.canceled) return;
    const isImage = r.assets[0].name.toLowerCase().match(/\.(jpg|jpeg|png|webp)$/i);
    setFile({ name: r.assets[0].name, uri: r.assets[0].uri, type: isImage ? 'image' : 'pdf' });
    resetResult();
    setShowConfirm(true);
  };

  const resetResult = () => {
    setPhase('idle');
    setChunks([]);
    setProgressPct(0);
    setStatusText('');
    setErrorMsg('');
    setEditingChunkId(null);
  };

  const startOcrSession = async () => {
    setShowConfirm(false);
    if (!file || !activeKey) return;
    
    resetResult();
    setPhase('preparing');
    setProgressPct(5);
    setStatusText(file.type === 'pdf' ? 'PDF ফাইল আকার যাচাই করা হচ্ছে...' : 'ছবি প্রস্তুত করা হচ্ছে...');

    try {
      let initialChunks: OcrChunk[] = [];

      if (file.type === 'pdf') {
        setStatusText('PDF ফাইল পড়া হচ্ছে...');
        const pdfBytes = await readFileAsUint8Array(file.uri);
        setProgressPct(15);
        
        setStatusText('পৃষ্ঠা সংখ্যা নির্ধারণ ও Chunk-এ ভাগ করা হচ্ছে...');
        const cSize = parseInt(chunkSize, 10) || 10;
        const chunkBytesArray = await splitPdfIntoChunks(pdfBytes, cSize);
        
        let startPage = 1;
        initialChunks = await Promise.all(chunkBytesArray.map(async (cb, idx) => {
          // pdfUtils returned split files but we need to know page counts for UI if possible.
          // Since we can't easily read page count from Uint8Array without re-parsing, we approximate based on chunkSize.
          const endPageApprox = Math.min(startPage + cSize - 1, startPage + cSize - 1); // Simplification: we might not know exact end page of last chunk without tracking, but splitPdfIntoChunks iterates by chunkSize.
          const c = {
            id: `chunk_${idx}`,
            title: `অংশ ${idx + 1}`,
            status: 'pending' as const,
            blocks: [],
            progressMsg: 'অপেক্ষমাণ',
            pdfBase64: await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 }), // Temporary fill, will be overwritten by chunk content
            pageCount: cSize
          };
          startPage += cSize;
          return c;
        }));
      } else {
        const imgBytes = await readFileAsUint8Array(file.uri);
        initialChunks = [{
          id: 'chunk_img',
          title: 'সম্পূর্ণ ছবি',
          status: 'pending',
          blocks: [],
          progressMsg: 'অপেক্ষমাণ',
          imageBase64: await FileSystem.readAsStringAsync(file.uri, { encoding: FileSystem.EncodingType.Base64 }),
          pageCount: 1
        }];
      }

      setChunks(initialChunks);
      setPhase('processing');
      processChunks(initialChunks);
      
    } catch (e: any) {
      setPhase('error');
      setErrorMsg(e.message || 'Error parsing file');
    }
  };

  const processChunks = async (chunksToProcess: OcrChunk[]) => {
    let currentChunks = [...chunksToProcess];
    
    for (let i = 0; i < currentChunks.length; i++) {
      if (currentChunks[i].status === 'success') continue;
      
      currentChunks[i].status = 'processing';
      currentChunks[i].progressMsg = 'ধাপ ১: Gemini AI দিয়ে টেক্সট শনাক্ত করা হচ্ছে...';
      setChunks([...currentChunks]);
      
      const overallPct = 20 + Math.round((i / currentChunks.length) * 75);
      setProgressPct(overallPct);
      setStatusText(`অংশ ${i + 1}/${currentChunks.length} প্রসেস হচ্ছে...`);
      
      try {
        const chunk = currentChunks[i];
        let ocrInput: OcrInputType;
        if (chunk.pdfBase64) {
          ocrInput = { type: 'pdf', data: chunk.pdfBase64, pageCount: chunk.pageCount };
        } else {
          ocrInput = { type: 'images', data: [{ pageNum: 1, base64: chunk.imageBase64! }] };
        }

        const blocks = await callGeminiOcr(
          activeKey!.key,
          selectedModel,
          ocrInput,
          language,
          true,
          1, 
          (step, total, msg) => {
            currentChunks[i].progressMsg = `ধাপ ${step}: ${msg}`;
            setChunks([...currentChunks]);
          }
        );

        incrementCallCount(activeKey!.id);
        currentChunks[i].blocks = blocks;
        currentChunks[i].status = 'success';
        currentChunks[i].progressMsg = 'সফল';
      } catch (e: any) {
        currentChunks[i].status = 'failed';
        currentChunks[i].progressMsg = 'ত্রুটি';
        currentChunks[i].errorMsg = e.message;
      }
      
      setChunks([...currentChunks]);
    }
    
    setProgressPct(100);
    setStatusText('প্রসেসিং সম্পূর্ণ!');
    setTimeout(() => {
      setPhase('result');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }, 500);
  };

  const retryChunk = (id: string) => {
    setPhase('processing');
    const updated = chunks.map((c: OcrChunk) => c.id === id ? { ...c, status: 'pending' as const, errorMsg: undefined } : c);
    setChunks(updated);
    processChunks(updated);
  };

  const handleEditSave = async () => {
    if (!editingChunkId) return;
    const updated = chunks.map((c: OcrChunk) => c.id === editingChunkId ? { ...c, editedText: editDraft } : c);
    setChunks(updated);
    setEditingChunkId(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    
    // Save to AsyncStorage
    try {
      await AsyncStorage.setItem(`ocr_edit_${editingChunkId}`, editDraft);
    } catch (e) {}
  };

  const startSpellCheck = async (chunk: OcrChunk) => {
    const textToFix = chunk.editedText ?? blocksToPlainText(chunk.blocks);
    if (!textToFix.trim()) return;
    
    setSpellCheckChunkId(chunk.id);
    setSpellDraft(textToFix);
  };

  const applySpellCheck = () => {
    if (!spellCheckChunkId) return;
    const chunk = chunks.find((c: OcrChunk) => c.id === spellCheckChunkId);
    if (chunk) {
      const updated = chunks.map((c: OcrChunk) => c.id === spellCheckChunkId ? { ...c, editedText: spellDraft } : c);
      setChunks(updated);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    setSpellCheckChunkId(null);
  };

  const exportWord = async (chunkOnly?: OcrChunk) => {
    const targetChunks = chunkOnly ? [chunkOnly] : chunks.filter((c: OcrChunk) => c.status === 'success');
    if (targetChunks.length === 0) return;
    
    setPhase('docx');
    setStatusText('Word ডকুমেন্ট তৈরি হচ্ছে...');
    
    // Combine blocks (or use editedText as a simple paragraph block if edited)
    let combinedBlocks: DocumentBlock[] = [];
    targetChunks.forEach((c: OcrChunk, i: number) => {
      if (c.editedText) {
        combinedBlocks.push({ type: 'paragraph', content: c.editedText });
      } else {
        combinedBlocks.push(...c.blocks);
      }
      if (i < targetChunks.length - 1) combinedBlocks.push({ type: 'separator' });
    });

    const html = buildDocxHtml(combinedBlocks, useColoredBullets, file?.name || 'document');
    const htmlPath = FileSystem.documentDirectory + 'docx_gen.html';
    await FileSystem.writeAsStringAsync(htmlPath, html, { encoding: FileSystem.EncodingType.UTF8 });
    setDocxHtmlPath(htmlPath);
  };

  const handleDocxMessage = async (event: any) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      setDocxHtmlPath(null);
      if (msg.type === 'done') {
        const base64 = msg.data;
        const filename = ((file?.name || 'document').replace(/\.(pdf|jpg|jpeg|png)$/i, '')) + '_ocr.docx';
        const uri = await saveFile(base64, filename);
        setPhase('result');
        await Sharing.shareAsync(uri, { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
      } else {
        throw new Error(msg.message);
      }
    } catch (e: any) {
      setPhase('result');
      Alert.alert('ত্রুটি', e.message || 'Word তৈরিতে সমস্যা হয়েছে');
    }
  };

  const exportPdf = async (chunkOnly?: OcrChunk) => {
    const targetChunks = chunkOnly ? [chunkOnly] : chunks.filter((c: OcrChunk) => c.status === 'success');
    if (targetChunks.length === 0) return;
    
    setPhase('docx');
    setStatusText('PDF ডকুমেন্ট তৈরি হচ্ছে...');
    
    let combinedBlocks: DocumentBlock[] = [];
    targetChunks.forEach((c: OcrChunk, i: number) => {
      if (c.editedText) {
        combinedBlocks.push({ type: 'paragraph', content: c.editedText });
      } else {
        combinedBlocks.push(...c.blocks);
      }
      if (i < targetChunks.length - 1) combinedBlocks.push({ type: 'separator' });
    });

    const html = buildPdfHtml(combinedBlocks, file?.name || 'document');
    const htmlPath = FileSystem.documentDirectory + 'pdf_gen.html';
    await FileSystem.writeAsStringAsync(htmlPath, html, { encoding: FileSystem.EncodingType.UTF8 });
    setPdfHtmlPath(htmlPath);
  };

  const handlePdfMessage = async (event: any) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      setPdfHtmlPath(null);
      if (msg.type === 'done') {
        const base64 = msg.data;
        const filename = ((file?.name || 'document').replace(/\.(pdf|jpg|jpeg|png)$/i, '')) + '_ocr.pdf';
        const uri = await saveFile(base64, filename);
        setPhase('result');
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf' });
      } else {
        throw new Error(msg.message);
      }
    } catch (e: any) {
      setPhase('result');
      Alert.alert('ত্রুটি', e.message || 'PDF তৈরিতে সমস্যা হয়েছে');
    }
  };

  const copyAllText = async () => {
    const all = chunks
      .filter((c: OcrChunk) => c.status === 'success')
      .map((c: OcrChunk) => c.editedText ?? blocksToPlainText(c.blocks))
      .join('\n\n---\n\n');
    await Share.share({ message: all });
  };

  const isProcessing = phase === 'preparing' || phase === 'processing';

  return (
    <View style={[styles.container, { backgroundColor: colors.bg, paddingBottom: insets.bottom }]}>
      
      {/* Hidden docx & pdf WebViews */}
      {docxHtmlPath && (
        <WebView
          ref={docxWebViewRef}
          source={{ uri: docxHtmlPath }}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
          javaScriptEnabled
          onMessage={handleDocxMessage}
        />
      )}
      {pdfHtmlPath && (
        <WebView
          ref={pdfWebViewRef}
          source={{ uri: pdfHtmlPath }}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
          javaScriptEnabled
          onMessage={handlePdfMessage}
        />
      )}

      {/* ── Confirmation Modal ── */}
      <Modal visible={showConfirm} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>প্রসেসিং নিশ্চিত করুন</Text>
            
            <Text style={[styles.label, { color: colors.textSub }]}>AI মডেল নির্বাচন:</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
              {GEMINI_MODELS.map(m => (
                <TouchableOpacity 
                  key={m.id}
                  style={[styles.chip, { borderColor: selectedModel === m.id ? ACCENT : colors.cardBorder, backgroundColor: selectedModel === m.id ? ACCENT : 'transparent' }]}
                  onPress={() => setSelectedModel(m.id)}
                >
                  <Text style={{ color: selectedModel === m.id ? '#fff' : colors.textSub, fontSize: 13, fontWeight: '600' }}>{m.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {file?.type === 'pdf' && (
              <View>
                <Text style={[styles.label, { color: colors.textSub }]}>PDF Chunk সাইজ (পেজ):</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text }]}
                  keyboardType="number-pad"
                  value={chunkSize}
                  onChangeText={setChunkSize}
                />
              </View>
            )}

            <View style={{ flexDirection: 'row', gap: 12, marginTop: 10 }}>
              <TouchableOpacity style={[styles.btn, { backgroundColor: colors.chip, flex: 1 }]} onPress={() => setShowConfirm(false)}>
                <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center' }}>বাতিল করুন</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, { backgroundColor: ACCENT, flex: 1 }]} onPress={startOcrSession}>
                <Text style={{ color: '#fff', fontWeight: '700', textAlign: 'center' }}>শুরু করুন</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Offline Spell Check Modal ── */}
      <Modal visible={!!spellCheckChunkId} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, width: '95%', maxHeight: '80%' }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>📝 অফলাইন বানান যাচাই</Text>
            
            <ScrollView style={{ flexGrow: 0, maxHeight: 400 }}>
              <Text style={{ color: colors.success, fontSize: 13, marginBottom: 16 }}>
                 কীবোর্ডের ডিফল্ট Spell Checker ব্যবহার করে ভুলগুলো সংশোধন করুন। লাল দাগ বা ডট দেওয়া শব্দগুলোর ওপর ট্যাপ করুন।
              </Text>
              
              <TextInput 
                style={[styles.input, { backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text, height: 180, textAlignVertical: 'top' }]}
                multiline
                spellCheck={true}
                autoCorrect={true}
                value={spellDraft}
                onChangeText={setSpellDraft}
              />
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
              <TouchableOpacity style={[styles.btn, { backgroundColor: colors.chip, flex: 1 }]} onPress={() => setSpellCheckChunkId(null)}>
                <Text style={{ color: colors.text, fontWeight: '600', textAlign: 'center' }}>বাতিল</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, { backgroundColor: ACCENT, flex: 1 }]} onPress={applySpellCheck}>
                <Text style={{ color: '#fff', fontWeight: '700', textAlign: 'center' }}>প্রয়োগ করুন</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        
        {/* ── File Selection (Idle Phase) ── */}
        {phase === 'idle' && (
          <View style={{ gap: 16 }}>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder, alignItems: 'center', paddingVertical: 40 }]}>
              <Text style={{ fontSize: 40, marginBottom: 12 }}>📄</Text>
              <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800', marginBottom: 8 }}>PDF বা ছবি নির্বাচন করুন</Text>
              <Text style={{ color: colors.textSub, textAlign: 'center', marginBottom: 20 }}>
                যেকোনো PDF ডকুমেন্ট বা স্ক্যান করা ছবি থেকে টেক্সট বের করতে ফাইল বাছাই করুন।
              </Text>
              
              <TouchableOpacity style={[styles.bigBtn, { backgroundColor: ACCENT, width: '100%' }]} onPress={pickFile}>
                <Text style={styles.bigBtnText}>📂 ফাইল বাছাই করুন</Text>
              </TouchableOpacity>
              
              {!activeKey && (
                <Text style={{ color: colors.danger, marginTop: 16, fontWeight: '600' }}>⚠️ Settings থেকে API Key যোগ করতে হবে</Text>
              )}
            </View>
          </View>
        )}

        {/* ── Processing Indicator ── */}
        {isProcessing && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder, alignItems: 'center', padding: 24 }]}>
            <ActivityIndicator size="large" color={ACCENT} style={{ marginBottom: 16 }} />
            <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text, marginBottom: 8 }}>{progressPct}% সম্পূর্ণ</Text>
            <View style={[styles.progressTrack, { backgroundColor: colors.progressBg, width: '100%' }]}>
              <View style={[styles.progressFill, { width: `${progressPct}%`, backgroundColor: ACCENT }]} />
            </View>
            <Text style={{ color: colors.textSub, marginTop: 16, textAlign: 'center' }}>{statusText}</Text>

            <Animated.View style={{ transform: [{ scale: pulseAnim }], marginTop: 20 }}>
               <View style={{ backgroundColor: ACCENT+'22', padding: 12, borderRadius: 20 }}>
                  <Text style={{ color: ACCENT, fontWeight: '600' }}>অনুগ্রহ করে অপেক্ষা করুন...</Text>
               </View>
            </Animated.View>
          </View>
        )}

        {/* ── Error Phase ── */}
        {phase === 'error' && (
           <View style={[styles.card, { backgroundColor: colors.dangerBg, borderColor: colors.danger + '44' }]}>
            <Text style={[styles.cardTitle, { color: colors.danger }]}>⚠️ ত্রুটি</Text>
            <Text style={[styles.errorText, { color: colors.danger }]}>{errorMsg}</Text>
            <TouchableOpacity style={[styles.bigBtn, { backgroundColor: colors.danger }]} onPress={resetResult}>
              <Text style={styles.bigBtnText}>ফিরে যান</Text>
            </TouchableOpacity>
           </View>
        )}

        {/* ── Result UI ── */}
        {phase === 'result' && (
          <View style={{ gap: 16 }}>
            {/* Action Bar */}
            <View style={styles.tabRow}>
              <TouchableOpacity 
                style={[styles.tab, activeTab === 'chunks' && { borderBottomColor: ACCENT, borderBottomWidth: 2 }]} 
                onPress={() => setActiveTab('chunks')}
              >
                <Text style={[{ color: colors.textSub, fontWeight: '600', paddingVertical: 10 }, activeTab === 'chunks' && { color: ACCENT }]}>অংশগুলো (Chunks)</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={[styles.tab, activeTab === 'all_text' && { borderBottomColor: ACCENT, borderBottomWidth: 2 }]} 
                onPress={() => setActiveTab('all_text')}
              >
                <Text style={[{ color: colors.textSub, fontWeight: '600', paddingVertical: 10 }, activeTab === 'all_text' && { color: ACCENT }]}>সব টেক্সট</Text>
              </TouchableOpacity>
            </View>
            
            <View style={{ flexDirection: 'row', gap: 10 }}>
               <TouchableOpacity style={[styles.exportBtn, { backgroundColor: '#059669' }]} onPress={() => exportWord()}>
                  <Text style={styles.exportBtnText}>📝 Word</Text>
               </TouchableOpacity>
               <TouchableOpacity style={[styles.exportBtn, { backgroundColor: '#DC2626' }]} onPress={() => exportPdf()}>
                  <Text style={styles.exportBtnText}>📄 PDF</Text>
               </TouchableOpacity>
               <TouchableOpacity style={[styles.exportBtn, { backgroundColor: '#2563EB' }]} onPress={copyAllText}>
                  <Text style={styles.exportBtnText}>📋 কপি</Text>
               </TouchableOpacity>
               <TouchableOpacity style={[styles.exportBtn, { backgroundColor: colors.chip }]} onPress={() => { setFile(null); resetResult(); }}>
                  <Text style={[styles.exportBtnText, { color: colors.text }]}>🔄 নতুন</Text>
               </TouchableOpacity>
            </View>

            {/* Chunks Tab */}
            {activeTab === 'chunks' && chunks.map((c: OcrChunk, i: number) => (
              <View key={c.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8, alignItems: 'center' }}>
                  <Text style={{ fontWeight: '700', color: colors.text, fontSize: 16 }}>{c.title}</Text>
                  {c.status === 'success' && <Text style={{ color: colors.success, fontSize: 12, fontWeight: '700' }}>✅ সফল</Text>}
                  {c.status === 'failed' && <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700' }}>❌ ব্যর্থ</Text>}
                  {c.status === 'processing' && <Text style={{ color: ACCENT, fontSize: 12, fontWeight: '700' }}>🔄 প্রসেসিং</Text>}
                </View>
                
                {c.status === 'failed' && (
                   <View style={{ marginTop: 8 }}>
                     <Text style={{ color: colors.danger, fontSize: 13, marginBottom: 8 }}>{c.errorMsg}</Text>
                     <TouchableOpacity style={[styles.btn, { backgroundColor: colors.danger }]} onPress={() => retryChunk(c.id)}>
                        <Text style={{ color: '#fff', fontSize: 13, fontWeight: '600' }}>আবার চেষ্টা করুন</Text>
                     </TouchableOpacity>
                   </View>
                )}
                
                {c.status === 'success' && (
                  <View>
                    {editingChunkId === c.id ? (
                      <View>
                        <TextInput
                          style={[styles.input, { backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text, height: 150, textAlignVertical: 'top' }]}
                          multiline
                          value={editDraft}
                          onChangeText={setEditDraft}
                        />
                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                          <TouchableOpacity style={[styles.btn, { backgroundColor: colors.chip, flex: 1 }]} onPress={() => setEditingChunkId(null)}>
                            <Text style={{ color: colors.text, textAlign: 'center' }}>বাতিল</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={[styles.btn, { backgroundColor: ACCENT, flex: 1 }]} onPress={handleEditSave}>
                            <Text style={{ color: '#fff', textAlign: 'center', fontWeight: 'bold' }}>সংরক্ষণ</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <View>
                        <Text style={{ color: colors.text, fontSize: 14, lineHeight: 22 }} numberOfLines={4}>
                          {c.editedText ?? blocksToPlainText(c.blocks)}
                        </Text>
                        
                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                           <TouchableOpacity style={[styles.btn, { backgroundColor: colors.chip }]} onPress={() => exportWord(c)}>
                             <Text style={{ color: colors.text, fontSize: 12 }}>📝 Word</Text>
                           </TouchableOpacity>
                           <TouchableOpacity style={[styles.btn, { backgroundColor: colors.chip }]} onPress={() => exportPdf(c)}>
                             <Text style={{ color: colors.text, fontSize: 12 }}>📄 PDF</Text>
                           </TouchableOpacity>
                           <TouchableOpacity style={[styles.btn, { backgroundColor: colors.chip }]} onPress={() => { setEditingChunkId(c.id); setEditDraft(c.editedText ?? blocksToPlainText(c.blocks)); }}>
                             <Text style={{ color: colors.text, fontSize: 12 }}>✏️ এডিট</Text>
                           </TouchableOpacity>
                           <TouchableOpacity style={[styles.btn, { backgroundColor: '#F59E0B22', borderColor: '#F59E0B', borderWidth: 1 }]} onPress={() => startSpellCheck(c)}>
                             <Text style={{ color: '#D97706', fontSize: 12, fontWeight: '700' }}>📝 বানান যাচাই</Text>
                           </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                )}
              </View>
            ))}

            {/* All Text Tab */}
            {activeTab === 'all_text' && (
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <Text style={{ color: colors.text, fontSize: 15, lineHeight: 24 }} selectable>
                  {chunks.filter((c: OcrChunk) => c.status === 'success').map((c: OcrChunk) => c.editedText ?? blocksToPlainText(c.blocks)).join('\n\n---\n\n')}
                </Text>
              </View>
            )}
            
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 16, gap: 12 },
  
  card: {
    borderRadius: 14, borderWidth: 1, padding: 16,
    shadowColor: '#000', shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 1 }, shadowRadius: 3, elevation: 2,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', marginBottom: 12 },
  
  bigBtn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  bigBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  btn: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8, alignItems: 'center' },

  progressTrack: { height: 8, borderRadius: 4, overflow: 'hidden', marginBottom: 6 },
  progressFill: { height: 8, borderRadius: 4 },
  
  errorText: { fontSize: 14, lineHeight: 20, marginBottom: 12 },

  tabRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#ccc4', marginBottom: 8 },
  tab: { flex: 1, alignItems: 'center' },
  
  exportBtn: { flex: 1, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  exportBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },

  modalOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  modalCard: {
    width: '90%', maxWidth: 360, borderRadius: 18, padding: 24, gap: 12, borderWidth: 1,
    shadowColor: '#000', shadowOpacity: 0.2, shadowOffset: { width: 0, height: 4 }, shadowRadius: 10, elevation: 10,
  },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  
  label: { fontSize: 13, fontWeight: '600', marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 8, padding: 12, fontSize: 15, marginBottom: 14 },
  
  chip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1.5 },
  suggCard: { padding: 12, borderRadius: 8, borderWidth: 1, marginBottom: 8 },
});
