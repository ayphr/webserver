import type { CSSProperties } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import './AssistantActivityDots.css';

type AssistantActivityDotsProps = {
  size?: number;
};

export const AssistantActivityDots = ({ size = 16 }: AssistantActivityDotsProps) => {
  const prefersReducedMotion = usePrefersReducedMotion();

  return (
    <span
      className={`assistant-activity-dots${prefersReducedMotion ? ' assistant-activity-dots--reduced' : ''}`}
      style={{ width: size, height: size } satisfies CSSProperties}
      aria-hidden="true"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <span
          key={index}
          className="assistant-activity-dots__dot"
          style={{ animationDelay: `${Math.floor(index / 2) * 0.12}s` }}
        />
      ))}
    </span>
  );
};
