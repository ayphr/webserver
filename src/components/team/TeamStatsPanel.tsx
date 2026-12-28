import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  IconDroplet,
  IconGauge,
  IconTemperature,
} from '@tabler/icons-react';
import type { TeamStatExtreme, TeamStatsPeriod } from '@common';
import { api } from '../../lib/api';
import { useTemperatureUnit } from '../../context';
import { formatDisplayDate } from '../../lib/date';
import { SkeletonCards } from '../common';
import './TeamStatsPanel.css';

const PERIODS: Array<{ id: TeamStatsPeriod; label: string }> = [
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
  { id: 'year', label: 'This year' },
  { id: 'all', label: 'All time' },
];

function formatMonthLabel(monthKey: string): string {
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

function formatMonthShort(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return monthKey;
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString(undefined, {
    month: 'short',
    timeZone: 'UTC',
  });
}

function formatExtremeMeta(extreme: TeamStatExtreme | null): string {
  if (!extreme) return 'No readings';
  const deviceLabel = extreme.deviceName?.trim() || `Device ${extreme.deviceSerial}`;
  const locationSuffix = extreme.locationName ? ` · ${extreme.locationName}` : '';
  return `${deviceLabel}${locationSuffix} · ${formatDisplayDate(extreme.timestamp)}`;
}

export function TeamStatsPanel() {
  const { format: formatTemp } = useTemperatureUnit();
  const [period, setPeriod] = useState<TeamStatsPeriod>('year');
  const timezone = typeof Intl !== 'undefined'
    ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    : 'UTC';

  const statsQuery = useQuery({
    queryKey: ['teams', 'stats', period, timezone],
    queryFn: () => api.teams.stats(period, timezone),
  });

  if (statsQuery.isPending) {
    return (
      <div aria-busy="true" aria-label="Loading team stats">
        <SkeletonCards count={4} height={110} />
      </div>
    );
  }

  if (statsQuery.error || !statsQuery.data) {
    return (
      <p className="team-stats__error" role="alert">
        {statsQuery.error instanceof Error ? statsQuery.error.message : 'Failed to load team stats'}
      </p>
    );
  }

  const data = statsQuery.data;
  const maxMonthCount = Math.max(1, ...data.monthlyCounts.map((m) => m.count));

  return (
    <div className="team-stats">
      <div className="team-stats__toolbar">
        <div className="team-stats__periods" role="group" aria-label="Stats time range">
          {PERIODS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`team-stats__period-btn ${period === item.id ? 'is-active' : ''}`}
              aria-pressed={period === item.id}
              onClick={() => setPeriod(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {data.coverage.monthsCovered.length > 0 && (
        <p className="team-stats__coverage">
          Covering {formatMonthLabel(data.coverage.monthsCovered[0]!)}
          {data.coverage.monthsCovered.length > 1
            ? ` – ${formatMonthLabel(data.coverage.monthsCovered[data.coverage.monthsCovered.length - 1]!)}`
            : ''}
          {data.coverage.hasRollups ? ' (includes preserved monthly rollups)' : ''}
        </p>
      )}

      <section className="team-stats__kpi-grid" aria-label="Collection summary">
        <div className="team-stats__card">
          <span className="team-stats__label">Total data points</span>
          <strong className="team-stats__value">{data.totalDataPoints.toLocaleString()}</strong>
          <span className="team-stats__meta">{data.activeDays} active {data.activeDays === 1 ? 'day' : 'days'}</span>
        </div>
        <div className="team-stats__card">
          <span className="team-stats__label">Daily average</span>
          <strong className="team-stats__value">{data.avgPerDay.toLocaleString()}</strong>
          <span className="team-stats__meta">readings per active day</span>
        </div>
        <div className="team-stats__card">
          <span className="team-stats__label">Busiest day</span>
          <strong className="team-stats__value">{data.busiestDay ? data.busiestDay.count.toLocaleString() : '—'}</strong>
          <span className="team-stats__meta">{data.busiestDay ? data.busiestDay.date : 'No readings yet'}</span>
        </div>
        <div className="team-stats__card">
          <span className="team-stats__label">Top device</span>
          <strong className="team-stats__value">
            {data.topDevice ? (data.topDevice.name ?? `#${data.topDevice.serial}`) : '—'}
          </strong>
          <span className="team-stats__meta">
            {data.topDevice ? `${data.topDevice.sharePct}% of team data` : 'No devices yet'}
          </span>
        </div>
      </section>

      <section>
        <h4 className="team-stats__section-title">Records &amp; extremes</h4>
        <div className="team-stats__extremes-grid">
          <div className="team-stats__metric-card">
            <div className="team-stats__metric-head">
              <span className="team-stats__metric-title">
                <IconTemperature size={18} />
                Temperature
              </span>
              <span className="team-stats__metric-avg">
                Avg {data.metrics.temperature.average !== null ? formatTemp(data.metrics.temperature.average) : '—'}
              </span>
            </div>
            <div className="team-stats__metric-row">
              <div className="team-stats__extreme">
                <span className="team-stats__label">Highest</span>
                <strong className="team-stats__extreme-val">
                  {data.metrics.temperature.max ? formatTemp(data.metrics.temperature.max.value) : '—'}
                </strong>
                <span className="team-stats__extreme-meta">{formatExtremeMeta(data.metrics.temperature.max)}</span>
              </div>
              <div className="team-stats__extreme">
                <span className="team-stats__label">Lowest</span>
                <strong className="team-stats__extreme-val">
                  {data.metrics.temperature.min ? formatTemp(data.metrics.temperature.min.value) : '—'}
                </strong>
                <span className="team-stats__extreme-meta">{formatExtremeMeta(data.metrics.temperature.min)}</span>
              </div>
            </div>
          </div>

          <div className="team-stats__metric-card">
            <div className="team-stats__metric-head">
              <span className="team-stats__metric-title">
                <IconDroplet size={18} />
                Humidity
              </span>
              <span className="team-stats__metric-avg">
                Avg {data.metrics.humidity.average !== null ? `${data.metrics.humidity.average.toFixed(1)}%` : '—'}
              </span>
            </div>
            <div className="team-stats__metric-row">
              <div className="team-stats__extreme">
                <span className="team-stats__label">Highest</span>
                <strong className="team-stats__extreme-val">
                  {data.metrics.humidity.max ? `${data.metrics.humidity.max.value.toFixed(1)}%` : '—'}
                </strong>
                <span className="team-stats__extreme-meta">{formatExtremeMeta(data.metrics.humidity.max)}</span>
              </div>
              <div className="team-stats__extreme">
                <span className="team-stats__label">Lowest</span>
                <strong className="team-stats__extreme-val">
                  {data.metrics.humidity.min ? `${data.metrics.humidity.min.value.toFixed(1)}%` : '—'}
                </strong>
                <span className="team-stats__extreme-meta">{formatExtremeMeta(data.metrics.humidity.min)}</span>
              </div>
            </div>
          </div>

          <div className="team-stats__metric-card">
            <div className="team-stats__metric-head">
              <span className="team-stats__metric-title">
                <IconGauge size={18} />
                Air pressure
              </span>
              <span className="team-stats__metric-avg">
                Avg {data.metrics.airPressure.average !== null ? `${data.metrics.airPressure.average.toFixed(1)} hPa` : '—'}
              </span>
            </div>
            <div className="team-stats__metric-row">
              <div className="team-stats__extreme">
                <span className="team-stats__label">Highest</span>
                <strong className="team-stats__extreme-val">
                  {data.metrics.airPressure.max ? `${data.metrics.airPressure.max.value.toFixed(1)} hPa` : '—'}
                </strong>
                <span className="team-stats__extreme-meta">{formatExtremeMeta(data.metrics.airPressure.max)}</span>
              </div>
              <div className="team-stats__extreme">
                <span className="team-stats__label">Lowest</span>
                <strong className="team-stats__extreme-val">
                  {data.metrics.airPressure.min ? `${data.metrics.airPressure.min.value.toFixed(1)} hPa` : '—'}
                </strong>
                <span className="team-stats__extreme-meta">{formatExtremeMeta(data.metrics.airPressure.min)}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {data.monthlyCounts.length > 0 && (
        <section>
          <h4 className="team-stats__section-title">Monthly volume</h4>
          <div className="team-stats__bars" aria-label="Monthly data point volume">
            {data.monthlyCounts.map((item) => (
              <div key={item.month} className="team-stats__bar" title={`${formatMonthLabel(item.month)}: ${item.count.toLocaleString()} readings`}>
                <div
                  className="team-stats__bar-col"
                  style={{ height: `${Math.max(8, (item.count / maxMonthCount) * 100)}%` }}
                />
                <span className="team-stats__bar-label">{formatMonthShort(item.month)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {data.devices.length > 0 && (
        <section>
          <h4 className="team-stats__section-title">Device contributions</h4>
          <div className="team-stats__table-wrap">
            <table className="team-stats__table">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Location</th>
                  <th>Readings</th>
                  <th>Share</th>
                  <th>Registered</th>
                </tr>
              </thead>
              <tbody>
                {data.devices.map((device) => (
                  <tr key={device.serial}>
                    <td>{device.name ?? `Device ${device.serial}`}</td>
                    <td>{device.locationName ?? '—'}</td>
                    <td>{device.count.toLocaleString()}</td>
                    <td>{device.sharePct}%</td>
                    <td>{formatDisplayDate(device.registeredAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section>
        <h4 className="team-stats__section-title">Platform activity</h4>
        <div className="team-stats__activity-grid">
          <div className="team-stats__card">
            <span className="team-stats__label">Saved queries</span>
            <strong className="team-stats__value">{data.activity.savedQueries.toLocaleString()}</strong>
          </div>
          <div className="team-stats__card">
            <span className="team-stats__label">Saved forecasts</span>
            <strong className="team-stats__value">{data.activity.savedForecasts.toLocaleString()}</strong>
          </div>
          <div className="team-stats__card">
            <span className="team-stats__label">Alerts</span>
            <strong className="team-stats__value">{data.activity.alertsConfigured.toLocaleString()}</strong>
            <span className="team-stats__meta">{data.activity.alertsFiring} firing</span>
          </div>
          <div className="team-stats__card">
            <span className="team-stats__label">Integrations</span>
            <strong className="team-stats__value">{data.activity.integrations.toLocaleString()}</strong>
          </div>
          <div className="team-stats__card">
            <span className="team-stats__label">Credits spent</span>
            <strong className="team-stats__value">{data.activity.creditsSpent.toLocaleString()}</strong>
          </div>
          <div className="team-stats__card">
            <span className="team-stats__label">Members / devices</span>
            <strong className="team-stats__value">{data.activity.membersCount} / {data.activity.devicesCount}</strong>
            <span className="team-stats__meta">{data.activity.locationsCount} {data.activity.locationsCount === 1 ? 'location' : 'locations'}</span>
          </div>
        </div>
      </section>
    </div>
  );
}
