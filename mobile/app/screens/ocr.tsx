import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, StyleSheet,
  Share, ActivityIndicator, TextInput,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { WebView } from 'react-native-webview';
import { useTheme } from '@/context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  isPdfjsCached, ensurePdfjsCached, getPdfjsLocalPath,
} from '@/utils/pdfjs-cache';

const COLOR = '#7C3AED';

type Phase = 'idle' | 'downloading' | 'extracting' | 'result' | 'error';
type Scope = 'current' | 'all';

function buildOcrHtml(pdfBase64: string, scope: Scope, pageNum: number): string {
  const pdfJsFilename = getPdfjsLocalPath().split('/').pop()!;
  const safeB64 = pdfBase64.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  const pageScript = scope === 'current'
    ? `
    var page = await pdf.getPage(${pageNum});
    var content = await page.getTextContent();
    var text = content.items.map(function(i){ return i.str; }).join(' ');
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'page', pageNum: ${pageNum}, numPages: 1, text: text
    }));
    window.ReactNativeWebView.postMessage(JSON.stringify({type:'done', numPages:1}));
    `
    : `
    var numPages = pdf.numPages;
    window.ReactNativeWebView.postMessage(JSON.stringify({type:'init', numPages: numPages}));
    for(var p = 1; p <= numPages; p++) {
      var page = await pdf.getPage(p);
      var content = await page.getTextContent();
      var text = content.items.map(function(i){ return i.str; }).join(' ');
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'page', pageNum: p, numPages: numPages, text: text
      }));
      await new Promise(function(r){ setTimeout(r, 10); });
    }
    window.ReactNativeWebView.postMessage(JSON.stringify({type:'done', numPages: numPages}));
    `;

  return `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body>
<script src="./${pdfJsFilename}"><\/script>
<script>
(async function(){
  try {
    if(typeof pdfjsLib === 'undefined'){
      window.ReactNativeWebView.postMessage(JSON.stringify({type:'error',message:'PDF.js লোড হয়নি'}));
      return;
    }
    pdfjsLib.GlobalWorkerOptions.workerSrc = '';
    var b64 = '${safeB64}';
    var binary = atob(b64);
    var buf = new Uint8Array(binary.length);
    for(var i=0;i<binary.length;i++) buf[i]=binary.charCodeAt(i);
    var pdf = await pdfjsLib.getDocument({data: buf}).promise;
    ${pageScript}
  } catch(e){
    window.ReactNativeWebView.postMessage(JSON.stringify({type:'error',message:String(e)}));
  }
})();
<\/script>
</body></html>`;
}

export default function OcrScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ uri?: string; name?: string; page?: string }>();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(
    params.uri && params.name ? { uri: params.uri, name: params.name } : null
  );
  const [scope, setScope] = useState<Scope>('current');
  const [pageInput, setPageInput] = useState(params.page || '1');
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [extractedPages, setExtractedPages] = useState<{ num: number; text: string }[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [webViewHtml, setWebViewHtml] = useState<string | null>(null);

  const webViewRef = useRef<WebView>(null);

  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (r.canceled) return;
    setFile({ name: r.assets[0].name, uri: r.assets[0].uri });
    setPhase('idle');
    setExtractedPages([]);
    setPageInput('1');
  };

  const startOcr = async () => {
    if (!file) return;
    const pageNum = parseInt(pageInput, 10) || 1;
    setExtractedPages([]);
    setErrorMsg('');
    setProgress(0);

    try {
      const cached = await isPdfjsCached();
      if (!cached) {
        setPhase('downloading');
        setStatusText('PDF.js লাইব্রেরি ডাউনলোড হচ্ছে...');
        await ensurePdfjsCached((f) => {
          setProgress(Math.round(f * 100));
          setStatusText(`ডাউনলোড হচ্ছে — ${Math.round(f * 100)}%`);
        });
      }

      setPhase('extracting');
      setStatusText('PDF পড়া হচ্ছে...');

      const b64 = await FileSystem.readAsStringAsync(file.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const html = buildOcrHtml(b64, scope, pageNum);
      const htmlPath = FileSystem.documentDirectory! + 'ocr_current.html';
      await FileSystem.writeAsStringAsync(htmlPath, html, { encoding: FileSystem.EncodingType.UTF8 });
      setWebViewHtml(htmlPath);
    } catch (e: any) {
      setPhase('error');
      setErrorMsg(e.message || 'ফাইল পড়তে সমস্যা হয়েছে');
    }
  };

  const handleWebViewMessage = (event: any) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'init') {
        setStatusText(`${msg.numPages} পেজ থেকে টেক্সট বের করা হচ্ছে...`);
      } else if (msg.type === 'page') {
        setExtractedPages(prev => [...prev, { num: msg.pageNum, text: msg.text || '' }]);
        setProgress(Math.round((msg.pageNum / msg.numPages) * 100));
        setStatusText(`পেজ ${msg.pageNum} / ${msg.numPages} প্রসেস হয়েছে`);
      } else if (msg.type === 'done') {
        setWebViewHtml(null);
        setPhase('result');
        setProgress(100);
      } else if (msg.type === 'error') {
        setWebViewHtml(null);
        setPhase('error');
        setErrorMsg(msg.message || 'টেক্সট বের করা যায়নি');
      }
    } catch {}
  };

  const fullText = extractedPages.map(p => (extractedPages.length > 1 ? `── পেজ ${p.num} ──\n` : '') + p.text).join('\n\n');
  const hasText = extractedPages.some(p => p.text.trim().length > 0);

  const shareText = async () => {
    if (!fullText.trim()) return;
    await Share.share({ message: fullText });
  };

  const reset = () => {
    setPhase('idle');
    setExtractedPages([]);
    setProgress(0);
    setWebViewHtml(null);
    setErrorMsg('');
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg, paddingBottom: insets.bottom }]}>
      {/* Hidden WebView */}
      {webViewHtml && phase === 'extracting' && (
        <WebView
          ref={webViewRef}
          source={{ uri: webViewHtml }}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
          javaScriptEnabled
          allowFileAccess
          allowFileAccessFromFileURLs
          allowUniversalAccessFromFileURLs
          originWhitelist={['file://*', '*']}
          onMessage={handleWebViewMessage}
          onError={() => { setPhase('error'); setErrorMsg('WebView ত্রুটি'); setWebViewHtml(null); }}
        />
      )}

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">

        {/* File picker */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>📄 PDF ফাইল</Text>
          {file ? (
            <View style={styles.fileRow}>
              <Text style={[styles.fileName, { color: colors.text }]} numberOfLines={2}>{file.name}</Text>
              <TouchableOpacity onPress={pickFile} style={[styles.changeBtn, { borderColor: colors.inputBorder }]}>
                <Text style={[styles.changeBtnText, { color: colors.accent }]}>পরিবর্তন</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity style={[styles.pickBtn, { backgroundColor: COLOR }]} onPress={pickFile}>
              <Text style={styles.pickBtnText}>📂 ফাইল বাছাই করুন</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Scope selector */}
        {file && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>📋 কোন অংশ?</Text>
            <View style={styles.scopeRow}>
              <TouchableOpacity
                style={[styles.scopeBtn, scope === 'current' && { backgroundColor: COLOR }]}
                onPress={() => setScope('current')}
              >
                <Text style={[styles.scopeBtnText, { color: scope === 'current' ? '#fff' : colors.textSub }]}>
                  নির্দিষ্ট পেজ
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.scopeBtn, scope === 'all' && { backgroundColor: COLOR }]}
                onPress={() => setScope('all')}
              >
                <Text style={[styles.scopeBtnText, { color: scope === 'all' ? '#fff' : colors.textSub }]}>
                  সম্পূর্ণ PDF
                </Text>
              </TouchableOpacity>
            </View>

            {scope === 'current' && (
              <View style={styles.pageInputRow}>
                <Text style={[styles.pageInputLabel, { color: colors.text }]}>পেজ নম্বর:</Text>
                <TextInput
                  style={[styles.pageInput, { backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text }]}
                  keyboardType="number-pad"
                  value={pageInput}
                  onChangeText={setPageInput}
                  placeholder="১"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            )}

            <TouchableOpacity
              style={[styles.runBtn, { backgroundColor: COLOR, opacity: phase === 'extracting' || phase === 'downloading' ? 0.6 : 1 }]}
              onPress={startOcr}
              disabled={phase === 'extracting' || phase === 'downloading'}
            >
              <Text style={styles.runBtnText}>
                {phase === 'extracting' || phase === 'downloading' ? '⏳ প্রসেস হচ্ছে...' : '🔍 টেক্সট বের করুন'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Progress */}
        {(phase === 'downloading' || phase === 'extracting') && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.progressHeader}>
              <ActivityIndicator size="small" color={COLOR} />
              <Text style={[styles.statusText, { color: colors.text }]}>{statusText}</Text>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: colors.progressBg }]}>
              <View style={[styles.progressFill, { width: `${progress}%`, backgroundColor: COLOR }]} />
            </View>
            <Text style={[styles.progressPct, { color: colors.textSub }]}>{progress}%</Text>
          </View>
        )}

        {/* Error */}
        {phase === 'error' && (
          <View style={[styles.card, { backgroundColor: colors.dangerBg, borderColor: colors.danger + '44' }]}>
            <Text style={[styles.cardTitle, { color: colors.danger }]}>⚠️ ত্রুটি</Text>
            <Text style={[styles.errorText, { color: colors.danger }]}>{errorMsg}</Text>
            <TouchableOpacity style={[styles.runBtn, { backgroundColor: colors.danger, marginTop: 12 }]} onPress={reset}>
              <Text style={styles.runBtnText}>আবার চেষ্টা করুন</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Result */}
        {phase === 'result' && (
          <>
            <View style={[styles.card, { backgroundColor: colors.successBg, borderColor: colors.success + '44' }]}>
              <View style={styles.resultHeader}>
                <Text style={{ fontSize: 22 }}>✅</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { color: colors.success }]}>
                    {hasText ? 'টেক্সট পাওয়া গেছে' : 'টেক্সট পাওয়া যায়নি'}
                  </Text>
                  <Text style={[styles.resultSub, { color: colors.textSub }]}>
                    {hasText
                      ? `${extractedPages.length} পেজ থেকে ${fullText.trim().length} অক্ষর`
                      : 'স্ক্যান করা ইমেজ-ভিত্তিক PDF হতে পারে'}
                  </Text>
                </View>
              </View>
            </View>

            {!hasText && (
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <Text style={[styles.noTextNote, { color: colors.textSub }]}>
                  💡 এই PDF-টি সম্ভবত স্ক্যান করা ছবি দিয়ে তৈরি। এতে কোনো এম্বেড করা টেক্সট নেই।{'\n\n'}
                  এই ধরনের PDF থেকে টেক্সট বের করতে চাইলে প্রথমে PDF → Image তে রূপান্তর করুন, তারপর একটি ইমেজ-ভিত্তিক OCR অ্যাপ ব্যবহার করুন।
                </Text>
              </View>
            )}

            {hasText && (
              <>
                <TouchableOpacity
                  style={[styles.shareBtn, { backgroundColor: COLOR }]}
                  onPress={shareText}
                >
                  <Text style={styles.shareBtnText}>📤 টেক্সট শেয়ার / কপি করুন</Text>
                </TouchableOpacity>

                {extractedPages.map(p => (
                  <View key={p.num} style={[styles.pageCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                    {extractedPages.length > 1 && (
                      <View style={[styles.pageNumBadge, { backgroundColor: COLOR + '22' }]}>
                        <Text style={[styles.pageNumText, { color: COLOR }]}>পেজ {p.num}</Text>
                      </View>
                    )}
                    <Text
                      style={[styles.extractedText, { color: p.text.trim() ? colors.text : colors.textMuted }]}
                      selectable
                    >
                      {p.text.trim() || '(এই পেজে কোনো টেক্সট নেই)'}
                    </Text>
                  </View>
                ))}

                <TouchableOpacity style={[styles.runBtn, { backgroundColor: colors.chip, marginBottom: 20 }]} onPress={reset}>
                  <Text style={[styles.runBtnText, { color: colors.text }]}>🔄 আবার করুন</Text>
                </TouchableOpacity>
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 16, gap: 14 },

  card: {
    borderRadius: 14, borderWidth: 1, padding: 16,
    shadowColor: '#000', shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 1 }, shadowRadius: 3, elevation: 2,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', marginBottom: 12 },

  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fileName: { flex: 1, fontSize: 14, fontWeight: '500' },
  changeBtn: { borderWidth: 1, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 12 },
  changeBtnText: { fontSize: 13, fontWeight: '600' },

  pickBtn: {
    borderRadius: 10, paddingVertical: 14, alignItems: 'center',
  },
  pickBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  scopeRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  scopeBtn: {
    flex: 1, paddingVertical: 10, borderRadius: 10,
    alignItems: 'center', backgroundColor: 'transparent',
    borderWidth: 1.5, borderColor: '#7C3AED44',
  },
  scopeBtnText: { fontSize: 14, fontWeight: '700' },

  pageInputRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  pageInputLabel: { fontSize: 14, fontWeight: '600' },
  pageInput: {
    borderWidth: 1, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12,
    fontSize: 16, fontWeight: '700', width: 80, textAlign: 'center',
  },

  runBtn: {
    borderRadius: 12, paddingVertical: 14, alignItems: 'center',
  },
  runBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  progressHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  statusText: { flex: 1, fontSize: 13 },
  progressTrack: { height: 6, borderRadius: 3, overflow: 'hidden', marginBottom: 6 },
  progressFill: { height: 6, borderRadius: 3 },
  progressPct: { fontSize: 12, textAlign: 'right' },

  errorText: { fontSize: 14, lineHeight: 20 },

  resultHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  resultSub: { fontSize: 13, marginTop: 2 },

  noTextNote: { fontSize: 14, lineHeight: 22 },

  shareBtn: {
    borderRadius: 12, paddingVertical: 14, alignItems: 'center',
  },
  shareBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  pageCard: {
    borderRadius: 12, borderWidth: 1, padding: 14,
    shadowColor: '#000', shadowOpacity: 0.04,
    shadowOffset: { width: 0, height: 1 }, shadowRadius: 2, elevation: 1,
  },
  pageNumBadge: {
    alignSelf: 'flex-start', borderRadius: 6, paddingVertical: 3, paddingHorizontal: 10, marginBottom: 10,
  },
  pageNumText: { fontSize: 12, fontWeight: '700' },
  extractedText: { fontSize: 14, lineHeight: 22 },
});
