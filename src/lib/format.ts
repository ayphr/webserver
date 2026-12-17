const COMPACT_UNITS = [
  { threshold: 1e12, suffix: 't' },
  { threshold: 1e9, suffix: 'b' },
  { threshold: 1e6, suffix: 'm' },
  { threshold: 1e3, suffix: 'k' },
] as const;

/**
 * Formats a count compactly for badges and tight spaces (e.g. `1400` -> `"1.4k"`,
 * `2300000` -> `"2.3m"`). Values below 1,000 render as exact integers.
 */
export function formatCompactCount(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (abs < 1000) {
    return `${sign}${Math.round(abs)}`;
  }

  for (let i = 0; i < COMPACT_UNITS.length; i += 1) {
    const unit = COMPACT_UNITS[i];
    if (abs >= unit.threshold) {
      const scaled = abs / unit.threshold;
      const factor = scaled < 100 ? 10 : 1;
      const rounded = Math.round(scaled * factor) / factor;

      if (rounded >= 1000 && i > 0) {
        const nextUnit = COMPACT_UNITS[i - 1];
        return `${sign}${Math.round((abs / nextUnit.threshold) * 10) / 10}${nextUnit.suffix}`;
      }

      return `${sign}${rounded}${unit.suffix}`;
    }
  }

  return `${sign}${Math.round(abs)}`;
}
