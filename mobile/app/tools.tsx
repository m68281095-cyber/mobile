import React, { useState } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, StyleSheet,
  Modal, StatusBar, Platform, useWindowDimensions,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, Theme } from '@/context/ThemeContext';

const CATEGORIES = [
  {
    id: 'edit',
    title: 'সম্পাদনা ও সাজানো',
    icon: '✏️',
    tools: [
      { id: 'merge',       label: 'Merge',         icon: '🔗', color: '#7C3AED', desc: 'PDF একত্র করুন' },
      { id: 'split',       label: 'Split',          icon: '✂️', color: '#059669', desc: 'দুই ভাগে ভাগ করুন' },
      { id: 'split-by-line', label: 'Split by Range', icon: '📑', color: '#9333EA', desc: 'রেঞ্জে ভাগ করুন' },
      { id: 'rotate',      label: 'Rotate',         icon: '🔄', color: '#0891B2', desc: 'পেজ ঘোরান' },
      { id: 'compress',    label: 'Compress',       icon: '📦', color: '#D97706', desc: 'সাইজ কমান' },
      { id: 'organize',    label: 'Organize',       icon: '📋', color: '#DC2626', desc: 'পেজ সাজান' },
      { id: 'remove-pages', label: 'Remove Pages',  icon: '🗑️', color: '#DB2777', desc: 'পেজ মুছুন' },
    ],
  },
  {
    id: 'convert',
    title: 'রূপান্তর',
    icon: '🔁',
    tools: [
      { id: 'image-to-pdf', label: 'Image → PDF', icon: '🖼️', color: '#0284C7', desc: 'ছবি থেকে PDF' },
      { id: 'pdf-to-image', label: 'PDF → Image', icon: '📸', color: '#65A30D', desc: 'PDF থেকে ছবি' },
    ],
  },
  {
    id: 'effects',
    title: 'বিশেষ ইফেক্ট',
    icon: '✨',
    tools: [
      { id: 'invert',           label: 'Invert',    icon: '🔲', color: '#6D28D9', desc: 'রঙ উল্টে দিন' },
      { id: 'whitener',         label: 'Whiten',    icon: '⬜', color: '#0EA5E9', desc: 'পটভূমি সাদা করুন' },
      { id: 'enhance-contrast', label: 'Contrast',  icon: '🌓', color: '#7C3AED', desc: 'কন্ট্রাস্ট বাড়ান' },
      { id: 'grayscale',        label: 'Grayscale', icon: '🌑', color: '#475569', desc: 'সাদাকালো করুন' },
    ],
  },
  {
    id: 'ocr',
    title: 'টেক্সট ও OCR',
    icon: '🔍',
    tools: [
      { id: 'ocr', label: 'OCR', icon: '🔍', color: '#7C3AED', desc: 'পেজ বা PDF থেকে টেক্সট বের করুন' },
    ],
  },
  {
    id: 'advanced',
    title: 'উন্নত লেআউট',
    icon: '📐',
    tools: [
      { id: 'nup',            label: 'N-Up',         icon: '⊞',  color: '#0284C7', desc: 'এক পেজে বহু পেজ' },
      { id: 'booklet',        label: 'Booklet',      icon: '📚', color: '#F59E0B', desc: 'বুকলেট তৈরি করুন' },
      { id: 'four-up-booklet', label: '4-Up Booklet', icon: '📓', color: '#BE185D', desc: 'পকেট বুকলেট' },
      { id: 'resize',         label: 'Resize',       icon: '📐', color: '#EA580C', desc: 'পেজ সাইজ বদলান' },
      { id: 'repair',         label: 'Repair',       icon: '🔧', color: '#16A34A', desc: 'PDF মেরামত করুন' },
      { id: 'auto-process',   label: 'Auto Process', icon: '⚡', color: '#2563EB', desc: 'পাইপলাইন অটোমেশন' },
    ],
  },
];

const THEME_OPTIONS: { value: Theme; icon: string; label: string }[] = [
  { value: 'light', icon: '☀️', label: 'লাইট' },
  { value: 'system', icon: '📱', label: 'সিস্টেম' },
  { value: 'dark', icon: '🌙', label: 'ডার্ক' },
];

export default function ToolsScreen() {
  const { colors, theme, setTheme } = useTheme();
  const [showSettings, setShowSettings] = useState(false);
  const insets = useSafeAreaInsets();

  const navigate = (id: string) => router.push(`/screens/${id}` as any);

  const topPad = Platform.OS === 'web' ? 67 : insets.top;
  const bottomPad = Platform.OS === 'web' ? 34 : insets.bottom;

  const { width } = useWindowDimensions();
  // We want minimum 150px per card.
  // E.g., phone (390px) -> 2 cols. Tablet (768px) -> 4 cols.
  const paddingHorizontal = 16;
  const gap = 10;
  const usableWidth = width - (paddingHorizontal * 2);
  const numColumns = Math.max(2, Math.floor(usableWidth / 150));
  const cardWidth = (usableWidth - (gap * (numColumns - 1))) / numColumns;

  return (
    <View style={[styles.safe, { backgroundColor: colors.navHeader, paddingTop: topPad }]}>
      <StatusBar barStyle="light-content" backgroundColor={colors.navHeader} />

      <View style={styles.hero}>
        <View style={styles.heroRow}>
          <TouchableOpacity 
            style={styles.settingsBtn} 
            onPress={() => router.back()} 
            activeOpacity={0.8}
            accessibilityLabel="Go back"
            accessibilityRole="button">
            <Text style={{ fontSize: 18 }}>⬅️</Text>
          </TouchableOpacity>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={styles.heroTitle}>Tool Box</Text>
            <Text style={styles.heroSub}>২০টি অফলাইন PDF টুল</Text>
          </View>
          <TouchableOpacity 
            style={styles.settingsBtn} 
            onPress={() => setShowSettings(true)} 
            activeOpacity={0.8}
            accessibilityLabel="Open Settings"
            accessibilityRole="button">
            <Text style={{ fontSize: 18 }}>⚙️</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={[styles.scroll, { backgroundColor: colors.bg }]}
        contentContainerStyle={[styles.content, { paddingBottom: bottomPad + 20 }]}
        showsVerticalScrollIndicator={false}>

        <TouchableOpacity
          style={[styles.featured, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
          onPress={() => navigate('auto-process')}
          activeOpacity={0.85}
          accessibilityLabel="Open Auto Process Tool"
          accessibilityHint="Run multiple operations in a pipeline and save presets"
          accessibilityRole="button">
          <View style={styles.featuredIconWrap}>
            <Text style={{ fontSize: 26 }}>⚡</Text>
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.featuredTopRow}>
              <Text style={[styles.featuredTitle, { color: colors.text }]}>Auto Process</Text>
              <View style={[styles.newBadge, { backgroundColor: '#2563EB' }]}>
                <Text style={styles.newBadgeText}>NEW</Text>
              </View>
            </View>
            <Text style={[styles.featuredDesc, { color: colors.textSub }]}>
              একাধিক অপারেশন পাইপলাইনে চালান — preset সেভ করুন
            </Text>
          </View>
        </TouchableOpacity>

        {CATEGORIES.map(cat => (
          <View key={cat.id} style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={{ fontSize: 16 }}>{cat.icon}</Text>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>{cat.title}</Text>
            </View>
            <View style={styles.grid}>
              {cat.tools.map(tool => (
                <TouchableOpacity
                  key={tool.id}
                  style={[styles.card, { width: cardWidth, backgroundColor: colors.card, borderColor: colors.cardBorder, shadowColor: colors.shadow }]}
                  onPress={() => navigate(tool.id)}
                  activeOpacity={0.85}
                  accessibilityLabel={`Open ${tool.label} tool`}
                  accessibilityHint={tool.desc}
                  accessibilityRole="button">
                  <View style={[styles.cardIconWrap, { backgroundColor: tool.color + '18' }]}>
                    <Text style={styles.cardIcon}>{tool.icon}</Text>
                  </View>
                  <Text style={[styles.cardLabel, { color: colors.text }]}>{tool.label}</Text>
                  <Text style={[styles.cardDesc, { color: colors.textSub }]}>{tool.desc}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}

        <Text style={[styles.footer, { color: colors.textMuted }]}>
          সব প্রসেসিং আপনার ডিভাইসে হয় • কোনো ডেটা সার্ভারে যায় না
        </Text>
      </ScrollView>

      <Modal visible={showSettings} transparent animationType="fade" onRequestClose={() => setShowSettings(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowSettings(false)}>
          <TouchableOpacity
            activeOpacity={1}
            style={[styles.modalBox, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>⚙️ সেটিংস</Text>
            <Text style={[styles.modalLabel, { color: colors.textMuted }]}>থিম বেছে নিন</Text>
            <View style={styles.themeRow}>
              {THEME_OPTIONS.map(opt => (
                <TouchableOpacity
                  key={opt.value}
                  style={[
                    styles.themeBtn,
                    { borderColor: theme === opt.value ? '#2563EB' : colors.cardBorder },
                    theme === opt.value && { backgroundColor: '#2563EB18' },
                  ]}
                  onPress={() => setTheme(opt.value)}>
                  <Text style={{ fontSize: 20 }}>{opt.icon}</Text>
                  <Text style={[styles.themeBtnText, { color: theme === opt.value ? '#2563EB' : colors.textSub }]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity
              style={[styles.closeBtn, { backgroundColor: '#2563EB' }]}
              onPress={() => setShowSettings(false)}
              accessibilityLabel="Close Settings"
              accessibilityRole="button">
              <Text style={styles.closeBtnText}>বন্ধ করুন</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  hero: { paddingHorizontal: 20, paddingVertical: 16 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroIcon: {
    width: 46, height: 46, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  heroTitle: { fontSize: 20, fontWeight: '800', color: '#fff' },
  heroSub: { fontSize: 12, color: 'rgba(255,255,255,0.8)', marginTop: 1 },
  settingsBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center', justifyContent: 'center',
  },
  scroll: { flex: 1, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  content: { padding: 16 },
  featured: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 20,
    shadowOpacity: 0.04, shadowRadius: 6, elevation: 2,
  },
  featuredIconWrap: {
    width: 52, height: 52, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#2563EB',
  },
  featuredTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 3 },
  featuredTitle: { fontSize: 17, fontWeight: '800' },
  featuredDesc: { fontSize: 12, lineHeight: 17 },
  newBadge: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  newBadgeText: { fontSize: 10, color: '#fff', fontWeight: '800' },
  section: { marginBottom: 20 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  sectionTitle: { fontSize: 15, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    borderRadius: 14, borderWidth: 1,
    padding: 14, shadowOpacity: 0.04, shadowRadius: 4, elevation: 2,
  },
  cardIconWrap: {
    width: 44, height: 44, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', marginBottom: 10,
  },
  cardIcon: { fontSize: 22 },
  cardLabel: { fontSize: 13, fontWeight: '800', marginBottom: 3 },
  cardDesc: { fontSize: 11, lineHeight: 15 },
  footer: { textAlign: 'center', marginTop: 12, fontSize: 12 },
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center', alignItems: 'center', padding: 24,
  },
  modalBox: {
    width: '100%', borderRadius: 20, padding: 24, borderWidth: 1,
    shadowOpacity: 0.15, shadowRadius: 16, elevation: 10,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 20 },
  modalLabel: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 10 },
  themeRow: { flexDirection: 'row', gap: 8, marginBottom: 24 },
  themeBtn: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.5, borderRadius: 10, paddingVertical: 12, gap: 5,
  },
  themeBtnText: { fontSize: 12, fontWeight: '700' },
  closeBtn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  closeBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
