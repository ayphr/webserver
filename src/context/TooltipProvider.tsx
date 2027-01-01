import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { TooltipContext, type TooltipOptions } from './TooltipContext';
import './Tooltip.css';

const GAP = 8;
const VIEWPORT_MARGIN = 8;
const TOOLTIP_DELAY = 320;
const WARM_WINDOW_MS = 260;

interface TooltipState {
  content: ReactNode;
  anchor: TooltipOptions['anchor'];
  anchorElement?: HTMLElement | null;
}

interface TooltipPlacement {
  left: number;
  top: number;
  placement: 'top' | 'bottom';
}

export const TooltipProvider = ({ children }: { children: ReactNode }) => {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [placement, setPlacement] = useState<TooltipPlacement | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastClosedAtRef = useRef<number>(0);

  const clearTimers = useCallback(() => {
    if (showTimerRef.current) {
      clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const hideTooltip = useCallback(() => {
    clearTimers();
    setIsVisible((prev) => {
      if (prev) lastClosedAtRef.current = Date.now();
      return false;
    });
    hideTimerRef.current = setTimeout(() => {
      setTooltip(null);
      setPlacement(null);
      hideTimerRef.current = null;
    }, 120);
  }, [clearTimers]);

  const showTooltip = useCallback(({ content, anchor, anchorElement }: TooltipOptions) => {
    clearTimers();
    const isWarm = isVisible || (Date.now() - lastClosedAtRef.current < WARM_WINDOW_MS);
    const delay = isWarm ? 0 : TOOLTIP_DELAY;

    const reveal = () => {
      setTooltip({ content, anchor, anchorElement });
      setPlacement(null);
    };

    if (delay === 0) {
      reveal();
    } else {
      showTimerRef.current = setTimeout(() => {
        reveal();
        showTimerRef.current = null;
      }, delay);
    }
  }, [clearTimers, isVisible]);

  useLayoutEffect(() => {
    if (!tooltip || placement || !tooltipRef.current) return;

    const element = tooltipRef.current;
    const { width, height } = element.getBoundingClientRect();
    const { top, left, width: anchorWidth, height: anchorHeight } = tooltip.anchor;

    const spaceAbove = top - GAP - VIEWPORT_MARGIN;
    const spaceBelow = window.innerHeight - (top + anchorHeight) - GAP - VIEWPORT_MARGIN;
    const placeAbove = spaceAbove >= height || spaceBelow < height;

    const placedTop = placeAbove ? top - GAP - height : top + anchorHeight + GAP;
    const placedLeft = Math.min(
      Math.max(left + anchorWidth / 2, VIEWPORT_MARGIN + width / 2),
      window.innerWidth - VIEWPORT_MARGIN - width / 2
    );

    setPlacement({
      left: placedLeft,
      top: placedTop,
      placement: placeAbove ? 'top' : 'bottom',
    });
    setIsVisible(true);
  }, [tooltip, placement]);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  useEffect(() => {
    if (!tooltip) return;

    const handle = () => hideTooltip();
    window.addEventListener('scroll', handle, true);
    window.addEventListener('resize', handle);

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hideTooltip();
    };
    window.addEventListener('keydown', handleKey);

    let observer: MutationObserver | null = null;
    if (tooltip.anchorElement) {
      const anchor = tooltip.anchorElement;
      if (!anchor.isConnected) {
        hideTooltip();
      } else {
        observer = new MutationObserver(() => {
          if (!anchor.isConnected) {
            hideTooltip();
          }
        });
        observer.observe(document.body, { childList: true, subtree: true });
      }
    }

    return () => {
      window.removeEventListener('scroll', handle, true);
      window.removeEventListener('resize', handle);
      window.removeEventListener('keydown', handleKey);
      observer?.disconnect();
    };
  }, [tooltip, hideTooltip]);

  const tooltipContextValue = useMemo(() => {
    return {
      showTooltip,
      hideTooltip,
    };
  }, [showTooltip, hideTooltip]);

  return (
    <TooltipContext.Provider value={tooltipContextValue}>
      {children}
      <div
        ref={tooltipRef}
        id="ayphr-tooltip"
        className={`ayphr-tooltip${isVisible && placement ? ' ayphr-tooltip--visible' : ''}`}
        data-placement={placement?.placement}
        style={placement ? { left: placement.left, top: placement.top } : undefined}
        role="tooltip"
        hidden={!tooltip}
      >
        {tooltip?.content}
      </div>
    </TooltipContext.Provider>
  );
};
