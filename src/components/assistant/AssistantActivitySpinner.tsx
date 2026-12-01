import type { CSSProperties } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import './AssistantActivitySpinner.css';

type AssistantActivitySpinnerProps = {
  size?: number;
};

export const AssistantActivitySpinner = ({ size = 16 }: AssistantActivitySpinnerProps) => {
  const prefersReducedMotion = usePrefersReducedMotion();

  return (
    <span
      className={`assistant-activity-spinner${prefersReducedMotion ? ' assistant-activity-spinner--reduced' : ''}`}
      style={{ width: size, height: size } satisfies CSSProperties}
      aria-hidden="true"
    />
  );
};
