import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import CodeMirror from '@uiw/react-codemirror';
import { ayphrCodeTheme } from '../../lib/codeTheme';
import { EditorView, tooltips } from '@codemirror/view';
import {
  IconAlertCircle,
  IconArrowDown,
  IconArrowUp,
  IconBell,
  IconBolt,
  IconBookmark,
  IconBraces,
  IconClock,
  IconCommand,
  IconCopy,
  IconCopyCheck,
  IconCornerDownLeft,
  IconDownload,
  IconExternalLink,
  IconKeyboard,
  IconPlayerPlay,
  IconSearch,
  IconTable,
  IconTrash,
  IconWand,
} from '@tabler/icons-react';
import {
  MAX_BOOST_QUERY_POINTS,
  MAX_QUERY_POINTS_BY_TYPE,
  MAX_STANDARD_QUERY_POINTS,
  QUERY_ASSIST_PROMPT_MAX_LENGTH,
  estimateSqlComputeUnits,
  formatBoostRequiredMessage,
  formatSql,
  getPlanFeaturesForUser,
  getPlanTier,
  getSqlBoostRequiredClauses,
  validateSqlQuery,
  type CreditBalance,
  type DeviceQueryPayload,
  type DeviceSummary,
  type QueryDraft,
  type QueryType,
  type SavedQueryRecord,
  type SelfUser,
} from '@common';
import { api } from '../../lib/api';
import { formatCredits } from '../../lib/credits';
import { downloadRows, slugifyFilename, type ExportRow } from '../../lib/export';
import { EXTERNAL_URLS } from '../../lib/externalUrls';
import { prepareAssistedQuery } from '../../lib/queryAssist';
import { sqlHover, sqlLanguage, sqlLinter } from '../../lib/sqlEditor';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import { useToast } from '../../context/ToastContext';
import { queryKeys } from '../../lib/query';
import { Button, ConfirmDialog, Input, Pagination, Select, ToggleDropdown, Tooltip } from '../common';
import { createQueryDraft } from './utils';
import './QueriesPanel.css';

const PAGE_SIZE_OPTIONS = [25, 50, 100];
const MAX_JSON_PREVIEW_CHARS = 100_000;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:[T ].*)?$/;
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform);
const COPY_FEEDBACK_MS = 1400;
const RECENT_QUERIES_KEY = 'ayphr:queries:recent:v1';
const MAX_RECENT_QUERIES = 8;

type RecentQueryItem = {
  query: string;
  ranAt: string;
};

const STARTER_TEMPLATES: ReadonlyArray<{ id: string; label: string; query: string }> = [
  {
    id: 'latest-100',
    label: 'Latest 100 readings',
    query: 'SELECT timestamp, temperature, humidity, airPressure\nFROM readings\nORDER BY timestamp DESC\nLIMIT 100',
  },
  {
    id: 'hourly-avg',
    label: 'Hourly avg temp',
    query: "SELECT strftime('%Y-%m-%d %H:00:00Z', timestamp) AS hour, ROUND(AVG(temperature), 2) AS avg_temp, ROUND(AVG(humidity), 2) AS avg_humidity\nFROM readings\nGROUP BY hour\nORDER BY hour DESC\nLIMIT 48",
  },
  {
    id: 'anomalies',
    label: 'Anomalies / spikes',
    query: 'SELECT timestamp, temperature, humidity, airPressure\nFROM readings\nWHERE temperature > 30 OR temperature < 5 OR humidity > 85\nORDER BY timestamp DESC\nLIMIT 100',
  },
];

function readRecentQueries(): RecentQueryItem[] {
  try {
    const raw = localStorage.getItem(RECENT_QUERIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_RECENT_QUERIES) : [];
  } catch {
    return [];
  }
}

type SortState = { column: string; direction: 'asc' | 'desc' } | null;
type RangePreset = '1h' | '24h' | '7d' | '30d' | 'custom';

const RANGE_PRESETS: ReadonlyArray<{ id: Exclude<RangePreset, 'custom'>; label: string; ms: number }> = [
  { id: '1h', label: '1h', ms: 60 * 60 * 1000 },
  { id: '24h', label: '24h', ms: 24 * 60 * 60 * 1000 },
  { id: '7d', label: '7d', ms: 7 * 24 * 60 * 60 * 1000 },
  { id: '30d', label: '30d', ms: 30 * 24 * 60 * 60 * 1000 },
];

export type QueryDraftSeed = {
  serials: number[];
  query?: string;
  token: number;
};

export interface QueriesPanelProps {
  user: SelfUser;
  credits: CreditBalance | null;
  onCreditsChange?: (credits: CreditBalance) => void;
  onNavigate?: (tab: string) => void;
  onSaveAsAlert?: (draft: { serial?: number; name?: string; query: string }) => void;
  initialDraftSeed?: QueryDraftSeed | null;
  onConsumeDraftSeed?: () => void;
}

function resultRows(result: unknown): ExportRow[] {
  if (Array.isArray(result)) {
    return result.map((item) => {
      if (item && typeof item === 'object' && !Array.isArray(item) && !(item instanceof Date)) {
        return item as ExportRow;
      }
      return { value: item };
    });
  }

  if (result && typeof result === 'object' && !(result instanceof Date)) {
    return [result as ExportRow];
  }

  return [{ value: result }];
}

function displayCell(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return '—';
    }
  }
  return String(value);
}

function isNullish(value: unknown): value is null | undefined {
  return value === null || value === undefined;
}

function dateTimeValue(value: unknown): number | null {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isNaN(time) ? null : time;
  }
  if (typeof value === 'string' && ISO_DATE_PATTERN.test(value)) {
    const time = Date.parse(value);
    return Number.isNaN(time) ? null : time;
  }
  return null;
}

function compareNonNullValues(a: unknown, b: unknown): number {
  const aDate = dateTimeValue(a);
  const bDate = dateTimeValue(b);
  if (aDate !== null || bDate !== null) {
    if (aDate === null) return 1;
    if (bDate === null) return -1;
    return aDate - bDate;
  }

  const aNumeric = typeof a === 'number' || typeof a === 'bigint' || typeof a === 'boolean';
  const bNumeric = typeof b === 'number' || typeof b === 'bigint' || typeof b === 'boolean';
  if (aNumeric || bNumeric) {
    if (!aNumeric) return 1;
    if (!bNumeric) return -1;
    const left = Number(a);
    const right = Number(b);
    return left < right ? -1 : left > right ? 1 : 0;
  }

  return displayCell(a).localeCompare(displayCell(b));
}

function joinColumns(rows: ExportRow[]): string[] {
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (seen.has(key)) continue;
      seen.add(key);
      columns.push(key);
    }
  }
  return columns;
}

function toDateTimeLocal(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function fromDateTimeLocal(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function deviceOptionLabel(device: DeviceSummary): string {
  const name = device.name?.trim();
  return name ? `${name} (${device.serial})` : `Device ${device.serial}`;
}

function buildDeviceOptions(devices: DeviceSummary[]): string[] {
  const baseLabels = devices.map((device) => device.name?.trim() || `Device ${device.serial}`);
  const occurrences = new Map<string, number>();
  for (const label of baseLabels) {
    occurrences.set(label, (occurrences.get(label) ?? 0) + 1);
  }
  return devices.map((device, index) => {
    const label = baseLabels[index]!;
    return occurrences.get(label)! > 1 ? `${label} (${device.serial})` : label;
  });
}

function formatQueryDuration(durationMs: number): string {
  const milliseconds = Math.max(0, Math.round(durationMs));
  if (milliseconds < 1000) return `${milliseconds.toLocaleString()} ms`;
  const seconds = milliseconds / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${(seconds - minutes * 60).toFixed(1)}s`;
}

async function copyToClipboard(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Fall back to execCommand below.
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  textarea.style.userSelect = 'text';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, value.length);
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    // Leave copied as false if clipboard access is blocked.
  } finally {
    textarea.remove();
  }
  if (!copied) throw new Error('Unable to copy to clipboard.');
}

type CopyFeedbackButtonProps = {
  value: string;
  label: string;
  className?: string;
};

function CopyFeedbackButton({ value, label, className = '' }: CopyFeedbackButtonProps) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
  }, []);

  const handleCopy = async () => {
    try {
      await copyToClipboard(value);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setCopied(true);
      timeoutRef.current = setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);
    } catch {
      // Leave normal icon in place if clipboard access fails.
    }
  };

  return (
    <button
      type="button"
      className={`queries-panel__copy-button ${copied ? 'is-copied' : ''} ${className}`}
      onClick={() => void handleCopy()}
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
    >
      <span className="queries-panel__copy-icons" aria-hidden="true">
        <IconCopy className="queries-panel__copy-icon" size={14} strokeWidth={1.5} />
        <IconCopyCheck className="queries-panel__copy-success-icon" size={14} strokeWidth={1.5} />
      </span>
    </button>
  );
}

export const QueriesPanel = ({ user, credits, onCreditsChange, onNavigate, onSaveAsAlert, initialDraftSeed, onConsumeDraftSeed }: QueriesPanelProps) => {
  const { showToast } = useToast();
  const planFeatures = useMemo(() => getPlanFeaturesForUser(user), [user]);
  const queryClient = useQueryClient();
  const devicesQuery = useDevicesMine();
  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const isDevicesLoading = !devicesQuery.data && devicesQuery.isPending;

  const [draft, setDraft] = useState<QueryDraft>(() => createQueryDraft());
  const [rangePreset, setRangePreset] = useState<RangePreset>('24h');
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<DeviceQueryPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'json'>('table');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortState>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_OPTIONS[0]);

  const [isAssistOpen, setIsAssistOpen] = useState(false);
  const [assistPrompt, setAssistPrompt] = useState('');
  const [isAssisting, setIsAssisting] = useState(false);
  const [assistExplanation, setAssistExplanation] = useState<string | null>(null);
  const [assistError, setAssistError] = useState<string | null>(null);
  const [assistCost, setAssistCost] = useState<number | null>(null);

  const [savedQueries, setSavedQueries] = useState<SavedQueryRecord[]>([]);
  const [recentQueries, setRecentQueries] = useState<RecentQueryItem[]>(readRecentQueries);
  const [saveQueryName, setSaveQueryName] = useState('');
  const [isSavingQuery, setIsSavingQuery] = useState(false);
  const [isSubmittingSave, setIsSubmittingSave] = useState(false);
  const [pendingDeleteQuery, setPendingDeleteQuery] = useState<SavedQueryRecord | null>(null);
  const [isDeletingQuery, setIsDeletingQuery] = useState(false);

  const loadSavedQueries = useCallback(async () => {
    try {
      const list = await api.queries.listSaved();
      setSavedQueries(list);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load saved queries.', 'error');
    }
  }, [showToast]);

  useEffect(() => {
    void loadSavedQueries();
  }, [loadSavedQueries]);

  const pushRecentQuery = (queryText: string) => {
    setRecentQueries((prev) => {
      const next: RecentQueryItem[] = [
        { query: queryText, ranAt: new Date().toISOString() },
        ...prev.filter((item) => item.query !== queryText),
      ].slice(0, MAX_RECENT_QUERIES);
      try {
        localStorage.setItem(RECENT_QUERIES_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const handleSaveCurrentQuery = async () => {
    if (!trimmedQuery || isSubmittingSave) return;
    const name = saveQueryName.trim() || trimmedQuery.split('\n')[0]!.slice(0, 40);
    setIsSubmittingSave(true);
    try {
      const created = await api.queries.createSaved({ name, query: trimmedQuery });
      setSavedQueries((prev) => [created, ...prev]);
      setSaveQueryName('');
      setIsSavingQuery(false);
      showToast(`Saved "${name}" for your team.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save query.', 'error');
    } finally {
      setIsSubmittingSave(false);
    }
  };

  const handleDeleteSavedQuery = async (target: SavedQueryRecord) => {
    if (isDeletingQuery) return;
    setIsDeletingQuery(true);
    try {
      await api.queries.removeSaved(target.id);
      setSavedQueries((prev) => prev.filter((item) => item.id !== target.id));
      showToast(`Deleted "${target.name}".`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete saved query.', 'error');
    } finally {
      setIsDeletingQuery(false);
      setPendingDeleteQuery(null);
    }
  };

  const searchInputId = useId();
  const assistInputId = useId();
  const assistPanelId = useId();
  const assistStatusId = useId();
  const assistErrorId = useId();

  const deviceOptions = useMemo(() => buildDeviceOptions(devices), [devices]);
  const selectedSerials = useMemo(
    () => devices
      .filter((device) => draft.context.serials.includes(device.serial))
      .map((device) => device.serial),
    [devices, draft.context.serials],
  );
  const selectedSerialsKey = selectedSerials.join(',');

  useEffect(() => {
    if (!initialDraftSeed) return;
    setDraft((current) => ({
      ...current,
      context: { serials: initialDraftSeed.serials },
      ...(initialDraftSeed.query ? { query: initialDraftSeed.query } : {}),
    }));
    onConsumeDraftSeed?.();
  }, [initialDraftSeed, onConsumeDraftSeed]);

  useEffect(() => {
    if (devices.length === 0) return;
    setDraft((current) => (
      current.context.serials.length > 0
        ? current
        : { ...current, context: { serials: devices.map((device) => device.serial) } }
    ));
  }, [devices]);

  const rangeError = useMemo(() => {
    if (!draft.range.from || !draft.range.to) return 'Select start and end dates';
    const from = Date.parse(draft.range.from);
    const to = Date.parse(draft.range.to);
    if (!Number.isFinite(from) || !Number.isFinite(to)) return 'Enter valid dates';
    if (from > to) return 'Start must be before end';
    return null;
  }, [draft.range.from, draft.range.to]);

  const countQuery = useQuery({
    queryKey: queryKeys.deviceDataPointCount(selectedSerialsKey, draft.range.from, draft.range.to),
    queryFn: async () => {
      const serials = selectedSerialsKey.split(',').map(Number).filter(Number.isFinite);
      const responses = await Promise.all(
        serials.map((deviceSerial) => api.devices.getDataPoints(deviceSerial, {
          from: draft.range.from,
          to: draft.range.to,
          countOnly: true,
        })),
      );
      return responses.reduce((sum, response) => sum + response.totalCount, 0);
    },
    enabled: !!selectedSerialsKey && !rangeError,
    staleTime: 30_000,
    meta: { persist: false },
  });
  const pointCount = countQuery.data ?? null;
  const isCountLoading = countQuery.isPending && !!selectedSerialsKey && !rangeError;

  const trimmedQuery = draft.query.trim();
  const validation = useMemo(() => {
    if (!trimmedQuery) return { valid: false, error: 'Enter a SQL query' };
    return validateSqlQuery(trimmedQuery);
  }, [trimmedQuery]);

  const boostOnlySteps = useMemo(() => {
    if (!validation.valid) return [];
    try {
      return getSqlBoostRequiredClauses(trimmedQuery);
    } catch {
      return [];
    }
  }, [trimmedQuery, validation.valid]);

  const effectivePointCount = pointCount === null
    ? undefined
    : Math.min(pointCount, MAX_QUERY_POINTS_BY_TYPE[draft.type]);
  const creditRate = draft.type === 'boost'
    ? planFeatures.boostedQueryCostCredits
    : planFeatures.queryCostCredits;
  const computeEstimate = useMemo(() => {
    if (!validation.valid) return null;
    try {
      return estimateSqlComputeUnits(trimmedQuery, effectivePointCount);
    } catch {
      return null;
    }
  }, [trimmedQuery, validation.valid, effectivePointCount]);
  const creditCost = draft.type === 'standard'
    ? 0
    : Math.max(0.1, (computeEstimate?.units ?? 0) * creditRate);

  const tooManyPointsMessage = pointCount !== null && pointCount > MAX_BOOST_QUERY_POINTS
    ? `Range has ${pointCount.toLocaleString()} points. Narrow it to ${MAX_BOOST_QUERY_POINTS.toLocaleString()} or fewer.`
    : null;
  const boostStepMessage = draft.type === 'standard' && boostOnlySteps.length > 0
    ? formatBoostRequiredMessage(boostOnlySteps)
    : null;
  const pointsBoostMessage = draft.type === 'standard'
    && pointCount !== null
    && pointCount > MAX_STANDARD_QUERY_POINTS
    ? `Range has ${pointCount.toLocaleString()} points. Switch to Boost to run.`
    : null;
  const boostRequiredMessage = !tooManyPointsMessage
    ? boostStepMessage ?? pointsBoostMessage
    : null;
  const noPointsMessage = pointCount === 0
    ? 'No data points in this range'
    : null;

  const blockerMessage = useMemo(() => {
    if (error) return error;
    if (!selectedSerialsKey && !isDevicesLoading) return 'Select at least one device';
    if (rangeError) return rangeError;
    if (noPointsMessage) return noPointsMessage;
    if (credits && credits.available < creditCost) return 'Not enough credits';
    if (!validation.valid && trimmedQuery) return validation.error ?? 'Check query syntax';
    return null;
  }, [
    error,
    selectedSerialsKey,
    isDevicesLoading,
    rangeError,
    noPointsMessage,
    credits,
    creditCost,
    validation.valid,
    validation.error,
    trimmedQuery,
  ]);

  const canRun = validation.valid
    && selectedSerials.length > 0
    && !rangeError
    && !isCountLoading
    && !tooManyPointsMessage
    && !boostRequiredMessage
    && !noPointsMessage
    && (!credits || credits.available >= creditCost)
    && !isRunning;

  const assistUnavailableReason = isDevicesLoading
    ? 'Loading devices'
    : selectedSerials.length === 0
      ? 'Select a device first'
      : rangeError ?? null;
  const canAssist = !assistUnavailableReason && Boolean(assistPrompt.trim()) && !isAssisting;

  const patchDraft = (patch: Partial<QueryDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError(null);
  };

  const selectRangePreset = (preset: RangePreset) => {
    setRangePreset(preset);
    if (preset === 'custom') return;
    const match = RANGE_PRESETS.find((item) => item.id === preset);
    if (!match) return;
    const now = new Date();
    patchDraft({
      range: {
        from: new Date(now.getTime() - match.ms).toISOString(),
        to: now.toISOString(),
      },
    });
  };

  const handleFormat = () => {
    if (!trimmedQuery || !validation.valid) return;
    try {
      const formatted = formatSql(trimmedQuery);
      if (formatted !== draft.query) patchDraft({ query: formatted });
    } catch {
      // Leave editor text untouched if formatting fails.
    }
  };

  const handleAssist = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canAssist) return;

    setIsAssisting(true);
    setAssistError(null);
    setAssistExplanation(null);
    try {
      const response = await api.queries.assist({
        prompt: assistPrompt.trim(),
        serials: selectedSerials,
        from: draft.range.from,
        to: draft.range.to,
        type: draft.type,
        existingQuery: trimmedQuery || undefined,
      });
      const prepared = prepareAssistedQuery(response, {
        from: draft.range.from,
        to: draft.range.to,
        type: draft.type,
      });
      setRangePreset('custom');
      patchDraft({
        query: prepared.query,
        range: { from: prepared.from, to: prepared.to },
        type: prepared.type,
      });
      setAssistExplanation(prepared.explanation);
      setAssistCost(prepared.creditCost);
      setAssistPrompt('');

      if (onCreditsChange) {
        try {
          onCreditsChange(await api.credits.me());
        } catch {
          showToast('Query drafted, but could not refresh credit balance.', 'info');
        }
      }
    } catch (err) {
      setAssistError(err instanceof Error ? err.message : 'Iris could not write a query');
    } finally {
      setIsAssisting(false);
    }
  };

  const handleRun = async () => {
    if (!canRun) return;
    setIsRunning(true);
    setError(null);
    setResult(null);
    setPage(1);
    try {
      const response = await api.devices.queryDevices(selectedSerials, {
        query: trimmedQuery,
        from: draft.range.from,
        to: draft.range.to,
        type: draft.type,
      });
      setResult(response);
      pushRecentQuery(trimmedQuery);
      if (onCreditsChange) {
        try {
          const fresh = await api.credits.me();
          onCreditsChange(fresh);
          queryClient.setQueryData(queryKeys.creditsMe(), fresh);
        } catch {
          showToast('Query completed, but could not refresh credit balance.', 'info');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run query');
    } finally {
      setIsRunning(false);
    }
  };

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleRun();
    }
  };

  const rows = useMemo(() => (result ? resultRows(result.result) : []), [result]);
  const columns = useMemo(() => joinColumns(rows), [rows]);
  const searchTerm = search.trim().toLowerCase();
  const filtersActive = searchTerm.length > 0 || sort !== null;

  const displayedRows = useMemo(() => {
    let next = rows;
    if (searchTerm) {
      next = next.filter((row) => (
        columns.some((column) => displayCell(row[column]).toLowerCase().includes(searchTerm))
      ));
    }
    if (sort) {
      const { column, direction } = sort;
      next = [...next].sort((a, b) => {
        const aValue = a[column];
        const bValue = b[column];
        const aNullish = isNullish(aValue);
        const bNullish = isNullish(bValue);
        if (aNullish || bNullish) {
          if (aNullish && bNullish) return 0;
          return aNullish ? 1 : -1;
        }
        const comparison = compareNonNullValues(aValue, bValue);
        return direction === 'asc' ? comparison : -comparison;
      });
    }
    return next;
  }, [rows, columns, searchTerm, sort]);

  const totalPages = Math.max(1, Math.ceil(displayedRows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const startRow = displayedRows.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endRow = Math.min(currentPage * pageSize, displayedRows.length);
  const pageRows = displayedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const primaryDevice = selectedSerials.length === 1
    ? devices.find((device) => device.serial === selectedSerials[0])
    : undefined;
  const contextLabel = primaryDevice
    ? deviceOptionLabel(primaryDevice)
    : selectedSerials.length > 1
      ? `${selectedSerials.length}-devices`
      : 'no-device';
  const exportBasename = slugifyFilename(
    `${contextLabel}-query-${new Date().toISOString().slice(0, 10)}`,
    `devices-${selectedSerials.join('-') || 'query'}-query`,
  );
  const jsonText = useMemo(() => JSON.stringify(result?.result ?? null, null, 2), [result]);
  const jsonTooLarge = jsonText.length > MAX_JSON_PREVIEW_CHARS;

  const handleExport = (format: 'csv' | 'json') => {
    if (!result || rows.length === 0) return;
    downloadRows(rows, format, exportBasename);
  };

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setPage(1);
  };

  const handleSort = (column: string) => {
    setSort((current) => {
      if (!current || current.column !== column) return { column, direction: 'asc' };
      if (current.direction === 'asc') return { column, direction: 'desc' };
      return null;
    });
    setPage(1);
  };

  const clearFilters = () => {
    setSearch('');
    setSort(null);
    setPage(1);
  };

  const handlePageSizeChange = (value: string) => {
    const nextSize = Number(value);
    if (!PAGE_SIZE_OPTIONS.includes(nextSize)) return;
    setPageSize(nextSize);
    setPage(1);
  };

  return (
    <div className={`dashboard-queries ${result ? '' : 'is-centered'}`}>
      <div className="queries-panel__content">
        <header className="queries-panel__header">
          <h1 className="queries-panel__title">Queries</h1>
          <div className="queries-panel__header-actions">
            <a
              className="queries-panel__docs-link"
              href={EXTERNAL_URLS.sqlDocs}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>SQL docs</span>
              <IconExternalLink size={15} strokeWidth={1.5} aria-hidden="true" />
            </a>
            <button
              type="button"
              className="queries-panel__format-button"
              onClick={handleFormat}
              disabled={!validation.valid}
            >
              Format
            </button>
            <button
              type="button"
              className={`queries-panel__assist-toggle ${isAssistOpen ? 'is-active' : ''}`}
              onClick={() => setIsAssistOpen((open) => !open)}
              aria-expanded={isAssistOpen}
              aria-controls={assistPanelId}
            >
              <IconWand size={15} strokeWidth={1.5} aria-hidden="true" />
              <span>{isAssistOpen ? 'Hide Iris' : 'Draft with Iris'}</span>
            </button>
            {getPlanTier(user) === 'free' && onNavigate && (
              <button
                type="button"
                className="queries-panel__assist-upgrade"
                onClick={() => onNavigate('credits')}
              >
                Upgrade
              </button>
            )}
          </div>
        </header>

        {isAssistOpen && (
          <section
            id={assistPanelId}
            className="queries-panel__assist"
            aria-label="Draft with Iris"
          >
            <form className="queries-panel__assist-form" onSubmit={(event) => void handleAssist(event)}>
              <Input
                id={assistInputId}
                aria-label="Prompt"
                placeholder="Describe what you want to query"
                value={assistPrompt}
                maxLength={QUERY_ASSIST_PROMPT_MAX_LENGTH}
                disabled={isAssisting}
                aria-describedby={[
                  assistError ? assistErrorId : null,
                  assistExplanation ? assistStatusId : null,
                ].filter(Boolean).join(' ') || undefined}
                onChange={(event) => {
                  setAssistError(null);
                  setAssistPrompt(event.target.value);
                }}
                fullWidth
              />
              {assistCost !== null && (
                <span className="queries-panel__meta-label" title="Credits charged for last draft">
                  {formatCredits(assistCost)} cr
                </span>
              )}
              <Button
                type="submit"
                variant="secondary"
                isLoading={isAssisting}
                disabled={!canAssist}
                title={assistUnavailableReason ?? 'Draft query with Iris'}
              >
                <IconWand size={15} strokeWidth={1.5} aria-hidden="true" />
                <span>Draft</span>
              </Button>
            </form>
            {assistExplanation && (
              <p id={assistStatusId} className="queries-panel__assist-status" role="status">
                {assistExplanation}
              </p>
            )}
            {assistError && (
              <p id={assistErrorId} className="queries-panel__assist-error" role="alert">
                <IconAlertCircle aria-hidden="true" size={15} strokeWidth={1.5} />
                <span>{assistError}</span>
              </p>
            )}
          </section>
        )}

        <div className="queries-panel__library" aria-label="Query templates, saved queries, and recent history">
          <div className="queries-panel__library-row">
            <span className="queries-panel__library-label">Templates</span>
            <div className="queries-panel__library-chips">
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className="queries-panel__library-chip"
                  onClick={() => patchDraft({ query: tpl.query })}
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {savedQueries.length > 0 && (
            <div className="queries-panel__library-row">
              <span className="queries-panel__library-label">
                <IconBookmark size={12} strokeWidth={1.75} aria-hidden="true" />
                Saved
              </span>
              <div className="queries-panel__library-chips">
                {savedQueries.map((item) => {
                  const canDelete = item.createdByUuid === user.uuid || user.teamRole === 'manager';
                  return (
                    <span key={item.id} className="queries-panel__library-saved">
                      <button
                        type="button"
                        className="queries-panel__library-chip"
                        title={`${item.query}\n\nSaved by @${item.createdByUsername}`}
                        onClick={() => patchDraft({ query: item.query })}
                      >
                        {item.name}
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          className="queries-panel__library-remove"
                          aria-label={`Delete saved query ${item.name}`}
                          onClick={() => setPendingDeleteQuery(item)}
                        >
                          <IconTrash size={11} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {recentQueries.length > 0 && (
            <div className="queries-panel__library-row">
              <span className="queries-panel__library-label">
                <IconClock size={12} strokeWidth={1.75} aria-hidden="true" />
                Recent
              </span>
              <div className="queries-panel__library-chips">
                {recentQueries.slice(0, 5).map((item) => {
                  const preview = item.query.replace(/\s+/g, ' ').trim();
                  return (
                    <button
                      key={item.ranAt}
                      type="button"
                      className="queries-panel__library-chip queries-panel__library-chip--mono"
                      title={item.query}
                      onClick={() => patchDraft({ query: item.query })}
                    >
                      {preview.length > 36 ? `${preview.slice(0, 36)}…` : preview}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <section className="queries-panel__workbench" aria-label="SQL query workbench">
          <div className="queries-panel__scope-bar">
            <ToggleDropdown
              options={isDevicesLoading ? [] : deviceOptions}
              value={isDevicesLoading
                ? []
                : deviceOptions.filter((_, index) => selectedSerials.includes(devices[index]!.serial))}
              onChange={(labels) => patchDraft({
                context: {
                  serials: devices
                    .filter((_, index) => labels.includes(deviceOptions[index]!))
                    .map((device) => device.serial),
                },
              })}
              placeholder="Select devices"
              className="queries-panel__context"
            />

            <div className="queries-panel__range-group">
              <div className="queries-panel__segmented" role="group" aria-label="Time range">
                {RANGE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`queries-panel__segmented-btn ${rangePreset === preset.id ? 'is-active' : ''}`}
                    onClick={() => selectRangePreset(preset.id)}
                    aria-pressed={rangePreset === preset.id}
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  className={`queries-panel__segmented-btn ${rangePreset === 'custom' ? 'is-active' : ''}`}
                  onClick={() => selectRangePreset('custom')}
                  aria-pressed={rangePreset === 'custom'}
                >
                  Custom
                </button>
              </div>

              <div className="queries-panel__segmented" role="group" aria-label="Query mode">
                {(['standard', 'boost'] as QueryType[]).map((type) => (
                  <button
                    key={type}
                    type="button"
                    className={`queries-panel__segmented-btn ${draft.type === type ? 'is-active' : ''}`}
                    onClick={() => patchDraft({ type })}
                    aria-pressed={draft.type === type}
                  >
                    {type === 'boost' && <IconBolt size={14} strokeWidth={1.5} aria-hidden="true" />}
                    <span>{type === 'standard' ? 'Standard' : 'Boost'}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {rangePreset === 'custom' && (
            <div className="queries-panel__custom-range">
              <Input
                type="datetime-local"
                label="From"
                value={toDateTimeLocal(draft.range.from)}
                onChange={(event) => patchDraft({
                  range: { ...draft.range, from: fromDateTimeLocal(event.target.value) },
                })}
              />
              <Input
                type="datetime-local"
                label="To"
                value={toDateTimeLocal(draft.range.to)}
                onChange={(event) => patchDraft({
                  range: { ...draft.range, to: fromDateTimeLocal(event.target.value) },
                })}
              />
            </div>
          )}

          <div className="queries-panel__editor" onKeyDown={handleEditorKeyDown}>
            <CodeMirror
              value={draft.query}
              height="220px"
              theme={ayphrCodeTheme}
              extensions={[
                sqlLanguage,
                sqlLinter,
                sqlHover,
                tooltips({ parent: document.body }),
                EditorView.contentAttributes.of({
                  spellcheck: 'false',
                  autocorrect: 'off',
                  autocapitalize: 'off',
                  translate: 'no',
                }),
                EditorView.lineWrapping,
              ]}
              basicSetup={{ autocompletion: true }}
              onChange={(value) => {
                setAssistExplanation(null);
                patchDraft({ query: value });
              }}
            />
          </div>

          <div className="queries-panel__workbench-footer">
            <div className="queries-panel__footer-meta">
              <span className="queries-panel__point-note">
                {isCountLoading
                  ? 'Counting points'
                  : pointCount === null
                    ? 'Count unavailable'
                    : `${pointCount.toLocaleString()} points`}
              </span>
              {computeEstimate && (
                <>
                  <span className="queries-panel__meta-dot" aria-hidden="true" />
                  <Tooltip content={draft.type === 'standard' ? 'Standard queries are free' : 'Estimated credits for this query'}>
                    <span className="queries-panel__estimate-item">
                      {draft.type === 'standard' ? 'Free' : `${formatCredits(creditCost)} credits`}
                    </span>
                  </Tooltip>
                </>
              )}
              {blockerMessage && (
                <>
                  <span className="queries-panel__meta-dot" aria-hidden="true" />
                  <span className="queries-panel__footer-error" role="alert">
                    {blockerMessage}
                  </span>
                </>
              )}
            </div>

            <div className="queries-panel__run-group">
              {isSavingQuery ? (
                <div className="queries-panel__save-inline">
                  <Input
                    aria-label="Saved query name"
                    placeholder="Query name…"
                    value={saveQueryName}
                    onChange={(event) => setSaveQueryName(event.target.value)}
                    disabled={isSubmittingSave}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void handleSaveCurrentQuery();
                      if (event.key === 'Escape') setIsSavingQuery(false);
                    }}
                  />
                  <Button
                    variant="secondary"
                    isLoading={isSubmittingSave}
                    disabled={isSubmittingSave}
                    onClick={() => void handleSaveCurrentQuery()}
                  >
                    Save
                  </Button>
                </div>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => setIsSavingQuery(true)}
                  disabled={!trimmedQuery}
                  title="Save query for your whole team"
                >
                  <IconBookmark size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>Save</span>
                </Button>
              )}
              {onSaveAsAlert && (() => {
                const canSaveAsAlert = validation.valid
                  && selectedSerials.length > 0
                  && draft.type === 'standard'
                  && boostOnlySteps.length === 0;
                const saveAlertTitle = draft.type !== 'standard' || boostOnlySteps.length > 0
                  ? 'Alerts can only use standard SQL queries'
                  : selectedSerials.length === 0
                    ? 'Select a device first'
                    : !validation.valid
                      ? 'Enter a valid SQL query'
                      : 'Save this query as a device alert';
                return (
                  <Button
                    variant="secondary"
                    onClick={() => onSaveAsAlert({
                      serial: selectedSerials[0],
                      query: trimmedQuery,
                    })}
                    disabled={!canSaveAsAlert}
                    title={saveAlertTitle}
                  >
                    <IconBell size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>Save as alert</span>
                  </Button>
                );
              })()}
              <Button
                variant="primary"
                className="queries-panel__run-button"
                onClick={() => void handleRun()}
                isLoading={isRunning}
                disabled={!canRun}
              >
                <IconPlayerPlay size={15} strokeWidth={1.5} aria-hidden="true" />
                <span>Run</span>
                <span
                  className="queries-panel__keybind"
                  aria-label={`${IS_MAC ? 'Command' : 'Control'} Enter`}
                >
                  {IS_MAC
                    ? <IconCommand size={12} strokeWidth={1.5} aria-hidden="true" />
                    : <IconKeyboard size={12} strokeWidth={1.5} aria-hidden="true" />}
                  <IconCornerDownLeft size={12} strokeWidth={1.5} aria-hidden="true" />
                </span>
              </Button>
            </div>
          </div>
        </section>

        {(boostRequiredMessage || tooManyPointsMessage) && (
          <div className="queries-panel__banner queries-panel__banner--warning" role="alert">
            <IconAlertCircle aria-hidden="true" size={16} strokeWidth={1.5} />
            <span className="queries-panel__banner-text">{boostRequiredMessage ?? tooManyPointsMessage}</span>
            {boostRequiredMessage && (
              <Button variant="secondary" onClick={() => patchDraft({ type: 'boost' })}>
                <IconBolt size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>Switch to Boost</span>
              </Button>
            )}
          </div>
        )}

        {result && (
          <section className="queries-panel__results" aria-label="Query results">
            <div className="queries-panel__results-header">
              <div className="queries-panel__results-stats">
                <span className="queries-panel__results-count">
                  {result.totalCount.toLocaleString()} points
                </span>
                <span className="queries-panel__meta-dot" aria-hidden="true" />
                <span className="queries-panel__results-duration">
                  {formatQueryDuration(result.durationMs)}
                </span>
              </div>
              <div className="queries-panel__result-actions">
                <div className="queries-panel__segmented" role="group" aria-label="Result view">
                  <button
                    type="button"
                    className={`queries-panel__segmented-btn ${viewMode === 'table' ? 'is-active' : ''}`}
                    onClick={() => setViewMode('table')}
                  >
                    <IconTable size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>Table</span>
                  </button>
                  <button
                    type="button"
                    className={`queries-panel__segmented-btn ${viewMode === 'json' ? 'is-active' : ''}`}
                    onClick={() => setViewMode('json')}
                  >
                    <IconBraces size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>JSON</span>
                  </button>
                </div>
                {viewMode === 'json' && !jsonTooLarge && (
                  <CopyFeedbackButton
                    value={jsonText}
                    label="Copy JSON"
                    className="queries-panel__json-copy"
                  />
                )}
                <Button variant="secondary" onClick={() => handleExport('csv')} disabled={rows.length === 0}>
                  <IconDownload size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>CSV</span>
                </Button>
                <Button variant="secondary" onClick={() => handleExport('json')} disabled={rows.length === 0}>
                  <IconDownload size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>JSON</span>
                </Button>
              </div>
            </div>

            {viewMode === 'table' ? (
              rows.length === 0 ? (
                <div className="queries-panel__empty">No rows returned</div>
              ) : (
                <div key="table" className="queries-panel__table-section">
                  <div className="queries-panel__table-toolbar">
                    <div className="queries-panel__search-control">
                      <IconSearch className="queries-panel__search-icon" size={14} strokeWidth={1.5} aria-hidden="true" />
                      <Input
                        id={searchInputId}
                        aria-label="Search results"
                        className="queries-panel__search-input"
                        type="search"
                        placeholder="Search rows…"
                        value={search}
                        onChange={(event) => handleSearchChange(event.target.value)}
                      />
                    </div>
                    <span className="queries-panel__table-summary">
                      {startRow.toLocaleString()}–{endRow.toLocaleString()} of {displayedRows.length.toLocaleString()}
                      {filtersActive ? ' filtered' : ' rows'}
                    </span>
                    {filtersActive && (
                      <button
                        type="button"
                        className="queries-panel__clear-filters"
                        onClick={clearFilters}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {displayedRows.length === 0 ? (
                    <div className="queries-panel__empty">No rows match your search</div>
                  ) : (
                    <>
                      <div className="queries-panel__table-wrap">
                        <table className="queries-panel__table">
                          <thead>
                            <tr>
                              {columns.map((column) => {
                                const activeSort = sort?.column === column ? sort.direction : null;
                                return (
                                  <th
                                    key={column}
                                    aria-sort={activeSort ? (activeSort === 'asc' ? 'ascending' : 'descending') : 'none'}
                                  >
                                    <button
                                      type="button"
                                      className="queries-panel__sort-button"
                                      onClick={() => handleSort(column)}
                                      title={`Sort by ${column}`}
                                    >
                                      <span>{column}</span>
                                      {activeSort === 'asc' && <IconArrowUp size={14} strokeWidth={1.5} aria-hidden="true" />}
                                      {activeSort === 'desc' && <IconArrowDown size={14} strokeWidth={1.5} aria-hidden="true" />}
                                    </button>
                                  </th>
                                );
                              })}
                              <th className="queries-panel__copy-cell" aria-label="Copy row" />
                            </tr>
                          </thead>
                          <tbody>
                            {pageRows.map((row, index) => {
                              const rowNumber = (currentPage - 1) * pageSize + index + 1;
                              return (
                                <tr key={rowNumber}>
                                  {columns.map((column) => (
                                    <td key={column} title={displayCell(row[column])}>
                                      {displayCell(row[column])}
                                    </td>
                                  ))}
                                  <td className="queries-panel__copy-cell">
                                    <CopyFeedbackButton
                                      value={JSON.stringify(row, null, 2)}
                                      label={`Copy row ${rowNumber}`}
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <div className="queries-panel__table-footer">
                        <div className="queries-panel__page-size-select">
                          <Select
                            aria-label="Rows per page"
                            value={String(pageSize)}
                            onChange={(event) => handlePageSizeChange(event.target.value)}
                            options={PAGE_SIZE_OPTIONS.map((size) => ({ value: String(size), label: `${size} / page` }))}
                          />
                        </div>
                        <Pagination page={currentPage} totalPages={totalPages} onPageChange={setPage} />
                      </div>
                    </>
                  )}
                </div>
              )
            ) : jsonTooLarge ? (
              <div className="queries-panel__empty">
                JSON output is too large to preview. Download the JSON file above.
              </div>
            ) : (
              <pre key="json" className="queries-panel__json">{jsonText}</pre>
            )}
          </section>
        )}
      </div>

      <ConfirmDialog
        isOpen={pendingDeleteQuery !== null}
        onCancel={() => setPendingDeleteQuery(null)}
        onConfirm={() => {
          if (pendingDeleteQuery) void handleDeleteSavedQuery(pendingDeleteQuery);
        }}
        title="Delete saved query?"
        confirmText="Delete"
        isDangerous
      >
        <p>This will remove <strong>{pendingDeleteQuery?.name}</strong> for everyone on your team.</p>
      </ConfirmDialog>
    </div>
  );
};

export default QueriesPanel;
