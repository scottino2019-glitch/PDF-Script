export type ToolType =
  | 'select'
  | 'pen'
  | 'highlighter'
  | 'text'
  | 'eraser'
  | 'pan';

export type TextFontFamily = 'sans' | 'serif' | 'mono' | 'hand';

export type PageTemplate = 'blank' | 'lined' | 'grid';

/** Normalized point inside a page where x, y are in [0..1] relative to page width/height */
export interface StrokePoint {
  x: number;
  y: number;
  pressure: number;
}

export interface StrokeAnnotation {
  id: string;
  type: 'stroke';
  tool: 'pen' | 'highlighter';
  points: StrokePoint[];
  color: string;
  /** Width normalized relative to page width (e.g. 0.004 = ~2.4pt on A4) */
  width: number;
  opacity: number;
}

export interface TextAnnotation {
  id: string;
  type: 'text';
  /** Normalized top-left coordinates [0..1] */
  x: number;
  y: number;
  /** Normalized width [0..1] */
  width: number;
  text: string;
  color: string;
  /** Font size in PDF points (approx relative to standard 595pt A4 width) */
  fontSize: number;
  fontFamily: TextFontFamily;
  bold: boolean;
  italic: boolean;
  backgroundFill: boolean;
}

export interface SignatureAnnotation {
  id: string;
  type: 'signature';
  x: number;
  y: number;
  width: number;
  height: number;
  dataUrl: string;
}

export type Annotation =
  | StrokeAnnotation
  | TextAnnotation
  | SignatureAnnotation;

/** Map from 0-based page index to list of annotations */
export type PageAnnotations = Record<number, Annotation[]>;

export interface StoredDocument {
  id: string;
  name: string;
  pdfBytes: ArrayBuffer;
  pageCount: number;
  annotationCount: number;
  thumbnailDataUrl: string | null;
  annotations: PageAnnotations;
  createdAt: number;
  updatedAt: number;
}

export interface SavedSignature {
  id: string;
  dataUrl: string;
  aspectRatio: number;
  createdAt: number;
}

export interface InkSettings {
  penColor: string;
  penSize: number; // 1.5 - 12 px at A4 595pt reference width
  highlighterColor: string;
  highlighterSize: number; // 12 - 36 pt at A4 595pt reference width
  textColor: string;
  textSize: number; // 10 - 36 pt
  textFont: TextFontFamily;
  textBold: boolean;
  textItalic: boolean;
  textBackgroundFill: boolean;
  stylusOnly: boolean;
}

export const PEN_COLORS = [
  { label: 'Nero inchiostro', value: '#18181B' },
  { label: 'Blu cobalto', value: '#1D4ED8' },
  { label: 'Rosso cremisi', value: '#DC2626' },
  { label: 'Verde bosco', value: '#15803D' },
  { label: 'Viola prugna', value: '#7E22CE' },
  { label: 'Grafite', value: '#52525B' },
] as const;

export const HIGHLIGHTER_COLORS = [
  { label: 'Giallo sole', value: '#FACC15' },
  { label: 'Verde menta', value: '#4ADE80' },
  { label: 'Azzurro cielo', value: '#38BDF8' },
  { label: 'Rosa antico', value: '#F472B6' },
  { label: 'Arancio pesca', value: '#FB923C' },
] as const;

export const DEFAULT_INK_SETTINGS: InkSettings = {
  penColor: '#1D4ED8',
  penSize: 2.6,
  highlighterColor: '#FACC15',
  highlighterSize: 18,
  textColor: '#18181B',
  textSize: 14,
  textFont: 'sans',
  textBold: false,
  textItalic: false,
  textBackgroundFill: false,
  stylusOnly: false,
};

export const FONT_FAMILY_CSS: Record<TextFontFamily, string> = {
  sans: '"DM Sans", system-ui, -apple-system, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"JetBrains Mono", ui-monospace, monospace',
  hand: '"Caveat", cursive',
};

export const FONT_FAMILY_LABELS: Record<TextFontFamily, string> = {
  sans: 'Pulito',
  serif: 'Classico',
  mono: 'Macchina',
  hand: 'Corsivo',
};

export function countAnnotations(annotations: PageAnnotations): number {
  let total = 0;
  for (const list of Object.values(annotations)) {
    total += list.length;
  }
  return total;
}

export function makeId(prefix = 'ann'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
