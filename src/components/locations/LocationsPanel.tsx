import { useEffect, useId, useMemo, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconBell,
  IconClock,
  IconDatabaseSearch,
  IconDownload,
  IconDroplet,
  IconFlame,
  IconMapPin,
  IconPlus,
  IconSearch,
  IconSnowflake,
  IconSparkles,
  IconTrash,
  IconWifi,
  IconWifiOff,
} from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { DeviceSummary, Location } from '@common';
import { getPlanFeaturesForUser } from '@common';
import { api } from '../../lib/api';
import { formatDeviceRelativeTime, isDeviceOnline as isOnline } from '../../lib/deviceActivity';
import type { DashboardTarget, LocationDetailTab, LocationRouteState } from '../../lib/dashboardRoutes';
import { downloadRows, slugifyFilename } from '../../lib/export';
import {
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  createTabKeyDownHandler,
  Input,
  Modal,
  Pagination,
  Select,
  Tooltip,
  type SelectOption,
} from '../common';
import { useDevicesMine } from '../../lib/query/hooks/useDevices';
import { useTemperatureUnit } from '../../context';
import { Skeleton, SkeletonRows } from '../common/Skeleton';
import { useLocationsMine } from '../../lib/query/hooks/useLocations';
import { queryKeys } from '../../lib/query';
import { LocationHistoryChart } from './LocationHistoryChart';
import '../common/Tabs.css';
import '../devices/DevicesPanel.css';
import './LocationsPanel.css';

const PAGE_SIZE = 5;
const LOCATION_TABS: readonly LocationDetailTab[] = ['overview', 'devices', 'settings'];
const STALE_THRESHOLD_MS = 60 * 60 * 1000;
const TEMP_OUTLIER_DELTA_C = 3;
const HUMIDITY_OUTLIER_DELTA = 15;
const ASSISTANT_DRAFT_KEY = 'ayphr.assistant.drafts.v1';
const ASSISTANT_NEW_CHAT_KEY = '__new_chat__';

type LocationStats = {
  deviceCount: number;
  onlineCount: number;
  staleCount: number;
  anomalyCount: number;
  lastSeen: string | null;
  lastActive: number;
  avgTemperature: number | null;
  avgHumidity: number | null;
  avgPressure: number | null;
};

const EMPTY_LOCATION_STATS: LocationStats = {
  deviceCount: 0,
  onlineCount: 0,
  staleCount: 0,
  anomalyCount: 0,
  lastSeen: null,
  lastActive: 0,
  avgTemperature: null,
  avgHumidity: null,
  avgPressure: null,
};

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function deviceLabel(device: DeviceSummary): string {
  return device.name?.trim() || `Device ${device.serial}`;
}

function deviceLastActiveMs(device: DeviceSummary): number | null {
  const raw = device.lastUploadAt ?? device.latestDataPoint?.timestamp;
  if (!raw) return null;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function isDeviceStale(device: DeviceSummary, nowMs: number): boolean {
  const lastMs = deviceLastActiveMs(device);
  if (lastMs === null) return true;
  return nowMs - lastMs > STALE_THRESHOLD_MS;
}

function formatSpread(values: number[], formatter: (v: number) => string): string | null {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (Math.abs(max - min) < 0.05) return null;
  return `${formatter(min)} – ${formatter(max)}`;
}

const LOCATION_FILTER_OPTIONS: SelectOption[] = [
  { value: 'all', label: 'All' },
  { value: 'default', label: 'Default' },
  { value: 'custom', label: 'Custom' },
  { value: 'online', label: 'Has online devices' },
  { value: 'attention', label: 'Needs attention' },
  { value: 'empty', label: 'Empty' },
];
type LocationFilter = 'all' | 'default' | 'custom' | 'online' | 'attention' | 'empty';

const LOCATION_SORT_OPTIONS: SelectOption[] = [
  { value: 'name', label: 'Name' },
  { value: 'devices', label: 'Device count' },
  { value: 'online', label: 'Online count' },
  { value: 'recent', label: 'Recently active' },
  { value: 'stalest', label: 'Stalest reading' },
  { value: 'warmest', label: 'Warmest' },
  { value: 'coolest', label: 'Coolest' },
  { value: 'humidity-high', label: 'Highest humidity' },
  { value: 'humidity-low', label: 'Lowest humidity' },
];
type LocationSort =
  | 'name'
  | 'devices'
  | 'online'
  | 'recent'
  | 'stalest'
  | 'warmest'
  | 'coolest'
  | 'humidity-high'
  | 'humidity-low';

type Props = {
  onDeviceNavigate: (serial: number) => void;
  onNavigate: (target: DashboardTarget) => void;
  onQueryLocation?: (serials: number[], locationName: string) => void;
  onCreateAlertForLocation?: (serials: number[], locationName: string) => void;
  locationRoute?: LocationRouteState | null;
  createLocationToken?: number;
};

export const LocationsPanel = ({
  onDeviceNavigate,
  onNavigate,
  onQueryLocation,
  onCreateAlertForLocation,
  locationRoute,
  createLocationToken = 0,
}: Props) => {
  const queryClient = useQueryClient();
  const { unit: tempUnit, convert: convertTemp, format: formatTemp } = useTemperatureUnit();
  const locationsQuery = useLocationsMine();
  const devicesQuery = useDevicesMine();
  const meQuery = useQuery({ queryKey: queryKeys.bootstrap(), queryFn: () => api.users.me() });
  const locationsData = locationsQuery.data;
  const devicesData = devicesQuery.data;
  const locations = useMemo(() => locationsData ?? [], [locationsData]);
  const devices = useMemo(() => devicesData ?? [], [devicesData]);
  const user = meQuery.data?.user ?? null;
  const [locationPage, setLocationPage] = useState(1);
  const [locationDevicePage, setLocationDevicePage] = useState(1);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<LocationFilter>('all');
  const [sort, setSort] = useState<LocationSort>('name');
  const isLoading = (!locationsData && locationsQuery.isPending) || (!devicesData && devicesQuery.isPending);
  const [actionError, setActionError] = useState<string | null>(null);
  const [createName, setCreateName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [settingsName, setSettingsName] = useState('');
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [assignSearch, setAssignSearch] = useState('');
  const [selectedToAssign, setSelectedToAssign] = useState<Set<number>>(() => new Set());
  const [isAssigning, setIsAssigning] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const selectedId = locationRoute?.id ?? null;
  const detailTab: LocationDetailTab = locationRoute?.detailTab ?? 'overview';
  const tabIdPrefix = useId();

  const queryError = locationsQuery.error ?? devicesQuery.error;
  const error = actionError ?? (queryError instanceof Error ? queryError.message : queryError ? 'Failed to load locations' : null);

  // A stale location deep link falls back to the canonical plain locations route.
  useEffect(() => {
    if (!isLoading && locationRoute && !locations.some((location) => location.id === locationRoute.id)) {
      onNavigate({ tab: 'locations' });
    }
  }, [isLoading, locationRoute, locations, onNavigate]);

  const locationNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const loc of locations) map.set(loc.id, loc.name);
    return map;
  }, [locations]);

  const selectedLocation = useMemo(
    () => (locationsQuery.data ?? []).find((location) => location.id === selectedId) ?? null,
    [locationsQuery.data, selectedId],
  );

  const locationDevices = useMemo(
    () => devices.filter((device) => device.locationId === selectedId),
    [devices, selectedId],
  );

  const locationStatsById = useMemo(() => {
    const grouped = new Map<string, DeviceSummary[]>();
    for (const device of devices) {
      if (!device.locationId) continue;
      const list = grouped.get(device.locationId) ?? [];
      list.push(device);
      grouped.set(device.locationId, list);
    }

    const stats = new Map<string, LocationStats>();
    for (const [locId, locDevices] of grouped.entries()) {
      const readings = locDevices
        .map((d) => d.latestDataPoint)
        .filter((p): p is NonNullable<DeviceSummary['latestDataPoint']> => Boolean(p));
      const avgTemp = average(readings.map((p) => p.temperature).filter((v): v is number => v !== null));
      const avgHum = average(readings.map((p) => p.humidity).filter((v): v is number => v !== null));
      const avgPress = average(readings.map((p) => p.airPressure).filter((v): v is number => v !== null));
      let lastActive = 0;
      let onlineCount = 0;
      let staleCount = 0;
      let anomalyCount = 0;

      for (const device of locDevices) {
        if (isOnline(device)) onlineCount += 1;
        if (isDeviceStale(device, nowMs)) staleCount += 1;
        const activeMs = deviceLastActiveMs(device);
        if (activeMs !== null && activeMs > lastActive) lastActive = activeMs;

        const point = device.latestDataPoint;
        if (point && locDevices.length >= 2) {
          const tempOutlier =
            avgTemp !== null && point.temperature !== null && Math.abs(point.temperature - avgTemp) >= TEMP_OUTLIER_DELTA_C;
          const humOutlier =
            avgHum !== null && point.humidity !== null && Math.abs(point.humidity - avgHum) >= HUMIDITY_OUTLIER_DELTA;
          if (tempOutlier || humOutlier) anomalyCount += 1;
        }
      }

      stats.set(locId, {
        deviceCount: locDevices.length,
        onlineCount,
        staleCount,
        anomalyCount,
        lastActive,
        lastSeen: lastActive > 0 ? new Date(lastActive).toISOString() : null,
        avgTemperature: avgTemp,
        avgHumidity: avgHum,
        avgPressure: avgPress,
      });
    }
    return stats;
  }, [devices, nowMs]);

  const extremes = useMemo(() => {
    let warmest: { location: Location; value: number } | null = null;
    let coolest: { location: Location; value: number } | null = null;
    let mostHumid: { location: Location; value: number } | null = null;
    let stalest: { location: Location; lastActive: number } | null = null;

    for (const location of locations) {
      const s = locationStatsById.get(location.id);
      if (!s || s.deviceCount === 0) continue;
      if (s.avgTemperature !== null) {
        if (!warmest || s.avgTemperature > warmest.value) warmest = { location, value: s.avgTemperature };
        if (!coolest || s.avgTemperature < coolest.value) coolest = { location, value: s.avgTemperature };
      }
      if (s.avgHumidity !== null) {
        if (!mostHumid || s.avgHumidity > mostHumid.value) mostHumid = { location, value: s.avgHumidity };
      }
      if (s.lastActive > 0) {
        if (!stalest || s.lastActive < stalest.lastActive) stalest = { location, lastActive: s.lastActive };
      }
    }

    return { warmest, coolest, mostHumid, stalest };
  }, [locationStatsById, locations]);

  const filteredLocations = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    const matching = locations.filter((location) => {
      if (term && !location.name.toLocaleLowerCase().includes(term)) return false;
      const stats = locationStatsById.get(location.id) ?? EMPTY_LOCATION_STATS;
      switch (filter) {
        case 'default': return Boolean(location.isDefault);
        case 'custom': return !location.isDefault;
        case 'online': return stats.onlineCount > 0;
        case 'attention': return stats.staleCount > 0 || stats.anomalyCount > 0;
        case 'empty': return stats.deviceCount === 0;
        default: return true;
      }
    });

    const numDesc = (a: number | null, b: number | null) => {
      if (a === null && b === null) return 0;
      if (a === null) return 1;
      if (b === null) return -1;
      return b - a;
    };
    const numAsc = (a: number | null, b: number | null) => {
      if (a === null && b === null) return 0;
      if (a === null) return 1;
      if (b === null) return -1;
      return a - b;
    };

    return matching.sort((a, b) => {
      const aStats = locationStatsById.get(a.id) ?? EMPTY_LOCATION_STATS;
      const bStats = locationStatsById.get(b.id) ?? EMPTY_LOCATION_STATS;
      switch (sort) {
        case 'devices':
          return bStats.deviceCount - aStats.deviceCount || a.name.localeCompare(b.name);
        case 'online':
          return bStats.onlineCount - aStats.onlineCount || a.name.localeCompare(b.name);
        case 'recent':
          return bStats.lastActive - aStats.lastActive || a.name.localeCompare(b.name);
        case 'stalest':
          return numAsc(aStats.lastActive || null, bStats.lastActive || null) || a.name.localeCompare(b.name);
        case 'warmest':
          return numDesc(aStats.avgTemperature, bStats.avgTemperature) || a.name.localeCompare(b.name);
        case 'coolest':
          return numAsc(aStats.avgTemperature, bStats.avgTemperature) || a.name.localeCompare(b.name);
        case 'humidity-high':
          return numDesc(aStats.avgHumidity, bStats.avgHumidity) || a.name.localeCompare(b.name);
        case 'humidity-low':
          return numAsc(aStats.avgHumidity, bStats.avgHumidity) || a.name.localeCompare(b.name);
        default:
          return a.name.localeCompare(b.name);
      }
    });
  }, [filter, locationStatsById, locations, search, sort]);

  const hasFilters = search.trim().length > 0 || filter !== 'all';
  const locationTotalPages = Math.max(1, Math.ceil(filteredLocations.length / PAGE_SIZE));
  const currentLocationPage = Math.min(locationPage, locationTotalPages);
  const visibleLocations = useMemo(
    () => filteredLocations.slice((currentLocationPage - 1) * PAGE_SIZE, currentLocationPage * PAGE_SIZE),
    [currentLocationPage, filteredLocations],
  );
  const locationDeviceTotalPages = Math.max(1, Math.ceil(locationDevices.length / PAGE_SIZE));
  const currentLocationDevicePage = Math.min(locationDevicePage, locationDeviceTotalPages);
  const visibleLocationDevices = useMemo(
    () => locationDevices.slice(
      (currentLocationDevicePage - 1) * PAGE_SIZE,
      currentLocationDevicePage * PAGE_SIZE,
    ),
    [currentLocationDevicePage, locationDevices],
  );

  const assignableDevices = useMemo(() => {
    const term = assignSearch.trim().toLocaleLowerCase();
    return devices
      .filter((device) => device.locationId !== selectedId)
      .filter((device) => {
        if (!term) return true;
        return deviceLabel(device).toLocaleLowerCase().includes(term) || String(device.serial).includes(term);
      });
  }, [assignSearch, devices, selectedId]);

  const planFeatures = user ? getPlanFeaturesForUser(user) : null;
  const maxLocations = planFeatures?.maxLocations ?? null;
  const atLocationLimit = maxLocations !== null && locations.length >= maxLocations;

  const [isCreateOpen, setIsCreateOpen] = useState(
    createLocationToken > 0 && !atLocationLimit,
  );

  const [prevLocationId, setPrevLocationId] = useState<string | null>(null);
  if (selectedLocation && selectedLocation.id !== prevLocationId) {
    setPrevLocationId(selectedLocation.id);
    setSettingsName(selectedLocation.name);
  }

  const [prevDeviceLocationId, setPrevDeviceLocationId] = useState<string | null>(null);
  if (selectedId !== prevDeviceLocationId) {
    setPrevDeviceLocationId(selectedId);
    setLocationDevicePage(1);
    setIsAssignOpen(false);
    setSelectedToAssign(new Set());
    setAssignSearch('');
  }

  const clearFilters = () => {
    setSearch('');
    setFilter('all');
    setSort('name');
    setLocationPage(1);
  };

  const openLocation = (id: string) => {
    onNavigate({ tab: 'locations', location: { id, detailTab: 'overview' } });
  };

  const selectTab = (tab: LocationDetailTab) => {
    if (!selectedId) return;
    onNavigate({ tab: 'locations', location: { id: selectedId, detailTab: tab } });
  };
  const handleTabsKeyDown = createTabKeyDownHandler<LocationDetailTab>(selectTab);

  const handleLocationCardKeyDown = (event: KeyboardEvent<HTMLDivElement>, id: string) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openLocation(id);
  };

  const handleCreate = async () => {
    const name = createName.trim();
    if (!name) return;
    setIsCreating(true);
    setActionError(null);
    try {
      const created = await api.locations.create(name);
      queryClient.setQueryData(queryKeys.locationsMine(), (current: Location[] | undefined) => [...(current ?? []), created]);
      setCreateName('');
      setIsCreateOpen(false);
      onNavigate({ tab: 'locations', location: { id: created.id, detailTab: 'overview' } });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create location');
    } finally {
      setIsCreating(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!selectedLocation) return;
    const name = settingsName.trim();
    if (!name) return;
    setIsSavingSettings(true);
    setActionError(null);
    try {
      const updated = await api.locations.update(selectedLocation.id, { name });
      queryClient.setQueryData(queryKeys.locationsMine(), (current: Location[] | undefined) =>
        (current ?? []).map((location) => (location.id === updated.id ? updated : location)),
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update location');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedLocation || selectedLocation.isDefault) return;
    setIsDeleting(true);
    setActionError(null);
    try {
      await api.locations.remove(selectedLocation.id);
      queryClient.setQueryData(queryKeys.locationsMine(), (current: Location[] | undefined) =>
        (current ?? []).filter((location) => location.id !== selectedLocation.id),
      );
      setIsDeleteOpen(false);
      onNavigate({ tab: 'locations' });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete location');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleToggleAssign = (serial: number) => {
    setSelectedToAssign((prev) => {
      const next = new Set(prev);
      if (next.has(serial)) next.delete(serial);
      else next.add(serial);
      return next;
    });
  };

  const handleAssignDevices = async () => {
    if (!selectedLocation || selectedToAssign.size === 0) return;
    setIsAssigning(true);
    setActionError(null);
    const serials = Array.from(selectedToAssign);
    try {
      await Promise.all(
        serials.map((serial) => api.devices.update(serial, { locationId: selectedLocation.id })),
      );
      queryClient.setQueryData(queryKeys.devicesMine(), (current: DeviceSummary[] | undefined) =>
        (current ?? []).map((device) =>
          selectedToAssign.has(device.serial) ? { ...device, locationId: selectedLocation.id } : device,
        ),
      );
      await queryClient.invalidateQueries({ queryKey: queryKeys.devicesMine() });
      setIsAssignOpen(false);
      setSelectedToAssign(new Set());
      setAssignSearch('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to assign devices');
    } finally {
      setIsAssigning(false);
    }
  };

  const stats = useMemo(() => {
    const readings = locationDevices
      .map((device) => device.latestDataPoint)
      .filter((point): point is NonNullable<DeviceSummary['latestDataPoint']> => Boolean(point));
    const temps = readings.map((p) => p.temperature).filter((v): v is number => v !== null);
    const hums = readings.map((p) => p.humidity).filter((v): v is number => v !== null);
    const pressures = readings.map((p) => p.airPressure).filter((v): v is number => v !== null);
    const avgTemperature = average(temps);
    const avgHumidity = average(hums);
    const avgPressure = average(pressures);
    const onlineCount = locationDevices.filter(isOnline).length;
    const staleDevices = locationDevices.filter((d) => isDeviceStale(d, nowMs));

    const outliers: Array<{ device: DeviceSummary; reasons: string[] }> = [];
    if (locationDevices.length >= 2) {
      for (const device of locationDevices) {
        const point = device.latestDataPoint;
        if (!point) continue;
        const reasons: string[] = [];
        if (avgTemperature !== null && point.temperature !== null && Math.abs(point.temperature - avgTemperature) >= TEMP_OUTLIER_DELTA_C) {
          const delta = convertTemp(point.temperature) - convertTemp(avgTemperature);
          reasons.push(`${delta > 0 ? '+' : ''}${delta.toFixed(1)}°${tempUnit} vs mean`);
        }
        if (avgHumidity !== null && point.humidity !== null && Math.abs(point.humidity - avgHumidity) >= HUMIDITY_OUTLIER_DELTA) {
          const delta = point.humidity - avgHumidity;
          reasons.push(`${delta > 0 ? '+' : ''}${delta.toFixed(1)}% humidity vs mean`);
        }
        if (reasons.length > 0) outliers.push({ device, reasons });
      }
    }

    return {
      deviceCount: locationDevices.length,
      onlineCount,
      offlineCount: locationDevices.length - onlineCount,
      staleDevices,
      outliers,
      avgTemperature,
      avgHumidity,
      avgPressure,
      tempSpread: formatSpread(temps, (v) => `${convertTemp(v).toFixed(1)}°${tempUnit}`),
      humiditySpread: formatSpread(hums, (v) => `${v.toFixed(1)}%`),
      pressureSpread: formatSpread(pressures, (v) => `${v.toFixed(0)} hPa`),
    };
  }, [convertTemp, locationDevices, nowMs, tempUnit]);

  const handleAskIris = () => {
    if (!selectedLocation) return;
    const summaryParts = [
      `Analyze my "${selectedLocation.name}" location (${stats.deviceCount} devices, ${stats.onlineCount} online, ${stats.staleDevices.length} stale).`,
    ];
    if (stats.avgTemperature !== null) {
      summaryParts.push(`Avg temp: ${formatTemp(stats.avgTemperature, { space: true })}.`);
    }
    if (stats.avgHumidity !== null) {
      summaryParts.push(`Avg humidity: ${stats.avgHumidity.toFixed(1)}%.`);
    }
    if (stats.outliers.length > 0) {
      const names = stats.outliers.map((o) => `${deviceLabel(o.device)} (${o.reasons.join(', ')})`).join('; ');
      summaryParts.push(`Flagged outliers: ${names}.`);
    }
    summaryParts.push('Summarize trends, anomalies, and any devices that need attention.');

    try {
      const raw = window.sessionStorage.getItem(ASSISTANT_DRAFT_KEY);
      const parsed: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
      parsed[ASSISTANT_NEW_CHAT_KEY] = summaryParts.join(' ');
      window.sessionStorage.setItem(ASSISTANT_DRAFT_KEY, JSON.stringify(parsed));
    } catch {
      // Ignore storage failures and still navigate to Iris.
    }
    onNavigate({ tab: 'assistant' });
  };

  const handleExportSummary = () => {
    if (!selectedLocation) return;
    const rows = locationDevices.map((device) => {
      const point = device.latestDataPoint;
      const stale = isDeviceStale(device, nowMs);
      const online = isOnline(device);
      const tempDelta =
        point && point.temperature !== null && stats.avgTemperature !== null
          ? Number((convertTemp(point.temperature) - convertTemp(stats.avgTemperature)).toFixed(2))
          : null;
      const humDelta =
        point && point.humidity !== null && stats.avgHumidity !== null
          ? Number((point.humidity - stats.avgHumidity).toFixed(2))
          : null;
      return {
        location: selectedLocation.name,
        serial: device.serial,
        name: deviceLabel(device),
        status: online ? 'online' : stale ? 'stale' : 'offline',
        lastUploadAt: device.lastUploadAt ? new Date(device.lastUploadAt).toISOString() : '',
        temperature: point && point.temperature !== null ? Number(convertTemp(point.temperature).toFixed(2)) : null,
        temperatureUnit: `°${tempUnit}`,
        temperatureDeltaFromMean: tempDelta,
        humidityPercent: point && point.humidity !== null ? Number(point.humidity.toFixed(2)) : null,
        humidityDeltaFromMean: humDelta,
        airPressureHpa: point && point.airPressure !== null ? Number(point.airPressure.toFixed(1)) : null,
      };
    });
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadRows(
      rows,
      'csv',
      slugifyFilename(`${selectedLocation.name}-summary-${dateStamp}`, 'location-summary'),
    );
  };

  if (isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-busy="true" aria-label="Loading locations">
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <Skeleton width={140} height={18} />
          <Skeleton width={128} height={36} radius={10} />
        </div>
        <SkeletonRows count={4} height={68} />
      </div>
    );
  }

  if (locationRoute === null || !selectedLocation) {
    const hasExtremes = Boolean(
      extremes.warmest || extremes.coolest || extremes.mostHumid || extremes.stalest,
    );

    return (
      <div key="list" className="locations">
        {error && (
          <div className="locations__error" role="alert">
            <IconAlertCircle aria-hidden="true" size={16} strokeWidth={1.75} />
            <span>{error}</span>
          </div>
        )}

        {hasExtremes && (
          <div className="locations__extremes" aria-label="Location comparison extremes">
            {extremes.warmest && (
              <button
                type="button"
                className="locations__extreme-card"
                onClick={() => openLocation(extremes.warmest!.location.id)}
              >
                <span className="locations__extreme-label">
                  <IconFlame aria-hidden="true" size={13} strokeWidth={1.75} />
                  Warmest
                </span>
                <span className="locations__extreme-value">
                  {formatTemp(extremes.warmest.value, { space: true })}
                </span>
                <span className="locations__extreme-name">{extremes.warmest.location.name}</span>
              </button>
            )}
            {extremes.coolest && (
              <button
                type="button"
                className="locations__extreme-card"
                onClick={() => openLocation(extremes.coolest!.location.id)}
              >
                <span className="locations__extreme-label">
                  <IconSnowflake aria-hidden="true" size={13} strokeWidth={1.75} />
                  Coolest
                </span>
                <span className="locations__extreme-value">
                  {formatTemp(extremes.coolest.value, { space: true })}
                </span>
                <span className="locations__extreme-name">{extremes.coolest.location.name}</span>
              </button>
            )}
            {extremes.mostHumid && (
              <button
                type="button"
                className="locations__extreme-card"
                onClick={() => openLocation(extremes.mostHumid!.location.id)}
              >
                <span className="locations__extreme-label">
                  <IconDroplet aria-hidden="true" size={13} strokeWidth={1.75} />
                  Highest humidity
                </span>
                <span className="locations__extreme-value">
                  {extremes.mostHumid.value.toFixed(1)}%
                </span>
                <span className="locations__extreme-name">{extremes.mostHumid.location.name}</span>
              </button>
            )}
            {extremes.stalest && (
              <button
                type="button"
                className="locations__extreme-card"
                onClick={() => openLocation(extremes.stalest!.location.id)}
              >
                <span className="locations__extreme-label">
                  <IconClock aria-hidden="true" size={13} strokeWidth={1.75} />
                  Stalest reading
                </span>
                <span className="locations__extreme-value">
                  {formatDeviceRelativeTime(new Date(extremes.stalest.lastActive))}
                </span>
                <span className="locations__extreme-name">{extremes.stalest.location.name}</span>
              </button>
            )}
          </div>
        )}

        <div className="locations__filters">
          <div className="locations__filter-search">
            <IconSearch aria-hidden="true" size={16} strokeWidth={1.8} />
            <Input
              type="search"
              className="locations__search"
              value={search}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                setSearch(event.target.value);
                setLocationPage(1);
              }}
              placeholder="Search locations…"
              aria-label="Search locations"
            />
          </div>
          <Select
            aria-label="Filter locations"
            value={filter}
            options={LOCATION_FILTER_OPTIONS}
            onChange={(event) => {
              setFilter(event.target.value as LocationFilter);
              setLocationPage(1);
            }}
          />
          <Select
            aria-label="Sort locations"
            value={sort}
            options={LOCATION_SORT_OPTIONS}
            onChange={(event) => {
              setSort(event.target.value as LocationSort);
              setLocationPage(1);
            }}
          />
        </div>

        {filteredLocations.length === 0 ? (
          <div className="locations__empty">
            <p>{hasFilters ? 'No locations match your filters' : 'No locations yet.'}</p>
            {hasFilters && (
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        ) : (
          <div className="locations__list">
            {visibleLocations.map((location) => {
              const cardStats = locationStatsById.get(location.id) ?? EMPTY_LOCATION_STATS;
              const issues = cardStats.staleCount + cardStats.anomalyCount;
              return (
                <Card
                  key={location.id}
                  elevated
                  className="locations__location-card"
                  role="button"
                  tabIndex={0}
                  aria-label={`Open ${location.name}`}
                  onClick={() => openLocation(location.id)}
                  onKeyDown={(event) => handleLocationCardKeyDown(event, location.id)}
                >
                  <div className="locations__location-card__header">
                    <div className="locations__location-card__title-group">
                      <span className="locations__location-card__name">{location.name}</span>
                      <span className="locations__location-card__badge">
                        {location.isDefault ? 'Default' : 'Custom'}
                      </span>
                      {issues > 0 && (
                        <span className="locations__alert-badge" title="Stale or outlier devices">
                          <IconAlertTriangle aria-hidden="true" size={12} strokeWidth={1.75} />
                          {cardStats.staleCount > 0 ? `${cardStats.staleCount} stale` : ''}
                          {cardStats.staleCount > 0 && cardStats.anomalyCount > 0 ? ' · ' : ''}
                          {cardStats.anomalyCount > 0 ? `${cardStats.anomalyCount} outlier` : ''}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="locations__location-card__footer">
                    {cardStats.avgTemperature !== null && (
                      <span className="locations__location-card__stat">
                        {formatTemp(cardStats.avgTemperature, { space: true })}
                      </span>
                    )}
                    {cardStats.avgHumidity !== null && (
                      <span className="locations__location-card__stat">
                        {cardStats.avgHumidity.toFixed(1)}%
                      </span>
                    )}
                    <span className="locations__location-card__stat">
                      <IconMapPin aria-hidden="true" size={13} strokeWidth={1.75} />
                      {cardStats.deviceCount} {cardStats.deviceCount === 1 ? 'device' : 'devices'}
                    </span>
                    <span className={`locations__location-card__stat${cardStats.onlineCount > 0 ? ' is-online' : ''}`}>
                      {cardStats.onlineCount > 0 ? (
                        <IconWifi aria-hidden="true" size={13} strokeWidth={1.75} />
                      ) : (
                        <IconWifiOff aria-hidden="true" size={13} strokeWidth={1.75} />
                      )}
                      {cardStats.onlineCount} online
                    </span>
                    {cardStats.lastSeen && (
                      <span className="locations__location-card__stat">
                        <IconClock aria-hidden="true" size={13} strokeWidth={1.75} />
                        {formatDeviceRelativeTime(cardStats.lastSeen)}
                      </span>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
        <Pagination page={currentLocationPage} totalPages={locationTotalPages} onPageChange={setLocationPage} />

        <Modal
          isOpen={isCreateOpen}
          onClose={() => setIsCreateOpen(false)}
          title="Create location"
          onConfirm={() => void handleCreate()}
          confirmText="Create"
          confirmDisabled={isCreating || !createName.trim()}
        >
          <Input
            value={createName}
            onChange={(event) => setCreateName(event.target.value)}
            placeholder="Location name"
            aria-label="Location name"
            disabled={isCreating}
            fullWidth
          />
        </Modal>
      </div>
    );
  }

  return (
    <div key={selectedLocation.id} className="locations">
      {error && (
        <div className="locations__error" role="alert">
          <IconAlertCircle aria-hidden="true" size={16} strokeWidth={1.75} />
          <span>{error}</span>
        </div>
      )}

      <div className="locations__detail-header">
        <h3 className="locations__title">{selectedLocation.name}</h3>

        <div className="ui-tabs" role="tablist" aria-label="Location sections" onKeyDown={handleTabsKeyDown}>
          {LOCATION_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              data-tab-id={tab}
              aria-selected={detailTab === tab}
              aria-controls={`${tabIdPrefix}-panel`}
              id={`${tabIdPrefix}-tab-${tab}`}
              tabIndex={detailTab === tab ? 0 : -1}
              className={`ui-tab ${detailTab === tab ? 'ui-tab--active' : ''}`}
              onClick={() => selectTab(tab)}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div
        key={detailTab}
        className="ui-tab-panel"
        role="tabpanel"
        id={`${tabIdPrefix}-panel`}
        aria-labelledby={`${tabIdPrefix}-tab-${detailTab}`}
        tabIndex={0}
      >
        {detailTab === 'overview' && (
          <div className="locations__overview">
            <div className="locations__quick-actions">
              <Button variant="secondary" onClick={handleAskIris}>
                <IconSparkles aria-hidden="true" size={15} strokeWidth={1.75} />
                Ask Iris
              </Button>
              {onQueryLocation && (
                <Button
                  variant="secondary"
                  disabled={locationDevices.length === 0}
                  onClick={() =>
                    onQueryLocation(
                      locationDevices.map((d) => d.serial),
                      selectedLocation.name,
                    )
                  }
                >
                  <IconDatabaseSearch aria-hidden="true" size={15} strokeWidth={1.75} />
                  Query
                </Button>
              )}
              {onCreateAlertForLocation && (
                <Button
                  variant="secondary"
                  disabled={locationDevices.length === 0}
                  onClick={() =>
                    onCreateAlertForLocation(
                      locationDevices.map((d) => d.serial),
                      selectedLocation.name,
                    )
                  }
                >
                  <IconBell aria-hidden="true" size={15} strokeWidth={1.75} />
                  Create alert
                </Button>
              )}
              <Button
                variant="secondary"
                disabled={locationDevices.length === 0}
                onClick={handleExportSummary}
              >
                <IconDownload aria-hidden="true" size={15} strokeWidth={1.75} />
                Export CSV
              </Button>
            </div>

            <div className="locations__stat-grid">
              <button
                type="button"
                className="locations__stat locations__stat--interactive"
                onClick={() => selectTab('devices')}
              >
                <span className="locations__stat-label">Devices</span>
                <span className="locations__stat-value">{stats.deviceCount}</span>
              </button>
              <button
                type="button"
                className="locations__stat locations__stat--interactive"
                onClick={() => selectTab('devices')}
              >
                <span className="locations__stat-label">Online</span>
                <span className="locations__stat-value">{stats.onlineCount}</span>
              </button>
              <button
                type="button"
                className="locations__stat locations__stat--interactive"
                onClick={() => selectTab('devices')}
              >
                <span className="locations__stat-label">Stale (1h+)</span>
                <span className={`locations__stat-value${stats.staleDevices.length > 0 ? ' is-warning' : ''}`}>
                  {stats.staleDevices.length}
                </span>
              </button>
              <div className="locations__stat">
                <span className="locations__stat-label">Avg temp</span>
                <span className="locations__stat-value">
                  {stats.avgTemperature === null ? '—' : formatTemp(stats.avgTemperature, { space: true })}
                </span>
                {stats.tempSpread && <span className="locations__stat-sub">{stats.tempSpread}</span>}
              </div>
              <div className="locations__stat">
                <span className="locations__stat-label">Avg humidity</span>
                <span className="locations__stat-value">
                  {stats.avgHumidity === null ? '—' : `${stats.avgHumidity.toFixed(1)} %`}
                </span>
                {stats.humiditySpread && <span className="locations__stat-sub">{stats.humiditySpread}</span>}
              </div>
              <div className="locations__stat">
                <span className="locations__stat-label">Avg pressure</span>
                <span className="locations__stat-value">
                  {stats.avgPressure === null ? '—' : `${stats.avgPressure.toFixed(0)} hPa`}
                </span>
                {stats.pressureSpread && <span className="locations__stat-sub">{stats.pressureSpread}</span>}
              </div>
            </div>

            {(stats.staleDevices.length > 0 || stats.outliers.length > 0) && (
              <div className="locations__rollups" role="region" aria-label="Health and anomaly rollups">
                <div className="locations__rollups-header">
                  <IconAlertTriangle aria-hidden="true" size={16} strokeWidth={1.75} />
                  <span>Needs attention</span>
                </div>
                <ul className="locations__rollups-list">
                  {stats.outliers.map(({ device, reasons }) => (
                    <li key={`outlier-${device.serial}`}>
                      <button
                        type="button"
                        className="locations__rollup-item"
                        onClick={() => onDeviceNavigate(device.serial)}
                      >
                        <span className="locations__rollup-name">{deviceLabel(device)}</span>
                        <span className="locations__rollup-detail">{reasons.join(' · ')}</span>
                      </button>
                    </li>
                  ))}
                  {stats.staleDevices.map((device) => (
                    <li key={`stale-${device.serial}`}>
                      <button
                        type="button"
                        className="locations__rollup-item"
                        onClick={() => onDeviceNavigate(device.serial)}
                      >
                        <span className="locations__rollup-name">{deviceLabel(device)}</span>
                        <span className="locations__rollup-detail">
                          Last reading {formatDeviceRelativeTime(device.lastUploadAt)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <LocationHistoryChart
              locationId={selectedLocation.id}
              locationName={selectedLocation.name}
              devices={locationDevices}
            />
          </div>
        )}

        {detailTab === 'devices' && (
          <div className="locations__devices">
            <div className="locations__devices-toolbar">
              <span className="locations__notice">
                {locationDevices.length} {locationDevices.length === 1 ? 'device' : 'devices'} in {selectedLocation.name}
              </span>
              <Button
                variant="secondary"
                onClick={() => {
                  setSelectedToAssign(new Set());
                  setAssignSearch('');
                  setIsAssignOpen(true);
                }}
              >
                <IconPlus aria-hidden="true" size={15} strokeWidth={1.75} />
                Add / move devices
              </Button>
            </div>

            {locationDevices.length === 0 ? (
              <p className="locations__notice">No devices in this location yet.</p>
            ) : (
              <ul className="locations__device-list">
                {visibleLocationDevices.map((device) => {
                  const online = isOnline(device);
                  const stale = isDeviceStale(device, nowMs);
                  const point = device.latestDataPoint;
                  const tempDelta =
                    point && point.temperature !== null && stats.avgTemperature !== null && locationDevices.length >= 2
                      ? convertTemp(point.temperature) - convertTemp(stats.avgTemperature)
                      : null;
                  return (
                    <li key={device.serial}>
                      <button
                        type="button"
                        className="locations__device-item"
                        onClick={() => onDeviceNavigate(device.serial)}
                      >
                        <div className="locations__device-item-main">
                          <div>
                            <span className="locations__device-name">{deviceLabel(device)}</span>
                            <span className="locations__device-serial">#{device.serial}</span>
                          </div>
                          {point && (point.temperature !== null || point.humidity !== null) && (
                            <span className="locations__device-reading">
                              {[
                                point.temperature !== null ? formatTemp(point.temperature, { space: true }) : null,
                                point.humidity !== null ? `${point.humidity.toFixed(1)}%` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                              {tempDelta !== null && Math.abs(tempDelta) >= TEMP_OUTLIER_DELTA_C && (
                                <span className="locations__alert-badge">
                                  {tempDelta > 0 ? '+' : ''}
                                  {tempDelta.toFixed(1)}°{tempUnit}
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                        <div className="locations__device-item-meta">
                          {stale && (
                            <span className="locations__alert-badge">
                              Stale ({formatDeviceRelativeTime(device.lastUploadAt)})
                            </span>
                          )}
                          <Tooltip content={online ? 'Online' : 'Offline'}>
                            <span
                              className={`locations__device-status ${online ? 'is-online' : 'is-offline'}`}
                              aria-label={online ? 'Online' : 'Offline'}
                            >
                              {online ? (
                                <IconWifi aria-hidden="true" size={18} strokeWidth={1.75} />
                              ) : (
                                <IconWifiOff aria-hidden="true" size={18} strokeWidth={1.75} />
                              )}
                            </span>
                          </Tooltip>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <Pagination
              page={currentLocationDevicePage}
              totalPages={locationDeviceTotalPages}
              onPageChange={setLocationDevicePage}
            />

            <Modal
              isOpen={isAssignOpen}
              onClose={() => setIsAssignOpen(false)}
              title={`Add or move devices to ${selectedLocation.name}`}
              onConfirm={() => void handleAssignDevices()}
              confirmText={
                isAssigning
                  ? 'Assigning…'
                  : selectedToAssign.size > 0
                    ? `Assign ${selectedToAssign.size}`
                    : 'Assign'
              }
              confirmDisabled={isAssigning || selectedToAssign.size === 0}
            >
              <div className="locations__assign-modal">
                <div className="locations__filter-search">
                  <IconSearch aria-hidden="true" size={16} strokeWidth={1.8} />
                  <Input
                    type="search"
                    value={assignSearch}
                    onChange={(event) => setAssignSearch(event.target.value)}
                    placeholder="Filter devices…"
                    aria-label="Filter devices to assign"
                    fullWidth
                  />
                </div>
                {assignableDevices.length === 0 ? (
                  <p className="locations__notice">
                    {devices.length === locationDevices.length
                      ? 'All of your devices are already in this location.'
                      : 'No devices match your search.'}
                  </p>
                ) : (
                  <ul className="locations__assign-list">
                    {assignableDevices.map((device) => {
                      const currentLocName = device.locationId
                        ? locationNameById.get(device.locationId)
                        : undefined;
                      const checked = selectedToAssign.has(device.serial);
                      return (
                        <li key={device.serial}>
                          <label className={`locations__assign-item${checked ? ' is-selected' : ''}`}>
                            <Checkbox
                              checked={checked}
                              onChange={() => handleToggleAssign(device.serial)}
                              aria-label={`Select ${deviceLabel(device)}`}
                            />
                            <div className="locations__assign-item-text">
                              <span className="locations__device-name">{deviceLabel(device)}</span>
                              <span className="locations__device-serial">
                                #{device.serial}
                                {currentLocName ? ` · Currently in ${currentLocName}` : ''}
                              </span>
                            </div>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </Modal>
          </div>
        )}

        {detailTab === 'settings' && (
          <div className="locations__settings">
            <label className="locations__field">
              <span>Name</span>
              <Input
                value={settingsName}
                onChange={(event) => setSettingsName(event.target.value)}
                aria-label="Location name"
              />
            </label>
            <div className="locations__settings-actions">
              <Button variant="primary" onClick={() => void handleSaveSettings()} isLoading={isSavingSettings} disabled={!settingsName.trim()}>
                Save
              </Button>
              {!selectedLocation.isDefault && (
                <Button variant="danger" onClick={() => setIsDeleteOpen(true)}>
                  <IconTrash aria-hidden="true" size={16} strokeWidth={1.75} />
                  Delete location
                </Button>
              )}
            </div>
          </div>
        )}
        <ConfirmDialog
          isOpen={isDeleteOpen}
          title="Delete location"
          confirmText={isDeleting ? 'Deleting…' : 'Delete'}
          cancelText="Cancel"
          isDangerous
          confirmDisabled={isDeleting}
          onConfirm={() => void handleDelete()}
          onCancel={() => setIsDeleteOpen(false)}
        >
          <p>Are you sure you want to delete &quot;{selectedLocation.name}&quot;? This cannot be undone.</p>
        </ConfirmDialog>
      </div>
    </div>
  );
};
