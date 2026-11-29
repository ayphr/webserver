import { useRef, useState } from 'react';
import { useDismiss } from '../../hooks/useDismiss';
import { formatTokenCount, type AssistantContextUsage } from '@common';
import '../common/Select.css';
import './ContextGauge.css';

export interface ContextGaugeProps {
  usage?: AssistantContextUsage;
  onCompact: () => void;
  disabled?: boolean;
}

const RADIUS = 8;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const levelFor = (ratio: number): 'low' | 'medium' | 'high' =>
  ratio >= 0.9 ? 'high' : ratio >= 0.7 ? 'medium' : 'low';

export const ContextGauge = ({ usage, onCompact, disabled = false }: ContextGaugeProps) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  useDismiss(containerRef, () => setOpen(false), { enabled: open });

  const ratio = Math.max(0, Math.min(1, usage?.ratio ?? 0));
  const level = levelFor(ratio);
  const percent = Math.round(ratio * 100);

  return (
    <div className="context-gauge" ref={containerRef}>
      <button
        type="button"
        className={`context-gauge__trigger context-gauge__trigger--${level}`}
        aria-label={`Context usage ${percent} percent. Open details.`}
        aria-expanded={open}
        aria-controls="context-gauge-details"
        disabled={!usage}
        onClick={() => setOpen((value) => !value)}
      >
        <svg className="context-gauge__ring" viewBox="0 0 20 20" aria-hidden="true">
          <circle className="context-gauge__track" cx="10" cy="10" r={RADIUS} />
          <circle
            className="context-gauge__fill"
            cx="10"
            cy="10"
            r={RADIUS}
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - ratio)}
          />
        </svg>
      </button>

      {open && usage && (
        <div
          id="context-gauge-details"
          className="select__menu context-gauge__menu"
          role="group"
          aria-label="Context usage details"
        >
          <div className="context-gauge__header">
            <span className="context-gauge__title">Context</span>
            <span className={`context-gauge__percent context-gauge__percent--${level}`}>
              {percent}%
            </span>
          </div>

          <p className="context-gauge__summary">
            {formatTokenCount(usage.usedTokens)} / {formatTokenCount(usage.budgetTokens)} tokens
          </p>

          <button
            type="button"
            className="select__item context-gauge__action"
            disabled={disabled}
            onClick={() => {
              onCompact();
              setOpen(false);
            }}
          >
            Compact now
          </button>
        </div>
      )}
    </div>
  );
};
