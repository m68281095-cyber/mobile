

import { GoogleGenAI, Type, HarmCategory, HarmBlockThreshold } from "@google/genai";
import { Language } from '../types';
import type { DocumentBlock } from '../types';

if (!process.env.API_KEY) {
    throw new Error("API_KEY environment variable is not set.");
}

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export class StepError extends Error {
    public step: number;
    public intermediateJson: DocumentBlock[];

    constructor(message: string, step: number, intermediateJson: DocumentBlock[]) {
        super(message);
        this.name = 'StepError';
        this.step = step;
        this.intermediateJson = intermediateJson;
    }
}

const fileToGenerativePart = async (file: File | Blob) => {
  const base64EncodedDataPromise = new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
    reader.readAsDataURL(file);
  });
  return {
    inlineData: { data: await base64EncodedDataPromise, mimeType: file.type },
  };
};

const DOCUMENT_BLOCK_SCHEMA = {
    type: Type.OBJECT,
    properties: {
        type: {
            type: Type.STRING,
            description: "The type of content block. Identifies paragraphs, lists, tables, headers, footers, page breaks, or visual separators.",
            enum: ['paragraph', 'list', 'table', 'header', 'footer', 'page_break', 'separator'],
        },
        content: {
            type: Type.STRING,
            description: "The text content for 'paragraph', 'header', or 'footer'.",
        },
        alignment: {
            type: Type.STRING,
            description: "The visual alignment of the text content (paragraph/header/footer). Detect if the text is left-aligned, centered, right-aligned, or justified in the source document.",
            enum: ['left', 'center', 'right', 'justify'],
        },
        // Formatting flags
        is_bold: {
            type: Type.BOOLEAN,
            description: "True if the text is bold.",
        },
        is_italic: {
            type: Type.BOOLEAN,
            description: "True if the text is italic.",
        },
        is_underline: {
            type: Type.BOOLEAN,
            description: "True if the text is underlined.",
        },
        // Separator style
        style: {
            type: Type.STRING,
            description: "The visual style of the separator line (only for type 'separator').",
            enum: ['single', 'double', 'dotted', 'dashed'],
        },
        items: {
            type: Type.ARRAY,
            description: "An array of strings if the type is 'list'.",
            items: { type: Type.STRING },
        },
        data: {
            type: Type.ARRAY,
            description: "A 2D array of strings representing the table if the type is 'table'.",
            items: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
            },
        },
    },
    required: ['type'],
};

const FINAL_SCHEMA = {
    type: Type.OBJECT,
    properties: {
        document: {
            type: Type.ARRAY,
            description: "An array of content blocks that represent the entire document structure with high fidelity.",
            items: DOCUMENT_BLOCK_SCHEMA
        }
    },
    required: ['document']
};


const getLanguageInstruction = (language: Language): string => {
    switch(language) {
        case Language.Bengali: return 'The document is primarily in Bengali. Preserve the Bengali text accurately, specifically keeping original spellings (e.g. Sawm, Hajj, Niyyat) and conjuncts exactly as scanned.';
        case Language.English: return 'The document is primarily in English. Preserve the English text accurately.';
        case Language.Arabic: return 'The document is primarily in Arabic. Preserve the Arabic text exactly, do not add extra words.';
        case Language.Mixed:
        default:
            return 'The document may contain a mix of languages including Bengali, English, and Arabic. Do not translate. Preserve all languages exactly as they appear, maintaining original spellings.';
    }
}

const getBaseSystemInstruction = (includePageBreaks: boolean) => `আপনি একজন অত্যন্ত দক্ষ এবং নির্ভুল ডকুমেন্ট কনভার্টার AI। আপনার প্রধান লক্ষ্য হলো ইনপুট ইমেজ বা পিডিএফ থেকে টেক্সট এক্সট্রাক্ট করে তা একটি এডিটেবল ফরম্যাটে রূপান্তর করা, যা মূল ডকুমেন্টের লেআউট এবং বানানরীতি হুবহু বজায় রাখে।

অনুসরণীয় কঠোর নির্দেশাবলী (Strict Guidelines):

১. **সম্পূর্ণতা (Completeness - CRITICAL):**
   - **কোনো অবস্থাতেই কোনো শব্দ, বাক্য, অনুচ্ছেদ বা পৃষ্ঠা বাদ দেওয়া যাবে না।**
   - ডকুমেন্টের শুরু থেকে শেষ পর্যন্ত প্রতিটি অক্ষর হুবহু এক্সট্রাক্ট করতে হবে।
   - কোনো অংশকে সারসংক্ষেপ (Summarize) করা যাবে না।
   - যদি একাধিক পৃষ্ঠা থাকে, তবে প্রতিটি পৃষ্ঠার সমস্ত তথ্য ধারাবাহিকভাবে এক্সট্রাক্ট করতে হবে।

২. **হেডার ও ফুটার (Header & Footer):**
   - হেডার এবং ফুটারকে মূল ডকুমেন্টের মতোই পরিষ্কার ও পরিচ্ছন্ন রাখুন।
   - তথ্যের অহেতুক পুনরাবৃত্তি (Repetition) এবং অগোছালো টেক্সট পরিহার করুন। একাধিক লাইন থাকলে তা সঠিকভাবে ফরম্যাট করুন।
   - মূল ডকুমেন্টে হেডার/ফুটার যেভাবে বিন্যস্ত আছে (Alignment), ঠিক সেভাবেই রাখুন।

৩. **বানান ও শব্দরক্ষণ (Spelling Preservation):**
   - **সতর্কতা:** মূল ডকুমেন্টের বানানরীতি (Spelling convention) হুবহু বজায় রাখতে হবে। আধুনিকীকরণের নামে বা অটোকারেক্ট করে বানান পরিবর্তন করা যাবে না।
   - বিশেষ করে: 'সাওম', 'হাদঈ', 'হজ্ব', 'নিয়্যত', 'যাকাত', 'সালাত', 'ঈদ', 'কুরবানী' ইত্যাদি ধর্মীয় শব্দ এবং যুক্তবর্ণগুলো মূল ফাইলে যেমন আছে, ঠিক তেমনই রাখতে হবে।

৪. **আরবি টেক্সট (Arabic Text Integrity):**
   - আরবি টেক্সট রূপান্তরের ক্ষেত্রে মূল ফাইলের বাইরে একটি অতিরিক্ত শব্দ বা দোয়া যোগ করবেন না।
   - আয়াত নম্বর, ব্র্যাকেট (Parentheses/Brackets), এবং যতিচিহ্নগুলো মূল পিডিএফের মতো সঠিক ক্রমানুসারে সাজাতে হবে।
   - আরবি টেক্সটের নির্ভুলতা নিশ্চিত করুন।

৫. **লেআউট, টেবিল ও ছক (Layout & Tables):**
   - ডকুমেন্টের লেআউট, প্যারাগ্রাফ, লিস্ট এবং কলামের বিন্যাস অক্ষুণ্ণ রাখুন।
   - **গুরুত্বপূর্ণ:** যদি কুরআনের আয়াত, অনুবাদ বা সাধারণ প্যারাগ্রাফ মূল ফাইলে টেবিল, কলাম বা ছক আকারে থাকে (যেমন: পাশাপাশি টেক্সট), তবে সেটিকে অবশ্যই 'table' হিসেবে আউটপুট দিতে হবে। সাধারণ 'paragraph' ব্যবহার করবেন না যদি তা দেখতে টেবিলের মতো হয়।
   - হরাইজন্টাল লাইন বা বর্ডার থাকলে তা 'separator' হিসেবে চিহ্নিত করুন।

৬. **গাণিতিক সমীকরণ (Mathematical Equations):**
   - **অবশ্যই ইউনিকোড ব্যবহার করুন:** সমস্ত গাণিতিক সমীকরণ, সূত্র এবং প্রতীক অবশ্যই ইউনিকোড (Unicode) টেক্সট ফরম্যাটে হতে হবে।
   - **LaTeX বা ইমেজ কোড নিষিদ্ধ:** LaTeX কোড (যেমন \\frac{a}{b}) বা অস্পষ্ট টেক্সট ব্যবহার করবেন না।
   - উদাহরণ:
     - গুণ চিহ্ন: '*' এর পরিবর্তে '×' বা '⋅' ব্যবহার করুন।
     - ভগ্নাংশ: সম্ভব হলে '½' বা লব/হর ফরম্যাটে (যেমন ১/২) লিখুন।
     - পাওয়ার/সূচক: 'x^2' না লিখে 'x²' লিখুন।
     - প্রতীক: α, β, π, θ, ∑, ∫, √, ∞, ≠, ≤, ≥ ইত্যাদি ইউনিকোড ক্যারেক্টার ব্যবহার করুন।

৭. **মুদ্রণজনিত ত্রুটি সংশোধন (Smart Error Correction):**
   - মূল ফাইলে যদি স্পষ্টত মুদ্রণজনিত ভুল (যেমন কালির দাগ, অস্পষ্ট অক্ষর, বা প্রিন্টিং মিস্টেক) থাকে, তবে তা প্রসঙ্গের (Context) ভিত্তিতে বুদ্ধিমত্তার সাথে সংশোধন করুন।
   - তবে সতর্কতা অবলম্বন করুন: এটি যেন কোনো নির্দিষ্ট বানানরীতি বা আরবি টেক্সট পরিবর্তন না করে।

JSON স্কিমা নির্দেশাবলী:
- সাধারণ টেক্সটের জন্য 'paragraph' ব্যবহার করুন। ফরম্যাটিং (Bold, Italic) উল্লেখ করুন।
- লিস্টের জন্য 'list' ব্যবহার করুন।
- **পাশাপাশি টেক্সট বা ছকের জন্য অবশ্যই 'table' ব্যবহার করুন।**
- হেডার এবং ফুটারের জন্য যথাক্রমে 'header' ও 'footer' ব্যবহার করুন।
- হরাইজন্টাল লাইনের জন্য 'separator' ব্যবহার করুন।
${includePageBreaks 
    ? "- নতুন পৃষ্ঠার জন্য 'page_break' ব্যবহার করুন।" 
    : "- 'page_break' ব্যবহার করবেন না।"}
`;

const MAX_RETRIES = 3;
const INITIAL_BACKOFF_MS = 2000;

const runGeminiConversion = async (
    parts: ({ inlineData: { data: string, mimeType: string } } | { text: string })[],
    systemInstruction: string,
    updateProgress: (progress: number, message: string) => void,
    currentProgress: number
): Promise<DocumentBlock[]> => {
    let lastError: Error | undefined;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('gemini-api-call'));
            }
            const response = await ai.models.generateContent({
                model: 'gemini-3-flash-preview',
                contents: { parts },
                config: {
                    systemInstruction,
                    responseMimeType: "application/json",
                    responseSchema: FINAL_SCHEMA,
                    safetySettings: [
                        {
                            category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
                            threshold: HarmBlockThreshold.BLOCK_NONE,
                        },
                        {
                            category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
                            threshold: HarmBlockThreshold.BLOCK_NONE,
                        },
                        {
                            category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
                            threshold: HarmBlockThreshold.BLOCK_NONE,
                        },
                        {
                            category: HarmCategory.HARM_CATEGORY_HARASSMENT,
                            threshold: HarmBlockThreshold.BLOCK_NONE,
                        }
                    ]
                },
            });
            
            const jsonText = response.text?.trim();
            if (!jsonText) {
                throw new Error('AI মডেল একটি খালি প্রতিক্রিয়া পাঠিয়েছে।');
            }
            const parsedJson = JSON.parse(jsonText);
            if (parsedJson && parsedJson.document && Array.isArray(parsedJson.document)) {
                return parsedJson.document;
            }
            throw new Error('AI থেকে একটি অপ্রত্যাশিত JSON কাঠামো পাওয়া গেছে।');

        } catch (err) {
            lastError = err as Error;
            console.error(`Attempt ${attempt}/${MAX_RETRIES} failed:`, lastError.message);
            
            const errorMessage = (err instanceof Error ? err.message : String(err)).toLowerCase();

            const isRetriable = (
                errorMessage.includes('network error') ||
                errorMessage.includes('failed to fetch') ||
                errorMessage.includes('rate limit') ||
                errorMessage.includes('500') || 
                errorMessage.includes('503') || 
                errorMessage.includes('504') || 
                errorMessage.includes('server error') ||
                errorMessage.includes('backend error')
            );

            if (isRetriable && attempt < MAX_RETRIES) {
                const backoffTime = INITIAL_BACKOFF_MS * Math.pow(2, attempt - 1);
                const jitter = Math.random() * 1000;
                const waitTime = Math.round(backoffTime + jitter);
                
                let retryMessage = `নেটওয়ার্ক সংযোগ দুর্বল।`;
                if (errorMessage.includes('rate limit') || /500|503|504/.test(errorMessage) || errorMessage.includes('server') || errorMessage.includes('backend')) {
                    retryMessage = `সার্ভারে একটি সাময়িক সমস্যা হয়েছে।`;
                }

                updateProgress(currentProgress, `${retryMessage} ${Math.round(waitTime / 1000)} সেকেন্ড পরে আবার চেষ্টা করা হচ্ছে...`);
                
                await new Promise(resolve => setTimeout(resolve, waitTime));
            } else {
                break;
            }
        }
    }

    if (lastError) {
        const errorMessage = lastError.message.toLowerCase();
        if (errorMessage.includes('api key not valid')) {
            throw new Error('API কী বৈধ নয়। অনুগ্রহ করে সার্ভার কনফিগারেশন দেখুন।');
        }
        if (errorMessage.includes('network') || errorMessage.includes('fetch')) {
             throw new Error('দুর্বল নেটওয়ার্কের কারণে AI মডেলের সাথে সংযোগ স্থাপন করা যায়নি। অনুগ্রহ করে আপনার সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।');
        }
        if (errorMessage.includes('rate limit')) {
             throw new Error('সার্ভারটি বর্তমানে খুব ব্যস্ত। অনুগ্রহ করে কিছুক্ষণ পরে আবার চেষ্টা করুন।');
        }
        if (/500|503|504/.test(errorMessage) || errorMessage.includes('server error') || errorMessage.includes('backend error')) {
            throw new Error('AI সার্ভারে একটি অভ্যন্তরীণ ত্রুটি ঘটেছে। অনুগ্রহ করে কিছুক্ষণ পরে আবার চেষ্টা করুন।');
        }
        throw lastError;
    }

    throw new Error('একটি অজানা ত্রুটি ঘটেছে AI মডেলের সাথে যোগাযোগ করার সময়।');
};

export const convertFileToStructuredJson = async (
    file: File | Blob,
    language: Language,
    updateProgress: (progress: number, message: string) => void,
    onStepComplete: (step: number, json: DocumentBlock[]) => void,
    smartCommand?: string,
    resumeInfo?: { step: number; json: DocumentBlock[] },
    refineLevel: 0 | 1 | 2 = 0, // Default to Fast (0)
    includePageBreaks: boolean = true // Default to including page breaks
): Promise<DocumentBlock[]> => {
    
    // Calculate start step based on resumeInfo or default to 1
    const currentStep = resumeInfo ? resumeInfo.step : 1;
    let documentJson: DocumentBlock[] = resumeInfo ? resumeInfo.json : [];

    // Image part preparation (done once)
    updateProgress(5, "ফাইল প্রস্তুত করা হচ্ছে...");
    const imagePart = await fileToGenerativePart(file);

    // Get the base system instruction based on the page break preference
    const systemInstruction = getBaseSystemInstruction(includePageBreaks);

    let currentExecutingStep = currentStep;

    try {
        // --- STEP 1: Initial Extraction ---
        if (currentStep <= 1) {
            currentExecutingStep = 1;
            const languageInstruction = getLanguageInstruction(language);
            let userInstruction: string;
            
            if (smartCommand && smartCommand.trim() !== '') {
                const commandHandlingInstruction = `The user has provided specific instructions. You MUST interpret these instructions (e.g., specific pages, tables only, exclude sections) and extract the content EXACTLY as requested, maintaining the original structure verbatim.`;
                userInstruction = `${commandHandlingInstruction}\n\nUser Instructions:\n${smartCommand}`;
            } else {
                userInstruction = "CRITICAL: Extract EVERY SINGLE WORD, PARAGRAPH, AND PAGE from the document exactly as it appears. DO NOT SUMMARIZE. DO NOT SKIP ANYTHING. Preserve layout structure, alignment, tables, headers/footers, and lines/borders. Be careful with spellings of religious terms.";
            }

            const extractionPromptParts = [
                imagePart,
                { text: `${languageInstruction}\n${userInstruction}` }, 
            ];

            const step1Progress = refineLevel === 0 ? 30 : (refineLevel === 1 ? 20 : 15);
            updateProgress(step1Progress, "লেআউট অ্যানালাইসিস এবং টেক্সট এক্সট্রাকশন চলছে...");
            
            documentJson = await runGeminiConversion(extractionPromptParts, systemInstruction, updateProgress, step1Progress);
            onStepComplete(1, documentJson);
        }

        // --- STEP 2: First Refinement (Balanced & Precise) ---
        if (refineLevel >= 1 && currentStep <= 2) {
            currentExecutingStep = 2;
            const step2Progress = refineLevel === 1 ? 60 : 50;
            updateProgress(step2Progress, "ফাইলটি রিফাইন করা হচ্ছে (১ম ধাপ)...");

            const refinementPrompt = `
            You are a meticulous Quality Assurance AI specialized in document fidelity.
            Attached is the original document image and the JSON content extracted from it.
            
            Your Task:
            1. Compare the JSON content against the provided image pixel-by-pixel.
            2. **Completeness Check (CRITICAL):** Ensure absolutely NO text, paragraphs, or pages were skipped. If anything is missing from the JSON that is present in the image, ADD IT NOW.
            3. **Spelling Integrity:** STRICTLY PRESERVE original spellings found in the image, such as 'সাওম', 'হজ্ব', 'নিয়্যত'. Do not modernize or autocorrect them.
            4. **Arabic Accuracy:** Ensure no extra words are added to Arabic text. Verify brackets and ayah markers are exactly as in the image.
            5. **Header/Footer:** Ensure headers are clean, not repetitive, and correctly aligned. Remove any messy OCR artifacts.
            6. **Layout & Tables:** If ayahs or paragraphs look like a grid/table in the image, ensure the JSON uses 'table' type.
            7. **Math Equations (Unicode):** Verify that all mathematical equations are converted to proper Unicode characters (e.g., x², α + β = γ, √x). Do NOT use LaTeX or crude ASCII art (like x^2).
            8. **Error Correction:** Correct genuine printing errors (e.g., ink spots, faded text) based on context, but DO NOT change the intended spelling or religious terms.
            9. Return the CORRECTED JSON using the exactly same schema.
            
            Strict Rule: Do not hallucinate. Output exactly what is visible in the image.
            
            Current JSON for review:
            ${JSON.stringify({ document: documentJson })}
            `;

            const refinementParts = [
                imagePart,
                { text: refinementPrompt }
            ];

            documentJson = await runGeminiConversion(refinementParts, systemInstruction, updateProgress, step2Progress);
            onStepComplete(2, documentJson);
        }

        // --- STEP 3: Second Refinement (Precise Only) ---
        if (refineLevel === 2 && currentStep <= 3) {
            currentExecutingStep = 3;
            const step3Progress = 80;
            updateProgress(step3Progress, "চূড়ান্ত নির্ভুলতার জন্য রিফাইন করা হচ্ছে (২য় ধাপ)...");

            const secondRefinementPrompt = `
            You are a Senior Editor AI.
            Attached is the original document image and a refined JSON content.
            
            Your Task:
            1. Perform a final check.
            2. **Completeness:** Verify that 100% of the document's content is present. No skipping or summarizing is allowed.
            3. Focus on **Arabic Text**: Ensure brackets, punctuation, and ayah numbers are perfectly ordered and no content is added/removed.
            4. Focus on **Bengali Spelling**: Verify conjuncts and specific terms (e.g., 'হাদঈ') match the image exactly.
            5. **Math Check**: Ensure ALL equations are in clean Unicode format (e.g., use '×' instead of '*', '≈' instead of '~=', superscript numbers for powers).
            6. **Layout**: Confirm that table structures (e.g., side-by-side text) are preserved as 'table' blocks.
            7. **Headers**: Ensure headers are concise and clean.
            
            Current JSON for final review:
            ${JSON.stringify({ document: documentJson })}
            `;

            const secondRefinementParts = [
                imagePart,
                { text: secondRefinementPrompt }
            ];

            documentJson = await runGeminiConversion(secondRefinementParts, systemInstruction, updateProgress, step3Progress);
            onStepComplete(3, documentJson);
        }

        updateProgress(100, "প্রসেসিং সম্পন্ন হয়েছে।");

    } catch (err) {
        throw new StepError((err as Error).message, currentExecutingStep, documentJson);
    }
    
    return documentJson;
};
