import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bold,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  Feather,
  Hand,
  Highlighter,
  Italic,
  Loader2,
  Minus,
  MousePointer2,
  PanelLeft,
  PenTool,
  Plus,
  Redo2,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import {
  appendPageToPdf,
  exportAnnotatedPdf,
  loadPdfDocument,
  releasePdfDocument,
  renderThumbnail,
  triggerPdfDownload,
  type LoadedPDF,
} from '../lib/pdfEngine';
import {
  countAnnotations,
  FONT_FAMILY_LABELS,
  HIGHLIGHTER_COLORS,
  makeId,
  PEN_COLORS,
  type Annotation,
  type InkSettings,
  type PageAnnotations,
  type PageTemplate,
  type SavedSignature,
  type SignatureAnnotation,
  type StoredDocument,
  type TextAnnotation,
  type TextFontFamily,
  type ToolType,
} from '../types';
import { PDFPageCanvas } from './PDFPageCanvas';
import { SignatureModal } from './SignatureModal';

interface PDFEditorProps {
  document: StoredDocument;
  inkSettings: InkSettings;
  savedSignatures: SavedSignature[];
  onUpdateInkSettings: (next: InkSettings) => void;
  onSaveDocumentState: (doc: StoredDocument) => void;
  onSaveSignature: (sig: SavedSignature) => void;
  onDeleteSignature: (id: string) => void;
  onBackToLibrary: () => void;
}

export function PDFEditor({
  document: initialDoc,
  inkSettings,
  savedSignatures,
  onUpdateInkSettings,
  onSaveDocumentState,
  onSaveSignature,
  onDeleteSignature,
  onBackToLibrary,
}: PDFEditorProps) {
  const [docMeta, setDocMeta] = useState<StoredDocument>(initialDoc);
  const [pdfProxy, setPdfProxy] = useState<LoadedPDF | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});

  const [annotations, setAnnotations] = useState<PageAnnotations>(initialDoc.annotations ?? {});
  const [historyPast, setHistoryPast] = useState<PageAnnotations[]>([]);
  const [historyFuture, setHistoryFuture] = useState<PageAnnotations[]>([]);
  const annotationsRef = useRef<PageAnnotations>(annotations);
  const historyPastRef = useRef<PageAnnotations[]>(historyPast);
  const historyFutureRef = useRef<PageAnnotations[]>(historyFuture);
  annotationsRef.current = annotations;
  historyPastRef.current = historyPast;
  historyFutureRef.current = historyFuture;

  const [activeTool, setActiveTool] = useState<ToolType>('pan');
  const [showToolOptions, setShowToolOptions] = useState(false);
  const [showThumbnails, setShowThumbnails] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false,
  );
  const [showAddPageMenu, setShowAddPageMenu] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showSignatureModal, setShowSignatureModal] = useState(false);

  const [currentPage, setCurrentPage] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [baseWidth, setBaseWidth] = useState(() => {
    if (typeof window === 'undefined') return 900;
    return Math.max(320, Math.min(1120, window.innerWidth - 36));
  });
  const [selected, setSelected] = useState<{ id: string; pageIndex: number } | null>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [isEditingText, setIsEditingText] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);

  // Lift floating text controls right above the mobile virtual keyboard
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const offset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKeyboardOffset(offset > 80 ? offset : 0);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const saveTimerRef = useRef<number | null>(null);
  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  // Load PDF proxy whenever pdfBytes change (open or append page)
  useEffect(() => {
    let active = true;
    let loaded: LoadedPDF | null = null;
    setLoadError(null);

    loadPdfDocument(docMeta.pdfBytes)
      .then((proxy) => {
        if (!active) {
          void releasePdfDocument(proxy);
          return;
        }
        loaded = proxy;
        setPdfProxy(proxy);
      })
      .catch(() => {
        if (active) setLoadError('Impossibile aprire questo file PDF. Verifica che non sia protetto da password o danneggiato.');
      });

    return () => {
      active = false;
      if (loaded) void releasePdfDocument(loaded);
    };
  }, [docMeta.pdfBytes]);

  // Compute generous responsive base width via ResizeObserver so the PDF fills the workspace cleanly
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const updateWidth = () => {
      const pad = window.innerWidth < 640 ? 20 : 48;
      const available = container.clientWidth - pad;
      if (available <= 0) return;
      const clamped = Math.max(300, Math.min(1120, Math.floor(available)));
      setBaseWidth(clamped);
    };

    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(container);
    window.addEventListener('resize', updateWidth);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateWidth);
    };
  }, [showThumbnails, pdfProxy]);

  // Ctrl/Cmd + mouse wheel zoom
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.12 : -0.12;
        setZoom((z) => Math.max(0.5, Math.min(2.6, Number((z + delta).toFixed(2)))));
      }
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, []);

  // Lazily render sidebar thumbnails
  useEffect(() => {
    if (!pdfProxy || !showThumbnails) return;
    let cancelled = false;

    async function buildThumbs() {
      for (let i = 1; i <= pdfProxy!.numPages; i++) {
        if (cancelled) break;
        if (thumbnails[i - 1]) continue;
        try {
          const url = await renderThumbnail(pdfProxy!, i, 180);
          if (!cancelled) {
            setThumbnails((prev) => ({ ...prev, [i - 1]: url }));
          }
        } catch {
          // ignore
        }
      }
    }
    buildThumbs();
    return () => {
      cancelled = true;
    };
  }, [pdfProxy, showThumbnails, thumbnails]);

  // Auto-save changes to IndexedDB (debounced)
  useEffect(() => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      const updated: StoredDocument = {
        ...docMeta,
        annotations,
        annotationCount: countAnnotations(annotations),
        updatedAt: Date.now(),
      };
      onSaveDocumentState(updated);
    }, 350);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annotations, docMeta.name, docMeta.pdfBytes, docMeta.pageCount]);

  // Pure ref-backed commit helper for reliable undo/redo and rapid button clicks
  const commitAnnotations = useCallback(
    (updater: (prev: PageAnnotations) => PageAnnotations) => {
      const prev = annotationsRef.current;
      const next = updater(prev);
      if (next === prev) return;
      const nextPast = [...historyPastRef.current.slice(-39), prev];
      annotationsRef.current = next;
      historyPastRef.current = nextPast;
      historyFutureRef.current = [];
      setAnnotations(next);
      setHistoryPast(nextPast);
      setHistoryFuture([]);
    },
    [],
  );

  const handleUndo = useCallback(() => {
    const past = historyPastRef.current;
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const nextPast = past.slice(0, -1);
    const nextFuture = [annotationsRef.current, ...historyFutureRef.current.slice(0, 39)];
    annotationsRef.current = previous;
    historyPastRef.current = nextPast;
    historyFutureRef.current = nextFuture;
    setAnnotations(previous);
    setHistoryPast(nextPast);
    setHistoryFuture(nextFuture);
    setSelected(null);
  }, []);

  const handleRedo = useCallback(() => {
    const fut = historyFutureRef.current;
    if (fut.length === 0) return;
    const next = fut[0];
    const nextFuture = fut.slice(1);
    const nextPast = [...historyPastRef.current.slice(-39), annotationsRef.current];
    annotationsRef.current = next;
    historyPastRef.current = nextPast;
    historyFutureRef.current = nextFuture;
    setAnnotations(next);
    setHistoryPast(nextPast);
    setHistoryFuture(nextFuture);
    setSelected(null);
  }, []);

  const handleAddAnnotation = useCallback(
    (pageIndex: number, ann: Annotation) => {
      commitAnnotations((prev) => ({
        ...prev,
        [pageIndex]: [...(prev[pageIndex] ?? []), ann],
      }));
    },
    [commitAnnotations],
  );

  const handleUpdateAnnotation = useCallback(
    (pageIndex: number, id: string, patch: Partial<Annotation>, recordHistory = false) => {
      const updater = (prev: PageAnnotations): PageAnnotations => {
        const list = prev[pageIndex];
        if (!list) return prev;
        let changed = false;
        const nextList = list.map((a) => {
          if (a.id !== id) return a;
          changed = true;
          return { ...a, ...patch } as Annotation;
        });
        if (!changed) return prev;
        return {
          ...prev,
          [pageIndex]: nextList,
        };
      };
      if (recordHistory) {
        commitAnnotations(updater);
      } else {
        const next = updater(annotationsRef.current);
        annotationsRef.current = next;
        setAnnotations(next);
      }
    },
    [commitAnnotations],
  );

  const handleDeleteAnnotation = useCallback(
    (pageIndex: number, id: string) => {
      commitAnnotations((prev) => {
        const list = prev[pageIndex];
        if (!list) return prev;
        return {
          ...prev,
          [pageIndex]: list.filter((a) => a.id !== id),
        };
      });
      setSelected((cur) => (cur && cur.id === id ? null : cur));
    },
    [commitAnnotations],
  );

  const handleEraseStrokeIds = useCallback(
    (pageIndex: number, ids: string[]) => {
      const idSet = new Set(ids);
      commitAnnotations((prev) => {
        const list = prev[pageIndex];
        if (!list) return prev;
        return {
          ...prev,
          [pageIndex]: list.filter((a) => !idSet.has(a.id)),
        };
      });
    },
    [commitAnnotations],
  );

  const handleClearCurrentPage = () => {
    const pageList = annotations[currentPage];
    if (!pageList || pageList.length === 0) {
      setShowClearConfirm(false);
      return;
    }
    commitAnnotations((prev) => ({
      ...prev,
      [currentPage]: [],
    }));
    setSelected(null);
    setShowClearConfirm(false);
    showToast(`Pagina ${currentPage + 1} svuotata`);
  };

  const handleInsertSignature = (dataUrl: string, aspectRatio: number) => {
    const widthNorm = 0.28;
    const heightNorm = Math.min(0.24, widthNorm / Math.max(0.4, aspectRatio));
    const sig: SignatureAnnotation = {
      id: makeId('sig'),
      type: 'signature',
      x: 0.56,
      y: 0.72,
      width: widthNorm,
      height: heightNorm,
      dataUrl,
    };
    handleAddAnnotation(currentPage, sig);
    setActiveTool('select');
    setSelected({ id: sig.id, pageIndex: currentPage });
    showToast('Firma inserita: trascina per posizionarla');
  };

  const handleAppendPage = async (template: PageTemplate) => {
    setShowAddPageMenu(false);
    try {
      const newBytes = await appendPageToPdf(docMeta.pdfBytes, template);
      const nextCount = docMeta.pageCount + 1;
      const updatedDoc: StoredDocument = {
        ...docMeta,
        pdfBytes: newBytes,
        pageCount: nextCount,
        annotations,
        annotationCount: countAnnotations(annotations),
        updatedAt: Date.now(),
      };
      setDocMeta(updatedDoc);
      onSaveDocumentState(updatedDoc);
      showToast('Nuova pagina aggiunta');
      window.setTimeout(() => goToPage(nextCount - 1), 250);
    } catch {
      showToast('Errore durante l’aggiunta della pagina');
    }
  };

  const handleExport = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const outBytes = await exportAnnotatedPdf(docMeta.pdfBytes, annotations);
      triggerPdfDownload(outBytes, docMeta.name);
      showToast('PDF esportato con successo');
    } catch {
      showToast('Impossibile esportare il PDF');
    } finally {
      setIsExporting(false);
    }
  };

  const goToPage = (idx: number) => {
    const maxIdx = (pdfProxy?.numPages ?? docMeta.pageCount) - 1;
    const target = Math.max(0, Math.min(maxIdx, idx));
    setCurrentPage(target);
    const el = pageRefs.current[target];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'TEXTAREA' || target?.tagName === 'INPUT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !isTyping) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y' && !isTyping) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !isTyping) {
        e.preventDefault();
        handleDeleteAnnotation(selected.pageIndex, selected.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, handleDeleteAnnotation, selected]);

  const selectedTextAnn = useMemo<TextAnnotation | null>(() => {
    if (!selected) return null;
    const ann = (annotations[selected.pageIndex] ?? []).find((a) => a.id === selected.id);
    return ann && ann.type === 'text' ? ann : null;
  }, [selected, annotations]);

  const applyTextSetting = <K extends keyof TextAnnotation>(
    key: K,
    value: TextAnnotation[K],
    inkKey: keyof InkSettings,
  ) => {
    // When an existing text box is selected, update only that box so both
    // the visible size and stored value stay strictly locked together.
    if (selected) {
      const list = annotationsRef.current[selected.pageIndex] ?? [];
      const target = list.find((a) => a.id === selected.id && a.type === 'text');
      if (target) {
        handleUpdateAnnotation(selected.pageIndex, target.id, { [key]: value }, true);
        return;
      }
    }
    onUpdateInkSettings({ ...inkSettings, [inkKey]: value });
  };

  const adjustTextFontSize = (delta: number) => {
    if (selected) {
      const list = annotationsRef.current[selected.pageIndex] ?? [];
      const target = list.find((a) => a.id === selected.id && a.type === 'text');
      if (target && target.type === 'text') {
        const nextSize = Math.max(8, Math.min(48, target.fontSize + delta));
        handleUpdateAnnotation(selected.pageIndex, target.id, { fontSize: nextSize }, true);
        return;
      }
    }
    const nextSize = Math.max(8, Math.min(48, inkSettings.textSize + delta));
    onUpdateInkSettings({ ...inkSettings, textSize: nextSize });
  };

  const selectTool = (tool: ToolType) => {
    if (tool === 'text') {
      // Deselect any currently selected box so the next tap cleanly places a new text box
      setSelected(null);
      setActiveTool('text');
      setShowToolOptions(true);
      showToast('Tocca un punto sul foglio per inserire il testo');
      return;
    }
    if (tool === activeTool && (tool === 'pen' || tool === 'highlighter')) {
      setShowToolOptions((v) => !v);
    } else {
      setActiveTool(tool);
      setShowToolOptions(tool === 'pen' || tool === 'highlighter');
    }
  };

  const totalPages = pdfProxy?.numPages ?? docMeta.pageCount;
  const pageIndices = Array.from({ length: totalPages }, (_, i) => i);

  const toolItems: { id: ToolType; label: string; icon: React.ReactNode }[] = [
    { id: 'pan', label: 'Scorri', icon: <Hand className="w-4 h-4" /> },
    { id: 'select', label: 'Sposta', icon: <MousePointer2 className="w-4 h-4" /> },
    { id: 'pen', label: 'Penna', icon: <PenTool className="w-4 h-4" /> },
    { id: 'highlighter', label: 'Evidenzia', icon: <Highlighter className="w-4 h-4" /> },
    { id: 'text', label: 'Testo', icon: <Type className="w-4 h-4" /> },
    { id: 'eraser', label: 'Gomma', icon: <Eraser className="w-4 h-4" /> },
  ];

  const showOptionsBar =
    !!selectedTextAnn ||
    (showToolOptions &&
      (activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'text'));

  return (
    <div className="h-screen supports-[height:100dvh]:h-dvh w-full flex flex-col bg-[#E8ECF2] text-slate-900 overflow-hidden">
      {/* Compact Editor Top Header */}
      <header className="pt-safe min-h-[48px] md:min-h-[56px] shrink-0 bg-white border-b border-slate-200 px-2 sm:px-4 py-1.5 flex items-center justify-between gap-2 z-30">
        {/* Left: Prominent Back Button + Sidebar + Doc Name */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
          <button
            type="button"
            onClick={() => {
              const finalDoc: StoredDocument = {
                ...docMeta,
                annotations: annotationsRef.current,
                annotationCount: countAnnotations(annotationsRef.current),
                updatedAt: Date.now(),
              };
              void onSaveDocumentState(finalDoc);
              onBackToLibrary();
            }}
            className="h-9 px-2.5 sm:px-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 hover:bg-slate-100 active:bg-slate-200 transition-colors shrink-0 text-xs sm:text-sm font-medium whitespace-nowrap"
            title="Torna alla schermata principale"
            aria-label="Torna alla schermata principale"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Indietro</span>
          </button>

          <button
            type="button"
            onClick={() => setShowThumbnails((v) => !v)}
            className={`min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg transition-colors shrink-0 ${
              showThumbnails ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-100'
            }`}
            title="Miniature pagine"
            aria-label="Mostra o nascondi miniature pagine"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <input
            type="text"
            value={docMeta.name}
            onChange={(e) => setDocMeta((prev) => ({ ...prev, name: e.target.value }))}
            aria-label="Nome documento"
            className="hidden sm:block text-sm font-semibold text-slate-900 bg-transparent hover:bg-slate-50 focus:bg-white rounded-md px-2 py-1 truncate max-w-[160px] lg:max-w-[260px] border border-transparent focus:border-slate-300 outline-none"
          />
        </div>

        {/* Center (Desktop & Tablet): Page Stepper + Zoom */}
        <div className="hidden md:flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-0.5 text-xs font-mono tabular-nums text-slate-700">
            <button
              type="button"
              onClick={() => goToPage(currentPage - 1)}
              disabled={currentPage <= 0}
              className="min-h-[36px] min-w-[32px] inline-flex items-center justify-center rounded-md hover:bg-slate-100 disabled:opacity-35"
              aria-label="Pagina precedente"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-1 whitespace-nowrap">
              {currentPage + 1} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => goToPage(currentPage + 1)}
              disabled={currentPage >= totalPages - 1}
              className="min-h-[36px] min-w-[32px] inline-flex items-center justify-center rounded-md hover:bg-slate-100 disabled:opacity-35"
              aria-label="Pagina successiva"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-0.5 border-l border-slate-200 pl-3 text-xs font-mono tabular-nums text-slate-700">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
              className="min-h-[36px] min-w-[32px] inline-flex items-center justify-center rounded-md hover:bg-slate-100"
              aria-label="Riduci zoom"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="min-w-[46px] text-center hover:bg-slate-100 rounded-md py-1"
              title="Adatta alla larghezza"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}
              className="min-h-[36px] min-w-[32px] inline-flex items-center justify-center rounded-md hover:bg-slate-100"
              aria-label="Aumenta zoom"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Right: Undo/Redo + Clear + Export */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyPast.length === 0}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 disabled:opacity-30 transition-colors"
            title="Annulla (Ctrl+Z)"
            aria-label="Annulla"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={historyFuture.length === 0}
            className="hidden sm:inline-flex min-h-[38px] min-w-[36px] items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 disabled:opacity-30 transition-colors"
            title="Ripeti (Ctrl+Shift+Z)"
            aria-label="Ripeti"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowClearConfirm((v) => !v)}
              disabled={!(annotations[currentPage]?.length > 0)}
              className="hidden sm:inline-flex min-h-[38px] min-w-[36px] items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 disabled:opacity-30 transition-colors"
              title="Svuota pagina corrente"
              aria-label="Svuota pagina corrente"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            {showClearConfirm && (
              <div className="absolute right-0 top-12 w-56 rounded-xl bg-white border border-slate-200 shadow-xl p-3 z-50">
                <p className="text-xs font-medium text-slate-800">
                  Rimuovere tutte le note da pagina {currentPage + 1}?
                </p>
                <div className="mt-2.5 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowClearConfirm(false)}
                    className="px-2.5 py-1.5 text-xs rounded-md text-slate-600 hover:bg-slate-100"
                  >
                    Annulla
                  </button>
                  <button
                    type="button"
                    onClick={handleClearCurrentPage}
                    className="px-2.5 py-1.5 text-xs rounded-md bg-red-600 text-white hover:bg-red-700 font-medium"
                  >
                    Svuota
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleExport}
            disabled={isExporting || !pdfProxy}
            className="ml-1 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 sm:px-4 rounded-lg bg-blue-700 text-white text-xs sm:text-sm font-medium hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {isExporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span className="hidden sm:inline">Esporta PDF</span>
            <span className="sm:hidden">Esporta</span>
          </button>
        </div>
      </header>

      {/* Mobile-only compact Page Stepper + Zoom sub-bar */}
      <div className="md:hidden h-9 shrink-0 bg-slate-50 border-b border-slate-200 px-3 flex items-center justify-between text-xs font-mono tabular-nums text-slate-700 z-20">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => goToPage(currentPage - 1)}
            disabled={currentPage <= 0}
            className="h-7 w-8 inline-flex items-center justify-center rounded-md hover:bg-slate-200/70 disabled:opacity-35"
            aria-label="Pagina precedente"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-1.5 whitespace-nowrap">
            {currentPage + 1} / {totalPages}
          </span>
          <button
            type="button"
            onClick={() => goToPage(currentPage + 1)}
            disabled={currentPage >= totalPages - 1}
            className="h-7 w-8 inline-flex items-center justify-center rounded-md hover:bg-slate-200/70 disabled:opacity-35"
            aria-label="Pagina successiva"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
            className="h-7 w-8 inline-flex items-center justify-center rounded-md hover:bg-slate-200/70"
            aria-label="Riduci zoom"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="min-w-[44px] h-7 text-center hover:bg-slate-200/70 rounded-md"
            title="Adatta alla larghezza"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.15).toFixed(2))))}
            className="h-7 w-8 inline-flex items-center justify-center rounded-md hover:bg-slate-200/70"
            aria-label="Aumenta zoom"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Workspace */}
      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        {/* Thumbnails Sidebar */}
        {showThumbnails && (
          <aside className="w-44 shrink-0 bg-white border-r border-slate-200 flex flex-col z-20 absolute inset-y-0 left-0 lg:static shadow-xl lg:shadow-none">
            <div className="flex items-center justify-between px-3 py-2.5 border-b border-slate-100">
              <span className="text-xs font-semibold text-slate-700">Pagine</span>
              <button
                type="button"
                onClick={() => setShowThumbnails(false)}
                className="lg:hidden p-1 rounded-md text-slate-500 hover:bg-slate-100"
                aria-label="Chiudi miniature"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {pageIndices.map((idx) => {
                const count = annotations[idx]?.length ?? 0;
                const active = idx === currentPage;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      goToPage(idx);
                      if (window.innerWidth < 1024) setShowThumbnails(false);
                    }}
                    className={`w-full text-left rounded-lg p-1.5 transition-colors border ${
                      active
                        ? 'border-blue-600 bg-blue-50/50'
                        : 'border-transparent hover:bg-slate-50'
                    }`}
                  >
                    <div className="aspect-[3/4] w-full rounded bg-white border border-slate-200 overflow-hidden flex items-center justify-center">
                      {thumbnails[idx] ? (
                        <img
                          src={thumbnails[idx]}
                          alt={`Pagina ${idx + 1}`}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <span className="text-xs font-mono text-slate-400">{idx + 1}</span>
                      )}
                    </div>
                    <div className="mt-1.5 px-0.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                      <span className={active ? 'font-semibold text-blue-700' : ''}>
                        {idx + 1}
                      </span>
                      {count > 0 && <span>{count} {count === 1 ? 'nota' : 'note'}</span>}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Append New Page Button */}
            <div className="relative p-2.5 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowAddPageMenu((v) => !v)}
                className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Aggiungi pagina
              </button>
              {showAddPageMenu && (
                <div className="absolute left-2.5 right-2.5 bottom-14 rounded-xl bg-white border border-slate-200 shadow-lg p-1.5 z-40">
                  {(
                    [
                      ['blank', 'Foglio bianco'],
                      ['lined', 'Foglio a righe'],
                      ['grid', 'Foglio a quadretti'],
                    ] as [PageTemplate, string][]
                  ).map(([tpl, label]) => (
                    <button
                      key={tpl}
                      type="button"
                      onClick={() => handleAppendPage(tpl)}
                      className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Scrollable PDF Canvas Desk */}
        <div
          ref={scrollContainerRef}
          onPointerDown={(e) => {
            // Enable natural click-and-drag panning with mouse when 'pan' tool is active
            if (activeTool !== 'pan' || e.pointerType !== 'mouse' || e.button !== 0) return;
            const target = e.target as HTMLElement;
            if (target.closest('[data-annotation-ui="true"]')) return;
            const el = scrollContainerRef.current;
            if (!el) return;
            panStateRef.current = {
              active: true,
              startX: e.clientX,
              startY: e.clientY,
              scrollLeft: el.scrollLeft,
              scrollTop: el.scrollTop,
            };
          }}
          onPointerMove={(e) => {
            const p = panStateRef.current;
            if (!p || !p.active || !scrollContainerRef.current) return;
            scrollContainerRef.current.scrollLeft = p.scrollLeft - (e.clientX - p.startX);
            scrollContainerRef.current.scrollTop = p.scrollTop - (e.clientY - p.startY);
          }}
          onPointerUp={() => {
            if (panStateRef.current) panStateRef.current.active = false;
          }}
          onPointerCancel={() => {
            if (panStateRef.current) panStateRef.current.active = false;
          }}
          className={`flex-1 overflow-auto px-2 sm:px-6 pt-4 sm:pt-6 pb-36 ${
            activeTool === 'pan' ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
        >
          {loadError ? (
            <div className="max-w-md mx-auto mt-16 rounded-2xl bg-white border border-slate-200 p-6 text-center">
              <p className="text-sm font-semibold text-slate-900">Errore di lettura</p>
              <p className="mt-2 text-sm text-slate-600">{loadError}</p>
              <button
                type="button"
                onClick={onBackToLibrary}
                className="mt-5 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
              >
                Torna ai documenti
              </button>
            </div>
          ) : !pdfProxy ? (
            <div className="flex flex-col items-center justify-center py-24 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-blue-700 mb-3" />
              <p className="text-sm">Caricamento documento…</p>
            </div>
          ) : (
            <div className="space-y-6 flex flex-col items-center">
              {pageIndices.map((idx) => (
                <div
                  key={`${docMeta.pageCount}_${idx}`}
                  ref={(el) => {
                    pageRefs.current[idx] = el;
                  }}
                  className="scroll-mt-4"
                >
                  <PDFPageCanvas
                    pdf={pdfProxy}
                    pageIndex={idx}
                    zoom={zoom}
                    baseWidth={baseWidth}
                    activeTool={activeTool}
                    inkSettings={inkSettings}
                    annotations={annotations[idx] ?? []}
                    selectedId={selected?.pageIndex === idx ? selected.id : null}
                    onSelectAnnotation={(id, pIdx) =>
                      setSelected(id ? { id, pageIndex: pIdx } : null)
                    }
                    onAddAnnotation={handleAddAnnotation}
                    onUpdateAnnotation={handleUpdateAnnotation}
                    onDeleteAnnotation={handleDeleteAnnotation}
                    onEraseStrokeIds={handleEraseStrokeIds}
                    onBecomeVisible={setCurrentPage}
                    onTextCreated={() => {
                      // Switch right back to Sposta so tapping the page never spawns extra boxes
                      setActiveTool('select');
                      setShowToolOptions(false);
                    }}
                    onEditingTextChange={setIsEditingText}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Floating Bottom Tool Dock + Contextual Style Popover (lifted above mobile keyboard) */}
        <div
          style={{ bottom: keyboardOffset }}
          className="pointer-events-none fixed left-0 right-0 z-30 flex flex-col items-center px-2 pb-safe transition-[bottom] duration-150"
        >
          {showOptionsBar && (
            <div
              onMouseDown={(e) => {
                // Keep focus on the active textarea when adjusting font size/style buttons
                if ((e.target as HTMLElement).tagName !== 'INPUT') {
                  e.preventDefault();
                }
              }}
              className="pointer-events-auto mb-2 max-w-full overflow-x-auto rounded-xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-lg px-3 py-2 flex items-center gap-3"
            >
              {/* Pen options */}
              {activeTool === 'pen' && !selectedTextAnn && (
                <>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {PEN_COLORS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() =>
                          onUpdateInkSettings({ ...inkSettings, penColor: c.value })
                        }
                        aria-label={c.label}
                        title={c.label}
                        className={`w-6 h-6 rounded-full border transition-transform ${
                          inkSettings.penColor === c.value
                            ? 'scale-110 ring-2 ring-blue-600 ring-offset-1 border-white'
                            : 'border-slate-300'
                        }`}
                        style={{ backgroundColor: c.value }}
                      />
                    ))}
                  </div>
                  <div className="h-5 w-px bg-slate-200 shrink-0" />
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-slate-500">Tratto</span>
                    <input
                      type="range"
                      min={1.4}
                      max={10}
                      step={0.4}
                      value={inkSettings.penSize}
                      onChange={(e) =>
                        onUpdateInkSettings({
                          ...inkSettings,
                          penSize: Number(e.target.value),
                        })
                      }
                      className="w-20 accent-blue-700"
                      aria-label="Spessore penna"
                    />
                    <span className="text-[11px] font-mono tabular-nums text-slate-600 w-7">
                      {inkSettings.penSize.toFixed(1)}
                    </span>
                  </div>
                  <div className="h-5 w-px bg-slate-200 shrink-0" />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateInkSettings({
                        ...inkSettings,
                        stylusOnly: !inkSettings.stylusOnly,
                      })
                    }
                    className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
                      inkSettings.stylusOnly
                        ? 'bg-blue-50 border-blue-600 text-blue-800'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                    title="Ignora il tocco del palmo quando usi un pennino"
                  >
                    Solo pennino
                  </button>
                </>
              )}

              {/* Highlighter options */}
              {activeTool === 'highlighter' && !selectedTextAnn && (
                <>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {HIGHLIGHTER_COLORS.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() =>
                          onUpdateInkSettings({ ...inkSettings, highlighterColor: c.value })
                        }
                        aria-label={c.label}
                        title={c.label}
                        className={`w-6 h-6 rounded-full border transition-transform ${
                          inkSettings.highlighterColor === c.value
                            ? 'scale-110 ring-2 ring-blue-600 ring-offset-1 border-white'
                            : 'border-slate-300'
                        }`}
                        style={{ backgroundColor: c.value }}
                      />
                    ))}
                  </div>
                  <div className="h-5 w-px bg-slate-200 shrink-0" />
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-slate-500">Punta</span>
                    <input
                      type="range"
                      min={10}
                      max={34}
                      step={2}
                      value={inkSettings.highlighterSize}
                      onChange={(e) =>
                        onUpdateInkSettings({
                          ...inkSettings,
                          highlighterSize: Number(e.target.value),
                        })
                      }
                      className="w-20 accent-blue-700"
                      aria-label="Larghezza evidenziatore"
                    />
                  </div>
                </>
              )}

              {/* Text options */}
              {(activeTool === 'text' || selectedTextAnn) && (
                <>
                  <div className="flex items-center gap-1 shrink-0">
                    {(Object.keys(FONT_FAMILY_LABELS) as TextFontFamily[]).map((f) => {
                      const activeFont = selectedTextAnn?.fontFamily ?? inkSettings.textFont;
                      return (
                        <button
                          key={f}
                          type="button"
                          onClick={() => applyTextSetting('fontFamily', f, 'textFont')}
                          className={`px-2 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                            activeFont === f
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {FONT_FAMILY_LABELS[f]}
                        </button>
                      );
                    })}
                  </div>
                  <div className="h-5 w-px bg-slate-200 shrink-0" />
                  <div className="flex items-center gap-1 shrink-0 font-mono tabular-nums text-xs">
                    <button
                      type="button"
                      onClick={() => adjustTextFontSize(-2)}
                      className="w-7 h-7 rounded-md hover:bg-slate-100 inline-flex items-center justify-center"
                      aria-label="Riduci carattere"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-6 text-center">
                      {selectedTextAnn?.fontSize ?? inkSettings.textSize}
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustTextFontSize(2)}
                      className="w-7 h-7 rounded-md hover:bg-slate-100 inline-flex items-center justify-center"
                      aria-label="Ingrandisci carattere"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="h-5 w-px bg-slate-200 shrink-0" />
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const cur = selectedTextAnn?.bold ?? inkSettings.textBold;
                        applyTextSetting('bold', !cur, 'textBold');
                      }}
                      className={`w-7 h-7 rounded-md inline-flex items-center justify-center ${
                        (selectedTextAnn?.bold ?? inkSettings.textBold)
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                      aria-label="Grassetto"
                    >
                      <Bold className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const cur = selectedTextAnn?.italic ?? inkSettings.textItalic;
                        applyTextSetting('italic', !cur, 'textItalic');
                      }}
                      className={`w-7 h-7 rounded-md inline-flex items-center justify-center ${
                        (selectedTextAnn?.italic ?? inkSettings.textItalic)
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                      aria-label="Corsivo"
                    >
                      <Italic className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const cur =
                          selectedTextAnn?.backgroundFill ?? inkSettings.textBackgroundFill;
                        applyTextSetting('backgroundFill', !cur, 'textBackgroundFill');
                      }}
                      className={`px-2 h-7 rounded-md text-[11px] font-medium whitespace-nowrap border ${
                        (selectedTextAnn?.backgroundFill ?? inkSettings.textBackgroundFill)
                          ? 'border-blue-600 bg-blue-50 text-blue-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                      title="Aggiunge sfondo bianco per coprire campi prestampati"
                    >
                      Sfondo bianco
                    </button>
                  </div>
                  <div className="h-5 w-px bg-slate-200 shrink-0" />
                  <div className="flex items-center gap-1.5 shrink-0">
                    {PEN_COLORS.slice(0, 4).map((c) => {
                      const activeCol = selectedTextAnn?.color ?? inkSettings.textColor;
                      return (
                        <button
                          key={c.value}
                          type="button"
                          onClick={() => applyTextSetting('color', c.value, 'textColor')}
                          aria-label={c.label}
                          className={`w-5 h-5 rounded-full border ${
                            activeCol === c.value
                              ? 'ring-2 ring-blue-600 ring-offset-1 border-white'
                              : 'border-slate-300'
                          }`}
                          style={{ backgroundColor: c.value }}
                        />
                      );
                    })}
                  </div>
                  {isEditingText && (
                    <>
                      <div className="h-5 w-px bg-slate-200 shrink-0" />
                      <button
                        type="button"
                        onClick={() => {
                          const active = document.activeElement as HTMLElement | null;
                          active?.blur();
                        }}
                        className="px-2.5 h-7 rounded-md bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 hover:bg-blue-800"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Fatto
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          {/* Primary Tool Dock (compactly hidden while virtual keyboard is open so text controls stay visible) */}
          {keyboardOffset === 0 && (
          <div className="pointer-events-auto w-full sm:w-auto grid grid-cols-7 sm:flex sm:items-center gap-0.5 sm:gap-1 p-1 sm:p-1.5 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-[0_8px_28px_rgba(15,23,42,0.14)]">
            {toolItems.map((item) => {
              const active = activeTool === item.id;
              const mobileLabel = item.id === 'highlighter' ? 'Evid.' : item.label;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTool(item.id)}
                  className={`min-h-[48px] sm:min-h-[44px] px-0.5 sm:px-3.5 rounded-xl flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 transition-colors whitespace-nowrap min-w-0 ${
                    active
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                  aria-pressed={active}
                  title={item.label}
                >
                  {item.icon}
                  <span className="sm:hidden text-[10px] font-medium leading-none tracking-tight">
                    {mobileLabel}
                  </span>
                  <span className="hidden sm:inline text-xs font-medium">
                    {item.label}
                  </span>
                </button>
              );
            })}

            <div className="hidden sm:block h-6 w-px bg-slate-200 mx-0.5 shrink-0" />

            <button
              type="button"
              onClick={() => setShowSignatureModal(true)}
              className="min-h-[48px] sm:min-h-[44px] px-0.5 sm:px-3.5 rounded-xl flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap min-w-0"
              title="Inserisci firma"
            >
              <Feather className="w-4 h-4 shrink-0" />
              <span className="text-[10px] sm:text-xs font-medium leading-none tracking-tight sm:tracking-normal">
                Firma
              </span>
            </button>
          </div>
          )}
        </div>
      </div>

      {/* Transient Feedback Toast */}
      {toast && (
        <div
          role="status"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-2 rounded-xl bg-slate-900 text-white px-4 py-2 text-xs font-medium shadow-lg"
        >
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      <SignatureModal
        open={showSignatureModal}
        savedSignatures={savedSignatures}
        onClose={() => setShowSignatureModal(false)}
        onSelectSignature={handleInsertSignature}
        onSaveSignature={onSaveSignature}
        onDeleteSignature={onDeleteSignature}
      />
    </div>
  );
}
