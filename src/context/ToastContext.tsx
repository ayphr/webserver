import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { IconAlertCircle, IconCheck, IconInfoCircle, IconX } from '@tabler/icons-react';
import './Toast.css';

export type ToastTone = 'success' | 'error' | 'info';

export type ToastItem = {
  id: string;
  tone: ToastTone;
  message: string;
};

type ToastContextValue = {
  showToast: (message: string, tone?: ToastTone, durationMs?: number) => void;
};

const ToastContext = createContext<ToastContextValue>({
  showToast: () => undefined,
});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const seqRef = useRef(0);

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'info', durationMs = 3200) => {
      const id = `toast-${++seqRef.current}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
      const timer = setTimeout(() => dismiss(id), durationMs);
      timersRef.current.set(id, timer);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div className="ayphr-toast-stack" role="status" aria-live="polite" aria-atomic="false">
          {toasts.map((toast) => (
            <div key={toast.id} className={`ayphr-toast ayphr-toast--${toast.tone}`}>
              <span className="ayphr-toast__icon" aria-hidden="true">
                {toast.tone === 'success' ? (
                  <IconCheck size={14} strokeWidth={2} />
                ) : toast.tone === 'error' ? (
                  <IconAlertCircle size={14} strokeWidth={2} />
                ) : (
                  <IconInfoCircle size={14} strokeWidth={2} />
                )}
              </span>
              <span className="ayphr-toast__message">{toast.message}</span>
              <button
                type="button"
                className="ayphr-toast__close"
                aria-label="Dismiss message"
                onClick={() => dismiss(toast.id)}
              >
                <IconX size={13} strokeWidth={2} />
              </button>
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- context hook co-located with provider
export function useToast() {
  return useContext(ToastContext);
}
