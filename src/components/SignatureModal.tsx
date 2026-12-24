import React, { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, Trash2, X } from 'lucide-react';
import { drawStrokeOnCanvas, getCenterlineSvgPath } from '../lib/stroke';
import { makeId, type SavedSignature, type StrokePoint } from '../types';

interface SignatureModalProps {
  open: boolean;
  savedSignatures: SavedSignature[];
  onClose: () => void;
  onSelectSignature: (dataUrl: string, aspectRatio: number) => void;
  onSaveSignature: (sig: SavedSignature) => void;
  onDeleteSignature: (id: string) => void;
}

const SIG_COLORS = [
  { label: 'Nero', value: '#18181B' },
  { label: 'Blu', value: '#1D4ED8' },
];

export function SignatureModal({
  open,
  savedSignatures,
  onClose,
  onSelectSignature,
  onSaveSignature,
  onDeleteSignature,
}: SignatureModalProps) {
  const [strokes, setStrokes] = useState<StrokePoint[][]>([]);
  const [currentStroke, setCurrentStroke] = useState<StrokePoint[]>([]);
  const [color, setColor] = useState('#18181B');
  const [activeTab, setActiveTab] = useState<'draw' | 'saved'>('draw');
  const [padSize, setPadSize] = useState({ width: 520, height: 208 });
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (open) {
      setStrokes([]);
      setCurrentStroke([]);
      setActiveTab('draw');
    }
  }, [open]);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const update = () => {
      if (!canvasRef.current) return;
      const r = canvasRef.current.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setPadSize({ width: r.width, height: r.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(canvasRef.current);
    return () => ro.disconnect();
  }, [open, activeTab]);

  if (!open) return null;

  const getNormPoint = (e: React.PointerEvent<HTMLDivElement>): StrokePoint => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
    return { x, y, pressure };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    setCurrentStroke([getNormPoint(e)]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const pt = getNormPoint(e);
    setCurrentStroke((prev) => {
      const last = prev[prev.length - 1];
      if (
        last &&
        Math.hypot((pt.x - last.x) * padSize.width, (pt.y - last.y) * padSize.height) < 1.2
      ) {
        return prev;
      }
      return [...prev, pt];
    });
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (currentStroke.length > 0) {
      setStrokes((prev) => [...prev, currentStroke]);
      setCurrentStroke([]);
    }
  };

  const allStrokes = currentStroke.length > 0 ? [...strokes, currentStroke] : strokes;
  const hasInk = allStrokes.length > 0;

  const exportSignatureDataUrl = (): { dataUrl: string; aspectRatio: number } | null => {
    if (!hasInk) return null;

    const refW = Math.max(200, Math.round(padSize.width));
    const refH = Math.max(120, Math.round(padSize.height));

    let minX = refW, minY = refH, maxX = 0, maxY = 0;
    for (const s of allStrokes) {
      for (const p of s) {
        const px = p.x * refW;
        const py = p.y * refH;
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
      }
    }

    const pad = 16;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(refW, maxX + pad);
    maxY = Math.min(refH, maxY + pad);

    const cropW = Math.max(48, maxX - minX);
    const cropH = Math.max(28, maxY - minY);
    const scale = 3;

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(cropW * scale);
    canvas.height = Math.round(cropH * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.scale(scale, scale);
    ctx.translate(-minX, -minY);

    for (const s of allStrokes) {
      drawStrokeOnCanvas(
        ctx,
        {
          id: 'sig',
          type: 'stroke',
          tool: 'pen',
          points: s,
          color,
          width: 3.4 / refW,
          opacity: 1,
        },
        refW,
        refH,
      );
    }

    return {
      dataUrl: canvas.toDataURL('image/png'),
      aspectRatio: cropW / cropH,
    };
  };

  const handleUseSignature = (saveToLibrary: boolean) => {
    const res = exportSignatureDataUrl();
    if (!res) return;
    if (saveToLibrary) {
      onSaveSignature({
        id: makeId('sig'),
        dataUrl: res.dataUrl,
        aspectRatio: res.aspectRatio,
        createdAt: Date.now(),
      });
    }
    onSelectSignature(res.dataUrl, res.aspectRatio);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Firma manoscritta
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Chiudi"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pt-4 flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100">
            <button
              type="button"
              onClick={() => setActiveTab('draw')}
              className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'draw'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Disegna
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'saved'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Salvate ({savedSignatures.length})
            </button>
          </div>

          {activeTab === 'draw' && (
            <div className="flex items-center gap-2">
              {SIG_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setColor(c.value)}
                  className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                    color === c.value
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-white/40"
                    style={{ backgroundColor: c.value }}
                  />
                  {c.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-6">
          {activeTab === 'draw' ? (
            <>
              <div
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="relative w-full h-52 rounded-xl border border-slate-300 bg-[#FAFBFC] touch-none select-none overflow-hidden cursor-crosshair"
              >
                <div className="pointer-events-none absolute left-6 right-6 bottom-10 border-b border-dashed border-slate-300" />
                {!hasInk && (
                  <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">
                    Disegna qui la tua firma con dito, mouse o pennino
                  </p>
                )}
                <svg
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  viewBox={`0 0 ${padSize.width} ${padSize.height}`}
                >
                  {allStrokes.map((s, idx) => (
                    <path
                      key={idx}
                      d={getCenterlineSvgPath(s, padSize.width, padSize.height)}
                      fill="none"
                      stroke={color}
                      strokeWidth={3.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
                </svg>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setStrokes([]);
                    setCurrentStroke([]);
                  }}
                  disabled={!hasInk}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  Cancella
                </button>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!hasInk}
                    onClick={() => handleUseSignature(false)}
                    className="inline-flex items-center justify-center min-h-[42px] px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  >
                    Usa solo ora
                  </button>
                  <button
                    type="button"
                    disabled={!hasInk}
                    onClick={() => handleUseSignature(true)}
                    className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  >
                    <Check className="w-4 h-4" />
                    Salva e inserisci
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="min-h-[220px]">
              {savedSignatures.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <p className="text-sm font-medium text-slate-700">Nessuna firma salvata</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Disegna una firma e premi &ldquo;Salva e inserisci&rdquo; per riutilizzarla subito.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {savedSignatures.map((sig) => (
                    <div
                      key={sig.id}
                      className="group relative flex items-center justify-center h-28 rounded-xl border border-slate-200 bg-[#FAFBFC] hover:border-blue-600 transition-colors overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSignature(sig.dataUrl, sig.aspectRatio);
                          onClose();
                        }}
                        className="w-full h-full flex items-center justify-center p-4"
                        title="Inserisci questa firma"
                      >
                        <img
                          src={sig.dataUrl}
                          alt="Firma salvata"
                          className="max-h-full max-w-full object-contain"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSignature(sig.id)}
                        className="absolute top-2 right-2 p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        aria-label="Elimina firma"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
