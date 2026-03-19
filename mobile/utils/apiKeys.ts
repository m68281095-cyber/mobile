import AsyncStorage from '@react-native-async-storage/async-storage';

const API_KEYS_STORAGE = 'app_api_keys';

export type ApiValidationStatus = 'valid' | 'invalid' | 'network_error';

export interface ApiKey {
  id: string;
  name: string;
  key: string;
  isValidated: ApiValidationStatus;
  isEnabled: boolean;
  callCount: number;
}

export async function getApiKeys(): Promise<ApiKey[]> {
  try {
    const data = await AsyncStorage.getItem(API_KEYS_STORAGE);
    if (!data) return [];
    let keys: any[] = JSON.parse(data);
    
    // Migration for old format
    let needsSave = false;
    keys = keys.map(k => {
      let migrated = { ...k };
      if (!migrated.id) { migrated.id = Date.now().toString() + Math.random().toString(36).substring(2, 9); needsSave = true; }
      if (!migrated.name) { migrated.name = "পুরাতন Key"; needsSave = true; }
      if (typeof migrated.isValidated === 'boolean') {
        migrated.isValidated = migrated.isValidated ? 'valid' : 'invalid';
        needsSave = true;
      }
      if (migrated.callCount === undefined) { migrated.callCount = 0; needsSave = true; }
      return migrated;
    });
    
    if (needsSave) {
      await saveApiKeysList(keys);
    }
    
    return keys as ApiKey[];
  } catch (err) {
    console.error('Error reading API keys', err);
    return [];
  }
}

export async function saveApiKeysList(keys: ApiKey[]): Promise<void> {
  try {
    await AsyncStorage.setItem(API_KEYS_STORAGE, JSON.stringify(keys));
  } catch (err) {
    console.error('Error saving API keys', err);
  }
}

export async function addApiKey(name: string, key: string, status: ApiValidationStatus): Promise<void> {
  const keys = await getApiKeys();
  
  // If no keys exist or none are enabled, make this one enabled
  const hasEnabled = keys.some(k => k.isEnabled);
  
  const newKey: ApiKey = {
    id: Date.now().toString() + Math.random().toString(36).substring(2, 9),
    name: name.trim() || 'New Key',
    key: key.trim(),
    isValidated: status,
    isEnabled: !hasEnabled,
    callCount: 0,
  };
  keys.push(newKey);
  await saveApiKeysList(keys);
}

export async function toggleApiKey(id: string): Promise<void> {
  const keys = await getApiKeys();
  // Enable the selected one, disable all others
  const updated = keys.map(k => ({ ...k, isEnabled: k.id === id }));
  await saveApiKeysList(updated);
}

export async function deleteApiKey(id: string): Promise<void> {
  let keys = await getApiKeys();
  const wasEnabled = keys.find(k => k.id === id)?.isEnabled;
  keys = keys.filter(k => k.id !== id);
  
  if (wasEnabled && keys.length > 0) {
    keys[0].isEnabled = true;
  }
  
  await saveApiKeysList(keys);
}

export async function incrementCallCount(id: string): Promise<void> {
  const keys = await getApiKeys();
  const updated = keys.map(k => k.id === id ? { ...k, callCount: (k.callCount || 0) + 1 } : k);
  await saveApiKeysList(updated);
}

export async function validateApiKey(key: string): Promise<ApiValidationStatus> {
  try {
    const payload = {
      contents: [{ parts: [{ text: "Hi" }] }],
      generationConfig: { maxOutputTokens: 2 }
    };
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    
    if (res.ok) return 'valid';
    if (res.status >= 400 && res.status < 500) return 'invalid';
    return 'network_error';
  } catch (err) {
    return 'network_error';
  }
}
