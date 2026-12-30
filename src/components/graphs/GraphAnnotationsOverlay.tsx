import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Chart } from 'chart.js';
import {
  GRAPH_ANNOTATION_LABELS,
  type GraphAnnotation,
  type GraphAnnotationLabel,
  type GraphAnnotationScopeType,
} from '@common';
import {
  IconAlertTriangle,
  IconArrowLeft,
  IconArrowUp,
  IconBell,
  IconEye,
  IconEyeOff,
  IconMessageCircle,
  IconPencil,
  IconPlus,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/query';
import { useDismiss } from '../../hooks/useDismiss';
import { Avatar } from '../common';
import { NotificationMarkdown } from '../notifications/NotificationMarkdown';
import './GraphAnnotations.css';

const CLUSTER_THRESHOLD_PX = 16;

type ChartBounds = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  minX: number;
  maxX: number;
  width: number;
  height: number;
};

type PinCluster = {
  id: string;
  xPx: number;
  items: GraphAnnotation[];
};

type DraftRange = {
  startAt: number;
  endAt: number | null;
  anchorPx: number;
};

type ToolbarProps = {
  visible: boolean;
  onToggleVisible: () => void;
  showComments: boolean;
  onToggleComments: () => void;
  showAlerts: boolean;
  onToggleAlerts: () => void;
  showEvents: boolean;
  onToggleEvents: () => void;
  annotateMode: boolean;
  onToggleAnnotateMode: () => void;
  counts: { comments: number; alerts: number; events: number };
};

export function GraphAnnotationsToolbar({
  visible,
  onToggleVisible,
  showComments,
  onToggleComments,
  showAlerts,
  onToggleAlerts,
  showEvents,
  onToggleEvents,
  annotateMode,
  onToggleAnnotateMode,
  counts,
}: ToolbarProps) {
  const total = counts.comments + counts.alerts + counts.events;
  return (
    <div className="graph-ann__toolbar" role="toolbar" aria-label="Graph annotations">
      {annotateMode && (
        <span className="graph-ann__hint">
          Click to drop a pin, or drag to mark a range · Esc to exit
        </span>
      )}
      <div className="graph-ann__toolbar-group">
        <button
          type="button"
          className={`graph-ann__chip${visible ? ' is-active' : ''}`}
          aria-pressed={visible}
          onClick={onToggleVisible}
          title={visible ? 'Hide annotations' : 'Show annotations'}
        >
          {visible ? <IconEye size={13} strokeWidth={1.75} /> : <IconEyeOff size={13} strokeWidth={1.75} />}
          <span>Annotations</span>
          {total > 0 && <span className="graph-ann__chip-count">{total}</span>}
        </button>

        {visible && (
          <>
            <button
              type="button"
              className={`graph-ann__chip${showComments ? ' is-active' : ''}`}
              aria-pressed={showComments}
              onClick={onToggleComments}
            >
              <span className="graph-ann__dot graph-ann__dot--comment" aria-hidden="true" />
              <span>Comments</span>
              {counts.comments > 0 && <span className="graph-ann__chip-count">{counts.comments}</span>}
            </button>
            <button
              type="button"
              className={`graph-ann__chip${showAlerts ? ' is-active' : ''}`}
              aria-pressed={showAlerts}
              onClick={onToggleAlerts}
            >
              <span className="graph-ann__dot graph-ann__dot--alert" aria-hidden="true" />
              <span>Alerts</span>
              {counts.alerts > 0 && <span className="graph-ann__chip-count">{counts.alerts}</span>}
            </button>
            <button
              type="button"
              className={`graph-ann__chip${showEvents ? ' is-active' : ''}`}
              aria-pressed={showEvents}
              onClick={onToggleEvents}
            >
              <span className="graph-ann__dot graph-ann__dot--event" aria-hidden="true" />
              <span>Events</span>
              {counts.events > 0 && <span className="graph-ann__chip-count">{counts.events}</span>}
            </button>
          </>
        )}

        <button
          type="button"
          className={`graph-ann__chip graph-ann__chip--annotate${annotateMode ? ' is-active' : ''}`}
          aria-pressed={annotateMode}
          onClick={onToggleAnnotateMode}
        >
          <IconPlus size={13} strokeWidth={2} />
          <span>{annotateMode ? 'Annotating…' : 'Annotate'}</span>
        </button>
      </div>
    </div>
  );
}

function formatAnnotationTime(iso: string, endIso?: string | null): string {
  const start = new Date(iso);
  const startStr = start.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  if (!endIso) return startStr;
  const end = new Date(endIso);
  const sameDay =
    start.getFullYear() === end.getFullYear()
    && start.getMonth() === end.getMonth()
    && start.getDate() === end.getDate();
  const endStr = sameDay
    ? end.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : end.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `${startStr} – ${endStr}`;
}

function stripMarkdownPreview(body: string): string {
  return body
    .replace(/[*_`~#>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function readChartBounds(chart: Chart<'line'> | undefined): ChartBounds | null {
  if (!chart?.chartArea || !chart.scales?.x) return null;
  const { left, right, top, bottom } = chart.chartArea;
  const xScale = chart.scales.x;
  const minX = typeof xScale.min === 'number' ? xScale.min : NaN;
  const maxX = typeof xScale.max === 'number' ? xScale.max : NaN;
  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || maxX <= minX) return null;
  return {
    left,
    right,
    top,
    bottom,
    minX,
    maxX,
    width: chart.width,
    height: chart.height,
  };
}

function msToPx(ts: number, b: ChartBounds): number {
  const ratio = (ts - b.minX) / (b.maxX - b.minX);
  return b.left + ratio * (b.right - b.left);
}

function pxToMs(px: number, b: ChartBounds): number {
  const clamped = Math.max(b.left, Math.min(b.right, px));
  const ratio = (clamped - b.left) / Math.max(1, b.right - b.left);
  return b.minX + ratio * (b.maxX - b.minX);
}

function pinColorClass(item: GraphAnnotation): string {
  if (item.kind === 'alert') return 'graph-ann__pin--alert';
  if (item.kind === 'event') return 'graph-ann__pin--event';
  if (item.label === 'maintenance') return 'graph-ann__pin--maintenance';
  if (item.label === 'anomaly') return 'graph-ann__pin--anomaly';
  if (item.label === 'calibration') return 'graph-ann__pin--calibration';
  return '';
}

function hairlineClass(item: GraphAnnotation): string {
  if (item.kind === 'alert') return 'graph-ann__hairline--alert';
  if (item.kind === 'event') return 'graph-ann__hairline--event';
  if (item.label === 'maintenance') return 'graph-ann__hairline--maintenance';
  if (item.label === 'anomaly') return 'graph-ann__hairline--anomaly';
  if (item.label === 'calibration') return 'graph-ann__hairline--calibration';
  return '';
}

function bandClass(item: GraphAnnotation): string {
  if (item.label === 'maintenance') return 'graph-ann__band--maintenance';
  if (item.label === 'anomaly') return 'graph-ann__band--anomaly';
  if (item.label === 'calibration') return 'graph-ann__band--calibration';
  return '';
}

export type GraphAnnotationsFilterState = {
  visible: boolean;
  showComments: boolean;
  showAlerts: boolean;
  showEvents: boolean;
  annotateMode: boolean;
};

type OverlayProps = {
  chartRef: MutableRefObject<Chart<'line'> | undefined>;
  scopeType: GraphAnnotationScopeType;
  scopeId: string;
  metricKey?: string | null;
  fromMs?: number;
  toMs?: number;
  filter: GraphAnnotationsFilterState;
  onExitAnnotateMode: () => void;
  onCountsChange?: (counts: { comments: number; alerts: number; events: number }) => void;
  children: ReactNode;
};

export function GraphAnnotationsOverlay({
  chartRef,
  scopeType,
  scopeId,
  metricKey = null,
  fromMs,
  toMs,
  filter,
  onExitAnnotateMode,
  onCountsChange,
  children,
}: OverlayProps) {
  const queryClient = useQueryClient();
  const stageRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState<ChartBounds | null>(null);
  const [hoveredCluster, setHoveredCluster] = useState<PinCluster | null>(null);
  const [selectedClusterIds, setSelectedClusterIds] = useState<string[] | null>(null);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [popoverAnchorPx, setPopoverAnchorPx] = useState<number>(0);

  // Draft creation state
  const [dragOriginMs, setDragOriginMs] = useState<number | null>(null);
  const [dragCurrentMs, setDragCurrentMs] = useState<number | null>(null);
  const [draft, setDraft] = useState<DraftRange | null>(null);
  const [draftBody, setDraftBody] = useState('');
  const [draftLabel, setDraftLabel] = useState<GraphAnnotationLabel>('note');
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);

  // Reply & edit state
  const [replyBody, setReplyBody] = useState('');
  const [replySaving, setReplySaving] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');
  const [editLabel, setEditLabel] = useState<GraphAnnotationLabel | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteSaving, setDeleteSaving] = useState(false);

  const meQuery = useQuery({ queryKey: queryKeys.bootstrap(), queryFn: () => api.users.me() });
  const currentUser = meQuery.data?.user ?? null;
  const teamQuery = useQuery({
    queryKey: queryKeys.teams('me'),
    queryFn: () => api.teams.me(),
    enabled: Boolean(currentUser),
    staleTime: 60_000,
  });
  const isTeamManager = Boolean(
    currentUser
    && teamQuery.data?.team
    && teamQuery.data.team.managerUuid === currentUser.uuid,
  );

  const queryParams = useMemo(() => {
    const start = fromMs !== undefined && Number.isFinite(fromMs) ? fromMs : Date.now() - 24 * 3600_000;
    const end = toMs !== undefined && Number.isFinite(toMs) ? toMs : Date.now();
    return {
      scopeType,
      scopeId,
      metricKey: metricKey ?? null,
      from: new Date(start - 60_000).toISOString(),
      to: new Date(end + 60_000).toISOString(),
      includeEvents: true,
    };
  }, [scopeType, scopeId, metricKey, fromMs, toMs]);

  const annotationsQuery = useQuery({
    queryKey: queryKeys.graphAnnotations(queryParams),
    queryFn: () => api.annotations.list(queryParams),
    enabled: Boolean(scopeId) && fromMs !== undefined && toMs !== undefined,
    staleTime: 10_000,
    refetchOnMount: 'always',
    refetchInterval: 30_000,
    meta: { persist: false },
  });

  const allAnnotations = useMemo(() => annotationsQuery.data ?? [], [annotationsQuery.data]);

  const { roots, repliesByParent, counts } = useMemo(() => {
    const rootList: GraphAnnotation[] = [];
    const replyMap = new Map<string, GraphAnnotation[]>();
    let comments = 0;
    let alerts = 0;
    let events = 0;

    for (const item of allAnnotations) {
      if (item.parentAnnotationId) {
        const list = replyMap.get(item.parentAnnotationId) ?? [];
        list.push(item);
        replyMap.set(item.parentAnnotationId, list);
        continue;
      }
      rootList.push(item);
      if (item.kind === 'comment') comments += 1;
      else if (item.kind === 'alert') alerts += 1;
      else events += 1;
    }

    for (const [, list] of replyMap) {
      list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    }

    return {
      roots: rootList,
      repliesByParent: replyMap,
      counts: { comments, alerts, events },
    };
  }, [allAnnotations]);

  useEffect(() => {
    onCountsChange?.(counts);
  }, [counts, onCountsChange]);

  const visibleRoots = useMemo(() => {
    if (!filter.visible) return [];
    return roots.filter((item) => {
      if (item.kind === 'comment') return filter.showComments;
      if (item.kind === 'alert') return filter.showAlerts;
      return filter.showEvents;
    });
  }, [roots, filter.visible, filter.showComments, filter.showAlerts, filter.showEvents]);

  const syncBounds = useCallback(() => {
    const next = readChartBounds(chartRef.current);
    setBounds((prev) => {
      if (!prev && !next) return prev;
      if (
        prev
        && next
        && prev.left === next.left
        && prev.right === next.right
        && prev.top === next.top
        && prev.bottom === next.bottom
        && prev.minX === next.minX
        && prev.maxX === next.maxX
        && prev.width === next.width
        && prev.height === next.height
      ) {
        return prev;
      }
      return next;
    });
  }, [chartRef]);

  useEffect(() => {
    syncBounds();
    const stage = stageRef.current;
    if (!stage) return;

    const ro = new ResizeObserver(() => {
      requestAnimationFrame(syncBounds);
    });
    ro.observe(stage);

    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncBounds);
    };

    stage.addEventListener('wheel', scheduleSync, { passive: true });
    stage.addEventListener('pointerup', scheduleSync, { passive: true });
    stage.addEventListener('pointermove', scheduleSync, { passive: true });

    const settleId = window.setTimeout(syncBounds, 120);
    return () => {
      ro.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
      window.clearTimeout(settleId);
      stage.removeEventListener('wheel', scheduleSync);
      stage.removeEventListener('pointerup', scheduleSync);
      stage.removeEventListener('pointermove', scheduleSync);
    };
  }, [syncBounds, allAnnotations.length, fromMs, toMs]);

  const resetThreadUiState = useCallback(() => {
    setEditingId(null);
    setEditBody('');
    setEditLabel(null);
    setConfirmDeleteId(null);
    setReplyBody('');
    setReplyError(null);
  }, []);

  const closePopover = useCallback(() => {
    setActiveAnnotationId(null);
    setSelectedClusterIds(null);
    setDraft(null);
    setDraftBody('');
    setDraftError(null);
    resetThreadUiState();
  }, [resetThreadUiState]);

  const hasOpenPopover = Boolean(activeAnnotationId || selectedClusterIds || draft);

  useEffect(() => {
    if (!filter.annotateMode && !hasOpenPopover) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (hasOpenPopover) {
        closePopover();
        return;
      }
      if (filter.annotateMode) {
        setDragOriginMs(null);
        setDragCurrentMs(null);
        onExitAnnotateMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filter.annotateMode, hasOpenPopover, closePopover, onExitAnnotateMode]);

  useDismiss(popoverRef, closePopover, {
    enabled: hasOpenPopover,
    isInside: (target) => target instanceof Element && Boolean(target.closest('.graph-ann__pin')),
  });

  const clusters = useMemo<PinCluster[]>(() => {
    if (!bounds || visibleRoots.length === 0) return [];
    const positioned = visibleRoots
      .map((item) => {
        const ts = new Date(item.startAt).getTime();
        const xPx = msToPx(ts, bounds);
        return { item, xPx };
      })
      .filter(({ xPx }) => xPx >= bounds.left - 2 && xPx <= bounds.right + 2)
      .sort((a, b) => a.xPx - b.xPx);

    const grouped: PinCluster[] = [];
    for (const entry of positioned) {
      const last = grouped[grouped.length - 1];
      if (last && Math.abs(entry.xPx - last.xPx) <= CLUSTER_THRESHOLD_PX) {
        last.items.push(entry.item);
        last.xPx = (last.xPx * (last.items.length - 1) + entry.xPx) / last.items.length;
      } else {
        grouped.push({
          id: entry.item.id,
          xPx: entry.xPx,
          items: [entry.item],
        });
      }
    }
    return grouped;
  }, [bounds, visibleRoots]);

  const activeAnnotation = useMemo(
    () => (activeAnnotationId ? roots.find((r) => r.id === activeAnnotationId) ?? null : null),
    [activeAnnotationId, roots],
  );

  const selectedClusterItems = useMemo(() => {
    if (!selectedClusterIds) return [];
    return selectedClusterIds
      .map((id) => roots.find((r) => r.id === id))
      .filter((x): x is GraphAnnotation => Boolean(x));
  }, [selectedClusterIds, roots]);

  const canModify = useCallback(
    (item: GraphAnnotation) => {
      if (item.readOnly || !currentUser) return false;
      return item.authorUuid === currentUser.uuid || isTeamManager || currentUser.role === 'staff';
    },
    [currentUser, isTeamManager],
  );

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['graphAnnotations'] });
  }, [queryClient]);

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!filter.annotateMode || !bounds || e.button !== 0) return;
    if (e.target !== e.currentTarget) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = e.clientX - rect.left;
    const ts = pxToMs(px, bounds);
    setHoveredCluster(null);
    setActiveAnnotationId(null);
    setSelectedClusterIds(null);
    resetThreadUiState();
    setDragOriginMs(ts);
    setDragCurrentMs(ts);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragOriginMs === null || !bounds) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = e.clientX - rect.left;
    setDragCurrentMs(pxToMs(px, bounds));
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragOriginMs === null || !bounds) return;
    const rect = stageRef.current?.getBoundingClientRect();
    const endPx = rect ? e.clientX - rect.left : msToPx(dragCurrentMs ?? dragOriginMs, bounds);
    const endMs = pxToMs(endPx, bounds);
    const startMs = Math.min(dragOriginMs, endMs);
    const stopMs = Math.max(dragOriginMs, endMs);
    const pxDiff = Math.abs(msToPx(stopMs, bounds) - msToPx(startMs, bounds));

    const isRange = pxDiff >= 8;
    const anchorMs = isRange ? (startMs + stopMs) / 2 : dragOriginMs;

    setDragOriginMs(null);
    setDragCurrentMs(null);
    setDraft({
      startAt: Math.round(isRange ? startMs : dragOriginMs),
      endAt: isRange ? Math.round(stopMs) : null,
      anchorPx: msToPx(anchorMs, bounds),
    });
    setDraftBody('');
    setDraftLabel('note');
    setDraftError(null);
    onExitAnnotateMode();
  };

  const handleCreateDraft = async () => {
    if (!draft || !draftBody.trim() || draftSaving) return;
    setDraftSaving(true);
    setDraftError(null);
    try {
      const created = await api.annotations.create({
        scopeType,
        scopeId,
        metricKey: metricKey ?? null,
        startAt: new Date(draft.startAt).toISOString(),
        endAt: draft.endAt ? new Date(draft.endAt).toISOString() : null,
        body: draftBody.trim(),
        label: draftLabel,
      });
      invalidate();
      setPopoverAnchorPx(draft.anchorPx);
      setDraft(null);
      setDraftBody('');
      resetThreadUiState();
      setActiveAnnotationId(created.id);
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : 'Failed to save annotation');
    } finally {
      setDraftSaving(false);
    }
  };

  const handleSendReply = async (parent: GraphAnnotation) => {
    const trimmed = replyBody.trim();
    if (!trimmed || replySaving) return;
    setReplySaving(true);
    setReplyError(null);
    try {
      await api.annotations.create({
        scopeType,
        scopeId,
        metricKey: parent.metricKey ?? null,
        startAt: parent.startAt,
        endAt: parent.endAt ?? null,
        body: trimmed,
        parentAnnotationId: parent.id,
      });
      setReplyBody('');
      invalidate();
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'Failed to post reply');
    } finally {
      setReplySaving(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    const trimmed = editBody.trim();
    if (!trimmed || editSaving) return;
    setEditSaving(true);
    setReplyError(null);
    try {
      await api.annotations.update(id, {
        body: trimmed,
        label: editLabel,
      });
      setEditingId(null);
      invalidate();
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'Failed to update annotation');
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (deleteSaving) return;
    setDeleteSaving(true);
    setReplyError(null);
    try {
      await api.annotations.remove(id);
      setConfirmDeleteId(null);
      if (activeAnnotationId === id) {
        setActiveAnnotationId(null);
      }
      invalidate();
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'Failed to delete annotation');
    } finally {
      setDeleteSaving(false);
    }
  };

  const popoverLeft = useMemo(() => {
    if (!bounds) return 8;
    const width = Math.min(340, Math.max(220, bounds.width - 16));
    const ideal = popoverAnchorPx - width / 2;
    return Math.max(8, Math.min(bounds.width - width - 8, ideal));
  }, [bounds, popoverAnchorPx]);

  const draftBand = useMemo(() => {
    if (!bounds || dragOriginMs === null || dragCurrentMs === null) return null;
    const left = msToPx(Math.min(dragOriginMs, dragCurrentMs), bounds);
    const right = msToPx(Math.max(dragOriginMs, dragCurrentMs), bounds);
    return { left, width: Math.max(2, right - left) };
  }, [bounds, dragOriginMs, dragCurrentMs]);

  return (
    <div
      ref={stageRef}
      className="graph-ann__stage"
      data-ann-popover-open={hasOpenPopover ? 'true' : undefined}
    >
      {children}

      {bounds && (
        <div
          className={`graph-ann__overlay${filter.annotateMode ? ' graph-ann__overlay--capture' : ''}`}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
        >
          {filter.annotateMode && (
            <div className="graph-ann__hint-pill" role="status">
              Click to drop a pin, or drag to mark a range · Esc to exit
            </div>
          )}

          {annotationsQuery.isError && (
            <div className="graph-ann__fetch-error" role="status">
              Couldn&apos;t load annotations
            </div>
          )}

          {/* Live drag selection band while annotating */}
          {draftBand && (
            <div
              className="graph-ann__band graph-ann__band--draft"
              style={{
                left: draftBand.left,
                top: bounds.top,
                width: draftBand.width,
                height: Math.max(0, bounds.bottom - bounds.top),
              }}
            />
          )}

          {/* Vertical hairlines & translucent range bands */}
          {filter.visible && visibleRoots.map((item) => {
            const startMs = new Date(item.startAt).getTime();
            const endMs = item.endAt ? new Date(item.endAt).getTime() : null;
            const rawStartPx = msToPx(startMs, bounds);

            if (endMs && endMs > startMs) {
              const rawEndPx = msToPx(endMs, bounds);
              if (rawEndPx < bounds.left || rawStartPx > bounds.right) return null;
              const left = Math.max(bounds.left, rawStartPx);
              const right = Math.min(bounds.right, rawEndPx);
              return (
                <div
                  key={`band-${item.id}`}
                  className={`graph-ann__band ${bandClass(item)}`}
                  style={{
                    left,
                    top: bounds.top,
                    width: Math.max(2, right - left),
                    height: Math.max(0, bounds.bottom - bounds.top),
                  }}
                />
              );
            }

            if (rawStartPx < bounds.left || rawStartPx > bounds.right) return null;
            return (
              <div
                key={`line-${item.id}`}
                className={`graph-ann__hairline ${hairlineClass(item)}`}
                style={{
                  left: rawStartPx,
                  top: bounds.top,
                  height: Math.max(0, bounds.bottom - bounds.top),
                }}
              />
            );
          })}

          {/* Top-gutter clustered pins */}
          {filter.visible && clusters.map((cluster) => {
            const isCluster = cluster.items.length > 1;
            const first = cluster.items[0]!;
            const isOpen = isCluster
              ? Boolean(selectedClusterIds && selectedClusterIds.includes(first.id))
              : activeAnnotationId === first.id;

            return (
              <button
                key={`pin-${cluster.id}`}
                type="button"
                className={[
                  'graph-ann__pin',
                  isCluster ? 'graph-ann__pin--cluster' : pinColorClass(first),
                  !isCluster && first.kind === 'comment' && first.authorAvatarUrl ? 'graph-ann__pin--avatar' : '',
                  isOpen ? 'is-open' : '',
                ].filter(Boolean).join(' ')}
                style={{
                  left: cluster.xPx,
                  top: Math.max(10, bounds.top + 2),
                }}
                aria-label={
                  isCluster
                    ? `${cluster.items.length} annotations`
                    : `${first.authorUsername}: ${stripMarkdownPreview(first.body).slice(0, 60)}`
                }
                onMouseEnter={() => setHoveredCluster(cluster)}
                onMouseLeave={() => setHoveredCluster((prev) => (prev?.id === cluster.id ? null : prev))}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setHoveredCluster(null);
                  setDraft(null);
                  setPopoverAnchorPx(cluster.xPx);
                  resetThreadUiState();
                  if (isCluster) {
                    setActiveAnnotationId(null);
                    setSelectedClusterIds(cluster.items.map((item) => item.id));
                  } else {
                    setSelectedClusterIds(null);
                    setActiveAnnotationId(first.id);
                  }
                }}
              >
                {isCluster ? (
                  cluster.items.length
                ) : first.kind === 'alert' ? (
                  <IconAlertTriangle size={11} strokeWidth={2.2} />
                ) : first.kind === 'event' ? (
                  <IconBell size={10} strokeWidth={2.2} />
                ) : first.authorAvatarUrl ? (
                  <Avatar
                    username={first.authorUsername}
                    avatarUrl={first.authorAvatarUrl}
                    size={18}
                  />
                ) : (
                  <IconMessageCircle size={10} strokeWidth={2.2} />
                )}
              </button>
            );
          })}

          {/* Hover preview tooltip */}
          {hoveredCluster && !activeAnnotation && !selectedClusterIds && !draft && (
            <div
              className="graph-ann__tooltip"
              style={{
                left: Math.max(120, Math.min(bounds.width - 120, hoveredCluster.xPx)),
                top: Math.max(36, bounds.top + 18),
              }}
            >
              {hoveredCluster.items.length > 1 ? (
                <>
                  <div className="graph-ann__tooltip-meta">
                    <span className="graph-ann__tooltip-author">{hoveredCluster.items.length} annotations</span>
                  </div>
                  <div className="graph-ann__tooltip-preview">Click to inspect all items at this time</div>
                </>
              ) : (() => {
                const item = hoveredCluster.items[0]!;
                return (
                  <>
                    <div className="graph-ann__tooltip-meta">
                      <span className="graph-ann__tooltip-author">{item.authorUsername}</span>
                      <span>{formatAnnotationTime(item.startAt, item.endAt)}</span>
                    </div>
                    <div className="graph-ann__tooltip-preview">
                      {stripMarkdownPreview(item.body)}
                    </div>
                  </>
                );
              })()}
            </div>
          )}

          {/* Create new annotation composer popover */}
          {draft && (
            <div
              ref={popoverRef}
              className="graph-ann__popover"
              style={{
                left: Math.max(8, Math.min(bounds.width - Math.min(340, bounds.width - 16) - 8, draft.anchorPx - 170)),
                top: Math.max(24, bounds.top + 20),
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="graph-ann__popover-header">
                <div className="graph-ann__popover-title">
                  <span>{draft.endAt ? 'New range annotation' : 'New annotation'}</span>
                  <span className="graph-ann__popover-time">
                    {formatAnnotationTime(
                      new Date(draft.startAt).toISOString(),
                      draft.endAt ? new Date(draft.endAt).toISOString() : null,
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  className="graph-ann__icon-btn"
                  aria-label="Close"
                  onClick={closePopover}
                >
                  <IconX size={14} strokeWidth={1.75} />
                </button>
              </div>
              <div className="graph-ann__popover-body">
                <div className="graph-ann__composer">
                  <div className="graph-ann__label-row" role="group" aria-label="Annotation label">
                    {GRAPH_ANNOTATION_LABELS.map((lbl) => (
                      <button
                        key={lbl}
                        type="button"
                        className={`graph-ann__label-pick${draftLabel === lbl ? ' is-selected' : ''}`}
                        onClick={() => setDraftLabel(lbl)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="graph-ann__textarea">
                    <textarea
                      className="graph-ann__textarea-input"
                      placeholder="Add a note (Markdown supported)…"
                      value={draftBody}
                      autoFocus
                      onChange={(e) => setDraftBody(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                          e.preventDefault();
                          void handleCreateDraft();
                        }
                      }}
                    />
                  </div>
                  {draftError && <p className="graph-ann__error" role="alert">{draftError}</p>}
                  <div className="graph-ann__composer-footer">
                    <button type="button" className="graph-ann__btn" onClick={closePopover}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="graph-ann__btn graph-ann__btn--primary"
                      disabled={!draftBody.trim() || draftSaving}
                      onClick={() => void handleCreateDraft()}
                    >
                      {draftSaving ? 'Saving…' : 'Save note'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Cluster picker popover */}
          {selectedClusterItems.length > 1 && !activeAnnotation && !draft && (
            <div
              ref={popoverRef}
              className="graph-ann__popover"
              style={{ left: popoverLeft, top: Math.max(24, bounds.top + 20) }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="graph-ann__popover-header">
                <div className="graph-ann__popover-title">
                  <span>{selectedClusterItems.length} annotations</span>
                </div>
                <button
                  type="button"
                  className="graph-ann__icon-btn"
                  aria-label="Close"
                  onClick={closePopover}
                >
                  <IconX size={14} strokeWidth={1.75} />
                </button>
              </div>
              <div className="graph-ann__popover-body">
                <div className="graph-ann__cluster-list">
                  {selectedClusterItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="graph-ann__cluster-item"
                      onClick={() => {
                        resetThreadUiState();
                        setActiveAnnotationId(item.id);
                      }}
                    >
                      <div className="graph-ann__cluster-item-top">
                        <span className="graph-ann__msg-author">{item.authorUsername}</span>
                        <span className="graph-ann__msg-time">{formatAnnotationTime(item.startAt, item.endAt)}</span>
                      </div>
                      <div className="graph-ann__cluster-item-preview">
                        {stripMarkdownPreview(item.body)}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Single annotation detail & thread popover */}
          {activeAnnotation && !draft && (() => {
            const replies = repliesByParent.get(activeAnnotation.id) ?? [];
            const editable = canModify(activeAnnotation);
            const isEditing = editingId === activeAnnotation.id;
            const cameFromCluster = selectedClusterItems.length > 1;

            return (
              <div
                ref={popoverRef}
                className="graph-ann__popover"
                style={{ left: popoverLeft, top: Math.max(24, bounds.top + 20) }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="graph-ann__popover-header">
                  <div className="graph-ann__popover-title">
                    {cameFromCluster && (
                      <button
                        type="button"
                        className="graph-ann__icon-btn"
                        aria-label="Back to cluster list"
                        title="Back"
                        onClick={() => {
                          resetThreadUiState();
                          setActiveAnnotationId(null);
                        }}
                      >
                        <IconArrowLeft size={13} strokeWidth={1.75} />
                      </button>
                    )}
                    {activeAnnotation.label && (
                      <span className={`graph-ann__label-badge graph-ann__label-badge--${activeAnnotation.label}`}>
                        {activeAnnotation.label}
                      </span>
                    )}
                    <span className="graph-ann__popover-time">
                      {formatAnnotationTime(activeAnnotation.startAt, activeAnnotation.endAt)}
                    </span>
                  </div>
                  <div className="graph-ann__popover-actions">
                    {editable && !isEditing && (
                      <>
                        <button
                          type="button"
                          className="graph-ann__icon-btn"
                          aria-label="Edit annotation"
                          title="Edit"
                          onClick={() => {
                            setEditingId(activeAnnotation.id);
                            setEditBody(activeAnnotation.body);
                            setEditLabel(activeAnnotation.label ?? null);
                            setConfirmDeleteId(null);
                          }}
                        >
                          <IconPencil size={13} strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          className="graph-ann__icon-btn graph-ann__icon-btn--danger"
                          aria-label="Delete annotation"
                          title="Delete"
                          onClick={() => setConfirmDeleteId(activeAnnotation.id)}
                        >
                          <IconTrash size={13} strokeWidth={1.75} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="graph-ann__icon-btn"
                      aria-label="Close"
                      onClick={closePopover}
                    >
                      <IconX size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                <div className="graph-ann__popover-body">
                  {confirmDeleteId === activeAnnotation.id ? (
                    <div className="graph-ann__composer">
                      <p className="graph-ann__msg-content">
                        Delete this annotation{replies.length > 0 ? ` and its ${replies.length} repl${replies.length === 1 ? 'y' : 'ies'}` : ''}?
                      </p>
                      <div className="graph-ann__composer-footer">
                        <button
                          type="button"
                          className="graph-ann__btn"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="graph-ann__btn graph-ann__btn--danger"
                          disabled={deleteSaving}
                          onClick={() => void handleDelete(activeAnnotation.id)}
                        >
                          {deleteSaving ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  ) : isEditing ? (
                    <div className="graph-ann__composer">
                      <div className="graph-ann__label-row">
                        {GRAPH_ANNOTATION_LABELS.map((lbl) => (
                          <button
                            key={lbl}
                            type="button"
                            className={`graph-ann__label-pick${editLabel === lbl ? ' is-selected' : ''}`}
                            onClick={() => setEditLabel(lbl)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                      <div className="graph-ann__textarea">
                        <textarea
                          className="graph-ann__textarea-input"
                          value={editBody}
                          autoFocus
                          onChange={(e) => setEditBody(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                              e.preventDefault();
                              void handleSaveEdit(activeAnnotation.id);
                            }
                          }}
                        />
                      </div>
                      <div className="graph-ann__composer-footer">
                        <button type="button" className="graph-ann__btn" onClick={() => setEditingId(null)}>
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="graph-ann__btn graph-ann__btn--primary"
                          disabled={!editBody.trim() || editSaving}
                          onClick={() => void handleSaveEdit(activeAnnotation.id)}
                        >
                          {editSaving ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="graph-ann__msg">
                        <div className="graph-ann__msg-head">
                          {activeAnnotation.kind === 'comment' && (
                            <Avatar
                              username={activeAnnotation.authorUsername}
                              avatarUrl={activeAnnotation.authorAvatarUrl ?? undefined}
                              size={18}
                            />
                          )}
                          <span className="graph-ann__msg-author">{activeAnnotation.authorUsername}</span>
                          {activeAnnotation.readOnly && (
                            <span className="graph-ann__label-badge">
                              {activeAnnotation.kind === 'alert' ? 'Alert' : 'System'}
                            </span>
                          )}
                        </div>
                        <div className="graph-ann__msg-content">
                          <NotificationMarkdown content={activeAnnotation.body} />
                        </div>
                      </div>

                      {replies.map((reply) => (
                        <div key={reply.id} className="graph-ann__msg graph-ann__msg--reply">
                          <div className="graph-ann__msg-head">
                            <Avatar
                              username={reply.authorUsername}
                              avatarUrl={reply.authorAvatarUrl ?? undefined}
                              size={16}
                            />
                            <span className="graph-ann__msg-author">{reply.authorUsername}</span>
                            <span className="graph-ann__msg-time">
                              {formatAnnotationTime(reply.createdAt)}
                            </span>
                          </div>
                          <div className="graph-ann__msg-content">
                            <NotificationMarkdown content={reply.body} />
                          </div>
                        </div>
                      ))}

                      {replyError && <p className="graph-ann__error" role="alert">{replyError}</p>}
                    </>
                  )}
                </div>

                {!activeAnnotation.readOnly && !isEditing && confirmDeleteId !== activeAnnotation.id && currentUser && (
                  <div className="graph-ann__reply-bar">
                    <Avatar
                      username={currentUser.username}
                      avatarUrl={currentUser.avatarUrl ?? undefined}
                      size={18}
                    />
                    <textarea
                      rows={1}
                      className="graph-ann__reply-input"
                      placeholder="Leave a reply…"
                      value={replyBody}
                      disabled={replySaving}
                      onChange={(e) => setReplyBody(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSendReply(activeAnnotation);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className={`graph-ann__send-btn${replyBody.trim() ? ' is-ready' : ''}`}
                      aria-label="Send reply"
                      disabled={!replyBody.trim() || replySaving}
                      onClick={() => void handleSendReply(activeAnnotation)}
                    >
                      <IconArrowUp size={13} strokeWidth={2.2} />
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
