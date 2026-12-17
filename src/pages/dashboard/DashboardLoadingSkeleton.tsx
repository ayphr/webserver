import { Sidebar } from '../../components/layout';
import { Skeleton, SkeletonCards, SkeletonRows } from '../../components/common/Skeleton';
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

export const DashboardOverviewSkeleton = () => (
  <div className="ov-overview" aria-busy="true" aria-label="Loading overview">
    <div className="ov-overview__breadcrumb">
      <Skeleton width={88} height={14} />
    </div>
    <header className="ov-overview__header">
      <Skeleton width={220} height={38} radius={8} />
      <Skeleton width={144} height={36} radius={8} />
    </header>
    <SkeletonCards count={3} height={116} />
    <section className="ov-overview__grid">
      <Skeleton height={360} radius={14} />
      <Skeleton height={360} radius={14} />
    </section>
  </div>
);

export const DashboardContentSkeleton = ({ activeTab }: { activeTab?: string }) => {
  if (activeTab === 'overview') return <DashboardOverviewSkeleton />;
  if (activeTab === 'credits') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-busy="true">
        <SkeletonCards count={3} height={96} />
        <Skeleton height={220} radius={14} />
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-busy="true">
      <SkeletonRows count={activeTab === 'devices' ? 5 : 4} height={56} />
    </div>
  );
};

export const DashboardLoadingSkeleton = ({ activeTab = 'overview' }: DashboardLoadingSkeletonProps) => (
  <div className="dashboard-layout">
    <Sidebar
      activeTab={activeTab}
      onChange={() => undefined}
      username="..."
      pinned
      credits={null}
    />
    <main className="dashboard-main">
      <section className={`dashboard-panel ${getPanelClassName(activeTab)}`} aria-busy="true">
        {activeTab !== 'overview' && (
          <header className="dashboard-panel__header">
            <Skeleton width={160} height={28} radius={6} />
          </header>
        )}
        <div className="dashboard-panel__content">
          <DashboardContentSkeleton activeTab={activeTab} />
        </div>
      </section>
    </main>
  </div>
);
