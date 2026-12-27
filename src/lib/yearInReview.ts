import type { TeamYearInReviewPayload } from '@common';
import { STORAGE_KEYS, readJson, writeJson } from './storage';

type DismissedMap = Record<string, boolean>;

export function getActiveYearInReviewYear(date: Date = new Date(), search = ''): number | null {
  const params = new URLSearchParams(search || (typeof window !== 'undefined' ? window.location.search : ''));
  const override = params.get('wrapped');
  if (override) {
    const parsed = Number.parseInt(override, 10);
    if (Number.isFinite(parsed) && parsed >= 2020 && parsed <= 2100) {
      return parsed;
    }
  }

  const month = date.getMonth(); // 0 = Jan, 11 = Dec
  const day = date.getDate();
  if (month === 11 && day >= 20) return date.getFullYear();
  if (month === 0 && day <= 10) return date.getFullYear() - 1;
  return null;
}

export function isYearInReviewDismissed(year: number): boolean {
  const map = readJson<DismissedMap>(STORAGE_KEYS.yearInReviewDismissed, 'local');
  return Boolean(map?.[String(year)]);
}

export function dismissYearInReview(year: number): void {
  const map = readJson<DismissedMap>(STORAGE_KEYS.yearInReviewDismissed, 'local') ?? {};
  map[String(year)] = true;
  writeJson(STORAGE_KEYS.yearInReviewDismissed, map, 'local');
}

export function formatMonthLabel(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return monthKey;
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatMonthShort(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return monthKey;
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString(undefined, {
    month: 'short',
    timeZone: 'UTC',
  });
}

export function buildYearInReviewShareText(
  data: TeamYearInReviewPayload,
  formatTemp: (valueC: number, options?: { short?: boolean; space?: boolean }) => string,
): string {
  const lines = [
    `${data.teamName} — ${data.year} Year in Review on Ayphr`,
    `Data points: ${data.totalDataPoints.toLocaleString()} across ${data.activeDays} active days`,
  ];
  if (data.metrics.temperature.max) {
    lines.push(`Highest temp: ${formatTemp(data.metrics.temperature.max.value)}`);
  }
  if (data.metrics.temperature.min) {
    lines.push(`Lowest temp: ${formatTemp(data.metrics.temperature.min.value)}`);
  }
  if (data.topDevice) {
    lines.push(`Top device: ${data.topDevice.name ?? `Device ${data.topDevice.serial}`} (${data.topDevice.sharePct}%)`);
  }
  return lines.join('\n');
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function renderYearInReviewPoster(
  data: TeamYearInReviewPayload,
  formatTemp: (valueC: number, options?: { short?: boolean; space?: boolean }) => string,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    const width = 1080;
    const height = 1350;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      resolve(null);
      return;
    }

    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#0e0f11');
    bg.addColorStop(0.55, '#111214');
    bg.addColorStop(1, '#141518');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const glow = ctx.createRadialGradient(220, 180, 40, 220, 180, 560);
    glow.addColorStop(0, 'rgba(237, 237, 237, 0.055)');
    glow.addColorStop(1, 'rgba(237, 237, 237, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#8b8b93';
    ctx.font = '500 24px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText('ayphr · year in review', 84, 112);

    ctx.fillStyle = '#ededed';
    ctx.font = '500 96px "Ayphr Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText(String(data.year), 84, 214);

    ctx.fillStyle = '#b4b4ba';
    ctx.font = '400 38px "Ayphr Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText(data.teamName.slice(0, 32), 84, 274);

    const card = (x: number, y: number, w: number, h: number, label: string, value: string, sub?: string) => {
      drawRoundedRect(ctx, x, y, w, h, 20);
      ctx.fillStyle = '#16171a';
      ctx.fill();
      ctx.strokeStyle = 'rgba(237, 237, 237, 0.08)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#8b8b93';
      ctx.font = '400 22px "Ayphr Sans", system-ui, -apple-system, sans-serif';
      ctx.fillText(label, x + 32, y + 48);

      ctx.fillStyle = '#ededed';
      ctx.font = '500 52px "Ayphr Sans", system-ui, -apple-system, sans-serif';
      ctx.fillText(value, x + 32, y + 114);

      if (sub) {
        ctx.fillStyle = '#a1a1a6';
        ctx.font = '400 22px "Ayphr Sans", system-ui, -apple-system, sans-serif';
        ctx.fillText(sub.slice(0, 34), x + 32, y + 156);
      }
    };

    card(
      84,
      340,
      912,
      192,
      'Total data points',
      data.totalDataPoints.toLocaleString(),
      `${data.activeDays} active days · ${data.avgPerDay.toLocaleString()}/day avg`,
    );

    card(
      84,
      564,
      440,
      192,
      'Highest temp',
      data.metrics.temperature.max ? formatTemp(data.metrics.temperature.max.value) : '—',
      data.metrics.temperature.max?.deviceName ?? (data.metrics.temperature.max ? `Device ${data.metrics.temperature.max.deviceSerial}` : undefined),
    );
    card(
      556,
      564,
      440,
      192,
      'Lowest temp',
      data.metrics.temperature.min ? formatTemp(data.metrics.temperature.min.value) : '—',
      data.metrics.temperature.min?.deviceName ?? (data.metrics.temperature.min ? `Device ${data.metrics.temperature.min.deviceSerial}` : undefined),
    );

    card(
      84,
      788,
      440,
      192,
      'Top device',
      data.topDevice ? (data.topDevice.name ?? `#${data.topDevice.serial}`).slice(0, 12) : '—',
      data.topDevice ? `${data.topDevice.sharePct}% of team data` : undefined,
    );
    card(
      556,
      788,
      440,
      192,
      'Pressure range',
      data.metrics.airPressure.min && data.metrics.airPressure.max
        ? `${Math.round(data.metrics.airPressure.min.value)}–${Math.round(data.metrics.airPressure.max.value)}`
        : '—',
      'hPa recorded',
    );

    card(
      84,
      1012,
      912,
      168,
      'Platform activity',
      `${data.activity.savedQueries} queries · ${data.activity.savedForecasts} forecasts`,
      `${data.activity.alertsConfigured} alerts · ${data.activity.creditsSpent.toLocaleString()} credits · ${data.activity.membersCount} members`,
    );

    ctx.fillStyle = '#76767d';
    ctx.font = '400 22px "JetBrains Mono", ui-monospace, monospace';
    ctx.fillText('ayphr.com', 84, 1272);

    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}
