import * as FileSystem from 'expo-file-system/legacy';

const PDFJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_FILENAME = 'pdfjs_3_11_174_cached.js';
const MIN_VALID_SIZE = 200_000;

export function getPdfjsLocalPath(): string {
  return FileSystem.documentDirectory! + PDFJS_FILENAME;
}

export async function isPdfjsCached(): Promise<boolean> {
  try {
    const info = await FileSystem.getInfoAsync(getPdfjsLocalPath());
    if (!info.exists) return false;
    return ((info as any).size ?? 0) >= MIN_VALID_SIZE;
  } catch {
    return false;
  }
}

let _downloadPromise: Promise<void> | null = null;

export function preloadPdfjsInBackground(): void {
  if (_downloadPromise) return;
  _downloadPromise = ensurePdfjsCached().catch(() => {
    _downloadPromise = null;
  });
}

export async function ensurePdfjsCached(
  onProgress?: (fraction: number) => void,
): Promise<string> {
  const localPath = getPdfjsLocalPath();

  if (await isPdfjsCached()) {
    onProgress?.(1);
    return localPath;
  }

  const tmp = localPath + '.tmp';

  try {
    const dl = FileSystem.createDownloadResumable(
      PDFJS_CDN,
      tmp,
      {},
      (prog) => {
        const total = prog.totalBytesExpectedToWrite;
        if (total > 0) {
          onProgress?.(prog.totalBytesWritten / total);
        }
      },
    );

    const result = await dl.downloadAsync();

    if (!result || result.status !== 200) {
      throw new Error('ডাউনলোড ব্যর্থ (status: ' + result?.status + ')');
    }

    const info = await FileSystem.getInfoAsync(tmp);
    if (((info as any).size ?? 0) < MIN_VALID_SIZE) {
      throw new Error('ডাউনলোড অসম্পূর্ণ — ফাইল খুব ছোট');
    }

    await FileSystem.moveAsync({ from: tmp, to: localPath });
    onProgress?.(1);
    return localPath;
  } catch (e) {
    await FileSystem.deleteAsync(tmp, { idempotent: true });
    throw e;
  }
}

export async function buildAndSaveRenderHtml(
  pdfBase64: string,
  format: 'jpeg' | 'png',
  password: string,
): Promise<string> {
  const htmlPath = FileSystem.documentDirectory! + 'pdf_render_current.html';
  const safeB64 = pdfBase64.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const safePass = password.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
  const quality = format === 'png' ? '' : ', 0.88';

  const html = `<!DOCTYPE html>
<html>
<head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>*{margin:0;padding:0;box-sizing:border-box;}html,body{background:#fff;}</style>
</head>
<body>
<script src="./${PDFJS_FILENAME}"><\/script>
<script>
(async function(){
  try {
    if(typeof pdfjsLib === 'undefined') {
      window.ReactNativeWebView.postMessage(JSON.stringify({type:'error',message:'PDF.js লোড হয়নি'}));
      return;
    }
    pdfjsLib.GlobalWorkerOptions.workerSrc = '';
    var b64 = '${safeB64}';
    var binary = atob(b64);
    var buf = new Uint8Array(binary.length);
    for(var i = 0; i < binary.length; i++) buf[i] = binary.charCodeAt(i);

    var loadOpts = { data: buf };
    var pass = '${safePass}';
    if(pass) loadOpts.password = pass;

    var loadingTask = pdfjsLib.getDocument(loadOpts);
    var pdf = await loadingTask.promise;
    var numPages = pdf.numPages;

    window.ReactNativeWebView.postMessage(JSON.stringify({type:'init', numPages: numPages}));

    for(var pageNum = 1; pageNum <= numPages; pageNum++) {
      var page = await pdf.getPage(pageNum);
      var viewport = page.getViewport({scale: 1.8});
      var canvas = document.createElement('canvas');
      var ctx = canvas.getContext('2d');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({canvasContext: ctx, viewport: viewport}).promise;
      var dataUrl = canvas.toDataURL('${mimeType}'${quality});
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'page',
        pageNum: pageNum,
        numPages: numPages,
        data: dataUrl
      }));
      canvas.width = 1; canvas.height = 1;
      await new Promise(function(r){ setTimeout(r, 20); });
    }

    window.ReactNativeWebView.postMessage(JSON.stringify({type:'done'}));
  } catch(e) {
    window.ReactNativeWebView.postMessage(JSON.stringify({type:'error', message: String(e)}));
  }
})();
<\/script>
</body>
</html>`;

  await FileSystem.writeAsStringAsync(htmlPath, html, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  return htmlPath;
}
