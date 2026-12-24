import { useCallback, useEffect, useState } from 'react';
import { LibraryView } from './components/LibraryView';
import { PDFEditor } from './components/PDFEditor';
import { OfflineBanner } from './components/PWAControls';
import {
  cloneBuffer,
  createBlankPdf,
  createSamplePdf,
  loadPdfDocument,
  releasePdfDocument,
  renderThumbnail,
} from './lib/pdfEngine';
import {
  deleteDocument,
  deleteSignature,
  listDocuments,
  listSignatures,
  loadPrefs,
  saveDocument,
  savePrefs,
  saveSignature,
} from './lib/storage';
import {
  DEFAULT_INK_SETTINGS,
  makeId,
  type InkSettings,
  type PageTemplate,
  type SavedSignature,
  type StoredDocument,
} from './types';

export default function App() {
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [signatures, setSignatures] = useState<SavedSignature[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(true);
  const [activeDoc, setActiveDoc] = useState<StoredDocument | null>(null);
  const [inkSettings, setInkSettings] = useState<InkSettings>(() =>
    loadPrefs<InkSettings>(DEFAULT_INK_SETTINGS),
  );
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([listDocuments(), listSignatures()])
      .then(([docs, sigs]) => {
        if (!mounted) return;
        setDocuments(docs);
        setSignatures(sigs);
      })
      .finally(() => {
        if (mounted) setLoadingLibrary(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const showError = useCallback((msg: string) => {
    setErrorBanner(msg);
    window.setTimeout(() => {
      setErrorBanner((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  const handleUpdateInkSettings = useCallback((next: InkSettings) => {
    setInkSettings(next);
    savePrefs(next);
  }, []);

  const createAndOpenFromBytes = useCallback(
    async (name: string, bytes: ArrayBuffer) => {
      try {
        const pdf = await loadPdfDocument(bytes);
        const pageCount = pdf.numPages;
        let thumbnailDataUrl: string | null = null;
        try {
          thumbnailDataUrl = await renderThumbnail(pdf, 1, 260);
        } catch {
          thumbnailDataUrl = null;
        }
        await releasePdfDocument(pdf);

        const now = Date.now();
        const doc: StoredDocument = {
          id: makeId('doc'),
          name,
          pdfBytes: cloneBuffer(bytes),
          pageCount,
          annotationCount: 0,
          thumbnailDataUrl,
          annotations: {},
          createdAt: now,
          updatedAt: now,
        };

        await saveDocument(doc);
        setDocuments((prev) => [doc, ...prev]);
        setActiveDoc(doc);
      } catch {
        showError('Impossibile leggere il PDF. Controlla che il file non sia protetto da password.');
      }
    },
    [showError],
  );

  const handleOpenFile = useCallback(
    async (file: File) => {
      try {
        const bytes = await file.arrayBuffer();
        const cleanName = file.name.replace(/\.pdf$/i, '') || 'Documento';
        await createAndOpenFromBytes(cleanName, bytes);
      } catch {
        showError('Errore durante la lettura del file selezionato.');
      }
    },
    [createAndOpenFromBytes, showError],
  );

  const handleCreateBlank = useCallback(
    async (template: PageTemplate) => {
      const labels: Record<PageTemplate, string> = {
        blank: 'Foglio bianco',
        lined: 'Foglio a righe',
        grid: 'Foglio a quadretti',
      };
      const bytes = await createBlankPdf(template);
      const dateLabel = new Date().toLocaleDateString('it-IT', {
        day: '2-digit',
        month: '2-digit',
      });
      await createAndOpenFromBytes(`${labels[template]} ${dateLabel}`, bytes);
    },
    [createAndOpenFromBytes],
  );

  const handleOpenSample = useCallback(async () => {
    const bytes = await createSamplePdf();
    await createAndOpenFromBytes('Scheda di esempio', bytes);
  }, [createAndOpenFromBytes]);

  const handleSaveDocumentState = useCallback(async (updated: StoredDocument) => {
    try {
      await saveDocument(updated);
      setDocuments((prev) => {
        const next = prev.some((d) => d.id === updated.id)
          ? prev.map((d) => (d.id === updated.id ? updated : d))
          : [updated, ...prev];
        return [...next].sort((a, b) => b.updatedAt - a.updatedAt);
      });
    } catch {
      // ignore background auto-save quota warnings
    }
  }, []);

  const handleDeleteDocument = useCallback(async (id: string) => {
    try {
      await deleteDocument(id);
      setDocuments((prev) => prev.filter((d) => d.id !== id));
    } catch {
      showError('Impossibile rimuovere il documento dal dispositivo.');
    }
  }, [showError]);

  const handleSaveSignature = useCallback(async (sig: SavedSignature) => {
    try {
      await saveSignature(sig);
      setSignatures((prev) => [sig, ...prev]);
    } catch {
      // ignore
    }
  }, []);

  const handleDeleteSignature = useCallback(async (id: string) => {
    try {
      await deleteSignature(id);
      setSignatures((prev) => prev.filter((s) => s.id !== id));
    } catch {
      // ignore
    }
  }, []);

  return (
    <>
      {activeDoc ? (
        <PDFEditor
          key={activeDoc.id}
          document={activeDoc}
          inkSettings={inkSettings}
          savedSignatures={signatures}
          onUpdateInkSettings={handleUpdateInkSettings}
          onSaveDocumentState={handleSaveDocumentState}
          onSaveSignature={handleSaveSignature}
          onDeleteSignature={handleDeleteSignature}
          onBackToLibrary={() => setActiveDoc(null)}
        />
      ) : (
        <LibraryView
          documents={documents}
          isLoading={loadingLibrary}
          onOpenFile={handleOpenFile}
          onOpenDocument={setActiveDoc}
          onDeleteDocument={handleDeleteDocument}
          onCreateBlank={handleCreateBlank}
          onOpenSample={handleOpenSample}
        />
      )}

      {errorBanner && (
        <div
          role="alert"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-red-600 text-white px-4 py-2.5 text-sm font-medium shadow-lg"
        >
          {errorBanner}
        </div>
      )}

      <OfflineBanner />
    </>
  );
}
