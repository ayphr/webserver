import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { IconAlertTriangle } from '@tabler/icons-react';
import {
  createDefaultOverviewLayout,
  parseOverviewLayout,
  type CreditBalance,
  type DeviceSummary,
  type OverviewLayout,
  type PublicUser,
} from '@common';
import { api } from '../../lib/api';
import { formatDeviceRelativeTime, isDeviceOnline } from '../../lib/deviceActivity';
import { toDate } from '../../lib/date';
import { Button } from '../common';
import { useDeviceUploadActivity, useDevicesMine } from '../../lib/query/hooks/useDevices';
import { useLocationsMine } from '../../lib/query/hooks/useLocations';
import {
  OverviewIdentity,
  OverviewWidget,
  type OverviewWidgetData,
} from './OverviewWidgets';
import { buildUploadActivity, lastReadingLabel, latestDeviceReading } from './overviewUtils';
import './OverviewPanel.css';

type Props = {
  user: PublicUser;
  credits: CreditBalance | null;
  layout?: OverviewLayout;
  onNavigate: (tab: string) => void;
  onDeviceNavigate: (serial: number) => void;
};

function deviceLabel(device: DeviceSummary): string {
  return device.name?.trim() || `Device ${device.serial}`;
}

function safeLayout(layout?: OverviewLayout): OverviewLayout {
  try {
    return parseOverviewLayout(layout ?? createDefaultOverviewLayout());
  } catch {
    return createDefaultOverviewLayout();
  }
}

export const OverviewPanel = ({ user, credits, layout, onNavigate, onDeviceNavigate }: Props) => {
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
  const locationsLoading = !locationsQuery.data && locationsQuery.isPending;
  const devicesError = devicesQuery.error instanceof Error
    ? devicesQuery.error.message
    : devicesQuery.error
      ? 'Failed to load devices.'
      : null;
  const [inviteError, setInviteError] = useState<string | null>(null);
  const onlineCount = useMemo(() => devices.filter(isDeviceOnline).length, [devices]);
  const recentDevices = useMemo(
    () =>
      [...devices]
        .sort((a, b) => {
          const aTime = toDate(a.lastUploadAt ?? a.registeredAt).getTime();
          const bTime = toDate(b.lastUploadAt ?? b.registeredAt).getTime();
          return bTime - aTime;
        })
        .slice(0, 4),
    [devices],
  );
  const uploadActivity = useMemo(
    () => buildUploadActivity(uploadActivityQuery.data?.days),
    [uploadActivityQuery.data],
  );
  const latestReading = useMemo(() => latestDeviceReading(devices), [devices]);
  const offlineDevices = useMemo(() => devices.filter((device) => !isDeviceOnline(device)), [devices]);
  const currentLayout = useMemo(() => safeLayout(layout), [layout]);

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
      setInviteError(error instanceof Error ? error.message : 'Failed to accept invite.');
    }
  };

  const retryDevices = () => {
    void devicesQuery.refetch();
    void locationsQuery.refetch();
  };

  const widgetData: OverviewWidgetData = {
    user,
    credits,
    devices,
    locations,
    pendingInvites,
    uploadActivity,
    uploadActivityLoading: uploadActivityQuery.isPending,
    uploadActivityError: Boolean(uploadActivityQuery.error),
    devicesLoading,
    devicesError,
    locationsLoading,
    onlineCount,
    recentDevices,
    inviteError,
    inviteLoadError: invitesQuery.isError,
    inviteLoading: invitesQuery.isFetching,
    onNavigate,
    onDeviceNavigate,
    onAcceptInvite: (token) => void handleAcceptInvite(token),
    onRetryDevices: retryDevices,
    onRetryInvites: () => void invitesQuery.refetch(),
  };

  return (
    <div className="overview">
      <header className="overview__header">
        <div>
          <OverviewIdentity user={user} />
          <p className="overview__status" aria-live="polite">
            {devicesLoading
              ? 'Loading your fleet status…'
              : devicesError
                ? 'Fleet status unavailable. Open Devices to retry.'
                : devices.length === 0
                  ? 'No devices yet. Connect one to start collecting data.'
                  : `${onlineCount} of ${devices.length} ${devices.length === 1 ? 'device' : 'devices'} reporting. ${lastReadingLabel(latestReading)}`}
          </p>
        </div>
        <Button variant="primary" className="overview__header-action" onClick={() => onNavigate('devices')}>
          Connect device
        </Button>
      </header>

      {offlineDevices.length > 0 && (
        <div className="overview__attention" role="status">
          <IconAlertTriangle size={18} strokeWidth={1.75} aria-hidden="true" />
          <p>
            <strong>{offlineDevices.length} {offlineDevices.length === 1 ? 'device is' : 'devices are'} offline.</strong>
            {' '}
            {deviceLabel(offlineDevices[0])}
            {offlineDevices[0].lastUploadAt
              ? ` last reported ${formatDeviceRelativeTime(offlineDevices[0].lastUploadAt).toLowerCase()}.`
              : ' has not reported yet.'}
          </p>
          <button type="button" className="overview__text-button" onClick={() => onNavigate('devices')}>
            View devices
          </button>
        </div>
      )}

      <section className="overview__grid" aria-label="Overview components">
        {currentLayout.components.map((component) => (
          <OverviewWidget key={component.id} component={component} data={widgetData} />
        ))}
      </section>
    </div>
  );
};

export default OverviewPanel;
