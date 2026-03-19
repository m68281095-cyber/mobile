import AsyncStorage from '@react-native-async-storage/async-storage';

const HISTORY_KEY = 'app_file_history';
const MAX_HISTORY = 50;

export interface HistoryItem {
  uri: string;
  name: string;
  timestamp: number;
}

export async function getHistory(): Promise<HistoryItem[]> {
  try {
    const data = await AsyncStorage.getItem(HISTORY_KEY);
    if (!data) return [];
    return JSON.parse(data);
  } catch (err) {
    console.error('Error reading history', err);
    return [];
  }
}

export async function addHistory(uri: string, name: string): Promise<void> {
  try {
    const history = await getHistory();
    const newItem: HistoryItem = { uri, name, timestamp: Date.now() };
    
    // Remove duplicate entry if exists
    const filtered = history.filter(item => item.uri !== uri);
    
    // Add to beginning and take top MAX_HISTORY
    const updated = [newItem, ...filtered].slice(0, MAX_HISTORY);
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error('Error adding history', err);
  }
}

export async function removeHistory(uri: string): Promise<void> {
  try {
    const history = await getHistory();
    const updated = history.filter(item => item.uri !== uri);
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error('Error removing history', err);
  }
}

export async function clearHistory(): Promise<void> {
  try {
    await AsyncStorage.removeItem(HISTORY_KEY);
  } catch (err) {
    console.error('Error clearing history', err);
  }
}
