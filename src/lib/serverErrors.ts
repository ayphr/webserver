export interface AppBannerError {
  id: string;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

type ServerErrorListener = (error: AppBannerError | null) => void;

let activeError: AppBannerError | null = null;
let sequence = 0;
const listeners = new Set<ServerErrorListener>();

function notify() {
  for (const listener of listeners) {
    listener(activeError);
  }
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  return (error as { name?: string }).name === 'AbortError';
}

export function reportServerError(
  error: Omit<AppBannerError, 'id'> & { id?: string },
): string {
  const title = error.title.trim() || 'Server error';
  const message = error.message.trim() || 'Something went wrong. Please try again.';

  if (activeError && activeError.title === title && activeError.message === message) {
    return activeError.id;
  }

  sequence += 1;
  const id = error.id ?? `server-error-${sequence}`;
  activeError = {
    id,
    title,
    message,
    ...(error.actionLabel ? { actionLabel: error.actionLabel } : {}),
    ...(error.onAction ? { onAction: error.onAction } : {}),
  };
  notify();
  return id;
}

export function dismissServerError(id?: string): void {
  if (!activeError) return;
  if (id && activeError.id !== id) return;
  activeError = null;
  notify();
}

export function clearServerErrors(): void {
  if (!activeError) return;
  activeError = null;
  notify();
}

export function getActiveServerError(): AppBannerError | null {
  return activeError;
}

export function subscribeServerErrors(listener: ServerErrorListener): () => void {
  listeners.add(listener);
  listener(activeError);
  return () => {
    listeners.delete(listener);
  };
}
