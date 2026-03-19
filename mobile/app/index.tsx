import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, StatusBar, Platform,
  ActivityIndicator, Modal, TextInput, KeyboardAvoidingView,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import Slider from '@react-native-community/slider';

import * as FileSystem from 'expo-file-system/legacy';

let Pdf: any = null;
if (Platform.OS !== 'web') {
  Pdf = require('react-native-pdf').default;
}
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { useContinue } from '@/context/ContinueContext';
import { usePdfjsPageCount } from '@/context/PdfjsPageCounterContext';
import { addHistory } from '@/utils/history';

type ViewMode = 'vertical' | 'horizontal' | 'book';

const VIEW_MODES: { id: ViewMode; icon: string; label: string }[] = [
  { id: 'vertical',   icon: '↕',  label: 'উল্লম্ব স্ক্রল' },
  { id: 'horizontal', icon: '↔',  label: 'পেজ বাই পেজ' },
  { id: 'book',       icon: '📖', label: 'বই মোড' },
];

export default function PdfReaderScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { setContinueFile } = useContinue();
  const countPages = usePdfjsPageCount();
  const params = useLocalSearchParams<{ uri?: string; name?: string }>();

  const [pdfUri, setPdfUri] = useState<string | null>(null);
  const [pdfFileName, setPdfFileName] = useState<string>('');
  const [pdfKey, setPdfKey] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [sliderValue, setSliderValue] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [pdfError, setPdfError] = useState(false);
  const [showPageModal, setShowPageModal] = useState(false);
  const [pageInputValue, setPageInputValue] = useState('');
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('vertical');

  const pdfRef = useRef<any>(null);
  const bookRightRef = useRef<any>(null);

  useEffect(() => {
    if (params.uri && params.name && !pdfUri) {
      setPdfUri(params.uri);
      setPdfFileName(params.name);
      setIsLoading(true);
      setPdfKey((k: number) => k + 1);
      
      FileSystem.readAsStringAsync(params.uri, { encoding: FileSystem.EncodingType.Base64 })
        .then((b64: string) => countPages(b64))
        .then((n: number) => {
          if (n > 0) setTotalPages(n);
        })
        .catch((e: any) => console.warn('Accurate page count failed:', e));
    }
  }, [params.uri, params.name]);

  const pickPdf = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        setCurrentPage(1);
        setTotalPages(null);
        setSliderValue(1);
        setPdfError(false);
        setIsLoading(true);
        setPdfFileName(result.assets[0].name || 'document.pdf');
        setPdfUri(result.assets[0].uri);
        setPdfKey((k: number) => k + 1);

        addHistory(result.assets[0].uri, result.assets[0].name || 'document.pdf');

        FileSystem.readAsStringAsync(result.assets[0].uri, { encoding: FileSystem.EncodingType.Base64 })
          .then((b64: string) => countPages(b64))
          .then((n: number) => {
            if (n > 0) setTotalPages(n);
          })
          .catch((e: any) => console.warn('Accurate page count failed:', e));
      }
    } catch (err) {
      console.error(err);
    }
  };

  const pickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 1,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        addHistory(result.assets[0].uri, result.assets[0].fileName || 'image.jpg');
        router.push({ pathname: '/screens/image-to-pdf', params: { uri: result.assets[0].uri } });
      }
    } catch (err) {
      console.error(err);
    }
  };

  const closePdf = () => {
    setPdfUri(null);
    setPdfFileName('');
    setCurrentPage(1);
    setTotalPages(null);
    setSliderValue(1);
    setPdfError(false);
    setIsLoading(false);
  };

  const goToPrevPage = () => {
    if (currentPage > 1) pdfRef.current?.setPage(currentPage - 1);
  };

  const goToNextPage = () => {
    if (!totalPages) return;
    if (currentPage < totalPages) pdfRef.current?.setPage(currentPage + 1);
  };

  const goToPageFromInput = () => {
    const page = parseInt(pageInputValue, 10);
    if (!isNaN(page) && totalPages && page >= 1 && page <= totalPages) {
      pdfRef.current?.setPage(page);
    }
    setShowPageModal(false);
    setPageInputValue('');
  };

  const retryPdf = () => {
    setPdfError(false);
    setIsLoading(true);
    setPdfKey((k: number) => k + 1);
  };

  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    setShowMoreMenu(false);
    // re-mount the PDF so horizontal/vertical switch takes effect
    setPdfKey((k: number) => k + 1);
    setIsLoading(true);
    // totalPages রিসেট করা হচ্ছে না — accurate count সংরক্ষণ করা হচ্ছে
  };

  const headerHeight = insets.top + 56;
  const readingPercent = totalPages ? Math.round((currentPage / totalPages) * 100) : 0;

  const pdfProps = () => ({
    key: pdfKey,
    source: { uri: pdfUri!, cache: true },
    fitPolicy: viewMode === 'horizontal' ? 2 : 0,
    horizontal: viewMode === 'horizontal',
    enablePaging: viewMode === 'horizontal',
    trustAllCerts: false,
    style: [styles.pdf, { marginTop: headerHeight }],
  });

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <StatusBar barStyle="light-content" backgroundColor={colors.navHeader} />

      {pdfUri ? (
        <View style={styles.pdfContainer}>

          {/* ── Single-page modes (vertical / horizontal) ── */}
          {viewMode !== 'book' && (
            <Pdf
              ref={pdfRef}
              {...pdfProps()}
              onLoadComplete={(n: number) => {
                setTotalPages((prev: number | null) => prev || n);
                setCurrentPage(1);
                setSliderValue(1);
                setIsLoading(false);
              }}
              onPageChanged={(p: number) => {
                setCurrentPage(p);
                setSliderValue(p);
              }}
              onError={() => { setIsLoading(false); setPdfError(true); }}
              onPressLink={(uri: string) => console.log('Link:', uri)}
            />
          )}



          {/* ── Header Bar ── */}
          <View style={[styles.header, { paddingTop: insets.top, backgroundColor: colors.navHeader }]}>
            <TouchableOpacity style={styles.headerBtn} onPress={closePdf}>
              <Text style={styles.headerBtnText}>← বন্ধ করুন</Text>
            </TouchableOpacity>
            <Text style={styles.headerTitle} numberOfLines={1} ellipsizeMode="middle">
              {pdfFileName}
            </Text>
            <View style={styles.headerRight}>
              <TouchableOpacity style={styles.headerIconBtn} onPress={() => {
                if (pdfUri && pdfFileName) {
                  setContinueFile({ uri: pdfUri, name: pdfFileName });
                }
                router.push('/tools');
              }}>
                <Text style={styles.headerIcon}>🔧</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.headerIconBtn}
                onPress={() => setShowMoreMenu((v: boolean) => !v)}
              >
                <Text style={styles.headerIcon}>⋮</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* ── ⋮ Dropdown Menu ── */}
          {showMoreMenu && (
            <TouchableOpacity
              style={StyleSheet.absoluteFillObject}
              activeOpacity={1}
              onPress={() => setShowMoreMenu(false)}
            >
              <View
                style={[
                  styles.moreMenu,
                  { top: headerHeight + 4, backgroundColor: colors.card, borderColor: colors.cardBorder },
                ]}
              >
                {/* Go to page */}
                <TouchableOpacity
                  style={styles.moreMenuItem}
                  onPress={() => {
                    setShowMoreMenu(false);
                    setPageInputValue(String(currentPage));
                    setShowPageModal(true);
                  }}
                >
                  <Text style={[styles.moreMenuText, { color: colors.text }]}>📖 পেজ নম্বরে যান</Text>
                </TouchableOpacity>

                {/* OCR */}
                <TouchableOpacity
                  style={styles.moreMenuItem}
                  onPress={() => {
                    setShowMoreMenu(false);
                    router.push({
                      pathname: '/screens/ocr',
                      params: { uri: pdfUri, name: pdfFileName, page: String(currentPage) },
                    } as any);
                  }}
                >
                  <Text style={[styles.moreMenuText, { color: colors.text }]}>🔍 OCR / টেক্সট বের করুন</Text>
                </TouchableOpacity>

                {/* Divider */}
                <View style={[styles.menuDivider, { backgroundColor: colors.cardBorder }]} />

                {/* View mode picker */}
                <Text style={[styles.moreMenuSection, { color: colors.textSub }]}>দেখার ধরন</Text>
                {VIEW_MODES.map(m => (
                  <TouchableOpacity
                    key={m.id}
                    style={styles.moreMenuItem}
                    onPress={() => changeViewMode(m.id)}
                  >
                    <Text style={[styles.moreMenuText, { color: viewMode === m.id ? colors.accent : colors.text }]}>
                      {m.icon}  {m.label}{viewMode === m.id ? '  ✓' : ''}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </TouchableOpacity>
          )}

          {/* ── Loading Overlay ── */}
          {isLoading && (
            <View style={[styles.overlay, { paddingTop: headerHeight }]}>
              <View style={[styles.loadingCard, { backgroundColor: colors.card }]}>
                <Text style={styles.overlayIcon}>📄</Text>
                <Text style={[styles.overlayFileName, { color: colors.text }]} numberOfLines={2}>
                  {pdfFileName}
                </Text>
                <ActivityIndicator size="large" color={colors.accent} style={{ marginTop: 14 }} />
                <Text style={[styles.overlayLabel, { color: colors.textSub }]}>লোড হচ্ছে...</Text>
              </View>
            </View>
          )}

          {/* ── Error Overlay ── */}
          {pdfError && (
            <View style={[styles.overlay, { paddingTop: headerHeight }]}>
              <View style={[styles.loadingCard, { backgroundColor: colors.card }]}>
                <Text style={styles.overlayIcon}>⚠️</Text>
                <Text style={[styles.overlayFileName, { color: colors.text }]}>PDF খোলা যায়নি</Text>
                <Text style={[styles.overlayLabel, { color: colors.textSub, marginTop: 8, textAlign: 'center' }]}>
                  ফাইলটি নষ্ট বা পাসওয়ার্ড সুরক্ষিত হতে পারে
                </Text>
                <View style={styles.errorButtons}>
                  <TouchableOpacity style={[styles.errorBtn, { backgroundColor: colors.accent }]} onPress={retryPdf}>
                    <Text style={styles.errorBtnText}>আবার চেষ্টা</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.errorBtn, { backgroundColor: colors.chip }]} onPress={closePdf}>
                    <Text style={[styles.errorBtnText, { color: colors.text }]}>অন্য ফাইল</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}

          {/* ── Bottom Navigation Bar ── */}
          {!isLoading && !pdfError && totalPages !== null && (
            <View
              style={[
                styles.pdfBottomBar,
                { paddingBottom: insets.bottom + 8, backgroundColor: colors.card, borderColor: colors.cardBorder },
              ]}
            >
              {/* Reading progress bar */}
              <View style={[styles.progressTrack, { backgroundColor: colors.progressBg }]}>
                <View style={[styles.progressFill, { width: `${readingPercent}%`, backgroundColor: colors.accent }]} />
              </View>

              {/* ← Page number → */}
              <View style={styles.pageControlRow}>
                <TouchableOpacity
                  style={[styles.pageNavBtn, { opacity: currentPage <= 1 ? 0.3 : 1 }]}
                  onPress={goToPrevPage}
                  disabled={currentPage <= 1}
                >
                  <Text style={[styles.pageNavBtnText, { color: colors.accent }]}>← আগের</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => { setPageInputValue(String(currentPage)); setShowPageModal(true); }}
                >
                  <Text style={[styles.pageText, { color: colors.text }]}>
                    {`${currentPage} / ${totalPages}`}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.pageNavBtn, {
                    opacity: currentPage >= totalPages ? 0.3 : 1,
                  }]}
                  onPress={goToNextPage}
                  disabled={currentPage >= totalPages}
                >
                  <Text style={[styles.pageNavBtnText, { color: colors.accent }]}>পরের →</Text>
                </TouchableOpacity>
              </View>

              {/* Slider */}
              {totalPages > 1 && (
                <Slider
                  style={styles.slider}
                  minimumValue={1}
                  maximumValue={totalPages}
                  step={1}
                  value={sliderValue}
                  onValueChange={(val: number) => {
                    setSliderValue(Math.min(Math.max(Math.round(val), 1), totalPages));
                  }}
                  onSlidingComplete={(val: number) => {
                    const page = Math.min(Math.max(Math.round(val), 1), totalPages);
                    pdfRef.current?.setPage(page);
                  }}
                  minimumTrackTintColor={colors.accent}
                  maximumTrackTintColor={colors.progressBg}
                  thumbTintColor={colors.accent}
                />
              )}

              {/* Bottom action row */}
              <View style={styles.bottomActionRow}>
                <TouchableOpacity
                  onPress={() => { setPageInputValue(String(currentPage)); setShowPageModal(true); }}
                >
                  <Text style={[styles.actionBtnText, { color: colors.accent }]}>📖 পেজে যান</Text>
                </TouchableOpacity>
                <Text style={[styles.viewModeLabel, { color: colors.textMuted }]}>
                  {VIEW_MODES.find(m => m.id === viewMode)?.icon}{' '}
                  {VIEW_MODES.find(m => m.id === viewMode)?.label}
                </Text>
                <Text style={[styles.readingPercentText, { color: colors.textSub }]}>
                  {readingPercent}% পড়া হয়েছে
                </Text>
              </View>
            </View>
          )}
        </View>
      ) : (
        /* Empty state */
        <View style={styles.emptyContainer}>
          <View style={styles.iconCircle}>
            <Text style={{ fontSize: 50 }}>📄</Text>
          </View>
          <Text style={[styles.title, { color: colors.text }]}>PDF রিডার</Text>
          <Text style={[styles.subtitle, { color: colors.textSub }]}>
            পিডিএফ আপলোড করুন বা ছবি থেকে পিডিএফ তৈরি করুন
          </Text>
          <View style={styles.buttonContainer}>
            <TouchableOpacity style={styles.button} onPress={pickPdf}>
              <Text style={styles.buttonText}>📄 PDF আপলোড</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.button, styles.imageButton]} onPress={pickImage}>
              <Text style={styles.buttonText}>🖼️ ছবি আপলোড</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.button, styles.toolsButton]}
              onPress={() => router.push('/tools')}
            >
              <Text style={styles.buttonText}>🧰 PDF টুলস দেখুন</Text>
            </TouchableOpacity>
            <View style={{ flexDirection: 'row', gap: 16, width: '100%' }}>
              <TouchableOpacity
                style={[styles.button, { backgroundColor: '#475569', flex: 1, paddingHorizontal: 10 }]}
                onPress={() => router.push('/screens/history')}
              >
                <Text style={[styles.buttonText, { fontSize: 13 }]}>📂 ফাইল হিস্ট্রি</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.button, { backgroundColor: '#475569', flex: 1, paddingHorizontal: 10 }]}
                onPress={() => router.push('/screens/settings')}
              >
                <Text style={[styles.buttonText, { fontSize: 13 }]}>⚙️ সেটিংস</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Go to Page Modal */}
      <Modal
        visible={showPageModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowPageModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            activeOpacity={1}
            onPress={() => { setShowPageModal(false); setPageInputValue(''); }}
          />
          <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>কোন পেজে যেতে চান?</Text>
            <Text style={[styles.modalSub, { color: colors.textSub }]}>মোট পেজ: {totalPages}</Text>
            <TextInput
              style={[
                styles.modalInput,
                { backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text },
              ]}
              keyboardType="number-pad"
              value={pageInputValue}
              onChangeText={setPageInputValue}
              placeholder={`১ – ${totalPages}`}
              placeholderTextColor={colors.textMuted}
              autoFocus
              onSubmitEditing={goToPageFromInput}
            />
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.chip }]}
                onPress={() => { setShowPageModal(false); setPageInputValue(''); }}
              >
                <Text style={[styles.modalBtnText, { color: colors.text }]}>বাতিল</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.accent }]}
                onPress={goToPageFromInput}
              >
                <Text style={[styles.modalBtnText, { color: '#fff' }]}>যান</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },

  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  iconCircle: {
    width: 100, height: 100, borderRadius: 50,
    backgroundColor: '#1D4ED820',
    justifyContent: 'center', alignItems: 'center', marginBottom: 24,
  },
  title: { fontSize: 26, fontWeight: '800', marginBottom: 12 },
  subtitle: { fontSize: 16, textAlign: 'center', marginBottom: 40, lineHeight: 22 },
  buttonContainer: { gap: 16, width: '100%', maxWidth: 320 },
  button: {
    backgroundColor: '#2563EB',
    paddingVertical: 16, paddingHorizontal: 24, borderRadius: 14,
    alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8,
    shadowColor: '#2563EB', shadowOpacity: 0.3, shadowOffset: { width: 0, height: 4 },
    shadowRadius: 8, elevation: 4,
  },
  imageButton: { backgroundColor: '#059669', shadowColor: '#059669' },
  toolsButton: { backgroundColor: '#7C3AED', shadowColor: '#7C3AED' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },

  pdfContainer: { flex: 1 },
  pdf: { flex: 1, width: '100%', height: '100%' },

  bookContainer: { flex: 1, flexDirection: 'row' },
  bookPage: { flex: 1, overflow: 'hidden' },
  pdfHalf: { flex: 1, width: '100%', height: '100%' },
  bookOverlay: { ...StyleSheet.absoluteFillObject },
  bookDivider: { width: 1 },

  header: {
    position: 'absolute', top: 0, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'flex-end',
    paddingBottom: 10, paddingHorizontal: 4,
    shadowColor: '#000', shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 2 }, shadowRadius: 4, elevation: 8,
  },
  headerBtn: { paddingHorizontal: 10, paddingVertical: 6 },
  headerBtnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  headerTitle: {
    flex: 1, color: '#fff', fontSize: 13, fontWeight: '600',
    textAlign: 'center', marginHorizontal: 4,
  },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  headerIconBtn: { width: 36, height: 36, justifyContent: 'center', alignItems: 'center' },
  headerIcon: { fontSize: 20 },

  moreMenu: {
    position: 'absolute', right: 12, borderRadius: 12, borderWidth: 1,
    shadowColor: '#000', shadowOpacity: 0.15,
    shadowOffset: { width: 0, height: 2 }, shadowRadius: 6, elevation: 8, minWidth: 200,
  },
  moreMenuItem: { paddingVertical: 12, paddingHorizontal: 16 },
  moreMenuText: { fontSize: 15 },
  moreMenuSection: { fontSize: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 2, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  menuDivider: { height: 1, marginVertical: 4 },

  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center', alignItems: 'center',
  },
  loadingCard: {
    width: 270, borderRadius: 20, padding: 28, alignItems: 'center',
    shadowColor: '#000', shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 4 }, shadowRadius: 10, elevation: 10,
  },
  overlayIcon: { fontSize: 44, marginBottom: 12 },
  overlayFileName: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
  overlayLabel: { fontSize: 14, marginTop: 10 },
  errorButtons: { flexDirection: 'row', gap: 12, marginTop: 20 },
  errorBtn: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 10 },
  errorBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },

  pdfBottomBar: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    paddingTop: 8, paddingHorizontal: 16, borderTopWidth: 1,
    shadowColor: '#000', shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: -2 }, shadowRadius: 4, elevation: 10,
  },
  progressTrack: { height: 3, borderRadius: 2, marginBottom: 10, overflow: 'hidden' },
  progressFill: { height: 3, borderRadius: 2 },
  pageControlRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pageNavBtn: { paddingVertical: 4, paddingHorizontal: 4 },
  pageNavBtnText: { fontSize: 14, fontWeight: '700' },
  pageText: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
  slider: { height: 36, marginHorizontal: -4, marginVertical: 2 },
  bottomActionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 4 },
  actionBtnText: { fontSize: 13, fontWeight: '600' },
  viewModeLabel: { fontSize: 12 },
  readingPercentText: { fontSize: 12 },

  modalOverlay: {
    flex: 1, justifyContent: 'center', alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  modalCard: {
    width: 300, borderRadius: 18, padding: 24,
    shadowColor: '#000', shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 4 }, shadowRadius: 10, elevation: 10,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 6 },
  modalSub: { fontSize: 13, marginBottom: 16 },
  modalInput: {
    borderWidth: 1, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14,
    fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 16,
  },
  modalButtons: { flexDirection: 'row', gap: 12 },
  modalBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  modalBtnText: { fontSize: 15, fontWeight: '700' },
});
