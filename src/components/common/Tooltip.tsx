import { cloneElement, isValidElement, useEffect } from 'react';
import type { FocusEvent, MouseEvent, ReactElement, ReactNode } from 'react';
import { useTooltip } from '../../context';
import '../../context/Tooltip.css';

export interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  disabled?: boolean;
}

/** Shared with TooltipProvider so the anchor can reference the rendered tooltip. */
const TOOLTIP_ID = 'ayphr-tooltip';

export const Tooltip = ({ content, children, disabled = false }: TooltipProps) => {
  const { showTooltip, hideTooltip } = useTooltip();

  useEffect(() => {
    if (disabled) hideTooltip();
  }, [disabled, hideTooltip]);

  const handleMouseEnter = (event: MouseEvent<HTMLElement>) => {
    if (disabled) return;
    showTooltip({ content, anchor: event.currentTarget.getBoundingClientRect(), anchorElement: event.currentTarget });
  };

  const handleFocus = (event: FocusEvent<HTMLElement>) => {
    if (disabled) return;
    showTooltip({ content, anchor: event.currentTarget.getBoundingClientRect(), anchorElement: event.currentTarget });
  };

  const target = !disabled && isValidElement(children)
    ? (() => {
      const child = children as ReactElement<Record<string, unknown>>;
      return cloneElement(child, {
        'aria-describedby': [child.props['aria-describedby'], TOOLTIP_ID]
          .filter(Boolean)
          .join(' '),
      });
    })()
    : children;

  return (
    <span
      className="ayphr-tooltip-target"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={disabled ? undefined : hideTooltip}
      onPointerDown={disabled ? undefined : hideTooltip}
      onFocus={handleFocus}
      onBlur={disabled ? undefined : hideTooltip}
    >
      {target}
    </span>
  );
};
