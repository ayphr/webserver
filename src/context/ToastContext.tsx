import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { IconAlertCircle, IconBell, IconCheck, IconInfoCircle, IconX } from '@tabler/icons-react';
import type { RealtimeNotification } from '@common';
import { NotificationMarkdown } from '../components/notifications/NotificationMarkdown';
import './Toast.css';

export type ToastTone = 'success' | 'error' | 'info';

export type ToastItem = {
  id: string;
  tone: ToastTone;
  message: string;
};

type ToastEntry =
  | {
      id: string;
      kind: 'toast';
      tone: ToastTone;
      message: string;
      durationMs: number;
      remainingMs: number;
      mounted: boolean;
      closing: boolean;
    }
  | {
      id: string;
      kind: 'notification';
      notification: RealtimeNotification;
      onOpen?: (notification: RealtimeNotification) => void;
      durationMs: number;
      remainingMs: number;
      mounted: boolean;
      closing: boolean;
    };

type ToastContextValue = {
  showToast: (message: string, tone?: ToastTone, durationMs?: number) => void;
  showNotification: (
    notification: RealtimeNotification,
    onOpen?: (notification: RealtimeNotification) => void,
    durationMs?: number,
  ) => void;
  dismissToast: (id: string) => void;
  clearNotifications: () => void;
};

const MAX_ACTIVE_ITEMS = 4;
const EXIT_DURATION_MS = 320;
const EXPAND_GAP_PX = 10;

const ToastContext = createContext<ToastContextValue>({
  showToast: () => undefined,
  showNotification: () => undefined,
  dismissToast: () => undefined,
  clearNotifications: () => undefined,
});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<ToastEntry[]>([]);
  const [isExpanded, setIsExpanded] = useState(false);
  const [heights, setHeights] = useState<Record<string, number>>({});

  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const timerStartRef = useRef<Map<string, number>>(new Map());
  const removeTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const entriesRef = useRef<ToastEntry[]>([]);
  const isExpandedRef = useRef(false);
  const seqRef = useRef(0);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  useEffect(() => {
    isExpandedRef.current = isExpanded;
  }, [isExpanded]);

  const clearTimer = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    timerStartRef.current.delete(id);
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearTimer(id);
      setEntries((prev) =>
        prev.map((entry) => (entry.id === id ? { ...entry, closing: true } : entry)),
      );
      if (removeTimersRef.current.has(id)) return;
      const removeTimer = setTimeout(() => {
        removeTimersRef.current.delete(id);
        setEntries((prev) => prev.filter((entry) => entry.id !== id));
        setHeights((prev) => {
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }, EXIT_DURATION_MS);
      removeTimersRef.current.set(id, removeTimer);
    },
    [clearTimer],
  );

  const scheduleDismiss = useCallback(
    (id: string, delayMs: number) => {
      clearTimer(id);
      if (delayMs <= 0) {
        dismissToast(id);
        return;
      }
      timerStartRef.current.set(id, Date.now());
      const timer = setTimeout(() => dismissToast(id), delayMs);
      timersRef.current.set(id, timer);
    },
    [clearTimer, dismissToast],
  );

  const pauseAllTimers = useCallback(() => {
    const now = Date.now();
    setEntries((prev) =>
      prev.map((entry) => {
        if (entry.closing) return entry;
        const startedAt = timerStartRef.current.get(entry.id);
        if (startedAt === undefined) return entry;
        const elapsed = now - startedAt;
        clearTimer(entry.id);
        return { ...entry, remainingMs: Math.max(800, entry.remainingMs - elapsed) };
      }),
    );
  }, [clearTimer]);

  const resumeAllTimers = useCallback(() => {
    for (const entry of entriesRef.current) {
      if (entry.closing) continue;
      if (!timersRef.current.has(entry.id)) {
        scheduleDismiss(entry.id, entry.remainingMs);
      }
    }
  }, [scheduleDismiss]);

  const mountOnNextFrame = useCallback((id: string) => {
    requestAnimationFrame(() => {
      setEntries((prev) =>
        prev.map((entry) => (entry.id === id ? { ...entry, mounted: true } : entry)),
      );
    });
  }, []);

  const trimActiveEntries = useCallback(
    (list: ToastEntry[]) => {
      let activeSeen = 0;
      const toClose: string[] = [];
      const next = list.map((entry) => {
        if (entry.closing) return entry;
        activeSeen += 1;
        if (activeSeen > MAX_ACTIVE_ITEMS) {
          toClose.push(entry.id);
          return { ...entry, closing: true };
        }
        return entry;
      });
      for (const id of toClose) {
        clearTimer(id);
        if (!removeTimersRef.current.has(id)) {
          const removeTimer = setTimeout(() => {
            removeTimersRef.current.delete(id);
            setEntries((prev) => prev.filter((item) => item.id !== id));
            setHeights((prev) => {
              if (!(id in prev)) return prev;
              const copy = { ...prev };
              delete copy[id];
              return copy;
            });
          }, EXIT_DURATION_MS);
          removeTimersRef.current.set(id, removeTimer);
        }
      }
      return next;
    },
    [clearTimer],
  );

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'info', durationMs = 3600) => {
      const id = `toast-${++seqRef.current}`;
      const entry: ToastEntry = {
        id,
        kind: 'toast',
        tone,
        message,
        durationMs,
        remainingMs: durationMs,
        mounted: false,
        closing: false,
      };
      setEntries((prev) => trimActiveEntries([entry, ...prev]));
      mountOnNextFrame(id);
      if (!isExpandedRef.current) {
        scheduleDismiss(id, durationMs);
      }
    },
    [mountOnNextFrame, scheduleDismiss, trimActiveEntries],
  );

  const showNotification = useCallback(
    (
      notification: RealtimeNotification,
      onOpen?: (notification: RealtimeNotification) => void,
      durationMs = 8000,
    ) => {
      const id = `notif-${notification.id}`;
      const existingRemove = removeTimersRef.current.get(id);
      if (existingRemove) {
        clearTimeout(existingRemove);
        removeTimersRef.current.delete(id);
      }
      const entry: ToastEntry = {
        id,
        kind: 'notification',
        notification,
        onOpen,
        durationMs,
        remainingMs: durationMs,
        mounted: false,
        closing: false,
      };
      setEntries((prev) => trimActiveEntries([entry, ...prev.filter((item) => item.id !== id)]));
      mountOnNextFrame(id);
      if (!isExpandedRef.current) {
        scheduleDismiss(id, durationMs);
      }
    },
    [mountOnNextFrame, scheduleDismiss, trimActiveEntries],
  );

  const clearNotifications = useCallback(() => {
    setEntries((prev) => {
      const toRemove = prev.filter((e) => e.kind === 'notification');
      for (const item of toRemove) {
        clearTimer(item.id);
        const rt = removeTimersRef.current.get(item.id);
        if (rt) {
          clearTimeout(rt);
          removeTimersRef.current.delete(item.id);
        }
      }
      return prev.filter((e) => e.kind !== 'notification');
    });
  }, [clearTimer]);

  useEffect(() => {
    const timers = timersRef.current;
    const removeTimers = removeTimersRef.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      for (const t of removeTimers.values()) clearTimeout(t);
      removeTimers.clear();
    };
  }, []);

  const handleMouseEnter = useCallback(() => {
    setIsExpanded(true);
    pauseAllTimers();
  }, [pauseAllTimers]);

  const handleMouseLeave = useCallback(() => {
    setIsExpanded(false);
    resumeAllTimers();
  }, [resumeAllTimers]);

  const measureCard = useCallback((id: string) => (el: HTMLElement | null) => {
    if (!el) return;
    const measured = Math.ceil(el.getBoundingClientRect().height);
    if (measured <= 0) return;
    setHeights((prev) => (prev[id] === measured ? prev : { ...prev, [id]: measured }));
  }, []);

  // Compute stack depth index & expanded vertical offset across active (non-closing) entries.
  const activeEntries = useMemo(() => entries.filter((e) => !e.closing), [entries]);
  const indexById = useMemo(() => {
    const map = new Map<string, number>();
    activeEntries.forEach((e, idx) => map.set(e.id, idx));
    return map;
  }, [activeEntries]);

  const expandedOffsets = useMemo(() => {
    const map = new Map<string, number>();
    let offset = 0;
    for (const e of activeEntries) {
      map.set(e.id, offset);
      offset += (heights[e.id] ?? (e.kind === 'notification' ? 68 : 48)) + EXPAND_GAP_PX;
    }
    return map;
  }, [activeEntries, heights]);

  const totalExpandedHeight = useMemo(() => {
    let total = 0;
    for (const e of activeEntries) {
      total += (heights[e.id] ?? (e.kind === 'notification' ? 68 : 48)) + EXPAND_GAP_PX;
    }
    return Math.max(0, total - EXPAND_GAP_PX);
  }, [activeEntries, heights]);

  const value = useMemo(
    () => ({ showToast, showNotification, dismissToast, clearNotifications }),
    [showToast, showNotification, dismissToast, clearNotifications],
  );

  const visibleCount = activeEntries.length;
  const frontHeight = activeEntries[0]
    ? (heights[activeEntries[0].id] ?? (activeEntries[0].kind === 'notification' ? 68 : 48))
    : 0;
  const collapsedHeight = visibleCount > 0
    ? frontHeight + Math.min(visibleCount - 1, 2) * 11
    : 0;

  return (
    <ToastContext.Provider value={value}>
      {children}
      {entries.length > 0 && (
        <div
          className={`ayphr-toast-stack${isExpanded ? ' is-expanded' : ''}`}
          role="region"
          aria-label="Notifications"
          aria-live="polite"
          aria-atomic="false"
          style={{
            height: `${isExpanded ? totalExpandedHeight : collapsedHeight}px`,
          }}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onFocus={handleMouseEnter}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              handleMouseLeave();
            }
          }}
        >
          {entries.map((entry) => {
            const stackIndex = indexById.get(entry.id) ?? 0;
            const offset = expandedOffsets.get(entry.id) ?? 0;
            const isHiddenBehind = !entry.closing && stackIndex >= 3;
            const zIndex = entry.closing ? 1 : Math.max(1, 20 - stackIndex);

            const commonProps = {
              ref: measureCard(entry.id),
              'data-mounted': entry.mounted ? 'true' : 'false',
              'data-closing': entry.closing ? 'true' : 'false',
              'data-index': String(Math.min(stackIndex, 3)),
              'data-front': stackIndex === 0 && !entry.closing ? 'true' : 'false',
              style: {
                zIndex,
                '--toast-index': stackIndex,
                '--toast-offset': `${offset}px`,
              } as React.CSSProperties,
              'aria-hidden': isHiddenBehind || entry.closing || undefined,
            };

            if (entry.kind === 'notification') {
              const { notification, onOpen } = entry;
              return (
                <article
                  key={entry.id}
                  {...commonProps}
                  className="ayphr-toast ayphr-toast--notification"
                >
                  <span className="ayphr-toast__icon ayphr-toast__icon--notification" aria-hidden="true">
                    <IconBell size={15} strokeWidth={1.9} />
                  </span>
                  <div className="ayphr-toast__body">
                    <button
                      type="button"
                      className="ayphr-toast__title"
                      tabIndex={entry.closing || (isHiddenBehind && !isExpanded) ? -1 : undefined}
                      onClick={() => {
                        dismissToast(entry.id);
                        onOpen?.(notification);
                      }}
                      aria-label={`Open notifications: ${notification.title}`}
                    >
                      {notification.title}
                    </button>
                    <NotificationMarkdown
                      content={notification.message}
                      className="ayphr-toast__message ayphr-toast__message--markdown"
                    />
                  </div>
                  <button
                    type="button"
                    className="ayphr-toast__close"
                    aria-label="Dismiss notification"
                    tabIndex={entry.closing || (isHiddenBehind && !isExpanded) ? -1 : undefined}
                    onClick={() => dismissToast(entry.id)}
                  >
                    <IconX size={13} strokeWidth={2} />
                  </button>
                </article>
              );
            }

            return (
              <div
                key={entry.id}
                {...commonProps}
                role="status"
                className={`ayphr-toast ayphr-toast--${entry.tone}`}
              >
                <span className="ayphr-toast__icon" aria-hidden="true">
                  {entry.tone === 'success' ? (
                    <IconCheck size={14} strokeWidth={2.2} />
                  ) : entry.tone === 'error' ? (
                    <IconAlertCircle size={14} strokeWidth={2} />
                  ) : (
                    <IconInfoCircle size={14} strokeWidth={2} />
                  )}
                </span>
                <span className="ayphr-toast__message">{entry.message}</span>
                <button
                  type="button"
                  className="ayphr-toast__close"
                  aria-label="Dismiss message"
                  tabIndex={entry.closing || (isHiddenBehind && !isExpanded) ? -1 : undefined}
                  onClick={() => dismissToast(entry.id)}
                >
                  <IconX size={13} strokeWidth={2} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- context hook co-located with provider
export function useToast() {
  return useContext(ToastContext);
}
