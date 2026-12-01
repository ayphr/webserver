import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconCoin,
  IconCreditCard,
  IconMapPin,
} from '@tabler/icons-react';
import { PLAN_NAMES, getPlanFeaturesForUser, type CreditBalance, type DeviceSummary, type DeviceUploadActivityDay, type PublicUser } from '@common';
import { api } from '../../lib/api';
import { formatCredits } from '../../lib/credits';
import { toDate } from '../../lib/date';
import { formatDeviceRelativeTime, isDeviceOnline } from '../../lib/deviceActivity';
import { Avatar, Button } from '../common';
import { useDeviceUploadActivity, useDevicesMine } from '../../lib/query/hooks/useDevices';
import { useLocationsMine } from '../../lib/query/hooks/useLocations';
import './OverviewPanel.css';

function deviceLabel(device: DeviceSummary): string {
  return device.name?.trim() || `Device ${device.serial}`;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatLastReading(value?: Date): string {
  if (!value) return 'No readings yet.';
  const relative = formatDeviceRelativeTime(value);
  return `Last reading ${relative === 'Just now' ? 'just now' : relative}.`;
}

function formatShortDate(value: Date): string {
  return toDate(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

type UploadDay = {
  key: string;
  label: string;
  count: number;
};

function localDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Merges server day buckets into the last seven local days, keeping empty days visible. */
function buildUploadActivity(activity: DeviceUploadActivityDay[] | undefined): UploadDay[] {
  const counts = new Map((activity ?? []).map((day) => [day.date, day.count]));
  const today = new Date();

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (6 - index));
    return {
      key: localDateKey(date),
      label: date.toLocaleDateString(undefined, { weekday: 'short' }),
      count: counts.get(localDateKey(date)) ?? 0,
    };
  });
}

type Props = {
  user: PublicUser;
  credits: CreditBalance | null;
  onNavigate: (tab: string) => void;
  onDeviceNavigate: (serial: number) => void;
};

export const OverviewPanel = ({ user, credits, onNavigate, onDeviceNavigate }: Props) => {
  const queryClient = useQueryClient();
  const devicesQuery = useDevicesMine();
  const uploadActivityQuery = useDeviceUploadActivity(7);
  const locationsQuery = useLocationsMine();
  const invitesQuery = useQuery({
    queryKey: ['teams', 'pendingInvites'],
    queryFn: () => api.teams.pendingInvites(),
  });
  const devicesData = devicesQuery.data;
  const locationsData = locationsQuery.data;
  const invitesData = invitesQuery.data;
  const devices = useMemo(() => devicesData ?? [], [devicesData]);
  const locations = useMemo(() => locationsData ?? [], [locationsData]);
  const pendingInvites = useMemo(() => invitesData ?? [], [invitesData]);
  const isLoading = (!devicesQuery.data && devicesQuery.isPending) || (!locationsQuery.data && locationsQuery.isPending);
  const error = devicesQuery.error instanceof Error ? devicesQuery.error.message : devicesQuery.error ? 'Failed to load devices' : null;
  const [inviteError, setInviteError] = useState<string | null>(null);

  const onlineCount = useMemo(() => devices.filter(isDeviceOnline).length, [devices]);
  const offlineDevices = useMemo(() => devices.filter((device) => !isDeviceOnline(device)), [devices]);

  const lastReadingAt = useMemo(() => {
    let latest: Date | undefined;
    for (const device of devices) {
      const candidate = device.latestDataPoint?.timestamp ?? device.lastUploadAt;
      if (!candidate) continue;
      const date = toDate(candidate);
      if (!latest || date.getTime() > latest.getTime()) {
        latest = date;
      }
    }
    return latest;
  }, [devices]);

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
  const uploadPeak = Math.max(1, ...uploadActivity.map((day) => day.count));

  const planTier = credits?.plan ?? user.subscription?.tier ?? 'free';
  const planName = PLAN_NAMES[planTier];
  const planFeatures = getPlanFeaturesForUser(user);
  const isTeamMember = Boolean(user.teamId);

  const fleetStatus = isLoading
    ? 'Loading fleet status…'
    : error
      ? 'Fleet status unavailable. Open Devices to retry.'
      : devices.length === 0
        ? 'No devices yet. Connect one to start collecting data.'
        : `${onlineCount} of ${devices.length} ${devices.length === 1 ? 'device' : 'devices'} reporting. ${formatLastReading(lastReadingAt)}`;

  const handleAcceptInvite = async (token: string) => {
    setInviteError(null);
    try {
      await api.teams.acceptInvite(token);
      queryClient.setQueryData<Array<{ token: string }>>(['teams', 'pendingInvites'], (prev) => (prev ?? []).filter((i) => i.token !== token));
      void queryClient.invalidateQueries({ queryKey: ['teams'] });
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Failed to accept invite');
    }
  };

  const planDetail = isTeamMember
    ? 'Manage team plan.'
    : planFeatures.alertsAndWebhooks
      ? 'Manage your plan.'
      : 'Upgrade for alerts.';

  return (
    <div className="overview">
      <header className="overview__header">
        <div className="overview__identity">
          <Avatar username={user.username} avatarUrl={user.avatarUrl} size={48} />
          <div className="overview__identity-text">
            <p className="overview__eyebrow">Fleet health, credits, and recent readings.</p>
            <h1 className="overview__title">{getGreeting()}, {user.username}</h1>
            <p className="overview__status" aria-live="polite">{fleetStatus}</p>
          </div>
        </div>
        <Button variant="primary" className="overview__header-action" onClick={() => onNavigate('devices')}>
          Connect device
        </Button>
      </header>

      {(offlineDevices.length > 0 || pendingInvites.length > 0 || invitesQuery.isError) && (
        <div className="overview__attention" role="status">
          {offlineDevices.length > 0 && (
            <div className="overview__attention-row">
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
                View all devices
              </button>
            </div>
          )}
          {invitesQuery.isError && (
            <div className="overview__attention-row">
              <p className="overview__error" role="alert">Could not load team invitations.</p>
              <Button
                variant="secondary"
                onClick={() => void invitesQuery.refetch()}
                isLoading={invitesQuery.isFetching}
                disabled={invitesQuery.isFetching}
              >
                Retry
              </Button>
            </div>
          )}
          {pendingInvites.length > 0 && (
            <div className="overview__attention-row">
              <IconArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
              <div className="overview__invites">
                {inviteError && (
                  <p className="overview__error" role="alert">{inviteError}</p>
                )}
                {pendingInvites.map((invite) => (
                  <div key={invite.id} className="overview__invite">
                    <span>
                      {invite.invitedByUsername} invited you to {invite.teamName ?? 'a team'}.
                    </span>
                    <Button variant="secondary" onClick={() => handleAcceptInvite(invite.token)}>
                      Accept invite
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="overview__grid">
        <section className="overview__fleet" aria-labelledby="overview-fleet-title">
          <div className="overview__fleet-header">
            <div>
              <h3 id="overview-fleet-title">Fleet</h3>
              <p>Reporting status and recent readings.</p>
            </div>
            {devices.length > 0 && (
              <span className="overview__fleet-chip">{onlineCount} online</span>
            )}
          </div>

          {isLoading ? (
            <p className="overview__muted">Loading devices…</p>
          ) : error ? (
            <div className="overview__error-state">
              <p className="overview__error" role="alert">{error}</p>
              <Button
                variant="secondary"
                onClick={() => {
                  void devicesQuery.refetch();
                  void locationsQuery.refetch();
                }}
              >
                Retry
              </Button>
            </div>
          ) : devices.length === 0 ? (
            <div className="overview__empty">
              <h4>Connect your first device</h4>
              <p>Register a sensor, then send readings through the upload API.</p>
              <ol>
                <li>Create a device record and copy its upload token.</li>
                <li>Send temperature and humidity readings to the API.</li>
                <li>Watch the device appear here with live data.</li>
              </ol>
              <Button variant="primary" onClick={() => onNavigate('devices')}>
                Connect a device
              </Button>
            </div>
          ) : (
            <>
              <div className="overview__fleet-meter" aria-hidden="true">
                <span
                  className="overview__fleet-meter-online"
                  style={{ width: `${(onlineCount / devices.length) * 100}%` }}
                />
              </div>
              <div className="overview__fleet-legend">
                <span><i className="is-online" aria-hidden="true" />{onlineCount} reporting</span>
                <span><i className="is-offline" aria-hidden="true" />{offlineDevices.length} offline</span>
              </div>

              <div className="overview__activity">
                <div className="overview__activity-header">
                  <span>Uploads per day</span>
                  <span>7 days</span>
                </div>
                {uploadActivityQuery.isPending ? (
                  <p className="overview__activity-note">Loading upload counts…</p>
                ) : uploadActivityQuery.error ? (
                  <p className="overview__activity-note">Upload counts unavailable.</p>
                ) : (
                  <div
                    className="overview__sparkline"
                    role="img"
                    aria-label={`Uploads per day for the last 7 days: ${uploadActivity.map((day) => `${day.label} ${day.count}`).join(', ')}.`}
                  >
                    {uploadActivity.map((day) => (
                      <span key={day.key} className="overview__sparkline-day">
                        <span
                          className="overview__sparkline-bar"
                          style={{ height: `${day.count === 0 ? 0 : Math.max(6, (day.count / uploadPeak) * 100)}%` }}
                        />
                        <span className="overview__sparkline-label" aria-hidden="true">{day.label} · {day.count}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="overview__device-list">
                {recentDevices.map((device) => {
                  const location = locations.find((item) => item.id === device.locationId);
                  const reading = device.latestDataPoint;
                  const online = isDeviceOnline(device);

                  return (
                    <button
                      key={device.serial}
                      type="button"
                      className="overview__device"
                      onClick={() => onDeviceNavigate(device.serial)}
                    >
                      <span className={`overview__device-status ${online ? 'is-online' : 'is-offline'}`} aria-label={online ? 'Online' : 'Offline'} role="img" />
                      <span className="overview__device-main">
                        <span className="overview__device-name">{deviceLabel(device)}</span>
                        <span className="overview__device-meta">
                          {location?.name ?? 'No location'} · {formatDeviceRelativeTime(device.lastUploadAt)}
                        </span>
                      </span>
                      <span className="overview__device-reading">
                        {reading ? `${reading.temperature.toFixed(1)}°C · ${reading.humidity.toFixed(0)}%` : 'No data'}
                      </span>
                      <IconArrowRight size={14} strokeWidth={1.75} className="overview__device-arrow" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>

              <div className="overview__fleet-footer">
                <button type="button" className="overview__text-button" onClick={() => onNavigate('devices')}>
                  View all devices
                </button>
              </div>
            </>
          )}
        </section>

        <aside className="overview__rail" aria-label="Account summary">
          <button type="button" className="overview__rail-card" onClick={() => onNavigate('credits')}>
            <span className="overview__rail-label">
              <IconCoin size={16} strokeWidth={1.75} aria-hidden="true" />
              Credits
            </span>
            <span className="overview__rail-value">
              {credits ? `${formatCredits(credits.available)} left` : 'Unavailable'}
            </span>
            <span className="overview__rail-detail">
              {credits ? `Renews ${formatShortDate(credits.monthlyResetsAt)}.` : 'Open Credits to retry.'}
            </span>
          </button>

          <button
            type="button"
            className="overview__rail-card"
            onClick={() => onNavigate(isTeamMember ? 'team' : 'credits')}
            aria-label={isTeamMember ? 'Manage your team plan' : 'View plans and credits'}
          >
            <span className="overview__rail-label">
              <IconCreditCard size={16} strokeWidth={1.75} aria-hidden="true" />
              Plan
            </span>
            <span className="overview__rail-value">{planName} plan</span>
            <span className="overview__rail-detail">{planDetail}</span>
          </button>

          <button type="button" className="overview__rail-card" onClick={() => onNavigate('locations')}>
            <span className="overview__rail-label">
              <IconMapPin size={16} strokeWidth={1.75} aria-hidden="true" />
              Locations
            </span>
            <span className="overview__rail-value">
              {isLoading ? 'Loading' : `${locations.length} ${locations.length === 1 ? 'location' : 'locations'}`}
            </span>
            <span className="overview__rail-detail">Grouped by place.</span>
          </button>
        </aside>
      </div>
    </div>
  );
};

export default OverviewPanel;
