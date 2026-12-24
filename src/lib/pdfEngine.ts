import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import {
  FONT_FAMILY_CSS,
  type Annotation,
  type PageAnnotations,
  type PageTemplate,
  type TextAnnotation,
} from '../types';
import { drawStrokeOnCanvas } from './stroke';

// Local bundled worker so PDF rendering works 100% offline inside the PWA
pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export type LoadedPDF = pdfjsLib.PDFDocumentProxy;

/** Safely clone an ArrayBuffer so pdf.js worker transfer never detaches caller's buffer */
export function cloneBuffer(buf: ArrayBuffer): ArrayBuffer {
  return buf.slice(0);
}

export async function loadPdfDocument(pdfBytes: ArrayBuffer): Promise<LoadedPDF> {
  const data = new Uint8Array(cloneBuffer(pdfBytes));
  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
  });
  return loadingTask.promise;
}

export async function releasePdfDocument(pdf: LoadedPDF | null): Promise<void> {
  if (!pdf) return;
  try {
    await pdf.cleanup();
  } catch {
    // ignore cleanup error
  }
}

export async function renderThumbnail(pdf: LoadedPDF, pageNumber = 1, maxWidth = 260): Promise<string> {
  const page = await pdf.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = maxWidth / baseViewport.width;
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  return canvas.toDataURL('image/jpeg', 0.8);
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;

function drawTemplateOnPage(page: ReturnType<PDFDocument['addPage']>, template: PageTemplate) {
  const { width, height } = page.getSize();
  page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 1, 1) });

  if (template === 'lined') {
    const lineColor = rgb(0.84, 0.87, 0.91);
    const marginColor = rgb(0.95, 0.72, 0.72);
    const step = 28;
    for (let y = 56; y < height - 64; y += step) {
      page.drawLine({
        start: { x: 42, y },
        end: { x: width - 42, y },
        thickness: 0.7,
        color: lineColor,
      });
    }
    page.drawLine({
      start: { x: 64, y: 40 },
      end: { x: 64, y: height - 40 },
      thickness: 0.75,
      color: marginColor,
    });
  } else if (template === 'grid') {
    const gridColor = rgb(0.86, 0.89, 0.93);
    const step = 22;
    for (let x = 32; x <= width - 32; x += step) {
      page.drawLine({
        start: { x, y: 32 },
        end: { x, y: height - 32 },
        thickness: 0.5,
        color: gridColor,
      });
    }
    for (let y = 32; y <= height - 32; y += step) {
      page.drawLine({
        start: { x: 32, y },
        end: { x: width - 32, y },
        thickness: 0.5,
        color: gridColor,
      });
    }
  }
}

export async function createBlankPdf(template: PageTemplate = 'blank'): Promise<ArrayBuffer> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
  drawTemplateOnPage(page, template);
  const bytes = await pdfDoc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function appendPageToPdf(
  pdfBytes: ArrayBuffer,
  template: PageTemplate = 'blank',
): Promise<ArrayBuffer> {
  const pdfDoc = await PDFDocument.load(cloneBuffer(pdfBytes));
  const lastPage = pdfDoc.getPage(pdfDoc.getPageCount() - 1);
  const { width, height } = lastPage.getSize();
  const page = pdfDoc.addPage([width, height]);
  drawTemplateOnPage(page, template);
  const bytes = await pdfDoc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** Generate a clean Italian example PDF (notes + mini form) entirely client-side */
export async function createSamplePdf(): Promise<ArrayBuffer> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Page 1: Modulo e note di progetto
  const p1 = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
  const ink = rgb(0.09, 0.1, 0.12);
  const muted = rgb(0.4, 0.45, 0.52);
  const lineCol = rgb(0.82, 0.85, 0.9);
  const accent = rgb(0.11, 0.31, 0.85);

  p1.drawText('Tratto Studio — Scheda di Lavoro', {
    x: 52,
    y: A4_HEIGHT - 76,
    size: 20,
    font: fontBold,
    color: ink,
  });
  p1.drawText('Documento dimostrativo pronto da compilare con tastiera o a mano libera.', {
    x: 52,
    y: A4_HEIGHT - 100,
    size: 11,
    font: fontRegular,
    color: muted,
  });
  p1.drawLine({
    start: { x: 52, y: A4_HEIGHT - 118 },
    end: { x: A4_WIDTH - 52, y: A4_HEIGHT - 118 },
    thickness: 1.2,
    color: accent,
  });

  // Form fields
  const fields = [
    { label: 'Nome e Cognome', y: A4_HEIGHT - 168, w: 300 },
    { label: 'Data', y: A4_HEIGHT - 168, x: 380, w: 163 },
    { label: 'Oggetto / Progetto', y: A4_HEIGHT - 232, w: 491 },
    { label: 'Referente / Email', y: A4_HEIGHT - 296, w: 491 },
  ];

  for (const f of fields) {
    const x = f.x ?? 52;
    p1.drawText(f.label, {
      x,
      y: f.y + 18,
      size: 9.5,
      font: fontBold,
      color: muted,
    });
    p1.drawRectangle({
      x,
      y: f.y - 16,
      width: f.w,
      height: 28,
      borderColor: lineCol,
      borderWidth: 1,
      color: rgb(0.985, 0.988, 0.994),
    });
  }

  // Notes area
  p1.drawText('Appunti e schizzi a mano libera', {
    x: 52,
    y: A4_HEIGHT - 360,
    size: 11,
    font: fontBold,
    color: ink,
  });

  for (let y = A4_HEIGHT - 392; y >= 190; y -= 28) {
    p1.drawLine({
      start: { x: 52, y },
      end: { x: A4_WIDTH - 52, y },
      thickness: 0.65,
      color: rgb(0.86, 0.89, 0.93),
    });
  }

  // Signature area
  p1.drawText('Firma', {
    x: 340,
    y: 132,
    size: 9.5,
    font: fontBold,
    color: muted,
  });
  p1.drawLine({
    start: { x: 340, y: 78 },
    end: { x: A4_WIDTH - 52, y: 78 },
    thickness: 1,
    color: rgb(0.55, 0.6, 0.68),
  });

  // Page 2: Foglio a quadretti
  const p2 = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
  drawTemplateOnPage(p2, 'grid');
  p2.drawText('Pagina 2 — Foglio a quadretti per schemi e appunti', {
    x: 42,
    y: A4_HEIGHT - 56,
    size: 10.5,
    font: fontBold,
    color: muted,
  });

  const bytes = await pdfDoc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** Word-wrap helper for rendering text annotations identically on Canvas export */
function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (para === '') {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth || !current) {
        current = test;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawTextOnCanvas(
  ctx: CanvasRenderingContext2D,
  ann: TextAnnotation,
  pageWidth: number,
  pageHeight: number,
): void {
  if (!ann.text.trim()) return;

  // pageWidth already includes the export DPR multiplier (e.g. pdfWidth * 3),
  // so unit = pageWidth / A4_WIDTH scales A4 points directly to canvas pixels once.
  const unit = pageWidth / A4_WIDTH;
  const fontSizePx = ann.fontSize * unit;
  const lineHeight = fontSizePx * 1.32;
  const padX = 6 * unit;
  const padY = 4 * unit;
  const x = ann.x * pageWidth;
  const y = ann.y * pageHeight;
  const boxWidth = ann.width * pageWidth;
  const maxWidth = Math.max(24 * unit, boxWidth - padX * 2);

  const fontStyle = `${ann.italic ? 'italic ' : ''}${ann.bold ? '700 ' : '400 '}${fontSizePx}px ${FONT_FAMILY_CSS[ann.fontFamily]}`;

  ctx.save();
  ctx.font = fontStyle;
  ctx.textBaseline = 'middle';

  const lines = wrapTextLines(ctx, ann.text, maxWidth);
  const totalHeight = lines.length * lineHeight + padY * 2;

  if (ann.backgroundFill) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fillRect(x, y, boxWidth, totalHeight);
  }

  ctx.fillStyle = ann.color;
  lines.forEach((line, idx) => {
    ctx.fillText(line, x + padX, y + padY + idx * lineHeight + lineHeight * 0.5);
  });
  ctx.restore();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function renderAnnotationsToPng(
  annotations: Annotation[],
  pdfWidth: number,
  pdfHeight: number,
  dpr = 3,
): Promise<Uint8Array | null> {
  if (!annotations.length) return null;

  // Ensure web fonts (Caveat / DM Sans / JetBrains Mono) are ready before drawing text
  try {
    await document.fonts.ready;
  } catch {
    // ignore
  }

  const width = Math.round(pdfWidth * dpr);
  const height = Math.round(pdfHeight * dpr);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // First draw highlighters underneath strokes/text so they look authentic
  for (const ann of annotations) {
    if (ann.type === 'stroke' && ann.tool === 'highlighter') {
      drawStrokeOnCanvas(ctx, ann, width, height);
    }
  }
  for (const ann of annotations) {
    if (ann.type === 'stroke' && ann.tool === 'pen') {
      drawStrokeOnCanvas(ctx, ann, width, height);
    }
  }
  for (const ann of annotations) {
    if (ann.type === 'signature') {
      try {
        const img = await loadImage(ann.dataUrl);
        ctx.drawImage(
          img,
          ann.x * width,
          ann.y * height,
          ann.width * width,
          ann.height * height,
        );
      } catch {
        // skip broken signature
      }
    } else if (ann.type === 'text') {
      drawTextOnCanvas(ctx, ann, width, height);
    }
  }

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png'),
  );
  if (!blob) return null;
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

/** Bake all annotations into a crisp downloadable PDF preserving original pages */
export async function exportAnnotatedPdf(
  originalBytes: ArrayBuffer,
  annotations: PageAnnotations,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(cloneBuffer(originalBytes));
  const pages = pdfDoc.getPages();

  for (let i = 0; i < pages.length; i++) {
    const pageAnns = annotations[i];
    if (!pageAnns || pageAnns.length === 0) continue;

    const page = pages[i];
    const { width, height } = page.getSize();
    const pngBytes = await renderAnnotationsToPng(pageAnns, width, height, 3);
    if (!pngBytes) continue;

    const image = await pdfDoc.embedPng(pngBytes);
    page.drawImage(image, {
      x: 0,
      y: 0,
      width,
      height,
    });
  }

  return pdfDoc.save();
}

export function triggerPdfDownload(bytes: Uint8Array, fileName: string): void {
  const cleanName = fileName.toLowerCase().endsWith('.pdf')
    ? fileName.slice(0, -4)
    : fileName;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${cleanName}-annotato.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
