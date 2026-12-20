import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IconAlertTriangle,
  IconArrowDownRight,
  IconArrowRight,
  IconArrowUpRight,
  IconDatabase,
  IconLayoutGrid,
  IconMinus,
  IconPlus,
} from '@tabler/icons-react';
import type { CreditBalance, DeviceSummary } from '@common';
import { api } from '../../lib/api';
import { formatCredits } from '../../lib/credits';
import { formatDeviceRelativeTime, isDeviceOnline } from '../../lib/deviceActivity';
import { toDate } from '../../lib/date';
import { useDeviceUploadActivity, useDevicesMine } from '../../lib/query/hooks/useDevices';
import { useLocationsMine } from '../../lib/query/hooks/useLocations';
import { useTemperatureUnit } from '../../context';
import { useSeasonalTouches } from '../../hooks/useSeasonalTouches';
import { getHolidayOverviewGreeting, getHolidayPhase } from '../../lib/holiday';
import { buildUploadActivity, deviceLastActivity, lastReadingLabel, latestDeviceReading } from './overviewUtils';
import { GraphLoader } from '../graphs';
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
  const { format: formatTemp } = useTemperatureUnit();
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
        .sort((a, b) => (deviceLastActivity(b) ?? toDate(b.registeredAt)).getTime() - (deviceLastActivity(a) ?? toDate(a.registeredAt)).getTime())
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
  const { enabled: seasonalTouchesEnabled } = useSeasonalTouches();
  const holidayGreeting = seasonalTouchesEnabled && offlineDevices.length === 0
    ? getHolidayOverviewGreeting(getHolidayPhase(now))
    : null;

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
    <div className="ov-overview">
      <div className="ov-overview__breadcrumb">
        <IconLayoutGrid size={16} strokeWidth={1.5} aria-hidden="true" />
        <span>Overview</span>
      </div>

      <header className="ov-overview__header">
        <div className="ov-overview__title-group">
          <h1 className="ov-overview__title">
            <span className="ov-overview__title-main">{monthLabel}</span>{' '}
            <span className="ov-overview__title-sub">{yearLabel}</span>
          </h1>
          <p className="ov-overview__subtitle" aria-live="polite">
            {devicesLoading
              ? <span className="ov-skel ov-skel--subtitle" aria-hidden="true" />
              : devicesError
                ? 'Fleet status unavailable'
                : devices.length === 0
                  ? `No devices connected yet${holidayGreeting ? ` · ${holidayGreeting}` : ''}`
                  : `${onlineCount} of ${devices.length} ${devices.length === 1 ? 'device' : 'devices'} reporting · ${lastReadingLabel(latestReading).replace(/\.$/, '')}${holidayGreeting ? ` · ${holidayGreeting}` : ''}`}
          </p>
        </div>

        <button
          type="button"
          className="ov-overview__cta sq-border"
          onClick={() => onNavigate('devices')}
        >
          <IconPlus size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>Connect device</span>
        </button>
      </header>

      {offlineDevices.length > 0 && (
        <div className="ov-overview__alert sq-border" role="status">
          <IconAlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" />
          <p>
            <strong>{offlineDevices.length} {offlineDevices.length === 1 ? 'device' : 'devices'} offline</strong>
            {' · '}
            <button
              type="button"
              className="ov-overview__alert-device"
              onClick={() => onDeviceNavigate(offlineDevices[0].serial)}
            >
              {deviceLabel(offlineDevices[0])}
            </button>
            {(() => {
              const lastActivity = deviceLastActivity(offlineDevices[0]);
              return lastActivity
                ? ` last reported ${formatDeviceRelativeTime(lastActivity).toLowerCase()}`
                : ' has not reported yet';
            })()}
          </p>
          <button
            type="button"
            className="ov-overview__alert-link"
            onClick={() => onNavigate('devices')}
          >
            View devices
          </button>
        </div>
      )}

      <section className="ov-overview__stats" aria-label="Key metrics">
        <button
          type="button"
          className="ov-stat sq-border"
          onClick={() => onNavigate('devices')}
        >
          <span className="ov-stat__label">Devices online</span>
          <strong className="ov-stat__value">
            {devicesLoading ? <span className="ov-skel ov-skel--stat" aria-hidden="true" /> : onlineCount === 0 ? '0' : String(onlineCount).padStart(2, '0')}
          </strong>
          <span className="ov-stat__delta">
            <em className={offlineDevices.length === 0 ? 'is-positive' : 'is-warn'}>
              {devices.length === 0 ? '0 total' : `${devices.length} total`}
            </em>{' '}
            {locations.length} {locations.length === 1 ? 'location' : 'locations'}
          </span>
        </button>

        <button
          type="button"
          className="ov-stat sq-border"
          onClick={() => (featuredDevice ? onDeviceNavigate(featuredDevice.serial) : onNavigate('devices'))}
        >
          <span className="ov-stat__label">
            {featuredDevice ? `${deviceLabel(featuredDevice)} temperature` : 'Latest reading'}
          </span>
          <strong className="ov-stat__value">
            {typeof featuredDevice?.latestDataPoint?.temperature === 'number'
              ? formatTemp(featuredDevice.latestDataPoint.temperature, { short: true })
              : '—'}
          </strong>
          <span className="ov-stat__delta">
            <em className="is-positive">
              {typeof featuredDevice?.latestDataPoint?.humidity === 'number'
                ? `${featuredDevice.latestDataPoint.humidity.toFixed(0)}% RH`
                : 'No humidity'}
            </em>{' '}
            {(() => {
              const lastActivity = featuredDevice ? deviceLastActivity(featuredDevice) : undefined;
              return lastActivity ? formatDeviceRelativeTime(lastActivity) : 'waiting';
            })()}
          </span>
        </button>

        <button
          type="button"
          className="ov-stat sq-border"
          onClick={() => onNavigate('credits')}
        >
          <span className="ov-stat__label">Credits available</span>
          <strong className="ov-stat__value">
            {credits ? formatCredits(credits.available) : '—'}
          </strong>
          <span className="ov-stat__delta">
            <em className="is-positive">{totalUploads7d.toLocaleString()}</em> uploads last 7 days
          </span>
        </button>
      </section>

      <section className="ov-overview__grid">
        <div className="ov-card ov-card--chart sq-border">
          <div className="ov-card__top">
            <div>
              <span className="ov-card__eyebrow">Upload activity</span>
              <div className="ov-card__big-row">
                <strong className="ov-card__big-number">
                  {totalUploads7d.toLocaleString()}
                </strong>
                <span className={(() => {
                  if (totalUploads7d === 0) return 'ov-card__big-delta is-neutral';
                  if (totalUploads7d < 0) return 'ov-card__big-delta is-warn';
                  return 'ov-card__big-delta is-positive';
                })()}>
                  {totalUploads7d === 0 ? (
                    <IconMinus size={16} strokeWidth={1.5} aria-hidden="true" />
                  ) : totalUploads7d < 0 ? (
                    <IconArrowDownRight size={16} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <IconArrowUpRight size={16} strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span>last 7 days</span>
                </span>
              </div>
            </div>
            {peakDay && peakDay.count > 0 && (
              <div className="ov-card__meta">
                Peak {peakDay.label} · {peakDay.count.toLocaleString()}
              </div>
            )}
          </div>

          <div className="ov-chart-wrap">
            {uploadActivityQuery.isPending ? (
              <GraphLoader height={280} />
            ) : uploadActivityQuery.error ? (
              <div className="ov-chart-empty">Upload activity unavailable</div>
            ) : (
              <div
                className="ov-chart-frame"
                role="img"
                aria-label={`Uploads over the last 7 days: ${uploadActivity.map((day) => `${day.label} ${day.count}`).join(', ')}`}
              >
                <div className="ov-chart-yaxis" aria-hidden="true">
                  {chartModel.ticks.map((tick, idx) => (
                    <span key={`${tick}-${idx}`}>{formatTick(tick)}</span>
                  ))}
                </div>
                <div className="ov-chart-plot">
                  <div className="ov-chart-grid" aria-hidden="true">
                    {chartModel.ticks.map((_, idx) => (
                      <span key={idx} className="ov-chart-gridline" />
                    ))}
                  </div>
                  <svg
                    className="ov-chart"
                    viewBox={`0 0 ${chartModel.width} ${chartModel.height}`}
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="ov-area-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#4ade80" stopOpacity="0.16" />
                        <stop offset="100%" stopColor="#4ade80" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    {chartModel.areaPath && (
                      <path d={chartModel.areaPath} fill="url(#ov-area-fill)" />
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
                  <div className="ov-chart-xaxis" aria-hidden="true">
                    {uploadActivity.map((day) => (
                      <span key={day.key}>{day.label}</span>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="ov-card ov-card--devices sq-border">
          <div className="ov-card__top ov-card__top--compact">
            <div>
              <span className="ov-card__eyebrow">Devices</span>
              <h2 className="ov-card__title">Your fleet</h2>
            </div>
            <button
              type="button"
              className="ov-card__action"
              onClick={() => onNavigate('devices')}
            >
              <span>All</span>
              <IconArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>

          {devicesLoading ? (
            <div className="ov-device-list" aria-busy="true" aria-label="Loading devices">{[0, 1, 2, 3].map((i) => (<div key={i} className="ov-device-row ov-device-row--skel" aria-hidden="true"><span className="ov-skel ov-skel--dot" /><span className="ov-device-row__main"><span className="ov-skel ov-skel--name" /><span className="ov-skel ov-skel--meta" /></span><span className="ov-skel ov-skel--val" /></div>))}</div>
          ) : devicesError ? (
            <div className="ov-empty">
              <p>{devicesError}</p>
              <button
                type="button"
                className="ov-card__action"
                onClick={() => void devicesQuery.refetch()}
              >
                Retry
              </button>
            </div>
          ) : recentDevices.length === 0 ? (
            <div className="ov-empty">
              <IconDatabase size={16} strokeWidth={1.5} aria-hidden="true" />
              <p>No devices connected yet</p>
              <button
                type="button"
                className="ov-card__action"
                onClick={() => onNavigate('devices')}
              >
                Connect your first device
              </button>
            </div>
          ) : (
            <div className="ov-device-list">
              {recentDevices.map((device, idx) => {
                const online = isDeviceOnline(device);
                const color = online ? SERIES_COLORS[idx % SERIES_COLORS.length] : '#52525b';
                const temp = device.latestDataPoint?.temperature;
                return (
                  <button
                    key={device.serial}
                    type="button"
                    className="ov-device-row sq-pill"
                    onClick={() => onDeviceNavigate(device.serial)}
                  >
                    <span
                      className="ov-device-row__dot"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                    <span className="ov-device-row__main">
                      <span className="ov-device-row__name">{deviceLabel(device)}</span>
                      <span className="ov-device-row__meta">
                        {online ? 'Reporting' : 'Offline'}
                        {(() => {
                          const lastActivity = deviceLastActivity(device);
                          return lastActivity ? ` · ${formatDeviceRelativeTime(lastActivity)}` : '';
                        })()}
                      </span>
                    </span>
                    <span className="ov-device-row__value">
                      {typeof temp === 'number' ? formatTemp(temp, { space: false }) : `#${device.serial}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {pendingInvites.length > 0 && (
        <section className="ov-card sq-border" aria-label="Pending team invites">
          <div className="ov-card__top ov-card__top--compact">
            <div>
              <span className="ov-card__eyebrow">Team invitations</span>
              <h2 className="ov-card__title">Pending invites</h2>
            </div>
          </div>
          {inviteError && <p className="ov-overview__invite-error" role="alert">{inviteError}</p>}
          <div className="ov-device-list">
            {pendingInvites.map((invite) => (
              <div key={invite.token} className="ov-invite-row">
                <span>
                  Invited to <strong>{invite.teamName}</strong>
                </span>
                <button
                  type="button"
                  className="ov-overview__cta sq-border"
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
