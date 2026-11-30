import { Sidebar } from '../../components/layout';
import { STORAGE_KEYS, readStorage } from '../../lib/storage';
import './DashboardPage.css';

type DashboardLoadingSkeletonProps = {
  activeTab?: string;
};

const getPanelClassName = (activeTab: string) => {
  if (activeTab === 'users' || activeTab === 'games' || activeTab === 'radio') {
    return 'dashboard-panel--full';
  }

  if (activeTab === 'overview') {
    return 'dashboard-panel--overview';
  }

  if (activeTab === 'locations' || activeTab === 'profile' || activeTab === 'settings' || activeTab === 'account-settings' || activeTab === 'credits') {
    return 'dashboard-panel--wide';
  }

  if (activeTab === 'devices') {
    return 'dashboard-panel--devices';
  }

  return '';
};

export const DashboardContentSkeleton = () => (
  <div className="dashboard-skeleton" aria-hidden="true">
    <div className="dashboard-skeleton__line dashboard-skeleton__line--title" />
    <div className="dashboard-skeleton__line" />
    <div className="dashboard-skeleton__line" />
    <div className="dashboard-skeleton__block" />
  </div>
);

export const DashboardLoadingSkeleton = ({ activeTab = 'overview' }: DashboardLoadingSkeletonProps) => (
  <div
    className={`dashboard-layout`}
  >
    <Sidebar
      activeTab={activeTab}
      onChange={() => undefined}
      username="..."
      pinned={readStorage(STORAGE_KEYS.sidebarPinned, 'local') === '1'}
      credits={null}
    />
    <main className="dashboard-main">
      <section className={`dashboard-panel ${getPanelClassName(activeTab)}${activeTab === 'devices' ? ' dashboard-panel--devices-skeleton' : ''}`} aria-busy="true">
        <header className="dashboard-panel__header">
          <div className="dashboard-skeleton__line dashboard-skeleton__line--header" aria-hidden="true" />
        </header>
        <div className="dashboard-panel__content">
          <DashboardContentSkeleton />
        </div>
      </section>
    </main>
  </div>
);
