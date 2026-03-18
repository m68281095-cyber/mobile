import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, Animated, Easing, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ThemeProvider, useTheme } from "@/context/ThemeContext";
import { PasswordProvider } from "@/context/PasswordContext";
import { ContinueProvider } from "@/context/ContinueContext";
import { isPdfjsCached, ensurePdfjsCached } from "@/utils/pdfjs-cache";
import { PdfjsPageCounterProvider } from "@/context/PdfjsPageCounterContext";

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

function RootLayoutNav() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: '#1D4ED8' },
        headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontWeight: 'bold' },
        headerBackTitle: 'গৃহ',
        contentStyle: { backgroundColor: colors.bg },
      }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="tools" options={{ headerShown: false }} />
      <Stack.Screen name="screens/merge" options={{ title: 'Merge PDFs' }} />
      <Stack.Screen name="screens/split" options={{ title: 'Split PDF' }} />
      <Stack.Screen name="screens/split-by-line" options={{ title: 'Split by Range' }} />
      <Stack.Screen name="screens/rotate" options={{ title: 'Rotate PDF' }} />
      <Stack.Screen name="screens/compress" options={{ title: 'Compress PDF' }} />
      <Stack.Screen name="screens/organize" options={{ title: 'Organize Pages' }} />
      <Stack.Screen name="screens/remove-pages" options={{ title: 'Remove Pages' }} />
      <Stack.Screen name="screens/image-to-pdf" options={{ title: 'Image to PDF' }} />
      <Stack.Screen name="screens/pdf-to-image" options={{ title: 'PDF to Image' }} />
      <Stack.Screen name="screens/invert" options={{ title: 'Invert Colors' }} />
      <Stack.Screen name="screens/whitener" options={{ title: 'Whiten PDF' }} />
      <Stack.Screen name="screens/enhance-contrast" options={{ title: 'Enhance Contrast' }} />
      <Stack.Screen name="screens/resize" options={{ title: 'Resize Pages' }} />
      <Stack.Screen name="screens/repair" options={{ title: 'Repair PDF' }} />
      <Stack.Screen name="screens/nup" options={{ title: 'N-Up Layout' }} />
      <Stack.Screen name="screens/booklet" options={{ title: 'Booklet' }} />
      <Stack.Screen name="screens/four-up-booklet" options={{ title: '4-Up Booklet' }} />
      <Stack.Screen name="screens/auto-process" options={{ title: 'Auto Process' }} />
      <Stack.Screen name="screens/ocr" options={{ title: 'OCR — ছবি থেকে টেক্সট' }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
    </Stack>
  );
}

function FirstRunSetup({ onDone }: { onDone: () => void }) {
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('PDF ইঞ্জিন প্রস্তুত হচ্ছে...');
  const [error, setError] = useState<string | null>(null);
  const animatedWidth = React.useRef(new Animated.Value(0)).current;
  const pulse = React.useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.08, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])
    ).start();
  }, []);

  useEffect(() => {
    Animated.timing(animatedWidth, {
      toValue: progress,
      duration: 300,
      easing: Easing.out(Easing.quad),
      useNativeDriver: false,
    }).start();
  }, [progress]);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      try {
        setStatusText('PDF ইঞ্জিন ডাউনলোড হচ্ছে...');
        await ensurePdfjsCached((frac) => {
          if (!cancelled) {
            setProgress(frac);
            const pct = Math.round(frac * 100);
            if (pct < 30) setStatusText('PDF ইঞ্জিন ডাউনলোড হচ্ছে...');
            else if (pct < 70) setStatusText(`ডাউনলোড চলছে — ${pct}%`);
            else if (pct < 100) setStatusText(`প্রায় শেষ — ${pct}%`);
            else setStatusText('সম্পন্ন! অ্যাপ চালু হচ্ছে...');
          }
        });
        if (!cancelled) {
          setProgress(1);
          setStatusText('সম্পন্ন! অ্যাপ চালু হচ্ছে...');
          setTimeout(onDone, 600);
        }
      } catch (e: any) {
        if (!cancelled) {
          setError('ডাউনলোড ব্যর্থ হয়েছে। ইন্টারনেট সংযোগ পরীক্ষা করুন।');
        }
      }
    }

    run();
    return () => { cancelled = true; };
  }, []);

  const barWidth = animatedWidth.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <View style={setup.container}>
      <Animated.View style={[setup.iconWrap, { transform: [{ scale: pulse }] }]}>
        <Text style={setup.icon}>📄</Text>
      </Animated.View>

      <Text style={setup.title}>PDF Power Tools</Text>
      <Text style={setup.subtitle}>প্রথমবার সেটআপ</Text>

      <View style={setup.card}>
        <Text style={setup.cardTitle}>PDF ইঞ্জিন ইনস্টল হচ্ছে</Text>
        <Text style={setup.cardDesc}>
          এটি মাত্র একবারই হবে — পরবর্তীতে অ্যাপ সাথে সাথে চালু হবে
        </Text>

        {error ? (
          <View style={setup.errorBox}>
            <Text style={setup.errorText}>{error}</Text>
          </View>
        ) : (
          <>
            <View style={setup.barBg}>
              <Animated.View style={[setup.barFill, { width: barWidth }]} />
            </View>
            <Text style={setup.statusText}>{statusText}</Text>
          </>
        )}
      </View>

      <Text style={setup.footnote}>সংযোগের গতির উপর নির্ভর করে কিছুটা সময় লাগতে পারে</Text>
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  const [setupDone, setSetupDone] = useState<boolean | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') {
      SplashScreen.hideAsync().catch(() => {});
      setSetupDone(true);
      return;
    }
    if (!fontsLoaded && !fontError) return;
    SplashScreen.hideAsync().catch(() => {});
    isPdfjsCached().then((cached) => {
      if (cached) {
        setSetupDone(true);
      } else {
        setSetupDone(false);
      }
    });
  }, [fontsLoaded, fontError]);

  if (Platform.OS !== 'web' && !fontsLoaded && !fontError) return null;
  if (setupDone === null) return null;

  if (setupDone === false) {
    return (
      <SafeAreaProvider>
        <FirstRunSetup onDone={() => setSetupDone(true)} />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <GestureHandlerRootView style={{ flex: 1 }}>
            <ThemeProvider>
              <PasswordProvider>
                <ContinueProvider>
                  <PdfjsPageCounterProvider>
                    <RootLayoutNav />
                  </PdfjsPageCounterProvider>
                </ContinueProvider>
              </PasswordProvider>
            </ThemeProvider>
          </GestureHandlerRootView>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

const setup = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#1D4ED8',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  iconWrap: {
    width: 90,
    height: 90,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  icon: { fontSize: 44 },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: '#fff',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.75)',
    marginBottom: 32,
  },
  card: {
    width: '100%',
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 24,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 20,
    elevation: 10,
    marginBottom: 20,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#1e293b',
    marginBottom: 6,
  },
  cardDesc: {
    fontSize: 13,
    color: '#64748b',
    lineHeight: 19,
    marginBottom: 20,
  },
  barBg: {
    height: 10,
    borderRadius: 10,
    backgroundColor: '#e2e8f0',
    overflow: 'hidden',
    marginBottom: 12,
  },
  barFill: {
    height: '100%',
    borderRadius: 10,
    backgroundColor: '#2563EB',
  },
  statusText: {
    fontSize: 13,
    color: '#475569',
    textAlign: 'center',
  },
  errorBox: {
    backgroundColor: '#fef2f2',
    borderRadius: 10,
    padding: 14,
  },
  errorText: {
    color: '#dc2626',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  footnote: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.6)',
    textAlign: 'center',
    lineHeight: 18,
  },
});
