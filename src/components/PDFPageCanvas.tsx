import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Move, Pencil, Trash2 } from 'lucide-react';
import type { LoadedPDF } from '../lib/pdfEngine';
import { drawStrokeOnCanvas, isPointNearStroke } from '../lib/stroke';
import {
  FONT_FAMILY_CSS,
  makeId,
  type Annotation,
  type InkSettings,
  type SignatureAnnotation,
  type StrokeAnnotation,
  type StrokePoint,
  type TextAnnotation,
  type ToolType,
} from '../types';

const A4_WIDTH_PT = 595.28;

interface PDFPageCanvasProps {
  pdf: LoadedPDF;
  pageIndex: number;
  zoom: number;
  baseWidth: number;
  activeTool: ToolType;
  inkSettings: InkSettings;
  annotations: Annotation[];
  selectedId: string | null;
  onSelectAnnotation: (id: string | null, pageIndex: number) => void;
  onAddAnnotation: (pageIndex: number, ann: Annotation) => void;
  onUpdateAnnotation: (pageIndex: number, id: string, patch: Partial<Annotation>, recordHistory?: boolean) => void;
  onDeleteAnnotation: (pageIndex: number, id: string) => void;
  onEraseStrokeIds: (pageIndex: number, ids: string[]) => void;
  onBecomeVisible?: (pageIndex: number) => void;
  onTextCreated?: (pageIndex: number, id: string) => void;
  onEditingTextChange?: (isEditing: boolean) => void;
}

export function PDFPageCanvas({
  pdf,
  pageIndex,
  zoom,
  baseWidth,
  activeTool,
  inkSettings,
  annotations,
  selectedId,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onEraseStrokeIds,
  onBecomeVisible,
  onTextCreated,
  onEditingTextChange,
}: PDFPageCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);

  const [aspectRatio, setAspectRatio] = useState(A4_WIDTH_PT / 841.89);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const activeTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const liveStrokeRef = useRef<StrokeAnnotation | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const erasedDuringDragRef = useRef<Set<string>>(new Set());
  const isDrawingRef = useRef(false);
  const isErasingRef = useRef(false);
  const didDragMoveRef = useRef(false);
  const [isDraggingBox, setIsDraggingBox] = useState(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const dragStateRef = useRef<{
    id: string;
    mode: 'move' | 'resize-w' | 'resize-sig';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    lastX: number;
    lastY: number;
    lastW: number;
    lastH: number;
  } | null>(null);

  const strokeCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      strokeCleanupRef.current?.();
    };
  }, []);

  const displayWidth = Math.max(240, Math.round(baseWidth * zoom));
  const displayHeight = Math.round(displayWidth / aspectRatio);

  // Track page visibility for page stepper indicator
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !onBecomeVisible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.45) {
            onBecomeVisible(pageIndex);
          }
        }
      },
      { threshold: [0.45] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageIndex, onBecomeVisible]);

  // Render underlying PDF page to crisp DPR canvas
  useEffect(() => {
    let cancelled = false;

    async function renderPage() {
      const page = await pdf.getPage(pageIndex + 1);
      if (cancelled) return;

      const naturalVp = page.getViewport({ scale: 1 });
      const ratio = naturalVp.width / naturalVp.height;
      setAspectRatio((prev) => (Math.abs(prev - ratio) > 0.002 ? ratio : prev));

      const canvas = pdfCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const scale = (displayWidth / naturalVp.width) * dpr;
      const viewport = page.getViewport({ scale });

      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }

      const task = page.render({
        canvas,
        canvasContext: ctx,
        viewport,
      });
      renderTaskRef.current = task;

      try {
        await task.promise;
      } catch (err) {
        const msg = err instanceof Error ? err.name : '';
        if (msg !== 'RenderingCancelledException') {
          // silently ignore cancellation errors
        }
      }
    }

    renderPage();
    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdf, pageIndex, displayWidth]);

  // Render committed ink strokes & highlighters onto crisp overlay canvas
  useLayoutEffect(() => {
    const canvas = inkCanvasRef.current;
    const liveCanvas = liveCanvasRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.floor(displayWidth * dpr);
    const h = Math.floor(displayHeight * dpr);

    if (liveCanvas && (liveCanvas.width !== w || liveCanvas.height !== h)) {
      liveCanvas.width = w;
      liveCanvas.height = h;
    }

    if (!canvas) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    // Highlighters first so ink stays razor sharp on top
    for (const ann of annotations) {
      if (ann.type === 'stroke' && ann.tool === 'highlighter') {
        drawStrokeOnCanvas(ctx, ann, w, h);
      }
    }
    for (const ann of annotations) {
      if (ann.type === 'stroke' && ann.tool === 'pen') {
        drawStrokeOnCanvas(ctx, ann, w, h);
      }
    }
  }, [annotations, displayWidth, displayHeight]);

  // Synchronous zero-latency redraw of only the active in-progress stroke
  const paintLiveStroke = (stroke: StrokeAnnotation | null) => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (stroke) {
      drawStrokeOnCanvas(ctx, stroke, canvas.width, canvas.height);
    }
  };

  // Clear inline text editing when deselected
  useEffect(() => {
    if (selectedId === null || !annotations.some((a) => a.id === selectedId)) {
      setEditingTextId(null);
    }
  }, [selectedId, annotations]);

  // Report editing state upward so PDFEditor keeps text controls visible above the mobile keyboard
  useEffect(() => {
    onEditingTextChange?.(editingTextId !== null);
    return () => {
      if (editingTextId !== null) onEditingTextChange?.(false);
    };
  }, [editingTextId, onEditingTextChange]);

  // Keep active textarea height synced immediately when fontSize, width, or text changes
  useLayoutEffect(() => {
    const el = activeTextareaRef.current;
    if (!el || !editingTextId) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [editingTextId, annotations, displayWidth]);

  const toNormalized = (clientX: number, clientY: number) => {
    const rect = containerRef.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x, y, rect };
  };

  const handleSurfacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only act on primary button for mouse
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    // Palm rejection when stylusOnly is active
    if (
      inkSettings.stylusOnly &&
      (activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'eraser') &&
      e.pointerType === 'touch'
    ) {
      return;
    }

    if (activeTool === 'pan') return;

    const target = e.target as HTMLElement;
    if (target.closest('[data-annotation-ui="true"]')) return;

    const { x, y } = toNormalized(e.clientX, e.clientY);

    if (activeTool === 'select') {
      onSelectAnnotation(null, pageIndex);
      setEditingTextId(null);
      return;
    }

    if (activeTool === 'text') {
      e.preventDefault();
      // If a text box is already selected/editing, close editing instead of spawning extra boxes
      if (selectedId !== null || editingTextId !== null) {
        setEditingTextId(null);
        return;
      }
      const newText: TextAnnotation = {
        id: makeId('txt'),
        type: 'text',
        x: Math.min(0.68, x),
        y: Math.min(0.92, y),
        width: Math.min(0.42, 0.96 - Math.min(0.68, x)),
        text: '',
        color: inkSettings.textColor,
        fontSize: inkSettings.textSize,
        fontFamily: inkSettings.textFont,
        bold: inkSettings.textBold,
        italic: inkSettings.textItalic,
        backgroundFill: inkSettings.textBackgroundFill,
      };
      onAddAnnotation(pageIndex, newText);
      onSelectAnnotation(newText.id, pageIndex);
      setEditingTextId(newText.id);
      onTextCreated?.(pageIndex, newText.id);
      return;
    }

    if (activeTool === 'pen' || activeTool === 'highlighter') {
      // Ignore secondary touches/palm while a stroke is already in progress
      if (isDrawingRef.current && activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Some stylus/WebView drivers reject setPointerCapture; continue safely
      }
      activePointerIdRef.current = e.pointerId;
      isDrawingRef.current = true;
      onSelectAnnotation(null, pageIndex);
      setEditingTextId(null);

      // Safety net so strokes always finalize even if pointer lifts outside the page without pointer capture
      strokeCleanupRef.current?.();
      const finishFromWindow = (ev: PointerEvent) => {
        if (activePointerIdRef.current !== null && ev.pointerId !== activePointerIdRef.current && ev.pointerType !== 'pen') {
          return;
        }
        finalizeActiveStroke();
      };
      const cleanup = () => {
        window.removeEventListener('pointerup', finishFromWindow);
        window.removeEventListener('pointercancel', finishFromWindow);
        strokeCleanupRef.current = null;
      };
      strokeCleanupRef.current = cleanup;
      window.addEventListener('pointerup', finishFromWindow);
      window.addEventListener('pointercancel', finishFromWindow);

      const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
      const strokeWidthNorm =
        activeTool === 'highlighter'
          ? inkSettings.highlighterSize / A4_WIDTH_PT
          : inkSettings.penSize / A4_WIDTH_PT;

      const stroke: StrokeAnnotation = {
        id: makeId('str'),
        type: 'stroke',
        tool: activeTool,
        color: activeTool === 'highlighter' ? inkSettings.highlighterColor : inkSettings.penColor,
        width: strokeWidthNorm,
        opacity: activeTool === 'highlighter' ? 0.36 : 1,
        points: [{ x, y, pressure }],
      };
      liveStrokeRef.current = stroke;
      paintLiveStroke(stroke);
      return;
    }

    if (activeTool === 'eraser') {
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      activePointerIdRef.current = e.pointerId;
      isErasingRef.current = true;
      erasedDuringDragRef.current = new Set();
      strokeCleanupRef.current?.();
      const finishEraseFromWindow = (ev: PointerEvent) => {
        if (activePointerIdRef.current !== null && ev.pointerId !== activePointerIdRef.current && ev.pointerType !== 'pen') {
          return;
        }
        finalizeActiveErase();
      };
      const cleanup = () => {
        window.removeEventListener('pointerup', finishEraseFromWindow);
        window.removeEventListener('pointercancel', finishEraseFromWindow);
        strokeCleanupRef.current = null;
      };
      strokeCleanupRef.current = cleanup;
      window.addEventListener('pointerup', finishEraseFromWindow);
      window.addEventListener('pointercancel', finishEraseFromWindow);
      tryEraseAt(x, y);
    }
  };

  const finalizeActiveStroke = () => {
    strokeCleanupRef.current?.();
    if (!isDrawingRef.current) return;
    activePointerIdRef.current = null;
    isDrawingRef.current = false;
    const finished = liveStrokeRef.current;
    liveStrokeRef.current = null;
    paintLiveStroke(null);
    if (finished && finished.points.length > 0) {
      onAddAnnotation(pageIndex, {
        ...finished,
        points: [...finished.points],
      });
    }
  };

  const finalizeActiveErase = () => {
    strokeCleanupRef.current?.();
    if (!isErasingRef.current) return;
    activePointerIdRef.current = null;
    isErasingRef.current = false;
    erasedDuringDragRef.current = new Set();
  };

  const tryEraseAt = (nx: number, ny: number) => {
    const hits: string[] = [];
    for (const ann of annotations) {
      if (ann.type !== 'stroke') continue;
      if (erasedDuringDragRef.current.has(ann.id)) continue;
      if (isPointNearStroke(ann, nx, ny, displayWidth, displayHeight, 14)) {
        erasedDuringDragRef.current.add(ann.id);
        hits.push(ann.id);
      }
    }
    if (hits.length > 0) {
      onEraseStrokeIds(pageIndex, hits);
    }
  };

  const handleSurfacePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current) {
      e.preventDefault();
      const d = dragStateRef.current;
      const rect = containerRef.current!.getBoundingClientRect();
      const dx = (e.clientX - d.startX) / rect.width;
      const dy = (e.clientY - d.startY) / rect.height;

      if (d.mode === 'move') {
        const nextX = Math.max(0, Math.min(0.95, d.origX + dx));
        const nextY = Math.max(0, Math.min(0.96, d.origY + dy));
        onUpdateAnnotation(pageIndex, d.id, { x: nextX, y: nextY }, false);
      } else if (d.mode === 'resize-w') {
        const nextW = Math.max(0.12, Math.min(0.98 - d.origX, d.origW + dx));
        onUpdateAnnotation(pageIndex, d.id, { width: nextW }, false);
      } else if (d.mode === 'resize-sig') {
        const ratio = d.origW / Math.max(0.01, d.origH);
        const nextW = Math.max(0.08, Math.min(0.75, d.origW + dx));
        const nextH = nextW / ratio;
        onUpdateAnnotation(pageIndex, d.id, { width: nextW, height: nextH }, false);
      }
      return;
    }

    if (isDrawingRef.current && liveStrokeRef.current) {
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
        return;
      }
      e.preventDefault();
      const native = e.nativeEvent as PointerEvent;
      let list: PointerEvent[] = [native];
      try {
        const coalesced = native.getCoalescedEvents?.();
        if (coalesced && coalesced.length > 0) {
          const valid = coalesced.filter((ev) => ev.clientX !== 0 || ev.clientY !== 0);
          if (valid.length > 0) list = valid;
        }
      } catch {
        list = [native];
      }

      const nextPoints: StrokePoint[] = liveStrokeRef.current.points;
      const rect = containerRef.current!.getBoundingClientRect();

      for (const ev of list) {
        const x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        const y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
        const pressure = ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 0.5;
        const last = nextPoints[nextPoints.length - 1];
        // Sample cleanly in actual screen pixels so tiny curves stay smooth
        if (!last || Math.hypot((x - last.x) * rect.width, (y - last.y) * rect.height) >= 1.2) {
          nextPoints.push({ x, y, pressure });
        }
      }
      paintLiveStroke(liveStrokeRef.current);
      return;
    }

    if (isErasingRef.current) {
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
        return;
      }
      e.preventDefault();
      const { x, y } = toNormalized(e.clientX, e.clientY);
      tryEraseAt(x, y);
    }
  };

  const handleSurfacePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current) {
      dragStateRef.current = null;
      return;
    }

    if (isDrawingRef.current) {
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current && e.pointerType !== 'pen') {
        return;
      }
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      finalizeActiveStroke();
      return;
    }

    if (isErasingRef.current) {
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current && e.pointerType !== 'pen') {
        return;
      }
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      finalizeActiveErase();
    }
  };

  const startDrag = (
    e: React.PointerEvent,
    id: string,
    mode: 'move' | 'resize-w' | 'resize-sig',
    origX: number,
    origY: number,
    origW: number,
    origH = 0,
  ) => {
    e.stopPropagation();
    e.preventDefault();
    dragCleanupRef.current?.();

    const startX = e.clientX;
    const startY = e.clientY;
    didDragMoveRef.current = false;

    dragStateRef.current = {
      id,
      mode,
      startX,
      startY,
      origX,
      origY,
      origW,
      origH,
      lastX: origX,
      lastY: origY,
      lastW: origW,
      lastH: origH,
    };
    setIsDraggingBox(true);

    const handleMove = (ev: PointerEvent) => {
      const d = dragStateRef.current;
      const el = containerRef.current;
      if (!d || !el) return;
      ev.preventDefault();
      ev.stopPropagation();

      if (Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY) > 4) {
        didDragMoveRef.current = true;
      }

      const rect = el.getBoundingClientRect();
      const dx = (ev.clientX - d.startX) / rect.width;
      const dy = (ev.clientY - d.startY) / rect.height;

      if (d.mode === 'move') {
        const nextX = Math.max(0, Math.min(0.92, d.origX + dx));
        const nextY = Math.max(0, Math.min(0.95, d.origY + dy));
        d.lastX = nextX;
        d.lastY = nextY;
        onUpdateAnnotation(pageIndex, d.id, { x: nextX, y: nextY }, false);
      } else if (d.mode === 'resize-w') {
        const nextW = Math.max(0.14, Math.min(0.98 - d.origX, d.origW + dx));
        d.lastW = nextW;
        onUpdateAnnotation(pageIndex, d.id, { width: nextW }, false);
      } else if (d.mode === 'resize-sig') {
        const ratio = d.origW / Math.max(0.01, d.origH);
        const nextW = Math.max(0.08, Math.min(0.8, d.origW + dx));
        const nextH = nextW / ratio;
        d.lastW = nextW;
        d.lastH = nextH;
        onUpdateAnnotation(pageIndex, d.id, { width: nextW, height: nextH }, false);
      }
    };

    const handleUp = () => {
      const d = dragStateRef.current;
      dragStateRef.current = null;
      setIsDraggingBox(false);
      cleanup();

      if (d && didDragMoveRef.current) {
        if (d.mode === 'move') {
          onUpdateAnnotation(pageIndex, d.id, { x: d.lastX, y: d.lastY }, true);
        } else if (d.mode === 'resize-w') {
          onUpdateAnnotation(pageIndex, d.id, { width: d.lastW }, true);
        } else if (d.mode === 'resize-sig') {
          onUpdateAnnotation(pageIndex, d.id, { width: d.lastW, height: d.lastH }, true);
        }
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      dragCleanupRef.current = null;
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', handleMove, { passive: false });
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const textAnnotations = annotations.filter((a): a is TextAnnotation => a.type === 'text');
  const signatureAnnotations = annotations.filter(
    (a): a is SignatureAnnotation => a.type === 'signature',
  );

  const cursorClass =
    activeTool === 'pen' || activeTool === 'highlighter'
      ? 'cursor-crosshair'
      : activeTool === 'text'
        ? 'cursor-text'
        : activeTool === 'eraser'
          ? 'cursor-cell'
          : activeTool === 'pan'
            ? 'cursor-grab active:cursor-grabbing'
            : 'cursor-default';

  const shouldLockTouch =
    activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'eraser';

  // Prevent iOS/Android stylus Scribble, magnifier, and scroll interception during drawing/erasing
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !shouldLockTouch) return;
    const blockTouch = (ev: TouchEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest('[data-annotation-ui="true"]')) return;
      if (ev.cancelable) ev.preventDefault();
    };
    el.addEventListener('touchstart', blockTouch, { passive: false });
    el.addEventListener('touchmove', blockTouch, { passive: false });
    return () => {
      el.removeEventListener('touchstart', blockTouch);
      el.removeEventListener('touchmove', blockTouch);
    };
  }, [shouldLockTouch]);

  return (
    <div
      ref={containerRef}
      data-page-index={pageIndex}
      onPointerDown={handleSurfacePointerDown}
      onPointerMove={handleSurfacePointerMove}
      onPointerUp={handleSurfacePointerUp}
      onPointerCancel={handleSurfacePointerUp}
      style={{
        width: displayWidth,
        height: displayHeight,
        touchAction: shouldLockTouch || isDraggingBox ? 'none' : 'auto',
        WebkitTouchCallout: shouldLockTouch ? 'none' : 'default',
        WebkitUserSelect: shouldLockTouch ? 'none' : 'auto',
      }}
      className={`relative mx-auto bg-white shadow-[0_2px_18px_rgba(15,23,42,0.09)] ring-1 ring-slate-200/80 select-none ${cursorClass} ${
        shouldLockTouch || isDraggingBox ? 'touch-none' : ''
      }`}
    >
      {/* Underlying PDF page canvas */}
      <canvas
        ref={pdfCanvasRef}
        className="block w-full h-full pointer-events-none"
      />

      {/* Committed ink & highlighter canvas */}
      <canvas
        ref={inkCanvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Live zero-latency stroke canvas */}
      <canvas
        ref={liveCanvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Signatures layer */}
      {signatureAnnotations.map((sig) => {
        const isSelected = selectedId === sig.id;
        return (
          <div
            key={sig.id}
            data-annotation-ui="true"
            style={{
              left: `${sig.x * 100}%`,
              top: `${sig.y * 100}%`,
              width: `${sig.width * 100}%`,
              height: `${sig.height * 100}%`,
            }}
            onPointerDown={(e) => {
              if (activeTool === 'pen' || activeTool === 'highlighter') return;
              e.stopPropagation();
              onSelectAnnotation(sig.id, pageIndex);
              if (activeTool === 'select' || isSelected) {
                startDrag(e, sig.id, 'move', sig.x, sig.y, sig.width, sig.height);
              }
            }}
            className={`absolute group touch-none ${
              activeTool === 'pen' || activeTool === 'highlighter'
                ? 'pointer-events-none'
                : 'cursor-move'
            } ${isSelected ? 'ring-1.5 ring-blue-600 rounded-xs bg-blue-50/10 z-20' : 'hover:ring-1 hover:ring-slate-300 z-10'}`}
          >
            <img
              src={sig.dataUrl}
              alt="Firma"
              draggable={false}
              className="w-full h-full object-contain pointer-events-none"
            />
            {isSelected && (
              <>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                  }}
                  onClick={() => onDeleteAnnotation(pageIndex, sig.id)}
                  className="absolute -top-10 right-0 h-8 px-2.5 rounded-lg bg-slate-900 text-white text-xs inline-flex items-center gap-1 shadow-md hover:bg-red-600 transition-colors touch-none"
                  aria-label="Elimina firma"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <div
                  onPointerDown={(e) =>
                    startDrag(e, sig.id, 'resize-sig', sig.x, sig.y, sig.width, sig.height)
                  }
                  className="absolute -right-4 -bottom-4 w-8 h-8 flex items-center justify-center cursor-nwse-resize touch-none"
                  title="Ridimensiona firma"
                >
                  <span className="w-4 h-4 rounded-full bg-blue-700 border-2 border-white shadow" />
                </div>
              </>
            )}
          </div>
        );
      })}

      {/* Keyboard text boxes layer */}
      {textAnnotations.map((txt) => {
        const isSelected = selectedId === txt.id;
        const isEditing = editingTextId === txt.id;
        const unit = displayWidth / A4_WIDTH_PT;
        const fontSizePx = txt.fontSize * unit;
        const padX = 6 * unit;
        const padY = 4 * unit;
        const toolbarBelow = txt.y < 0.08;

        return (
          <div
            key={txt.id}
            data-annotation-ui="true"
            style={{
              left: `${txt.x * 100}%`,
              top: `${txt.y * 100}%`,
              width: `${txt.width * 100}%`,
            }}
            onPointerDown={(e) => {
              if (activeTool === 'pen' || activeTool === 'highlighter') return;
              e.stopPropagation();
              if (!isSelected) {
                onSelectAnnotation(txt.id, pageIndex);
              }
            }}
            className={`absolute ${
              activeTool === 'pen' || activeTool === 'highlighter'
                ? 'pointer-events-none'
                : isSelected
                  ? 'z-20'
                  : 'z-10'
            }`}
          >
            <div
              style={{
                backgroundColor: txt.backgroundFill ? 'rgba(255,255,255,0.94)' : 'transparent',
              }}
              className={`relative rounded-xs transition-shadow ${
                isSelected
                  ? 'ring-1.5 ring-blue-600'
                  : 'hover:ring-1 hover:ring-blue-300/80'
              }`}
            >
              {isSelected && (
                <div
                  className={`absolute left-0 flex items-center gap-1 whitespace-nowrap z-30 ${
                    toolbarBelow ? 'top-full mt-2' : '-top-10'
                  }`}
                >
                  <div
                    role="button"
                    aria-label="Sposta riquadro testo"
                    onPointerDown={(e) =>
                      startDrag(e, txt.id, 'move', txt.x, txt.y, txt.width)
                    }
                    className="h-8 px-2.5 rounded-lg bg-slate-900 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-grab active:cursor-grabbing shadow-md touch-none select-none"
                    title="Trascina per spostare"
                  >
                    <Move className="w-3.5 h-3.5 shrink-0" />
                    <span>Sposta</span>
                  </div>

                  {isEditing ? (
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!txt.text.trim()) {
                          onDeleteAnnotation(pageIndex, txt.id);
                        }
                        setEditingTextId(null);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-blue-700 text-white hover:bg-blue-800 text-xs font-medium inline-flex items-center gap-1 shadow-md touch-none"
                      aria-label="Fine modifica testo"
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>Fatto</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingTextId(txt.id);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 text-xs font-medium inline-flex items-center gap-1 shadow-md touch-none"
                      aria-label="Modifica testo"
                    >
                      <Pencil className="w-3 h-3 shrink-0" />
                      <span>Modifica</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteAnnotation(pageIndex, txt.id);
                    }}
                    className="h-8 w-8 rounded-lg bg-slate-900 text-white hover:bg-red-600 transition-colors shadow-md inline-flex items-center justify-center touch-none"
                    aria-label="Elimina testo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {isEditing ? (
                <textarea
                  ref={activeTextareaRef}
                  autoFocus
                  value={txt.text}
                  placeholder="Scrivi qui..."
                  onChange={(e) =>
                    onUpdateAnnotation(pageIndex, txt.id, { text: e.target.value }, false)
                  }
                  onBlur={() => {
                    // Don't delete or collapse while actively dragging the box handle
                    if (dragStateRef.current?.id === txt.id) return;
                    if (!txt.text.trim()) {
                      onDeleteAnnotation(pageIndex, txt.id);
                    }
                    setEditingTextId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.currentTarget.blur();
                    }
                  }}
                  rows={1}
                  style={{
                    fontFamily: FONT_FAMILY_CSS[txt.fontFamily],
                    fontSize: `${fontSizePx.toFixed(2)}px`,
                    lineHeight: 1.32,
                    padding: `${padY.toFixed(2)}px ${padX.toFixed(2)}px`,
                    color: txt.color,
                    fontWeight: txt.bold ? 700 : 400,
                    fontStyle: txt.italic ? 'italic' : 'normal',
                    WebkitTextSizeAdjust: '100%',
                  }}
                  className="block w-full bg-transparent resize-none outline-none overflow-hidden placeholder:text-slate-400"
                />
              ) : (
                <div
                  onDoubleClick={() => {
                    onSelectAnnotation(txt.id, pageIndex);
                    setEditingTextId(txt.id);
                  }}
                  onClick={() => {
                    if (didDragMoveRef.current) {
                      didDragMoveRef.current = false;
                      return;
                    }
                    // Single tap selects the text box cleanly without forcing the keyboard open;
                    // use the explicit "Modifica" button (or double-click) to edit text.
                    onSelectAnnotation(txt.id, pageIndex);
                  }}
                  onPointerDown={(e) => {
                    if (activeTool === 'select' || isSelected) {
                      startDrag(e, txt.id, 'move', txt.x, txt.y, txt.width);
                    }
                  }}
                  style={{
                    fontFamily: FONT_FAMILY_CSS[txt.fontFamily],
                    fontSize: `${fontSizePx.toFixed(2)}px`,
                    lineHeight: 1.32,
                    padding: `${padY.toFixed(2)}px ${padX.toFixed(2)}px`,
                    color: txt.color,
                    fontWeight: txt.bold ? 700 : 400,
                    fontStyle: txt.italic ? 'italic' : 'normal',
                    WebkitTextSizeAdjust: '100%',
                  }}
                  className={`whitespace-pre-wrap break-words min-h-[1.4em] ${
                    activeTool === 'select' || isSelected
                      ? 'cursor-grab active:cursor-grabbing touch-none'
                      : 'cursor-text'
                  }`}
                >
                  {txt.text || <span className="text-slate-400">Scrivi qui...</span>}
                </div>
              )}

              {isSelected && (
                <div
                  onPointerDown={(e) =>
                    startDrag(e, txt.id, 'resize-w', txt.x, txt.y, txt.width)
                  }
                  className="absolute -right-4 top-1/2 -translate-y-1/2 w-8 h-11 flex items-center justify-center cursor-ew-resize touch-none"
                  title="Ridimensiona larghezza"
                >
                  <span className="w-2.5 h-7 rounded-full bg-blue-700 border-2 border-white shadow" />
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
