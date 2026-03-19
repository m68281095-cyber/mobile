import React, { createContext, useContext, useState, useEffect } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type Theme = 'light' | 'dark' | 'system';

export interface ColorTokens {
  bg: string;
  card: string;
  cardBorder: string;
  text: string;
  textSub: string;
  textMuted: string;
  label: string;
  input: string;
  inputBorder: string;
  progressBg: string;
  logBox: string;
  logText: string;
  accent: string;
  danger: string;
  dangerBg: string;
  success: string;
  successBg: string;
  statusBar: 'dark-content' | 'light-content';
  navHeader: string;
  navHeaderText: string;
  shadow: string;
  sectionHeader: string;
  chip: string;
  bgAlt: string;
}

const LIGHT: ColorTokens = {
  bg: '#F8FAFC',
  card: '#FFFFFF',
  cardBorder: '#E2E8F0',
  text: '#0F172A',
  textSub: '#475569',
  textMuted: '#94A3B8',
  label: '#334155',
  input: '#FFFFFF',
  inputBorder: '#CBD5E1',
  progressBg: '#E2E8F0',
  logBox: '#F0F9FF',
  logText: '#334155',
  accent: '#2563EB',
  chip: '#F1F5F9',
  bgAlt: '#EFF6FF',
  sectionHeader: '#0F172A',
  danger: '#EF4444',
  dangerBg: '#FEF2F2',
  success: '#16A34A',
  successBg: '#F0FDF4',
  statusBar: 'dark-content',
  navHeader: '#1D4ED8',
  navHeaderText: '#FFFFFF',
  shadow: '#000',
};

const DARK: ColorTokens = {
  bg: '#0F172A',
  card: '#1E293B',
  cardBorder: '#334155',
  text: '#F1F5F9',
  textSub: '#94A3B8',
  textMuted: '#475569',
  label: '#94A3B8',
  input: '#1E293B',
  inputBorder: '#334155',
  progressBg: '#334155',
  logBox: '#0F172A',
  logText: '#94A3B8',
  accent: '#3B82F6',
  chip: '#1E293B',
  bgAlt: '#1E3A5F',
  sectionHeader: '#0F172A',
  danger: '#F87171',
  dangerBg: '#450A0A',
  success: '#4ADE80',
  successBg: '#052E16',
  statusBar: 'light-content',
  navHeader: '#1E40AF',
  navHeaderText: '#FFFFFF',
  shadow: '#000',
};

interface ThemeContextValue {
  theme: Theme;
  isDark: boolean;
  setTheme: (t: Theme) => void;
  colors: ColorTokens;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'system',
  isDark: false,
  setTheme: () => {},
  colors: LIGHT,
});

const STORAGE_KEY = 'pdf_tools_theme';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [theme, setThemeState] = useState<Theme>('system');

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((val) => {
      if (val === 'light' || val === 'dark' || val === 'system') {
        setThemeState(val);
      }
    });
  }, []);

  const setTheme = (t: Theme) => {
    setThemeState(t);
    AsyncStorage.setItem(STORAGE_KEY, t);
  };

  const isDark = theme === 'dark' || (theme === 'system' && systemScheme === 'dark');
  const colors = isDark ? DARK : LIGHT;

  return (
    <ThemeContext.Provider value={{ theme, isDark, setTheme, colors }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
