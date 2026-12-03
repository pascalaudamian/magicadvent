import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useOverlayBack } from '../lib/overlayHistory';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
}

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface ToastContextValue {
  notify: (message: string, tone?: ToastTone) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<{
    options: ConfirmOptions;
    resolve: (value: boolean) => void;
  } | null>(null);

  const notify = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ options, resolve });
    });
  }, []);

  const handleConfirmChoice = useCallback(
    (accepted: boolean) => {
      if (confirmState) {
        confirmState.resolve(accepted);
        setConfirmState(null);
      }
    },
    [confirmState]
  );

  useOverlayBack('confirm-dialog', Boolean(confirmState), () => handleConfirmChoice(false));

  return (
    <ToastContext.Provider value={{ notify, confirm }}>
      {children}

      {/* Toast Stack */}
      <div
        className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:bottom-5 sm:right-5 z-[80] flex flex-col gap-2.5 sm:max-w-sm sm:w-full pointer-events-none pb-safe sm:pb-0"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-start gap-3 px-4 py-3 border shadow-lg transition-all duration-200"
            style={{
              backgroundColor: 'var(--app-surface)',
              borderRadius: 'var(--app-btn-radius)',
              borderColor:
                toast.tone === 'error'
                  ? 'var(--app-error)'
                  : toast.tone === 'success'
                  ? 'var(--app-success)'
                  : 'var(--app-border)',
              color:
                toast.tone === 'error' ? 'var(--app-error)' : 'var(--app-text)',
            }}
          >
            {toast.tone === 'success' && (
              <CheckCircle2
                className="w-4 h-4 shrink-0 mt-0.5"
                style={{ color: 'var(--app-success)' }}
              />
            )}
            {toast.tone === 'error' && (
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5"
                style={{ color: 'var(--app-error)' }}
              />
            )}
            {toast.tone === 'info' && (
              <Info
                className="w-4 h-4 shrink-0 mt-0.5"
                style={{ color: 'var(--app-primary)' }}
              />
            )}
            <p className="text-sm leading-snug flex-1">{toast.message}</p>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              aria-label="Dismiss notification"
              className="p-0.5 shrink-0 opacity-70 hover:opacity-100"
              style={{ color: 'var(--app-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Confirmation Dialog */}
      {confirmState && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => handleConfirmChoice(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
        >
          <div
            className="app-surface max-w-md w-full p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="confirm-dialog-title"
              className="font-serif-display text-2xl font-medium"
              style={{ color: 'var(--app-text)' }}
            >
              {confirmState.options.title}
            </h3>
            <p
              className="mt-2 text-sm leading-relaxed"
              style={{ color: 'var(--app-muted)' }}
            >
              {confirmState.options.description}
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => handleConfirmChoice(false)}
                className="app-btn-secondary px-4 py-2.5 min-h-[44px] text-sm font-medium whitespace-nowrap"
              >
                {confirmState.options.cancelLabel || 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => handleConfirmChoice(true)}
                className={`px-5 py-2.5 min-h-[44px] text-sm font-medium transition-colors whitespace-nowrap ${
                  confirmState.options.destructive ? 'text-white' : 'app-btn-primary'
                }`}
                style={
                  confirmState.options.destructive
                    ? {
                        backgroundColor: 'var(--app-error)',
                        borderRadius: 'var(--app-btn-radius)',
                      }
                    : undefined
                }
              >
                {confirmState.options.confirmLabel || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
