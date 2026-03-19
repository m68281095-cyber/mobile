import type { DocumentBlock } from './geminiOcr';

export function buildPdfHtml(
  blocks: DocumentBlock[],
  fileName: string,
): string {
  const escapeHtml = (unsafe: string) => {
    return unsafe
         .replace(/&/g, "&amp;")
         .replace(/</g, "&lt;")
         .replace(/>/g, "&gt;")
         .replace(/"/g, "&quot;")
         .replace(/'/g, "&#039;");
  };

  const contentHtml = blocks.map(b => {
      if (b.type === 'header') return `<h1 style="text-align:center;font-size:24pt;font-weight:bold;">${escapeHtml(b.content || '')}</h1>`;
      if (b.type === 'paragraph') return `<p style="font-size:14pt;margin-bottom:12px;">${escapeHtml(b.content || '')}</p>`;
      if (b.type === 'list') return `<ul style="font-size:14pt;line-height:1.5;">` + (b.items || []).map(i => `<li>${escapeHtml(i)}</li>`).join('') + "</ul>";
      if (b.type === 'separator') return `<hr style="margin:20px 0; border: 1px solid #000;">`;
      if (b.type === 'table') {
         return `<table style="width:100%;border-collapse:collapse;font-size:12pt;margin-bottom:12px;" border="1">` + 
           (b.data || []).map((row, rIdx) => {
              if (rIdx === 0) return `<tr>${row.map(c => `<th style="background-color:#1A2744;color:white;padding:8px;text-align:left;">${escapeHtml(c)}</th>`).join('')}</tr>`;
              return `<tr>${row.map(c => `<td style="padding:8px;">${escapeHtml(c)}</td>`).join('')}</tr>`;
           }).join('') + `</table>`;
      }
      return '';
  }).join('\n');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <script src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"></script>
  <style>
    body { font-family: sans-serif; padding: 30px; color: #000; }
  </style>
</head>
<body>
  <div id="content" style="width: 100%; max-width: 800px; margin: 0 auto;">
    ${contentHtml}
  </div>
  <script>
    (async function() {
      try {
        var element = document.getElementById('content');
        var opt = {
          margin:       0.5,
          filename:     'document.pdf',
          image:        { type: 'jpeg', quality: 0.98 },
          html2canvas:  { scale: 2, useCORS: true },
          jsPDF:        { unit: 'in', format: 'letter', orientation: 'portrait' }
        };
        
        html2pdf().set(opt).from(element).outputPdf('datauristring').then(function(pdfAsString) {
          var base64 = pdfAsString.split(',')[1];
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'done', data: base64 }));
        }).catch(function(err) {
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', message: String(err) }));
        });
      } catch(e) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', message: String(e) }));
      }
    })();
  </script>
</body>
</html>`;
}
