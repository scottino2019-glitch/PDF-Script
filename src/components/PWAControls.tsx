import { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 font-medium ${
          compact ? 'px-3 py-2 text-xs min-h-[40px]' : 'px-3.5 py-2 text-sm min-h-[40px]'
        }`}
        title="Installa Tratto sul dispositivo"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Installa app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 font-medium ${
            compact ? 'px-3 py-2 text-xs min-h-[40px]' : 'px-3.5 py-2 text-sm min-h-[40px]'
          }`}
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>Installa</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  Installa su iPhone o iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1.5 -mr-1.5 -mt-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  aria-label="Chiudi"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm text-slate-600 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-medium text-blue-700 mt-0.5 tabular-nums">1.</span>
                  <span>
                    Tocca il pulsante <strong className="text-slate-900">Condividi</strong>{' '}
                    <Share className="inline w-3.5 h-3.5 text-blue-700 align-text-bottom" /> nella barra di Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-medium text-blue-700 mt-0.5 tabular-nums">2.</span>
                  <span>
                    Scorri verso il basso e seleziona <strong className="text-slate-900">Aggiungi alla schermata Home</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-medium text-blue-700 mt-0.5 tabular-nums">3.</span>
                  <span>
                    Conferma con <strong className="text-slate-900">Aggiungi</strong> per usare Tratto anche offline.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors"
              >
                Ho capito
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-2 rounded-xl bg-slate-900 text-white px-3.5 py-2 text-xs font-medium shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span>Modalità offline — i documenti restano salvati in locale</span>
    </div>
  );
}
