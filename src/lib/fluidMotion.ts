import type { DataUpdateScope } from '@common';

const PILL_CONTAINERS = [
  { selector: '.ui-tabs', activeSelector: '.ui-tab--active, .ui-tab.is-active, [aria-selected="true"]' },
  { selector: '.automations-panel__filters', activeSelector: '.automations-panel__filter-pill--active, [aria-pressed="true"]' },
  { selector: '.credits__segmented', activeSelector: '.credits__segmented-btn.is-active, [aria-pressed="true"]' },
  { selector: '.queries-panel__segmented', activeSelector: '.queries-panel__segmented-btn.is-active, [aria-pressed="true"]' },
] as const;

const LIVE_SCOPE_SELECTORS: Record<DataUpdateScope, string> = {
  devices: '.devices__grid, .devices__detail-header, .ov-stat',
  device_data: '.devices__graphs-body, .devices__detail-telemetry',
  device_logs: '.device-logs__list',
  locations: '.locations__overview, .locations__devices',
  credits: '.credits, .ov-stat',
  alerts: '.automations-panel__list, .automations-panel__activity-list',
  integrations: '.automations-panel__list, .integrations',
  automations: '.automations-panel__list, .automations-panel__activity-list',
  queries: '.dashboard-queries',
  session_revoked: '.dashboard-panel',
};

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const pillMap = new WeakMap<HTMLElement, HTMLSpanElement>();
const resizeMap = new WeakMap<HTMLElement, ResizeObserver>();

function positionPill(container: HTMLElement, activeSelector: string, immediate = false) {
  const pill = pillMap.get(container);
  if (!pill) return;
  const active = container.querySelector<HTMLElement>(activeSelector);
  if (!active || active.offsetParent === null) {
    pill.style.opacity = '0';
    return;
  }

  const cRect = container.getBoundingClientRect();
  const aRect = active.getBoundingClientRect();
  const x = aRect.left - cRect.left + container.scrollLeft;
  const y = aRect.top - cRect.top + container.scrollTop;

  if (immediate) {
    const prev = pill.style.transition;
    pill.style.transition = 'none';
    pill.style.width = `${aRect.width}px`;
    pill.style.height = `${aRect.height}px`;
    pill.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    pill.style.opacity = '1';
    void pill.offsetWidth;
    pill.style.transition = prev;
    return;
  }

  pill.style.width = `${aRect.width}px`;
  pill.style.height = `${aRect.height}px`;
  pill.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  pill.style.opacity = '1';
}

function attachPill(container: HTMLElement, activeSelector: string) {
  if (pillMap.has(container)) {
    positionPill(container, activeSelector);
    return;
  }

  const pill = document.createElement('span');
  pill.className = 'ayphr-sliding-pill';
  pill.setAttribute('aria-hidden', 'true');
  container.classList.add('ayphr-has-sliding-pill');
  container.prepend(pill);
  pillMap.set(container, pill);

  // Measure immediately on first mount so the pill never flies in from (0,0).
  positionPill(container, activeSelector, true);

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => positionPill(container, activeSelector));
    ro.observe(container);
    resizeMap.set(container, ro);
  }
}

function syncAllPills() {
  for (const { selector, activeSelector } of PILL_CONTAINERS) {
    document.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      attachPill(el, activeSelector);
    });
  }
}

let initialized = false;

/**
 * Installs lightweight global fluid motion observers:
 * - sliding active indicator pills for every `.ui-tabs` bar and filter pill group
 * - keeps pills aligned across lazy panel mounts, state changes, and resizes
 */
export function initFluidMotion(): () => void {
  if (initialized || typeof document === 'undefined') return () => {};
  initialized = true;

  let rafId = 0;
  const scheduleSync = () => {
    if (rafId) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      syncAllPills();
    });
  };

  syncAllPills();

  const observer = new MutationObserver(scheduleSync);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'aria-selected', 'aria-pressed'],
  });

  window.addEventListener('resize', scheduleSync, { passive: true });

  return () => {
    if (rafId) window.cancelAnimationFrame(rafId);
    observer.disconnect();
    window.removeEventListener('resize', scheduleSync);
    initialized = false;
  };
}

/**
 * Gives visible containers matching a live WebSocket update scope a subtle pulse
 * so real-time changes feel alive rather than snapping silently.
 */
export function flashLiveScope(scope: DataUpdateScope): void {
  if (prefersReducedMotion() || typeof document === 'undefined') return;
  const selector = LIVE_SCOPE_SELECTORS[scope];
  if (!selector) return;

  document.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    el.classList.remove('ayphr-live-updated');
    // Force reflow so rapid consecutive socket events replay smoothly.
    void el.offsetWidth;
    el.classList.add('ayphr-live-updated');
  });
}

/**
 * Runs a state/navigation update inside a native View Transition when supported
 * and motion is not reduced.
 */
export function withViewTransition(update: () => void): void {
  if (prefersReducedMotion() || typeof document === 'undefined') {
    update();
    return;
  }
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => unknown;
  };
  if (typeof doc.startViewTransition === 'function') {
    try {
      doc.startViewTransition(update);
      return;
    } catch {
      // Fall back to direct update if a transition is already running or unsupported.
    }
  }
  update();
}
