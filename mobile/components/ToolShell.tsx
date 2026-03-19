import React, { useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ActivityIndicator, ScrollView, Alert,
} from 'react-native';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { useTheme } from '@/context/ThemeContext';
import { useContinue } from '@/context/ContinueContext';

export type ToolState = 'idle' | 'processing' | 'result' | 'error';

interface ProgressViewProps {
  progress: number;
  statusText: string;
  label?: string;
  accentColor?: string;
  logs?: string[];
  onCancel?: () => void;
}

export function ProgressView({ progress, statusText, label = 'প্রসেস হচ্ছে...', accentColor = '#2563EB', logs, onCancel }: ProgressViewProps) {
  const { colors } = useTheme();
  return (
    <View style={[pStyles.container, { backgroundColor: colors.bg }]}>
      <ActivityIndicator size="large" color={accentColor} style={{ marginBottom: 16 }} />
      <Text style={[pStyles.label, { color: colors.text }]}>{label}</Text>
      <View style={[pStyles.barBg, { backgroundColor: colors.progressBg }]}>
        <View style={[pStyles.barFill, { width: `${progress}%` as any, backgroundColor: accentColor }]} />
      </View>
      <Text style={[pStyles.pct, { color: colors.textSub }]}>{progress}% সম্পন্ন</Text>
      {!!statusText && (
        <View style={[pStyles.logBox, { backgroundColor: colors.logBox }]}>
          <Text style={{ color: accentColor, fontSize: 12, marginRight: 6 }}>→</Text>
          <Text style={[pStyles.logText, { color: colors.logText }]} numberOfLines={2}>{statusText}</Text>
        </View>
      )}
      {logs && logs.length > 0 && (
        <ScrollView style={[pStyles.logsPanel, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} nestedScrollEnabled>
          {logs.map((log, i) => (
            <Text key={i} style={[pStyles.logEntry, { color: colors.textSub }]}>{log}</Text>
          ))}
        </ScrollView>
      )}
      {onCancel && (
        <TouchableOpacity style={[pStyles.cancelBtn, { borderColor: colors.danger, backgroundColor: colors.dangerBg }]} onPress={onCancel}>
          <Text style={[pStyles.cancelText, { color: colors.danger }]}>বাতিল করুন</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const pStyles = StyleSheet.create({
  container: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: 24 },
  label: { fontSize: 18, fontWeight: '700', marginBottom: 20 },
  barBg: { width: '100%', height: 8, borderRadius: 4, overflow: 'hidden', marginBottom: 8 },
  barFill: { height: '100%', borderRadius: 4 },
  pct: { fontSize: 13, marginBottom: 12 },
  logBox: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: 8, padding: 10, width: '100%', marginTop: 4 },
  logText: { flex: 1, fontSize: 11, fontFamily: 'monospace' },
  logsPanel: { width: '100%', maxHeight: 120, borderWidth: 1, borderRadius: 8, padding: 8, marginTop: 8 },
  logEntry: { fontSize: 10, fontFamily: 'monospace', marginBottom: 2 },
  cancelBtn: { marginTop: 20, borderWidth: 1, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 20 },
  cancelText: { fontSize: 13, fontWeight: '700' },
});

interface ResultViewProps {
  title?: string;
  subtitle?: string;
  outputFileName: string;
  onFileNameChange: (name: string) => void;
  onShare: () => void;
  onStartOver: () => void;
  onEditMore?: () => void;
  accentColor?: string;
  extraInfo?: React.ReactNode;
}

export function ResultView({
  title = 'সম্পন্ন!',
  subtitle,
  outputFileName,
  onFileNameChange,
  onShare,
  onStartOver,
  onEditMore,
  accentColor = '#16A34A',
  extraInfo,
}: ResultViewProps) {
  const { colors } = useTheme();
  return (
    <View style={[rStyles.container, { backgroundColor: colors.bg }]}>
      <View style={[rStyles.iconCircle, { backgroundColor: accentColor + '22' }]}>
        <Text style={{ fontSize: 32 }}>✓</Text>
      </View>
      <Text style={[rStyles.title, { color: colors.text }]}>{title}</Text>
      {!!subtitle && <Text style={[rStyles.subtitle, { color: colors.textSub }]}>{subtitle}</Text>}
      {extraInfo}
      <View style={rStyles.filenameBox}>
        <Text style={[rStyles.filenameLabel, { color: colors.textMuted }]}>ফাইলের নাম</Text>
        <TextInput
          style={[rStyles.filenameInput, { backgroundColor: colors.input, borderColor: colors.inputBorder, color: colors.text }]}
          value={outputFileName}
          onChangeText={onFileNameChange}
          selectTextOnFocus
          placeholderTextColor={colors.textMuted}
        />
      </View>
      <TouchableOpacity style={[rStyles.shareBtn, { backgroundColor: accentColor }]} onPress={onShare}>
        <Text style={rStyles.shareBtnText}>⬇  ডাউনলোড / শেয়ার করুন</Text>
      </TouchableOpacity>
      {onEditMore && (
        <TouchableOpacity
          style={[rStyles.editMoreBtn, { backgroundColor: colors.card, borderColor: accentColor + '55' }]}
          onPress={onEditMore}
        >
          <Text style={[rStyles.editMoreText, { color: accentColor }]}>✏️  অন্য টুলে আরও সম্পাদনা করুন</Text>
        </TouchableOpacity>
      )}
      <TouchableOpacity style={[rStyles.startOverBtn, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} onPress={onStartOver}>
        <Text style={[rStyles.startOverText, { color: colors.textSub }]}>↺  আবার শুরু করুন</Text>
      </TouchableOpacity>
    </View>
  );
}

const rStyles = StyleSheet.create({
  container: { alignItems: 'center', paddingVertical: 32, paddingHorizontal: 24 },
  iconCircle: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  title: { fontSize: 24, fontWeight: '800', marginBottom: 6 },
  subtitle: { fontSize: 14, marginBottom: 16, textAlign: 'center' },
  filenameBox: { width: '100%', marginBottom: 16, marginTop: 8 },
  filenameLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 },
  filenameInput: {
    borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 14, fontFamily: 'monospace',
  },
  shareBtn: { borderRadius: 14, paddingVertical: 16, alignItems: 'center', width: '100%', marginBottom: 10 },
  shareBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  editMoreBtn: {
    borderRadius: 14, paddingVertical: 14, alignItems: 'center', width: '100%',
    marginBottom: 10, borderWidth: 1.5,
  },
  editMoreText: { fontSize: 15, fontWeight: '700' },
  startOverBtn: { paddingVertical: 12, alignItems: 'center', width: '100%', borderRadius: 14, borderWidth: 1 },
  startOverText: { fontSize: 14, fontWeight: '600' },
});

interface ErrorViewProps {
  message: string;
  onRetry?: () => void;
  onStartOver: () => void;
}

export function ErrorView({ message, onRetry, onStartOver }: ErrorViewProps) {
  const { colors } = useTheme();
  return (
    <View style={[eStyles.container, { backgroundColor: colors.bg }]}>
      <View style={[eStyles.iconCircle, { backgroundColor: colors.dangerBg }]}>
        <Text style={{ fontSize: 32 }}>✗</Text>
      </View>
      <Text style={[eStyles.title, { color: colors.text }]}>কিছু সমস্যা হয়েছে</Text>
      <View style={[eStyles.msgBox, { backgroundColor: colors.dangerBg, borderColor: colors.danger + '40' }]}>
        <Text style={[eStyles.msg, { color: colors.danger }]}>{message}</Text>
      </View>
      {onRetry && (
        <TouchableOpacity style={[eStyles.retryBtn, { backgroundColor: '#2563EB' }]} onPress={onRetry}>
          <Text style={eStyles.retryBtnText}>আবার চেষ্টা করুন</Text>
        </TouchableOpacity>
      )}
      <TouchableOpacity style={eStyles.startOverBtn} onPress={onStartOver}>
        <Text style={[eStyles.startOverText, { color: colors.textSub }]}>নতুন ফাইল দিয়ে শুরু করুন</Text>
      </TouchableOpacity>
    </View>
  );
}

const eStyles = StyleSheet.create({
  container: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: 24 },
  iconCircle: { width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  title: { fontSize: 20, fontWeight: '800', marginBottom: 16 },
  msgBox: { borderRadius: 10, padding: 14, width: '100%', borderWidth: 1, marginBottom: 20 },
  msg: { fontSize: 13, lineHeight: 20, fontFamily: 'monospace' },
  retryBtn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', width: '100%', marginBottom: 10 },
  retryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  startOverBtn: { paddingVertical: 12, alignItems: 'center', width: '100%' },
  startOverText: { fontSize: 14, fontWeight: '600' },
});

export function FilePicker({ onPick, label, color, fileName, multiple, fileCount }: { onPick: () => void; label?: string; color: string; fileName?: string; multiple?: boolean; fileCount?: number }) {
  const { colors } = useTheme();
  const hasFile = !!fileName || (fileCount !== undefined && fileCount > 0);
  return (
    <TouchableOpacity
      style={[
        fpStyles.btn,
        {
          borderColor: hasFile ? color : colors.inputBorder,
          backgroundColor: hasFile ? color + '0D' : colors.card,
        },
      ]}
      onPress={onPick}
      activeOpacity={0.8}
    >
      {hasFile ? (
        <>
          <View style={[fpStyles.fileIconWrap, { backgroundColor: color + '20' }]}>
            <Text style={{ fontSize: 28 }}>📄</Text>
          </View>
          <Text style={[fpStyles.fileName, { color }]} numberOfLines={2}>
            {fileName || `${fileCount} টি ফাইল নির্বাচিত`}
          </Text>
          <View style={[fpStyles.changePill, { backgroundColor: color + '18', borderColor: color + '40' }]}>
            <Text style={[fpStyles.changeText, { color }]}>
              {multiple ? '+ আরও যোগ করুন' : '✎ পরিবর্তন করুন'}
            </Text>
          </View>
        </>
      ) : (
        <>
          <View style={[fpStyles.uploadIconWrap, { backgroundColor: color + '15' }]}>
            <Text style={{ fontSize: 32 }}>☁️</Text>
          </View>
          <Text style={[fpStyles.uploadTitle, { color: colors.text }]}>
            {label || (multiple ? 'PDF ফাইল বেছে নিন' : 'PDF ফাইল বেছে নিন')}
          </Text>
          <Text style={[fpStyles.uploadSub, { color: colors.textSub }]}>
            {multiple ? 'একাধিক ফাইল সাপোর্টেড' : 'শুধুমাত্র .pdf ফরম্যাট'}
          </Text>
          <View style={[fpStyles.uploadBtn, { backgroundColor: color }]}>
            <Text style={fpStyles.uploadBtnText}>📂  ফাইল বেছে নিন</Text>
          </View>
        </>
      )}
    </TouchableOpacity>
  );
}

const fpStyles = StyleSheet.create({
  btn: {
    borderWidth: 2, borderStyle: 'dashed', borderRadius: 16,
    paddingVertical: 28, paddingHorizontal: 20,
    alignItems: 'center', marginBottom: 14,
  },
  fileIconWrap: {
    width: 60, height: 60, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center', marginBottom: 10,
  },
  fileName: { fontSize: 14, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  changePill: {
    borderWidth: 1, borderRadius: 20,
    paddingHorizontal: 14, paddingVertical: 5,
  },
  changeText: { fontSize: 12, fontWeight: '700' },
  uploadIconWrap: {
    width: 70, height: 70, borderRadius: 20,
    alignItems: 'center', justifyContent: 'center', marginBottom: 12,
  },
  uploadTitle: { fontSize: 16, fontWeight: '800', marginBottom: 4, textAlign: 'center' },
  uploadSub: { fontSize: 12, marginBottom: 16, textAlign: 'center' },
  uploadBtn: {
    borderRadius: 10, paddingHorizontal: 22, paddingVertical: 10,
  },
  uploadBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
});

export function SectionCard({ children, style, ...props }: { children?: React.ReactNode; style?: any;[key: string]: any }) {
  const { colors } = useTheme();
  return (
    <View style={[scStyles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder, shadowColor: colors.shadow }, style]} {...props}>
      {children}
    </View>
  );
}

const scStyles = StyleSheet.create({
  card: { borderRadius: 14, padding: 16, borderWidth: 1, shadowOpacity: 0.05, shadowRadius: 4, elevation: 2, marginBottom: 12 },
});

export function OptionRow({ label, children, right }: { label: string; children?: React.ReactNode; right?: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={orStyles.row}>
      <Text style={[orStyles.label, { color: colors.label }]}>{label}</Text>
      {right && <View style={orStyles.right}>{right}</View>}
      {children}
    </View>
  );
}

const orStyles = StyleSheet.create({
  row: { marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 8 },
  right: { position: 'absolute', right: 0, top: 0 },
});

interface ChipButtonProps {
  label: string;
  active: boolean;
  color: string;
  onPress: () => void;
  disabled?: boolean;
  key?: string | number;
}

export function ChipButton({ label, active, color, onPress, disabled = false }: ChipButtonProps) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={[
        chipStyles.chip,
        {
          backgroundColor: active ? color : colors.card,
          borderColor: active ? color : colors.cardBorder,
          opacity: disabled ? 0.5 : 1,
        },
      ]}>
      <Text style={[chipStyles.label, { color: active ? '#fff' : colors.textSub }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const chipStyles = StyleSheet.create({
  chip: { borderRadius: 8, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 8 },
  label: { fontSize: 13, fontWeight: '700' },
});

function custom_btoa(input: string): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  let str = input;
  let output = '';
  for (let block = 0, charCode, i = 0, map = chars;
    str.charAt(i | 0) || (map = '=', i % 1);
    output += map.charAt(63 & block >> 8 - i % 1 * 8)) {
    charCode = str.charCodeAt(i += 3 / 4);
    if (charCode > 0xFF) {
      throw new Error("'btoa' failed: The string to be encoded contains characters outside of the Latin1 range.");
    }
    block = block << 8 | charCode;
  }
  return output;
}

/**
 * Unified file saving utility.
 * @param data The file content, either a base64 string or Uint8Array.
 * @param filename The name of the file to save.
 * @param options Options to share the file after saving or specify mimeType.
 * @returns The full path URI of the saved file.
 */
export async function saveFile(
  data: string | Uint8Array,
  filename: string,
  options?: { share?: boolean; mimeType?: string }
): Promise<string> {
  const dir = FileSystem.documentDirectory;
  if (!dir) throw new Error('Storage unavailable');
  const path = dir + filename;
  
  const base64 = typeof data === 'string' ? data : fromUint8Array(data);
  await FileSystem.writeAsStringAsync(path, base64, { encoding: FileSystem.EncodingType.Base64 });
  
  if (options?.share) {
    await Sharing.shareAsync(path, { mimeType: options.mimeType || 'application/pdf' });
  }
  
  return path;
}

export function fromUint8Array(bytes: Uint8Array): string {
  const len = bytes.byteLength;
  let str = '';
  // Avoid OOM by processing in reasonably sized chunks (e.g. 64KB).
  const CHUNK_SIZE = 65535;
  for (let i = 0; i < len; i += CHUNK_SIZE) {
    const chunkChars = [];
    const end = Math.min(i + CHUNK_SIZE, len);
    for (let j = i; j < end; j++) {
      chunkChars.push(String.fromCharCode(bytes[j]));
    }
    str += chunkChars.join('');
  }
  return custom_btoa(str);
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Uint8Array(128);
for (let i = 0; i < B64_CHARS.length; i++) {
  B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i;
}

/**
 * Base64 স্ট্রিং → Uint8Array (atob ছাড়া, মধ্যবর্তী স্ট্রিং তৈরি হয় না)
 */
export function toUint8Array(base64: string): Uint8Array {
  let len = base64.length;
  while (len > 0 && base64[len - 1] === '=') len--;
  const outputLen = (len * 3) >> 2;
  const bytes = new Uint8Array(outputLen);
  let j = 0;
  for (let i = 0; i < len; i += 4) {
    const a = B64_LOOKUP[base64.charCodeAt(i)];
    const b = i + 1 < len ? B64_LOOKUP[base64.charCodeAt(i + 1)] : 0;
    const c = i + 2 < len ? B64_LOOKUP[base64.charCodeAt(i + 2)] : 0;
    const d = i + 3 < len ? B64_LOOKUP[base64.charCodeAt(i + 3)] : 0;
    bytes[j++] = (a << 2) | (b >> 4);
    if (j < outputLen) bytes[j++] = ((b & 0xF) << 4) | (c >> 2);
    if (j < outputLen) bytes[j++] = ((c & 0x3) << 6) | d;
  }
  return bytes;
}

/**
 * ফাইল থেকে সরাসরি Uint8Array পড়ে — pdf-lib তে পাস করার জন্য।
 * Base64 স্ট্রিং রূপান্তরের পর GC দ্বারা মুক্ত হয়ে যায়, তাই peak memory কম থাকে।
 */
export async function readFileAsUint8Array(uri: string): Promise<Uint8Array> {
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return toUint8Array(base64);
}

export function usePreloadedFile(onFileLoaded: (uri: string, name: string) => void) {
  const { continueFile, clearContinueFile } = useContinue();
  const hasRun = React.useRef(false);
  useEffect(() => {
    if (continueFile && !hasRun.current) {
      hasRun.current = true;
      const { uri, name } = continueFile;
      clearContinueFile();
      onFileLoaded(uri, name);
    }
  }, [continueFile]);
}

export function useToolStyles() {
  const { colors } = useTheme();
  return {
    container: { flex: 1, backgroundColor: colors.bg },
    content: { padding: 16, paddingBottom: 40 },
    desc: { fontSize: 14, color: colors.textSub, marginBottom: 4 },
    label: {
      fontSize: 13, fontWeight: '700' as const, color: colors.label,
      textTransform: 'uppercase' as const, letterSpacing: 0.4, marginBottom: 8, marginTop: 4,
    },
    actionBtn: { borderRadius: 12, paddingVertical: 16, alignItems: 'center' as const, marginTop: 8 },
    actionBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' as const },
    divider: { height: 1, backgroundColor: colors.cardBorder, marginVertical: 12 },
    sectionHeader: {
      fontSize: 11, fontWeight: '700' as const, color: colors.textMuted,
      textTransform: 'uppercase' as const, letterSpacing: 0.5, marginBottom: 6, marginTop: 2,
    },
    inputStyle: {
      borderWidth: 1.5, borderColor: colors.inputBorder, borderRadius: 10,
      paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: colors.text,
      backgroundColor: colors.input,
    },
    colors,
  };
}


