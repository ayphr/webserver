import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconArrowUpRight,
  IconDatabase,
  IconLayoutGrid,
  IconPlus,
} from '@tabler/icons-react';
import type { CreditBalance, DeviceSummary } from '@common';
import { api } from '../../lib/api';
import { formatCredits } from '../../lib/credits';
import { formatDeviceRelativeTime, isDeviceOnline } from '../../lib/deviceActivity';
import { toDate } from '../../lib/date';
import { useDeviceUploadActivity, useDevicesMine } from '../../lib/query/hooks/useDevices';
import { useLocationsMine } from '../../lib/query/hooks/useLocations';
import { buildUploadActivity, lastReadingLabel, latestDeviceReading } from './overviewUtils';
import './OverviewPanel.css';

type Props = {
  credits: CreditBalance | null;
  onNavigate: (tab: string) => void;
  onDeviceNavigate: (serial: number) => void;
};

const SERIES_COLORS = ['#4ade80', '#60a5fa', '#f59e0b', '#f472b6'];

function deviceLabel(device: DeviceSummary): string {
  return device.name?.trim() || `Device ${device.serial}`;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

function niceCeil(value: number): number {
  if (value <= 4) return 4;
  if (value <= 10) return 10;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const scaled = value / magnitude;
  if (scaled <= 2) return 2 * magnitude;
  if (scaled <= 5) return 5 * magnitude;
  return 10 * magnitude;
}

function formatTick(value: number): string {
  if (value >= 1000) {
    const k = value / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(Math.round(value));
}

export const OverviewPanel = ({ credits, onNavigate, onDeviceNavigate }: Props) => {
  const queryClient = useQueryClient();
  const devicesQuery = useDevicesMine();
  const uploadActivityQuery = useDeviceUploadActivity(7);
  const locationsQuery = useLocationsMine();
  const invitesQuery = useQuery({
    queryKey: ['teams', 'pendingInvites'],
    queryFn: () => api.teams.pendingInvites(),
  });

  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const locations = useMemo(() => locationsQuery.data ?? [], [locationsQuery.data]);
  const pendingInvites = useMemo(() => invitesQuery.data ?? [], [invitesQuery.data]);
  const devicesLoading = !devicesQuery.data && devicesQuery.isPending;
  const devicesError = devicesQuery.error instanceof Error
    ? devicesQuery.error.message
    : devicesQuery.error
      ? 'Failed to load devices'
      : null;

  const [inviteError, setInviteError] = useState<string | null>(null);
  const onlineCount = useMemo(() => devices.filter(isDeviceOnline).length, [devices]);
  const offlineDevices = useMemo(() => devices.filter((device) => !isDeviceOnline(device)), [devices]);
  const recentDevices = useMemo(
    () =>
      [...devices]
        .sort((a, b) => toDate(b.lastUploadAt ?? b.registeredAt).getTime() - toDate(a.lastUploadAt ?? a.registeredAt).getTime())
        .slice(0, 5),
    [devices],
  );
  const uploadActivity = useMemo(
    () => buildUploadActivity(uploadActivityQuery.data?.days),
    [uploadActivityQuery.data],
  );
  const totalUploads7d = useMemo(
    () => uploadActivity.reduce((sum, day) => sum + day.count, 0),
    [uploadActivity],
  );
  const peakDay = useMemo(
    () => uploadActivity.reduce((best, day) => (day.count > best.count ? day : best), uploadActivity[0] ?? { label: '', count: 0 }),
    [uploadActivity],
  );
  const latestReading = useMemo(() => latestDeviceReading(devices), [devices]);

  const featuredDevice = useMemo(
    () => recentDevices.find((d) => typeof d.latestDataPoint?.temperature === 'number') ?? recentDevices[0] ?? null,
    [recentDevices],
  );

  const now = new Date();
  const monthLabel = now.toLocaleDateString(undefined, { month: 'long' });
  const yearLabel = now.getFullYear();

  const chartModel = useMemo(() => {
    const width = 100;
    const height = 100;
    const rawMax = Math.max(0, ...uploadActivity.map((d) => d.count));
    const maxVal = niceCeil(rawMax);

    const points = uploadActivity.map((day, idx) => {
      const x = uploadActivity.length > 1 ? (idx / (uploadActivity.length - 1)) * width : width / 2;
      const y = height - (day.count / maxVal) * height;
      return { x, y, label: day.label, count: day.count };
    });

    const linePath = buildSmoothPath(points);
    const areaPath = points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${height} L ${points[0].x.toFixed(2)} ${height} Z`
      : '';

    const ticks = [maxVal, maxVal * 0.75, maxVal * 0.5, maxVal * 0.25, 0].map((v) => Math.round(v));

    return {
      width,
      height,
      maxVal,
      ticks,
      points,
      linePath,
      areaPath,
    };
  }, [uploadActivity]);

  const handleAcceptInvite = async (token: string) => {
    setInviteError(null);
    try {
      await api.teams.acceptInvite(token);
      queryClient.setQueryData<Array<{ token: string }>>(
        ['teams', 'pendingInvites'],
        (previous) => (previous ?? []).filter((invite) => invite.token !== token),
      );
      void queryClient.invalidateQueries({ queryKey: ['teams'] });
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : 'Failed to accept invite');
    }
  };

  return (
    <div className="ember-overview">
      <div className="ember-overview__breadcrumb">
        <IconLayoutGrid size={16} strokeWidth={1.5} aria-hidden="true" />
        <span>Overview</span>
      </div>

      <header className="ember-overview__header">
        <div className="ember-overview__title-group">
          <h1 className="ember-overview__title">
            <span className="ember-overview__title-main">{monthLabel}</span>{' '}
            <span className="ember-overview__title-sub">{yearLabel}</span>
          </h1>
          <p className="ember-overview__subtitle" aria-live="polite">
            {devicesLoading
              ? 'Loading fleet status'
              : devicesError
                ? 'Fleet status unavailable'
                : devices.length === 0
                  ? 'No devices connected yet'
                  : `${onlineCount} of ${devices.length} ${devices.length === 1 ? 'device' : 'devices'} reporting · ${lastReadingLabel(latestReading).replace(/\.$/, '')}`}
          </p>
        </div>

        <button
          type="button"
          className="ember-overview__cta sq-border"
          onClick={() => onNavigate('devices')}
        >
          <IconPlus size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>Connect device</span>
        </button>
      </header>

      {offlineDevices.length > 0 && (
        <div className="ember-overview__alert sq-border" role="status">
          <span className="ember-overview__alert-dot" aria-hidden="true" />
          <IconAlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
          <p>
            <strong>{offlineDevices.length} {offlineDevices.length === 1 ? 'device' : 'devices'} offline</strong>
            {' · '}
            {deviceLabel(offlineDevices[0])}
            {offlineDevices[0].lastUploadAt
              ? ` last reported ${formatDeviceRelativeTime(offlineDevices[0].lastUploadAt).toLowerCase()}`
              : ' has not reported yet'}
          </p>
          <button
            type="button"
            className="ember-overview__alert-link"
            onClick={() => onNavigate('devices')}
          >
            View devices
          </button>
        </div>
      )}

      <section className="ember-overview__stats" aria-label="Key metrics">
        <button
          type="button"
          className="ember-stat sq-border"
          onClick={() => onNavigate('devices')}
        >
          <span className="ember-stat__label">Devices online</span>
          <strong className="ember-stat__value">
            {devicesLoading ? '—' : String(onlineCount).padStart(2, '0')}
          </strong>
          <span className="ember-stat__delta">
            <em className={offlineDevices.length === 0 ? 'is-positive' : 'is-warn'}>
              {devices.length === 0 ? '0 total' : `${devices.length} total`}
            </em>{' '}
            {locations.length} {locations.length === 1 ? 'location' : 'locations'}
          </span>
        </button>

        <button
          type="button"
          className="ember-stat sq-border"
          onClick={() => (featuredDevice ? onDeviceNavigate(featuredDevice.serial) : onNavigate('devices'))}
        >
          <span className="ember-stat__label">
            {featuredDevice ? `${deviceLabel(featuredDevice)} temperature` : 'Latest reading'}
          </span>
          <strong className="ember-stat__value">
            {typeof featuredDevice?.latestDataPoint?.temperature === 'number'
              ? `${featuredDevice.latestDataPoint.temperature.toFixed(1)}°`
              : '—'}
          </strong>
          <span className="ember-stat__delta">
            <em className="is-positive">
              {typeof featuredDevice?.latestDataPoint?.humidity === 'number'
                ? `${featuredDevice.latestDataPoint.humidity.toFixed(0)}% RH`
                : 'No humidity'}
            </em>{' '}
            {featuredDevice?.lastUploadAt ? formatDeviceRelativeTime(featuredDevice.lastUploadAt) : 'waiting'}
          </span>
        </button>

        <button
          type="button"
          className="ember-stat sq-border"
          onClick={() => onNavigate('credits')}
        >
          <span className="ember-stat__label">Credits available</span>
          <strong className="ember-stat__value">
            {credits ? formatCredits(credits.available) : '—'}
          </strong>
          <span className="ember-stat__delta">
            <em className="is-positive">{totalUploads7d.toLocaleString()}</em> uploads last 7 days
          </span>
        </button>
      </section>

      <section className="ember-overview__grid">
        <div className="ember-card ember-card--chart sq-border">
          <div className="ember-card__top">
            <div>
              <span className="ember-card__eyebrow">Upload activity</span>
              <div className="ember-card__big-row">
                <strong className="ember-card__big-number">
                  {totalUploads7d.toLocaleString()}
                </strong>
                <span className="ember-card__big-delta">
                  <IconArrowUpRight size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>last 7 days</span>
                </span>
              </div>
            </div>
            {peakDay && peakDay.count > 0 && (
              <div className="ember-card__meta">
                Peak {peakDay.label} · {peakDay.count.toLocaleString()}
              </div>
            )}
          </div>

          <div className="ember-chart-wrap">
            {uploadActivityQuery.isPending ? (
              <div className="ember-chart-empty">Loading activity</div>
            ) : uploadActivityQuery.error ? (
              <div className="ember-chart-empty">Upload activity unavailable</div>
            ) : (
              <div
                className="ember-chart-frame"
                role="img"
                aria-label={`Uploads over the last 7 days: ${uploadActivity.map((day) => `${day.label} ${day.count}`).join(', ')}`}
              >
                <div className="ember-chart-yaxis" aria-hidden="true">
                  {chartModel.ticks.map((tick, idx) => (
                    <span key={`${tick}-${idx}`}>{formatTick(tick)}</span>
                  ))}
                </div>
                <div className="ember-chart-plot">
                  <div className="ember-chart-grid" aria-hidden="true">
                    {chartModel.ticks.map((_, idx) => (
                      <span key={idx} className="ember-chart-gridline" />
                    ))}
                  </div>
                  <svg
                    className="ember-chart"
                    viewBox={`0 0 ${chartModel.width} ${chartModel.height}`}
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="ember-area-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#4ade80" stopOpacity="0.16" />
                        <stop offset="100%" stopColor="#4ade80" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    {chartModel.areaPath && (
                      <path d={chartModel.areaPath} fill="url(#ember-area-fill)" />
                    )}
                    {chartModel.linePath && (
                      <path
                        d={chartModel.linePath}
                        fill="none"
                        stroke="#4ade80"
                        strokeWidth="2"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    )}
                  </svg>
                  <div className="ember-chart-xaxis" aria-hidden="true">
                    {uploadActivity.map((day) => (
                      <span key={day.key}>{day.label}</span>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="ember-card ember-card--devices sq-border">
          <div className="ember-card__top ember-card__top--compact">
            <div>
              <span className="ember-card__eyebrow">Devices</span>
              <h2 className="ember-card__title">Live fleet</h2>
            </div>
            <button
              type="button"
              className="ember-card__action"
              onClick={() => onNavigate('devices')}
            >
              <span>All</span>
              <IconArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>

          {devicesLoading ? (
            <p className="ember-empty">Loading devices</p>
          ) : devicesError ? (
            <div className="ember-empty">
              <p>{devicesError}</p>
              <button
                type="button"
                className="ember-card__action"
                onClick={() => void devicesQuery.refetch()}
              >
                Retry
              </button>
            </div>
          ) : recentDevices.length === 0 ? (
            <div className="ember-empty">
              <IconDatabase size={16} strokeWidth={1.5} aria-hidden="true" />
              <p>No devices connected yet</p>
              <button
                type="button"
                className="ember-card__action"
                onClick={() => onNavigate('devices')}
              >
                Connect your first device
              </button>
            </div>
          ) : (
            <div className="ember-device-list">
              {recentDevices.map((device, idx) => {
                const online = isDeviceOnline(device);
                const color = online ? SERIES_COLORS[idx % SERIES_COLORS.length] : '#52525b';
                const temp = device.latestDataPoint?.temperature;
                return (
                  <button
                    key={device.serial}
                    type="button"
                    className="ember-device-row sq-pill"
                    onClick={() => onDeviceNavigate(device.serial)}
                  >
                    <span
                      className="ember-device-row__dot"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                    <span className="ember-device-row__main">
                      <span className="ember-device-row__name">{deviceLabel(device)}</span>
                      <span className="ember-device-row__meta">
                        {online ? 'Reporting' : 'Offline'}
                        {device.lastUploadAt ? ` · ${formatDeviceRelativeTime(device.lastUploadAt)}` : ''}
                      </span>
                    </span>
                    <span className="ember-device-row__value">
                      {typeof temp === 'number' ? `${temp.toFixed(1)}°C` : `#${device.serial}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {pendingInvites.length > 0 && (
        <section className="ember-card sq-border" aria-label="Pending team invites">
          <div className="ember-card__top ember-card__top--compact">
            <div>
              <span className="ember-card__eyebrow">Team invitations</span>
              <h2 className="ember-card__title">Pending invites</h2>
            </div>
          </div>
          {inviteError && <p className="ember-overview__invite-error" role="alert">{inviteError}</p>}
          <div className="ember-device-list">
            {pendingInvites.map((invite) => (
              <div key={invite.token} className="ember-invite-row">
                <span>
                  Invited to <strong>{invite.teamName}</strong>
                </span>
                <button
                  type="button"
                  className="ember-overview__cta sq-border"
                  onClick={() => void handleAcceptInvite(invite.token)}
                >
                  Accept
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default OverviewPanel;
