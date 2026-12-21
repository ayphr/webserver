import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDismiss } from '../../hooks/useDismiss';
import './DateTimeChip.css';

export interface DateTimeChipProps {
  /** Resolved instant to display. */
  date: Date | string | number;
  /** Whether to show the calendar date portion. Defaults to true. */
  hasDate?: boolean;
  /** Whether to show the time portion. Defaults to true. */
  hasTime?: boolean;
  /** Optional original timezone metadata (e.g. from assistant ::dt{} directives). */
  sourceTimeZone?: string;
  /** Optional locale override (primarily for SSR/tests). */
  locale?: string;
  /** Optional viewer timezone override (primarily for SSR/tests). */
  timeZone?: string;
  /** ISO string override for the <time dateTime> attribute. */
  iso?: string;
  /** Visual style preset. */
  variant?: 'inline' | 'plain';
  className?: string;
  /** Optional fallback text if `date` cannot be parsed. */
  fallbackLabel?: string;
}

const GAP = 8;
const VIEWPORT_MARGIN = 8;

type Placement = {
  left: number;
  top: number;
  placement: 'top' | 'bottom';
};

function toValidDate(value: Date | string | number): Date | null {
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getLocalTimeZone(override?: string): string {
  if (override) return override;
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function formatRelativeTime(target: Date, now: Date, locale?: string): string | null {
  try {
    const diffSeconds = Math.round((target.getTime() - now.getTime()) / 1000);
    const absSeconds = Math.abs(diffSeconds);
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });

    if (absSeconds < 45) return 'Just now';
    if (absSeconds < 3600) return rtf.format(Math.round(diffSeconds / 60), 'minute');
    if (absSeconds < 86_400) return rtf.format(Math.round(diffSeconds / 3600), 'hour');
    if (absSeconds < 86_400 * 30) return rtf.format(Math.round(diffSeconds / 86_400), 'day');
    if (absSeconds < 86_400 * 365) return rtf.format(Math.round(diffSeconds / (86_400 * 30)), 'month');
    return rtf.format(Math.round(diffSeconds / (86_400 * 365)), 'year');
  } catch {
    return null;
  }
}

function getShortZoneLabel(date: Date, timeZone: string, locale?: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat(locale, {
      timeZone,
      timeZoneName: 'short',
    }).formatToParts(date);
    return parts.find((part) => part.type === 'timeZoneName')?.value ?? null;
  } catch {
    return null;
  }
}

function formatShortDisplay(
  date: Date,
  options: { hasDate: boolean; hasTime: boolean; locale?: string; timeZone?: string; now: Date },
): string {
  const { hasDate, hasTime, locale, timeZone, now } = options;

  let sameYear = true;
  if (hasDate) {
    try {
      const yearFmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', ...(timeZone ? { timeZone } : {}) });
      sameYear = yearFmt.format(date) === yearFmt.format(now);
    } catch {
      sameYear = date.getFullYear() === now.getFullYear();
    }
  }

  const fmtOptions: Intl.DateTimeFormatOptions = {
    ...(timeZone ? { timeZone } : {}),
    ...(hasDate ? { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) } : {}),
    ...(hasTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  };

  return new Intl.DateTimeFormat(locale, fmtOptions).format(date);
}

function formatFullDisplay(
  date: Date,
  options: { hasDate: boolean; hasTime: boolean; locale?: string; timeZone?: string },
): string {
  const { hasDate, hasTime, locale, timeZone } = options;
  const fmtOptions: Intl.DateTimeFormatOptions = {
    ...(timeZone ? { timeZone } : {}),
    ...(hasDate ? { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' } : {}),
    ...(hasTime ? { hour: 'numeric', minute: '2-digit', second: '2-digit' } : {}),
  };
  return new Intl.DateTimeFormat(locale, fmtOptions).format(date);
}

export const DateTimeChip = ({
  date,
  hasDate = true,
  hasTime = true,
  sourceTimeZone,
  locale,
  timeZone,
  iso,
  variant = 'inline',
  className = '',
  fallbackLabel,
}: DateTimeChipProps) => {
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement | null>(null);

  const resolvedDate = useMemo(() => toValidDate(date), [date]);
  const now = useMemo(() => new Date(), []);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setPlacement(null);
  }, []);

  useDismiss(null, closeMenu, {
    enabled: open,
    isInside: (target) => Boolean(
      triggerRef.current?.contains(target) || menuRef.current?.contains(target),
    ),
  });

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !menuRef.current) return;

    const anchor = triggerRef.current.getBoundingClientRect();
    const { width, height } = menuRef.current.getBoundingClientRect();

    const spaceBelow = window.innerHeight - (anchor.top + anchor.height) - GAP - VIEWPORT_MARGIN;
    const spaceAbove = anchor.top - GAP - VIEWPORT_MARGIN;
    const placeBelow = spaceBelow >= height || spaceAbove < height;

    const top = placeBelow
      ? anchor.top + anchor.height + GAP
      : Math.max(VIEWPORT_MARGIN, anchor.top - GAP - height);
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, anchor.left),
      Math.max(VIEWPORT_MARGIN, window.innerWidth - VIEWPORT_MARGIN - width),
    );

    setPlacement({
      left,
      top,
      placement: placeBelow ? 'bottom' : 'top',
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleDismiss = () => closeMenu();
    window.addEventListener('scroll', handleDismiss, true);
    window.addEventListener('resize', handleDismiss);
    return () => {
      window.removeEventListener('scroll', handleDismiss, true);
      window.removeEventListener('resize', handleDismiss);
    };
  }, [open, closeMenu]);

  if (!resolvedDate) {
    return fallbackLabel ? <span className={`dt-chip dt-chip--${variant} ${className}`}>{fallbackLabel}</span> : null;
  }

  const localTz = getLocalTimeZone(timeZone);
  const shortText = formatShortDisplay(resolvedDate, { hasDate, hasTime, locale, timeZone, now });
  const fullText = formatFullDisplay(resolvedDate, { hasDate, hasTime, locale, timeZone });
  const relativeText = hasDate ? formatRelativeTime(resolvedDate, now, locale) : null;
  const localZoneShort = getShortZoneLabel(resolvedDate, localTz, locale);
  const localTzLabel = localZoneShort && !localTz.includes(localZoneShort)
    ? `${localTz} (${localZoneShort})`
    : localTz;
  const utcText = hasDate && hasTime
    ? new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(resolvedDate)
    : null;
  const showSourceTz = Boolean(
    sourceTimeZone && sourceTimeZone !== localTz && sourceTimeZone.toUpperCase() !== 'UTC',
  );
  const isoValue = iso ?? (hasDate && hasTime ? resolvedDate.toISOString() : undefined);

  const menu = open && typeof document !== 'undefined'
    ? createPortal(
      <div
        ref={menuRef}
        id={menuId}
        className="dt-chip__menu"
        role="dialog"
        aria-label="Date and time details"
        data-placement={placement?.placement ?? 'bottom'}
        style={
          placement
            ? { left: placement.left, top: placement.top }
            : { left: 0, top: 0, visibility: 'hidden' }
        }
      >
        <div className="dt-chip__menu-primary">
          <span className="dt-chip__menu-full">{fullText}</span>
          {relativeText && <span className="dt-chip__menu-relative">{relativeText}</span>}
        </div>
        <dl className="dt-chip__menu-rows">
          <div className="dt-chip__menu-row">
            <dt>Local</dt>
            <dd>{localTzLabel}</dd>
          </div>
          {utcText && (
            <div className="dt-chip__menu-row">
              <dt>UTC</dt>
              <dd>{utcText}</dd>
            </div>
          )}
          {showSourceTz && sourceTimeZone && (
            <div className="dt-chip__menu-row">
              <dt>Source</dt>
              <dd>{sourceTimeZone}</dd>
            </div>
          )}
          {isoValue && (
            <div className="dt-chip__menu-row">
              <dt>ISO</dt>
              <dd className="dt-chip__menu-mono">{isoValue}</dd>
            </div>
          )}
        </dl>
      </div>,
      document.body,
    )
    : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`dt-chip dt-chip--${variant}${className ? ` ${className}` : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (open) closeMenu();
          else setOpen(true);
        }}
      >
        <time dateTime={isoValue}>{shortText}</time>
      </button>
      {menu}
    </>
  );
};
