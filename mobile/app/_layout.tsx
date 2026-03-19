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

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 2 } },
});

function RootLayoutNav() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.navHeader },
        headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontWeight: 'bold' },
        headerBackTitle: 'গৃহ',
        contentStyle: { backgroundColor: colors.bg },
      }}>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="tools" options={{ headerShown: false }} />
      <Stack.Screen name="screens/merge" options={{ title: 'PDF একত্র করুন' }} />
      <Stack.Screen name="screens/split" options={{ title: 'PDF ভাগ করুন' }} />
      <Stack.Screen name="screens/split-by-line" options={{ title: 'রেঞ্জ দিয়ে ভাগ' }} />
      <Stack.Screen name="screens/rotate" options={{ title: 'PDF ঘোরান' }} />
      <Stack.Screen name="screens/compress" options={{ title: 'সাইজ কমান' }} />
      <Stack.Screen name="screens/organize" options={{ title: 'পেজ সাজান' }} />
      <Stack.Screen name="screens/remove-pages" options={{ title: 'পেজ মুছুন' }} />
      <Stack.Screen name="screens/image-to-pdf" options={{ title: 'ছবি থেকে PDF' }} />
      <Stack.Screen name="screens/pdf-to-image" options={{ title: 'PDF থেকে ছবি' }} />
      <Stack.Screen name="screens/invert" options={{ title: 'রঙ উল্টান' }} />
      <Stack.Screen name="screens/whitener" options={{ title: 'PDF সাদা করুন' }} />
      <Stack.Screen name="screens/enhance-contrast" options={{ title: 'কনট্রাস্ট বাড়ান' }} />
      <Stack.Screen name="screens/resize" options={{ title: 'পেজ রিসাইজ করুন' }} />
      <Stack.Screen name="screens/repair" options={{ title: 'PDF মেরামত' }} />
      <Stack.Screen name="screens/nup" options={{ title: 'N-Up লেআউট' }} />
      <Stack.Screen name="screens/booklet" options={{ title: 'বুকলেট' }} />
      <Stack.Screen name="screens/four-up-booklet" options={{ title: '৪-আপ বুকলেট' }} />
      <Stack.Screen name="screens/auto-process" options={{ title: 'অটো প্রসেস' }} />
      <Stack.Screen name="screens/ocr" options={{ title: 'টেক্সট বের করুন (OCR)' }} />
      <Stack.Screen name="screens/history" options={{ title: 'সাম্প্রতিক ফাইল' }} />
      <Stack.Screen name="screens/settings" options={{ title: 'সেটিংস' }} />
    </Stack>
  );
}

function FirstRunSetup({ onDone }: { onDone: () => void }) {
  const { colors } = useTheme();
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('PDF ইঞ্জিন প্রস্তুত হচ্ছে...');
  const [error, setError] = useState<string | null>(null);
  const animatedWidth = React.useRef(new Animated.Value(0)).current;
  const pulse = React.useRef(new Animated.Value(1)).current;
  const fadeAnim = React.useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 600,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    }).start();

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
    <Animated.View style={{ flex: 1, backgroundColor: colors.navHeader, alignItems: 'center', justifyContent: 'center', padding: 28, opacity: fadeAnim }}>
      <Animated.View style={[{ width: 90, height: 90, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center', marginBottom: 20 }, { transform: [{ scale: pulse }] }]}>
        <Text style={{ fontSize: 44 }}>📄</Text>
      </Animated.View>

      <Text style={{ fontSize: 26, fontWeight: '800', color: '#fff', marginBottom: 4 }}>PDF Power Tools</Text>
      <Text style={{ fontSize: 14, color: 'rgba(255,255,255,0.75)', marginBottom: 32 }}>প্রথমবার সেটআপ</Text>

      <View style={{ width: '100%', backgroundColor: colors.card, borderRadius: 20, padding: 24, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 20, elevation: 10, marginBottom: 20 }}>
        <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text, marginBottom: 6 }}>PDF ইঞ্জিন ইনস্টল হচ্ছে</Text>
        <Text style={{ fontSize: 13, color: colors.textSub, lineHeight: 19, marginBottom: 20 }}>
          এটি মাত্র একবারই হবে — পরবর্তীতে অ্যাপ সাথে সাথে চালু হবে
        </Text>

        {error ? (
          <View style={{ backgroundColor: colors.dangerBg, borderRadius: 10, padding: 14 }}>
            <Text style={{ color: colors.danger, fontSize: 13, lineHeight: 19, textAlign: 'center' }}>{error}</Text>
          </View>
        ) : (
          <>
            <View style={{ height: 10, borderRadius: 10, backgroundColor: colors.progressBg, overflow: 'hidden', marginBottom: 12 }}>
              <Animated.View style={[{ height: '100%', borderRadius: 10, backgroundColor: colors.accent }, { width: barWidth }]} />
            </View>
            <Text style={{ fontSize: 13, color: colors.textSub, textAlign: 'center' }}>{statusText}</Text>
          </>
        )}
      </View>

      <Text style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', textAlign: 'center', lineHeight: 18 }}>সংযোগের গতির উপর নির্ভর করে কিছুটা সময় লাগতে পারে</Text>
    </Animated.View>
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
            {/* @ts-ignore */}
            <ThemeProvider>
              {/* @ts-ignore */}
              <PasswordProvider>
                {/* @ts-ignore */}
                <ContinueProvider>
                  {/* @ts-ignore */}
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
