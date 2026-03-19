import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, Alert, StyleSheet, Image,
} from 'react-native';
import { WebView } from 'react-native-webview';
import * as DocumentPicker from 'expo-document-picker';
import {
  ProgressView, ResultView, ErrorView, FilePicker, SectionCard, useToolStyles, ToolState, saveFile, usePreloadedFile,
} from '@/components/ToolShell';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import JSZip from 'jszip';
import PasswordModal from '@/components/PasswordModal';
import { usePassword } from '@/context/PasswordContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';
import {
  isPdfjsCached, ensurePdfjsCached, buildAndSaveRenderHtml,
} from '@/utils/pdfjs-cache';

const COLOR = '#65A30D';

type ConvertFormat = 'jpeg' | 'png';

interface PageImage {
  pageNum: number;
  uri: string;
}

export default function PdfToImageScreen() {
  const { colors } = useToolStyles();
  const { getPassword, setPassword } = usePassword();
  const { setContinueFile } = useContinue();
  const countPages = usePdfjsPageCount();
  const ts = useToolStyles();

  const [file, setFile] = useState<{ name: string; uri: string } | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [format, setFormat] = useState<ConvertFormat>('jpeg');

  const [phase, setPhase] = useState<ToolState>('idle');
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [images, setImages] = useState<PageImage[]>([]);
  const [webViewUri, setWebViewUri] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  
  const webviewRef = useRef<WebView>(null);
  const totalPagesRef = useRef(0);
  const currentPageRef = useRef(1);

  const [libCached, setLibCached] = useState<boolean | null>(null);

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const pendingUri = useRef<string | null>(null);
  const pendingName = useRef<string | null>(null);

  useEffect(() => {
    isPdfjsCached().then(setLibCached);
  }, []);

  usePreloadedFile((uri, name) => {
    setFile({ name, uri });
    loadPageCount(uri, name);
  });

  const loadPageCount = async (uri: string, name: string) => {
    try {
      const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const password = getPassword(name);
      setPageCount(await countPages(b64, password));
    } catch (e: unknown) {
      const err = e as Error;
      const emsg = (err?.message || '').toLowerCase();
      if (emsg.includes('password') || emsg.includes('encrypt')) {
        pendingUri.current = uri;
        pendingName.current = name;
        setPasswordError('');
        setShowPasswordModal(true);
      } else {
        setPageCount(0);
      }
    }
  };

  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (r.canceled) return;
    const assets = r.assets;
    if (!assets || assets.length === 0) return;
    const a = assets[0];
    setFile({ name: a.name, uri: a.uri });
    setPhase('idle');
    setImages([]);
    await loadPageCount(a.uri, a.name);
  };

  const handlePasswordSubmit = async (pwd: string) => {
    const uri = pendingUri.current;
    const name = pendingName.current;
    if (!uri || !name) return;
    try {
      const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const n = await countPages(b64, pwd);
      setPassword(name, pwd);
      setPageCount(n);
      setShowPasswordModal(false);
      setPasswordError('');
      pendingUri.current = null;
      pendingName.current = null;
    } catch {
      setPasswordError('ভুল পাসওয়ার্ড। আবার চেষ্টা করুন।');
    }
  };

  const startConversion = async () => {
    if (!file) return;
    setImages([]);
    setErrorMsg('');

    try {
      const alreadyCached = await isPdfjsCached();

      if (!alreadyCached) {
        setPhase('processing');
        setProgress(0);
        setStatusText('PDF.js লাইব্রেরি ডাউনলোড হচ্ছে...');
        await ensurePdfjsCached((fraction) => {
          setProgress(Math.round(fraction * 50));
          setStatusText(`ডাউনলোড হচ্ছে — ${Math.round(fraction * 100)}%`);
        });
        setLibCached(true);
      }

      setPhase('processing');
      setStatusText('PDF লোড হচ্ছে...');

      const password = getPassword(file.name);
      const htmlPath = await buildAndSaveRenderHtml(file.uri, format, password || '');
      setWebViewUri(htmlPath);
    } catch (e: unknown) {
      const err = e as Error;
      setPhase('error');
      setErrorMsg(err.message || 'ফাইল পড়তে সমস্যা হয়েছে');
    }
  };

  const handleWebViewMessage = async (event: any) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'init') {
        setStatusText(`মোট ${msg.numPages} পেজ রেন্ডার হবে`);
        totalPagesRef.current = msg.numPages;
        currentPageRef.current = 1;
        // Start rendering first page
        webviewRef.current?.injectJavaScript(`window.renderPage(1); true;`);
      } else if (msg.type === 'page') {
        const base64 = msg.data.replace(/^data:image\/\w+;base64,/, '');
        const ext = format === 'png' ? 'png' : 'jpg';
        const filename = `render_page_${msg.pageNum}_${Date.now()}.${ext}`;
        const uri = await saveFile(base64, filename);
        
        const pg: PageImage = { pageNum: msg.pageNum, uri };
        setImages((prev: PageImage[]) => [...prev, pg]);
        
        const baseProgress = libCached ? 0 : 50;
        const availableProgress = libCached ? 100 : 50;
        const pct = baseProgress + Math.round((msg.pageNum / totalPagesRef.current) * availableProgress);
        setProgress(pct);
        setStatusText(`পেজ ${msg.pageNum} / ${totalPagesRef.current} রেন্ডার হয়েছে`);
        
        // Render next page or finish
        if (msg.pageNum < totalPagesRef.current) {
          currentPageRef.current = msg.pageNum + 1;
          webviewRef.current?.injectJavaScript(`window.renderPage(${currentPageRef.current}); true;`);
        } else {
          setWebViewUri(null);
          setPhase('result');
          setProgress(100);
        }
      } else if (msg.type === 'error') {
        setWebViewUri(null);
        setPhase('error');
        setErrorMsg(msg.message || 'রেন্ডার ব্যর্থ হয়েছে');
      }
    } catch (e: unknown) {
        console.warn('WebView Message Error:', e);
    }
  };

  const shareImage = async (img: PageImage) => {
    try {
      await Sharing.shareAsync(img.uri, { mimeType: format === 'png' ? 'image/png' : 'image/jpeg' });
    } catch (e: unknown) {
      const err = e as Error;
      Alert.alert('ত্রুটি', err.message);
    }
  };

  const shareAll = async () => {
    try {
      setStatusText('ZIP তৈরি হচ্ছে...');
      const zip = new JSZip();
      const ext = format === 'png' ? 'png' : 'jpg';
      for (const img of images) {
        const base64 = await FileSystem.readAsStringAsync(img.uri, { encoding: FileSystem.EncodingType.Base64 });
        zip.file(`page_${img.pageNum}.${ext}`, base64, { base64: true });
      }
      const zipBase64 = await zip.generateAsync({ type: 'base64' });
      const basename = file?.name.replace(/\.pdf$/i, '') || 'images';
      const zipName = `${basename}_images.zip`;
      const path = await saveFile(zipBase64, zipName);
      await Sharing.shareAsync(path, { mimeType: 'application/zip' });
    } catch (e: unknown) {
      const err = e as Error;
      Alert.alert('ত্রুটি', err.message);
    } finally {
        setStatusText('');
    }
  };

  const handleEditMore = async () => {
    if (!file) return;
    setContinueFile({ name: file.name, uri: file.uri });
    router.push('/');
  };

  const reset = () => {
    setFile(null);
    setPageCount(0);
    setPhase('idle');
    setImages([]);
    setWebViewUri(null);
    setErrorMsg('');
    setProgress(0);
  };

  const s = styles(colors);

  return (
    <View style={ts.container}>
      <PasswordModal
        visible={showPasswordModal}
        fileName={pendingName.current || file?.name || ''}
        onSubmit={handlePasswordSubmit}
        onCancel={() => { setShowPasswordModal(false); setPasswordError(''); }}
        error={passwordError}
      />

      {webViewUri && phase === 'processing' && (
        <WebView
          ref={webviewRef}
          source={{ uri: webViewUri }}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
          javaScriptEnabled
          allowFileAccess
          allowFileAccessFromFileURLs
          allowUniversalAccessFromFileURLs
          originWhitelist={['file://*', '*']}
          onMessage={handleWebViewMessage}
          onError={() => { setPhase('error'); setErrorMsg('WebView ত্রুটি'); setWebViewUri(null); }}
        />
      )}

      {phase === 'processing' && (
        <ProgressView
          progress={progress}
          statusText={statusText}
          label={statusText.includes('ডাউনলোড') ? "PDF.js ডাউনলোড হচ্ছে (একবারই)..." : "পেজ রেন্ডার হচ্ছে..."}
          accentColor={COLOR}
        />
      )}

      {phase === 'error' && <ErrorView message={errorMsg} onRetry={startConversion} onStartOver={reset} />}

      {phase === 'result' && (
        <ScrollView contentContainerStyle={ts.content}>
          <View style={[s.successHeader, { backgroundColor: COLOR + '18', borderColor: COLOR + '44' }]}>
            <Text style={{ fontSize: 24 }}>✅</Text>
            <View style={{ flex: 1 }}>
              <Text style={[s.successTitle, { color: COLOR }]}>
                {images.length} পেজ সফলভাবে রূপান্তরিত!
              </Text>
              <Text style={{ fontSize: 12, color: colors.textSub }}>{format.toUpperCase()} ফরম্যাট • স্কেল ১.৮×</Text>
            </View>
          </View>

          <View style={s.btnRow}>
            <TouchableOpacity
              style={[s.bigBtn, { backgroundColor: COLOR, flex: 1 }]}
              onPress={shareAll}
            >
              <Text style={s.bigBtnText}>📦 সব ZIP করে শেয়ার</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.bigBtn, { backgroundColor: colors.card, borderWidth: 1.5, borderColor: COLOR + '55', flex: 0.55 }]}
              onPress={handleEditMore}
            >
              <Text style={[s.bigBtnText, { color: COLOR }]}>✏️ আরও এডিট</Text>
            </TouchableOpacity>
          </View>

          <Text style={[s.gridLabel, { color: colors.textMuted }]}>
            পেজ-ভিত্তিক শেয়ার করতে ট্যাপ করুন:
          </Text>
          <View style={s.grid}>
            {images.map((img: PageImage) => (
              <TouchableOpacity
                key={img.pageNum}
                style={[s.imgCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
                onPress={() => shareImage(img)}
                activeOpacity={0.75}
              >
                <Image
                  source={{ uri: img.uri }}
                  style={s.thumbnail}
                  resizeMode="cover"
                />
                <View style={[s.pageNumBar, { backgroundColor: COLOR + '18' }]}>
                  <Text style={[s.pageNumText, { color: COLOR }]}>পেজ {img.pageNum}</Text>
                  <Text style={s.shareHint}>⬇ শেয়ার</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity style={[s.resetBtn, { borderColor: colors.cardBorder, backgroundColor: colors.card }]} onPress={reset}>
            <Text style={{ color: colors.textSub, fontWeight: '600' }}>↺ আবার শুরু করুন</Text>
          </TouchableOpacity>
        </ScrollView>
      )}

      {phase === 'idle' && (
        <ScrollView contentContainerStyle={ts.content}>
          <Text style={ts.desc}>
            PDF-এর প্রতিটি পেজকে ছবিতে রূপান্তর করুন — সম্পূর্ণ অফলাইনে
          </Text>

          <FilePicker
            onPick={pickFile}
            color={COLOR}
            fileName={file ? `${file.name}${pageCount > 0 ? ` — ${pageCount} পেজ` : ''}` : undefined}
          />

          {file && pageCount > 0 && (
            <View style={[s.infoBox, { backgroundColor: COLOR + '14', borderColor: COLOR + '44' }]}>
              <Text style={{ color: COLOR, fontSize: 13, fontWeight: '700' }}>
                📄 {pageCount}টি পেজ পাওয়া গেছে
              </Text>
              <Text style={{ color: COLOR, fontSize: 11, marginTop: 2 }}>
                রূপান্তরের পর {pageCount}টি ছবি পাবেন
              </Text>
            </View>
          )}

          <SectionCard>
            <Text style={ts.label}>আউটপুট ফরম্যাট</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {(['jpeg', 'png'] as ConvertFormat[]).map(f => (
                <TouchableOpacity
                  key={f}
                  onPress={() => setFormat(f)}
                  style={{
                    flex: 1, paddingVertical: 12, borderRadius: 10, borderWidth: 1.5,
                    borderColor: format === f ? COLOR : colors.cardBorder,
                    backgroundColor: format === f ? COLOR + '12' : colors.bg,
                    alignItems: 'center',
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={{ fontSize: 20, marginBottom: 4 }}>{f === 'jpeg' ? '🖼️' : '🔳'}</Text>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: format === f ? COLOR : colors.text }}>
                    {f.toUpperCase()}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                    {f === 'jpeg' ? 'ছোট ফাইল, ভালো মান' : 'স্বচ্ছতা সহ'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </SectionCard>

          <SectionCard>
            <Text style={ts.label}>রেন্ডারিং পদ্ধতি</Text>
            <View style={[s.featureRow, { backgroundColor: COLOR + '10', borderColor: COLOR + '33' }]}>
              <Text style={{ fontSize: 18, marginRight: 10 }}>
                {libCached === true ? '✅' : libCached === false ? '📥' : '⏳'}
              </Text>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: COLOR }}>
                  {libCached === true
                    ? 'PDF.js ডিভাইসে সেভ আছে — সম্পূর্ণ অফলাইন'
                    : libCached === false
                      ? 'প্রথমবার — PDF.js ডাউনলোড হবে (~900KB)'
                      : 'লাইব্রেরি যাচাই করা হচ্ছে...'}
                </Text>
                <Text style={{ fontSize: 11, color: colors.textSub, marginTop: 2 }}>
                  {libCached === true
                    ? 'ইন্টারনেট ছাড়াই প্রতিটি পেজ উচ্চমানের ছবিতে রূপান্তরিত হবে'
                    : libCached === false
                      ? 'পরের বার থেকে আর ইন্টারনেট লাগবে না'
                      : ''}
                </Text>
              </View>
            </View>
          </SectionCard>

          {file && (
            <TouchableOpacity
              style={[ts.actionBtn, { backgroundColor: COLOR }]}
              onPress={startConversion}
            >
              <Text style={ts.actionBtnText}>🔄 রূপান্তর শুরু করুন</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = (colors: {
  bg: string;
  card: string;
  cardBorder: string;
  text: string;
  textSub: string;
  textMuted: string;
}) => StyleSheet.create({
  successHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 12, padding: 14, borderWidth: 1, marginBottom: 14,
  },
  successTitle: { fontSize: 15, fontWeight: '800' },
  btnRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  bigBtn: { paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  bigBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  gridLabel: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
  imgCard: { borderRadius: 10, overflow: 'hidden', borderWidth: 1, width: '47%' },
  thumbnail: { width: '100%', height: 160 },
  pageNumBar: { paddingVertical: 6, paddingHorizontal: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  pageNumText: { fontSize: 11, fontWeight: '700' },
  shareHint: { fontSize: 10, color: '#94A3B8' },
  resetBtn: { paddingVertical: 14, borderRadius: 12, alignItems: 'center', borderWidth: 1 },
  infoBox: { borderRadius: 10, padding: 12, borderWidth: 1, marginBottom: 12 },
  featureRow: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: 10, padding: 12, borderWidth: 1 },
});

