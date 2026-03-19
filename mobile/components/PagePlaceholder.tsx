import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useTheme } from '@/context/ThemeContext';

interface PagePlaceholderProps {
  pdfBase64?: string;
  pageNum?: number;
  width?: number;
  height?: number;
  selected?: boolean;
  onPress?: () => void;
  accentColor?: string;
  label?: string;
  showPageNum?: boolean;
}

export default function PagePlaceholder({
  pdfBase64,
  pageNum = 1,
  width = 80,
  height = 110,
  selected = false,
  onPress,
  accentColor = '#2563EB',
  label,
  showPageNum = true,
}: PagePlaceholderProps) {
  const { colors } = useTheme();

  const content = (
    <View
      style={[
        styles.container,
        {
          width,
          height: height + (showPageNum ? 22 : 0),
          borderColor: selected ? accentColor : colors.cardBorder,
          borderWidth: selected ? 2 : 1,
          backgroundColor: colors.card,
        },
      ]}>
      <View style={[styles.placeholder, { height }]}>
        <View style={styles.placeholderLines}>
          {[100, 80, 90, 70, 85].map((w, i) => (
            <View key={i} style={[styles.placeholderLine, { width: `${w}%`, backgroundColor: colors.cardBorder }]} />
          ))}
        </View>
        <Text style={{ fontSize: 11, color: colors.textMuted }}>p.{pageNum}</Text>
      </View>
      {showPageNum && (
        <View style={[styles.pageNumBar, { backgroundColor: selected ? accentColor : colors.card }]}>
          <Text style={[styles.pageNumText, { color: selected ? '#fff' : colors.textSub }]}>
            {label || pageNum}
          </Text>
        </View>
      )}
      {selected && (
        <View style={[styles.checkMark, { backgroundColor: accentColor }]}>
          <Text style={{ color: '#fff', fontSize: 10, fontWeight: '700' }}>✓</Text>
        </View>
      )}
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.75}>
        {content}
      </TouchableOpacity>
    );
  }
  return content;
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 8,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    gap: 4,
    paddingHorizontal: 8,
  },
  placeholderLines: {
    width: '100%',
    gap: 4,
    marginBottom: 6,
    alignItems: 'flex-start',
  },
  placeholderLine: {
    height: 4,
    borderRadius: 2,
  },
  pageNumBar: {
    width: '100%',
    paddingVertical: 3,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  pageNumText: {
    fontSize: 10,
    fontWeight: '600',
  },
  checkMark: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
