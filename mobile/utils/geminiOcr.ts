import * as FileSystem from 'expo-file-system/legacy';
import { getPdfjsLocalPath } from './pdfjs-cache';

export type Language = 'bengali' | 'english' | 'arabic' | 'mixed';

export interface DocumentBlock {
  type: 'paragraph' | 'list' | 'table' | 'header' | 'footer' | 'page_break' | 'separator';
  content?: string;
  alignment?: 'left' | 'center' | 'right' | 'justify';
  is_bold?: boolean;
  is_italic?: boolean;
  is_underline?: boolean;
  style?: 'single' | 'double' | 'dotted' | 'dashed';
  items?: string[];
  data?: string[][];
}

export const LANGUAGES: { id: Language; label: string }[] = [
  { id: 'bengali', label: 'বাংলা' },
  { id: 'english', label: 'English' },
  { id: 'arabic', label: 'العربية' },
  { id: 'mixed', label: 'মিশ্র' },
];

export const GEMINI_MODELS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', desc: 'ডিফল্ট মডেল — দ্রুত ও নির্ভরযোগ্য' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite', desc: 'হালকা সংস্করণ — কম কোটা ব্যবহার' },
  { id: 'gemini-3.0-flash', label: 'Gemini 3 Flash', desc: 'নতুন প্রজন্মের মডেল' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', desc: 'সবচেয়ে হালকা — ব্যাটারি ও কোটা সাশ্রয়ী' },
];

export type OcrInputType = 
  | { type: 'images'; data: { pageNum: number; base64: string }[] }
  | { type: 'pdf'; data: string; pageCount: number; startPage?: number; endPage?: number };

const GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    document: {
      type: 'ARRAY',
      description: 'An array of content blocks that represent the entire document structure with high fidelity.',
      items: {
        type: 'OBJECT',
        properties: {
          type: {
            type: 'STRING',
            description: "The type of content block.",
            enum: ['paragraph', 'list', 'table', 'header', 'footer', 'page_break', 'separator'],
          },
          content: { type: 'STRING', description: "The text content for paragraph, header, or footer." },
          alignment: {
            type: 'STRING',
            description: "Visual alignment of the text.",
            enum: ['left', 'center', 'right', 'justify'],
          },
          is_bold: { type: 'BOOLEAN', description: 'True if the text is bold.' },
          is_italic: { type: 'BOOLEAN', description: 'True if the text is italic.' },
          is_underline: { type: 'BOOLEAN', description: 'True if the text is underlined.' },
          style: {
            type: 'STRING',
            description: "Visual style of the separator line.",
            enum: ['single', 'double', 'dotted', 'dashed'],
          },
          items: { type: 'ARRAY', description: 'Array of strings for list type.', items: { type: 'STRING' } },
          data: {
            type: 'ARRAY',
            description: '2D array of strings for table type.',
            items: { type: 'ARRAY', items: { type: 'STRING' } },
          },
        },
        required: ['type'],
      },
    },
  },
  required: ['document'],
};

function getLanguageInstruction(language: Language): string {
  switch (language) {
    case 'bengali':
      return 'The document is primarily in Bengali. Preserve the Bengali text accurately, specifically keeping original spellings (e.g. Sawm, Hajj, Niyyat) and conjuncts exactly as scanned.';
    case 'english':
      return 'The document is primarily in English. Preserve the English text accurately.';
    case 'arabic':
      return 'The document is primarily in Arabic. Preserve the Arabic text exactly, do not add extra words.';
    case 'mixed':
    default:
      return 'The document may contain a mix of languages including Bengali, English, and Arabic. Do not translate. Preserve all languages exactly as they appear, maintaining original spellings.';
  }
}

function buildSystemPrompt(language: Language, includePageBreaks: boolean): string {
  const langInstruction = getLanguageInstruction(language);
  return `${langInstruction}

আপনি একজন অত্যন্ত দক্ষ এবং নির্ভুল ডকুমেন্ট কনভার্টার AI। আপনার প্রধান লক্ষ্য হলো ইনপুট ইমেজ বা পিডিএফ থেকে টেক্সট এক্সট্রাক্ট করে তা একটি এডিটেবল ফরম্যাটে রূপান্তর করা।

অনুসরণীয় কঠোর নির্দেশাবলী (Strict Guidelines):

১. **সম্পূর্ণতা (Completeness - CRITICAL):**
   - কোনো অবস্থাতেই কোনো শব্দ, বাক্য, অনুচ্ছেদ বা পৃষ্ঠা বাদ দেওয়া যাবে না।
   - ডকুমেন্টের শুরু থেকে শেষ পর্যন্ত প্রতিটি অক্ষর হুবহু এক্সট্রাক্ট করতে হবে।
   - কোনো অংশকে সারসংক্ষেপ (Summarize) করা যাবে না।

২. **হেডার ও ফুটার (Header & Footer):**
   - হেডার এবং ফুটারকে মূল ডকুমেন্টের মতোই পরিষ্কার ও পরিচ্ছন্ন রাখুন।
   - তথ্যের অহেতুক পুনরাবৃত্তি (Repetition) এবং অগোছালো টেক্সট পরিহার করুন।
   - মূল ডকুমেন্টে হেডার/ফুটার যেভাবে বিন্যস্ত আছে (Alignment), ঠিক সেভাবেই রাখুন।

৩. **বানান ও শব্দরক্ষণ (Spelling Preservation):**
   - মূল ডকুমেন্টের বানানরীতি হুবহু বজায় রাখতে হবে। আধুনিকীকরণের নামে বানান পরিবর্তন করা যাবে না।
   - 'সাওম', 'হাদঈ', 'হজ্ব', 'নিয়্যত', 'যাকাত', 'সালাত', 'ঈদ', 'কুরবানী' ইত্যাদি ধর্মীয় শব্দ মূল ফাইলে যেমন আছে, ঠিক তেমনই রাখতে হবে।

৪. **আরবি টেক্সট (Arabic Text Integrity):**
   - আরবি টেক্সট রূপান্তরের ক্ষেত্রে মূল ফাইলের বাইরে একটি অতিরিক্ত শব্দ বা দোয়া যোগ করবেন না।
   - আয়াত নম্বর, ব্র্যাকেট এবং যতিচিহ্নগুলো মূল পিডিএফের মতো সঠিক ক্রমানুসারে সাজাতে হবে।

৫. **লেআউট, টেবিল ও ছক (Layout & Tables):**
   - যদি পাশাপাশি টেক্সট থাকে তবে সেটিকে অবশ্যই 'table' হিসেবে আউটপুট দিতে হবে।
   - হরাইজন্টাল লাইন বা বর্ডার থাকলে তা 'separator' হিসেবে চিহ্নিত করুন।

৬. **গাণিতিক সমীকরণ (Mathematical Equations):**
   - সমস্ত গাণিতিক সমীকরণ, সূত্র এবং প্রতীক ইউনিকোড টেক্সট ফরম্যাটে হতে হবে।
   - LaTeX কোড বা অস্পষ্ট টেক্সট ব্যবহার করবেন না।
   - উদাহরণ: গুণ: '×', ভগ্নাংশ: '½', পাওয়ার: 'x²', প্রতীক: α β π θ ∑ ∫ √ ∞ ≠ ≤ ≥

৭. **মুদ্রণজনিত ত্রুটি সংশোধন (Smart Error Correction):**
   - মূল ফাইলে স্পষ্টত মুদ্রণজনিত ভুল থাকলে প্রসঙ্গের ভিত্তিতে সংশোধন করুন।
   - তবে কোনো নির্দিষ্ট বানানরীতি বা আরবি টেক্সট পরিবর্তন করবেন না।

JSON স্কিমা নির্দেশাবলী:
- সাধারণ টেক্সটের জন্য 'paragraph' ব্যবহার করুন।
- লিস্টের জন্য 'list' ব্যবহার করুন।
- পাশাপাশি টেক্সট বা ছকের জন্য অবশ্যই 'table' ব্যবহার করুন।
- হেডার এবং ফুটারের জন্য যথাক্রমে 'header' ও 'footer' ব্যবহার করুন।
- হরাইজন্টাল লাইনের জন্য 'separator' ব্যবহার করুন।
${includePageBreaks ? "- নতুন পৃষ্ঠার জন্য 'page_break' ব্যবহার করুন।" : "- 'page_break' ব্যবহার করবেন না।"}`;
}

const REFINEMENT_PROMPT = `You are a Senior Editor AI.
Attached is the original document image and initial JSON content.

Your Task:
1. Verify 100% completeness — no skipping or summarizing allowed.
2. Focus on Arabic Text: Ensure brackets, punctuation, and ayah numbers are perfectly ordered.
3. Focus on Bengali Spelling: Verify conjuncts and specific terms match the image exactly.
4. Math Check: Ensure ALL equations are in clean Unicode format (use '×' not '*', superscript for powers).
5. Layout: Confirm that table structures (side-by-side text) are preserved as 'table' blocks.
6. Headers: Ensure headers are concise and clean.

Current JSON for review:
`;

const UNIFIED_REFINEMENT_PROMPT = `You are a Senior Editor AI. Perform a comprehensive accuracy review combining first and final checks.

Your Tasks:
1. COMPLETENESS: Verify 100% completeness — no word, sentence, paragraph or page skipped or summarized.
2. ARABIC TEXT: Ensure brackets, punctuation, and ayah numbers are in perfect order exactly as in the image. Do not add extra words.
3. BENGALI SPELLING: Verify every conjunct and specific term (e.g. সাওম, হজ্ব, নিয়্যত) matches the image exactly.
4. MATH: Ensure ALL equations are in clean Unicode format (use '×' not '*', superscript for powers: x², symbols: α β π ∑ ∫ √ ≠ ≤ ≥).
5. LAYOUT: Confirm table structures (side-by-side text) are preserved as 'table' blocks.
6. HEADERS: Ensure headers are concise and clean with no unnecessary repetition.

Current JSON for review:
`;

const MAX_RETRIES = 3;
const INITIAL_BACKOFF_MS = 2000;

async function runWithRetry(
  modelId: string,
  apiKey: string,
  payload: object,
  onRetry: (msg: string) => void,
): Promise<object> {
  let lastError: Error | undefined;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errText.slice(0, 200)}`);
      }
      return await response.json();
    } catch (err) {
      lastError = err as Error;
      const msg = (lastError.message || '').toLowerCase();
      const isRetriable =
        msg.includes('network') || msg.includes('fetch') ||
        msg.includes('rate limit') || msg.includes('500') ||
        msg.includes('503') || msg.includes('504') ||
        msg.includes('server error') || msg.includes('backend');

      if (isRetriable && attempt < MAX_RETRIES) {
        const wait = INITIAL_BACKOFF_MS * Math.pow(2, attempt - 1) + Math.random() * 1000;
        onRetry(`সার্ভারে সাময়িক সমস্যা। ${Math.round(wait / 1000)}s পরে আবার চেষ্টা...`);
        await new Promise(r => setTimeout(r, wait));
      } else break;
    }
  }
  throw lastError ?? new Error('অজানা ত্রুটি');
}

function parseGeminiResponse(data: any): DocumentBlock[] {
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('AI মডেল একটি খালি প্রতিক্রিয়া পাঠিয়েছে।');
  const parsed = JSON.parse(text);
  if (parsed?.document && Array.isArray(parsed.document)) return parsed.document;
  throw new Error('AI থেকে অপ্রত্যাশিত JSON কাঠামো পাওয়া গেছে।');
}

function buildPayload(
  inlineParts: { inline_data: { mime_type: string; data: string } }[],
  textPrompt: string,
  systemInstruction: string,
) {
  return {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [{
      parts: [
        ...inlineParts,
        { text: textPrompt },
      ],
    }],
    generation_config: {
      response_mime_type: 'application/json',
      response_schema: GEMINI_SCHEMA,
    },
    safety_settings: [
      { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
    ],
  };
}

export async function callGeminiOcr(
  apiKey: string,
  modelId: string,
  input: OcrInputType,
  language: Language,
  includePageBreaks: boolean,
  refineLevel: 0 | 1 | 2,
  onProgress: (step: number, totalSteps: number, msg: string) => void,
): Promise<DocumentBlock[]> {
  const systemInstruction = buildSystemPrompt(language, includePageBreaks);
  const totalSteps = refineLevel === 2 ? 2 : 1 + refineLevel;
  
  let inlineParts: any[] = [];
  let pageLabel = '';
  let totalPagesForLog = 0;

  if (input.type === 'images') {
    inlineParts = input.data.map(img => ({
      inline_data: { mime_type: 'image/jpeg', data: img.base64 },
    }));
    totalPagesForLog = input.data.length;
    pageLabel = totalPagesForLog === 1
      ? `এটি ডকুমেন্টের ${input.data[0].pageNum} নম্বর পৃষ্ঠা।`
      : `এগুলো ডকুমেন্টের ${input.data[0].pageNum}–${input.data[input.data.length - 1].pageNum} নম্বর পৃষ্ঠা।`;
  } else {
    inlineParts = [{
      inline_data: { mime_type: 'application/pdf', data: input.data },
    }];
    totalPagesForLog = input.pageCount;
    pageLabel = input.startPage && input.endPage
      ? `এটি ডকুমেন্টের ${input.startPage}–${input.endPage} নম্বর পৃষ্ঠাগুলোর একটি PDF অংশ।`
      : `এটি ডকুমেন্টের একটি PDF অংশ।`;
  }

  onProgress(1, totalSteps, `Gemini AI এ পাঠানো হচ্ছে (${totalPagesForLog} পেজ)...`);

  const step1TextPrompt = refineLevel === 2
    ? `${pageLabel} এই অংশের সমস্ত বিষয়বস্তু নির্ভুলভাবে এক্সট্রাক্ট করুন। এক্সট্রাক্ট করার সময় নিশ্চিত করুন: আরবি টেক্সটের bracket, যতিচিহ্ন ও আয়াত নম্বরের সঠিক ক্রম; বাংলা বানান ও যুক্তাক্ষর হুবহু সঠিক; সকল গাণিতিক প্রতীক Unicode ফরম্যাটে।`
    : `${pageLabel} এই অংশের সমস্ত বিষয়বস্তু নির্ভুলভাবে এক্সট্রাক্ট করুন।`;

  const step1Payload = buildPayload(inlineParts, step1TextPrompt, systemInstruction);

  const step1Data = await runWithRetry(modelId, apiKey, step1Payload, msg => onProgress(1, totalSteps, msg));
  let documentJson = parseGeminiResponse(step1Data);

  if (refineLevel === 1) {
    onProgress(2, totalSteps, 'রিফাইনমেন্ট চলছে...');
    const refinePayload = buildPayload(
      inlineParts,
      `${REFINEMENT_PROMPT}${JSON.stringify({ document: documentJson })}`,
      systemInstruction,
    );
    const refineData = await runWithRetry(modelId, apiKey, refinePayload, msg => onProgress(2, totalSteps, msg));
    documentJson = parseGeminiResponse(refineData);
  }

  if (refineLevel === 2) {
    onProgress(2, totalSteps, 'সম্মিলিত চূড়ান্ত রিফাইনমেন্ট চলছে...');
    const unifiedPayload = buildPayload(
      inlineParts,
      `${UNIFIED_REFINEMENT_PROMPT}${JSON.stringify({ document: documentJson })}`,
      systemInstruction,
    );
    const unifiedData = await runWithRetry(modelId, apiKey, unifiedPayload, msg => onProgress(2, totalSteps, msg));
    documentJson = parseGeminiResponse(unifiedData);
  }

  return documentJson;
}

export function buildPageImageHtml(
  pdfUri: string,
  startPage: number,
  endPage: number,
): string {
  const pdfJsFilename = getPdfjsLocalPath().split('/').pop()!;
  const endScript = endPage < 0 ? 'numPages' : String(endPage);

  return `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body>
<script src="./${pdfJsFilename}"><\/script>
<script>
(async function(){
  try {
    if(typeof pdfjsLib === 'undefined'){
      window.ReactNativeWebView.postMessage(JSON.stringify({type:'error',message:'PDF.js লোড হয়নি'}));
      return;
    }
    pdfjsLib.GlobalWorkerOptions.workerSrc = '';
    var pdf = await pdfjsLib.getDocument('${pdfUri}').promise;
    var numPages = pdf.numPages;
    var actualEnd = Math.min(${endScript}, numPages);
    var count = actualEnd - ${startPage} + 1;
    window.ReactNativeWebView.postMessage(JSON.stringify({type:'init', numPages:numPages, count:count}));
    for(var p=${startPage}; p<=actualEnd; p++){
      var page = await pdf.getPage(p);
      var viewport = page.getViewport({scale: 2.0});
      var canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({canvasContext: canvas.getContext('2d'), viewport:viewport}).promise;
      var dataUrl = canvas.toDataURL('image/jpeg', 0.90);
      var base64 = dataUrl.slice('data:image/jpeg;base64,'.length);
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type:'page', pageNum:p, numPages:numPages, count:count, base64:base64
      }));
      canvas.width=1; canvas.height=1;
      await new Promise(function(r){setTimeout(r,30);});
    }
    window.ReactNativeWebView.postMessage(JSON.stringify({type:'done'}));
  } catch(e){
    window.ReactNativeWebView.postMessage(JSON.stringify({type:'error',message:String(e)}));
  }
})();
<\/script>
</body></html>`;
}

export function blocksToPlainText(blocks: DocumentBlock[]): string {
  return blocks.map(b => {
    switch (b.type) {
      case 'header': return `\n=== ${b.content} ===\n`;
      case 'footer': return `\n--- ${b.content} ---\n`;
      case 'paragraph': return b.content || '';
      case 'list': return (b.items || []).map(i => `• ${i}`).join('\n');
      case 'separator': return '\n────────────────────\n';
      case 'page_break': return '\n\n========== [নতুন পেজ] ==========\n\n';
      case 'table':
        return (b.data || []).map(row => row.join(' | ')).join('\n');
      default: return '';
    }
  }).join('\n\n');
}


