import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  IconAlertCircle,
  IconArrowLeft,
  IconCheck,
  IconClock,
  IconCpu,
  IconDatabase,
  IconDownload,
  IconDroplet,
  IconFileDownload,
  IconGauge,
  IconKey,
  IconMapPin,
  IconMaximize,
  IconMessagePlus,
  IconMinimize,
  IconPlus,
  IconSearch,
  IconThermometer,
  IconTrash,
  IconWifi,
  IconWifiOff,
} from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Chart } from 'chart.js';
import { formatDuration, getPlanFeaturesForUser, type CreditBalance, type CustomMetricDefinition, type DataPoint, type DeviceSummary, type DeviceUptime, type VirtualDeviceRotateKeyPayload } from '@common';
import { api } from '../../lib/api';
import { realtimeStream } from '../../lib/realtimeStream';
import { useTemperatureUnit } from '../../context';
import { Skeleton, SkeletonRows } from '../common/Skeleton';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import { useLocationsMine } from '../../lib/query/hooks/useLocations';
import { queryKeys } from '../../lib/query';
import { STORAGE_KEYS, readStorage, writeStorage } from '../../lib/storage';
import { toDate, formatDisplayDate } from '../../lib/date';
import { formatDeviceRelativeTime, isDeviceOnline } from '../../lib/deviceActivity';
import { exportGraph, type GraphExportFormat } from '../../lib/graphExport';
import { useDismiss } from '../../hooks/useDismiss';
import { Button, Card, ConfirmDialog, createTabKeyDownHandler, Input, Pagination, Select, ToggleDropdown, Tooltip } from '../common';
import { GraphAnnotationsOverlay, LineGraph, GraphLoader, useGraphAnnotationsPrefs } from '../graphs';
import type { LineGraphScale } from '../graphs/types';
import { buildCustomSeriesDefinitions, SERIES_DEFINITIONS, type SeriesId, useEnabledSeries, getSeriesDefinition } from '../../lib/series';
import { DEVICE_PERIODS, type DevicePeriod } from '../../lib/devicePeriod';
import { CHART_COLORS, createLineGraphConfig, resolveCssColor } from '../../lib/chartTheme';
import { buildSeriesDataWithGaps, computeGapThresholdFromSorted } from '../../lib/series/gaps';
import type { DashboardTarget, DeviceDetailTab, DeviceRouteState } from '../../lib/dashboardRoutes';
import { DeviceExportModal } from './DeviceExportModal';
import { DataFillModal } from './DataFillModal';
import { TokensTab } from './TokensTab';
import { DeviceLogsTab } from './DeviceLogsTab';
import { VirtualDeviceModal } from './VirtualDeviceModal';
import { buildSnippets } from './virtualDeviceSnippets';
import '../common/Tabs.css';
import './DevicesPanel.css';

const PAGE_SIZE = 5;

function formatChartLabel(value: Date | string, period: string, withYear = false): string {
  const d = toDate(value);
  const time = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const date = d.toLocaleDateString(
    'en-GB',
    withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' },
  );
  // Short periods only show the time on the axis, but the tooltip always
  // includes the full date (with year) so the exact point is unambiguous.
  if ((period === '1h' || period === '24h') && !withYear) {
    return time;
  }
  return `${date} ${time}`;
}

function deviceLabel(device: DeviceSummary): string {
  return device.name?.trim() || `Device ${device.serial}`;
}

const GRAPH_INITIAL_WINDOW_MS = 10 * 60 * 1000;
const GRAPH_MAX_ZOOM_IN_MS = 30 * 1000;
const GRAPH_ZOOM_OUT_PADDING = 0.02;
const GRAPH_INITIAL_HEADROOM = 0.1;

type GraphWindow = {
  initialMin: number;
  initialMax: number;
  limitMin: number;
  limitMax: number;
};

function computeGraphWindow(sortedPoints: ReadonlyArray<{ time: number }>, period: Period = '24h'): GraphWindow | null {
  if (sortedPoints.length === 0) return null;
  const extentMin = sortedPoints[0].time;
  const extentMax = sortedPoints[sortedPoints.length - 1].time;

  if (extentMax <= extentMin) {
    return {
      initialMin: extentMax - GRAPH_INITIAL_WINDOW_MS / 2,
      initialMax: extentMax + GRAPH_INITIAL_WINDOW_MS / 2,
      limitMin: extentMax - GRAPH_INITIAL_WINDOW_MS,
      limitMax: extentMax + GRAPH_INITIAL_WINDOW_MS,
    };
  }

  const padding = (extentMax - extentMin) * GRAPH_ZOOM_OUT_PADDING;

  // 'all' time: start zoomed to the most recent 30 days, but allow panning/
  // zooming out to the entire available range.
  let initialMin: number;
  let initialMax: number;
  if (period === 'all') {
    const thirtyDays = 30 * 24 * 60 * 60 * 1000;
    initialMin = Math.max(extentMin, extentMax - thirtyDays);
    initialMax = extentMax + (extentMax - initialMin) * GRAPH_INITIAL_HEADROOM;
  } else {
    // Fixed periods: show the whole selected range.
    initialMin = extentMin;
    initialMax = extentMax + (extentMax - extentMin) * GRAPH_INITIAL_HEADROOM;
  }

  initialMin = Math.max(initialMin, extentMin);
  initialMin = Math.min(initialMin, extentMax - GRAPH_MAX_ZOOM_IN_MS);

  return {
    initialMin,
    initialMax,
    limitMin: extentMin - padding,
    limitMax: Math.max(extentMax + padding, initialMax),
  };
}

function TelemetryChips({ reading }: Readonly<{ reading: DataPoint | null }>) {
  const { format: formatTemp } = useTemperatureUnit();
  if (!reading) {
    return <span className="devices__no-data">No telemetry data recorded</span>;
  }

  const hasTemp = typeof reading.temperature === 'number' && Number.isFinite(reading.temperature);
  const hasHumidity = typeof reading.humidity === 'number' && Number.isFinite(reading.humidity);
  const hasPressure = typeof reading.airPressure === 'number' && Number.isFinite(reading.airPressure);
  const customEntries = reading.metrics
    ? Object.entries(reading.metrics).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]))
    : [];

  if (!hasTemp && !hasHumidity && !hasPressure && customEntries.length === 0) {
    return <span className="devices__no-data">No telemetry data recorded</span>;
  }

  return (
    <div className="devices__telemetry-chips">
      {hasTemp && (
        <div className="devices__telemetry-chip">
          <IconThermometer aria-hidden="true" size={14} strokeWidth={2} />
          <span>{formatTemp(reading.temperature!, { space: true })}</span>
        </div>
      )}
      {hasHumidity && (
        <div className="devices__telemetry-chip">
          <IconDroplet aria-hidden="true" size={14} strokeWidth={2} />
          <span>{reading.humidity!.toFixed(1)} %</span>
        </div>
      )}
      {hasPressure && (
        <div className="devices__telemetry-chip">
          <IconGauge aria-hidden="true" size={14} strokeWidth={2} />
          <span>{reading.airPressure!.toFixed(0)} hPa</span>
        </div>
      )}
      {!hasTemp && !hasHumidity && !hasPressure && customEntries.slice(0, 3).map(([key, value]) => (
        <div className="devices__telemetry-chip" key={key}>
          <span>{key}: {value.toFixed(1)}</span>
        </div>
      ))}
    </div>
  );
}

type Period = DevicePeriod;
const GRAPH_MODES = ['combined', 'separate', 'summary', 'table'] as const;
const TABLE_PAGE_SIZE = 50;
type GraphMode = (typeof GRAPH_MODES)[number];
type DetailTab = DeviceDetailTab;

function getStoredPeriod(): Period {
  try {
    const raw = readStorage(STORAGE_KEYS.devicePeriod, 'local');
    return DEVICE_PERIODS.find((period) => period === raw) ?? '24h';
  } catch {
    return '24h';
  }
}

function getStoredGraphMode(): GraphMode {
  try {
    const raw = readStorage(STORAGE_KEYS.deviceGraphMode, 'local');
    return GRAPH_MODES.find((mode) => mode === raw) ?? 'combined';
  } catch {
    return 'combined';
  }
}
const DETAIL_TABS: readonly DetailTab[] = ['graphs', 'tokens', 'logs', 'settings'];
type Props = {
  activeDevice?: DeviceRouteState | null;
  onNavigate?: (target: string | DashboardTarget) => void;
  credits?: CreditBalance | null;
  onCreditsChange?: (credits: CreditBalance) => void;
  headerActionsEl?: HTMLElement | null;
  createVirtualDeviceToken?: number;
};



function createMetricConfig(
  unit: string,
  showAxes: boolean,
  showXAxis: boolean,
  showLegend: boolean,
  showGrid: boolean,
  period: Period,
  zoomWindow: GraphWindow | null,
  animate: boolean,
) {
  return {
    ...createLineGraphConfig({
      showLegend,
      animate,
      zoomMinRange: GRAPH_MAX_ZOOM_IN_MS,
      zoomWindow,
      tooltipCallbacks: {
        title: (items) => {
          const x = items[0]?.parsed?.x;
          return typeof x === 'number' ? formatChartLabel(new Date(x), period, true) : '';
        },
      },
    }),
    scales: {
      x: {
        type: 'linear' as const,
        display: true,
        ...(zoomWindow ? { min: zoomWindow.initialMin, max: zoomWindow.initialMax } : {}),
        border: { display: showXAxis },
        grid: { display: showGrid, color: resolveCssColor(CHART_COLORS.grid) },
        ticks: {
          display: showXAxis,
          color: resolveCssColor(CHART_COLORS.mutedText),
          maxTicksLimit: 8,
          callback: (value: string | number) => formatChartLabel(new Date(Number(value)), period),
        },
      },
      y: {
        type: 'linear' as const,
        display: true,
        position: 'left' as const,
        border: { display: showAxes },
        title: { display: showAxes, text: unit, color: resolveCssColor(CHART_COLORS.mutedText) },
        grid: { display: showGrid, color: resolveCssColor(CHART_COLORS.grid) },
        ticks: { display: showAxes, color: resolveCssColor(CHART_COLORS.mutedText) },
      },
    },
  };
}

export const DevicesPanel = ({ activeDevice = null, onNavigate, headerActionsEl = null, createVirtualDeviceToken = 0 }: Props) => {
  const queryClient = useQueryClient();
  const devicesQuery = useDevicesMine();
  const locationsQuery = useLocationsMine();
  const meQuery = useQuery({ queryKey: queryKeys.bootstrap(), queryFn: () => api.users.me() });
  const [devicePage, setDevicePage] = useState(1);
  const [deviceSearch, setDeviceSearch] = useState('');
  const [deviceLocationFilter, setDeviceLocationFilter] = useState('');
  const [deviceOnlineFilter, setDeviceOnlineFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [deviceSort, setDeviceSort] = useState<'name' | 'serial' | 'lastUpload' | 'dataPoints'>('name');
  const selectedSerial = activeDevice?.serial ?? null;
  const view: 'list' | 'detail' = selectedSerial === null ? 'list' : 'detail';
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isDataFillOpen, setIsDataFillOpen] = useState(false);
  const [isCreateVirtualOpen, setIsCreateVirtualOpen] = useState(false);
  const [prevCreateVirtualToken, setPrevCreateVirtualToken] = useState(createVirtualDeviceToken);
  const [isRotatingKey, setIsRotatingKey] = useState(false);
  const [rotatedKey, setRotatedKey] = useState<VirtualDeviceRotateKeyPayload | null>(null);
  const [settingsCustomMetrics, setSettingsCustomMetrics] = useState<CustomMetricDefinition[]>([]);
  const [error, setError] = useState<string | null>(null);

  const devicesData = devicesQuery.data;
  const locationsData = locationsQuery.data;
  const devices = useMemo(() => devicesData ?? [], [devicesData]);
  const locations = useMemo(() => locationsData ?? [], [locationsData]);
  const user = meQuery.data?.user ?? null;
  const planFeatures = user ? getPlanFeaturesForUser(user) : null;
  if (createVirtualDeviceToken !== prevCreateVirtualToken) {
    setPrevCreateVirtualToken(createVirtualDeviceToken);
    if (createVirtualDeviceToken > 0 && !(planFeatures !== null && devices.length >= planFeatures.maxDevices)) {
      setIsCreateVirtualOpen(true);
    }
  }
  const requestedDetailTab: DetailTab = activeDevice?.detailTab ?? 'graphs';
  const detailTab: DetailTab = requestedDetailTab;
  const detailTabIdPrefix = useId();
  const visibleDetailTabs = DETAIL_TABS;

  // Telemetry graph state
  const [period, setPeriod] = useState<Period>(getStoredPeriod);
  const [graphMode, setGraphMode] = useState<GraphMode>(getStoredGraphMode);
  const [isGraphFullscreen, setIsGraphFullscreen] = useState(false);
  const [tablePage, setTablePage] = useState(1);
  const [tableSortDesc, setTableSortDesc] = useState(true);
  const [isGraphExportMenuOpen, setIsGraphExportMenuOpen] = useState(false);
  const [isExportingGraph, setIsExportingGraph] = useState(false);
  const annPrefs = useGraphAnnotationsPrefs();

  const combinedChartRef = useRef<Chart<'line'> | undefined>(undefined);
  const separateChartRefs = useRef<Map<string, { current: Chart<'line'> | undefined }>>(new Map());
  const getSeparateChartRef = (id: string) => {
    let entry = separateChartRefs.current.get(id);
    if (!entry) {
      entry = { current: undefined };
      separateChartRefs.current.set(id, entry);
    }
    return entry;
  };
  const graphBodyRef = useRef<HTMLDivElement>(null);
  const graphExportMenuRef = useRef<HTMLDivElement>(null);
  useDismiss(graphExportMenuRef, () => setIsGraphExportMenuOpen(false), { enabled: isGraphExportMenuOpen });
  const { enabled: enabledSeries, setEnabled: setEnabledSeries } = useEnabledSeries();


  const [showAxes, setShowAxes] = useState<boolean>(() => {
    try {
      const raw = readStorage(STORAGE_KEYS.deviceShowAxes, 'local');
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });
  const [showXAxis, setShowXAxis] = useState<boolean>(() => {
    try {
      const raw = readStorage(STORAGE_KEYS.deviceShowXAxis, 'local');
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });
  const [showLegend, setShowLegend] = useState<boolean>(() => {
    try {
      const raw = readStorage(STORAGE_KEYS.deviceShowLegend, 'local');
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });
  const [showGrid, setShowGrid] = useState<boolean>(() => {
    try {
      const raw = readStorage(STORAGE_KEYS.deviceShowGrid, 'local');
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      writeStorage(STORAGE_KEYS.deviceShowAxes, String(showAxes), 'local');
    } catch {
      // ignore
    }
  }, [showAxes]);
  useEffect(() => {
    try {
      writeStorage(STORAGE_KEYS.deviceShowXAxis, String(showXAxis), 'local');
    } catch {
      // ignore
    }
  }, [showXAxis]);
  useEffect(() => {
    try {
      writeStorage(STORAGE_KEYS.deviceShowLegend, String(showLegend), 'local');
    } catch {
      // ignore
    }
  }, [showLegend]);
  useEffect(() => {
    try {
      writeStorage(STORAGE_KEYS.deviceShowGrid, String(showGrid), 'local');
    } catch {
      // ignore
    }
  }, [showGrid]);
  useEffect(() => {
    try {
      writeStorage(STORAGE_KEYS.devicePeriod, period, 'local');
    } catch {
      // ignore
    }
  }, [period]);
  useEffect(() => {
    try {
      writeStorage(STORAGE_KEYS.deviceGraphMode, graphMode, 'local');
    } catch {
      // ignore
    }
  }, [graphMode]);

  const toggleGraphFullscreen = useCallback(async () => {
    const targetEl = graphBodyRef.current;
    if (!isGraphFullscreen) {
      if (targetEl && typeof targetEl.requestFullscreen === 'function') {
        try {
          await targetEl.requestFullscreen();
          setIsGraphFullscreen(true);
          return;
        } catch {
          // Fall back to fixed full-viewport overlay if Fullscreen API is blocked
        }
      }
      setIsGraphFullscreen(true);
      return;
    }

    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignore and still clear overlay state
      }
    }
    setIsGraphFullscreen(false);
  }, [isGraphFullscreen]);

  // Keep fullscreen state synced with browser fullscreen changes and Escape key
  useEffect(() => {
    const handleFullscreenChange = () => {
      const active = document.fullscreenElement;
      if (!active && graphBodyRef.current) {
        setIsGraphFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isGraphFullscreen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          void document.exitFullscreen().catch(() => {});
        }
        setIsGraphFullscreen(false);
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isGraphFullscreen]);
  const [dataPoints, setDataPoints] = useState<DataPoint[]>([]);
  const [uptime, setUptime] = useState<DeviceUptime | null>(null);
  const [isFetchingData, setIsFetchingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Device settings state
  const [settingsName, setSettingsName] = useState('');
  const [settingsLocationId, setSettingsLocationId] = useState('');
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isUnlinkOpen, setIsUnlinkOpen] = useState(false);
  const [isUnlinking, setIsUnlinking] = useState(false);
  const saveSuccessTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (saveSuccessTimeoutRef.current) clearTimeout(saveSuccessTimeoutRef.current);
  }, []);

  const effectiveIsLoading = !devicesQuery.data && devicesQuery.isPending;

  const selectedDevice = useMemo(
    () => devices.find((d) => d.serial === selectedSerial) ?? null,
    [devices, selectedSerial],
  );

  const selectedLocation = useMemo(() => {
    if (!selectedDevice?.locationId) return null;
    return locations.find((l) => l.id === selectedDevice.locationId) ?? null;
  }, [locations, selectedDevice]);


  const updateDeviceRoute = (patch: Partial<DeviceRouteState>) => {
    if (!activeDevice) return;
    onNavigate?.({ tab: 'devices', device: { ...activeDevice, ...patch } });
  };

  const selectDetailTab = (tab: DetailTab) => updateDeviceRoute({
    detailTab: tab,
    alertId: undefined,
    alertAction: undefined,
  });
  const handleDetailTabsKeyDown = createTabKeyDownHandler<DetailTab>(selectDetailTab);

  const closeDevice = () => {
    onNavigate?.({ tab: 'devices' });
  };

  const filteredDevices = useMemo(() => {
    const needle = deviceSearch.trim().toLowerCase();
    const result = devices.filter((device) => {
      if (needle) {
        const locationName = locations.find((location) => location.id === device.locationId)?.name ?? '';
        const haystack = [
          deviceLabel(device),
          String(device.serial),
          locationName,
          device.ownerUsername,
        ].join(' ').toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      if (deviceLocationFilter === '__none__' && device.locationId) return false;
      if (deviceLocationFilter && deviceLocationFilter !== '__none__' && device.locationId !== deviceLocationFilter) return false;
      if (deviceOnlineFilter !== 'all' && isDeviceOnline(device) !== (deviceOnlineFilter === 'online')) return false;
      return true;
    });

    result.sort((a, b) => {
      switch (deviceSort) {
        case 'serial':
          return a.serial - b.serial;
        case 'lastUpload': {
          const left = a.lastUploadAt ? toDate(a.lastUploadAt).getTime() : 0;
          const right = b.lastUploadAt ? toDate(b.lastUploadAt).getTime() : 0;
          return right - left || a.serial - b.serial;
        }
        case 'dataPoints':
          return b.dataPointCount - a.dataPointCount || a.serial - b.serial;
        case 'name':
        default:
          return deviceLabel(a).localeCompare(deviceLabel(b)) || a.serial - b.serial;
      }
    });

    return result;
  }, [devices, locations, deviceSearch, deviceLocationFilter, deviceOnlineFilter, deviceSort]);

  const hasDeviceFilters = Boolean(deviceSearch.trim()) || Boolean(deviceLocationFilter)
    || deviceOnlineFilter !== 'all' || deviceSort !== 'name';

  const clearDeviceFilters = () => {
    setDeviceSearch('');
    setDeviceLocationFilter('');
    setDeviceOnlineFilter('all');
    setDeviceSort('name');
    setDevicePage(1);
  };

  const deviceTotalPages = Math.max(1, Math.ceil(filteredDevices.length / PAGE_SIZE));
  const currentDevicePage = Math.min(devicePage, deviceTotalPages);
  const visibleDevices = useMemo(
    () => filteredDevices.slice((currentDevicePage - 1) * PAGE_SIZE, currentDevicePage * PAGE_SIZE),
    [currentDevicePage, filteredDevices],
  );
  // Sync settings form fields when selected device changes
  const selectedDeviceName = selectedDevice?.name?.trim() || '';
  const selectedDeviceLocationId = selectedDevice?.locationId || '';
  const selectedDeviceCustomMetrics = selectedDevice?.customMetrics;
  useEffect(() => {
    if (selectedSerial === null) return;
     
    setSettingsName(selectedDeviceName);
    setSettingsLocationId(selectedDeviceLocationId);
    setSettingsCustomMetrics(selectedDeviceCustomMetrics ? selectedDeviceCustomMetrics.map((m) => ({ ...m })) : []);
    setRotatedKey(null);
    setSaveSuccess(false);
  }, [selectedSerial, selectedDeviceName, selectedDeviceLocationId, selectedDeviceCustomMetrics]);

  const hasSelectedDevice = Boolean(selectedDevice);

  // Load telemetry data points when a device is selected and tab is 'graphs', and refresh via socket events.
  useEffect(() => {
    if (!hasSelectedDevice || view !== 'detail' || selectedSerial === null || detailTab !== 'graphs') return;
    let cancelled = false;

    const run = async (initial = false) => {
      if (initial) {
        setIsFetchingData(true);
        setDataError(null);
      }
      try {
        const res = await api.devices.getDataPoints(selectedSerial, { period });
        if (!cancelled) {
          setDataPoints(res.dataPoints);
        }
      } catch (err) {
        if (!cancelled && initial) {
          setDataError(err instanceof Error ? err.message : 'Failed to load telemetry data');
        }
      } finally {
        if (!cancelled && initial) {
          setIsFetchingData(false);
        }
      }
    };

    void run(true);
    const unsub = realtimeStream.onDataUpdated((event) => {
      if ((event.scope === 'device_data' || event.scope === 'devices') && event.serial === selectedSerial) {
        void run(false);
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [hasSelectedDevice, view, selectedSerial, detailTab, period]);

  // Current reporting streak, shown instead of "last seen" while the device is online.
  useEffect(() => {
    if (!selectedDevice || view !== 'detail' || selectedSerial === null) return;
    let cancelled = false;
    const fetchUptime = () => {
      void api.devices.getUptime(selectedSerial)
        .then((value) => { if (!cancelled) setUptime(value); })
        .catch(() => { if (!cancelled) setUptime(null); });
    };
    fetchUptime();
    const unsub = realtimeStream.onDataUpdated((event) => {
      if ((event.scope === 'device_data' || event.scope === 'devices') && event.serial === selectedSerial) {
        fetchUptime();
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [selectedDevice, view, selectedSerial]);

  const handleSelectDevice = (device: DeviceSummary) => {
    setIsExportOpen(false);
    onNavigate?.({ tab: 'devices', device: { serial: device.serial, detailTab: 'graphs' } });
  };












  const handleSaveSettings = async () => {
    if (!selectedDevice) return;
    setIsSavingSettings(true);
    setError(null);
    setSaveSuccess(false);
    try {
      const cleanedMetrics = selectedDevice.kind === 'virtual'
        ? settingsCustomMetrics
          .map((m) => ({
            key: m.key.trim(),
            ...(m.label?.trim() ? { label: m.label.trim() } : {}),
            ...(m.unit?.trim() ? { unit: m.unit.trim() } : {}),
          }))
          .filter((m) => m.key.length > 0)
        : undefined;

      const updated = await api.devices.update(selectedDevice.serial, {
        name: settingsName.trim() || undefined,
        locationId: settingsLocationId || undefined,
        ...(cleanedMetrics !== undefined ? { customMetrics: cleanedMetrics } : {}),
      });
      queryClient.setQueryData<DeviceSummary[]>(queryKeys.devicesMine(), (current = []) =>
        current.map((d) => (d.serial === updated.serial ? { ...d, ...updated } : d)),
      );
      setSaveSuccess(true);
      if (saveSuccessTimeoutRef.current) clearTimeout(saveSuccessTimeoutRef.current);
      saveSuccessTimeoutRef.current = setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update device settings');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleUnlink = async () => {
    if (!selectedDevice) return;
    setIsUnlinking(true);
    setError(null);
    try {
      await api.devices.unlink(selectedDevice.serial);
      queryClient.setQueryData<DeviceSummary[]>(queryKeys.devicesMine(), (current = []) => current.filter((d) => d.serial !== selectedDevice.serial));
      setIsUnlinkOpen(false);
      closeDevice();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unlink device');
    } finally {
      setIsUnlinking(false);
    }
  };

  // Enabled series definitions (resolved, including any custom metrics on this device)
  const customSeriesDefs = useMemo(
    () => buildCustomSeriesDefinitions(selectedDevice?.customMetrics),
    [selectedDevice?.customMetrics],
  );
  const allSeriesDefs = useMemo(
    () => [...SERIES_DEFINITIONS, ...customSeriesDefs],
    [customSeriesDefs],
  );
  const enabledDefs = useMemo(
    () =>
      enabledSeries
        .map((id) => getSeriesDefinition(id, customSeriesDefs))
        .filter((d): d is NonNullable<ReturnType<typeof getSeriesDefinition>> => Boolean(d)),
    [enabledSeries, customSeriesDefs],
  );

  const seriesLabels = allSeriesDefs.map((s) => s.label);
  const enabledLabels = enabledSeries
    .map((id) => getSeriesDefinition(id, customSeriesDefs)?.label)
    .filter((l): l is string => Boolean(l));

  const handleSeriesChange = (labels: string[]) => {
    const ids = labels
      .map((label) => allSeriesDefs.find((s) => s.label === label)?.id)
      .filter((id): id is SeriesId => Boolean(id));
    setEnabledSeries(ids);
  };

  const precisionFor = (def: (typeof enabledDefs)[number]) => {
    if (def.id === 'pressure') return 0;
    if (def.unit === '°C' || def.unit === '%') return 1;
    if (def.unit === 'hPa') return 1;
    return 2;
  };

  // Metrics summary statistics for the period
  const seriesStats = useMemo(() => {
    if (graphMode !== 'summary' || dataPoints.length === 0 || enabledDefs.length === 0) return [];
    return enabledDefs.map((def) => {
      let min = Infinity;
      let max = -Infinity;
      let sum = 0;
      let validCount = 0;
      for (const p of dataPoints) {
        const v = def.getValue(p);
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        if (v < min) min = v;
        if (v > max) max = v;
        sum += v;
        validCount += 1;
      }
      return {
        def,
        min: validCount > 0 ? min : 0,
        max: validCount > 0 ? max : 0,
        avg: validCount > 0 ? sum / validCount : 0,
        count: validCount,
      };
    });
  }, [graphMode, dataPoints, enabledDefs]);

  // Unit grouping for combined chart axes
  const unitGroups = useMemo(() => Array.from(new Set(enabledDefs.map((d) => d.unit))), [enabledDefs]);

  const unitToScaleId = useMemo(() => {
    const map = new Map<string, string>();
    unitGroups.forEach((unit, i) => {
      map.set(unit, i === 0 ? 'y' : `y${i}`);
    });
    return map;
  }, [unitGroups]);

  // Combined chart config & data
  const sortedDataPoints = useMemo(
    () =>
      dataPoints
        .map((point) => ({ time: toDate(point.timestamp).getTime(), point }))
        .sort((a, b) => a.time - b.time),
    [dataPoints],
  );
  const gapThreshold = useMemo(() => computeGapThresholdFromSorted(sortedDataPoints), [sortedDataPoints]);
  const graphWindow = useMemo(() => computeGraphWindow(sortedDataPoints, period), [sortedDataPoints, period]);
  const isLargeDataset = dataPoints.length > 250;

  const combinedData = useMemo(() => {
    if (graphMode !== 'combined') return { datasets: [] };
    const pointRadius = dataPoints.length > 80 ? 0 : 2;
    const tension = isLargeDataset ? 0 : 0.25;
    return {
      datasets: enabledDefs.map((def) => ({
        label: def.label,
        data: buildSeriesDataWithGaps(sortedDataPoints, def.getValue, gapThreshold),
        parsing: false,
        normalized: true,
        spanGaps: false,
        borderColor: resolveCssColor(def.color),
        backgroundColor: 'transparent',
        yAxisID: unitToScaleId.get(def.unit) ?? 'y',
        tension,
        fill: false,
        borderWidth: 2,
        borderDash: def.dash,
        pointStyle: def.pointStyle,
        pointRadius,
        pointHoverRadius: 4,
      })),
    };
  }, [graphMode, dataPoints.length, isLargeDataset, sortedDataPoints, enabledDefs, unitToScaleId, gapThreshold]);



  const combinedConfig = useMemo(() => {
    const scales: Record<string, LineGraphScale> = {
      x: {
        type: 'linear',
        display: true,
        ...(graphWindow ? { min: graphWindow.initialMin, max: graphWindow.initialMax } : {}),
        border: { display: showXAxis },
        grid: { display: showGrid, color: resolveCssColor(CHART_COLORS.grid) },
        ticks: {
          display: showXAxis,
          color: resolveCssColor(CHART_COLORS.mutedText),
          maxTicksLimit: 8,
          callback: (value: string | number) => formatChartLabel(new Date(Number(value)), period),
        },
      },
    };
    unitGroups.forEach((unit, i) => {
      const id = i === 0 ? 'y' : `y${i}`;
      scales[id] = {
        type: 'linear',
        display: true,
        position: i === 0 ? 'left' : 'right',
        border: { display: showAxes },
        title: { display: showAxes, text: unit, color: resolveCssColor(CHART_COLORS.mutedText) },
        grid: i === 0
          ? { display: showGrid, color: resolveCssColor(CHART_COLORS.grid) }
          : { drawOnChartArea: false },
        ticks: { display: showAxes, color: resolveCssColor(CHART_COLORS.mutedText) },
      };
    });
    if (unitGroups.length === 0) {
      scales.y = {
        type: 'linear',
        display: true,
        position: 'left',
        border: { display: showAxes },
        title: { display: showAxes, text: '', color: resolveCssColor(CHART_COLORS.mutedText) },
        grid: { display: showGrid, color: resolveCssColor(CHART_COLORS.grid) },
        ticks: { display: showAxes, color: resolveCssColor(CHART_COLORS.mutedText) },
      };
    }
    return {
      ...createLineGraphConfig({
        showLegend,
        styledLegend: true,
        animate: !isLargeDataset,
        zoomMinRange: GRAPH_MAX_ZOOM_IN_MS,
        zoomWindow: graphWindow,
        tooltipCallbacks: {
          title: (items) => {
            const x = items[0]?.parsed?.x;
            return typeof x === 'number' ? formatChartLabel(new Date(x), period, true) : '';
          },
        },
      }),
      scales,
    };
  }, [unitGroups, showAxes, showXAxis, showLegend, showGrid, period, graphWindow, isLargeDataset]);

  const separateCharts = useMemo(() => {
    if (graphMode !== 'separate') return [];
    const pointRadius = dataPoints.length > 80 ? 0 : 2;
    const tension = isLargeDataset ? 0 : 0.25;
    return enabledDefs.map((def) => ({
      def,
      data: {
        datasets: [
          {
            label: def.label,
            data: buildSeriesDataWithGaps(sortedDataPoints, def.getValue, gapThreshold),
            parsing: false,
            normalized: true,
            spanGaps: false,
            borderColor: resolveCssColor(def.color),
            backgroundColor: 'transparent',
            tension,
            fill: false,
            borderWidth: 2,
            borderDash: def.dash,
            pointStyle: def.pointStyle,
            pointRadius,
            pointHoverRadius: 4,
          },
        ],
      },
      config: createMetricConfig(def.unit, showAxes, showXAxis, showLegend, showGrid, period, graphWindow, !isLargeDataset),
    }));
  }, [graphMode, dataPoints.length, isLargeDataset, sortedDataPoints, period, enabledDefs, showAxes, showXAxis, showLegend, showGrid, gapThreshold, graphWindow]);

  if (effectiveIsLoading) {
    return (<div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-busy="true" aria-label="Loading devices"><div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><Skeleton width={120} height={18} /><Skeleton width={136} height={36} radius={10} /></div><SkeletonRows count={5} height={56} /></div>);
  }

  // A deep link to an unknown/unshared device must not silently fall back to the list.
  if (view === 'detail' && selectedSerial !== null && !selectedDevice) {
    return (
      <div className="devices">
        <div className="devices__empty devices__empty--not-found">
          <IconAlertCircle aria-hidden="true" size={28} strokeWidth={1.5} />
          <h3>Device not found or not shared with your team</h3>
          <p>The device may have been unlinked, or it is no longer shared with your team.</p>
          <Button variant="secondary" onClick={closeDevice}>
            <IconArrowLeft aria-hidden="true" size={16} strokeWidth={1.75} />
            Back
          </Button>
        </div>
      </div>
    );
  }

  // LIST VIEW (the detail-with-missing-device case is handled above)
  if (view === 'list' || !selectedDevice) {
    return (
      <div key="list" className="devices">
        {devices.length > 0 && (
          <div className="devices__filters">
            <div className="devices__filter-search">
              <IconSearch aria-hidden="true" size={16} strokeWidth={1.8} />
              <Input
                type="search"
                value={deviceSearch}
                onChange={(event) => {
                  setDeviceSearch(event.target.value);
                  setDevicePage(1);
                }}
                placeholder="Search by name, serial, location or owner"
                aria-label="Search devices"
              />
            </div>
            <Select
              value={deviceLocationFilter}
              onChange={(event) => {
                setDeviceLocationFilter(event.target.value);
                setDevicePage(1);
              }}
              aria-label="Filter by location"
              options={[
                { value: '', label: 'All locations' },
                ...locations.map((location) => ({ value: location.id, label: location.name })),
                { value: '__none__', label: 'Unassigned' },
              ]}
            />
            <Select
              value={deviceOnlineFilter}
              onChange={(event) => {
                setDeviceOnlineFilter(event.target.value as 'all' | 'online' | 'offline');
                setDevicePage(1);
              }}
              aria-label="Filter by connection status"
              options={[
                { value: 'all', label: 'All devices' },
                { value: 'online', label: 'Online' },
                { value: 'offline', label: 'Offline' },
              ]}
            />
            <Select
              value={deviceSort}
              onChange={(event) => {
                setDeviceSort(event.target.value as 'name' | 'serial' | 'lastUpload' | 'dataPoints');
                setDevicePage(1);
              }}
              aria-label="Sort devices"
              options={[
                { value: 'name', label: 'Sort: Name' },
                { value: 'serial', label: 'Sort: Serial' },
                { value: 'lastUpload', label: 'Sort: Last upload' },
                { value: 'dataPoints', label: 'Sort: Data points' },
              ]}
            />
            {hasDeviceFilters && (
              <Button variant="secondary" onClick={clearDeviceFilters}>
                Clear filters
              </Button>
            )}
          </div>
        )}

        {error && (
          <div className="devices__error" role="alert">
            <IconAlertCircle aria-hidden="true" size={16} strokeWidth={1.75} />
            <span>{error}</span>
          </div>
        )}

        {devices.length === 0 ? (
          <div className="devices__empty">
            <IconDatabase aria-hidden="true" size={28} strokeWidth={1.5} />
            <h3>No devices yet</h3>
            <p>Use &quot;Add device&quot; to link hardware or &quot;New virtual device&quot; to push telemetry via HTTP/MQTT.</p>
          </div>
        ) : filteredDevices.length === 0 ? (
          <div className="devices__empty">
            <IconSearch aria-hidden="true" size={28} strokeWidth={1.5} />
            <h3>No devices match your filters</h3>
            <p>Try a different search term or clear the filters to see all devices.</p>
            <Button variant="secondary" onClick={clearDeviceFilters}>Clear filters</Button>
          </div>
        ) : (
          <div className="devices__grid">
            {visibleDevices.map((device) => {
              const deviceLoc = locations.find((l) => l.id === device.locationId);
              const online = isDeviceOnline(device);
              const reading = device.latestDataPoint;

              return (
                <Card
                  key={device.serial}
                  elevated
                  className="devices__card"
                  onClick={() => handleSelectDevice(device)}
                >
                  <div className="devices__card-header">
                    <div className="devices__card-title-group">
                      <button
                        type="button"
                        className="devices__card-trigger"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectDevice(device);
                        }}
                      >
                        <span className="devices__card-name">{deviceLabel(device)}</span>
                      </button>
                        {device.name?.trim() && (
                          <Tooltip content={`Device serial number: ${device.serial}`}><span className="devices__serial-pill">#{device.serial}</span></Tooltip>
                        )}
                        {device.kind === 'virtual' && (
                          <span className="devices__serial-pill">Virtual</span>
                        )}
                      </div>
                    <Tooltip content={online ? 'Online' : 'Offline'}>
                      <span
                        className={`devices__connection-icon ${online ? 'is-online' : 'is-offline'}`}
                        aria-label={online ? 'Online' : 'Offline'}
                      >
                        {online ? <IconWifi aria-hidden="true" size={18} strokeWidth={1.75} /> : <IconWifiOff aria-hidden="true" size={18} strokeWidth={1.75} />}
                      </span>
                    </Tooltip>
                  </div>

                  <div className="devices__card-telemetry">
                    <TelemetryChips reading={reading} />
                  </div>

                  <div className="devices__card-footer">
                    {deviceLoc ? (
                      <button
                        type="button"
                        className="devices__card-location devices__inline-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          onNavigate?.({ tab: 'locations', location: { id: deviceLoc.id } });
                        }}
                      >
                        <IconMapPin aria-hidden="true" size={13} strokeWidth={1.75} />
                        {deviceLoc.name}
                      </button>
                    ) : (
                      <span className="devices__card-location">
                        <IconMapPin aria-hidden="true" size={13} strokeWidth={1.75} />
                        Unassigned location
                      </span>
                    )}
                    <span className="devices__card-lastseen">
                      <IconClock aria-hidden="true" size={13} strokeWidth={1.75} />
                      {formatDeviceRelativeTime(device.lastUploadAt)}
                    </span>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
        <Pagination page={currentDevicePage} totalPages={deviceTotalPages} onPageChange={setDevicePage} />
        <VirtualDeviceModal
          isOpen={isCreateVirtualOpen}
          onClose={() => setIsCreateVirtualOpen(false)}
          locations={locations}
          onCreated={(device) => {
            queryClient.setQueryData<DeviceSummary[]>(queryKeys.devicesMine(), (current = []) => [
              { ...device, dataPointCount: 0, latestDataPoint: null },
              ...current,
            ]);
          }}
        />
      </div>
    );
  }

  // DETAIL VIEW
  const online = isDeviceOnline(selectedDevice);
  const latest = selectedDevice.latestDataPoint;
  const canFullscreenGraph =
    detailTab === 'graphs' && dataPoints.length > 0 && enabledDefs.length > 0 && (graphMode === 'combined' || graphMode === 'separate');
  const canExportGraphImage =
    detailTab === 'graphs' && dataPoints.length > 0 && enabledDefs.length > 0 && (graphMode === 'combined' || graphMode === 'separate');

  const handleExportGraph = async (format: GraphExportFormat) => {
    if (!graphBodyRef.current) return;
    setIsGraphExportMenuOpen(false);
    setIsExportingGraph(true);
    setError(null);
    try {
      const safeName = deviceLabel(selectedDevice)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `device-${selectedDevice.serial}`;
      await exportGraph({
        container: graphBodyRef.current,
        format,
        filenameBase: `${safeName}-${period}`,
        title: deviceLabel(selectedDevice),
        subtitle: `#${selectedDevice.serial} · ${period}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to export graph as ${format.toUpperCase()}`);
    } finally {
      setIsExportingGraph(false);
    }
  };

  return (
    <div key={`detail-${selectedDevice.serial}`} className="devices devices--detail">
      {error && (
        <div className="devices__error" role="alert">
          <IconAlertCircle aria-hidden="true" size={16} strokeWidth={1.75} />
          <span>{error}</span>
        </div>
      )}

      {(() => {
        const headerButtons = (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setIsExportOpen(false);
                closeDevice();
              }}
            >
              <IconArrowLeft aria-hidden="true" size={16} strokeWidth={1.75} />
              Back
            </Button>
            {detailTab !== 'settings' && detailTab !== 'tokens' && detailTab !== 'logs' && (
              <Button variant="secondary" onClick={() => setIsDataFillOpen(true)}>
                <IconDatabase aria-hidden="true" size={16} strokeWidth={1.75} />
                Data fill
              </Button>
            )}
            {detailTab !== 'tokens' && detailTab !== 'logs' && (
              <Button variant="secondary" onClick={() => setIsExportOpen(true)}>
                <IconFileDownload aria-hidden="true" size={16} strokeWidth={1.75} />
                Export
              </Button>
            )}
          </>
        );
        return headerActionsEl ? createPortal(headerButtons, headerActionsEl) : (
          <div className="devices__toolbar">
            <div className="devices__actions">{headerButtons}</div>
          </div>
        );
      })()}

      <div className="devices__detail-header">
        <div className="devices__title-row">
          <div className="devices__title-group">
            <h3 className="devices__detail-title">{deviceLabel(selectedDevice)}</h3>
            <Tooltip content={`Device serial number: ${selectedDevice.serial}`}>
              <span className="devices__serial-pill">#{selectedDevice.serial}</span>
            </Tooltip>
            {selectedDevice.kind === 'virtual' && (
              <span className="devices__serial-pill">Virtual</span>
            )}
          </div>
          <Tooltip content={online ? 'Online' : 'Offline'}>
            <span
              className={`devices__connection-icon ${online ? 'is-online' : 'is-offline'}`}
              aria-label={online ? 'Online' : 'Offline'}
            >
              {online ? <IconWifi aria-hidden="true" size={18} strokeWidth={1.75} /> : <IconWifiOff aria-hidden="true" size={18} strokeWidth={1.75} />}
            </span>
          </Tooltip>
        </div>

        <div className="devices__detail-data-row">
          <div className="devices__detail-meta">
            {selectedLocation ? (
              <button
                type="button"
                className="devices__meta-link"
                onClick={() => onNavigate?.({ tab: 'locations', location: { id: selectedLocation.id } })}
              >
                <IconMapPin aria-hidden="true" size={14} strokeWidth={1.75} />
                {selectedLocation.name}
              </button>
            ) : (
              <button
                type="button"
                className="devices__meta-link"
                onClick={() => onNavigate?.({ tab: 'locations' })}
              >
                <IconMapPin aria-hidden="true" size={14} strokeWidth={1.75} />
                No location
              </button>
            )}
            <span>
              <IconDatabase aria-hidden="true" size={14} strokeWidth={1.75} />
              <span
                style={
                  planFeatures && selectedDevice.dataPointCount > planFeatures.sharedMaxDataPointsPerUser
                    ? { color: 'var(--status-error)' }
                    : undefined
                }
              >
                {selectedDevice.dataPointCount.toLocaleString()}
              </span>{' '}
              data points
            </span>
            <span>
              <IconClock aria-hidden="true" size={14} strokeWidth={1.75} />
              {online
                ? uptime?.online
                  ? `Uptime ${uptime.durationMs < 60_000 ? 'just now' : formatDuration(uptime.durationMs / 1000)}`
                  : 'Online'
                : `Last seen ${formatDeviceRelativeTime(selectedDevice.lastUploadAt)}`}
            </span>
          </div>

          {latest && (
            <div className="devices__detail-telemetry">
              <TelemetryChips reading={latest} />
            </div>
          )}
        </div>
      </div>

      <div className="ui-tabs" role="tablist" aria-label="Device sections" onKeyDown={handleDetailTabsKeyDown}>
        {visibleDetailTabs.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            data-tab-id={tab}
            aria-selected={detailTab === tab}
            aria-controls={`${detailTabIdPrefix}-panel`}
            id={`${detailTabIdPrefix}-tab-${tab}`}
            tabIndex={detailTab === tab ? 0 : -1}
            className={`ui-tab ${detailTab === tab ? 'ui-tab--active' : ''}`}
            onClick={() => selectDetailTab(tab)}
          >
            {tab === 'graphs'
              ? 'Telemetry & Graphs'
              : tab === 'tokens'
                ? 'Tokens'
                : tab === 'logs'
                  ? 'Logs'
                  : 'Settings'}
          </button>
        ))}
      </div>

      <div
        key={detailTab}
        className="devices__panel-body"
        role="tabpanel"
        id={`${detailTabIdPrefix}-panel`}
        aria-labelledby={`${detailTabIdPrefix}-tab-${detailTab}`}
        tabIndex={0}
      >
        {/* GRAPHS TAB */}
        {detailTab === 'graphs' && (
          <div className="devices__graphs">
            <div className="devices__graphs-controls" onContextMenu={(e) => e.preventDefault()}>
              <div className="devices__period-selector" role="group" aria-label="Time period">
                {DEVICE_PERIODS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`devices__control-btn ${period === p ? 'is-active' : ''}`}
                    onClick={() => setPeriod(p)}
                  >
                    {p === '1h'
                      ? '1h'
                      : p === '24h'
                        ? '24h'
                        : p === '7d'
                          ? '7d'
                          : p === '30d'
                            ? '30d'
                            : 'All time'}
                  </button>
                ))}
              </div>

              <div className="devices__series-selector">
                <ToggleDropdown
                  buttonLabel="Series"
                  options={seriesLabels}
                  value={enabledLabels}
                  onChange={handleSeriesChange}
                  placeholder="Series"
                />
              </div>

              <div className="devices__layers-selector">
                <ToggleDropdown
                  buttonLabel="Layers"
                  options={['Y-axis', 'X-axis', 'Legend', 'Grid']}
                  value={[
                    ...(showAxes ? ['Y-axis'] : []),
                    ...(showXAxis ? ['X-axis'] : []),
                    ...(showLegend ? ['Legend'] : []),
                    ...(showGrid ? ['Grid'] : []),
                  ]}
                  onChange={(labels) => {
                    setShowAxes(labels.includes('Y-axis'));
                    setShowXAxis(labels.includes('X-axis'));
                    setShowLegend(labels.includes('Legend'));
                    setShowGrid(labels.includes('Grid'));
                  }}
                  placeholder="Layers"
                />
              </div>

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

              <div className="devices__mode-selector" role="group" aria-label="Graph display mode">
                <button
                  type="button"
                  className={`devices__control-btn ${graphMode === 'combined' ? 'is-active' : ''}`}
                  onClick={() => setGraphMode('combined')}
                >
                  Combined
                </button>
                <button
                  type="button"
                  className={`devices__control-btn ${graphMode === 'separate' ? 'is-active' : ''}`}
                  onClick={() => setGraphMode('separate')}
                >
                  Separate
                </button>
                <button
                  type="button"
                  className={`devices__control-btn ${graphMode === 'summary' ? 'is-active' : ''}`}
                  onClick={() => setGraphMode('summary')}
                >
                  Summary
                </button>
                <button
                  type="button"
                  className={`devices__control-btn ${graphMode === 'table' ? 'is-active' : ''}`}
                  onClick={() => {
                    setGraphMode('table');
                    setTablePage(1);
                  }}
                >
                  Table
                </button>
              </div>
            </div>

            {dataError && (
              <div className="devices__error" role="alert">
                <IconAlertCircle aria-hidden="true" size={16} strokeWidth={1.75} />
                <span>{dataError}</span>
              </div>
            )}

            {/* Show animated graph loader during initial load and period switches */}
            {isFetchingData ? (
              <div className="devices__chart-card">
                <GraphLoader height={340} />
              </div>
            ) : dataPoints.length === 0 || enabledDefs.length === 0 ? (
              <div className="devices__empty">
                <IconDatabase aria-hidden="true" size={28} strokeWidth={1.5} />
                <h3>{dataPoints.length === 0 ? 'No data points found' : 'No series selected'}</h3>
                <p>
                  {dataPoints.length === 0
                    ? 'No telemetry recorded for this device during the selected time period.'
                    : 'Select at least one series from the Series dropdown to display the graph.'}
                </p>
              </div>
            ) : (
              <>

              <div
                ref={graphBodyRef}
                className={`devices__graphs-body ${isGraphFullscreen ? 'is-fullscreen' : ''}`}
              >
                {(canExportGraphImage || canFullscreenGraph) && (
                  <div className="devices__graph-top-actions">
                    {(graphMode === 'combined' || graphMode === 'separate') && (
                      <Tooltip content={annPrefs.annotateMode ? 'Exit annotate mode' : 'Annotate graph'}>
                        <button
                          type="button"
                          className={`devices__fullscreen-btn${annPrefs.annotateMode ? ' is-active' : ''}`}
                          onClick={annPrefs.toggleAnnotateMode}
                          aria-label={annPrefs.annotateMode ? 'Exit annotate mode' : 'Annotate graph'}
                          aria-pressed={annPrefs.annotateMode}
                        >
                          <IconMessagePlus aria-hidden="true" size={16} strokeWidth={1.75} />
                        </button>
                      </Tooltip>
                    )}
                    {canFullscreenGraph && (
                      <Tooltip content={isGraphFullscreen ? 'Exit fullscreen' : 'View graph fullscreen'}>
                        <button
                          type="button"
                          className="devices__fullscreen-btn"
                          onClick={() => void toggleGraphFullscreen()}
                          aria-label={isGraphFullscreen ? 'Exit fullscreen' : 'View graph fullscreen'}
                          aria-pressed={isGraphFullscreen}
                        >
                          {isGraphFullscreen ? (
                            <IconMinimize aria-hidden="true" size={16} strokeWidth={1.75} />
                          ) : (
                            <IconMaximize aria-hidden="true" size={16} strokeWidth={1.75} />
                          )}
                        </button>
                      </Tooltip>
                    )}
                    {canExportGraphImage && (
                      <div className="devices__export-menu" ref={graphExportMenuRef}>
                        <Tooltip content="Export graph">
                          <button
                            type="button"
                            className="devices__export-iconBtn"
                            onClick={() => setIsGraphExportMenuOpen((open) => !open)}
                            disabled={isExportingGraph}
                            aria-label="Export graph"
                            aria-expanded={isGraphExportMenuOpen}
                            aria-haspopup="menu"
                          >
                            <IconDownload aria-hidden="true" size={16} strokeWidth={1.75} />
                          </button>
                        </Tooltip>
                        {isGraphExportMenuOpen && (
                          <div className="devices__export-popover" role="menu" aria-label="Export graph format">
                            {(['png', 'jpg', 'webp', 'pdf'] as const).map((format) => (
                              <button
                                key={format}
                                type="button"
                                role="menuitem"
                                className="devices__export-option"
                                onClick={() => void handleExportGraph(format)}
                              >
                                <span>Export as {format.toUpperCase()}</span>
                                <span className="devices__export-ext">.{format}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {seriesStats.length > 0 && graphMode === 'summary' && (
                  <div className="devices__metrics-summary">
                    {seriesStats.map((s) => {
                      const prec = precisionFor(s.def);
                      return (
                        <div className="devices__summary-col" key={s.def.id}>
                          <div className="devices__summary-header">
                            <span
                              style={{
                                width: 10,
                                height: 10,
                                borderRadius: '50%',
                                background: s.def.color,
                                display: 'inline-block',
                              }}
                            />
                            <span>{s.def.shortLabel}</span>
                          </div>
                          <div className="devices__summary-metrics">
                            <div>
                              <span className="summary-lbl">Min</span>
                              <span className="summary-val">
                                {s.min.toFixed(prec)} {s.def.unit}
                              </span>
                            </div>
                            <div>
                              <span className="summary-lbl">Max</span>
                              <span className="summary-val">
                                {s.max.toFixed(prec)} {s.def.unit}
                              </span>
                            </div>
                            <div>
                              <span className="summary-lbl">Avg</span>
                              <span className="summary-val">
                                {s.avg.toFixed(prec)} {s.def.unit}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    <div className="devices__summary-col">
                      <div className="devices__summary-header">
                        <IconCpu aria-hidden="true" size={16} strokeWidth={1.75} />
                        <span>Telemetry Points</span>
                      </div>
                      <div className="devices__summary-metrics">
                        <div>
                          <span className="summary-lbl">Range count</span>
                          <span className="summary-val">{seriesStats[0].count.toLocaleString()}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {graphMode === 'combined' ? (
                  <div className="devices__chart-card">
                    <div className="devices__chart-container" style={{ position: 'relative' }} onContextMenu={(e) => e.preventDefault()}>
                      <GraphAnnotationsOverlay
                        chartRef={combinedChartRef}
                        scopeType="device"
                        scopeId={String(selectedDevice.serial)}
                        metricKey={null}
                        fromMs={graphWindow?.limitMin}
                        toMs={graphWindow?.limitMax}
                        filter={{
                          visible: annPrefs.visible,
                          showComments: annPrefs.showComments,
                          showAlerts: annPrefs.showAlerts,
                          showEvents: annPrefs.showEvents,
                          annotateMode: annPrefs.annotateMode,
                        }}
                        onExitAnnotateMode={annPrefs.exitAnnotateMode}
                      >
                        <LineGraph ref={combinedChartRef} data={combinedData} config={combinedConfig} />
                      </GraphAnnotationsOverlay>
                    </div>
                  </div>
                ) : graphMode === 'separate' ? (
                  <div className="devices__separate-charts">
                    {separateCharts.map(({ def, data, config }) => {
                      const chartRef = getSeparateChartRef(def.id);
                      return (
                        <div className="devices__chart-card" key={def.id}>
                          <div className="devices__chart-header">
                            <span
                              style={{
                                width: 10,
                                height: 10,
                                borderRadius: '50%',
                                background: def.color,
                                display: 'inline-block',
                              }}
                            />
                            <h4>{def.label}</h4>
                          </div>
                          <div className="devices__chart-container devices__chart-container--separate" onContextMenu={(e) => e.preventDefault()}>
                            <GraphAnnotationsOverlay
                              chartRef={chartRef}
                              scopeType="device"
                              scopeId={String(selectedDevice.serial)}
                              metricKey={def.id}
                              fromMs={graphWindow?.limitMin}
                              toMs={graphWindow?.limitMax}
                              filter={{
                                visible: annPrefs.visible,
                                showComments: annPrefs.showComments,
                                showAlerts: annPrefs.showAlerts,
                                showEvents: annPrefs.showEvents,
                                annotateMode: annPrefs.annotateMode,
                              }}
                              onExitAnnotateMode={annPrefs.exitAnnotateMode}
                            >
                              <LineGraph ref={chartRef} data={data} config={config} />
                            </GraphAnnotationsOverlay>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : graphMode === 'table' ? (() => {
                  const orderedRows = tableSortDesc ? [...sortedDataPoints].reverse() : sortedDataPoints;
                  const totalTablePages = Math.max(1, Math.ceil(orderedRows.length / TABLE_PAGE_SIZE));
                  const safeTablePage = Math.min(tablePage, totalTablePages);
                  const visibleRows = orderedRows.slice(
                    (safeTablePage - 1) * TABLE_PAGE_SIZE,
                    safeTablePage * TABLE_PAGE_SIZE,
                  );

                  return (
                    <div className="devices__table-wrap">
                      <div className="devices__table-scroll">
                        <table className="devices__table">
                          <thead>
                            <tr>
                              <th>
                                <button
                                  type="button"
                                  className="devices__table-sort"
                                  onClick={() => {
                                    setTableSortDesc((desc) => !desc);
                                    setTablePage(1);
                                  }}
                                >
                                  Timestamp {tableSortDesc ? '↓' : '↑'}
                                </button>
                              </th>
                              {enabledDefs.map((def) => (
                                <th key={def.id} className="is-numeric">
                                  {def.shortLabel} ({def.unit})
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {visibleRows.map((row, index) => (
                              <tr key={`${String(row.point.timestamp)}-${index}`}>
                                <td className="devices__table-time">{formatDisplayDate(row.point.timestamp)}</td>
                                {enabledDefs.map((def) => {
                                  const val = def.getValue(row.point);
                                  const prec = precisionFor(def);
                                  return (
                                    <td key={def.id} className="is-numeric">
                                      {typeof val === 'number' && Number.isFinite(val) ? val.toFixed(prec) : '—'}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <Pagination
                        page={safeTablePage}
                        totalPages={totalTablePages}
                        onPageChange={setTablePage}
                      />
                    </div>
                  );
                })() : null}

              </div>
              </>
            )}
          </div>
        )}

        {/* TOKENS TAB */}
        {detailTab === 'tokens' && selectedDevice && (
          <TokensTab
            serial={selectedDevice.serial}
            deviceName={deviceLabel(selectedDevice)}
          />
        )}

        {/* LOGS TAB */}
        {detailTab === 'logs' && selectedDevice && (
          <DeviceLogsTab key={selectedDevice.serial} serial={selectedDevice.serial} />
        )}

        {/* SETTINGS TAB */}
        {detailTab === 'settings' && (
          <div className="devices__settings">
            <div className="devices__settings-section">
              <h4 className="devices__settings-title">Device Details</h4>
              <p className="devices__settings-desc">
                Rename your device or reassign it to a different location.
              </p>

              <label className="devices__field">
                <span className="devices__field-label">Device Name</span>
                <Input
                  value={settingsName}
                  onChange={(e) => setSettingsName(e.target.value)}
                  placeholder={`Device ${selectedDevice.serial}`}
                  aria-label="Device name"
                />
              </label>

              {locations.length > 0 && (
                <div className="devices__field">
                  <span className="devices__field-label">Assigned Location</span>
                  <Select
                    fullWidth
                    aria-label="Assigned Location"
                    className="devices__select"
                    value={settingsLocationId}
                    onChange={(e) => setSettingsLocationId(e.target.value)}
                    options={[
                      { value: '', label: 'No location (Default)' },
                      ...locations.map((loc) => ({
                        value: loc.id,
                        label: `${loc.name}${loc.isDefault ? ' (Default)' : ''}`,
                      })),
                    ]}
                  />
                </div>
              )}

              <div className="devices__settings-save-row">
                <Button
                  variant="primary"
                  onClick={() => void handleSaveSettings()}
                  isLoading={isSavingSettings}
                >
                  Save Changes
                </Button>
                {saveSuccess && (
                  <span className="devices__save-success">
                    <IconCheck aria-hidden="true" size={16} strokeWidth={2} />
                    Saved successfully
                  </span>
                )}
              </div>
            </div>

            {selectedDevice.kind === 'virtual' && (
              <div className="devices__settings-section">
                <h4 className="devices__settings-title">Virtual Device API Key &amp; MQTT</h4>
                <p className="devices__settings-desc">
                  Active key prefix: <code>{selectedDevice.apiKeyPrefix ?? 'ayphr_vk_…'}</code>. Rotate to revoke the old key and generate a new one (shown once).
                </p>

                <div className="devices__actions">
                  <Button
                    variant="secondary"
                    isLoading={isRotatingKey}
                    onClick={() => {
                      void (async () => {
                        setIsRotatingKey(true);
                        setError(null);
                        try {
                          const res = await api.devices.rotateVirtualKey(selectedDevice.serial);
                          setRotatedKey(res);
                          queryClient.setQueryData<DeviceSummary[]>(queryKeys.devicesMine(), (current = []) =>
                            current.map((d) => (d.serial === selectedDevice.serial ? { ...d, apiKeyPrefix: res.apiKeyPrefix } : d)),
                          );
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Failed to rotate API key');
                        } finally {
                          setIsRotatingKey(false);
                        }
                      })();
                    }}
                  >
                    <IconKey aria-hidden="true" size={16} strokeWidth={1.75} />
                    Rotate API key
                  </Button>
                </div>

                {rotatedKey && (() => {
                  const snips = buildSnippets(
                    selectedDevice.serial,
                    rotatedKey.apiKey,
                    rotatedKey.mqtt,
                    selectedDevice.customMetrics ?? [],
                  );
                  return (
                    <div className="devices__field">
                      <span className="devices__field-label">New API key (copy now — shown once)</span>
                      <Input
                        value={rotatedKey.apiKey}
                        readOnly
                        aria-label="New API key"
                        className="virtual-device-modal__key-input"
                      />
                      <pre className="virtual-device-modal__snippet">{snips.curl}</pre>
                    </div>
                  );
                })()}

                <div className="devices__field">
                  <div className="virtual-device-modal__metrics-header">
                    <span className="devices__field-label">Custom Metrics</span>
                    <Button
                      variant="secondary"
                      onClick={() => setSettingsCustomMetrics((prev) => [...prev, { key: '', label: '', unit: '' }])}
                    >
                      <IconPlus aria-hidden="true" size={14} strokeWidth={2} />
                      Add metric
                    </Button>
                  </div>
                  {settingsCustomMetrics.map((row, idx) => (
                    <div key={idx} className="virtual-device-modal__metric-row">
                      <Input
                        value={row.key}
                        onChange={(e) => setSettingsCustomMetrics((prev) => prev.map((m, i) => (i === idx ? { ...m, key: e.target.value } : m)))}
                        placeholder="key"
                        aria-label="Custom metric key"
                      />
                      <Input
                        value={row.label ?? ''}
                        onChange={(e) => setSettingsCustomMetrics((prev) => prev.map((m, i) => (i === idx ? { ...m, label: e.target.value } : m)))}
                        placeholder="Label"
                        aria-label="Custom metric label"
                      />
                      <Input
                        value={row.unit ?? ''}
                        onChange={(e) => setSettingsCustomMetrics((prev) => prev.map((m, i) => (i === idx ? { ...m, unit: e.target.value } : m)))}
                        placeholder="Unit"
                        aria-label="Custom metric unit"
                      />
                      <Button
                        variant="secondary"
                        onClick={() => setSettingsCustomMetrics((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Remove metric"
                      >
                        <IconTrash aria-hidden="true" size={14} strokeWidth={1.75} />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="devices__danger-zone">
              <h4 className="devices__danger-title">Danger Zone</h4>
              <p className="devices__danger-desc">
                Unlinking removes this device from your account. The device will stop sending
                telemetry to your dashboard until it is re-linked with a new pairing code.
              </p>

              <Button variant="danger" onClick={() => setIsUnlinkOpen(true)}>
                <IconTrash aria-hidden="true" size={16} strokeWidth={1.75} />
                Unlink device
              </Button>
            </div>

            <ConfirmDialog
              isOpen={isUnlinkOpen}
              title="Unlink Device"
              confirmText={isUnlinking ? 'Unlinking...' : 'Unlink Device'}
              cancelText="Cancel"
              isDangerous
              confirmDisabled={isUnlinking}
              onConfirm={() => void handleUnlink()}
              onCancel={() => setIsUnlinkOpen(false)}
            >
              <p>
                Are you sure you want to unlink &quot;{deviceLabel(selectedDevice)}&quot; (serial #{selectedDevice.serial})?
                All telemetry data recorded for this device will be cleared from your account.
              </p>
            </ConfirmDialog>
          </div>
        )}
      </div>

      <DeviceExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        serial={selectedDevice.serial}
        deviceName={deviceLabel(selectedDevice)}
      />

      {selectedDevice && (
        <DataFillModal
          isOpen={isDataFillOpen}
          onClose={() => setIsDataFillOpen(false)}
          serial={selectedDevice.serial}
          deviceName={deviceLabel(selectedDevice)}
          maxPoints={planFeatures?.dataFillMaxPoints ?? 1000}
          onFilled={() => {
            void (async () => {
              try {
                const res = await api.devices.getDataPoints(selectedDevice.serial, { period });
                setDataPoints(res.dataPoints);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Data fill completed, but failed to refresh chart.');
              }
            })();
          }}
        />
      )}
    </div>
  );
};

export default DevicesPanel;
