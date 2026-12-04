import {
  IconArrowRight,
  IconCoin,
  IconCreditCard,
  IconMapPin,
  IconRadio,
  IconUsers,
} from '@tabler/icons-react';
import type { ReactNode } from 'react';
import type {
  CreditBalance,
  DeviceSummary,
  OverviewComponent,
  OverviewComponentType,
  PublicUser,
} from '@common';
import { PLAN_NAMES, getPlanFeaturesForUser } from '@common';
import { formatCredits } from '../../lib/credits';
import { formatDeviceRelativeTime, isDeviceOnline } from '../../lib/deviceActivity';
import { toDate } from '../../lib/date';
import { Button, Avatar } from '../common';

export type OverviewLocation = { id: string; name: string };
export type OverviewInvite = {
  id: string;
  token: string;
  invitedByUsername: string;
  teamName?: string | null;
};
export type OverviewUploadDay = { key: string; label: string; count: number };

export type OverviewWidgetData = {
  user: PublicUser;
  credits: CreditBalance | null;
  devices: DeviceSummary[];
  locations: OverviewLocation[];
  pendingInvites: OverviewInvite[];
  uploadActivity: OverviewUploadDay[];
  uploadActivityLoading: boolean;
  uploadActivityError: boolean;
  devicesLoading: boolean;
  devicesError: string | null;
  locationsLoading: boolean;
  onlineCount: number;
  recentDevices: DeviceSummary[];
  inviteError: string | null;
  inviteLoadError: boolean;
  inviteLoading: boolean;
  onNavigate: (tab: string) => void;
  onDeviceNavigate: (serial: number) => void;
  onAcceptInvite: (token: string) => void;
  onRetryDevices: () => void;
  onRetryInvites: () => void;
};

type WidgetRenderer = (data: OverviewWidgetData) => ReactNode;

const deviceLabel = (device: DeviceSummary) => device.name?.trim() || `Device ${device.serial}`;

const shortDate = (value: Date) =>
  toDate(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

const summary: WidgetRenderer = (data) => {
  const onlineCount = data.devicesLoading ? '…' : String(data.onlineCount);
  const deviceCount = data.devicesLoading ? '…' : String(data.devices.length);
  const locationCount = data.locationsLoading ? '…' : String(data.locations.length);
  const credits = data.credits ? formatCredits(data.credits.available) : '—';

  return (
    <div className="overview__metrics">
      <div className="overview__metric">
        <span className="overview__metric-label">Reporting</span>
        <strong>{onlineCount}</strong>
        <span className="overview__metric-detail">of {deviceCount} devices</span>
      </div>
      <div className="overview__metric">
        <span className="overview__metric-label">Locations</span>
        <strong>{locationCount}</strong>
        <span className="overview__metric-detail">across your fleet</span>
      </div>
      <div className="overview__metric">
        <span className="overview__metric-label">Available credits</span>
        <strong>{credits}</strong>
        <span className="overview__metric-detail">in your account</span>
      </div>
      <div className="overview__metric overview__metric--action">
        <span className="overview__metric-label">Fleet snapshot</span>
        <span className="overview__metric-detail">
          {data.devices.length
            ? `${data.onlineCount} of ${data.devices.length} devices reporting`
            : 'Connect a device to get started'}
        </span>
        <button type="button" className="overview__text-button" onClick={() => data.onNavigate('devices')}>
          Open devices <IconArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

const fleet: WidgetRenderer = (data) => {
  if (data.devicesLoading) return <p className="overview__muted">Loading devices…</p>;
  if (data.devicesError) {
    return (
      <div className="overview__inline-state">
        <p className="overview__error" role="alert">{data.devicesError}</p>
        <Button variant="secondary" onClick={data.onRetryDevices}>Retry</Button>
      </div>
    );
  }
  if (!data.devices.length) {
    return (
      <div className="overview__empty">
        <IconRadio size={24} strokeWidth={1.6} aria-hidden="true" />
        <div>
          <strong>Connect your first device</strong>
          <p>Register a sensor and send readings to start building your fleet view.</p>
        </div>
        <Button variant="primary" onClick={() => data.onNavigate('devices')}>Connect device</Button>
      </div>
    );
  }

  const offline = data.devices.length - data.onlineCount;
  return (
    <div className="overview__fleet-content">
      <div className="overview__fleet-meter" role="img" aria-label={`${data.onlineCount} of ${data.devices.length} devices reporting`}>
        <span style={{ width: `${(data.onlineCount / data.devices.length) * 100}%` }} />
      </div>
      <div className="overview__fleet-legend">
        <span><i className="is-online" aria-hidden="true" />{data.onlineCount} reporting</span>
        <span><i className="is-offline" aria-hidden="true" />{offline} offline</span>
      </div>
      <p className="overview__muted">
        {data.onlineCount === data.devices.length
          ? 'Every device is reporting normally.'
          : `${offline} ${offline === 1 ? 'device needs' : 'devices need'} attention.`}
      </p>
    </div>
  );
};

const activity: WidgetRenderer = (data) => {
  if (data.uploadActivityLoading) return <p className="overview__muted">Loading upload counts…</p>;
  if (data.uploadActivityError) return <p className="overview__muted">Upload counts are unavailable.</p>;
  const peak = Math.max(1, ...data.uploadActivity.map((day) => day.count));
  return (
    <div
      className="overview__activity-chart"
      role="img"
      aria-label={`Uploads per day for the last 7 days: ${data.uploadActivity.map((day) => `${day.label} ${day.count}`).join(', ')}.`}
    >
      {data.uploadActivity.map((day) => (
        <div key={day.key} className="overview__activity-day">
          <span className="overview__activity-count">{day.count}</span>
          <span className="overview__activity-track">
            <span style={{ height: `${day.count ? Math.max(8, (day.count / peak) * 100) : 0}%` }} />
          </span>
          <span className="overview__activity-label">{day.label}</span>
        </div>
      ))}
    </div>
  );
};

const devices: WidgetRenderer = (data) => {
  if (data.devicesLoading) return <p className="overview__muted">Loading recent devices…</p>;
  if (data.devicesError) return <p className="overview__muted">Recent devices are unavailable.</p>;
  if (!data.recentDevices.length) return <p className="overview__muted">Recent device readings will appear here.</p>;

  return (
    <div className="overview__device-list">
      {data.recentDevices.map((device) => {
        const location = data.locations.find((item) => item.id === device.locationId);
        const reading = device.latestDataPoint;
        const online = isDeviceOnline(device);
        return (
          <button
            key={device.serial}
            type="button"
            className="overview__device"
            onClick={() => data.onDeviceNavigate(device.serial)}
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
            <IconArrowRight size={15} strokeWidth={1.7} className="overview__device-arrow" aria-hidden="true" />
          </button>
        );
      })}
      <button type="button" className="overview__text-button overview__all-devices" onClick={() => data.onNavigate('devices')}>
        View all devices <IconArrowRight size={14} aria-hidden="true" />
      </button>
    </div>
  );
};

const credits: WidgetRenderer = (data) => (
  <button type="button" className="overview__summary-card" onClick={() => data.onNavigate('credits')}>
    <span className="overview__summary-icon"><IconCoin size={19} aria-hidden="true" /></span>
    <span className="overview__summary-label">Available credits</span>
    <strong>{data.credits ? formatCredits(data.credits.available) : 'Unavailable'}</strong>
    <span className="overview__summary-detail">
      {data.credits ? `Renews ${shortDate(data.credits.monthlyResetsAt)}.` : 'Open credits to retry.'}
    </span>
  </button>
);

const plan: WidgetRenderer = (data) => {
  const tier = data.credits?.plan ?? data.user.subscription?.tier ?? 'free';
  const features = getPlanFeaturesForUser(data.user);
  const isTeamMember = Boolean(data.user.teamId);
  const detail = isTeamMember ? 'Manage your team plan.' : features.alertsAndWebhooks ? 'Manage your plan.' : 'Upgrade for alerts.';
  return (
    <button
      type="button"
      className="overview__summary-card"
      onClick={() => data.onNavigate(isTeamMember ? 'team' : 'credits')}
    >
      <span className="overview__summary-icon"><IconCreditCard size={19} aria-hidden="true" /></span>
      <span className="overview__summary-label">Plan</span>
      <strong>{PLAN_NAMES[tier]} plan</strong>
      <span className="overview__summary-detail">{detail}</span>
    </button>
  );
};

const locations: WidgetRenderer = (data) => (
  <button type="button" className="overview__summary-card" onClick={() => data.onNavigate('locations')}>
    <span className="overview__summary-icon"><IconMapPin size={19} aria-hidden="true" /></span>
    <span className="overview__summary-label">Locations</span>
    <strong>
      {data.locationsLoading ? 'Loading' : `${data.locations.length} ${data.locations.length === 1 ? 'location' : 'locations'}`}
    </strong>
    <span className="overview__summary-detail">Grouped by place.</span>
  </button>
);

const invites: WidgetRenderer = (data) => {
  if (data.inviteLoadError) {
    return (
      <div className="overview__inline-state">
        <p className="overview__error" role="alert">Could not load team invitations.</p>
        <Button variant="secondary" onClick={data.onRetryInvites} isLoading={data.inviteLoading} disabled={data.inviteLoading}>
          Retry
        </Button>
      </div>
    );
  }
  if (data.inviteError) return <p className="overview__error" role="alert">{data.inviteError}</p>;
  if (!data.pendingInvites.length) return <p className="overview__muted">No pending team invitations.</p>;

  return (
    <div className="overview__invite-list">
      {data.pendingInvites.map((invite) => (
        <div key={invite.id} className="overview__invite">
          <span>{invite.invitedByUsername} invited you to {invite.teamName ?? 'a team'}.</span>
          <Button variant="secondary" onClick={() => data.onAcceptInvite(invite.token)}>Accept invite</Button>
        </div>
      ))}
    </div>
  );
};

const registry: Record<OverviewComponentType, { title: string; icon: ReactNode; render: WidgetRenderer }> = {
  summary: { title: 'Your account', icon: <IconUsers size={17} aria-hidden="true" />, render: summary },
  fleet: { title: 'Fleet health', icon: <IconRadio size={17} aria-hidden="true" />, render: fleet },
  activity: { title: 'Upload activity', icon: <IconArrowRight size={17} aria-hidden="true" />, render: activity },
  devices: { title: 'Recent devices', icon: <IconRadio size={17} aria-hidden="true" />, render: devices },
  credits: { title: 'Credits', icon: <IconCoin size={17} aria-hidden="true" />, render: credits },
  plan: { title: 'Plan', icon: <IconCreditCard size={17} aria-hidden="true" />, render: plan },
  locations: { title: 'Locations', icon: <IconMapPin size={17} aria-hidden="true" />, render: locations },
  invites: { title: 'Team invitations', icon: <IconUsers size={17} aria-hidden="true" />, render: invites },
};

export function OverviewWidget({ component, data }: { component: OverviewComponent; data: OverviewWidgetData }) {
  const definition = registry[component.type];
  return (
    <article
      className={`overview__widget overview__widget--${component.width ?? 'standard'} overview__widget--${component.type}`}
      aria-labelledby={`overview-widget-${component.id}`}
    >
      <header className="overview__widget-header">
        <span className="overview__widget-icon">{definition.icon}</span>
        <h2 id={`overview-widget-${component.id}`}>{component.title ?? definition.title}</h2>
      </header>
      <div className="overview__widget-content">{definition.render(data)}</div>
    </article>
  );
}

export function OverviewIdentity({ user }: { user: PublicUser }) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return (
    <div className="overview__identity">
      <Avatar username={user.username} avatarUrl={user.avatarUrl} size={48} />
      <div className="overview__identity-text">
        <p className="overview__eyebrow">Your connected devices, all in one place</p>
        <h1 className="overview__title">{greeting}, {user.username}</h1>
      </div>
    </div>
  );
}


