import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

type Tone = 'success' | 'error' | 'info';
type Toast = { id: number; tone: Tone; message: string; action?: { label: string; href: string } };
type Ctx = { notify: (message: string, tone?: Tone, action?: Toast['action']) => void };

const ToastCtx = createContext<Ctx>({ notify: () => undefined });

/** Replaces Flask's flash messages: short, dismissible, announced to screen readers. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const notify = useCallback<Ctx['notify']>(
    (message, tone = 'success', action) => {
      const id = ++seq.current;
      setToasts((t) => [...t.slice(-3), { id, tone, message, action }]);
      setTimeout(() => dismiss(id), tone === 'error' ? 9000 : action ? 15000 : 5000);
    },
    [dismiss],
  );
  const value = useMemo(() => ({ notify }), [notify]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[70] flex flex-col items-center gap-2 px-3" aria-live="polite" role="status">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded border p-3 text-sm shadow-lg ${
              t.tone === 'error'
                ? 'border-red-300 bg-red-50 text-red-800'
                : t.tone === 'info'
                  ? 'border-sky-300 bg-sky-50 text-sky-900'
                  : 'border-green-300 bg-green-50 text-green-800'
            }`}
          >
            <p className="flex-1 break-words">
              {t.message}
              {t.action && (
                <a href={t.action.href} target="_blank" rel="noopener" className="ml-2 font-semibold underline">
                  {t.action.label}
                </a>
              )}
            </p>
            <button type="button" onClick={() => dismiss(t.id)} className="-m-1 p-1 text-lg leading-none opacity-60 hover:opacity-100" aria-label="Dismiss">
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);
