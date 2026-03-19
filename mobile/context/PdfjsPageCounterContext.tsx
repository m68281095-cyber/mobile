import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { getPdfjsLocalPath, isPdfjsCached } from '@/utils/pdfjs-cache';
import { fromUint8Array, toUint8Array } from '@/components/ToolShell';

let NativeWebView: any = null;
if (Platform.OS !== 'web') {
  NativeWebView = require('react-native-webview').WebView;
}

export type CountPagesFn = (data: string | Uint8Array, password?: string) => Promise<number>;

const PdfjsPageCounterContext = createContext<CountPagesFn>(async () => 0);

export function usePdfjsPageCount(): CountPagesFn {
  return useContext(PdfjsPageCounterContext);
}

const COUNTER_HTML_NAME = 'pdfjs_counter_shell.html';
const PDFJS_FILENAME = 'pdfjs_3_11_174_cached.js';

async function buildCounterHtml(): Promise<string | null> {
  const cached = await isPdfjsCached();
  if (!cached) return null;

  const html = `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body>
<script src="./${PDFJS_FILENAME}"><\/script>
<script>
pdfjsLib.GlobalWorkerOptions.workerSrc = '';

window.addEventListener('message', async function(event) {
  var msg;
  try { msg = JSON.parse(event.data); } catch(e) { return; }
  if (!msg || msg.type !== 'countRequest') return;

  var b64 = msg.b64;
  var password = msg.password || '';
  var requestId = msg.requestId;

  try {
    var binary = atob(b64);
    var buf = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) buf[i] = binary.charCodeAt(i);

    var loadOpts = { data: buf };
    if (password) loadOpts.password = password;

    var task = pdfjsLib.getDocument(loadOpts);
    var pdf = await task.promise;
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'count',
      numPages: pdf.numPages,
      requestId: requestId
    }));
  } catch(e) {
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'error',
      message: String(e),
      requestId: requestId
    }));
  }
});

window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ready' }));
<\/script>
</body></html>`;

  const path = FileSystem.documentDirectory! + COUNTER_HTML_NAME;
  await FileSystem.writeAsStringAsync(path, html, { encoding: FileSystem.EncodingType.UTF8 });
  return path;
}

export function PdfjsPageCounterProvider({ children }: { children: React.ReactNode }) {
  const webviewRef = useRef<any>(null);
  const readyRef = useRef(false);
  const [htmlUri, setHtmlUri] = useState<string | null>(null);

  const pendingMap = useRef<Map<string, {
    resolve: (n: number) => void;
    reject: (e: Error) => void;
  }>>(new Map());

  useEffect(() => {
    if (Platform.OS === 'web') return;
    buildCounterHtml().then((path) => {
      if (path) setHtmlUri('file://' + path);
    }).catch((e) => { console.warn('buildCounterHtml failed:', e); });
  }, []);

  const onMessage = useCallback((event: any) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'ready') {
        readyRef.current = true;
      } else if (msg.type === 'count' && msg.requestId) {
        const pending = pendingMap.current.get(msg.requestId);
        if (pending) {
          pendingMap.current.delete(msg.requestId);
          pending.resolve(msg.numPages);
        }
      } else if (msg.type === 'error' && msg.requestId) {
        const pending = pendingMap.current.get(msg.requestId);
        if (pending) {
          pendingMap.current.delete(msg.requestId);
          pending.reject(new Error(msg.message));
        }
      }
    } catch (e) { console.warn('PdfjsPageCounter onMessage parse error:', e); }
  }, []);

  const countPagesNative = useCallback(async (data: string | Uint8Array, password = ''): Promise<number> => {
    if (!readyRef.current || !webviewRef.current) {
      return fallbackCount(data, password);
    }
    return new Promise((resolve, reject) => {
      const requestId = Math.random().toString(36).slice(2) + Date.now().toString(36);
      pendingMap.current.set(requestId, { resolve, reject });

      const b64 = typeof data === 'string' ? data : fromUint8Array(data);
      const msg = JSON.stringify({ type: 'countRequest', b64, password, requestId });
      webviewRef.current.postMessage(msg);

      setTimeout(() => {
        if (pendingMap.current.has(requestId)) {
          pendingMap.current.delete(requestId);
          reject(new Error('timeout'));
        }
      }, 15000);
    });
  }, []);

  const countPagesWeb = useCallback((data: string | Uint8Array, password = ''): Promise<number> => {
    return fallbackCount(data, password);
  }, []);

  const countPages: CountPagesFn = Platform.OS === 'web' ? countPagesWeb : countPagesNative;

  return (
    <PdfjsPageCounterContext.Provider value={countPages}>
      {children}
      {Platform.OS !== 'web' && NativeWebView && htmlUri && (
        <View style={{ width: 0, height: 0, overflow: 'hidden' }} pointerEvents="none">
          <NativeWebView
            ref={webviewRef}
            source={{ uri: htmlUri }}
            javaScriptEnabled
            allowFileAccess
            allowFileAccessFromFileURLs
            allowUniversalAccessFromFileURLs
            originWhitelist={['file://*', '*']}
            onMessage={onMessage}
            style={{ width: 1, height: 1 }}
          />
        </View>
      )}
    </PdfjsPageCounterContext.Provider>
  );
}



function fallbackCount(data: string | Uint8Array, _password: string): Promise<number> {
  return (async () => {
    try {
      const { PDFDocument } = await import('pdf-lib');
      let bytes: Uint8Array;
      if (typeof data === 'string') {
        bytes = toUint8Array(data);
      } else {
        bytes = data;
      }
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      return doc.getPageCount();
    } catch {
      return 0;
    }
  })();
}
