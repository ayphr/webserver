export type AssistantDateTimeAttrs = {
  date?: string;
  time?: string;
  tz: string;
};

export type FormattedAssistantDateTime = {
  text: string;
  iso?: string;
  title: string;
};

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;
const OFFSET_TZ_RE = /^(?:UTC|GMT)?([+-])(\d{1,2})(?::?(\d{2}))?$/i;
const ATTR_RE = /\b(date|time|tz|timezone)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/gi;

/** Matches inline ::dt{...} custom markdown tokens. */
export const DATETIME_TOKEN_PATTERN = /::dt\{([^}]*)\}/g;

function normalizeTimeZone(raw?: string): string {
  const value = raw?.trim();
  if (!value || value.toUpperCase() === 'Z' || value.toUpperCase() === 'UTC' || value.toUpperCase() === 'GMT') {
    return 'UTC';
  }
  const offsetMatch = OFFSET_TZ_RE.exec(value);
  if (offsetMatch) return value;
  try {
    // Validate IANA timezone identifier.
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date(0));
    return value;
  } catch {
    return 'UTC';
  }
}

export function parseDateTimeAttrs(rawAttrs: string): AssistantDateTimeAttrs | null {
  let date: string | undefined;
  let time: string | undefined;
  let tzRaw: string | undefined;

  ATTR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ATTR_RE.exec(rawAttrs)) !== null) {
    const key = match[1]!.toLowerCase();
    const value = (match[2] ?? match[3] ?? match[4] ?? '').trim();
    if (!value) continue;
    if (key === 'date' && DATE_RE.test(value)) {
      date = value;
    } else if (key === 'time' && TIME_RE.test(value)) {
      time = value;
    } else if (key === 'tz' || key === 'timezone') {
      tzRaw = value;
    }
  }

  if (!date && !time) return null;
  return {
    ...(date ? { date } : {}),
    ...(time ? { time } : {}),
    tz: normalizeTimeZone(tzRaw),
  };
}

function getTimeZoneOffsetMs(utcMs: number, tz: string): number {
  if (tz === 'UTC') return 0;

  const offsetMatch = OFFSET_TZ_RE.exec(tz);
  if (offsetMatch) {
    const sign = offsetMatch[1] === '-' ? -1 : 1;
    const hours = Number(offsetMatch[2]);
    const minutes = Number(offsetMatch[3] ?? '0');
    return sign * (hours * 60 + minutes) * 60_000;
  }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date(utcMs));

  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  const hour = map.hour === 24 ? 0 : (map.hour ?? 0);
  const asUtc = Date.UTC(
    map.year ?? 1970,
    (map.month ?? 1) - 1,
    map.day ?? 1,
    hour,
    map.minute ?? 0,
    map.second ?? 0,
  );
  return asUtc - utcMs;
}

function getTodayInTimeZone(tz: string, now: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz === 'UTC' || OFFSET_TZ_RE.test(tz) ? 'UTC' : tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(OFFSET_TZ_RE.test(tz) ? new Date(now.getTime() + getTimeZoneOffsetMs(now.getTime(), tz)) : now);

  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  return {
    year: map.year ?? now.getUTCFullYear(),
    month: map.month ?? now.getUTCMonth() + 1,
    day: map.day ?? now.getUTCDate(),
  };
}

export function resolveZonedDate(attrs: AssistantDateTimeAttrs, now: Date = new Date()): Date | null {
  let year: number;
  let month: number;
  let day: number;
  let hour = 12;
  let minute = 0;
  let second = 0;

  if (attrs.date) {
    const dm = DATE_RE.exec(attrs.date);
    if (!dm) return null;
    year = Number(dm[1]);
    month = Number(dm[2]);
    day = Number(dm[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  } else {
    const today = getTodayInTimeZone(attrs.tz, now);
    year = today.year;
    month = today.month;
    day = today.day;
  }

  if (attrs.time) {
    const tm = TIME_RE.exec(attrs.time);
    if (!tm) return null;
    hour = Number(tm[1]);
    minute = Number(tm[2]);
    second = Number(tm[3] ?? '0');
    if (hour > 23 || minute > 59 || second > 59) return null;
  }

  const guessUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const offset = getTimeZoneOffsetMs(guessUtc, attrs.tz);
  const adjustedUtc = guessUtc - offset;
  // Refine once for DST transitions.
  const refinedOffset = getTimeZoneOffsetMs(adjustedUtc, attrs.tz);
  const finalDate = new Date(guessUtc - refinedOffset);
  return Number.isNaN(finalDate.getTime()) ? null : finalDate;
}

export function formatAssistantDateTime(
  attrs: AssistantDateTimeAttrs,
  options?: { locale?: string; timeZone?: string; now?: Date },
): FormattedAssistantDateTime | null {
  const instant = resolveZonedDate(attrs, options?.now);
  if (!instant) return null;

  const hasDate = Boolean(attrs.date);
  const hasTime = Boolean(attrs.time);
  const formatOptions: Intl.DateTimeFormatOptions = {
    ...(options?.timeZone ? { timeZone: options.timeZone } : {}),
    ...(hasDate ? { month: 'short', day: 'numeric', year: 'numeric' } : {}),
    ...(hasTime ? { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' } : {}),
  };

  const text = new Intl.DateTimeFormat(options?.locale, formatOptions).format(instant);
  const sourceLabel = [attrs.date, attrs.time, attrs.tz].filter(Boolean).join(' ');
  return {
    text,
    iso: hasDate && hasTime ? instant.toISOString() : attrs.date ?? attrs.time,
    title: `Source: ${sourceLabel} (shown in your local timezone)`,
  };
}

type MdastNode = {
  type: string;
  value?: string;
  children?: MdastNode[];
  data?: Record<string, unknown>;
};

const SKIP_TYPES = new Set(['code', 'inlineCode', 'html']);

function transformNode(node: MdastNode): void {
  if (!node.children || SKIP_TYPES.has(node.type)) return;

  const nextChildren: MdastNode[] = [];
  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('::dt{')) {
      let lastIndex = 0;
      DATETIME_TOKEN_PATTERN.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = DATETIME_TOKEN_PATTERN.exec(child.value)) !== null) {
        const parsed = parseDateTimeAttrs(match[1] ?? '');
        if (!parsed) continue;
        if (match.index > lastIndex) {
          nextChildren.push({ type: 'text', value: child.value.slice(lastIndex, match.index) });
        }
        nextChildren.push({
          type: 'ayphrDateTime',
          data: {
            hName: 'ayphr-datetime',
            hProperties: {
              ...(parsed.date ? { 'data-date': parsed.date } : {}),
              ...(parsed.time ? { 'data-time': parsed.time } : {}),
              'data-tz': parsed.tz,
            },
          },
        });
        lastIndex = match.index + match[0].length;
      }
      if (lastIndex === 0) {
        nextChildren.push(child);
      } else if (lastIndex < child.value.length) {
        nextChildren.push({ type: 'text', value: child.value.slice(lastIndex) });
      }
    } else {
      transformNode(child);
      nextChildren.push(child);
    }
  }
  node.children = nextChildren;
}

/**
 * Remark plugin that transforms inline ::dt{date="..." time="..." tz="..."}
 * directives into custom <ayphr-datetime> nodes rendered in the user's local timezone.
 */
export function remarkAssistantDateTime() {
  return (tree: MdastNode) => {
    transformNode(tree);
  };
}
