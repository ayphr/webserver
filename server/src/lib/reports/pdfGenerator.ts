import PDFDocument from 'pdfkit';
import type { ReportSection } from '@common';

export type ReportMetricSeries = {
  key: string;
  label: string;
  unit?: string;
  count: number;
  min: number;
  avg: number;
  max: number;
  latest: number;
  /** Up to ~60 sampled points ordered oldest -> newest for the vector trend chart. */
  samples: Array<{ t: number; v: number }>;
};

export type ReportDeviceData = {
  serial: number;
  name: string;
  online: boolean;
  lastUploadAt?: Date | null;
  totalPointsInPeriod: number;
  estimatedUptimePct: number;
  metrics: ReportMetricSeries[];
};

export type ReportAlertData = {
  id: string;
  name: string;
  serial: number;
  deviceName: string;
  kind: 'threshold' | 'connectivity';
  firing: boolean;
  enabled: boolean;
  lastTriggeredAt?: Date | null;
  repeatIntervalMinutes: number;
};

export type GeneratedReportData = {
  reportName: string;
  teamName: string;
  timezone: string;
  periodStart: Date;
  periodEnd: Date;
  generatedAt: Date;
  sections: ReportSection[];
  devices: ReportDeviceData[];
  alerts: ReportAlertData[];
  totalReadings: number;
};

const COLORS = {
  ink: '#111827',
  muted: '#6b7280',
  border: '#e5e7eb',
  surface: '#f9fafb',
  accent: '#18181b',
  line: '#2563eb',
  ok: '#15803d',
  warn: '#b45309',
  danger: '#b91c1c',
  grid: '#f3f4f6',
};

const PAGE_MARGIN = 48;
const CONTENT_WIDTH = 595.28 - PAGE_MARGIN * 2; // A4 width = 595.28pt

function formatDateTime(date: Date | null | undefined, timeZone: string): string {
  if (!date) return 'Never';
  try {
    return new Intl.DateTimeFormat('en-AU', {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1000) return n.toLocaleString('en-AU', { maximumFractionDigits: 1 });
  return n.toFixed(Math.abs(n) >= 10 ? 1 : 2);
}

function ensureSpace(doc: PDFKit.PDFDocument, neededHeight: number): void {
  const bottomLimit = doc.page.height - PAGE_MARGIN - 24;
  if (doc.y + neededHeight > bottomLimit) {
    doc.addPage();
  }
}

function drawSectionHeader(doc: PDFKit.PDFDocument, title: string, subtitle?: string): void {
  ensureSpace(doc, 48);
  const y = doc.y;
  doc.font('Helvetica-Bold').fontSize(13).fillColor(COLORS.ink).text(title, PAGE_MARGIN, y);
  if (subtitle) {
    doc.font('Helvetica').fontSize(8.5).fillColor(COLORS.muted).text(subtitle, PAGE_MARGIN, doc.y + 2);
  }
  const lineY = doc.y + 6;
  doc.moveTo(PAGE_MARGIN, lineY).lineTo(PAGE_MARGIN + CONTENT_WIDTH, lineY).lineWidth(0.75).strokeColor(COLORS.border).stroke();
  doc.y = lineY + 12;
}

function drawKpiRow(
  doc: PDFKit.PDFDocument,
  kpis: Array<{ label: string; value: string; sub?: string }>,
): void {
  ensureSpace(doc, 68);
  const gap = 10;
  const cardW = (CONTENT_WIDTH - gap * (kpis.length - 1)) / kpis.length;
  const cardH = 56;
  const startY = doc.y;

  kpis.forEach((kpi, idx) => {
    const x = PAGE_MARGIN + idx * (cardW + gap);
    doc.roundedRect(x, startY, cardW, cardH, 4).fillAndStroke(COLORS.surface, COLORS.border);
    doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(kpi.label.toUpperCase(), x + 10, startY + 10, {
      width: cardW - 20,
      ellipsis: true,
    });
    doc.font('Helvetica-Bold').fontSize(16).fillColor(COLORS.ink).text(kpi.value, x + 10, startY + 23, {
      width: cardW - 20,
      ellipsis: true,
    });
    if (kpi.sub) {
      doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(kpi.sub, x + 10, startY + 42, {
        width: cardW - 20,
        ellipsis: true,
      });
    }
  });

  doc.y = startY + cardH + 18;
}

function drawTable(
  doc: PDFKit.PDFDocument,
  columns: Array<{ header: string; width: number; align?: 'left' | 'right' }>,
  rows: Array<Array<{ text: string; color?: string }>>,
): void {
  const rowH = 20;
  const headerH = 20;
  ensureSpace(doc, headerH + rowH);

  let y = doc.y;
  doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, headerH).fill(COLORS.surface);
  let x = PAGE_MARGIN;
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLORS.muted);
  for (const col of columns) {
    doc.text(col.header.toUpperCase(), x + 6, y + 6, {
      width: col.width - 12,
      align: col.align ?? 'left',
      lineBreak: false,
      ellipsis: true,
    });
    x += col.width;
  }
  y += headerH;
  doc.moveTo(PAGE_MARGIN, y).lineTo(PAGE_MARGIN + CONTENT_WIDTH, y).lineWidth(0.5).strokeColor(COLORS.border).stroke();

  doc.font('Helvetica').fontSize(8.5);
  for (const row of rows) {
    if (y + rowH > doc.page.height - PAGE_MARGIN - 24) {
      doc.addPage();
      y = PAGE_MARGIN;
      doc.rect(PAGE_MARGIN, y, CONTENT_WIDTH, headerH).fill(COLORS.surface);
      let hx = PAGE_MARGIN;
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLORS.muted);
      for (const col of columns) {
        doc.text(col.header.toUpperCase(), hx + 6, y + 6, {
          width: col.width - 12,
          align: col.align ?? 'left',
          lineBreak: false,
          ellipsis: true,
        });
        hx += col.width;
      }
      y += headerH;
      doc.moveTo(PAGE_MARGIN, y).lineTo(PAGE_MARGIN + CONTENT_WIDTH, y).lineWidth(0.5).strokeColor(COLORS.border).stroke();
      doc.font('Helvetica').fontSize(8.5);
    }

    let rx = PAGE_MARGIN;
    row.forEach((cell, i) => {
      const col = columns[i]!;
      doc.fillColor(cell.color ?? COLORS.ink).text(cell.text, rx + 6, y + 6, {
        width: col.width - 12,
        align: col.align ?? 'left',
        lineBreak: false,
        ellipsis: true,
      });
      rx += col.width;
    });
    y += rowH;
    doc.moveTo(PAGE_MARGIN, y).lineTo(PAGE_MARGIN + CONTENT_WIDTH, y).lineWidth(0.35).strokeColor(COLORS.border).stroke();
  }

  doc.y = y + 14;
}

function drawSparklineChart(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  width: number,
  height: number,
  metric: ReportMetricSeries,
): void {
  // Border & background
  doc.roundedRect(x, y, width, height, 3).fillAndStroke('#ffffff', COLORS.border);

  // Title + range labels
  doc.font('Helvetica-Bold').fontSize(8).fillColor(COLORS.ink).text(
    metric.unit ? `${metric.label} (${metric.unit})` : metric.label,
    x + 8,
    y + 6,
    { width: width - 90, lineBreak: false, ellipsis: true },
  );
  doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(
    `avg ${formatNumber(metric.avg)}`,
    x + width - 84,
    y + 6,
    { width: 76, align: 'right', lineBreak: false },
  );

  const plotX = x + 36;
  const plotY = y + 22;
  const plotW = width - 46;
  const plotH = height - 34;

  // Horizontal grid lines
  for (let i = 0; i <= 2; i += 1) {
    const gy = plotY + (plotH * i) / 2;
    doc.moveTo(plotX, gy).lineTo(plotX + plotW, gy).lineWidth(0.4).strokeColor(COLORS.grid).stroke();
  }

  const samples = metric.samples;
  if (samples.length < 2) {
    doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted).text(
      'Not enough samples for trend line',
      plotX,
      plotY + plotH / 2 - 4,
      { width: plotW, align: 'center' },
    );
    return;
  }

  const minVal = metric.min;
  const maxVal = metric.max;
  const spanVal = maxVal - minVal || 1;
  const minT = samples[0]!.t;
  const maxT = samples[samples.length - 1]!.t;
  const spanT = maxT - minT || 1;

  // Axis labels (max / min)
  doc.font('Helvetica').fontSize(6.5).fillColor(COLORS.muted);
  doc.text(formatNumber(maxVal), x + 4, plotY - 3, { width: 29, align: 'right', lineBreak: false });
  doc.text(formatNumber(minVal), x + 4, plotY + plotH - 4, { width: 29, align: 'right', lineBreak: false });

  // Draw polyline
  doc.save();
  doc.lineWidth(1.25).strokeColor(COLORS.line).lineJoin('round').lineCap('round');
  samples.forEach((pt, idx) => {
    const px = plotX + ((pt.t - minT) / spanT) * plotW;
    const py = plotY + plotH - ((pt.v - minVal) / spanVal) * plotH;
    if (idx === 0) doc.moveTo(px, py);
    else doc.lineTo(px, py);
  });
  doc.stroke();
  doc.restore();
}

export async function generateAutomatedReportPdf(data: GeneratedReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: PAGE_MARGIN,
      bufferPages: true,
      info: {
        Title: data.reportName,
        Author: 'Ayphr',
        Subject: `Automated report for ${data.teamName}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const sections = new Set(data.sections);

    // Header bar
    doc.font('Helvetica-Bold').fontSize(9).fillColor(COLORS.muted).text('AYPHR  ·  AUTOMATED REPORT', PAGE_MARGIN, PAGE_MARGIN);
    doc.font('Helvetica-Bold').fontSize(20).fillColor(COLORS.ink).text(data.reportName, PAGE_MARGIN, doc.y + 4, {
      width: CONTENT_WIDTH,
    });
    doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted).text(
      `${data.teamName}  ·  ${formatDateTime(data.periodStart, data.timezone)} to ${formatDateTime(data.periodEnd, data.timezone)} (${data.timezone})`,
      PAGE_MARGIN,
      doc.y + 4,
    );
    const topDividerY = doc.y + 10;
    doc.moveTo(PAGE_MARGIN, topDividerY).lineTo(PAGE_MARGIN + CONTENT_WIDTH, topDividerY).lineWidth(1.5).strokeColor(COLORS.accent).stroke();
    doc.y = topDividerY + 18;

    // 1. Executive Summary & KPIs
    if (sections.has('summary')) {
      drawSectionHeader(doc, 'Executive Summary', 'Key fleet metrics across the reporting period');
      const onlineCount = data.devices.filter((d) => d.online).length;
      const firingCount = data.alerts.filter((a) => a.firing).length;
      const avgUptime =
        data.devices.length > 0
          ? data.devices.reduce((acc, d) => acc + d.estimatedUptimePct, 0) / data.devices.length
          : 0;

      drawKpiRow(doc, [
        { label: 'Total Readings', value: data.totalReadings.toLocaleString('en-AU'), sub: `${data.devices.length} device${data.devices.length === 1 ? '' : 's'}` },
        { label: 'Devices Online', value: `${onlineCount} / ${data.devices.length}`, sub: onlineCount === data.devices.length ? 'All online' : `${data.devices.length - onlineCount} offline` },
        { label: 'Avg. Uptime', value: `${avgUptime.toFixed(1)}%`, sub: 'Estimated' },
        { label: 'Firing Alerts', value: String(firingCount), sub: `${data.alerts.length} configured` },
      ]);

      // Fleet-wide metric summary aggregated across devices
      const metricRollup = new Map<string, { label: string; unit?: string; min: number; max: number; sumAvg: number; count: number; totalSamples: number }>();
      for (const dev of data.devices) {
        for (const m of dev.metrics) {
          const prev = metricRollup.get(m.key);
          if (!prev) {
            metricRollup.set(m.key, {
              label: m.label,
              unit: m.unit,
              min: m.min,
              max: m.max,
              sumAvg: m.avg * m.count,
              count: 1,
              totalSamples: m.count,
            });
          } else {
            prev.min = Math.min(prev.min, m.min);
            prev.max = Math.max(prev.max, m.max);
            prev.sumAvg += m.avg * m.count;
            prev.totalSamples += m.count;
            prev.count += 1;
          }
        }
      }

      if (metricRollup.size > 0) {
        const rows = [...metricRollup.values()].map((m) => [
          { text: m.unit ? `${m.label} (${m.unit})` : m.label },
          { text: formatNumber(m.min) },
          { text: formatNumber(m.sumAvg / Math.max(1, m.totalSamples)) },
          { text: formatNumber(m.max) },
          { text: m.totalSamples.toLocaleString('en-AU') },
        ]);
        drawTable(
          doc,
          [
            { header: 'Metric', width: CONTENT_WIDTH * 0.36 },
            { header: 'Min', width: CONTENT_WIDTH * 0.16, align: 'right' },
            { header: 'Avg', width: CONTENT_WIDTH * 0.16, align: 'right' },
            { header: 'Max', width: CONTENT_WIDTH * 0.16, align: 'right' },
            { header: 'Samples', width: CONTENT_WIDTH * 0.16, align: 'right' },
          ],
          rows,
        );
      }
    }

    // 2. Device Uptime & Connectivity
    if (sections.has('uptime')) {
      drawSectionHeader(doc, 'Device Uptime & Connectivity', 'Status, last check-in, and activity in period');
      if (data.devices.length === 0) {
        doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted).text('No devices in report scope.');
        doc.moveDown(1);
      } else {
        const rows = data.devices.map((d) => [
          { text: d.name },
          { text: `#${d.serial}`, color: COLORS.muted },
          { text: d.online ? 'Online' : 'Offline', color: d.online ? COLORS.ok : COLORS.danger },
          { text: formatDateTime(d.lastUploadAt, data.timezone), color: COLORS.muted },
          { text: d.totalPointsInPeriod.toLocaleString('en-AU') },
          { text: `${d.estimatedUptimePct.toFixed(1)}%` },
        ]);
        drawTable(
          doc,
          [
            { header: 'Device', width: CONTENT_WIDTH * 0.25 },
            { header: 'Serial', width: CONTENT_WIDTH * 0.12 },
            { header: 'Status', width: CONTENT_WIDTH * 0.12 },
            { header: 'Last Seen', width: CONTENT_WIDTH * 0.23 },
            { header: 'Readings', width: CONTENT_WIDTH * 0.14, align: 'right' },
            { header: 'Est. Uptime', width: CONTENT_WIDTH * 0.14, align: 'right' },
          ],
          rows,
        );
      }
    }

    // 3. Alert & Incident Log
    if (sections.has('alerts')) {
      drawSectionHeader(doc, 'Alert & Incident Log', 'Configured rules and recent trigger activity');
      if (data.alerts.length === 0) {
        doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted).text('No alerts configured for the selected devices.');
        doc.moveDown(1);
      } else {
        const rows = data.alerts.map((a) => [
          { text: a.name },
          { text: `${a.deviceName} (#${a.serial})`, color: COLORS.muted },
          { text: a.kind === 'connectivity' ? 'Connectivity' : 'Threshold' },
          {
            text: a.firing ? 'Firing' : a.enabled ? 'Active' : 'Paused',
            color: a.firing ? COLORS.danger : a.enabled ? COLORS.ok : COLORS.muted,
          },
          { text: formatDateTime(a.lastTriggeredAt, data.timezone), color: COLORS.muted },
        ]);
        drawTable(
          doc,
          [
            { header: 'Rule', width: CONTENT_WIDTH * 0.27 },
            { header: 'Device', width: CONTENT_WIDTH * 0.23 },
            { header: 'Type', width: CONTENT_WIDTH * 0.14 },
            { header: 'Status', width: CONTENT_WIDTH * 0.12 },
            { header: 'Last Triggered', width: CONTENT_WIDTH * 0.24 },
          ],
          rows,
        );
      }
    }

    // 4. Per-Device Metric Tables & Vector Trend Charts
    if (sections.has('metrics')) {
      drawSectionHeader(doc, 'Per-Device Metrics & Trends', 'Detailed statistics and sampled trend lines');
      const devicesWithMetrics = data.devices.filter((d) => d.metrics.length > 0);
      if (devicesWithMetrics.length === 0) {
        doc.font('Helvetica').fontSize(9).fillColor(COLORS.muted).text('No telemetry readings recorded during this period.');
        doc.moveDown(1);
      } else {
        for (const dev of devicesWithMetrics) {
          ensureSpace(doc, 120);
          doc.font('Helvetica-Bold').fontSize(10.5).fillColor(COLORS.ink).text(`${dev.name} (#${dev.serial})`, PAGE_MARGIN, doc.y);
          doc.moveDown(0.35);

          const rows = dev.metrics.map((m) => [
            { text: m.unit ? `${m.label} (${m.unit})` : m.label },
            { text: formatNumber(m.min) },
            { text: formatNumber(m.avg) },
            { text: formatNumber(m.max) },
            { text: formatNumber(m.latest) },
            { text: m.count.toLocaleString('en-AU') },
          ]);
          drawTable(
            doc,
            [
              { header: 'Metric', width: CONTENT_WIDTH * 0.30 },
              { header: 'Min', width: CONTENT_WIDTH * 0.14, align: 'right' },
              { header: 'Avg', width: CONTENT_WIDTH * 0.14, align: 'right' },
              { header: 'Max', width: CONTENT_WIDTH * 0.14, align: 'right' },
              { header: 'Latest', width: CONTENT_WIDTH * 0.14, align: 'right' },
              { header: 'Samples', width: CONTENT_WIDTH * 0.14, align: 'right' },
            ],
            rows,
          );

          // Render charts 2-up per row
          const chartGap = 12;
          const chartW = (CONTENT_WIDTH - chartGap) / 2;
          const chartH = 92;
          for (let i = 0; i < dev.metrics.length; i += 2) {
            ensureSpace(doc, chartH + 14);
            const rowY = doc.y;
            drawSparklineChart(doc, PAGE_MARGIN, rowY, chartW, chartH, dev.metrics[i]!);
            if (dev.metrics[i + 1]) {
              drawSparklineChart(doc, PAGE_MARGIN + chartW + chartGap, rowY, chartW, chartH, dev.metrics[i + 1]!);
            }
            doc.y = rowY + chartH + 12;
          }
          doc.moveDown(0.5);
        }
      }
    }

    // Add page footers
    const pageRange = doc.bufferedPageRange();
    for (let i = pageRange.start; i < pageRange.start + pageRange.count; i += 1) {
      doc.switchToPage(i);
      const footerY = doc.page.height - PAGE_MARGIN + 10;
      doc.font('Helvetica').fontSize(7.5).fillColor(COLORS.muted);
      doc.text(
        `Generated ${formatDateTime(data.generatedAt, data.timezone)} · Ayphr`,
        PAGE_MARGIN,
        footerY,
        { width: CONTENT_WIDTH * 0.7, lineBreak: false },
      );
      doc.text(
        `Page ${i + 1} of ${pageRange.count}`,
        PAGE_MARGIN + CONTENT_WIDTH * 0.7,
        footerY,
        { width: CONTENT_WIDTH * 0.3, align: 'right', lineBreak: false },
      );
    }

    doc.end();
  });
}
