import React, { useRef, useState } from 'react';
import { FilePlus2, FileText, FolderOpen, Grid, AlignLeft, Trash2 } from 'lucide-react';
import type { PageTemplate, StoredDocument } from '../types';
import { PWAInstallButton } from './PWAControls';

interface LibraryViewProps {
  documents: StoredDocument[];
  isLoading: boolean;
  onOpenFile: (file: File) => void;
  onOpenDocument: (doc: StoredDocument) => void;
  onDeleteDocument: (id: string) => void;
  onCreateBlank: (template: PageTemplate) => void;
  onOpenSample: () => void;
}

function formatDateIt(ts: number): string {
  const now = new Date();
  const date = new Date(ts);
  const diffDays = Math.floor((now.setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86400000);
  if (diffDays === 0) return 'Oggi';
  if (diffDays === 1) return 'Ieri';
  return date.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function LibraryView({
  documents,
  isLoading,
  onOpenFile,
  onOpenDocument,
  onDeleteDocument,
  onCreateBlank,
  onOpenSample,
}: LibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onOpenFile(file);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type === 'application/pdf') {
      onOpenFile(file);
    }
  };

  return (
    <div
      className="min-h-full bg-[#F1F3F6] text-slate-900 flex flex-col"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Top Bar Contract: Brand | Nav Links | Primary Action */}
      <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-8">
        <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => e.preventDefault()}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Tratto
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#nuovo"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Nuovo documento
            </a>
            <a
              href="#recenti"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Recenti
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-4 h-4 shrink-0" />
              <span>Apri PDF</span>
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-12">
        {/* Hero & Drop Zone */}
        <section id="nuovo" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-5 flex flex-col justify-center">
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 leading-[1.15] [text-wrap:balance]">
              Scrivi e firma sui tuoi PDF, anche senza rete.
            </h1>
            <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-md">
              Apri un documento dal dispositivo oppure inizia da un foglio nuovo. Annota a mano libera con dito o pennino, aggiungi testo da tastiera ed esporta il PDF pronto.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <FolderOpen className="w-4 h-4" />
                Scegli un file PDF
              </button>
              <button
                type="button"
                onClick={onOpenSample}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Apri scheda di esempio
              </button>
            </div>
          </div>

          <div className="lg:col-span-7">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`w-full h-full min-h-[220px] rounded-2xl border-2 border-dashed transition-colors flex flex-col items-center justify-center p-8 text-center ${
                isDragging
                  ? 'border-blue-700 bg-blue-50/70'
                  : 'border-slate-300 bg-white hover:border-blue-500 hover:bg-slate-50/60'
              }`}
            >
              <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center mb-4">
                <FileText className="w-6 h-6" />
              </div>
              <p className="font-display text-lg font-semibold text-slate-900">
                {isDragging ? 'Rilascia qui il file PDF' : 'Trascina un PDF qui'}
              </p>
              <p className="mt-1.5 text-sm text-slate-500">
                Elaborazione locale sul tuo dispositivo · nessun caricamento su server
              </p>
            </button>
          </div>
        </section>

        {/* Quick Blank Sheet Templates */}
        <section className="space-y-4">
          <div className="flex items-baseline justify-between border-b border-slate-200 pb-3">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Inizia da un foglio nuovo
            </h2>
            <span className="text-xs text-slate-500">Formato A4</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => onCreateBlank('blank')}
              className="group flex items-center gap-4 p-4 rounded-xl bg-white border border-slate-200 hover:border-blue-600 transition-colors text-left"
            >
              <div className="w-12 h-16 rounded-md bg-white border border-slate-200 shrink-0 flex items-center justify-center group-hover:border-blue-300 transition-colors">
                <FilePlus2 className="w-5 h-5 text-slate-400 group-hover:text-blue-700" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">Foglio bianco</p>
                <p className="mt-0.5 text-xs text-slate-500">Pagina pulita per firme o appunti liberi</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onCreateBlank('lined')}
              className="group flex items-center gap-4 p-4 rounded-xl bg-white border border-slate-200 hover:border-blue-600 transition-colors text-left"
            >
              <div className="w-12 h-16 rounded-md bg-white border border-slate-200 shrink-0 flex items-center justify-center group-hover:border-blue-300 transition-colors">
                <AlignLeft className="w-5 h-5 text-slate-400 group-hover:text-blue-700" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">Foglio a righe</p>
                <p className="mt-0.5 text-xs text-slate-500">Ideale per scrittura a mano e note lunghe</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onCreateBlank('grid')}
              className="group flex items-center gap-4 p-4 rounded-xl bg-white border border-slate-200 hover:border-blue-600 transition-colors text-left"
            >
              <div className="w-12 h-16 rounded-md bg-white border border-slate-200 shrink-0 flex items-center justify-center group-hover:border-blue-300 transition-colors">
                <Grid className="w-5 h-5 text-slate-400 group-hover:text-blue-700" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">Foglio a quadretti</p>
                <p className="mt-0.5 text-xs text-slate-500">Perfetto per schemi, calcoli e schizzi</p>
              </div>
            </button>
          </div>
        </section>

        {/* Recent Documents */}
        <section id="recenti" className="space-y-4">
          <div className="flex items-baseline justify-between border-b border-slate-200 pb-3">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Documenti recenti
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {documents.length} {documents.length === 1 ? 'file salvato' : 'file salvati'}
            </span>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="rounded-xl bg-white border border-slate-200 p-3 space-y-3">
                  <div className="aspect-[3/4] rounded-lg bg-slate-100 animate-pulse" />
                  <div className="h-4 w-3/4 rounded bg-slate-100 animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-slate-100 animate-pulse" />
                </div>
              ))}
            </div>
          ) : documents.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 py-14 px-6 text-center">
              <p className="text-sm font-medium text-slate-800">
                Nessun documento salvato sul dispositivo
              </p>
              <p className="mt-1 text-sm text-slate-500">
                I PDF che apri o crei restano disponibili qui automaticamente anche offline.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {documents.map((doc) => {
                const isConfirming = confirmDeleteId === doc.id;
                return (
                  <article
                    key={doc.id}
                    className="group relative flex flex-col rounded-xl bg-white border border-slate-200 hover:border-slate-300 transition-colors overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenDocument(doc)}
                      className="flex-1 flex flex-col text-left focus-visible:outline-none"
                    >
                      <div className="aspect-[3/4] w-full bg-slate-100 border-b border-slate-100 overflow-hidden flex items-center justify-center p-4">
                        {doc.thumbnailDataUrl ? (
                          <img
                            src={doc.thumbnailDataUrl}
                            alt={`Anteprima di ${doc.name}`}
                            className="w-full h-full object-contain shadow-sm bg-white"
                          />
                        ) : (
                          <FileText className="w-10 h-10 text-slate-300" />
                        )}
                      </div>
                      <div className="p-4">
                        <h3 className="text-sm font-semibold text-slate-900 truncate">
                          {doc.name}
                        </h3>
                        <p className="mt-1 text-xs text-slate-500 tabular-nums">
                          {doc.pageCount} {doc.pageCount === 1 ? 'pag.' : 'pag.'}
                          {' · '}
                          {doc.annotationCount} {doc.annotationCount === 1 ? 'nota' : 'note'}
                          {' · '}
                          {formatDateIt(doc.updatedAt)}
                        </p>
                      </div>
                    </button>

                    <div className="px-4 pb-3 pt-1 flex items-center justify-end border-t border-slate-100/80">
                      {isConfirming ? (
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1.5 rounded-md text-slate-600 hover:bg-slate-100 font-medium"
                          >
                            Annulla
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDeleteDocument(doc.id);
                            }}
                            className="px-2.5 py-1.5 rounded-md bg-red-600 text-white hover:bg-red-700 font-medium"
                          >
                            Elimina
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(doc.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                          aria-label={`Elimina ${doc.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Rimuovi</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-slate-200 py-6 px-4 sm:px-8 text-xs text-slate-500">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>Tratto</span>
          <span>Tutti i file restano salvati solo sul tuo dispositivo</span>
        </div>
      </footer>
    </div>
  );
}
