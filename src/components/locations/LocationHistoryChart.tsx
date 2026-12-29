import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Chart } from 'chart.js';
import {
  IconAlertCircle,
  IconDownload,
  IconMaximize,
  IconMessagePlus,
  IconMinimize,
} from '@tabler/icons-react';
import type { DeviceSummary } from '@common';
import { api } from '../../lib/api';
import { useTemperatureUnit } from '../../context';
import {
  CHART_COLORS,
  createLineGraphConfig,
  fade,
  resolveCssColor,
  type ChartTooltipItem,
} from '../../lib/chartTheme';
import { slugifyFilename } from '../../lib/export';
import { GraphAnnotationsOverlay, LineGraph, useGraphAnnotationsPrefs } from '../graphs';
import type { LineGraphAxisData } from '../graphs/types';
import { ToggleDropdown, Tooltip } from '../common';
import '../devices/DevicesPanel.css';

type PeriodKey = '1h' | '24h' | '7d' | '30d';
type MetricKey = 'temperature' | 'humidity' | 'airPressure';

const PERIODS: readonly { key: PeriodKey; label: string }[] = [
  { key: '1h', label: '1h' },
  { key: '24h', label: '24h' },
  { key: '7d', label: '7d' },
  { key: '30d', label: '30d' },
];

const METRICS: readonly { key: MetricKey; label: string; unit: string }[] = [
  { key: 'temperature', label: 'Temp', unit: '°' },
  { key: 'humidity', label: 'Humidity', unit: '%' },
  { key: 'airPressure', label: 'Pressure', unit: 'hPa' },
];

const SERIES_COLORS = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#06b6d4',
  '#f97316',
  '#ec4899',
];

function deviceLabel(device: DeviceSummary): string {
  return device.name?.trim() || `Device ${device.serial}`;
}

function formatAxisTime(ts: number, period: PeriodKey): string {
  const date = new Date(ts);
  if (period === '1h' || period === '24h') {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

type Props = {
  locationId: string;
  locationName: string;
  devices: DeviceSummary[];
};

export const LocationHistoryChart = ({ locationId, locationName, devices }: Props) => {
  const { unit: tempUnit, convert: convertTemp } = useTemperatureUnit();
  const [period, setPeriod] = useState<PeriodKey>('24h');
  const [metric, setMetric] = useState<MetricKey>('temperature');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const annPrefs = useGraphAnnotationsPrefs();
  const bodyRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<Chart<'line'> | undefined>(undefined);

  const serialsKey = useMemo(
    () => devices.map((d) => d.serial).sort((a, b) => a - b).join(','),
    [devices],
  );

  const historyQuery = useQuery({
    queryKey: ['locations', locationId, 'history', period, serialsKey],
    queryFn: async () => {
      const results = await Promise.all(
        devices.map(async (device) => {
          const response = await api.devices.getDataPoints(device.serial, { period });
          return { device, dataPoints: response.dataPoints };
        }),
      );
      return results;
    },
    enabled: devices.length > 0,
    staleTime: 60_000,
    meta: { persist: false },
  });

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === bodyRef.current);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && document.fullscreenElement !== bodyRef.current) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  const toggleFullscreen = useCallback(async () => {
    const el = bodyRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      await document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
      return;
    }
    if (isFullscreen) {
      setIsFullscreen(false);
      return;
    }
    if (typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen();
        setIsFullscreen(true);
        return;
      } catch {
        // Fallback to CSS overlay fullscreen
      }
    }
    setIsFullscreen(true);
  }, [isFullscreen]);

  const handleDownloadPng = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const url = chart.toBase64Image('image/png', 1);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slugifyFilename(locationName, 'location')}-${metric}-${period}.png`;
    link.click();
  }, [locationName, metric, period]);

  const { datasets, totalPoints, minX, maxX } = useMemo(() => {
    const series = historyQuery.data ?? [];
    let count = 0;
    let earliest = Infinity;
    let latest = -Infinity;

    const built: LineGraphAxisData[] = series.map(({ device, dataPoints }, index) => {
      const color = SERIES_COLORS[index % SERIES_COLORS.length]!;
      const points = dataPoints
        .map((point) => {
          const ts = new Date(point.timestamp).getTime();
          if (!Number.isFinite(ts)) return null;
          const raw =
            metric === 'temperature'
              ? point.temperature
              : metric === 'humidity'
                ? point.humidity
                : point.airPressure;
          if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
          const y = metric === 'temperature' ? convertTemp(raw) : raw;
          if (ts < earliest) earliest = ts;
          if (ts > latest) latest = ts;
          count += 1;
          return { x: ts, y };
        })
        .filter((p): p is { x: number; y: number } => p !== null)
        .sort((a, b) => a.x - b.x);

      return {
        label: deviceLabel(device),
        data: points,
        parsing: false,
        borderColor: color,
        backgroundColor: fade(color, 0.14),
        borderWidth: 2,
        pointRadius: points.length <= 40 ? 2 : 0,
        pointHitRadius: 8,
        pointHoverRadius: 4,
        tension: 0.25,
        fill: false,
        spanGaps: false,
      };
    });

    return {
      datasets: built,
      totalPoints: count,
      minX: Number.isFinite(earliest) ? earliest : undefined,
      maxX: Number.isFinite(latest) ? latest : undefined,
    };
  }, [historyQuery.data, metric, convertTemp]);

  const unitLabel =
    metric === 'temperature'
      ? `°${tempUnit}`
      : metric === 'humidity'
        ? '%'
        : 'hPa';

  const config = useMemo(() => {
    const base = createLineGraphConfig({
      showLegend: datasets.length > 0,
      styledLegend: true,
      zoomMinRange: 5 * 60 * 1000,
      zoomWindow:
        minX !== undefined && maxX !== undefined && maxX > minX
          ? { initialMin: minX, initialMax: maxX, limitMin: minX, limitMax: maxX }
          : null,
      tooltipCallbacks: {
        title: (items: ChartTooltipItem[]) => {
          const x = items[0]?.parsed.x;
          return typeof x === 'number' ? new Date(x).toLocaleString() : '';
        },
        label: (item: ChartTooltipItem) => {
          const dsLabel = datasets[item.datasetIndex]?.label ?? 'Device';
          const y = item.parsed.y;
          if (typeof y !== 'number') return `${dsLabel}: —`;
          const decimals = metric === 'airPressure' ? 0 : 1;
          return `${dsLabel}: ${y.toFixed(decimals)} ${unitLabel}`;
        },
      },
      animate: false,
    });

    return {
      ...base,
      scales: {
        x: {
          type: 'linear' as const,
          display: true,
          grid: { color: resolveCssColor(CHART_COLORS.grid) },
          ticks: {
            color: resolveCssColor(CHART_COLORS.mutedText),
            maxTicksLimit: 7,
            callback: (value: number | string) =>
              typeof value === 'number' ? formatAxisTime(value, period) : String(value),
          },
          border: { color: resolveCssColor(CHART_COLORS.border) },
        },
        y: {
          type: 'linear' as const,
          display: true,
          position: 'left' as const,
          grid: { color: resolveCssColor(CHART_COLORS.grid) },
          ticks: {
            color: resolveCssColor(CHART_COLORS.mutedText),
            maxTicksLimit: 6,
            callback: (value: number | string) => {
              if (typeof value !== 'number') return String(value);
              return `${metric === 'airPressure' ? value.toFixed(0) : value.toFixed(1)} ${unitLabel}`;
            },
          },
          border: { color: resolveCssColor(CHART_COLORS.border) },
        },
      },
    };
  }, [datasets, metric, minX, maxX, period, unitLabel]);

  if (devices.length === 0) return null;

  return (
    <section className="devices__graphs locations__history-section" aria-label="Location history">
      <div className="devices__graphs-controls">
        <div className="locations__history-metrics" role="group" aria-label="Metric">
          {METRICS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`locations__segmented-btn${metric === item.key ? ' is-active' : ''}`}
              aria-pressed={metric === item.key}
              onClick={() => setMetric(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="devices__graphs-controls-right">
          <div className="devices__layers-selector">
            <ToggleDropdown
              buttonLabel="Visibility"
              options={['Annotations', 'Comments', 'Alerts', 'Events']}
              value={[
                ...(annPrefs.visible ? ['Annotations'] : []),
                ...(annPrefs.showComments ? ['Comments'] : []),
                ...(annPrefs.showAlerts ? ['Alerts'] : []),
                ...(annPrefs.showEvents ? ['Events'] : []),
              ]}
              onChange={(labels) => {
                annPrefs.setVisibility({
                  visible: labels.includes('Annotations'),
                  showComments: labels.includes('Comments'),
                  showAlerts: labels.includes('Alerts'),
                  showEvents: labels.includes('Events'),
                });
              }}
              placeholder="Visibility"
            />
          </div>
          <div className="locations__history-metrics" role="group" aria-label="Time period">
            {PERIODS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`locations__segmented-btn${period === item.key ? ' is-active' : ''}`}
                aria-pressed={period === item.key}
                onClick={() => setPeriod(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div
        ref={bodyRef}
        className={`devices__graphs-body${isFullscreen ? ' is-fullscreen' : ''}`}
      >
        <div className="devices__chart-card locations__history-card">
          <div className="devices__graph-top-actions">
            <Tooltip content={annPrefs.annotateMode ? 'Exit annotate mode' : 'Annotate graph'}>
              <button
                type="button"
                className={`devices__fullscreen-btn${annPrefs.annotateMode ? ' is-active' : ''}`}
                aria-label={annPrefs.annotateMode ? 'Exit annotate mode' : 'Annotate graph'}
                aria-pressed={annPrefs.annotateMode}
                onClick={annPrefs.toggleAnnotateMode}
                disabled={totalPoints === 0}
              >
                <IconMessagePlus size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </Tooltip>
            <Tooltip content="Download chart PNG">
              <button
                type="button"
                className="devices__export-iconBtn"
                aria-label="Download chart PNG"
                onClick={handleDownloadPng}
                disabled={totalPoints === 0}
              >
                <IconDownload size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </Tooltip>
            <Tooltip content={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
              <button
                type="button"
                className="devices__fullscreen-btn"
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                onClick={() => void toggleFullscreen()}
              >
                {isFullscreen ? (
                  <IconMinimize size={16} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <IconMaximize size={16} strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
            </Tooltip>
          </div>

          {historyQuery.isPending ? (
            <div className="locations__history-empty">Loading history…</div>
          ) : historyQuery.isError ? (
            <div className="locations__error" role="alert">
              <IconAlertCircle size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>Failed to load location history.</span>
            </div>
          ) : totalPoints === 0 ? (
            <div className="locations__history-empty">
              No readings recorded in this location for the last {period}.
            </div>
          ) : (
            <div className="devices__chart-container locations__history-graph">
              <GraphAnnotationsOverlay
                chartRef={chartRef}
                scopeType="location"
                scopeId={locationId}
                metricKey={metric}
                fromMs={minX}
                toMs={maxX}
                filter={{
                  visible: annPrefs.visible,
                  showComments: annPrefs.showComments,
                  showAlerts: annPrefs.showAlerts,
                  showEvents: annPrefs.showEvents,
                  annotateMode: annPrefs.annotateMode,
                }}
                onExitAnnotateMode={annPrefs.exitAnnotateMode}
              >
                <LineGraph
                  ref={chartRef}
                  data={{ datasets }}
                  config={config}
                  ariaLabel={`${locationName} ${metric} history over the last ${period}`}
                />
              </GraphAnnotationsOverlay>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
