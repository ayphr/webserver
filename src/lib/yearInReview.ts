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
    bg.addColorStop(0, '#09111f');
    bg.addColorStop(0.52, '#0f2238');
    bg.addColorStop(1, '#102f2b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const glow1 = ctx.createRadialGradient(200, 220, 40, 200, 220, 460);
    glow1.addColorStop(0, 'rgba(74, 222, 128, 0.25)');
    glow1.addColorStop(1, 'rgba(74, 222, 128, 0)');
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, width, height);

    const glow2 = ctx.createRadialGradient(900, 1080, 40, 900, 1080, 520);
    glow2.addColorStop(0, 'rgba(96, 165, 250, 0.22)');
    glow2.addColorStop(1, 'rgba(96, 165, 250, 0)');
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#4ade80';
    ctx.font = '700 28px system-ui, -apple-system, sans-serif';
    ctx.fillText('AYPHR · YEAR IN REVIEW', 84, 112);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 96px system-ui, -apple-system, sans-serif';
    ctx.fillText(String(data.year), 84, 214);

    ctx.fillStyle = 'rgba(248, 250, 252, 0.78)';
    ctx.font = '600 40px system-ui, -apple-system, sans-serif';
    ctx.fillText(data.teamName.slice(0, 32), 84, 274);

    const card = (x: number, y: number, w: number, h: number, label: string, value: string, sub?: string) => {
      drawRoundedRect(ctx, x, y, w, h, 24);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = 'rgba(248, 250, 252, 0.65)';
      ctx.font = '600 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(label.toUpperCase(), x + 32, y + 48);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 54px system-ui, -apple-system, sans-serif';
      ctx.fillText(value, x + 32, y + 114);

      if (sub) {
        ctx.fillStyle = '#4ade80';
        ctx.font = '500 24px system-ui, -apple-system, sans-serif';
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

    ctx.fillStyle = 'rgba(248, 250, 252, 0.5)';
    ctx.font = '500 24px system-ui, -apple-system, sans-serif';
    ctx.fillText('ayphr.com', 84, 1272);

    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}
