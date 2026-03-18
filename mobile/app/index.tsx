import React, { useState, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, StatusBar, Platform } from 'react-native';
import { router } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import Slider from '@react-native-community/slider';

let Pdf: any = null;
if (Platform.OS !== 'web') {
  Pdf = require('react-native-pdf').default;
}
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { useContinue } from '@/context/ContinueContext';

export default function PdfReaderScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [pdfUri, setPdfUri] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [sliderValue, setSliderValue] = useState(1);
  const pdfRef = useRef<Pdf>(null);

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
        setPdfUri(result.assets[0].uri);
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
        // Redirect to image-to-pdf converter screen so the image can be processed
        router.push({ pathname: '/screens/image-to-pdf', params: { uri: result.assets[0].uri } });
      }
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <StatusBar barStyle="light-content" backgroundColor="#1D4ED8" />

      {pdfUri ? (
        <View style={styles.pdfContainer}>
          <Pdf
            ref={pdfRef}
            source={{ uri: pdfUri, cache: true }}
            onLoadComplete={(numberOfPages: number) => {
                setTotalPages(numberOfPages);
                setCurrentPage(1);
                setSliderValue(1);
                console.log(`Loaded PDF with ${numberOfPages} pages`);
            }}
            onPageChanged={(page: number, numberOfPages: number) => {
                setCurrentPage(page);
                setSliderValue(page);
                console.log(`Current page: ${page}`);
            }}
            onError={(error: any) => {
                console.log('PDF Render Error:', error);
            }}
            onPressLink={(uri: string) => {
                console.log(`Link pressed: ${uri}`);
            }}
            style={styles.pdf}
            fitPolicy={0}
            trustAllCerts={false}
            enablePaging={true}
          />
          {/* Close Document Button */}
          <TouchableOpacity
            style={[styles.closePdfBtn, { top: insets.top + 10 }]}
            onPress={() => setPdfUri(null)}
          >
            <Text style={{ fontSize: 20 }}>❌</Text>
          </TouchableOpacity>
          {/* Page Indicator & Slider */}
          {totalPages === null ? (
            <View style={[styles.pdfBottomBar, { paddingBottom: insets.bottom + 10 }]}>
              <Text style={styles.pageText}>লোড হচ্ছে...</Text>
            </View>
          ) : (
            <View style={[styles.pdfBottomBar, { paddingBottom: insets.bottom + 10 }]}>
              <Text style={styles.pageText}>{currentPage} / {totalPages}</Text>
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
                  minimumTrackTintColor="#2563EB"
                  maximumTrackTintColor="#ccc"
                  thumbTintColor="#1D4ED8"
                />
              )}
            </View>
          )}
        </View>
      ) : (
        <View style={styles.emptyContainer}>
          <View style={styles.iconCircle}>
            <Text style={{ fontSize: 50 }}>📄</Text>
          </View>
          <Text style={[styles.title, { color: colors.text }]}>PDF Reader (Pdfium)</Text>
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
          </View>
        </View>
      )}

      {/* Floating Tool Box Button */}
      <TouchableOpacity 
        style={[styles.fab, { bottom: insets.bottom + 20 }]}
        onPress={() => router.push('/tools')}
        activeOpacity={0.8}
      >
        <Text style={styles.fabIcon}>🧰</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  iconCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: '#1D4ED820',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
  },
  title: { fontSize: 26, fontWeight: '800', marginBottom: 12 },
  subtitle: { fontSize: 16, textAlign: 'center', marginBottom: 40, lineHeight: 22 },
  buttonContainer: { gap: 16, width: '100%', maxWidth: 320 },
  button: {
    backgroundColor: '#2563EB',
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 14,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#2563EB',
    shadowOpacity: 0.3,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 8,
    elevation: 4,
  },
  imageButton: { 
    backgroundColor: '#059669',
    shadowColor: '#059669',
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  pdfContainer: { flex: 1, backgroundColor: '#f4f4f5' },
  pdf: { flex: 1, width: '100%', height: '100%' },
  closePdfBtn: {
    position: 'absolute',
    left: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 5,
  },
  fab: {
    position: 'absolute',
    right: 20,
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#1D4ED8',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 5,
    elevation: 8,
    borderWidth: 2,
    borderColor: '#3B82F6',
  },
  fabIcon: { fontSize: 28 },
  pdfBottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    paddingVertical: 12,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderColor: '#e5e7eb',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: -2 },
    shadowRadius: 4,
    elevation: 10,
  },
  pageText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1f2937',
    width: 60,
    textAlign: 'center',
  },
  slider: {
    flex: 1,
    height: 40,
    marginLeft: 10,
  },
});
