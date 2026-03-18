import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Image, Alert, Modal, Dimensions } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { PDFDocument, degrees } from 'pdf-lib';
import {
  ProgressView, ResultView, ErrorView, SectionCard, ChipButton, saveAndShare, S,
} from '@/components/ToolShell';

const COLOR = '#0284C7';

type PageSize = 'fit' | 'a4' | 'letter' | 'a5';
type Orientation = 'portrait' | 'landscape';
type Margin = 'none' | 'small' | 'standard';
type Rotation = 0 | 90 | 180 | 270;

const PAGE_SIZES: { key: PageSize; label: string; w: number; h: number }[] = [
  { key: 'fit', label: '📐 ছবির সাইজ', w: 0, h: 0 },
  { key: 'a4', label: 'A4', w: 595, h: 842 },
  { key: 'letter', label: 'Letter', w: 612, h: 792 },
  { key: 'a5', label: 'A5', w: 420, h: 595 },
];

const MARGINS: { key: Margin; label: string; pts: number }[] = [
  { key: 'none', label: 'None', pts: 0 },
  { key: 'small', label: 'Small (7mm)', pts: 20 },
  { key: 'standard', label: 'Standard (18mm)', pts: 50 },
];

const ROT_LABELS: Record<Rotation, string> = { 0: '0°', 90: '90°', 180: '180°', 270: '270°' };

interface ImgItem { uri: string; id: string; rotation: Rotation; name: string }

const getRotatedDrawParams = (
  imgW: number, imgH: number,
  pw: number, ph: number,
  rotation: Rotation,
  margin: number
): { x: number; y: number; drawW: number; drawH: number } => {
  const aw = pw - margin * 2;
  const ah = ph - margin * 2;
  const isSideways = rotation === 90 || rotation === 270;
  const scale = isSideways
    ? Math.min(aw / imgH, ah / imgW)
    : Math.min(aw / imgW, ah / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const cx = pw / 2; const cy = ph / 2;
  switch (rotation) {
    case 0:   return { x: cx - drawW / 2, y: cy - drawH / 2, drawW, drawH };
    case 90:  return { x: cx + drawH / 2, y: cy - drawW / 2, drawW, drawH };
    case 180: return { x: cx + drawW / 2, y: cy + drawH / 2, drawW, drawH };
    case 270: return { x: cx - drawH / 2, y: cy + drawW / 2, drawW, drawH };
  }
};

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');

export default function ImageToPdfScreen() {
  const [images, setImages] = useState<ImgItem[]>([]);
  const [pageSize, setPageSize] = useState<PageSize>('fit');
  const [orientation, setOrientation] = useState<Orientation>('portrait');
  const [margin, setMargin] = useState<Margin>('none');
  const [phase, setPhase] = useState<'idle' | 'processing' | 'result' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [outB64, setOutB64] = useState('');
  const [outName, setOutName] = useState('images.pdf');
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);

  const pickImages = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') { Alert.alert('অনুমতি প্রয়োজন', 'ছবি দেখার অনুমতি দিন'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.9,
    });
    if (!result.canceled) {
      const newImgs: ImgItem[] = result.assets.map((a: any) => ({
        uri: a.uri,
        id: Math.random().toString(36).substr(2, 9),
        rotation: 0,
        name: a.fileName || a.uri.split('/').pop() || 'ছবি',
      }));
      setImages(prev => [...prev, ...newImgs]);
    }
  };

  const removeImage = (id: string) => setImages(prev => prev.filter(img => img.id !== id));
  const moveImage = (i: number, dir: -1 | 1) => {
    const arr = [...images]; const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]]; setImages(arr);
  };

  const rotateRight = (id: string) => {
    setImages(prev => prev.map(img =>
      img.id === id ? { ...img, rotation: ((img.rotation + 90) % 360) as Rotation } : img
    ));
  };

  const rotateLeft = (id: string) => {
    setImages(prev => prev.map(img =>
      img.id === id ? { ...img, rotation: ((img.rotation + 270) % 360) as Rotation } : img
    ));
  };

  const sortAZ = () => {
    setImages(prev => [...prev].sort((a, b) => a.name.localeCompare(b.name)));
  };

  const sortZA = () => {
    setImages(prev => [...prev].sort((a, b) => b.name.localeCompare(a.name)));
  };

  const reverseOrder = () => {
    setImages(prev => [...prev].reverse());
  };

  const getPageDims = (imgW: number, imgH: number, rot: Rotation): [number, number] => {
    if (pageSize === 'fit') {
      const isSideways = rot === 90 || rot === 270;
      return isSideways ? [imgH, imgW] : [imgW, imgH];
    }
    const ps = PAGE_SIZES.find(p => p.key === pageSize)!;
    const [pw, ph] = orientation === 'portrait' ? [ps.w, ps.h] : [ps.h, ps.w];
    return [pw, ph];
  };

  const process = async () => {
    if (images.length === 0) return;
    setPhase('processing'); setProgress(5); setStatus('PDF তৈরি শুরু হচ্ছে...');
    const marginPts = MARGINS.find(m => m.key === margin)!.pts;
    try {
      await new Promise(r => setTimeout(r, 0));
      const pdfDoc = await PDFDocument.create();
      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        setStatus(`ছবি ${i + 1}/${images.length} যোগ হচ্ছে...`);
        await new Promise(r => setTimeout(r, 0));
        const b64 = await FileSystem.readAsStringAsync(img.uri, { encoding: FileSystem.EncodingType.Base64 });
        const uri = img.uri.toLowerCase();
        const isJpeg = uri.endsWith('.jpg') || uri.endsWith('.jpeg');
        let embedded: any;
        try {
          embedded = isJpeg ? await pdfDoc.embedJpg(b64) : await pdfDoc.embedPng(b64);
        } catch {
          try { embedded = await pdfDoc.embedJpg(b64); } catch { embedded = await pdfDoc.embedPng(b64); }
        }
        const [pw, ph] = getPageDims(embedded.width, embedded.height, img.rotation);
        const page = pdfDoc.addPage([pw, ph]);
        const { x, y, drawW, drawH } = getRotatedDrawParams(
          embedded.width, embedded.height, pw, ph, img.rotation, marginPts
        );
        page.drawImage(embedded, {
          x, y, width: drawW, height: drawH,
          rotate: img.rotation !== 0 ? degrees(img.rotation) : undefined,
        });
        setProgress(5 + Math.round(((i + 1) / images.length) * 80));
      }
      setProgress(90); setStatus('PDF সেভ হচ্ছে...'); await new Promise(r => setTimeout(r, 0));
      const out = await pdfDoc.saveAsBase64();
      const name = `images_${Date.now()}.pdf`;
      setOutB64(out); setOutName(name);
      setProgress(100); setStatus('সম্পন্ন!');
      setPhase('result');
    } catch (e: any) {
      setError(e.message || 'PDF তৈরি করতে সমস্যা হয়েছে');
      setPhase('error');
    }
  };

  const startOver = () => { setImages([]); setPhase('idle'); setProgress(0); setStatus(''); setError(''); };

  const openPreview = (idx: number) => setPreviewIdx(idx);
  const closePreview = () => setPreviewIdx(null);
  const prevPreview = () => setPreviewIdx(i => (i !== null && i > 0 ? i - 1 : i));
  const nextPreview = () => setPreviewIdx(i => (i !== null && i < images.length - 1 ? i + 1 : i));

  return (
    <>
      <Modal visible={previewIdx !== null} transparent animationType="fade" onRequestClose={closePreview}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' }}>
          {previewIdx !== null && (
            <>
              <TouchableOpacity onPress={closePreview}
                style={{ position: 'absolute', top: 48, right: 20, zIndex: 10, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 6 }}>
                <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>✕ বন্ধ করুন</Text>
              </TouchableOpacity>
              <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 12, position: 'absolute', top: 56, left: 20 }}>
                {previewIdx + 1} / {images.length}
              </Text>
              <Image
                source={{ uri: images[previewIdx].uri }}
                style={{
                  width: SCREEN_W - 32,
                  height: SCREEN_H * 0.7,
                  borderRadius: 10,
                  resizeMode: 'contain',
                  transform: [{ rotate: `${images[previewIdx].rotation}deg` }],
                }}
              />
              <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12, marginTop: 12, textAlign: 'center' }}>
                {images[previewIdx].name}  •  {ROT_LABELS[images[previewIdx].rotation]}
              </Text>
              <View style={{ flexDirection: 'row', gap: 20, marginTop: 16 }}>
                <TouchableOpacity onPress={prevPreview} disabled={previewIdx === 0}
                  style={{ paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10, backgroundColor: previewIdx === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.18)' }}>
                  <Text style={{ color: previewIdx === 0 ? 'rgba(255,255,255,0.3)' : '#fff', fontSize: 18 }}>← আগের</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={nextPreview} disabled={previewIdx === images.length - 1}
                  style={{ paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10, backgroundColor: previewIdx === images.length - 1 ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.18)' }}>
                  <Text style={{ color: previewIdx === images.length - 1 ? 'rgba(255,255,255,0.3)' : '#fff', fontSize: 18 }}>পরের →</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </Modal>

      <ScrollView style={S.container} contentContainerStyle={S.content}>
        {phase === 'processing' && <ProgressView progress={progress} statusText={status} label="PDF তৈরি হচ্ছে..." accentColor={COLOR} />}
        {phase === 'result' && (
          <ResultView title="PDF তৈরি সম্পন্ন!" subtitle={`${images.length}টি ছবি থেকে PDF তৈরি হয়েছে`} outputFileName={outName} onFileNameChange={setOutName}
            onShare={() => saveAndShare(outB64, outName).catch(e => Alert.alert('ত্রুটি', e.message))}
            onStartOver={startOver} accentColor={COLOR} />
        )}
        {phase === 'error' && <ErrorView message={error} onRetry={process} onStartOver={startOver} />}
        {phase === 'idle' && (
          <>
            <Text style={S.desc}>ছবি থেকে PDF তৈরি করুন — প্রতিটি ছবি আলাদাভাবে ঘোরান ও সাজান</Text>

            <TouchableOpacity
              onPress={pickImages}
              style={{ borderWidth: 2, borderColor: COLOR, borderStyle: 'dashed', borderRadius: 12, padding: 20, alignItems: 'center', backgroundColor: '#F0F9FF' }}
              activeOpacity={0.7}
            >
              <Text style={{ fontSize: 28, marginBottom: 6 }}>🖼️</Text>
              <Text style={{ fontSize: 15, fontWeight: '700', color: COLOR }}>+ ছবি যোগ করুন</Text>
              <Text style={{ fontSize: 12, color: '#94A3B8', marginTop: 2 }}>JPEG, PNG, WebP সাপোর্টেড • একাধিক ছবি বেছে নিন</Text>
            </TouchableOpacity>

            {images.length > 0 && (
              <>
                <SectionCard>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                    <Text style={S.label}>{images.length}টি ছবি</Text>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity onPress={sortAZ}
                        style={{ backgroundColor: '#EFF6FF', borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4, borderWidth: 1, borderColor: '#BFDBFE' }}>
                        <Text style={{ color: COLOR, fontSize: 11, fontWeight: '700' }}>A→Z</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={sortZA}
                        style={{ backgroundColor: '#EFF6FF', borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4, borderWidth: 1, borderColor: '#BFDBFE' }}>
                        <Text style={{ color: COLOR, fontSize: 11, fontWeight: '700' }}>Z→A</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={reverseOrder}
                        style={{ backgroundColor: '#F1F5F9', borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4 }}>
                        <Text style={{ color: '#475569', fontSize: 11, fontWeight: '700' }}>↕ উল্টান</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => setImages([])}
                        style={{ backgroundColor: '#FEE2E2', borderRadius: 6, paddingHorizontal: 9, paddingVertical: 4 }}>
                        <Text style={{ color: '#DC2626', fontSize: 11, fontWeight: '700' }}>সব মুছুন</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  <View style={{ gap: 8 }}>
                    {images.map((img, i) => (
                      <View key={img.id} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#F8FAFC', borderRadius: 8, borderWidth: 1, borderColor: '#E2E8F0', padding: 8 }}>
                        <TouchableOpacity onPress={() => openPreview(i)} activeOpacity={0.8}>
                          <Image source={{ uri: img.uri }} style={{
                            width: 52, height: 52, borderRadius: 6, backgroundColor: '#E2E8F0',
                            transform: [{ rotate: `${img.rotation}deg` }],
                          }} />
                          <View style={{ position: 'absolute', bottom: 2, right: 2, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 4, paddingHorizontal: 3, paddingVertical: 1 }}>
                            <Text style={{ color: '#fff', fontSize: 8 }}>🔍</Text>
                          </View>
                        </TouchableOpacity>
                        <View style={{ flex: 1, marginLeft: 10 }}>
                          <Text style={{ fontSize: 11, color: '#334155', fontWeight: '600' }} numberOfLines={1}>{img.name}</Text>
                          <Text style={{ fontSize: 10, color: '#94A3B8' }}>পেজ {i + 1}/{images.length}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 4, marginRight: 4, alignItems: 'center' }}>
                          <TouchableOpacity
                            onPress={() => rotateLeft(img.id)}
                            style={{ paddingHorizontal: 7, paddingVertical: 4, borderRadius: 6, backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#E2E8F0' }}>
                            <Text style={{ fontSize: 14, color: '#475569' }}>↺</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => rotateRight(img.id)}
                            style={{ paddingHorizontal: 7, paddingVertical: 4, borderRadius: 6, backgroundColor: img.rotation !== 0 ? COLOR + '20' : '#F1F5F9', borderWidth: 1, borderColor: img.rotation !== 0 ? COLOR + '60' : '#E2E8F0' }}>
                            <Text style={{ fontSize: 11, color: img.rotation !== 0 ? COLOR : '#94A3B8', fontWeight: '700' }}>↻ {ROT_LABELS[img.rotation]}</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => moveImage(i, -1)} disabled={i === 0} style={{ width: 28, height: 28, borderRadius: 6, backgroundColor: i === 0 ? '#F1F5F9' : '#E0F2FE', alignItems: 'center', justifyContent: 'center' }}>
                            <Text style={{ fontSize: 14, color: i === 0 ? '#CBD5E1' : COLOR }}>↑</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => moveImage(i, 1)} disabled={i === images.length - 1} style={{ width: 28, height: 28, borderRadius: 6, backgroundColor: i === images.length - 1 ? '#F1F5F9' : '#E0F2FE', alignItems: 'center', justifyContent: 'center' }}>
                            <Text style={{ fontSize: 14, color: i === images.length - 1 ? '#CBD5E1' : COLOR }}>↓</Text>
                          </TouchableOpacity>
                        </View>
                        <TouchableOpacity onPress={() => removeImage(img.id)} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#FEE2E2', alignItems: 'center', justifyContent: 'center' }}>
                          <Text style={{ color: '#DC2626', fontSize: 14, fontWeight: '700' }}>×</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </SectionCard>

                <SectionCard>
                  <Text style={S.label}>পেজ সাইজ</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                    {PAGE_SIZES.map(ps => (
                      <ChipButton key={ps.key} label={ps.label} active={pageSize === ps.key} color={COLOR} onPress={() => setPageSize(ps.key)} />
                    ))}
                  </View>
                  {pageSize !== 'fit' && (
                    <>
                      <Text style={S.label}>Orientation</Text>
                      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                        <ChipButton label="📄 Portrait" active={orientation === 'portrait'} color={COLOR} onPress={() => setOrientation('portrait')} />
                        <ChipButton label="📋 Landscape" active={orientation === 'landscape'} color={COLOR} onPress={() => setOrientation('landscape')} />
                      </View>
                    </>
                  )}
                  <Text style={S.label}>Margin</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {MARGINS.map(m => (
                      <ChipButton key={m.key} label={m.label} active={margin === m.key} color={COLOR} onPress={() => setMargin(m.key)} />
                    ))}
                  </View>
                </SectionCard>

                <TouchableOpacity style={[S.actionBtn, { backgroundColor: COLOR }]} onPress={process}>
                  <Text style={S.actionBtnText}>{images.length}টি ছবি → PDF তৈরি করুন</Text>
                </TouchableOpacity>
              </>
            )}
          </>
        )}
      </ScrollView>
    </>
  );
}
