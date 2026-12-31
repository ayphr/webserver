import type { AutomatedReport, DataPoint, Device } from '@common';
import {
  claimAutomatedReportById,
  claimDueAutomatedReport,
  finishAutomatedReportRun,
  getAutomatedReport,
  getReportPeriodWindow,
  type ClaimedAutomatedReport,
} from '../db/reports';
import { getTeamById, getTeamMembers } from '../db/teams';
import { getDevicesForTeamId } from '../db/devices';
import { getAlertsForSerial } from '../db/alerts';
import { getDataPointsForDevice } from '../db/dataPoints';
import { sendEmail } from '../email/sender';
import { teamSupportsAutomatedReports } from '../planAccess';
import { publishDataUpdateToUserBridge as publishDataUpdateToUser } from '../realtimeBridge';
import { createLogger } from '../logger';
import {
  generateAutomatedReportPdf,
  type GeneratedReportData,
  type ReportAlertData,
  type ReportDeviceData,
  type ReportMetricSeries,
} from './pdfGenerator';

const log = createLogger('automated-reports');

const ONLINE_WINDOW_MS = 15 * 60 * 1000;
const MAX_REPORTS_PER_TICK = 3;
const MAX_CHART_SAMPLES = 60;

const BUILTIN_METRICS: ReadonlyArray<{ key: 'temperature' | 'humidity' | 'airPressure'; label: string; unit: string }> = [
  { key: 'temperature', label: 'Temperature', unit: '°C' },
  { key: 'humidity', label: 'Humidity', unit: '%' },
  { key: 'airPressure', label: 'Air Pressure', unit: 'hPa' },
];

function computeMetricSeries(
  points: DataPoint[],
  key: string,
  label: string,
  unit: string | undefined,
  getter: (p: DataPoint) => number | null | undefined,
): ReportMetricSeries | null {
  const valid: Array<{ t: number; v: number }> = [];
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;

  for (const pt of points) {
    const val = getter(pt);
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    const t = new Date(pt.timestamp).getTime();
    if (!Number.isFinite(t)) continue;
    valid.push({ t, v: val });
    if (val < min) min = val;
    if (val > max) max = val;
    sum += val;
  }

  if (valid.length === 0) return null;

  let samples = valid;
  if (valid.length > MAX_CHART_SAMPLES) {
    const step = (valid.length - 1) / (MAX_CHART_SAMPLES - 1);
    samples = [];
    for (let i = 0; i < MAX_CHART_SAMPLES; i += 1) {
      samples.push(valid[Math.round(i * step)]!);
    }
  }

  return {
    key,
    label,
    unit,
    count: valid.length,
    min,
    avg: sum / valid.length,
    max,
    latest: valid[valid.length - 1]!.v,
    samples,
  };
}

function estimateUptimePercent(points: DataPoint[], periodStart: Date, periodEnd: Date): number {
  if (points.length === 0) return 0;
  const totalMs = Math.max(1, periodEnd.getTime() - periodStart.getTime());
  // Divide the reporting window into 15-minute buckets and count buckets with at least 1 reading.
  const bucketMs = 15 * 60 * 1000;
  const totalBuckets = Math.max(1, Math.ceil(totalMs / bucketMs));
  const activeBuckets = new Set<number>();
  for (const pt of points) {
    const ms = new Date(pt.timestamp).getTime();
    if (ms >= periodStart.getTime() && ms <= periodEnd.getTime()) {
      activeBuckets.add(Math.floor((ms - periodStart.getTime()) / bucketMs));
    }
  }
  return Math.min(100, (activeBuckets.size / totalBuckets) * 100);
}

export async function buildReportPdfForConfig(
  report: Pick<AutomatedReport, 'name' | 'teamId' | 'schedule' | 'deviceSerials' | 'sections'>,
  now = new Date(),
): Promise<{ pdf: Buffer; periodStart: Date; periodEnd: Date; filename: string; data: GeneratedReportData }> {
  const team = await getTeamById(report.teamId);
  const teamName = team?.name ?? 'Team';
  const { start: periodStart, end: periodEnd } = getReportPeriodWindow(report.schedule.frequency, now);

  const allDevices = (await getDevicesForTeamId(report.teamId)) as Device[];
  const selectedSerialSet = report.deviceSerials.length > 0 ? new Set(report.deviceSerials) : null;
  const scopedDevices = selectedSerialSet
    ? allDevices.filter((d) => selectedSerialSet.has(d.serial))
    : allDevices;

  const deviceDataList: ReportDeviceData[] = [];
  const alertDataList: ReportAlertData[] = [];
  let totalReadings = 0;

  for (const device of scopedDevices) {
    const { points, totalCount } = await getDataPointsForDevice(device.serial, {
      since: periodStart,
      until: periodEnd,
      maxPoints: 1200,
    });
    totalReadings += totalCount;

    const metrics: ReportMetricSeries[] = [];
    for (const builtin of BUILTIN_METRICS) {
      const series = computeMetricSeries(points, builtin.key, builtin.label, builtin.unit, (p) => p[builtin.key]);
      if (series) metrics.push(series);
    }

    // Collect custom metrics defined on the device or present in sampled points
    const customDefs = new Map((device.customMetrics ?? []).map((m) => [m.key, m]));
    const customKeys = new Set<string>(customDefs.keys());
    for (const pt of points) {
      if (pt.metrics) {
        for (const k of Object.keys(pt.metrics)) customKeys.add(k);
      }
    }
    for (const key of customKeys) {
      const def = customDefs.get(key);
      const series = computeMetricSeries(points, key, def?.label ?? key, def?.unit, (p) => p.metrics?.[key]);
      if (series) metrics.push(series);
    }

    const lastUploadAt = device.lastUploadAt ? new Date(device.lastUploadAt) : null;
    const online = Boolean(lastUploadAt && now.getTime() - lastUploadAt.getTime() <= ONLINE_WINDOW_MS);

    deviceDataList.push({
      serial: device.serial,
      name: device.name || `Device ${device.serial}`,
      online,
      lastUploadAt,
      totalPointsInPeriod: totalCount,
      estimatedUptimePct: estimateUptimePercent(points, periodStart, periodEnd),
      metrics,
    });

    if (report.sections.includes('alerts')) {
      const alerts = await getAlertsForSerial(device.serial, report.teamId);
      for (const a of alerts) {
        alertDataList.push({
          id: a.id,
          name: a.name,
          serial: a.serial,
          deviceName: device.name || `Device ${device.serial}`,
          kind: a.kind === 'connectivity' ? 'connectivity' : 'threshold',
          firing: Boolean(a.firing),
          enabled: Boolean(a.enabled),
          lastTriggeredAt: a.lastTriggeredAt ? new Date(a.lastTriggeredAt) : null,
          repeatIntervalMinutes: a.repeatIntervalMinutes,
        });
      }
    }
  }

  const data: GeneratedReportData = {
    reportName: report.name,
    teamName,
    timezone: report.schedule.timezone,
    periodStart,
    periodEnd,
    generatedAt: now,
    sections: report.sections,
    devices: deviceDataList,
    alerts: alertDataList,
    totalReadings,
  };

  const pdf = await generateAutomatedReportPdf(data);
  const safeName = report.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';
  const dateStamp = now.toISOString().slice(0, 10);
  const filename = `ayphr-${safeName}-${dateStamp}.pdf`;

  return { pdf, periodStart, periodEnd, filename, data };
}

async function notifyTeamMembers(teamId: string): Promise<void> {
  const members = await getTeamMembers(teamId).catch(() => []);
  for (const m of members) {
    publishDataUpdateToUser(m.uuid, 'automations');
  }
}

async function executeClaimedReport(
  claimed: ClaimedAutomatedReport,
  options: { advanceSchedule: boolean },
): Promise<void> {
  const now = new Date();
  const { start: periodStart, end: periodEnd } = getReportPeriodWindow(claimed.schedule.frequency, now);
  try {
    const team = await getTeamById(claimed.teamId);
    if (!team || !teamSupportsAutomatedReports(team)) {
      await finishAutomatedReportRun(
        claimed,
        {
          status: 'error',
          periodStart,
          periodEnd,
          recipientCount: claimed.recipientMemberUuids.length,
          deliveredCount: 0,
          skippedCount: claimed.recipientMemberUuids.length,
          error: 'Automated reports require an active Pro or Business plan.',
          advanceSchedule: options.advanceSchedule,
        },
        now,
      );
      await notifyTeamMembers(claimed.teamId);
      return;
    }

    const { pdf, filename, data } = await buildReportPdfForConfig(
      {
        name: claimed.name,
        teamId: claimed.teamId,
        schedule: claimed.schedule,
        deviceSerials: claimed.deviceSerials,
        sections: claimed.sections,
      },
      now,
    );

    const members = await getTeamMembers(claimed.teamId);
    const memberByUuid = new Map(members.map((m) => [m.uuid, m]));
    const base64Pdf = pdf.toString('base64');

    let deliveredCount = 0;
    let skippedCount = 0;

    const subject = `[Ayphr] ${claimed.name} — ${data.teamName}`;
    const periodLabel = `${periodStart.toISOString().slice(0, 10)} to ${periodEnd.toISOString().slice(0, 10)}`;
    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #111827; max-width: 560px; margin: 0 auto;">
        <h2 style="margin: 0 0 8px;">${escapeHtml(claimed.name)}</h2>
        <p style="margin: 0 0 16px; color: #4b5563;">
          Your automated ${claimed.schedule.frequency} PDF report for <strong>${escapeHtml(data.teamName)}</strong> (${periodLabel}) is attached.
        </p>
        <p style="margin: 0; font-size: 13px; color: #6b7280;">
          Devices covered: ${data.devices.length} · Total readings: ${data.totalReadings.toLocaleString('en-AU')} · Firing alerts: ${data.alerts.filter((a) => a.firing).length}
        </p>
      </div>
    `.trim();
    const text = `${claimed.name}\n\nYour automated ${claimed.schedule.frequency} PDF report for ${data.teamName} (${periodLabel}) is attached.\nDevices covered: ${data.devices.length}\nTotal readings: ${data.totalReadings}\nFiring alerts: ${data.alerts.filter((a) => a.firing).length}`;

    for (const uuid of claimed.recipientMemberUuids) {
      const member = memberByUuid.get(uuid);
      if (!member?.email || !member.emailVerifiedAt) {
        skippedCount += 1;
        continue;
      }
      const res = await sendEmail({
        to: member.email,
        subject,
        html,
        text,
        attachments: [{ filename, content: base64Pdf, contentType: 'application/pdf' }],
      });
      if (res.sent) deliveredCount += 1;
      else skippedCount += 1;
    }

    const ok = deliveredCount > 0 || claimed.recipientMemberUuids.length === 0;
    await finishAutomatedReportRun(
      claimed,
      {
        status: ok ? 'success' : 'error',
        periodStart,
        periodEnd,
        recipientCount: claimed.recipientMemberUuids.length,
        deliveredCount,
        skippedCount,
        ...(ok ? {} : { error: 'No emails could be delivered (recipients may lack a verified email or email sending is unconfigured).' }),
        advanceSchedule: options.advanceSchedule,
      },
      new Date(),
    );
    await notifyTeamMembers(claimed.teamId);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Report generation failed.';
    log.warn({ error, reportId: claimed.id, teamId: claimed.teamId }, 'automated report run failed');
    await finishAutomatedReportRun(
      claimed,
      {
        status: 'error',
        periodStart,
        periodEnd,
        recipientCount: claimed.recipientMemberUuids.length,
        deliveredCount: 0,
        skippedCount: claimed.recipientMemberUuids.length,
        error: message,
        advanceSchedule: options.advanceSchedule,
      },
      new Date(),
    );
    await notifyTeamMembers(claimed.teamId);
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function startAutomatedReportSendNow(
  teamId: string,
  reportId: string,
): Promise<'started' | 'already_running' | 'not_found'> {
  const claimed = await claimAutomatedReportById(teamId, reportId);
  if (!claimed) {
    return (await getAutomatedReport(teamId, reportId)) ? 'already_running' : 'not_found';
  }
  void executeClaimedReport(claimed, { advanceSchedule: false }).catch((error: unknown) => {
    log.error({ error, reportId, teamId }, 'failed to finish manual report send');
  });
  return 'started';
}

export async function runDueAutomatedReports(): Promise<void> {
  for (let i = 0; i < MAX_REPORTS_PER_TICK; i += 1) {
    const claimed = await claimDueAutomatedReport();
    if (!claimed) return;
    await executeClaimedReport(claimed, { advanceSchedule: true });
  }
}
