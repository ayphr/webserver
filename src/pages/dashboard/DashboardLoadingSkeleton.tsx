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
      <div className="ov-overview__title-group">
        <Skeleton width={220} height={38} radius={8} />
        <div style={{ marginTop: 8 }}>
          <Skeleton width={260} height={14} />
        </div>
      </div>
      <Skeleton width={144} height={36} radius={8} />
    </header>
    <SkeletonCards count={3} height={116} />
    <section className="ov-overview__grid">
      <div className="ov-card sq-border">
        <div className="ov-card__top">
          <div>
            <Skeleton width={104} height={12} />
            <div style={{ marginTop: 8 }}>
              <Skeleton width={148} height={30} radius={6} />
            </div>
          </div>
        </div>
        <Skeleton height={280} radius={12} />
      </div>
      <div className="ov-card sq-border">
        <div className="ov-card__top ov-card__top--compact">
          <div>
            <Skeleton width={64} height={12} />
            <div style={{ marginTop: 6 }}>
              <Skeleton width={96} height={18} />
            </div>
          </div>
          <Skeleton width={40} height={14} />
        </div>
        <SkeletonRows count={5} height={54} />
      </div>
    </section>
  </div>
);

export const DashboardContentSkeleton = ({ activeTab }: { activeTab?: string }) => {
  if (activeTab === 'overview') return <DashboardOverviewSkeleton />;
  if (activeTab === 'devices') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-busy="true">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <Skeleton width={120} height={18} />
          <Skeleton width={136} height={36} radius={10} />
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Skeleton width="60%" height={36} radius={10} />
          <Skeleton width={160} height={36} radius={10} />
        </div>
        <SkeletonRows count={5} height={56} />
      </div>
    );
  }
  if (activeTab === 'settings') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-busy="true">
        <div style={{ display: 'flex', gap: 16 }}>
          <Skeleton width={72} height={28} />
          <Skeleton width={72} height={28} />
          <Skeleton width={88} height={28} />
          <Skeleton width={96} height={28} />
        </div>
        <SkeletonRows count={4} height={68} />
      </div>
    );
  }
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
      <Skeleton width={220} height={20} />
      <SkeletonRows count={4} height={56} />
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
            <div style={{ marginTop: 8 }}>
              <Skeleton width={260} height={14} />
            </div>
          </header>
        )}
        <div className="dashboard-panel__content">
          <DashboardContentSkeleton activeTab={activeTab} />
        </div>
      </section>
    </main>
  </div>
);
