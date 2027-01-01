import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAdjustmentsHorizontal,
  IconAlertCircle,
  IconArrowsExchange,
  IconChartLine,
  IconChevronDown,
  IconChevronUp,
  IconDownload,
  IconPlayerPlay,
  IconRefresh,
  IconX,
} from '@tabler/icons-react';
import type { ScriptableLineSegmentContext } from 'chart.js';
import type { DataPoint, ForecastOutput } from '@common';
import {
  FORECAST_STEP_SECONDS,
  forecastHorizons,
  fuseSiblingHistories,
} from '@common';
import { api } from '../../lib/api';
import { toDate } from '../../lib/date';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import { useTemperatureUnit } from '../../context/TemperatureUnitContext';
import { CHART_COLORS, createLineGraphConfig, fade, resolveCssColor } from '../../lib/chartTheme';
import { temperatureUnitSymbol } from '../../lib/temperature';
import { Button, ProgressBar, Select, Slider, Toggle } from '../common';
import type { AlertDraft } from '../automations';
import { LineGraph } from '../graphs';
import type { LineGraphConfig, LineGraphData } from '../graphs/types';
import {
  ALGORITHM_CATALOG,
  MAX_HORIZON_MINUTES,
  METRIC_BY_KEY,
  MIN_HORIZON_MINUTES,
  MODELLING_METRICS,
  ZERO_OFFSETS,
  applyOffsetsToHistory,
  convertMetricDelta,
  convertMetricValue,
  exportComparisonCsv,
  exportForecastCsv,
  formatHorizon,
  formatMetricUnit,
  parseHorizonInput,
  runForecastAsync,
  type MetricKey,
  type OffsetMode,
  type ScenarioConfig,
} from './modellingUtils';
import {
  runWalkForwardBacktest,
  type BacktestMetric,
  type BacktestSummary,
} from './backtest';
import './ModellingPanel.css';

export type ModellingPanelProps = {
  locked: boolean;
  maxRetentionDays: number;
  onNavigate?: (tab: string) => void;
  onCreateAlert?: (draft: AlertDraft) => void;
};

type ViewTab = 'forecast' | 'compare' | 'backtest';

const VALID_VIEWS = new Set<ViewTab>(['forecast', 'compare', 'backtest']);
const DEFAULT_HORIZON_MINUTES = 1440; // 24h
const QUICK_HORIZONS = [
  { label: '6h', minutes: 360 },
  { label: '12h', minutes: 720 },
  { label: '24h', minutes: 1440 },
  { label: '48h', minutes: 2880 },
  { label: '3d', minutes: 4320 },
  { label: '7d', minutes: 10080 },
];
const HISTORY_SNAP_DAYS = [3, 7, 14, 30, 60];
const FORECAST_MAX_ZOOM_IN_MS = 60 * 1000;
const ZOOM_PAD_RATIO = 0.02;

const CORE_METRICS = MODELLING_METRICS.filter((m) => m.group === 'core');
const PSYCHROMETRIC_METRICS = MODELLING_METRICS.filter((m) => m.group === 'psychrometric');

function makeDefaultScenario(
  label: string,
  maxRetentionDays: number,
  horizonMinutes = DEFAULT_HORIZON_MINUTES,
  historyDays = 7,
): ScenarioConfig {
  return {
    label,
    horizonMinutes,
    historyDays: Math.min(historyDays, Math.max(1, maxRetentionDays)),
    offsetMode: 'psychrometric',
    offsets: { ...ZERO_OFFSETS },
  };
}

function scenarioFingerprint(cfg: ScenarioConfig): string {
  return JSON.stringify([
    cfg.horizonMinutes,
    cfg.historyDays,
    cfg.offsetMode,
    cfg.offsets.temperatureC,
    cfg.offsets.humidityPct,
    cfg.offsets.pressureHpa,
  ]);
}

function formatShortTime(ts: number): string {
  return new Date(ts).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function computeHistoryQuality(points: DataPoint[], horizonMinutes: number, historyDays: number) {
  if (points.length === 0) {
    return {
      count: 0,
      maxGapMinutes: 0,
      hasGapWarning: false,
      hasHorizonRatioWarning: horizonMinutes > historyDays * 1440 * 0.5,
    };
  }
  let maxGapMs = 0;
  for (let i = 1; i < points.length; i += 1) {
    const gap = toDate(points[i]!.timestamp).getTime() - toDate(points[i - 1]!.timestamp).getTime();
    if (gap > maxGapMs) maxGapMs = gap;
  }
  const maxGapMinutes = Math.round(maxGapMs / 60000);
  return {
    count: points.length,
    maxGapMinutes,
    hasGapWarning: maxGapMinutes > 60,
    hasHorizonRatioWarning: horizonMinutes > historyDays * 1440 * 0.5,
  };
}

function deriveHistoryMetric(p: DataPoint, key: MetricKey): number | null {
  if (key === 'temperature') return p.temperature;
  if (key === 'humidity') return p.humidity;
  if (key === 'pressure') return p.airPressure;
  return null;
}

function hasActiveOffsets(cfg: ScenarioConfig): boolean {
  return (
    cfg.offsets.temperatureC !== 0 ||
    cfg.offsets.humidityPct !== 0 ||
    cfg.offsets.pressureHpa !== 0
  );
}

function readInitialUrlState() {
  if (typeof window === 'undefined') {
    return {
      view: 'forecast' as ViewTab,
      serial: null as number | null,
      horizon: null as number | null,
      history: null as number | null,
      metrics: null as MetricKey[] | null,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const rawView = params.get('mview') as ViewTab | null;
  const view: ViewTab = rawView && VALID_VIEWS.has(rawView) ? rawView : 'forecast';
  const rawSerial = Number(params.get('mdev'));
  const serial = Number.isInteger(rawSerial) && rawSerial > 0 ? rawSerial : null;
  const rawHorizon = params.get('mhor');
  const horizon = rawHorizon ? parseHorizonInput(rawHorizon) : null;
  const rawHist = Number(params.get('mhist'));
  const history = Number.isInteger(rawHist) && rawHist >= 1 ? rawHist : null;
  const rawMetrics = params.get('mmet');
  const metrics = rawMetrics
    ? rawMetrics.split(',').filter((k): k is MetricKey => k in METRIC_BY_KEY)
    : null;
  return {
    view,
    serial,
    horizon,
    history,
    metrics: metrics && metrics.length > 0 ? metrics : null,
  };
}

export function ModellingPanel({
  locked,
  maxRetentionDays,
  onNavigate,
}: ModellingPanelProps) {
  const { unit: tempUnit } = useTemperatureUnit();
  const tempSymbol = temperatureUnitSymbol(tempUnit);
  const devicesQuery = useDevicesMine();
  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const safeMaxDays = Math.max(1, Math.round(maxRetentionDays || 30));

  const initUrl = useMemo(() => readInitialUrlState(), []);

  const [selectedSerial, setSelectedSerial] = useState<number | null>(initUrl.serial);
  const [view, setView] = useState<ViewTab>(initUrl.view);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorScenario, setInspectorScenario] = useState<'A' | 'B'>('A');
  const [modelsOpen, setModelsOpen] = useState(false);

  const [scenarioA, setScenarioA] = useState<ScenarioConfig>(() =>
    makeDefaultScenario('Scenario A', safeMaxDays, initUrl.horizon ?? DEFAULT_HORIZON_MINUTES, initUrl.history ?? 7),
  );
  const [scenarioB, setScenarioB] = useState<ScenarioConfig>(() =>
    makeDefaultScenario('Scenario B', safeMaxDays, 2880, 14),
  );
  const [horizonDraftA, setHorizonDraftA] = useState(() =>
    formatHorizon(initUrl.horizon ?? DEFAULT_HORIZON_MINUTES),
  );
  const [horizonDraftB, setHorizonDraftB] = useState(() => formatHorizon(2880));
  const [horizonError, setHorizonError] = useState<string | null>(null);

  const [selectedMetrics, setSelectedMetrics] = useState<MetricKey[]>(
    () => initUrl.metrics ?? ['temperature', 'humidity'],
  );
  const [showBands, setShowBands] = useState(true);
  const [showDiffChart, setShowDiffChart] = useState(false);
  const [useSiblings, setUseSiblings] = useState(true);
  const [siblingFilledCount, setSiblingFilledCount] = useState(0);

  const [historyA, setHistoryA] = useState<DataPoint[]>([]);
  const [outputA, setOutputA] = useState<ForecastOutput | null>(null);
  const [ranSigA, setRanSigA] = useState<string | null>(null);

  const [historyB, setHistoryB] = useState<DataPoint[]>([]);
  const [outputB, setOutputB] = useState<ForecastOutput | null>(null);
  const [ranSigB, setRanSigB] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const autoRunKeyRef = useRef<string | null>(null);

  // Backtest state
  const [backtestMetric, setBacktestMetric] = useState<BacktestMetric>('temperature');
  const [backtestHorizonMinutes, setBacktestHorizonMinutes] = useState(360);
  const [backtestWindowCount, setBacktestWindowCount] = useState(4);
  const [backtestLoading, setBacktestLoading] = useState(false);
  const [backtestProgress, setBacktestProgress] = useState(0);
  const [backtestError, setBacktestError] = useState<string | null>(null);
  const [backtestResult, setBacktestResult] = useState<BacktestSummary | null>(null);
  const backtestAbortRef = useRef<AbortController | null>(null);

  // Keep URL query params clean and shareable
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    params.set('mview', view);
    if (selectedSerial !== null) params.set('mdev', String(selectedSerial));
    params.set('mhor', formatHorizon(scenarioA.horizonMinutes));
    params.set('mhist', String(scenarioA.historyDays));
    params.set('mmet', selectedMetrics.join(','));
    const nextUrl = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
  }, [view, selectedSerial, scenarioA.horizonMinutes, scenarioA.historyDays, selectedMetrics]);

  // Default to first available device
  useEffect(() => {
    if (selectedSerial === null && devices.length > 0) {
      setSelectedSerial(devices[0]!.serial);
    }
  }, [devices, selectedSerial]);

  // Close floating inspector on Escape
  useEffect(() => {
    if (!inspectorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectorOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectorOpen]);

  // Abort in-flight work on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      backtestAbortRef.current?.abort();
    };
  }, []);

  const activeDevice = useMemo(
    () => devices.find((d) => d.serial === selectedSerial) ?? null,
    [devices, selectedSerial],
  );
  const deviceLabel = activeDevice ? activeDevice.name || `Device ${activeDevice.serial}` : 'Device';

  const siblingDevices = useMemo(() => {
    if (!activeDevice?.locationId) return [];
    return devices.filter(
      (d) => d.serial !== activeDevice.serial && d.locationId === activeDevice.locationId,
    );
  }, [activeDevice, devices]);

  const isCompare = view === 'compare';
  const isStaleA = outputA !== null && ranSigA !== `${selectedSerial}:${scenarioFingerprint(scenarioA)}`;
  const isStaleB = outputB !== null && ranSigB !== `${selectedSerial}:${scenarioFingerprint(scenarioB)}`;
  const isChartDimmed = isStaleA || (isCompare && isStaleB) || loading;

  const fetchWindowHistory = useCallback(
    async (serial: number, days: number): Promise<DataPoint[]> => {
      const to = new Date();
      const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
      const range = { from: from.toISOString(), to: to.toISOString() };
      const res = await api.devices.getDataPoints(serial, range);
      const primary = res.dataPoints ?? [];

      if (useSiblings && siblingDevices.length > 0 && serial === selectedSerial) {
        const siblingResults = await Promise.all(
          siblingDevices.slice(0, 3).map(async (sib) => {
            try {
              const sibRes = await api.devices.getDataPoints(sib.serial, range);
              return sibRes.dataPoints ?? [];
            } catch {
              return [];
            }
          }),
        );
        const fused = fuseSiblingHistories(primary, siblingResults);
        setSiblingFilledCount(fused.filledCount);
        return fused.points;
      }

      setSiblingFilledCount(0);
      return primary;
    },
    [useSiblings, siblingDevices, selectedSerial],
  );

  const runScenario = useCallback(
    async (
      serial: number,
      config: ScenarioConfig,
      signal: AbortSignal,
      onPct: (pct: number) => void,
    ): Promise<{ history: DataPoint[]; output: ForecastOutput | null; rawCount: number }> => {
      const rawHistory = await fetchWindowHistory(serial, config.historyDays);
      if (signal.aborted) throw new DOMException('Forecast cancelled', 'AbortError');
      if (rawHistory.length === 0) return { history: [], output: null, rawCount: 0 };
      const adjusted = applyOffsetsToHistory(rawHistory, config.offsets, config.offsetMode);
      const horizons = forecastHorizons(config.horizonMinutes * 60, FORECAST_STEP_SECONDS);
      const output = await runForecastAsync(adjusted, horizons, { onProgress: onPct, signal });
      return { history: adjusted, output, rawCount: rawHistory.length };
    },
    [fetchWindowHistory],
  );

  const handleRun = useCallback(
    async (runBoth: boolean, overrideA?: ScenarioConfig) => {
      if (locked || selectedSerial === null) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const cfgA = overrideA ?? scenarioA;
      setLoading(true);
      setError(null);
      setProgress(0);
      try {
        if (!runBoth) {
          let activeCfg = cfgA;
          let res = await runScenario(selectedSerial, activeCfg, controller.signal, (p) =>
            setProgress(Math.round(p * 100)),
          );
          if (!res.output && !overrideA && activeCfg.historyDays < safeMaxDays) {
            const widened = { ...activeCfg, historyDays: safeMaxDays };
            const retry = await runScenario(selectedSerial, widened, controller.signal, (p) =>
              setProgress(Math.round(p * 100)),
            );
            activeCfg = widened;
            res = retry;
            if (retry.output) setScenarioA(widened);
          }
          if (!res.output) {
            setHistoryA([]);
            setOutputA(null);
            setError(
              res.rawCount === 0
                ? `No readings found for ${deviceLabel} in the last ${activeCfg.historyDays} days.`
                : `Found ${res.rawCount} readings in the last ${activeCfg.historyDays} days — not enough continuous data to forecast.`,
            );
            return;
          }
          setHistoryA(res.history);
          setOutputA(res.output);
          setRanSigA(`${selectedSerial}:${scenarioFingerprint(activeCfg)}`);
          setProgress(100);
        } else {
          const resA = await runScenario(selectedSerial, cfgA, controller.signal, (p) =>
            setProgress(Math.round(p * 50)),
          );
          const resB = await runScenario(selectedSerial, scenarioB, controller.signal, (p) =>
            setProgress(50 + Math.round(p * 50)),
          );
          if (!resA.output && !resB.output) {
            setOutputA(null);
            setOutputB(null);
            setError(`Not enough continuous data in the selected windows to forecast ${deviceLabel}.`);
            return;
          }
          if (resA.output) {
            setHistoryA(resA.history);
            setOutputA(resA.output);
            setRanSigA(`${selectedSerial}:${scenarioFingerprint(cfgA)}`);
          }
          if (resB.output) {
            setHistoryB(resB.history);
            setOutputB(resB.output);
            setRanSigB(`${selectedSerial}:${scenarioFingerprint(scenarioB)}`);
          }
          setProgress(100);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setError(null);
        } else {
          setError(err instanceof Error ? err.message : 'Failed to calculate forecast.');
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoading(false);
        }
      }
    },
    [locked, selectedSerial, scenarioA, scenarioB, runScenario, safeMaxDays, deviceLabel],
  );

  // Auto-run 24h forecast on open or device switch
  useEffect(() => {
    if (locked || selectedSerial === null || view === 'backtest') return;
    const key = `${selectedSerial}:${view === 'compare' ? 'compare' : 'single'}`;
    if (autoRunKeyRef.current === key) return;
    if (view === 'compare' && outputA && outputB && !isStaleA && !isStaleB) {
      autoRunKeyRef.current = key;
      return;
    }
    if (view === 'forecast' && outputA && !isStaleA && ranSigA?.startsWith(`${selectedSerial}:`)) {
      autoRunKeyRef.current = key;
      return;
    }
    autoRunKeyRef.current = key;
    void handleRun(view === 'compare');
  }, [locked, selectedSerial, view, handleRun, outputA, outputB, isStaleA, isStaleB, ranSigA]);

  const handleQuickHorizon = useCallback(
    (minutes: number, label: string) => {
      setHorizonError(null);
      const next = { ...scenarioA, horizonMinutes: minutes };
      setScenarioA(next);
      setHorizonDraftA(label);
      void handleRun(false, next);
    },
    [scenarioA, handleRun],
  );

  const handleCancelRun = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setProgress(0);
  }, []);

  const handleSwapScenarios = useCallback(() => {
    setScenarioA(scenarioB);
    setScenarioB(scenarioA);
    setHorizonDraftA(horizonDraftB);
    setHorizonDraftB(horizonDraftA);
    setHistoryA(historyB);
    setHistoryB(historyA);
    setOutputA(outputB);
    setOutputB(outputA);
    setRanSigA(ranSigB);
    setRanSigB(ranSigA);
  }, [
    scenarioA,
    scenarioB,
    horizonDraftA,
    horizonDraftB,
    historyA,
    historyB,
    outputA,
    outputB,
    ranSigA,
    ranSigB,
  ]);

  const commitHorizon = useCallback(
    (which: 'A' | 'B', raw: string) => {
      const parsed = parseHorizonInput(raw);
      if (parsed === null) {
        setHorizonError(
          `Enter ${formatHorizon(MIN_HORIZON_MINUTES)}–${formatHorizon(MAX_HORIZON_MINUTES)} (e.g. 48h, 3d, 90m).`,
        );
        return;
      }
      setHorizonError(null);
      if (which === 'A') {
        const next = { ...scenarioA, horizonMinutes: parsed };
        setScenarioA(next);
        setHorizonDraftA(formatHorizon(parsed));
      } else {
        setScenarioB((prev) => ({ ...prev, horizonMinutes: parsed }));
        setHorizonDraftB(formatHorizon(parsed));
      }
    },
    [scenarioA],
  );

  const toggleMetric = useCallback((key: MetricKey) => {
    setSelectedMetrics((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((k) => k !== key) : prev;
      }
      return [...prev, key];
    });
  }, []);

  const handleRunBacktest = useCallback(async () => {
    if (locked || selectedSerial === null) return;
    backtestAbortRef.current?.abort();
    const controller = new AbortController();
    backtestAbortRef.current = controller;

    setBacktestLoading(true);
    setBacktestError(null);
    setBacktestProgress(0);
    try {
      const history = await fetchWindowHistory(selectedSerial, scenarioA.historyDays);
      if (controller.signal.aborted) return;
      const summary = await runWalkForwardBacktest(history, {
        metric: backtestMetric,
        horizonMinutes: backtestHorizonMinutes,
        windowCount: backtestWindowCount,
        signal: controller.signal,
        onProgress: (p) => setBacktestProgress(Math.round(p * 100)),
      });
      if (!summary) {
        setBacktestError('Not enough continuous history for the chosen horizon and window count.');
        setBacktestResult(null);
        return;
      }
      setBacktestResult(summary);
      setBacktestProgress(100);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setBacktestError(err instanceof Error ? err.message : 'Backtest failed.');
      }
    } finally {
      if (backtestAbortRef.current === controller) {
        backtestAbortRef.current = null;
        setBacktestLoading(false);
      }
    }
  }, [
    locked,
    selectedSerial,
    fetchWindowHistory,
    scenarioA.historyDays,
    backtestMetric,
    backtestHorizonMinutes,
    backtestWindowCount,
  ]);

  const primaryMetric: MetricKey = selectedMetrics[0] ?? 'temperature';
  const quality = useMemo(
    () => computeHistoryQuality(historyA, scenarioA.horizonMinutes, scenarioA.historyDays),
    [historyA, scenarioA.horizonMinutes, scenarioA.historyDays],
  );

  // Compact readout metrics shown directly above the chart
  const readout = useMemo(() => {
    if (!outputA || outputA.horizons.length === 0) return null;
    const first = outputA.horizons[0]!;
    const last = outputA.horizons[outputA.horizons.length - 1]!;
    const meta = METRIC_BY_KEY[primaryMetric];
    const unit = formatMetricUnit(primaryMetric, tempUnit);
    const endVal = convertMetricValue(primaryMetric, last.point[primaryMetric], tempUnit);
    const startVal = convertMetricValue(primaryMetric, first.point[primaryMetric], tempUnit);
    const rangeVal = convertMetricDelta(primaryMetric, last.uncertainty[primaryMetric], tempUnit);
    const delta = endVal - startVal;
    return {
      label: meta.shortLabel,
      endText: `${endVal.toFixed(meta.decimals)} ${unit}`,
      rangeText: `±${rangeVal.toFixed(meta.decimals)}`,
      deltaText: `${delta >= 0 ? '+' : ''}${delta.toFixed(meta.decimals)} ${unit}`,
      endsAt: formatShortTime(last.targetTimestamp),
    };
  }, [outputA, primaryMetric, tempUnit]);

  const chartData = useMemo<LineGraphData>(() => {
    if (!outputA || outputA.horizons.length === 0) return { datasets: [] };
    const datasets: LineGraphData['datasets'] = [];
    const pointRadius = historyA.length > 80 ? 0 : 2;

    if (isCompare && showDiffChart && outputB && outputB.horizons.length > 0) {
      const len = Math.min(outputA.horizons.length, outputB.horizons.length);
      for (const key of selectedMetrics) {
        const meta = METRIC_BY_KEY[key];
        const color = resolveCssColor(`var(${meta.color})`);
        const diffPts = [];
        for (let i = 0; i < len; i += 1) {
          const hA = outputA.horizons[i]!;
          const hB = outputB.horizons[i]!;
          diffPts.push({
            x: hA.targetTimestamp,
            y:
              convertMetricValue(key, hB.point[key], tempUnit) -
              convertMetricValue(key, hA.point[key], tempUnit),
          });
        }
        datasets.push({
          label: `${meta.shortLabel} (B − A)`,
          data: diffPts,
          parsing: false,
          normalized: true,
          borderColor: color,
          backgroundColor: fade(color, 0.12),
          yAxisID: meta.axisId,
          tension: 0.2,
          fill: 'origin',
          borderWidth: 2,
          pointRadius: 0,
        });
      }
      return { datasets } as LineGraphData;
    }

    for (const key of selectedMetrics) {
      const meta = METRIC_BY_KEY[key];
      const color = resolveCssColor(`var(${meta.color})`);
      const isCore = meta.group === 'core';

      const histPoints = isCore
        ? historyA
            .map((p) => {
              const raw = deriveHistoryMetric(p, key);
              if (raw === null || !Number.isFinite(raw)) return null;
              return { x: toDate(p.timestamp).getTime(), y: convertMetricValue(key, raw, tempUnit) };
            })
            .filter((pt): pt is { x: number; y: number } => pt !== null)
        : [];

      const forecastPoints = outputA.horizons.map((h) => ({
        x: h.targetTimestamp,
        y: convertMetricValue(key, h.point[key], tempUnit),
      }));

      if (showBands) {
        datasets.push({
          label: `${meta.shortLabel} -2σ`,
          data: outputA.horizons.map((h) => ({
            x: h.targetTimestamp,
            y: convertMetricValue(key, h.point[key] - 2 * h.uncertainty[key], tempUnit),
          })),
          parsing: false,
          normalized: true,
          borderColor: 'transparent',
          backgroundColor: 'transparent',
          yAxisID: meta.axisId,
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: false,
        });
        datasets.push({
          label: `${meta.shortLabel} ±2σ`,
          data: outputA.horizons.map((h) => ({
            x: h.targetTimestamp,
            y: convertMetricValue(key, h.point[key] + 2 * h.uncertainty[key], tempUnit),
          })),
          parsing: false,
          normalized: true,
          borderColor: 'transparent',
          backgroundColor: fade(color, 0.08),
          yAxisID: meta.axisId,
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: '-1',
        });
        datasets.push({
          label: `${meta.shortLabel} -1σ`,
          data: outputA.horizons.map((h) => ({
            x: h.targetTimestamp,
            y: convertMetricValue(key, h.point[key] - h.uncertainty[key], tempUnit),
          })),
          parsing: false,
          normalized: true,
          borderColor: 'transparent',
          backgroundColor: 'transparent',
          yAxisID: meta.axisId,
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: false,
        });
        datasets.push({
          label: `${meta.shortLabel} ±1σ`,
          data: outputA.horizons.map((h) => ({
            x: h.targetTimestamp,
            y: convertMetricValue(key, h.point[key] + h.uncertainty[key], tempUnit),
          })),
          parsing: false,
          normalized: true,
          borderColor: 'transparent',
          backgroundColor: fade(color, 0.15),
          yAxisID: meta.axisId,
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: '-1',
        });
      }

      const boundary = histPoints.length;
      const combined = [...histPoints, ...forecastPoints];
      const isForecastSeg = (ctx: ScriptableLineSegmentContext) =>
        boundary === 0 || ctx.p0DataIndex >= boundary - 1;

      datasets.push({
        label: isCompare ? `${meta.shortLabel} (A)` : meta.shortLabel,
        data: combined,
        parsing: false,
        normalized: true,
        borderColor: color,
        backgroundColor: 'transparent',
        yAxisID: meta.axisId,
        tension: combined.length > 250 ? 0 : 0.22,
        fill: false,
        borderWidth: 2,
        borderDash: boundary === 0 ? [6, 4] : [],
        pointRadius,
        pointHoverRadius: 4,
        segment: {
          borderColor: (ctx: ScriptableLineSegmentContext) =>
            isForecastSeg(ctx) ? fade(color, 0.85) : color,
          borderDash: (ctx: ScriptableLineSegmentContext) =>
            isForecastSeg(ctx) ? [6, 4] : [],
        },
      });

      if (isCompare && outputB && outputB.horizons.length > 0) {
        datasets.push({
          label: `${meta.shortLabel} (B)`,
          data: outputB.horizons.map((h) => ({
            x: h.targetTimestamp,
            y: convertMetricValue(key, h.point[key], tempUnit),
          })),
          parsing: false,
          normalized: true,
          borderColor: fade(color, 0.65),
          backgroundColor: 'transparent',
          yAxisID: meta.axisId,
          tension: 0.22,
          fill: false,
          borderWidth: 1.75,
          borderDash: [2, 3],
          pointRadius: 0,
          pointHoverRadius: 3,
        });
      }
    }

    // Quiet vertical "Now" divider on primary axis
    if (outputA.anchorTimestamp) {
      const pMeta = METRIC_BY_KEY[primaryMetric];
      const ys: number[] = [];
      for (const h of outputA.horizons) {
        ys.push(convertMetricValue(primaryMetric, h.point[primaryMetric], tempUnit));
      }
      if (pMeta.group === 'core') {
        for (const p of historyA) {
          const raw = deriveHistoryMetric(p, primaryMetric);
          if (raw !== null && Number.isFinite(raw)) {
            ys.push(convertMetricValue(primaryMetric, raw, tempUnit));
          }
        }
      }
      if (ys.length > 0) {
        datasets.push({
          label: 'Now (anchor)',
          data: [
            { x: outputA.anchorTimestamp, y: Math.min(...ys) },
            { x: outputA.anchorTimestamp, y: Math.max(...ys) },
          ],
          parsing: false,
          normalized: true,
          borderColor: fade(resolveCssColor('var(--text-muted)'), 0.45),
          backgroundColor: 'transparent',
          yAxisID: pMeta.axisId,
          borderWidth: 1,
          borderDash: [3, 3],
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: false,
        });
      }
    }

    return { datasets } as LineGraphData;
  }, [
    outputA,
    outputB,
    historyA,
    selectedMetrics,
    showBands,
    showDiffChart,
    isCompare,
    tempUnit,
    primaryMetric,
  ]);

  const axisWindow = useMemo(() => {
    const timestamps: number[] = [];
    for (const p of historyA) timestamps.push(toDate(p.timestamp).getTime());
    const forecastTimestamps: number[] = [];
    if (outputA) {
      for (const h of outputA.horizons) {
        timestamps.push(h.targetTimestamp);
        forecastTimestamps.push(h.targetTimestamp);
      }
    }
    if (isCompare && outputB) {
      for (const h of outputB.horizons) {
        timestamps.push(h.targetTimestamp);
        forecastTimestamps.push(h.targetTimestamp);
      }
    }
    if (timestamps.length === 0) return null;

    let min = timestamps[0]!;
    let max = timestamps[0]!;
    for (const t of timestamps) {
      if (t < min) min = t;
      if (t > max) max = t;
    }
    const fullPad = Math.max(FORECAST_MAX_ZOOM_IN_MS, (max - min) * ZOOM_PAD_RATIO);
    const limitMin = min - fullPad;
    const limitMax = max + fullPad;

    // Auto-zoom to the forecast area with recent history lead-in so "Now" sits ~30% from the left.
    if (forecastTimestamps.length > 0 && outputA?.anchorTimestamp) {
      let fMax = forecastTimestamps[0]!;
      for (const t of forecastTimestamps) {
        if (t > fMax) fMax = t;
      }
      const forecastSpan = Math.max(FORECAST_MAX_ZOOM_IN_MS, fMax - outputA.anchorTimestamp);
      const leadIn = Math.max(2 * 60 * 60 * 1000, forecastSpan * 0.45);
      const trailPad = Math.max(FORECAST_MAX_ZOOM_IN_MS, forecastSpan * 0.04);
      return {
        initialMin: Math.max(limitMin, outputA.anchorTimestamp - leadIn),
        initialMax: Math.min(limitMax, fMax + trailPad),
        limitMin,
        limitMax,
      };
    }

    return { initialMin: limitMin, initialMax: limitMax, limitMin, limitMax };
  }, [historyA, outputA, outputB, isCompare]);

  const chartConfig = useMemo<LineGraphConfig>(() => {
    const usedAxes = new Set(selectedMetrics.map((k) => METRIC_BY_KEY[k].axisId));
    const scales: Record<string, unknown> = {
      x: {
        type: 'linear',
        ...(axisWindow ? { min: axisWindow.initialMin, max: axisWindow.initialMax } : {}),
        grid: { color: resolveCssColor(CHART_COLORS.grid) },
        ticks: {
          color: resolveCssColor(CHART_COLORS.mutedText),
          maxTicksLimit: 8,
          callback: (value: string | number) =>
            new Date(Number(value)).toLocaleString('en-GB', {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            }),
        },
      },
      y: {
        type: 'linear',
        display: usedAxes.has('y'),
        position: 'left',
        title: { display: true, text: tempSymbol, color: resolveCssColor(CHART_COLORS.mutedText) },
        grid: { color: resolveCssColor(CHART_COLORS.grid) },
        ticks: { color: resolveCssColor(CHART_COLORS.mutedText) },
      },
      y1: {
        type: 'linear',
        display: usedAxes.has('y1'),
        position: 'right',
        title: { display: true, text: 'RH / VPD / Ratio', color: resolveCssColor(CHART_COLORS.mutedText) },
        grid: { drawOnChartArea: false },
        ticks: { color: resolveCssColor(CHART_COLORS.mutedText) },
      },
      y2: {
        type: 'linear',
        display: usedAxes.has('y2'),
        position: 'right',
        title: { display: true, text: 'hPa / kJ/kg / kg/m³', color: resolveCssColor(CHART_COLORS.mutedText) },
        grid: { drawOnChartArea: false },
        ticks: { color: resolveCssColor(CHART_COLORS.mutedText) },
      },
    };

    const baseConfig = createLineGraphConfig({
      showLegend: true,
      styledLegend: true,
      animate: false,
      zoomMinRange: FORECAST_MAX_ZOOM_IN_MS,
      zoomWindow: axisWindow,
      enableDecimation: false,
      tooltipCallbacks: {
        title: (items) => {
          const x = items[0]?.parsed?.x;
          return typeof x === 'number' ? formatShortTime(x) : '';
        },
        label: (item) => {
          const label = chartData.datasets[item.datasetIndex]?.label ?? '';
          if (label.endsWith('-1σ') || label.endsWith('-2σ') || label === 'Now (anchor)') return '';
          const val = item.parsed.y;
          if (val === null || !Number.isFinite(val)) return '';
          return `${label}: ${val.toFixed(2)}`;
        },
      },
    });

    return {
      ...baseConfig,
      plugins: {
        ...baseConfig.plugins,
        legend: {
          ...baseConfig.plugins.legend,
          labels: {
            ...baseConfig.plugins.legend.labels,
            filter: (item: { text?: string }) => {
              const text = item.text ?? '';
              return (
                !text.endsWith('-1σ') &&
                !text.endsWith('±1σ') &&
                !text.endsWith('-2σ') &&
                !text.endsWith('±2σ') &&
                text !== 'Now (anchor)'
              );
            },
          },
        },
      },
      scales: scales as LineGraphConfig['scales'],
    };
  }, [selectedMetrics, axisWindow, tempSymbol, chartData.datasets]);

  const compareRows = useMemo(() => {
    if (!outputA || !outputB || outputA.horizons.length === 0 || outputB.horizons.length === 0) {
      return [];
    }
    return selectedMetrics.map((key) => {
      const meta = METRIC_BY_KEY[key];
      const unit = formatMetricUnit(key, tempUnit);
      const lastA = outputA.horizons[outputA.horizons.length - 1]!;
      const lastB = outputB.horizons[outputB.horizons.length - 1]!;
      const endA = convertMetricValue(key, lastA.point[key], tempUnit);
      const endB = convertMetricValue(key, lastB.point[key], tempUnit);
      const meanA =
        outputA.horizons.reduce((s, h) => s + convertMetricValue(key, h.point[key], tempUnit), 0) /
        outputA.horizons.length;
      const meanB =
        outputB.horizons.reduce((s, h) => s + convertMetricValue(key, h.point[key], tempUnit), 0) /
        outputB.horizons.length;
      return {
        key,
        label: meta.label,
        unit,
        decimals: meta.decimals,
        endA,
        endB,
        deltaEnd: endB - endA,
        meanA,
        meanB,
      };
    });
  }, [outputA, outputB, selectedMetrics, tempUnit]);

  const algorithmWeights = outputA?.activeRegime.algorithmWeights ?? [];
  const topAlgorithm = outputA?.activeRegime.topAlgorithms[0] ?? null;

  if (locked) {
    return (
      <div className="modelling__locked">
        <h2 className="modelling__locked-title">Modelling requires Pro or Business</h2>
        <p className="modelling__locked-desc">
          Run custom-horizon forecasts, compare what-if scenarios, backtest historical accuracy,
          and inspect derived psychrometric metrics.
        </p>
        <Button variant="primary" onClick={() => onNavigate?.('credits')}>
          View plans
        </Button>
      </div>
    );
  }

  const activeScenarioWhich: 'A' | 'B' = isCompare ? inspectorScenario : 'A';
  const activeCfg = activeScenarioWhich === 'A' ? scenarioA : scenarioB;
  const setActiveCfg = activeScenarioWhich === 'A' ? setScenarioA : setScenarioB;
  const activeDraft = activeScenarioWhich === 'A' ? horizonDraftA : horizonDraftB;
  const setActiveDraft = activeScenarioWhich === 'A' ? setHorizonDraftA : setHorizonDraftB;
  const activeHasOffsets = hasActiveOffsets(activeCfg);

  function renderInspector() {
    return (
      <>
        <div
          className="modelling__backdrop"
          aria-hidden="true"
          onClick={() => setInspectorOpen(false)}
        />
        <aside className="modelling__inspector" aria-label="Forecast settings">
          <div className="modelling__inspector-head">
            <span className="modelling__inspector-title">Settings</span>
            <button
              type="button"
              className="modelling__icon-btn"
              aria-label="Close settings"
              onClick={() => setInspectorOpen(false)}
            >
              <IconX size={15} />
            </button>
          </div>
          <div className="modelling__inspector-scroll">

        {isCompare && (
          <div className="modelling__seg" role="tablist" aria-label="Edit scenario">
            {(['A', 'B'] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={inspectorScenario === id}
                className={`modelling__seg-btn${inspectorScenario === id ? ' is-active' : ''}`}
                onClick={() => setInspectorScenario(id)}
              >
                Scenario {id}
              </button>
            ))}
          </div>
        )}

        {/* Custom Horizon */}
        <section className="modelling__section">
          <label className="modelling__label" htmlFor="modelling-custom-horizon">
            Custom horizon
          </label>
          <div className="modelling__inline-row">
            <input
              id="modelling-custom-horizon"
              type="text"
              className="modelling__input"
              value={activeDraft}
              onChange={(e) => setActiveDraft(e.target.value)}
              onBlur={() => commitHorizon(activeScenarioWhich, activeDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitHorizon(activeScenarioWhich, activeDraft);
              }}
              placeholder="e.g. 90m, 48h, 5d"
            />
          </div>
          {horizonError && <p className="modelling__field-error">{horizonError}</p>}
        </section>

        {/* History Window */}
        <section className="modelling__section">
          <div className="modelling__label-row">
            <span className="modelling__label">History window</span>
            <span className="modelling__mono">{activeCfg.historyDays}d</span>
          </div>
          <Slider
            ariaLabel={`History window for ${activeCfg.label}`}
            min={1}
            max={safeMaxDays}
            step={1}
            value={Math.min(activeCfg.historyDays, safeMaxDays)}
            onChange={(val) => setActiveCfg((prev) => ({ ...prev, historyDays: val }))}
          />
          <div className="modelling__chips">
            {HISTORY_SNAP_DAYS.filter((d) => d <= safeMaxDays).map((days) => (
              <button
                key={days}
                type="button"
                className={`modelling__chip${activeCfg.historyDays === days ? ' is-active' : ''}`}
                onClick={() => setActiveCfg((prev) => ({ ...prev, historyDays: days }))}
              >
                {days}d
              </button>
            ))}
          </div>
        </section>

        {/* Psychrometrics */}
        <section className="modelling__section">
          <span className="modelling__label">Psychrometrics</span>
          <div className="modelling__chips">
            {PSYCHROMETRIC_METRICS.map((m) => (
              <button
                key={m.key}
                type="button"
                title={m.description}
                className={`modelling__chip modelling__chip--metric${selectedMetrics.includes(m.key) ? ' is-active' : ''}`}
                onClick={() => toggleMetric(m.key)}
              >
                <span className="modelling__swatch" style={{ backgroundColor: `var(${m.color})` }} />
                {m.shortLabel}
              </button>
            ))}
          </div>
        </section>

        {/* What-if Shifts */}
        <section className="modelling__section">
          <div className="modelling__label-row">
            <span className="modelling__label">What-if shifts</span>
            {activeHasOffsets && (
              <button
                type="button"
                className="modelling__reset-link"
                onClick={() => setActiveCfg((prev) => ({ ...prev, offsets: { ...ZERO_OFFSETS } }))}
              >
                Reset
              </button>
            )}
          </div>

          <div className="modelling__shift-row">
            <div className="modelling__label-row">
              <span className="modelling__sublabel">Temp shift</span>
              <span className="modelling__mono">
                {activeCfg.offsets.temperatureC >= 0 ? '+' : ''}
                {convertMetricDelta('temperature', activeCfg.offsets.temperatureC, tempUnit).toFixed(1)}
                {formatMetricUnit('temperature', tempUnit)}
              </span>
            </div>
            <Slider
              ariaLabel="Temperature shift"
              min={-10}
              max={10}
              step={0.5}
              value={activeCfg.offsets.temperatureC}
              onChange={(val) =>
                setActiveCfg((prev) => ({
                  ...prev,
                  offsets: { ...prev.offsets, temperatureC: val },
                }))
              }
            />
          </div>

          <div className="modelling__shift-row">
            <div className="modelling__label-row">
              <span className="modelling__sublabel">Humidity shift</span>
              <span className="modelling__mono">
                {activeCfg.offsets.humidityPct >= 0 ? '+' : ''}
                {activeCfg.offsets.humidityPct}%
              </span>
            </div>
            <Slider
              ariaLabel="Humidity shift"
              min={-40}
              max={40}
              step={1}
              value={activeCfg.offsets.humidityPct}
              onChange={(val) =>
                setActiveCfg((prev) => ({
                  ...prev,
                  offsets: { ...prev.offsets, humidityPct: val },
                }))
              }
            />
          </div>

          <div className="modelling__shift-row">
            <div className="modelling__label-row">
              <span className="modelling__sublabel">Pressure shift</span>
              <span className="modelling__mono">
                {activeCfg.offsets.pressureHpa >= 0 ? '+' : ''}
                {activeCfg.offsets.pressureHpa} hPa
              </span>
            </div>
            <Slider
              ariaLabel="Pressure shift"
              min={-30}
              max={30}
              step={1}
              value={activeCfg.offsets.pressureHpa}
              onChange={(val) =>
                setActiveCfg((prev) => ({
                  ...prev,
                  offsets: { ...prev.offsets, pressureHpa: val },
                }))
              }
            />
          </div>

          <div className="modelling__toggle-row">
            <span className="modelling__sublabel">Keep moisture balanced</span>
            <Toggle
              checked={activeCfg.offsetMode === 'psychrometric'}
              onChange={(e) =>
                setActiveCfg((prev) => ({
                  ...prev,
                  offsetMode: (e.target.checked ? 'psychrometric' : 'bias') as OffsetMode,
                }))
              }
              aria-label="Keep moisture balanced when shifting temperature"
            />
          </div>
          <p className="modelling__hint">
            {activeCfg.offsetMode === 'psychrometric'
              ? 'Adjusts humidity realistically when temperature shifts.'
              : 'Applies flat sensor offsets independently.'}
          </p>
        </section>

        {/* Data options */}
        {siblingDevices.length > 0 && (
          <section className="modelling__section">
            <div className="modelling__toggle-row">
              <span className="modelling__sublabel">Fill gaps from nearby sensors</span>
              <Toggle
                checked={useSiblings}
                onChange={(e) => setUseSiblings(e.target.checked)}
                aria-label="Fill gaps from nearby sensors"
              />
            </div>
            <p className="modelling__hint">
              Uses {siblingDevices.length} other sensor{siblingDevices.length > 1 ? 's' : ''} in this
              location{siblingFilledCount > 0 ? ` (+${siblingFilledCount} pts filled)` : ''}.
            </p>
          </section>
        )}

        {/* Collapsible Model weights */}
        <section className="modelling__section modelling__section--last">
          <button
            type="button"
            className="modelling__accordion-btn"
            aria-expanded={modelsOpen}
            onClick={() => setModelsOpen((v) => !v)}
          >
            <span className="modelling__accordion-title">
              Model weights
              {topAlgorithm && <span className="modelling__pill">Top: {topAlgorithm}</span>}
            </span>
            {modelsOpen ? <IconChevronUp size={15} /> : <IconChevronDown size={15} />}
          </button>

          {modelsOpen && (
            <div className="modelling__weights">
              {algorithmWeights.length === 0 ? (
                <p className="modelling__hint">Run a forecast to view ensemble model weights.</p>
              ) : (
                algorithmWeights.map((entry) => {
                  const meta = ALGORITHM_CATALOG[entry.id] ?? {
                    name: entry.id,
                    family: 'Model',
                    description: 'Ensemble forecasting algorithm.',
                  };
                  const pct = Math.max(0, Math.min(100, entry.mean * 100));
                  return (
                    <div key={entry.id} className="modelling__weight-row" title={meta.description}>
                      <div className="modelling__label-row">
                        <span className="modelling__weight-name">
                          <span className="modelling__mono">{entry.id}</span> {meta.name}
                        </span>
                        <span className="modelling__mono">{pct.toFixed(1)}%</span>
                      </div>
                      <div className="modelling__weight-track">
                        <div className="modelling__weight-bar" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </section>

        </div>
        {(isStaleA || (isCompare && isStaleB)) && (
          <div className="modelling__inspector-footer">
            <Button
              variant="primary"
              fullWidth
              disabled={selectedSerial === null || loading}
              onClick={() => {
                setInspectorOpen(false);
                void handleRun(isCompare);
              }}
            >
              <IconRefresh size={14} aria-hidden="true" />
              Apply &amp; re-run
            </Button>
          </div>
        )}
      </aside>
      </>
    );
  }

  return (
    <div className="modelling">
      {/* Slim unified toolbar */}
      <header className="modelling__toolbar">
        <div className="modelling__toolbar-left">
          <div className="modelling__device-select">
            <Select
              aria-label="Select device"
              value={selectedSerial !== null ? String(selectedSerial) : ''}
              onChange={(e) => setSelectedSerial(Number(e.target.value))}
              options={devices.map((d) => ({
                value: String(d.serial),
                label: d.name || `Device ${d.serial}`,
              }))}
              placeholder={devicesQuery.isLoading ? 'Loading…' : 'Select device'}
              fullWidth
            />
          </div>

          <nav className="ui-tabs modelling__tabs" role="tablist" aria-label="Modelling views">
            {([
              { id: 'forecast', label: 'Forecast' },
              { id: 'compare', label: 'Compare' },
              { id: 'backtest', label: 'Backtest' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={view === tab.id}
                className={`ui-tab${view === tab.id ? ' ui-tab--active' : ''}`}
                onClick={() => setView(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="modelling__toolbar-right">
          {view === 'forecast' && (
            <div className="modelling__horizon-pills" role="group" aria-label="Forecast horizon">
              {QUICK_HORIZONS.map((h) => (
                <button
                  key={h.label}
                  type="button"
                  className={`modelling__pill-btn${scenarioA.horizonMinutes === h.minutes ? ' is-active' : ''}`}
                  onClick={() => handleQuickHorizon(h.minutes, h.label)}
                >
                  {h.label}
                </button>
              ))}
            </div>
          )}

          {view === 'compare' && (
            <>
              {loading ? (
                <Button variant="secondary" onClick={handleCancelRun}>
                  <IconX size={14} aria-hidden="true" />
                  Cancel ({progress}%)
                </Button>
              ) : (
                <Button
                  variant="primary"
                  disabled={selectedSerial === null}
                  onClick={() => void handleRun(true)}
                >
                  <IconPlayerPlay size={14} aria-hidden="true" />
                  Run both
                </Button>
              )}
            </>
          )}

          {view === 'backtest' && (
            <div className="modelling__backtest-controls">
              <Select
                aria-label="Backtest metric"
                value={backtestMetric}
                onChange={(e) => setBacktestMetric(e.target.value as BacktestMetric)}
                options={[
                  { value: 'temperature', label: 'Temp' },
                  { value: 'humidity', label: 'RH' },
                  { value: 'pressure', label: 'Pressure' },
                ]}
              />
              <Select
                aria-label="Backtest horizon"
                value={String(backtestHorizonMinutes)}
                onChange={(e) => setBacktestHorizonMinutes(Number(e.target.value))}
                options={[
                  { value: '60', label: '1h' },
                  { value: '180', label: '3h' },
                  { value: '360', label: '6h' },
                  { value: '720', label: '12h' },
                  { value: '1440', label: '24h' },
                ]}
              />
              <Select
                aria-label="Backtest windows"
                value={String(backtestWindowCount)}
                onChange={(e) => setBacktestWindowCount(Number(e.target.value))}
                options={[
                  { value: '3', label: '3 runs' },
                  { value: '4', label: '4 runs' },
                  { value: '6', label: '6 runs' },
                  { value: '8', label: '8 runs' },
                ]}
              />
              {backtestLoading ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    backtestAbortRef.current?.abort();
                    backtestAbortRef.current = null;
                    setBacktestLoading(false);
                    setBacktestProgress(0);
                  }}
                >
                  <IconX size={14} aria-hidden="true" />
                  {backtestProgress}%
                </Button>
              ) : (
                <Button
                  variant="primary"
                  disabled={selectedSerial === null}
                  onClick={() => void handleRunBacktest()}
                >
                  <IconPlayerPlay size={14} aria-hidden="true" />
                  Run
                </Button>
              )}
            </div>
          )}

          {view !== 'backtest' && (
            <button
              type="button"
              className={`modelling__inspector-toggle${inspectorOpen ? ' is-active' : ''}`}
              aria-expanded={inspectorOpen}
              aria-label="Open settings"
              onClick={() => setInspectorOpen((v) => !v)}
            >
              <IconAdjustmentsHorizontal size={15} />
              <span>Settings</span>
              {(isStaleA || (isCompare && isStaleB)) ? (
                <span className="modelling__dot modelling__dot--warn" aria-label="Changes pending" />
              ) : (hasActiveOffsets(scenarioA) || (isCompare && hasActiveOffsets(scenarioB))) ? (
                <span className="modelling__dot" aria-label="What-if shifts active" />
              ) : null}
            </button>
          )}
        </div>
      </header>

      {/* Main Forecast / Compare workspace */}
      {view !== 'backtest' && (
        <div className="modelling__main">
          {view === 'compare' && (
            <div className="modelling__compare-strip">
              <div className="modelling__compare-badges">
                <button
                  type="button"
                  className={`modelling__scenario-chip${inspectorOpen && inspectorScenario === 'A' ? ' is-active' : ''}`}
                  onClick={() => {
                    setInspectorScenario('A');
                    setInspectorOpen(true);
                  }}
                >
                  <strong>A</strong> {formatHorizon(scenarioA.horizonMinutes)} · {scenarioA.historyDays}d
                  {hasActiveOffsets(scenarioA) ? ' · shifted' : ''}
                </button>
                <button
                  type="button"
                  className="modelling__icon-btn"
                  title="Swap A and B"
                  aria-label="Swap scenarios A and B"
                  onClick={handleSwapScenarios}
                >
                  <IconArrowsExchange size={15} />
                </button>
                <button
                  type="button"
                  className={`modelling__scenario-chip${inspectorOpen && inspectorScenario === 'B' ? ' is-active' : ''}`}
                  onClick={() => {
                    setInspectorScenario('B');
                    setInspectorOpen(true);
                  }}
                >
                  <strong>B</strong> {formatHorizon(scenarioB.horizonMinutes)} · {scenarioB.historyDays}d
                  {hasActiveOffsets(scenarioB) ? ' · shifted' : ''}
                </button>
              </div>

              <div className="modelling__compare-actions">
                <button
                  type="button"
                  className={`modelling__chip${showDiffChart ? ' is-active' : ''}`}
                  onClick={() => setShowDiffChart((v) => !v)}
                >
                  B − A
                </button>
              </div>
            </div>
          )}

          {/* Full-width Hero Chart Card */}
          <div className="modelling__card modelling__chart-card">
            {loading && (
              <div className="modelling__progress-rail">
                <ProgressBar value={progress} />
              </div>
            )}

            <div className="modelling__chart-header">
              <div className="modelling__chart-top">
                {view === 'forecast' && readout ? (
                  <div className="modelling__hero-readout">
                    <span className="modelling__hero-value">{readout.endText}</span>
                    <span className="modelling__hero-range">{readout.rangeText}</span>
                    <span className="modelling__hero-delta">
                      {readout.deltaText} over {formatHorizon(scenarioA.horizonMinutes)}
                    </span>
                    {(quality.hasGapWarning || quality.hasHorizonRatioWarning) && (
                      <span className="modelling__hero-warn">
                        {quality.hasGapWarning ? `${quality.maxGapMinutes}m gap` : 'Long horizon'}
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="modelling__chart-title-quiet">
                    {view === 'compare'
                      ? showDiffChart ? 'Difference (B − A)' : 'Scenario A vs B'
                      : deviceLabel}
                  </span>
                )}

                <div className="modelling__chart-actions">
                  <button
                    type="button"
                    className={`modelling__chip${showBands ? ' is-active' : ''}`}
                    onClick={() => setShowBands((v) => !v)}
                    title="Show 68% and 95% confidence range"
                  >
                    Bands
                  </button>
                  <span className="modelling__action-divider" aria-hidden="true" />
                  <button
                    type="button"
                    className="modelling__icon-btn"
                    disabled={!outputA}
                    title="Export CSV"
                    aria-label="Export CSV"
                    onClick={() => {
                      if (!outputA) return;
                      if (isCompare && outputB) {
                        exportComparisonCsv(
                          outputA,
                          scenarioA,
                          outputB,
                          scenarioB,
                          deviceLabel,
                          tempUnit,
                          selectedMetrics,
                        );
                      } else {
                        exportForecastCsv(outputA, scenarioA, deviceLabel, tempUnit, selectedMetrics);
                      }
                    }}
                  >
                    <IconDownload size={15} />
                  </button>
                  {loading ? (
                    <button
                      type="button"
                      className="modelling__chip"
                      onClick={handleCancelRun}
                      title="Cancel forecast"
                    >
                      <IconX size={13} /> {progress}%
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="modelling__icon-btn"
                      disabled={selectedSerial === null}
                      title="Re-run forecast"
                      aria-label="Re-run forecast"
                      onClick={() => void handleRun(isCompare)}
                    >
                      <IconRefresh size={15} />
                    </button>
                  )}
                </div>
              </div>

              <div className="modelling__chips" role="group" aria-label="Metrics">
                {CORE_METRICS.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    title={m.description}
                    className={`modelling__chip${selectedMetrics.includes(m.key) ? ' is-active' : ''}`}
                    onClick={() => toggleMetric(m.key)}
                  >
                    <span className="modelling__swatch" style={{ backgroundColor: `var(${m.color})` }} />
                    {m.shortLabel}
                  </button>
                ))}
                {PSYCHROMETRIC_METRICS.filter((m) => selectedMetrics.includes(m.key)).map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    title={m.description}
                    className="modelling__chip is-active"
                    onClick={() => toggleMetric(m.key)}
                  >
                    <span className="modelling__swatch" style={{ backgroundColor: `var(${m.color})` }} />
                    {m.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            {error && outputA && (
              <div className="modelling__error-inline">
                <IconAlertCircle size={15} />
                <span>{error}</span>
              </div>
            )}

            {!outputA ? (
              <div className="modelling__empty">
                <span className="modelling__empty-icon" aria-hidden="true">
                  {error ? <IconAlertCircle size={18} /> : <IconChartLine size={18} />}
                </span>
                {loading ? (
                  <p>Generating {formatHorizon(scenarioA.horizonMinutes)} forecast for {deviceLabel}…</p>
                ) : error ? (
                  <>
                    <p className="modelling__empty-title">Couldn&apos;t generate a forecast</p>
                    <p>{error}</p>
                    <div className="modelling__empty-actions">
                      {scenarioA.historyDays < safeMaxDays && (
                        <Button
                          variant="primary"
                          onClick={() => {
                            const widened = { ...scenarioA, historyDays: safeMaxDays };
                            setScenarioA(widened);
                            void handleRun(isCompare, widened);
                          }}
                        >
                          Try {safeMaxDays}d history
                        </Button>
                      )}
                      <Button
                        variant={scenarioA.historyDays < safeMaxDays ? 'secondary' : 'primary'}
                        disabled={selectedSerial === null}
                        onClick={() => void handleRun(isCompare)}
                      >
                        <IconRefresh size={14} aria-hidden="true" />
                        Retry
                      </Button>
                    </div>
                  </>
                ) : selectedSerial === null ? (
                  <p>Select a device to run your forecast.</p>
                ) : (
                  <p>Preparing forecast for {deviceLabel}…</p>
                )}
              </div>
            ) : (
              <div className={`modelling__chart-wrap${isChartDimmed ? ' is-dimmed' : ''}`}>
                <LineGraph data={chartData} config={chartConfig} />
              </div>
            )}
          </div>

          {/* Compare summary table sits BELOW the chart */}
          {isCompare && compareRows.length > 0 && (
            <div className="modelling__card modelling__table-wrap">
              <table className="modelling__table">
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th className="is-num">A (end)</th>
                    <th className="is-num">B (end)</th>
                    <th className="is-num">Δ (B − A)</th>
                    <th className="is-num">Mean A / B</th>
                  </tr>
                </thead>
                <tbody>
                  {compareRows.map((row) => (
                    <tr key={row.key}>
                      <td>{row.label}</td>
                      <td className="is-mono is-num">{row.endA.toFixed(row.decimals)} {row.unit}</td>
                      <td className="is-mono is-num">{row.endB.toFixed(row.decimals)} {row.unit}</td>
                      <td className="is-mono is-num">
                        {row.deltaEnd >= 0 ? '+' : ''}
                        {row.deltaEnd.toFixed(row.decimals)} {row.unit}
                      </td>
                      <td className="is-mono is-num">
                        {row.meanA.toFixed(row.decimals)} / {row.meanB.toFixed(row.decimals)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {inspectorOpen && renderInspector()}
        </div>
      )}

      {/* Backtest view */}
      {view === 'backtest' && (
        <section className="modelling__card modelling__backtest" aria-label="Historical backtest">
          {backtestLoading && (
            <div className="modelling__progress-rail">
              <ProgressBar value={backtestProgress} />
            </div>
          )}

          {backtestError && (
            <div className="modelling__error-inline">
              <IconAlertCircle size={15} />
              <span>{backtestError}</span>
            </div>
          )}

          {!backtestResult ? (
            <div className="modelling__empty">
              <span className="modelling__empty-icon" aria-hidden="true">
                <IconChartLine size={18} />
              </span>
              <p className="modelling__empty-title">No backtest yet</p>
              <p>
                Replay past cutoffs against actual readings to measure how accurate forecasts have
                been on <strong>{deviceLabel}</strong>. Click Run above to start.
              </p>
            </div>
          ) : (() => {
            const unit = formatMetricUnit(backtestResult.metric, tempUnit);
            const decimals = METRIC_BY_KEY[backtestResult.metric].decimals;
            const mae = convertMetricDelta(backtestResult.metric, backtestResult.mae, tempUnit);
            const rmse = convertMetricDelta(backtestResult.metric, backtestResult.rmse, tempUnit);
            const bias = convertMetricDelta(backtestResult.metric, backtestResult.bias, tempUnit);
            return (
              <div className="modelling__backtest-body">
                <div className="modelling__backtest-kpis">
                  <div className="modelling__kpi">
                    <span className="modelling__kpi-head">Avg error (MAE)</span>
                    <span className="modelling__kpi-value">{mae.toFixed(decimals)} {unit}</span>
                    <span className="modelling__kpi-sub">Typical miss</span>
                  </div>
                  <div className="modelling__kpi">
                    <span className="modelling__kpi-head">Peak error (RMSE)</span>
                    <span className="modelling__kpi-value">{rmse.toFixed(decimals)} {unit}</span>
                    <span className="modelling__kpi-sub">Weights large misses</span>
                  </div>
                  <div className="modelling__kpi">
                    <span className="modelling__kpi-head">Bias</span>
                    <span className="modelling__kpi-value">
                      {bias >= 0 ? '+' : ''}
                      {bias.toFixed(decimals)} {unit}
                    </span>
                    <span className="modelling__kpi-sub">Over / under forecast</span>
                  </div>
                  <div className="modelling__kpi">
                    <span className="modelling__kpi-head">Band accuracy</span>
                    <span className="modelling__kpi-value">
                      {backtestResult.withinOneSigmaPct.toFixed(0)}% / {backtestResult.withinTwoSigmaPct.toFixed(0)}%
                    </span>
                    <span className="modelling__kpi-sub">Target: ~68% / ~95%</span>
                  </div>
                </div>

                <div className="modelling__table-wrap">
                  <table className="modelling__table">
                    <thead>
                      <tr>
                        <th>Cutoff</th>
                        <th className="is-num">Samples</th>
                        <th className="is-num">MAE</th>
                        <th className="is-num">RMSE</th>
                        <th className="is-num">Bias</th>
                        <th className="is-num">68% / 95%</th>
                        <th>Top model</th>
                      </tr>
                    </thead>
                    <tbody>
                      {backtestResult.windows.map((w) => {
                        const wMae = convertMetricDelta(backtestResult.metric, w.mae, tempUnit);
                        const wRmse = convertMetricDelta(backtestResult.metric, w.rmse, tempUnit);
                        const wBias = convertMetricDelta(backtestResult.metric, w.bias, tempUnit);
                        return (
                          <tr key={w.cutoffTimestamp}>
                            <td>{formatShortTime(w.cutoffTimestamp)}</td>
                            <td className="is-mono is-num">{w.matchedSamples}</td>
                            <td className="is-mono is-num">{wMae.toFixed(decimals)} {unit}</td>
                            <td className="is-mono is-num">{wRmse.toFixed(decimals)} {unit}</td>
                            <td className="is-mono is-num">
                              {wBias >= 0 ? '+' : ''}
                              {wBias.toFixed(decimals)} {unit}
                            </td>
                            <td className="is-mono is-num">
                              {w.withinOneSigmaPct.toFixed(0)}% / {w.withinTwoSigmaPct.toFixed(0)}%
                            </td>
                            <td className="is-mono">{w.topAlgorithm ?? '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </section>
      )}
    </div>
  );
}

export default ModellingPanel;
