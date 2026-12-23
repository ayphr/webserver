import { useEffect, useState } from 'react';
import { realtimeStream, type RealtimeConnectionStatus } from '../../lib/realtimeStream';
import './LiveStatusIndicator.css';

const LABELS: Record<RealtimeConnectionStatus, string> = {
  connected: 'Live',
  connecting: 'Connecting…',
  disconnected: 'Reconnecting',
};

export function LiveStatusIndicator({ compact = false }: { compact?: boolean }) {
  const [status, setStatus] = useState<RealtimeConnectionStatus>(() =>
    realtimeStream.getConnectionStatus(),
  );

  useEffect(() => {
    return realtimeStream.onConnectionChange(setStatus);
  }, []);

  return (
    <span
      className={`live-status live-status--${status}${compact ? ' live-status--compact' : ''}`}
      role="status"
      aria-live="polite"
      title={`Realtime connection: ${LABELS[status]}`}
    >
      <span className="live-status__dot" aria-hidden="true" />
      {!compact && <span className="live-status__label">{LABELS[status]}</span>}
    </span>
  );
}
