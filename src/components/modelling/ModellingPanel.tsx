import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlertCircle,
  IconArrowsExchange,
  IconBookmark,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconDownload,
  IconEdit,
  IconInfoCircle,
  IconPlayerPlay,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconUsers,
  IconX,
} from '@tabler/icons-react';
import type { ScriptableLineSegmentContext } from 'chart.js';
import type {
  DataPoint,
  ForecastOutput,
  ForecastPresetRecord,
  SavedForecastRecord,
  SavedForecastSummary,
} from '@common';
import {
  FORECAST_STEP_SECONDS,
  forecastHorizons,
} from '@common';
import { api } from '../../lib/api';
import { toDate } from '../../lib/date';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import { useTemperatureUnit } from '../../context/TemperatureUnitContext';
import { CHART_COLORS, createLineGraphConfig, fade, resolveCssColor } from '../../lib/chartTheme';
import { temperatureUnitSymbol } from '../../lib/temperature';
import { Button, ProgressBar, Select } from '../common';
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
  computeAccuracyStats,
  convertMetricDelta,
  convertMetricValue,
  evaluateThresholds,
  exportComparisonCsv,
  exportForecastCsv,
  formatHorizon,
  formatMetricUnit,
  isTempMetric,
  parseHorizonInput,
  runForecastAsync,
  type MetricKey,
  type OffsetMode,
  type SavedForecastRun,
  type ScenarioConfig,
  type ThresholdRule,
} from './modellingUtils';
import './ModellingPanel.css';

export type ModellingPanelProps = {
  locked: boolean;
  maxRetentionDays: number;
  onNavigate?: (tab: string) => void;
  onCreateAlert?: (draft: AlertDraft) => void;
};

type ViewTab = 'forecast' | 'compare' | 'runs' | 'alerts' | 'models';
type AccuracyMetric = 'temperature' | 'humidity' | 'pressure';

const VALID_VIEWS = new Set<ViewTab>(['forecast', 'compare', 'runs', 'alerts', 'models']);
const QUICK_HORIZONS = [
  { label: '1h', minutes: 60 },
  { label: '6h', minutes: 360 },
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

function makeDefaultScenario(label: string, maxRetentionDays: number, horizonMinutes = 720): ScenarioConfig {
  return {
    label,
    horizonMinutes,
    historyDays: Math.min(7, Math.max(1, maxRetentionDays)),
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
    return { view: 'forecast' as ViewTab, serial: null as number | null, horizon: null as number | null, history: null as number | null, metrics: null as MetricKey[] | null };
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
    ? rawMetrics
        .split(',')
        .filter((k): k is MetricKey => k in METRIC_BY_KEY)
    : null;
  return { view, serial, horizon, history, metrics: metrics && metrics.length > 0 ? metrics : null };
}

export function ModellingPanel({
  locked,
  maxRetentionDays,
  onNavigate,
  onCreateAlert,
}: ModellingPanelProps) {
  const { unit: tempUnit } = useTemperatureUnit();
  const tempSymbol = temperatureUnitSymbol(tempUnit);
  const devicesQuery = useDevicesMine();
  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const safeMaxDays = Math.max(1, Math.round(maxRetentionDays || 30));

  const initUrl = useMemo(() => readInitialUrlState(), []);

  const [selectedSerial, setSelectedSerial] = useState<number | null>(initUrl.serial);
  const [view, setView] = useState<ViewTab>(initUrl.view);

  const [scenarioA, setScenarioA] = useState<ScenarioConfig>(() => {
    const base = makeDefaultScenario('Baseline A', safeMaxDays, initUrl.horizon ?? 720);
    if (initUrl.history !== null) base.historyDays = Math.min(initUrl.history, safeMaxDays);
    return base;
  });
  const [scenarioB, setScenarioB] = useState<ScenarioConfig>(() =>
    makeDefaultScenario('Variant B', safeMaxDays, 1440),
  );
  const [horizonDraftA, setHorizonDraftA] = useState(() => formatHorizon(initUrl.horizon ?? 720));
  const [horizonDraftB, setHorizonDraftB] = useState(() => formatHorizon(1440));
  const [horizonError, setHorizonError] = useState<string | null>(null);

  const [selectedMetrics, setSelectedMetrics] = useState<MetricKey[]>(
    () => initUrl.metrics ?? ['temperature', 'humidity'],
  );
  const [showBands, setShowBands] = useState(true);
  const [showBandsB, setShowBandsB] = useState(false);
  const [showDiffChart, setShowDiffChart] = useState(false);
  const [showMarkers, setShowMarkers] = useState(true);
  const [psychrometricsOpen, setPsychrometricsOpen] = useState(false);
  const [offsetsOpenA, setOffsetsOpenA] = useState(false);
  const [offsetsOpenB, setOffsetsOpenB] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [showUncertaintyHelp, setShowUncertaintyHelp] = useState(false);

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

  // Persisted threshold rules
  const [thresholdRules, setThresholdRules] = useState<ThresholdRule[]>([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [rulesError, setRulesError] = useState<string | null>(null);
  const [newRuleMetric, setNewRuleMetric] = useState<MetricKey>('temperature');
  const [newRuleOp, setNewRuleOp] = useState<'>' | '<'>('>');
  const [newRuleValue, setNewRuleValue] = useState('28');

  // Reusable config presets
  const [presets, setPresets] = useState<ForecastPresetRecord[]>([]);
  const [presetName, setPresetName] = useState('');
  const [presetSaving, setPresetSaving] = useState(false);

  // Server-side team-shared saved runs (lightweight summaries + lazy-loaded full cache)
  const [savedSummaries, setSavedSummaries] = useState<SavedForecastSummary[]>([]);
  const [fullRunCache, setFullRunCache] = useState<Record<string, SavedForecastRecord>>({});
  const [runsLoading, setRunsLoading] = useState(false);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [savingRun, setSavingRun] = useState(false);
  const [busyRunId, setBusyRunId] = useState<string | null>(null);
  const [saveLabel, setSaveLabel] = useState('');
  const [saveTarget, setSaveTarget] = useState<'A' | 'B' | null>(null);

  // Rename / notes inline editing
  const [editingRunId, setEditingRunId] = useState<string | null>(null);
  const [editLabelDraft, setEditLabelDraft] = useState('');
  const [editNotesDraft, setEditNotesDraft] = useState('');

  // Filtering in Saved runs
  const [runSearch, setRunSearch] = useState('');
  const [runDeviceFilter, setRunDeviceFilter] = useState<string>('all');
  const [runCreatorFilter, setRunCreatorFilter] = useState<string>('all');

  // Accuracy overlay + multi-metric selector
  const [overlayRunId, setOverlayRunId] = useState<string | null>(null);
  const [overlayActuals, setOverlayActuals] = useState<DataPoint[]>([]);
  const [accuracyMetric, setAccuracyMetric] = useState<AccuracyMetric>('temperature');

  // Sync shareable URL state silently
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

  // Default to the first available device.
  useEffect(() => {
    if (selectedSerial === null && devices.length > 0) {
      setSelectedSerial(devices[0]!.serial);
    }
  }, [devices, selectedSerial]);

  // Clean up any in-flight worker on unmount.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const loadSavedRunsFromServer = useCallback(async () => {
    if (locked) return;
    setRunsLoading(true);
    setRunsError(null);
    try {
      const list = await api.forecasts.listMine();
      setSavedSummaries(list);
    } catch (err) {
      setRunsError(err instanceof Error ? err.message : 'Failed to load team saved runs.');
    } finally {
      setRunsLoading(false);
    }
  }, [locked]);

  const loadPresetsFromServer = useCallback(async () => {
    if (locked) return;
    try {
      const list = await api.forecasts.listPresets();
      setPresets(list);
    } catch {
      // Non-blocking
    }
  }, [locked]);

  const loadRulesFromServer = useCallback(async () => {
    if (locked) return;
    setRulesLoading(true);
    setRulesError(null);
    try {
      const list = await api.forecasts.listRules();
      setThresholdRules(
        list.map((r) => ({
          id: r.id,
          metric: (r.metric in METRIC_BY_KEY ? r.metric : 'temperature') as MetricKey,
          operator: r.operator,
          threshold: r.threshold,
        })),
      );
    } catch (err) {
      setRulesError(err instanceof Error ? err.message : 'Failed to load threshold rules.');
    } finally {
      setRulesLoading(false);
    }
  }, [locked]);

  useEffect(() => {
    void loadSavedRunsFromServer();
    void loadPresetsFromServer();
    void loadRulesFromServer();
  }, [loadSavedRunsFromServer, loadPresetsFromServer, loadRulesFromServer]);

  const fetchFullRun = useCallback(
    async (id: string): Promise<SavedForecastRecord | null> => {
      const cached = fullRunCache[id];
      if (cached) return cached;
      const full = await api.forecasts.get(id);
      setFullRunCache((prev) => ({ ...prev, [id]: full }));
      return full;
    },
    [fullRunCache],
  );

  const activeDevice = useMemo(
    () => devices.find((d) => d.serial === selectedSerial) ?? null,
    [devices, selectedSerial],
  );
  const deviceLabel = activeDevice ? `${activeDevice.name || `Device ${activeDevice.serial}`}` : 'Device';

  const isCompare = view === 'compare';
  const isStaleA = outputA !== null && ranSigA !== `${selectedSerial}:${scenarioFingerprint(scenarioA)}`;
  const isStaleB = outputB !== null && ranSigB !== `${selectedSerial}:${scenarioFingerprint(scenarioB)}`;
  const isChartDimmed = isStaleA || (isCompare && isStaleB) || loading;

  const fetchWindowHistory = useCallback(async (serial: number, days: number): Promise<DataPoint[]> => {
    const to = new Date();
    const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
    const res = await api.devices.getDataPoints(serial, {
      from: from.toISOString(),
      to: to.toISOString(),
    });
    return res.dataPoints ?? [];
  }, []);

  const runScenario = useCallback(
    async (
      serial: number,
      config: ScenarioConfig,
      signal: AbortSignal,
      onPct: (pct: number) => void,
    ): Promise<{ history: DataPoint[]; output: ForecastOutput } | null> => {
      const rawHistory = await fetchWindowHistory(serial, config.historyDays);
      if (signal.aborted) throw new DOMException('Forecast cancelled', 'AbortError');
      if (rawHistory.length === 0) return null;
      const adjusted = applyOffsetsToHistory(rawHistory, config.offsets, config.offsetMode);
      const horizons = forecastHorizons(config.horizonMinutes * 60, FORECAST_STEP_SECONDS);
      const output = await runForecastAsync(adjusted, horizons, { onProgress: onPct, signal });
      if (!output) return null;
      return { history: adjusted, output };
    },
    [fetchWindowHistory],
  );

  const handleRun = useCallback(
    async (runBoth: boolean) => {
      if (locked || selectedSerial === null) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);
      setProgress(0);
      try {
        if (!runBoth) {
          const res = await runScenario(selectedSerial, scenarioA, controller.signal, (p) =>
            setProgress(Math.round(p * 100)),
          );
          if (!res) {
            setError('Not enough telemetry history in this window to produce a forecast.');
            return;
          }
          setHistoryA(res.history);
          setOutputA(res.output);
          setRanSigA(`${selectedSerial}:${scenarioFingerprint(scenarioA)}`);
          setProgress(100);
        } else {
          const resA = await runScenario(selectedSerial, scenarioA, controller.signal, (p) =>
            setProgress(Math.round(p * 50)),
          );
          const resB = await runScenario(selectedSerial, scenarioB, controller.signal, (p) =>
            setProgress(50 + Math.round(p * 50)),
          );
          if (!resA && !resB) {
            setError('Not enough telemetry history to produce forecasts.');
            return;
          }
          if (resA) {
            setHistoryA(resA.history);
            setOutputA(resA.output);
            setRanSigA(`${selectedSerial}:${scenarioFingerprint(scenarioA)}`);
          }
          if (resB) {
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
    [locked, selectedSerial, scenarioA, scenarioB, runScenario],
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
  }, [scenarioA, scenarioB, horizonDraftA, horizonDraftB, historyA, historyB, outputA, outputB, ranSigA, ranSigB]);

  const commitHorizon = useCallback((which: 'A' | 'B', raw: string) => {
    const parsed = parseHorizonInput(raw);
    if (parsed === null) {
      setHorizonError(`Enter ${formatHorizon(MIN_HORIZON_MINUTES)}–${formatHorizon(MAX_HORIZON_MINUTES)} (e.g. 48h, 3d, 90m).`);
      return;
    }
    setHorizonError(null);
    if (which === 'A') {
      setScenarioA((prev) => ({ ...prev, horizonMinutes: parsed }));
      setHorizonDraftA(formatHorizon(parsed));
    } else {
      setScenarioB((prev) => ({ ...prev, horizonMinutes: parsed }));
      setHorizonDraftB(formatHorizon(parsed));
    }
  }, []);

  const toggleMetric = useCallback((key: MetricKey) => {
    setSelectedMetrics((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((k) => k !== key) : prev;
      }
      return [...prev, key];
    });
  }, []);

  const handleSaveRun = useCallback(async () => {
    const target = saveTarget ?? 'A';
    const targetOutput = target === 'A' ? outputA : outputB;
    const targetCfg = target === 'A' ? scenarioA : scenarioB;
    if (!targetOutput || selectedSerial === null || savingRun) return;

    const label = saveLabel.trim() || `${targetCfg.label} · ${formatHorizon(targetCfg.horizonMinutes)}`;
    setSavingRun(true);
    setRunsError(null);
    try {
      const res = await api.forecasts.create({
        label,
        deviceSerial: selectedSerial,
        deviceName: deviceLabel,
        config: {
          label: targetCfg.label,
          horizonMinutes: targetCfg.horizonMinutes,
          historyDays: targetCfg.historyDays,
          offsetMode: targetCfg.offsetMode,
          offsets: targetCfg.offsets,
        },
        anchorTimestamp: targetOutput.anchorTimestamp,
        output: targetOutput,
      });
      const summary: SavedForecastSummary = res.summary ?? {
        id: res.forecast.id,
        teamId: res.forecast.teamId,
        createdByUuid: res.forecast.createdByUuid,
        createdByUsername: res.forecast.createdByUsername,
        label: res.forecast.label,
        notes: res.forecast.notes,
        deviceSerial: res.forecast.deviceSerial,
        deviceName: res.forecast.deviceName,
        savedAt: res.forecast.savedAt,
        config: res.forecast.config,
        anchorTimestamp: res.forecast.anchorTimestamp,
        horizonCount: res.forecast.output.horizons.length,
        topAlgorithm: res.forecast.output.activeRegime.topAlgorithms[0],
      };
      setSavedSummaries((prev) => [summary, ...prev]);
      setFullRunCache((prev) => ({ ...prev, [res.forecast.id]: res.forecast }));
      setSaveLabel('');
      setSaveTarget(null);
      setView('runs');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save forecast run.');
    } finally {
      setSavingRun(false);
    }
  }, [saveTarget, outputA, outputB, scenarioA, scenarioB, selectedSerial, savingRun, saveLabel, deviceLabel]);

  const handleSaveEditRun = useCallback(async () => {
    if (!editingRunId) return;
    const label = editLabelDraft.trim();
    if (!label) return;
    setBusyRunId(editingRunId);
    setRunsError(null);
    try {
      const updated = await api.forecasts.update(editingRunId, {
        label,
        notes: editNotesDraft.trim(),
      });
      setSavedSummaries((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setEditingRunId(null);
    } catch (err) {
      setRunsError(err instanceof Error ? err.message : 'Failed to update saved run.');
    } finally {
      setBusyRunId(null);
    }
  }, [editingRunId, editLabelDraft, editNotesDraft]);

  const handleDeleteRun = useCallback(
    async (id: string) => {
      setBusyRunId(id);
      setRunsError(null);
      try {
        await api.forecasts.remove(id);
        setSavedSummaries((prev) => prev.filter((r) => r.id !== id));
        setFullRunCache((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        if (overlayRunId === id) {
          setOverlayRunId(null);
          setOverlayActuals([]);
        }
      } catch (err) {
        setRunsError(err instanceof Error ? err.message : 'Failed to delete saved run.');
      } finally {
        setBusyRunId(null);
      }
    },
    [overlayRunId],
  );

  const handleToggleOverlayRun = useCallback(
    async (summary: SavedForecastSummary) => {
      if (overlayRunId === summary.id) {
        setOverlayRunId(null);
        setOverlayActuals([]);
        return;
      }
      setBusyRunId(summary.id);
      setRunsError(null);
      try {
        const full = await fetchFullRun(summary.id);
        if (!full) return;
        setOverlayRunId(summary.id);
        const lastHorizon = full.output.horizons[full.output.horizons.length - 1];
        const from = new Date(full.anchorTimestamp);
        const to = new Date(lastHorizon ? lastHorizon.targetTimestamp : full.anchorTimestamp + 3600_000);
        const res = await api.devices.getDataPoints(full.deviceSerial, {
          from: from.toISOString(),
          to: to.toISOString(),
        });
        setOverlayActuals(res.dataPoints ?? []);
      } catch (err) {
        setRunsError(err instanceof Error ? err.message : 'Failed to load run overlay.');
      } finally {
        setBusyRunId(null);
      }
    },
    [overlayRunId, fetchFullRun],
  );

  const handleLoadRunConfig = useCallback(
    async (summary: SavedForecastSummary) => {
      setBusyRunId(summary.id);
      setRunsError(null);
      try {
        const full = await fetchFullRun(summary.id);
        if (!full) return;
        setSelectedSerial(full.deviceSerial);
        setScenarioA(full.config);
        setHorizonDraftA(formatHorizon(full.config.horizonMinutes));
        setOutputA(full.output);
        setRanSigA(`${full.deviceSerial}:${scenarioFingerprint(full.config)}`);
        setView('forecast');
      } catch (err) {
        setRunsError(err instanceof Error ? err.message : 'Failed to load saved run.');
      } finally {
        setBusyRunId(null);
      }
    },
    [fetchFullRun],
  );

  const handleSavePreset = useCallback(async () => {
    const name = presetName.trim();
    if (!name || presetSaving) return;
    setPresetSaving(true);
    try {
      const created = await api.forecasts.createPreset({
        name,
        config: scenarioA,
        metrics: selectedMetrics,
        showBands,
      });
      setPresets((prev) => [created, ...prev]);
      setPresetName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preset.');
    } finally {
      setPresetSaving(false);
    }
  }, [presetName, presetSaving, scenarioA, selectedMetrics, showBands]);

  const handleApplyPreset = useCallback((preset: ForecastPresetRecord) => {
    setScenarioA(preset.config);
    setHorizonDraftA(formatHorizon(preset.config.horizonMinutes));
    const validMetrics = preset.metrics.filter((m): m is MetricKey => m in METRIC_BY_KEY);
    if (validMetrics.length > 0) setSelectedMetrics(validMetrics);
    setShowBands(preset.showBands);
  }, []);

  const handleDeletePreset = useCallback(async (id: string) => {
    try {
      await api.forecasts.removePreset(id);
      setPresets((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete preset.');
    }
  }, []);

  const handleAddRule = useCallback(async () => {
    const parsed = Number(newRuleValue);
    if (!Number.isFinite(parsed)) return;
    let canonical = parsed;
    if (isTempMetric(newRuleMetric)) {
      if (tempUnit === 'fahrenheit') canonical = ((parsed - 32) * 5) / 9;
      else if (tempUnit === 'kelvin') canonical = parsed - 273.15;
    }
    setRulesError(null);
    try {
      const created = await api.forecasts.createRule({
        metric: newRuleMetric,
        operator: newRuleOp,
        threshold: canonical,
      });
      setThresholdRules((prev) => [
        ...prev,
        {
          id: created.id,
          metric: (created.metric in METRIC_BY_KEY ? created.metric : 'temperature') as MetricKey,
          operator: created.operator,
          threshold: created.threshold,
        },
      ]);
    } catch (err) {
      setRulesError(err instanceof Error ? err.message : 'Failed to save rule.');
    }
  }, [newRuleMetric, newRuleOp, newRuleValue, tempUnit]);

  const handleDeleteRule = useCallback(async (id: string) => {
    setRulesError(null);
    try {
      await api.forecasts.removeRule(id);
      setThresholdRules((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setRulesError(err instanceof Error ? err.message : 'Failed to delete rule.');
    }
  }, []);

  const handleCreateAlertFromRule = useCallback(
    (rule: ThresholdRule) => {
      if (!onCreateAlert || selectedSerial === null) return;
      const column = rule.metric === 'pressure' ? 'airPressure' : rule.metric;
      const displayVal = convertMetricValue(rule.metric, rule.threshold, tempUnit).toFixed(
        METRIC_BY_KEY[rule.metric].decimals,
      );
      const unit = formatMetricUnit(rule.metric, tempUnit);
      onCreateAlert({
        serial: selectedSerial,
        name: `${METRIC_BY_KEY[rule.metric].shortLabel} ${rule.operator} ${displayVal}${unit}`,
        query: `SELECT * FROM data WHERE ${column} ${rule.operator} ${rule.threshold.toFixed(2)} LIMIT 1`,
      });
    },
    [onCreateAlert, selectedSerial, tempUnit],
  );

  const evaluations = useMemo(
    () => (outputA ? evaluateThresholds(outputA, thresholdRules) : []),
    [outputA, thresholdRules],
  );

  const overlayRun: SavedForecastRun | null = overlayRunId ? fullRunCache[overlayRunId] ?? null : null;

  const primaryMetric: MetricKey = selectedMetrics[0] ?? 'temperature';
  const quality = useMemo(
    () => computeHistoryQuality(historyA, scenarioA.horizonMinutes, scenarioA.historyDays),
    [historyA, scenarioA.horizonMinutes, scenarioA.historyDays],
  );

  const primaryKpi = useMemo(() => {
    if (!outputA || outputA.horizons.length === 0) return null;
    const lastA = outputA.horizons[outputA.horizons.length - 1]!;
    const endA = convertMetricValue(primaryMetric, lastA.point[primaryMetric], tempUnit);
    const stdA = convertMetricDelta(primaryMetric, lastA.uncertainty[primaryMetric], tempUnit);
    const unit = formatMetricUnit(primaryMetric, tempUnit);
    const decimals = METRIC_BY_KEY[primaryMetric].decimals;
    let sub = `±${stdA.toFixed(decimals)} ${unit} (1σ at end)`;
    if (isCompare && outputB && outputB.horizons.length > 0) {
      const lastB = outputB.horizons[outputB.horizons.length - 1]!;
      const endB = convertMetricValue(primaryMetric, lastB.point[primaryMetric], tempUnit);
      const delta = endB - endA;
      sub = `B − A: ${delta >= 0 ? '+' : ''}${delta.toFixed(decimals)} ${unit}`;
    }
    return { value: `${endA.toFixed(decimals)} ${unit}`, sub };
  }, [outputA, outputB, isCompare, primaryMetric, tempUnit]);

  const topThresholdEval = useMemo(() => {
    if (evaluations.length === 0) return null;
    return [...evaluations].sort((a, b) => b.peakProbability - a.peakProbability)[0] ?? null;
  }, [evaluations]);

  // Filtered saved runs
  const uniqueRunDevices = useMemo(
    () => [...new Set(savedSummaries.map((r) => r.deviceName))].sort(),
    [savedSummaries],
  );
  const uniqueRunCreators = useMemo(
    () => [...new Set(savedSummaries.map((r) => r.createdByUsername))].sort(),
    [savedSummaries],
  );
  const filteredRuns = useMemo(() => {
    const q = runSearch.trim().toLowerCase();
    return savedSummaries.filter((r) => {
      if (runDeviceFilter !== 'all' && r.deviceName !== runDeviceFilter) return false;
      if (runCreatorFilter !== 'all' && r.createdByUsername !== runCreatorFilter) return false;
      if (q && !r.label.toLowerCase().includes(q) && !(r.notes ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [savedSummaries, runSearch, runDeviceFilter, runCreatorFilter]);

  // Combined chart data (with Difference mode, optional B ±1σ bands, anchor & threshold reference lines)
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

    const xMinHist = historyA.length > 0 ? toDate(historyA[0]!.timestamp).getTime() : outputA.anchorTimestamp;
    const xMaxForecast = outputA.horizons[outputA.horizons.length - 1]!.targetTimestamp;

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
        const lower2 = outputA.horizons.map((h) => ({
          x: h.targetTimestamp,
          y: convertMetricValue(key, h.point[key] - 2 * h.uncertainty[key], tempUnit),
        }));
        const upper2 = outputA.horizons.map((h) => ({
          x: h.targetTimestamp,
          y: convertMetricValue(key, h.point[key] + 2 * h.uncertainty[key], tempUnit),
        }));
        const lower1 = outputA.horizons.map((h) => ({
          x: h.targetTimestamp,
          y: convertMetricValue(key, h.point[key] - h.uncertainty[key], tempUnit),
        }));
        const upper1 = outputA.horizons.map((h) => ({
          x: h.targetTimestamp,
          y: convertMetricValue(key, h.point[key] + h.uncertainty[key], tempUnit),
        }));

        datasets.push({
          label: `${meta.shortLabel} -2σ`,
          data: lower2,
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
          data: upper2,
          parsing: false,
          normalized: true,
          borderColor: 'transparent',
          backgroundColor: fade(color, 0.09),
          yAxisID: meta.axisId,
          pointRadius: 0,
          pointHoverRadius: 0,
          fill: '-1',
        });
        datasets.push({
          label: `${meta.shortLabel} -1σ`,
          data: lower1,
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
          data: upper1,
          parsing: false,
          normalized: true,
          borderColor: 'transparent',
          backgroundColor: fade(color, 0.16),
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

      // Scenario B overlay & optional ±1σ band in Compare mode
      if (isCompare && outputB && outputB.horizons.length > 0) {
        if (showBandsB) {
          datasets.push({
            label: `${meta.shortLabel} B -1σ`,
            data: outputB.horizons.map((h) => ({
              x: h.targetTimestamp,
              y: convertMetricValue(key, h.point[key] - h.uncertainty[key], tempUnit),
            })),
            parsing: false,
            normalized: true,
            borderColor: 'transparent',
            backgroundColor: 'transparent',
            yAxisID: meta.axisId,
            pointRadius: 0,
            fill: false,
          });
          datasets.push({
            label: `${meta.shortLabel} B ±1σ`,
            data: outputB.horizons.map((h) => ({
              x: h.targetTimestamp,
              y: convertMetricValue(key, h.point[key] + h.uncertainty[key], tempUnit),
            })),
            parsing: false,
            normalized: true,
            borderColor: 'transparent',
            backgroundColor: fade(color, 0.08),
            yAxisID: meta.axisId,
            pointRadius: 0,
            fill: '-1',
          });
        }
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

      // Horizontal threshold reference lines for matching metrics
      if (showMarkers) {
        const matchingRules = thresholdRules.filter((r) => r.metric === key);
        for (const rule of matchingRules) {
          const yVal = convertMetricValue(key, rule.threshold, tempUnit);
          datasets.push({
            label: `${meta.shortLabel} ${rule.operator} ${yVal.toFixed(meta.decimals)}`,
            data: [
              { x: xMinHist, y: yVal },
              { x: xMaxForecast, y: yVal },
            ],
            parsing: false,
            normalized: true,
            borderColor: fade(resolveCssColor('var(--text-warning)'), 0.7),
            backgroundColor: 'transparent',
            yAxisID: meta.axisId,
            borderWidth: 1.25,
            borderDash: [4, 4],
            pointRadius: 0,
            pointHoverRadius: 0,
            fill: false,
          });
        }
      }

      if (overlayRun && key === primaryMetric) {
        datasets.push({
          label: `${meta.shortLabel} (Saved: ${overlayRun.label})`,
          data: overlayRun.output.horizons.map((h) => ({
            x: h.targetTimestamp,
            y: convertMetricValue(key, h.point[key], tempUnit),
          })),
          parsing: false,
          normalized: true,
          borderColor: resolveCssColor('var(--text-primary)'),
          backgroundColor: 'transparent',
          yAxisID: meta.axisId,
          tension: 0.2,
          fill: false,
          borderWidth: 1.5,
          borderDash: [8, 3, 2, 3],
          pointRadius: 0,
        });
        if (isCore && overlayActuals.length > 0) {
          datasets.push({
            label: `${meta.shortLabel} (Realized actual)`,
            data: overlayActuals
              .map((p) => {
                const raw = deriveHistoryMetric(p, key);
                if (raw === null || !Number.isFinite(raw)) return null;
                return { x: toDate(p.timestamp).getTime(), y: convertMetricValue(key, raw, tempUnit) };
              })
              .filter((pt): pt is { x: number; y: number } => pt !== null),
            parsing: false,
            normalized: true,
            borderColor: resolveCssColor('var(--text-success)'),
            backgroundColor: 'transparent',
            yAxisID: meta.axisId,
            tension: 0.15,
            fill: false,
            borderWidth: 1.75,
            pointRadius: 0,
          });
        }
      }
    }

    // Subtle vertical "Now" anchor line on primary axis
    if (showMarkers && outputA.anchorTimestamp) {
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
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        datasets.push({
          label: 'Now (anchor)',
          data: [
            { x: outputA.anchorTimestamp, y: minY },
            { x: outputA.anchorTimestamp, y: maxY },
          ],
          parsing: false,
          normalized: true,
          borderColor: fade(resolveCssColor('var(--text-muted)'), 0.55),
          backgroundColor: 'transparent',
          yAxisID: pMeta.axisId,
          borderWidth: 1.25,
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
    showBandsB,
    showDiffChart,
    showMarkers,
    thresholdRules,
    isCompare,
    tempUnit,
    overlayRun,
    overlayActuals,
    primaryMetric,
  ]);

  const axisWindow = useMemo(() => {
    const timestamps: number[] = [];
    for (const p of historyA) timestamps.push(toDate(p.timestamp).getTime());
    if (outputA) for (const h of outputA.horizons) timestamps.push(h.targetTimestamp);
    if (isCompare && outputB) for (const h of outputB.horizons) timestamps.push(h.targetTimestamp);
    if (timestamps.length === 0) return null;
    let min = timestamps[0]!;
    let max = timestamps[0]!;
    for (const t of timestamps) {
      if (t < min) min = t;
      if (t > max) max = t;
    }
    const pad = Math.max(FORECAST_MAX_ZOOM_IN_MS, (max - min) * ZOOM_PAD_RATIO);
    return { initialMin: min - pad, initialMax: max + pad, limitMin: min - pad, limitMax: max + pad };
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
        title: { display: true, text: 'RH / Ratio / VPD', color: resolveCssColor(CHART_COLORS.mutedText) },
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
      const stdA = convertMetricDelta(key, lastA.uncertainty[key], tempUnit);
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
        stdA,
      };
    });
  }, [outputA, outputB, selectedMetrics, tempUnit]);

  const algorithmWeights = outputA?.activeRegime.algorithmWeights ?? [];

  if (locked) {
    return (
      <div className="modelling__locked">
        <h2 className="modelling__locked-title">Modelling requires Pro or Ultra</h2>
        <p className="modelling__locked-desc">
          Run custom-horizon forecasts, compare what-if scenarios, save team-shared runs and presets,
          inspect arbitrator model weights, and analyze derived psychrometric metrics.
        </p>
        <Button variant="primary" onClick={() => onNavigate?.('credits')}>
          View plans
        </Button>
      </div>
    );
  }

  function renderScenarioControls(
    which: 'A' | 'B',
    cfg: ScenarioConfig,
    setCfg: React.Dispatch<React.SetStateAction<ScenarioConfig>>,
    draft: string,
    setDraft: React.Dispatch<React.SetStateAction<string>>,
    offsetsExpanded: boolean,
    setOffsetsExpanded: React.Dispatch<React.SetStateAction<boolean>>,
  ) {
    const activeOff = hasActiveOffsets(cfg);
    return (
      <div className="modelling__card modelling__scenario-card">
        <div className="modelling__scenario-head">
          <span className="modelling__scenario-title">{cfg.label}</span>
          {which === 'B' && (
            <button
              type="button"
              className="modelling__chip"
              onClick={handleSwapScenarios}
              title="Swap A and B"
            >
              <IconArrowsExchange size={13} aria-hidden="true" /> Swap
            </button>
          )}
        </div>

        <div className="modelling__field">
          <div className="modelling__label-row">
            <label className="modelling__label" htmlFor={`modelling-horizon-${which}`}>
              Horizon
            </label>
            <span className="modelling__mono-value">{formatHorizon(cfg.horizonMinutes)}</span>
          </div>
          <input
            id={`modelling-horizon-${which}`}
            type="text"
            className="modelling__input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => commitHorizon(which, draft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitHorizon(which, draft);
            }}
            placeholder="e.g. 48h, 3d, 90m"
          />
          <div className="modelling__chips">
            {QUICK_HORIZONS.map((h) => (
              <button
                key={h.label}
                type="button"
                className={`modelling__chip${cfg.horizonMinutes === h.minutes ? ' is-active' : ''}`}
                onClick={() => {
                  setHorizonError(null);
                  setCfg((prev) => ({ ...prev, horizonMinutes: h.minutes }));
                  setDraft(h.label);
                }}
              >
                {h.label}
              </button>
            ))}
          </div>
        </div>

        <div className="modelling__field">
          <div className="modelling__label-row">
            <label className="modelling__label" htmlFor={`modelling-history-${which}`}>
              History window
            </label>
            <span className="modelling__mono-value">{cfg.historyDays}d</span>
          </div>
          <input
            id={`modelling-history-${which}`}
            type="range"
            className="modelling__slider"
            min={1}
            max={safeMaxDays}
            step={1}
            value={Math.min(cfg.historyDays, safeMaxDays)}
            style={{
              '--slider-pct': `${safeMaxDays > 1 ? ((Math.min(cfg.historyDays, safeMaxDays) - 1) / (safeMaxDays - 1)) * 100 : 100}%`,
            } as React.CSSProperties}
            onChange={(e) => setCfg((prev) => ({ ...prev, historyDays: Number(e.target.value) }))}
          />
          <div className="modelling__chips">
            {HISTORY_SNAP_DAYS.filter((d) => d <= safeMaxDays).map((days) => (
              <button
                key={days}
                type="button"
                className={`modelling__chip${cfg.historyDays === days ? ' is-active' : ''}`}
                onClick={() => setCfg((prev) => ({ ...prev, historyDays: days }))}
              >
                {days}d
              </button>
            ))}
          </div>
        </div>

        <div className="modelling__field modelling__field--divider">
          <button
            type="button"
            className="modelling__accordion-btn"
            aria-expanded={offsetsExpanded}
            onClick={() => setOffsetsExpanded((v) => !v)}
          >
            <span>What-if offsets{activeOff ? ' (active)' : ''}</span>
            {offsetsExpanded ? <IconChevronUp size={15} /> : <IconChevronDown size={15} />}
          </button>
          {offsetsExpanded && (
            <div className="modelling__offsets">
              <div className="modelling__chips" role="group" aria-label="Offset mode">
                {(['psychrometric', 'bias'] as OffsetMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`modelling__chip${cfg.offsetMode === m ? ' is-active' : ''}`}
                    onClick={() => setCfg((prev) => ({ ...prev, offsetMode: m }))}
                  >
                    {m === 'psychrometric' ? 'Coupled' : 'Sensor bias'}
                  </button>
                ))}
              </div>
              <p className="modelling__hint">
                {cfg.offsetMode === 'psychrometric'
                  ? 'Preserves moisture content (mixing ratio) when shifting temperature.'
                  : 'Applies flat additive offsets independently.'}
              </p>

              <div className="modelling__offset-row">
                <div className="modelling__label-row">
                  <span className="modelling__label">Temp</span>
                  <span className="modelling__mono-value">
                    {cfg.offsets.temperatureC >= 0 ? '+' : ''}
                    {convertMetricDelta('temperature', cfg.offsets.temperatureC, tempUnit).toFixed(1)}
                    {formatMetricUnit('temperature', tempUnit)}
                  </span>
                </div>
                <input
                  type="range"
                  className="modelling__slider"
                  min={-10}
                  max={10}
                  step={0.5}
                  value={cfg.offsets.temperatureC}
                  style={{
                    '--slider-pct': `${((cfg.offsets.temperatureC + 10) / 20) * 100}%`,
                  } as React.CSSProperties}
                  onChange={(e) =>
                    setCfg((prev) => ({
                      ...prev,
                      offsets: { ...prev.offsets, temperatureC: Number(e.target.value) },
                    }))
                  }
                />
              </div>

              <div className="modelling__offset-row">
                <div className="modelling__label-row">
                  <span className="modelling__label">Humidity</span>
                  <span className="modelling__mono-value">
                    {cfg.offsets.humidityPct >= 0 ? '+' : ''}
                    {cfg.offsets.humidityPct}%
                  </span>
                </div>
                <input
                  type="range"
                  className="modelling__slider"
                  min={-40}
                  max={40}
                  step={1}
                  value={cfg.offsets.humidityPct}
                  style={{
                    '--slider-pct': `${((cfg.offsets.humidityPct + 40) / 80) * 100}%`,
                  } as React.CSSProperties}
                  onChange={(e) =>
                    setCfg((prev) => ({
                      ...prev,
                      offsets: { ...prev.offsets, humidityPct: Number(e.target.value) },
                    }))
                  }
                />
              </div>

              <div className="modelling__offset-row">
                <div className="modelling__label-row">
                  <span className="modelling__label">Pressure</span>
                  <span className="modelling__mono-value">
                    {cfg.offsets.pressureHpa >= 0 ? '+' : ''}
                    {cfg.offsets.pressureHpa} hPa
                  </span>
                </div>
                <input
                  type="range"
                  className="modelling__slider"
                  min={-30}
                  max={30}
                  step={1}
                  value={cfg.offsets.pressureHpa}
                  style={{
                    '--slider-pct': `${((cfg.offsets.pressureHpa + 30) / 60) * 100}%`,
                  } as React.CSSProperties}
                  onChange={(e) =>
                    setCfg((prev) => ({
                      ...prev,
                      offsets: { ...prev.offsets, pressureHpa: Number(e.target.value) },
                    }))
                  }
                />
              </div>

              {activeOff && (
                <button
                  type="button"
                  className="modelling__reset-link"
                  onClick={() => setCfg((prev) => ({ ...prev, offsets: { ...ZERO_OFFSETS } }))}
                >
                  Reset offsets
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  function renderChartCard() {
    return (
      <div className="modelling__card modelling__chart-card">
        {loading && (
          <div className="modelling__progress-rail">
            <ProgressBar value={progress} />
          </div>
        )}
        <div className="modelling__chart-head">
          <div className="modelling__chart-title-wrap">
            <h2 className="modelling__chart-title">
              {deviceLabel} · {isCompare ? (showDiffChart ? 'Difference (B − A)' : 'Scenario A vs B') : scenarioA.label}
            </h2>
            <div className="modelling__chart-meta">
              {(isStaleA || (isCompare && isStaleB)) && (
                <span className="modelling__pill modelling__pill--warn">Out of date — re-run</span>
              )}
              {quality.hasHorizonRatioWarning && (
                <span className="modelling__pill modelling__pill--warn">Horizon &gt; 50% of history</span>
              )}
              {overlayRun && (
                <span className="modelling__pill modelling__pill--accent">
                  Overlay: {overlayRun.label}
                  <button
                    type="button"
                    className="modelling__pill-clear"
                    aria-label="Clear overlay"
                    onClick={() => {
                      setOverlayRunId(null);
                      setOverlayActuals([]);
                    }}
                  >
                    <IconX size={11} />
                  </button>
                </span>
              )}
            </div>
          </div>

          <div className="modelling__chart-actions">
            <div className="modelling__action-group">
              {isCompare && (
                <>
                  <button
                    type="button"
                    className={`modelling__chip${showDiffChart ? ' is-active' : ''}`}
                    onClick={() => setShowDiffChart((v) => !v)}
                  >
                    B − A
                  </button>
                  {!showDiffChart && (
                    <button
                      type="button"
                      className={`modelling__chip${showBandsB ? ' is-active' : ''}`}
                      onClick={() => setShowBandsB((v) => !v)}
                    >
                      B ±1σ
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                className={`modelling__chip${showMarkers ? ' is-active' : ''}`}
                onClick={() => setShowMarkers((v) => !v)}
                title="Toggle anchor & threshold reference lines"
              >
                Markers
              </button>
            </div>

            <span className="modelling__toolbar-divider" aria-hidden="true" />

            <div className="modelling__action-group">
              {saveTarget !== null ? (
                <>
                  <input
                    type="text"
                    className="modelling__input modelling__input--label"
                    placeholder={`Label for ${saveTarget}…`}
                    value={saveLabel}
                    onChange={(e) => setSaveLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSaveRun();
                      if (e.key === 'Escape') setSaveTarget(null);
                    }}
                  />
                  <Button variant="secondary" isLoading={savingRun} onClick={() => void handleSaveRun()}>
                    Save {saveTarget}
                  </Button>
                  <Button variant="secondary" onClick={() => setSaveTarget(null)} aria-label="Cancel save">
                    <IconX size={15} />
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="secondary" disabled={!outputA} onClick={() => setSaveTarget('A')}>
                    <IconBookmark size={14} aria-hidden="true" />
                    {isCompare ? 'Save A' : 'Save run'}
                  </Button>
                  {isCompare && (
                    <Button variant="secondary" disabled={!outputB} onClick={() => setSaveTarget('B')}>
                      <IconBookmark size={14} aria-hidden="true" />
                      Save B
                    </Button>
                  )}
                </>
              )}
              <Button
                variant="secondary"
                disabled={!outputA}
                onClick={() => {
                  if (!outputA) return;
                  if (isCompare && outputB) {
                    exportComparisonCsv(outputA, scenarioA, outputB, scenarioB, deviceLabel, tempUnit, selectedMetrics);
                  } else {
                    exportForecastCsv(outputA, scenarioA, deviceLabel, tempUnit, selectedMetrics);
                  }
                }}
              >
                <IconDownload size={14} aria-hidden="true" />
                CSV
              </Button>
            </div>
          </div>
        </div>

        {error && (
          <div className="modelling__error-inline">
            <IconAlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}

        {!outputA ? (
          <div className="modelling__empty">
            <p>Configure a horizon and history window, then run your forecast.</p>
            <Button
              variant="primary"
              disabled={selectedSerial === null}
              onClick={() => void handleRun(isCompare)}
            >
              <IconPlayerPlay size={15} aria-hidden="true" />
              {isCompare ? 'Run both' : 'Run forecast'}
            </Button>
          </div>
        ) : (
          <div className={`modelling__chart-wrap${isChartDimmed ? ' is-dimmed' : ''}`}>
            <LineGraph data={chartData} config={chartConfig} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="modelling">
      {/* Top toolbar with view tabs */}
      <header className="modelling__toolbar">
        <div className="modelling__toolbar-left">
          <div className="modelling__device-select">
            <Select
              aria-label="Select device"
              value={selectedSerial !== null ? String(selectedSerial) : ''}
              onChange={(e) => setSelectedSerial(Number(e.target.value))}
              options={devices.map((d) => ({
                value: String(d.serial),
                label: `${d.name || `Device ${d.serial}`} (#${d.serial})`,
              }))}
              placeholder={devicesQuery.isLoading ? 'Loading devices…' : 'Select device'}
              fullWidth
            />
          </div>

          <nav className="modelling__tabs" role="tablist" aria-label="Modelling views">
            {([
              { id: 'forecast', label: 'Forecast' },
              { id: 'compare', label: 'Compare' },
              { id: 'runs', label: `Saved runs (${savedSummaries.length})` },
              { id: 'alerts', label: `Alerts (${thresholdRules.length})` },
              { id: 'models', label: 'Models' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={view === tab.id}
                className={`modelling__tab${view === tab.id ? ' is-active' : ''}`}
                onClick={() => setView(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>

        <div className="modelling__toolbar-right">
          {loading ? (
            <Button variant="secondary" onClick={handleCancelRun}>
              <IconX size={15} aria-hidden="true" />
              Cancel ({progress}%)
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={selectedSerial === null}
              onClick={() => void handleRun(isCompare)}
            >
              <IconPlayerPlay size={15} aria-hidden="true" />
              {isCompare ? 'Run both' : 'Run forecast'}
            </Button>
          )}
        </div>
      </header>

      {horizonError && (
        <div className="modelling__error-inline">
          <IconAlertCircle size={15} />
          <span>{horizonError}</span>
        </div>
      )}

      {/* VIEW: Forecast */}
      {view === 'forecast' && (
        <div className="modelling__workspace">
          <aside className="modelling__rail" aria-label="Forecast controls">
            {renderScenarioControls(
              'A',
              scenarioA,
              setScenarioA,
              horizonDraftA,
              setHorizonDraftA,
              offsetsOpenA,
              setOffsetsOpenA,
            )}

            <div className="modelling__card modelling__metrics-card">
              <div className="modelling__label-row">
                <span className="modelling__label">Metrics</span>
                <button
                  type="button"
                  className={`modelling__chip${showBands ? ' is-active' : ''}`}
                  onClick={() => setShowBands((v) => !v)}
                >
                  ±1σ/2σ
                </button>
              </div>
              <div className="modelling__chips">
                {CORE_METRICS.map((m) => (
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

              <div className="modelling__field modelling__field--divider">
                <button
                  type="button"
                  className="modelling__accordion-btn"
                  aria-expanded={psychrometricsOpen}
                  onClick={() => setPsychrometricsOpen((v) => !v)}
                >
                  <span>Psychrometrics</span>
                  <span className="modelling__accordion-meta">
                    {PSYCHROMETRIC_METRICS.filter((m) => selectedMetrics.includes(m.key)).length > 0 &&
                      `${PSYCHROMETRIC_METRICS.filter((m) => selectedMetrics.includes(m.key)).length} active`}
                    {psychrometricsOpen ? <IconChevronUp size={15} /> : <IconChevronDown size={15} />}
                  </span>
                </button>
                {psychrometricsOpen && (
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
                )}
              </div>

              {/* Reusable team-shared config presets */}
              <div className="modelling__field modelling__field--divider">
                <button
                  type="button"
                  className="modelling__accordion-btn"
                  aria-expanded={presetsOpen}
                  onClick={() => setPresetsOpen((v) => !v)}
                >
                  <span>Presets ({presets.length})</span>
                  {presetsOpen ? <IconChevronUp size={15} /> : <IconChevronDown size={15} />}
                </button>
                {presetsOpen && (
                  <div className="modelling__presets">
                    <div className="modelling__preset-save">
                      <input
                        type="text"
                        className="modelling__input modelling__input--preset"
                        placeholder="Preset name…"
                        value={presetName}
                        onChange={(e) => setPresetName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSavePreset();
                        }}
                      />
                      <Button
                        variant="secondary"
                        disabled={!presetName.trim()}
                        isLoading={presetSaving}
                        onClick={() => void handleSavePreset()}
                      >
                        Save
                      </Button>
                    </div>
                    {presets.length === 0 ? (
                      <p className="modelling__hint">Save your current settings as a reusable team preset.</p>
                    ) : (
                      <div className="modelling__preset-list">
                        {presets.map((p) => (
                          <div key={p.id} className="modelling__preset-row">
                            <button
                              type="button"
                              className="modelling__preset-apply"
                              onClick={() => handleApplyPreset(p)}
                              title={`Apply ${formatHorizon(p.config.horizonMinutes)} / ${p.config.historyDays}d`}
                            >
                              {p.name}
                              <span className="modelling__preset-meta">
                                {formatHorizon(p.config.horizonMinutes)} · {p.config.historyDays}d
                              </span>
                            </button>
                            <button
                              type="button"
                              className="modelling__info-btn"
                              aria-label={`Delete preset ${p.name}`}
                              onClick={() => void handleDeletePreset(p.id)}
                            >
                              <IconTrash size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </aside>

          <div className="modelling__canvas">
            <div className="modelling__kpis">
              <div className="modelling__kpi">
                <div className="modelling__kpi-head">{METRIC_BY_KEY[primaryMetric].shortLabel} at horizon</div>
                <div className="modelling__kpi-value">{primaryKpi ? primaryKpi.value : '—'}</div>
                <div className="modelling__kpi-sub">{primaryKpi ? primaryKpi.sub : 'Run forecast to populate'}</div>
              </div>

              <div className="modelling__kpi">
                <div className="modelling__kpi-head">
                  <span>Top model &amp; bands</span>
                  <button
                    type="button"
                    className="modelling__info-btn"
                    aria-label="Explain uncertainty bands"
                    onClick={() => setShowUncertaintyHelp((v) => !v)}
                  >
                    <IconInfoCircle size={14} />
                  </button>
                </div>
                <div className="modelling__kpi-value">
                  {outputA ? `${outputA.activeRegime.topAlgorithms[0] ?? 'Ensemble'}` : '—'}
                </div>
                <div className="modelling__kpi-sub">
                  {showUncertaintyHelp
                    ? '±1σ ≈ 68%, ±2σ ≈ 95% confidence band'
                    : outputA
                      ? `${algorithmWeights.length || outputA.activeRegime.topAlgorithms.length} models weighted`
                      : 'Click info icon for band guide'}
                </div>
              </div>

              <div className="modelling__kpi">
                <div className="modelling__kpi-head">Top threshold</div>
                <div className="modelling__kpi-value">
                  {topThresholdEval ? `${(topThresholdEval.peakProbability * 100).toFixed(0)}%` : '—'}
                </div>
                <div className="modelling__kpi-sub">
                  {topThresholdEval?.etaTimestamp
                    ? formatShortTime(topThresholdEval.etaTimestamp)
                    : 'Manage rules in Alerts tab'}
                </div>
              </div>

              <div className="modelling__kpi">
                <div className="modelling__kpi-head">History quality</div>
                <div className="modelling__kpi-value">{quality.count > 0 ? `${quality.count} pts` : '—'}</div>
                <div
                  className={`modelling__kpi-sub${quality.hasGapWarning || quality.hasHorizonRatioWarning ? ' modelling__kpi-sub--warn' : quality.count > 0 ? ' modelling__kpi-sub--good' : ''}`}
                >
                  {quality.count === 0
                    ? 'Loaded on run'
                    : quality.hasGapWarning
                      ? `Max gap ${quality.maxGapMinutes}m`
                      : quality.hasHorizonRatioWarning
                        ? 'Long horizon vs history'
                        : 'Continuous window'}
                </div>
              </div>
            </div>

            {renderChartCard()}
          </div>
        </div>
      )}

      {/* VIEW: Compare */}
      {view === 'compare' && (
        <div className="modelling__stack">
          <div className="modelling__compare-grid">
            {renderScenarioControls(
              'A',
              scenarioA,
              setScenarioA,
              horizonDraftA,
              setHorizonDraftA,
              offsetsOpenA,
              setOffsetsOpenA,
            )}
            {renderScenarioControls(
              'B',
              scenarioB,
              setScenarioB,
              horizonDraftB,
              setHorizonDraftB,
              offsetsOpenB,
              setOffsetsOpenB,
            )}
          </div>

          {renderChartCard()}

          {compareRows.length > 0 && (
            <div className="modelling__card modelling__table-wrap">
              <table className="modelling__table">
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th>Scenario A (end)</th>
                    <th>Scenario B (end)</th>
                    <th>Δ (B − A)</th>
                    <th>Mean A / B</th>
                    <th>±1σ (A)</th>
                  </tr>
                </thead>
                <tbody>
                  {compareRows.map((row) => (
                    <tr key={row.key}>
                      <td>{row.label}</td>
                      <td className="is-mono">{row.endA.toFixed(row.decimals)} {row.unit}</td>
                      <td className="is-mono">{row.endB.toFixed(row.decimals)} {row.unit}</td>
                      <td className="is-mono">
                        {row.deltaEnd >= 0 ? '+' : ''}
                        {row.deltaEnd.toFixed(row.decimals)} {row.unit}
                      </td>
                      <td className="is-mono">
                        {row.meanA.toFixed(row.decimals)} / {row.meanB.toFixed(row.decimals)}
                      </td>
                      <td className="is-mono">±{row.stdA.toFixed(row.decimals)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* VIEW: Saved runs (server-side, team-shared, lazy-loaded) */}
      {view === 'runs' && (
        <section className="modelling__card modelling__panel" aria-label="Team saved forecasts">
          <div className="modelling__panel-head">
            <div className="modelling__panel-title-wrap">
              <h2 className="modelling__panel-title">Team saved runs</h2>
              <span className="modelling__pill">
                <IconUsers size={12} aria-hidden="true" />
                Shared with team
              </span>
            </div>
            <div className="modelling__panel-controls">
              <Select
                aria-label="Accuracy metric"
                value={accuracyMetric}
                onChange={(e) => setAccuracyMetric(e.target.value as AccuracyMetric)}
                options={[
                  { value: 'temperature', label: 'Score: Temp' },
                  { value: 'humidity', label: 'Score: RH' },
                  { value: 'pressure', label: 'Score: Pressure' },
                ]}
              />
              <Button
                variant="secondary"
                disabled={runsLoading}
                onClick={() => void loadSavedRunsFromServer()}
              >
                <IconRefresh size={14} aria-hidden="true" />
                Refresh
              </Button>
            </div>
          </div>

          {savedSummaries.length > 0 && (
            <div className="modelling__filters">
              <div className="modelling__search-wrap">
                <IconSearch size={14} className="modelling__search-icon" aria-hidden="true" />
                <input
                  type="text"
                  className="modelling__input modelling__input--search"
                  placeholder="Filter by label or notes…"
                  value={runSearch}
                  onChange={(e) => setRunSearch(e.target.value)}
                />
              </div>
              <Select
                aria-label="Filter by device"
                value={runDeviceFilter}
                onChange={(e) => setRunDeviceFilter(e.target.value)}
                options={[
                  { value: 'all', label: 'All devices' },
                  ...uniqueRunDevices.map((d) => ({ value: d, label: d })),
                ]}
              />
              <Select
                aria-label="Filter by creator"
                value={runCreatorFilter}
                onChange={(e) => setRunCreatorFilter(e.target.value)}
                options={[
                  { value: 'all', label: 'All creators' },
                  ...uniqueRunCreators.map((u) => ({ value: u, label: `@${u}` })),
                ]}
              />
            </div>
          )}

          {runsError && (
            <div className="modelling__error-inline">
              <IconAlertCircle size={15} />
              <span>{runsError}</span>
            </div>
          )}

          {runsLoading && savedSummaries.length === 0 ? (
            <p className="modelling__hint">Loading saved runs…</p>
          ) : filteredRuns.length === 0 ? (
            <div className="modelling__empty modelling__empty--compact">
              <p>
                {savedSummaries.length === 0
                  ? 'No saved runs yet. Run a forecast and click "Save run" to share it with your team.'
                  : 'No saved runs match your filters.'}
              </p>
              {savedSummaries.length === 0 && (
                <Button variant="secondary" onClick={() => setView('forecast')}>
                  Go to Forecast
                </Button>
              )}
            </div>
          ) : (
            <div className="modelling__list">
              {filteredRuns.map((run) => {
                const isOverlay = overlayRunId === run.id;
                const cachedFull = fullRunCache[run.id];
                const stats =
                  isOverlay && cachedFull && overlayActuals.length > 0
                    ? computeAccuracyStats(cachedFull, overlayActuals, accuracyMetric)
                    : null;
                const savedAtTs = new Date(run.savedAt).getTime();
                const isEditing = editingRunId === run.id;
                const unit = formatMetricUnit(accuracyMetric, tempUnit);
                const decimals = METRIC_BY_KEY[accuracyMetric].decimals;
                const dispMae = stats ? convertMetricDelta(accuracyMetric, stats.mae, tempUnit) : 0;
                const dispRmse = stats ? convertMetricDelta(accuracyMetric, stats.rmse, tempUnit) : 0;
                const dispBias = stats ? convertMetricDelta(accuracyMetric, stats.bias, tempUnit) : 0;

                return (
                  <div key={run.id} className="modelling__list-row">
                    <div className="modelling__list-main">
                      {isEditing ? (
                        <div className="modelling__edit-fields">
                          <input
                            type="text"
                            className="modelling__input modelling__input--edit"
                            value={editLabelDraft}
                            onChange={(e) => setEditLabelDraft(e.target.value)}
                            placeholder="Label"
                          />
                          <input
                            type="text"
                            className="modelling__input modelling__input--edit"
                            value={editNotesDraft}
                            onChange={(e) => setEditNotesDraft(e.target.value)}
                            placeholder="Notes (optional)"
                          />
                        </div>
                      ) : (
                        <>
                          <span className="modelling__list-title">{run.label}</span>
                          {run.notes && <span className="modelling__list-notes">{run.notes}</span>}
                          <span className="modelling__list-meta">
                            {run.deviceName} · {formatHorizon(run.config.horizonMinutes)} / {run.config.historyDays}d · {formatShortTime(savedAtTs)}
                            {run.createdByUsername ? ` · by @${run.createdByUsername}` : ''}
                            {run.topAlgorithm ? ` · ${run.topAlgorithm}` : ''}
                            {stats
                              ? ` · MAE ${dispMae.toFixed(decimals)}${unit} · RMSE ${dispRmse.toFixed(decimals)}${unit} · Bias ${dispBias >= 0 ? '+' : ''}${dispBias.toFixed(decimals)}${unit} · ${stats.withinOneSigmaPct.toFixed(0)}% in ±1σ`
                              : ''}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="modelling__list-actions">
                      {isEditing ? (
                        <>
                          <Button
                            variant="secondary"
                            isLoading={busyRunId === run.id}
                            onClick={() => void handleSaveEditRun()}
                          >
                            <IconCheck size={14} />
                          </Button>
                          <Button variant="secondary" onClick={() => setEditingRunId(null)}>
                            <IconX size={14} />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            variant="secondary"
                            disabled={busyRunId === run.id}
                            onClick={() => void handleToggleOverlayRun(run)}
                          >
                            {isOverlay ? 'Hide overlay' : 'Overlay'}
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busyRunId === run.id}
                            onClick={() => void handleLoadRunConfig(run)}
                          >
                            Load
                          </Button>
                          <Button
                            variant="secondary"
                            aria-label={`Edit run ${run.label}`}
                            onClick={() => {
                              setEditingRunId(run.id);
                              setEditLabelDraft(run.label);
                              setEditNotesDraft(run.notes ?? '');
                            }}
                          >
                            <IconEdit size={14} />
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={busyRunId === run.id}
                            aria-label={`Delete run ${run.label}`}
                            onClick={() => void handleDeleteRun(run.id)}
                          >
                            <IconTrash size={14} />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* VIEW: Alerts (persisted team-shared threshold rules) */}
      {view === 'alerts' && (
        <section className="modelling__card modelling__panel" aria-label="Threshold alerts">
          <div className="modelling__panel-head">
            <div className="modelling__panel-title-wrap">
              <h2 className="modelling__panel-title">Threshold probabilities</h2>
              <span className="modelling__pill">
                <IconUsers size={12} aria-hidden="true" />
                Saved with team
              </span>
            </div>
            <span className="modelling__hint">
              Normal-CDF crossing odds from Forecast run · plotted when Markers is on
            </span>
          </div>

          {rulesError && (
            <div className="modelling__error-inline">
              <IconAlertCircle size={15} />
              <span>{rulesError}</span>
            </div>
          )}

          <div className="modelling__rule-form">
            <Select
              aria-label="Threshold metric"
              value={newRuleMetric}
              onChange={(e) => setNewRuleMetric(e.target.value as MetricKey)}
              options={MODELLING_METRICS.map((m) => ({ value: m.key, label: m.label }))}
            />
            <Select
              aria-label="Comparison operator"
              value={newRuleOp}
              onChange={(e) => setNewRuleOp(e.target.value as '>' | '<')}
              options={[
                { value: '>', label: 'Above (>)' },
                { value: '<', label: 'Below (<)' },
              ]}
            />
            <input
              type="number"
              step="0.5"
              className="modelling__input modelling__input--compact"
              value={newRuleValue}
              onChange={(e) => setNewRuleValue(e.target.value)}
              aria-label="Threshold value"
            />
            <Button variant="secondary" onClick={() => void handleAddRule()}>
              <IconPlus size={14} aria-hidden="true" />
              Add rule
            </Button>
          </div>

          {rulesLoading && thresholdRules.length === 0 ? (
            <p className="modelling__hint">Loading threshold rules…</p>
          ) : thresholdRules.length === 0 ? (
            <p className="modelling__hint">No saved threshold rules yet. Add one above to track crossing odds.</p>
          ) : (
            <div className="modelling__list">
              {thresholdRules.map((rule) => {
                const meta = METRIC_BY_KEY[rule.metric];
                const ev = evaluations.find((e) => e.ruleId === rule.id);
                const dispVal = convertMetricValue(rule.metric, rule.threshold, tempUnit).toFixed(
                  meta.decimals,
                );
                const unit = formatMetricUnit(rule.metric, tempUnit);
                return (
                  <div key={rule.id} className="modelling__list-row">
                    <div className="modelling__list-main">
                      <span className="modelling__list-title">
                        {meta.label} {rule.operator} {dispVal} {unit}
                      </span>
                      <span className="modelling__list-meta">
                        {ev
                          ? `Crossing probability: ${(ev.peakProbability * 100).toFixed(1)}%${ev.etaTimestamp ? ` · ETA ${formatShortTime(ev.etaTimestamp)}` : ''}`
                          : 'Run a forecast to evaluate probability'}
                      </span>
                    </div>
                    <div className="modelling__list-actions">
                      {onCreateAlert && (
                        <Button variant="secondary" onClick={() => handleCreateAlertFromRule(rule)}>
                          Create alert
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        aria-label="Remove threshold rule"
                        onClick={() => void handleDeleteRule(rule.id)}
                      >
                        <IconTrash size={14} />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* VIEW: Models */}
      {view === 'models' && (
        <section className="modelling__card modelling__panel" aria-label="Algorithm explorer">
          <div className="modelling__panel-head">
            <h2 className="modelling__panel-title">Arbitrator model weights</h2>
            {outputA && (
              <span className="modelling__pill">
                Regime: {outputA.activeRegime.topAlgorithms.slice(0, 3).join(' · ')}
              </span>
            )}
          </div>

          {algorithmWeights.length === 0 ? (
            <div className="modelling__empty modelling__empty--compact">
              <p>Run a forecast to inspect arbitrator model weights across M00–M20.</p>
              <Button
                variant="primary"
                disabled={selectedSerial === null}
                onClick={() => void handleRun(false)}
              >
                <IconPlayerPlay size={15} aria-hidden="true" />
                Run forecast
              </Button>
            </div>
          ) : (
            <div className="modelling__list">
              {algorithmWeights.map((entry) => {
                const meta = ALGORITHM_CATALOG[entry.id] ?? {
                  name: entry.id,
                  family: 'Model',
                  description: 'Ensemble forecasting algorithm.',
                };
                const pct = Math.max(0, Math.min(100, entry.mean * 100));
                return (
                  <div key={entry.id} className="modelling__algo-row">
                    <span className="modelling__algo-id">{entry.id}</span>
                    <div className="modelling__algo-info">
                      <span className="modelling__algo-name">
                        {meta.name} · {meta.family}
                      </span>
                      <span className="modelling__algo-desc">{meta.description}</span>
                    </div>
                    <div className="modelling__algo-bar-wrap">
                      <div className="modelling__algo-bar" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="modelling__algo-weight">{pct.toFixed(1)}%</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default ModellingPanel;
