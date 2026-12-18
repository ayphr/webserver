import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IconActivity,
  IconAlertTriangle,
  IconArrowRight,
  IconBell,
  IconCpu,
  IconDeviceDesktopAnalytics,
  IconMapPin,
  IconPlus,
  IconSearch,
  IconTerminal2,
} from '@tabler/icons-react';
import { Button } from '../../components/common';
import { LineGraph } from '../../components/graphs';
import type { LineGraphConfig, LineGraphData } from '../../components/graphs/types';
import { createLineGraphConfig } from '../../lib/chartTheme';
import { EXTERNAL_URLS } from '../../lib/externalUrls';
import logoSvg from '../../assets/logo.svg';
import type { ViewportTier } from './useViewportTier';

const ICON = { size: 16, stroke: 1.5 } as const;

type TimeRange = '1h' | '24h' | '7d';

const DEVICES = [
  { name: 'Geo 01', place: 'Cold room', reading: '21.4 °C', status: 'online' },
  { name: 'Geo 02', place: 'Greenhouse', reading: '24.8 °C', status: 'online' },
  { name: 'Geo 03', place: 'Workshop', reading: '18.2 °C', status: 'warn' },
];

const RANGE_SNAPSHOTS: Record<
  TimeRange,
  {
    temp: string;
    tempDelta: string;
    humidity: string;
    humidityDelta: string;
    pressure: string;
    pressureDelta: string;
    recorded: number[];
    forecast: number[];
  }
> = {
  '1h': {
    temp: '21.4 °C',
    tempDelta: '+0.2 °C vs 1h ago',
    humidity: '47.2 %',
    humidityDelta: '-0.4 % vs 1h ago',
    pressure: '1012 hPa',
    pressureDelta: 'Steady vs 1h ago',
    recorded: [21.2, 21.3, 21.3, 21.2, 21.4, 21.3, 21.4, 21.5, 21.4, 21.4, 21.3, 21.4, 21.4],
    forecast: [21.4, 21.5, 21.5, 21.6, 21.6],
  },
  '24h': {
    temp: '21.4 °C',
    tempDelta: '+0.6 °C vs 1h ago',
    humidity: '47.2 %',
    humidityDelta: '-1.1 % vs 1h ago',
    pressure: '1012 hPa',
    pressureDelta: 'Steady vs 1h ago',
    recorded: [20.8, 20.9, 21.1, 21.0, 21.3, 21.6, 21.4, 21.2, 21.5, 21.9, 21.7, 21.5, 21.4],
    forecast: [21.4, 21.5, 21.7, 21.6, 21.9],
  },
  '7d': {
    temp: '21.1 °C',
    tempDelta: '+1.2 °C vs last wk',
    humidity: '48.6 %',
    humidityDelta: '+2.3 % vs last wk',
    pressure: '1010 hPa',
    pressureDelta: '-2 hPa vs last wk',
    recorded: [20.5, 20.7, 21.0, 21.4, 21.2, 20.9, 20.8, 21.1, 21.5, 21.6, 21.3, 21.2, 21.1],
    forecast: [21.1, 21.3, 21.4, 21.5, 21.7],
  },
};

const CHART_START = new Date(2026, 10, 26, 9, 0).getTime();
const CHART_STEP_MS = 30 * 60 * 1000;

const chartPoint = (value: number, index: number) => ({
  x: CHART_START + index * CHART_STEP_MS,
  y: value,
});

const timeLabel = (value: number) =>
  new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export const HeroAppWindow = ({ tier = 'desktop' }: { tier?: ViewportTier }) => {
  const [range, setRange] = useState<TimeRange>('24h');
  const [phoneTab, setPhoneTab] = useState<'chart' | 'devices'>('chart');

  const isPhone = tier === 'phone';
  const isTablet = tier === 'tablet';
  const isDesktop = tier === 'desktop';
  const snapshot = RANGE_SNAPSHOTS[range];

  const lineColor = '#ededed';
  const forecastColor = '#4ade80';
  const tickColor = '#76767d';
  const gridColor = 'rgba(237, 237, 237, 0.06)';

  const chartData: LineGraphData = {
    datasets: [
      {
        label: 'Recorded',
        data: snapshot.recorded.map(chartPoint),
        parsing: false,
        borderColor: lineColor,
        backgroundColor: 'transparent',
        fill: false,
        tension: 0.3,
        borderWidth: 2,
        pointRadius: 0,
        pointHitRadius: 6,
        pointHoverRadius: 4,
      },
      {
        label: 'Forecast',
        data: snapshot.forecast.map((value, index) =>
          chartPoint(value, snapshot.recorded.length - 1 + index),
        ),
        parsing: false,
        borderColor: forecastColor,
        backgroundColor: 'transparent',
        fill: false,
        tension: 0.3,
        borderWidth: 2,
        borderDash: [4, 4],
        pointRadius: 0,
        pointHitRadius: 0,
        pointHoverRadius: 0,
      },
    ],
  };

  const baseConfig = createLineGraphConfig({
    showLegend: false,
    zoomMinRange: 1,
    tooltipCallbacks: {
      title: (items) => {
        const x = items[0]?.parsed?.x;
        return typeof x === 'number' ? timeLabel(x) : '';
      },
      label: (item) => {
        const value = item.parsed.y;
        if (value === null || !Number.isFinite(value)) return '';
        const region = item.datasetIndex === 1 ? 'Forecast' : 'Recorded';
        return `${region}: ${value.toFixed(1)} °C`;
      },
    },
  });

  const chartConfig = {
    ...baseConfig,
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 300 },
    interaction: { mode: 'point', intersect: true },
    plugins: {
      ...baseConfig.plugins,
      tooltip: {
        ...baseConfig.plugins.tooltip,
        mode: 'point',
        intersect: true,
        filter: (item: { datasetIndex: number }) => item.datasetIndex === 0,
      },
      zoom: {
        zoom: { wheel: { enabled: false }, pinch: { enabled: false } },
        pan: { enabled: false },
      },
    },
    scales: {
      x: {
        type: 'linear',
        min: CHART_START,
        max: CHART_START + 16 * CHART_STEP_MS,
        grid: { display: false },
        border: { display: false },
        ticks: {
          color: tickColor,
          stepSize: (isPhone ? 4 : 2) * 60 * 60 * 1000,
          maxTicksLimit: isPhone ? 3 : 5,
          callback: (value: number | string) => timeLabel(Number(value)),
        },
      },
      y: {
        type: 'linear',
        min: 20.4,
        max: 22.2,
        position: 'left',
        grid: { color: gridColor },
        border: { display: false },
        ticks: {
          color: tickColor,
          stepSize: isPhone ? 0.9 : 0.6,
          callback: (value: number | string) => `${Number(value).toFixed(1)} °C`,
        },
      },
    },
  } as LineGraphConfig;

  const rangeControl = (
    <div className="lp-window__segmented" role="group" aria-label="Time range">
      {(['1h', '24h', '7d'] as const).map((option) => (
        <button
          key={option}
          type="button"
          className={range === option ? 'is-active' : undefined}
          aria-pressed={range === option}
          onClick={() => setRange(option)}
        >
          {option}
        </button>
      ))}
    </div>
  );

  const chartCard = (
    <div className="lp-window__chart-card">
      <div className="lp-window__chart-head">
        <p>Temperature</p>
        <div className="lp-window__legend">
          <span>
            <i className="is-recorded" />
            Recorded
          </span>
          <span>
            <i className="is-forecast" />
            Forecast
          </span>
        </div>
      </div>
      <div className="lp-window__chart-canvas">
        <LineGraph
          data={chartData}
          config={chartConfig}
          ariaLabel="Temperature history with a short forecast"
          summary="Recorded temperature is steady near 21 degrees, with a mild rise forecast for the next two hours."
        />
      </div>
    </div>
  );

  const devicesCard = (
    <div className="lp-window__devices-card">
      <div className="lp-window__devices-head">
        <p>Devices</p>
        <span>3 online</span>
      </div>
      <ul className="lp-window__devices">
        {DEVICES.map((device) => (
          <li key={device.name}>
            <span className="lp-window__device-id">
              <span
                className={`lp-live-dot ${device.status === 'warn' ? 'is-warn' : ''}`}
                aria-hidden="true"
              />
              <span>
                <strong>{device.name}</strong>
                <small>{device.place}</small>
              </span>
            </span>
            <span className="lp-window__device-val">{device.reading}</span>
          </li>
        ))}
      </ul>
      <div className="lp-window__alert">
        <IconAlertTriangle size={15} stroke={1.5} aria-hidden="true" />
        <span>
          <strong>Workshop above 18 °C</strong>
          <small>12 min ago</small>
        </span>
      </div>
    </div>
  );

  if (isPhone) {
    return (
      <div className="lp-window-stage lp-window-stage--phone" id="product">
        <div className="lp-window lp-window--phone">
          <div className="lp-window__phone-head">
            <div>
              <p className="lp-window__phone-title">
                Cold room <span>Live</span>
              </p>
            </div>
            {rangeControl}
          </div>

          <div className="lp-window__stats lp-window__stats--phone">
            <div className="lp-stat lp-stat--compact">
              <p className="lp-stat__label">Temp</p>
              <p className="lp-stat__value">{snapshot.temp}</p>
            </div>
            <div className="lp-stat lp-stat--compact">
              <p className="lp-stat__label">Humidity</p>
              <p className="lp-stat__value">{snapshot.humidity}</p>
            </div>
            <div className="lp-stat lp-stat--compact">
              <p className="lp-stat__label">Pressure</p>
              <p className="lp-stat__value">{snapshot.pressure.replace(' hPa', '')}</p>
              <p className="lp-stat__unit">hPa</p>
            </div>
          </div>

          <div className="lp-window__phone-tabs" role="tablist" aria-label="Dashboard view">
            <button
              type="button"
              role="tab"
              aria-selected={phoneTab === 'chart'}
              className={phoneTab === 'chart' ? 'is-active' : undefined}
              onClick={() => setPhoneTab('chart')}
            >
              Chart
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={phoneTab === 'devices'}
              className={phoneTab === 'devices' ? 'is-active' : undefined}
              onClick={() => setPhoneTab('devices')}
            >
              Devices (3)
            </button>
          </div>

          {phoneTab === 'chart' ? (
            <>
              {chartCard}
              <div className="lp-window__alert lp-window__alert--inline">
                <IconAlertTriangle size={15} stroke={1.5} aria-hidden="true" />
                <span>
                  <strong>Workshop above 18 °C</strong>
                  <small>12 min ago</small>
                </span>
              </div>
            </>
          ) : (
            devicesCard
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="lp-window-stage" id="product">
      <div className="lp-window">
        <div className="lp-window__chrome" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>

        <div className="lp-window__shell">
          {isDesktop && (
            <aside className="lp-window__sidebar" aria-hidden="true">
              <div className="lp-window__brand">
                <img src={logoSvg} alt="" />
                <span>Ayphr</span>
              </div>

              <div className="lp-window__search">
                <IconSearch size={14} stroke={1.5} />
                <span>Search</span>
              </div>

              <ul className="lp-window__menu">
                <li className="is-active">
                  <IconActivity {...ICON} />
                  <span>Overview</span>
                </li>
                <li>
                  <IconCpu {...ICON} />
                  <span>Devices</span>
                  <span className="lp-window__count">3</span>
                </li>
                <li>
                  <IconTerminal2 {...ICON} />
                  <span>Queries</span>
                </li>
                <li>
                  <IconMapPin {...ICON} />
                  <span>Locations</span>
                </li>
                <li>
                  <IconBell {...ICON} />
                  <span>Alerts</span>
                </li>
              </ul>
            </aside>
          )}

          <div className="lp-window__content">
            {isTablet && (
              <div className="lp-window__tablet-nav" aria-hidden="true">
                <div className="lp-window__brand">
                  <img src={logoSvg} alt="" />
                  <span>Ayphr</span>
                </div>
                <ul className="lp-window__tablet-tabs">
                  <li className="is-active">Overview</li>
                  <li>Devices</li>
                  <li>Queries</li>
                  <li>Alerts</li>
                </ul>
              </div>
            )}

            <div className="lp-window__topbar">
              <div className="lp-window__crumb">
                <IconActivity size={15} stroke={1.5} aria-hidden="true" />
                <span>Overview</span>
              </div>
              <div className="lp-window__controls">
                {rangeControl}
                <span className="lp-window__filter">All locations</span>
              </div>
            </div>

            <div className="lp-window__header">
              <p className="lp-window__date">
                Cold room <span>Live</span>
              </p>
            </div>

            <div className="lp-window__stats">
              <div className="lp-stat">
                <p className="lp-stat__label">Temperature</p>
                <p className="lp-stat__value">{snapshot.temp}</p>
                <p className="lp-stat__delta is-pos">{snapshot.tempDelta}</p>
              </div>
              <div className="lp-stat">
                <p className="lp-stat__label">Humidity</p>
                <p className="lp-stat__value">{snapshot.humidity}</p>
                <p className="lp-stat__delta">{snapshot.humidityDelta}</p>
              </div>
              <div className="lp-stat">
                <p className="lp-stat__label">Pressure</p>
                <p className="lp-stat__value">{snapshot.pressure}</p>
                <p className="lp-stat__delta">{snapshot.pressureDelta}</p>
              </div>
            </div>

            <div className="lp-window__panels">
              {chartCard}
              {devicesCard}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const CAPABILITIES = [
  {
    icon: IconDeviceDesktopAnalytics,
    title: 'One dashboard for every device',
    body: 'Live values, logs and history sit together. Filter by device or location and stop stitching exports together.',
    shortBody: 'Live values, logs and history in one place.',
  },
  {
    icon: IconTerminal2,
    title: 'Query in TQL, or ask Iris',
    body: 'Write TQL when you want precision. Describe the result when you do not, and Iris drafts the query for you.',
    shortBody: 'Write TQL directly, or let Iris draft it.',
  },
  {
    icon: IconBell,
    title: 'Alerts that reach people',
    body: 'Send device alerts to email, browser push, Discord, Slack or your own webhook, and mute the types you do not need.',
    shortBody: 'Email, push, Discord, Slack or webhooks.',
  },
];

export const Capabilities = ({ tier = 'desktop' }: { tier?: ViewportTier }) => {
  const isPhone = tier === 'phone';

  return (
    <section className="lp-section" aria-labelledby="capabilities-title">
      <header className="lp-section__head">
        <h2 id="capabilities-title" className="lp-section__title">
          Less plumbing, more signal
        </h2>
        <p className="lp-section__lede">
          {isPhone
            ? 'Collection, storage and delivery handled for you.'
            : 'Ayphr handles collection, storage and delivery so your team can spend its time on the readings themselves.'}
        </p>
      </header>

      <div className={`lp-capabilities ${isPhone ? 'lp-capabilities--list' : ''}`}>
        {CAPABILITIES.map((item) => {
          const Icon = item.icon;
          return (
            <article key={item.title} className="lp-cap-card">
              <span className="lp-cap-card__icon">
                <Icon size={18} stroke={1.5} aria-hidden="true" />
              </span>
              <div className="lp-cap-card__content">
                <h3 className="lp-cap-card__title">{item.title}</h3>
                <p className="lp-cap-card__body">{isPhone ? item.shortBody : item.body}</p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};

const TQL_EXAMPLES = [
  {
    id: 'latest',
    label: 'Live readings',
    query: `findAll()\n  then sortDescending(p -> { p.timestamp })\n  then select(p -> { p.device }, p -> { p.temperature })\n  then limit(3)`,
    columns: ['timestamp', 'device', 'temperature'] as const,
    rows: [
      ['14:15', 'Geo 01', '21.4 °C'],
      ['14:14', 'Geo 02', '24.8 °C'],
      ['14:12', 'Geo 03', '18.2 °C'],
    ],
  },
  {
    id: 'threshold',
    label: 'Threshold alerts',
    query: `findAll(p -> { p.device == "Geo 03" } & { p.temperature > 18.0 })\n  then sortDescending(p -> { p.timestamp })\n  then select(p -> { p.temperature }, p -> { p.humidity })\n  then limit(3)`,
    columns: ['timestamp', 'temperature', 'humidity'] as const,
    rows: [
      ['14:12', '18.4 °C', '41.5 %'],
      ['14:00', '18.2 °C', '41.8 %'],
      ['13:45', '18.1 °C', '42.0 %'],
    ],
  },
  {
    id: 'averages',
    label: 'Hourly averages',
    query: `findAll()\n  then window('1h', 'avg', p -> { p.temperature })\n  then sortDescending(p -> { p.timestamp })\n  then limit(3)`,
    columns: ['timestamp', 'temperature', 'count'] as const,
    rows: [
      ['14:00', '21.4 °C', '12'],
      ['13:00', '21.1 °C', '12'],
      ['12:00', '20.8 °C', '12'],
    ],
  },
];

const TQL_KEYWORDS = new Set([
  'findAll',
  'findFirst',
  'findLast',
  'count',
  'exists',
  'then',
  'and',
  'or',
  'not',
  'in',
  'between',
  'is',
  'null',
  'missing',
  'present',
  'contains',
  'startsWith',
  'endsWith',
  'true',
  'false',
]);

const TQL_FUNCTIONS = new Set([
  'sortAscending',
  'sortDescending',
  'limit',
  'offset',
  'skip',
  'slice',
  'head',
  'tail',
  'timeRange',
  'select',
  'project',
  'omit',
  'rename',
  'distinct',
  'dedup',
  'dropNulls',
  'fill',
  'fillPrevious',
  'clamp',
  'movingAverage',
  'rate',
  'diff',
  'window',
  'resample',
  'summary',
  'filter',
  'compute',
  'groupBy',
  'avg',
  'min',
  'max',
  'sum',
  'median',
  'stddev',
]);

const TQL_TOKEN_RE =
  /('[^']*'|"[^"]*"|\b[A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b|->|>=|<=|==|!=|=~|!~|[&|!<>+\-*/%])/g;

const renderHighlightedTql = (query: string) =>
  query.split('\n').map((line, lineIndex) => {
    const parts: React.ReactNode[] = [];
    let lastIndex = 0;

    for (const match of line.matchAll(TQL_TOKEN_RE)) {
      const token = match[0];
      const start = match.index ?? 0;

      if (start > lastIndex) {
        parts.push(line.slice(lastIndex, start));
      }

      if (token.startsWith('"') || token.startsWith("'")) {
        parts.push(
          <span key={`${lineIndex}-${start}`} className="lp-tok-string">
            {token}
          </span>,
        );
      } else if (token.includes('.') && /^[A-Za-z_]/.test(token)) {
        parts.push(
          <span key={`${lineIndex}-${start}`} className="lp-tok-prop">
            {token}
          </span>,
        );
      } else if (TQL_KEYWORDS.has(token)) {
        parts.push(
          <span key={`${lineIndex}-${start}`} className="lp-tok-keyword">
            {token}
          </span>,
        );
      } else if (TQL_FUNCTIONS.has(token)) {
        parts.push(
          <span key={`${lineIndex}-${start}`} className="lp-tok-fn">
            {token}
          </span>,
        );
      } else if (/^\d/.test(token)) {
        parts.push(
          <span key={`${lineIndex}-${start}`} className="lp-tok-num">
            {token}
          </span>,
        );
      } else if (/^(?:->|>=|<=|==|!=|=~|!~|[&|!<>+\-*/%])$/.test(token)) {
        parts.push(
          <span key={`${lineIndex}-${start}`} className="lp-tok-op">
            {token}
          </span>,
        );
      } else {
        parts.push(token);
      }

      lastIndex = start + token.length;
    }

    if (lastIndex < line.length) {
      parts.push(line.slice(lastIndex));
    }

    return (
      <span key={lineIndex} className="lp-tql__line">
        {parts}
        {'\n'}
      </span>
    );
  });

export const TqlSection = ({ tier = 'desktop' }: { tier?: ViewportTier }) => {
  const [activeId, setActiveId] = useState(TQL_EXAMPLES[0].id);
  const tqlBaseId = useId();
  const current = TQL_EXAMPLES.find((ex) => ex.id === activeId) ?? TQL_EXAMPLES[0];
  const isPhone = tier === 'phone';
  const isDesktop = tier === 'desktop';

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = TQL_EXAMPLES.findIndex((ex) => ex.id === current.id);
    if (currentIndex === -1) return;

    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % TQL_EXAMPLES.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + TQL_EXAMPLES.length) % TQL_EXAMPLES.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = TQL_EXAMPLES.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const nextExample = TQL_EXAMPLES[nextIndex];
      setActiveId(nextExample.id);
      document.getElementById(`${tqlBaseId}-tab-${nextExample.id}`)?.focus();
    }
  };

  return (
    <section className="lp-section" id="queries" aria-labelledby="tql-title">
      <header className="lp-section__head">
        <h2 id="tql-title" className="lp-section__title">
          Query exact readings in TQL
        </h2>
        <p className="lp-section__lede">
          {isPhone
            ? 'Shape device history with concise queries, or ask Iris to draft one.'
            : 'Shape device history into tables or series with a concise query language, or describe what you need and let Iris draft it.'}
        </p>
      </header>

      <div className="lp-tql">
        <div className="lp-tql__sidebar">
          <div
            className="lp-tql__tabs"
            role="tablist"
            aria-label="TQL query examples"
            aria-orientation={isDesktop ? 'vertical' : 'horizontal'}
            onKeyDown={handleTabKeyDown}
          >
            {TQL_EXAMPLES.map((example) => {
              const isActive = example.id === current.id;
              return (
                <button
                  key={example.id}
                  id={`${tqlBaseId}-tab-${example.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`${tqlBaseId}-panel`}
                  tabIndex={isActive ? 0 : -1}
                  className={`lp-tql__tab ${isActive ? 'is-active' : ''}`}
                  onClick={() => setActiveId(example.id)}
                >
                  <span>{example.label}</span>
                  {isDesktop && <IconArrowRight size={15} stroke={1.5} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          {isDesktop && (
            <a
              href={EXTERNAL_URLS.tqlDocs}
              target="_blank"
              rel="noopener noreferrer"
              className="lp-tql__docs-link"
            >
              Read TQL documentation
            </a>
          )}
        </div>

        <div
          id={`${tqlBaseId}-panel`}
          className="lp-tql__panel"
          role="tabpanel"
          aria-labelledby={`${tqlBaseId}-tab-${current.id}`}
        >
          <pre className="lp-tql__code">
            <code>{renderHighlightedTql(current.query)}</code>
          </pre>

          {isPhone ? (
            <ul className="lp-tql__cards" aria-label="Query results">
              {current.rows.map((row, idx) => (
                <li key={`${current.id}-${idx}`} className="lp-tql__card-row">
                  <div className="lp-tql__card-meta">
                    <span className="lp-tql__card-time">{row[0]}</span>
                    <span className="lp-tql__card-label">{row[1]}</span>
                  </div>
                  <span className="lp-tql__val">{row[2]}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="lp-tql__table-wrap">
              <table className="lp-tql__table">
                <thead>
                  <tr>
                    {current.columns.map((col) => (
                      <th key={col}>{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {current.rows.map((row, idx) => (
                    <tr key={`${current.id}-${idx}`}>
                      <td>{row[0]}</td>
                      <td>{row[1]}</td>
                      <td className="lp-tql__val">{row[2]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {!isDesktop && (
          <a
            href={EXTERNAL_URLS.tqlDocs}
            target="_blank"
            rel="noopener noreferrer"
            className="lp-tql__docs-link lp-tql__docs-link--inline"
          >
            Read TQL documentation
          </a>
        )}
      </div>
    </section>
  );
};

export const Hardware = ({ tier = 'desktop' }: { tier?: ViewportTier }) => {
  const isPhone = tier === 'phone';

  return (
    <section className="lp-section lp-hardware" id="hardware" aria-labelledby="hardware-title">
      <div className="lp-hardware__grid">
        <div className="lp-hardware__copy">
          <h2 id="hardware-title" className="lp-section__title">
            We make the sensor too
          </h2>
          <p className="lp-section__lede">
            {isPhone
              ? 'Geo Gen-1 is built for continuous readings. Pre-orders open in 2027.'
              : 'The first-generation Geo sensor is a quiet, continuous node built for the same job: readings you do not have to think about. Pre-orders open in 2027.'}
          </p>

          <div className="lp-hardware__actions">
            <Button
              href={EXTERNAL_URLS.store}
              target="_blank"
              rel="noopener noreferrer"
              variant="secondary"
              className="lp-btn lp-btn--secondary"
            >
              <span>Shop hardware</span>
              <IconArrowRight size={16} stroke={1.5} aria-hidden="true" />
            </Button>
            <Link to="/link" className="lp-text-link">
              Connect a device
            </Link>
          </div>
        </div>

        <dl className="lp-specs">
          <div className="lp-specs__row">
            <dt>Model</dt>
            <dd>Geo Gen-1</dd>
          </div>
          <div className="lp-specs__row">
            <dt>Operation</dt>
            <dd>Continuous telemetry</dd>
          </div>
          <div className="lp-specs__row">
            <dt>Pairing</dt>
            <dd>Code via /link</dd>
          </div>
          <div className="lp-specs__row">
            <dt>Availability</dt>
            <dd>Pre-orders 2027</dd>
          </div>
        </dl>
      </div>
    </section>
  );
};

const FAQ = [
  {
    question: 'What is Ayphr?',
    answer:
      'Ayphr is a dashboard for sensor readings. Devices send their data in, and your team reads it, queries it and acts on it from one place.',
  },
  {
    question: 'When can I get the Geo sensor?',
    answer:
      'The first generation Geo sensor opens for pre-orders in 2027. The store is the place to follow availability and hardware details.',
  },
  {
    question: 'How does a device get linked?',
    answer:
      'Open the connect page, enter the code shown on your device and choose a location. Ayphr confirms the link and the device starts sending readings to your account.',
  },
  {
    question: 'What is TQL?',
    answer:
      'TQL is the query language in the Queries panel. Use it to shape readings into the table or series you need. If you would rather describe the result, Iris can draft the query for you.',
  },
  {
    question: 'Can I share devices with a team?',
    answer:
      'Yes. Invite teammates, set their roles and keep an audit trail in the Team panel. Devices stay in one place for everyone who needs them.',
  },
  {
    question: 'Where do alerts go?',
    answer:
      'Email and browser push are set in the Notifications panel. Discord, Slack and custom webhooks are set in Integrations, so alerts can land where your team already works.',
  },
  {
    question: 'Do forecasts use my own history?',
    answer:
      'Yes. The Forecast tab builds a forecast from the device history you already have. Pick a history window and a horizon, and Ayphr projects the next readings from there.',
  },
];

export const Faq = () => {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const baseId = useId();

  return (
    <section className="lp-section lp-faq" id="faq" aria-labelledby="faq-title">
      <div className="lp-faq__grid">
        <header className="lp-faq__head">
          <h2 id="faq-title" className="lp-section__title">
            Questions
          </h2>
          <p className="lp-section__lede">The details, before you start.</p>
        </header>

        <div className="lp-faq__list">
          {FAQ.map((item, index) => {
            const isOpen = openIndex === index;
            const buttonId = `${baseId}-faq-${index}`;
            const panelId = `${baseId}-panel-${index}`;

            return (
              <div key={item.question} className="lp-faq__item">
                <h3 className="lp-faq__heading">
                  <button
                    type="button"
                    id={buttonId}
                    className="lp-faq__summary"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpenIndex(isOpen ? null : index)}
                  >
                    <span>{item.question}</span>
                    <IconPlus size={16} stroke={1.5} className="lp-faq__icon" aria-hidden="true" />
                  </button>
                </h3>
                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  aria-hidden={!isOpen}
                  className={`lp-faq__panel ${isOpen ? 'is-open' : ''}`}
                >
                  <div className="lp-faq__panel-inner">
                    <p className="lp-faq__answer">{item.answer}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

export const FinalCta = () => (
  <section className="lp-final" aria-labelledby="final-title">
    <div className="lp-final__card">
      <div>
        <h2 id="final-title" className="lp-section__title">
          Start with a free account
        </h2>
        <p className="lp-section__lede">
          Link a device, run your first query and see every reading in one place.
        </p>
      </div>
      <div className="lp-final__actions">
        <Button to="/auth/register" variant="primary" className="lp-btn lp-btn--primary">
          <span>Create free account</span>
          <IconArrowRight size={16} stroke={1.75} aria-hidden="true" />
        </Button>
        <Link to="/auth/login" className="lp-text-link">
          Sign in
        </Link>
      </div>
    </div>
  </section>
);

export const SiteFooter = ({ tier = 'desktop' }: { tier?: ViewportTier }) => {
  const year = new Date().getFullYear();
  const isPhone = tier === 'phone';

  return (
    <footer className="lp-footer">
      <div className="lp-footer__inner">
        <div className="lp-footer__top">
          <div className="lp-footer__brand">
            <Link to="/" className="lp-brand">
              <img src={logoSvg} alt="" className="lp-brand__logo" />
              <span>Ayphr</span>
            </Link>
            <p className="lp-footer__tagline">Sensor data, without the plumbing.</p>
          </div>

          <nav className="lp-footer__links" aria-label="Footer">
            <div>
              <p className="lp-footer__label">Product</p>
              <a href="#product">Overview</a>
              <a href="#queries">TQL queries</a>
              <a href="#hardware">Hardware</a>
              <a href={EXTERNAL_URLS.store} target="_blank" rel="noopener noreferrer">
                Store
              </a>
            </div>
            <div>
              <p className="lp-footer__label">Resources</p>
              <a href={EXTERNAL_URLS.tqlDocs} target="_blank" rel="noopener noreferrer">
                TQL documentation
              </a>
              <Link to="/link">Connect a device</Link>
              <Link to="/auth/login">Sign in</Link>
            </div>
            {!isPhone && (
              <div>
                <p className="lp-footer__label">Policies</p>
                <Link to="/policies/terms">Terms</Link>
                <Link to="/policies/privacy">Privacy</Link>
                <Link to="/policies/refunds">Refunds</Link>
              </div>
            )}
          </nav>
        </div>

        <div className="lp-footer__bottom">
          <p>© {year} Ayphr</p>
          {isPhone ? (
            <div className="lp-footer__policies-inline">
              <Link to="/policies/terms">Terms</Link>
              <Link to="/policies/privacy">Privacy</Link>
              <Link to="/policies/refunds">Refunds</Link>
            </div>
          ) : (
            <Link to="/auth/register">Create account</Link>
          )}
        </div>
      </div>
    </footer>
  );
};
