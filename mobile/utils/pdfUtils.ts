import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import type { DocumentBlock } from './geminiOcr';

/**
 * Splits a given PDF byte array into multiple PDF byte arrays,
 * each containing up to `chunkSize` pages.
 */
export async function splitPdfIntoChunks(pdfBytes: Uint8Array, chunkSize: number): Promise<Uint8Array[]> {
  const originalPdf = await PDFDocument.load(pdfBytes);
  const totalPages = originalPdf.getPageCount();
  const chunks: Uint8Array[] = [];

  for (let i = 0; i < totalPages; i += chunkSize) {
    const end = Math.min(i + chunkSize, totalPages);
    const newPdf = await PDFDocument.create();
    
    // Copy pages from original
    const pageIndices = [];
    for (let p = i; p < end; p++) {
      pageIndices.push(p);
    }
    
    const copiedPages = await newPdf.copyPages(originalPdf, pageIndices);
    copiedPages.forEach((page: any) => newPdf.addPage(page));
    
    const chunkBytes = await newPdf.save();
    chunks.push(chunkBytes);
  }

  return chunks;
}
