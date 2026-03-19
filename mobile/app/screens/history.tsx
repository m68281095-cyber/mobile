import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Alert } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { getHistory, clearHistory, removeHistory, HistoryItem } from '@/utils/history';

export default function HistoryScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [history, setHistory] = useState<HistoryItem[]>([]);

  useEffect(() => {
    loadHistory();
  }, []);

  const loadHistory = async () => {
    const data = await getHistory();
    setHistory(data);
  };

  const handleClearAll = () => {
    Alert.alert('ইতিহাস মুছুন', 'সব হিস্ট্রি মুছে ফেলতে চান?', [
      { text: 'বাতিল', style: 'cancel' },
      { text: 'মুছুন', style: 'destructive', onPress: async () => {
        await clearHistory();
        setHistory([]);
      }}
    ]);
  };

  const handleRemoveItem = async (uri: string) => {
    await removeHistory(uri);
    loadHistory();
  };

  const handleOpenItem = (item: HistoryItem) => {
    router.replace({ pathname: '/', params: { uri: item.uri, name: item.name } });
  };

  const renderItem = ({ item }: { item: HistoryItem }) => {
    const date = new Date(item.timestamp).toLocaleString('bn-BD');
    return (
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <TouchableOpacity style={{ flex: 1 }} onPress={() => handleOpenItem(item)}>
          <Text style={[styles.nameText, { color: colors.text }]} numberOfLines={2}>
            {item.name}
          </Text>
          <Text style={[styles.dateText, { color: colors.textSub }]}>{date}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.delBtn} onPress={() => handleRemoveItem(item.uri)}>
          <Text style={{ fontSize: 18 }}>🗑️</Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>সম্প্রতি দেখা ফাইলগুলো</Text>
        {history.length > 0 && (
          <TouchableOpacity onPress={handleClearAll}>
            <Text style={{ color: '#EF4444', fontWeight: 'bold' }}>সব মুছুন</Text>
          </TouchableOpacity>
        )}
      </View>
      
      {history.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={{ fontSize: 50, marginBottom: 16 }}>📂</Text>
          <Text style={[styles.emptyText, { color: colors.text }]}>কোনো ফাইলের ইতিহাস নেই</Text>
        </View>
      ) : (
        <FlatList
          data={history}
          keyExtractor={(item: HistoryItem) => item.uri}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: 16, paddingTop: 20
  },
  title: { fontSize: 20, fontWeight: '800' },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyText: { fontSize: 16, fontWeight: '600' },
  listContent: { padding: 16, gap: 12 },
  card: {
    flexDirection: 'row', alignItems: 'center',
    padding: 16, borderRadius: 12, borderWidth: 1,
  },
  nameText: { fontSize: 15, fontWeight: '600', marginBottom: 6 },
  dateText: { fontSize: 12 },
  delBtn: { padding: 8, opacity: 0.7 },
});
