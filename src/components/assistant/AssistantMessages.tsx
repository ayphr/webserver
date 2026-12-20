import {
  forwardRef,
  Fragment,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  IconArrowBackUp,
  IconArrowDown,
  IconArrowRight,
  IconArrowUp,
  IconAlertTriangle,
  IconBell,
  IconCheck,
  IconCreditCard,
  IconChevronDown,
  IconCopy,
  IconCopyCheck,
  IconDatabase,
  IconFileText,
  IconHelpCircle,
  IconMapPin,
  IconRefresh,
  IconSearch,
  IconShieldStar,
  IconThumbDown,
  IconThumbDownFilled,
  IconThumbUp,
  IconThumbUpFilled,
  IconTool,
  IconUsers,
  IconWand,
  IconX,
  IconFile,
  IconFileSpreadsheet,
  IconFileTypeCsv,
  IconFileTypePdf,
  IconPhoto,
  IconPresentation,
} from '@tabler/icons-react';
import {
  getAssistantData,
  formatCreditCost,
  formatTokenCount,
  type AssistantChecklist,
  type AssistantCompaction,
  type AssistantThinkingStep,
  type AssistantToolCall,
  type AssistantToolPermission,
  type AssistantToolPermissionDecision,
  type AssistantUserQuestion,
  type AssistantVariant,
} from '@common';
import type {
  AssistantRunActivity,
  AssistantStreamRecovery,
  LiveAssistantMessage,
  QueuedAssistantMessage,
} from './types';
import { AssistantActivitySpinner } from './AssistantActivitySpinner';
import { UserQuestionCard } from './UserQuestionCard';
import { formatDuration, formatElapsedTime, formatMessageTime, placeCompactionEvents } from './utils';
import { useDismiss } from '../../hooks/useDismiss';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { AssistantMarkdown, type AssistantToolSlot } from './AssistantMarkdown';
import './AssistantMessages.css';

export interface AssistantMessagesProps {
  messages: LiveAssistantMessage[];
  compactions?: AssistantCompaction[];
  queuedMessages: QueuedAssistantMessage[];
  checklist?: AssistantChecklist;
  activity?: AssistantRunActivity;
  recovery?: AssistantStreamRecovery;
  onRetryRecovery?: () => void;
  streamingMessageId: number | null;
  followSignal: number;
  openMenuId: number | null;
  onOpenMenuChange: (id: number | null) => void;
  copiedId: number | null;
  fallbackVariant: AssistantVariant;
  userCountry?: string;
  onUndo: (messageId: number) => void;
  onFeedback: (messageId: number, feedback: 'like' | 'dislike') => void;
  onRegenerate: (messageId: number) => void;
  onToolPermission: (toolId: string, decision: AssistantToolPermissionDecision) => void;
  activeQuestion?: {
    messageId: number;
    toolId: string;
    question: AssistantUserQuestion;
  } | null;
  onToolAnswer?: (toolId: string, answers: Record<string, string>, customAnswer?: string) => void;
  onCopy: (messageId: number, content: string) => void;
  onRemoveQueued: (index: number) => void;
  onMoveQueued: (index: number, direction: -1 | 1) => void;
  onJumpVisibilityChange: (visible: boolean) => void;
}

export interface AssistantMessagesHandle {
  jumpToLatest: () => void;
}

const latestReachedIndex = <T extends { status: string }>(items: T[]) => {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (items[index]?.status !== 'pending') return index;
  }
  return -1;
};

const ActivityStatusRow = ({
  activity,
  recovery,
  now,
  onRetry,
}: {
  activity: AssistantRunActivity;
  recovery?: AssistantStreamRecovery;
  now: number;
  onRetry?: () => void;
}) => {
  const isAttention = activity.status === 'needs_approval' || activity.status === 'needs_answer';
  const elapsedFrom =
    activity.status === 'waiting_tool' ? activity.waitingStartedAt ?? activity.startedAt : activity.startedAt;
  const elapsed = formatElapsedTime(elapsedFrom, now);
  const label =
    activity.status === 'waiting_tool'
      ? `Waiting for ${elapsed}`
      : activity.status === 'needs_approval'
        ? 'Waiting for your approval'
        : activity.status === 'needs_answer'
          ? 'Waiting for your answer'
          : activity.status === 'recovering'
            ? `Checking for the saved response · ${elapsed}`
            : `Working for ${elapsed}`;

  return (
    <div className="assistant-chat__activity" role="status" aria-live="off">
      {isAttention ? (
        <IconHelpCircle aria-hidden="true" size={16} strokeWidth={1.75} />
      ) : (
        <AssistantActivitySpinner size={12} />
      )}
      <span>{label}</span>
      {activity.status === 'recovering' && recovery?.detail && (
        <span className="assistant-chat__activity-detail">{recovery.detail}</span>
      )}
      {activity.status === 'recovering' && recovery?.retryAvailable && onRetry && (
        <button
          type="button"
          className="assistant-chat__activity-retry"
          onClick={onRetry}
        >
          Check again
        </button>
      )}
    </div>
  );
};

const ChecklistPanel = ({ checklist }: { checklist: AssistantChecklist }) => {
  const completed = checklist.items.filter((item) => item.completed).length;
  return (
    <section className="assistant-chat__checklist" aria-label="Session checklist">
      <div className="assistant-chat__checklist-heading">
        <strong>{checklist.title}</strong>
        <span>{completed}/{checklist.items.length}</span>
      </div>
      {checklist.items.length > 0 ? (
        <ul>
          {checklist.items.map((item) => (
            <li
              key={item.id}
              className={item.completed ? 'assistant-chat__checklist-item--completed' : undefined}
            >
              <span className="assistant-chat__checklist-mark" aria-hidden="true">
                {item.completed && <IconCheck size={12} strokeWidth={2.25} />}
              </span>
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>No checklist items yet.</p>
      )}
    </section>
  );
};

const ThinkingPanel = ({
  steps,
  streaming,
}: {
  steps: AssistantThinkingStep[];
  streaming: boolean;
}) => {
  const [open, setOpen] = useState(streaming);
  const [showHistory, setShowHistory] = useState(false);
  const [prevStreaming, setPrevStreaming] = useState(streaming);

  if (streaming !== prevStreaming) {
    setPrevStreaming(streaming);
    setOpen(streaming);
    if (!streaming) setShowHistory(false);
  }

  const completed = steps.filter((step) => step.status === 'done').length;
  const active = steps.find((step) => step.status === 'running');
  const reachedIndex = latestReachedIndex(steps);
  const activeStep = reachedIndex >= 0 ? steps[reachedIndex] : undefined;
  const earlierSteps = streaming ? steps.slice(0, reachedIndex) : [];
  const visibleSteps = streaming
    ? showHistory
      ? [...earlierSteps, ...(activeStep ? [activeStep] : [])]
      : activeStep
        ? [activeStep]
        : []
    : steps;
  const settled = !active && reachedIndex === steps.length - 1;

  return (
    <details
      className="assistant-chat__thinking"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="assistant-chat__disclosure-summary">
        <span className="assistant-chat__disclosure-label">
          {active ? active.label : settled ? 'Thought for a moment' : 'Thinking'}
        </span>
        <span className="assistant-chat__disclosure-meta">
          {completed === steps.length ? `${steps.length} steps` : `${completed} of ${steps.length}`}
        </span>
        <IconChevronDown
          size={13}
          strokeWidth={2}
          aria-hidden="true"
          className={`assistant-chat__disclosure-chevron${open ? ' assistant-chat__disclosure-chevron--open' : ''}`}
        />
      </summary>
      <div className="assistant-chat__thinking-steps">
        {earlierSteps.length > 0 && (
          <button
            type="button"
            className="assistant-chat__history-toggle"
            onClick={() => setShowHistory((value) => !value)}
            aria-expanded={showHistory}
          >
            {showHistory
              ? 'Hide earlier steps'
              : `${earlierSteps.length} earlier ${earlierSteps.length === 1 ? 'step' : 'steps'}`}
          </button>
        )}
        {visibleSteps.map((step) => (
          <div
            key={step.id}
            className={`assistant-chat__thinking-step assistant-chat__thinking-step--${step.status}`}
          >
            <div className="assistant-chat__thinking-copy">
              <span className="assistant-chat__thinking-label">{step.label}</span>
              {step.detail && (
                <span className="assistant-chat__thinking-detail">{step.detail}</span>
              )}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
};

const TOOL_ICON_PROPS = {
  size: 13,
  strokeWidth: 1.8,
  className: 'assistant-chat__tool-line-icon',
  'aria-hidden': true,
} as const;

const renderToolIcon = (name: string) => {
  if (name === 'user.question') return <IconHelpCircle {...TOOL_ICON_PROPS} />;
  if (name.startsWith('locations.')) return <IconMapPin {...TOOL_ICON_PROPS} />;
  if (name.startsWith('team.')) return <IconUsers {...TOOL_ICON_PROPS} />;
  if (name.startsWith('alerts.')) return <IconAlertTriangle {...TOOL_ICON_PROPS} />;
  if (name.startsWith('notifications.')) return <IconBell {...TOOL_ICON_PROPS} />;
  if (name.startsWith('credits.')) return <IconCreditCard {...TOOL_ICON_PROPS} />;
  if (name.startsWith('devices.')) return <IconDatabase {...TOOL_ICON_PROPS} />;
  if (name.includes('search')) return <IconSearch {...TOOL_ICON_PROPS} />;
  if (name.includes('query') || name.includes('data')) return <IconDatabase {...TOOL_ICON_PROPS} />;
  if (name.includes('docs') || name.includes('lookup')) return <IconFileText {...TOOL_ICON_PROPS} />;
  if (name.includes('format')) return <IconWand {...TOOL_ICON_PROPS} />;
  return <IconTool {...TOOL_ICON_PROPS} />;
};

const TOOL_PERMISSION_LABELS: Partial<Record<AssistantToolPermission, string>> = {
  pending: 'Waiting for approval',
  allowed_once: 'Allowed once',
  allowed_always: 'Allowed always',
  denied: 'Denied',
};

const ToolCallLine = ({
  tool,
  onToolPermission,
  focusFallbackRef,
}: {
  tool: AssistantToolCall;
  onToolPermission: (toolId: string, decision: AssistantToolPermissionDecision) => void;
  focusFallbackRef?: RefObject<HTMLElement | null>;
}) => {
  const permissionLabel = tool.permission ? TOOL_PERMISSION_LABELS[tool.permission] : undefined;
  const awaiting = tool.status === 'awaiting_permission';
  const [decision, setDecision] = useState<AssistantToolPermissionDecision | null>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const wasAwaitingRef = useRef(awaiting);

  useEffect(() => {
    if (awaiting && !wasAwaitingRef.current) setDecision(null);
    wasAwaitingRef.current = awaiting;
  }, [awaiting]);

  const respond = (next: AssistantToolPermissionDecision) => {
    if (decision) return;
    setDecision(next);
    onToolPermission(tool.id, next);
    // Move focus off the spent buttons onto the resulting tool status.
    window.requestAnimationFrame(() => {
      (lineRef.current ?? focusFallbackRef?.current)?.focus();
    });
  };

  return (
    <div
      ref={lineRef}
      tabIndex={-1}
      className={`assistant-chat__tool-line assistant-chat__tool-line--${tool.status}`}
    >
      {renderToolIcon(tool.name)}
      <span className="assistant-chat__tool-line-label">{tool.label ?? tool.name}</span>
      {tool.error && (
        <span className="assistant-chat__tool-line-detail">{tool.error}</span>
      )}
      {permissionLabel && !awaiting && (
        <span className="assistant-chat__tool-permission-label">{permissionLabel}</span>
      )}
      {awaiting && tool.preview && (
        <div className="assistant-chat__tool-preview">{tool.preview}</div>
      )}
      {awaiting && (
        <>
          {decision && (
            <span className="assistant-chat__tool-awaiting" role="status">
              Awaiting response…
            </span>
          )}
          <div className="assistant-chat__tool-permission-actions">
            <button
              type="button"
              disabled={Boolean(decision)}
              onClick={() => respond('allow_once')}
              aria-label={`Allow ${tool.label ?? tool.name} once`}
            >
              <IconCheck aria-hidden="true" size={12} strokeWidth={2} />
              <span>Allow once</span>
            </button>
            <button
              type="button"
              disabled={Boolean(decision)}
              onClick={() => respond('allow_always')}
              aria-label={`Always allow ${tool.label ?? tool.name}`}
            >
              <IconShieldStar aria-hidden="true" size={12} strokeWidth={2} />
              <span>Always allow</span>
            </button>
            <button
              type="button"
              className="assistant-chat__tool-permission-deny"
              disabled={Boolean(decision)}
              onClick={() => respond('deny')}
              aria-label={`Deny ${tool.label ?? tool.name}`}
            >
              <IconX aria-hidden="true" size={12} strokeWidth={2} />
              <span>Deny</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};

const ToolGroup = ({
  tools,
  active,
  onToolPermission,
}: {
  tools: AssistantToolCall[];
  active: boolean;
  onToolPermission: (toolId: string, decision: AssistantToolPermissionDecision) => void;
}) => {
  const [openOverride, setOpenOverride] = useState<boolean | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const summaryRef = useRef<HTMLButtonElement>(null);
  const reachedIndex = latestReachedIndex(tools);
  const awaitingPermission = tools.find((tool) => tool.status === 'awaiting_permission');
  const latest = awaitingPermission ?? (reachedIndex >= 0 ? tools[reachedIndex] : undefined);
  const reachedCount = reachedIndex + 1;
  const lastPermissionRequestRef = useRef<string | null>(null);
  // Status changes never override an explicit user choice; only a new request
  // reopens the preview so it cannot collapse while somebody is reading it.
  const open = openOverride ?? (active || Boolean(awaitingPermission));

  useEffect(() => {
    const pendingId = awaitingPermission?.id ?? null;
    if (pendingId && pendingId !== lastPermissionRequestRef.current) {
      setOpenOverride(true);
    }
    lastPermissionRequestRef.current = pendingId;
  }, [awaitingPermission?.id]);

  if (!latest) return null;

  const earlierTools = active ? tools.slice(0, reachedIndex) : [];

  return (
    <div className="assistant-chat__tool-group">
      <button
        ref={summaryRef}
        type="button"
        className="assistant-chat__disclosure-summary"
        onClick={() => setOpenOverride(!open)}
        aria-expanded={open}
      >
        <span className="assistant-chat__disclosure-label">
          {reachedCount === 1 ? 'Used 1 tool' : `Used ${reachedCount} tools`}
        </span>
        {active && <span className="assistant-chat__disclosure-meta">working</span>}
        <IconChevronDown
          size={13}
          strokeWidth={2}
          aria-hidden="true"
          className={`assistant-chat__disclosure-chevron${open ? ' assistant-chat__disclosure-chevron--open' : ''}`}
        />
      </button>
      {open && (
        <div className="assistant-chat__tool-group-items">
          {earlierTools.length > 0 && (
            <button
              type="button"
              className="assistant-chat__history-toggle"
              onClick={() => setShowHistory((value) => !value)}
              aria-expanded={showHistory}
            >
              {showHistory
                ? 'Hide earlier tools'
                : `${earlierTools.length} earlier ${earlierTools.length === 1 ? 'tool' : 'tools'}`}
            </button>
          )}
          {active ? (
            <>
              {showHistory &&
                earlierTools.map((tool) => (
                  <ToolCallLine
                    key={tool.id}
                    tool={tool}
                    onToolPermission={onToolPermission}
                    focusFallbackRef={summaryRef}
                  />
                ))}
              <ToolCallLine
                key={latest.id}
                tool={latest}
                onToolPermission={onToolPermission}
                focusFallbackRef={summaryRef}
              />
            </>
          ) : (
            tools.map((tool) => (
              <ToolCallLine key={tool.id} tool={tool} onToolPermission={onToolPermission} />
            ))
          )}
        </div>
      )}
    </div>
  );
};

const messageAttachmentIcon = (mimeType: string) => {
  if (mimeType.startsWith('image/')) return IconPhoto;
  if (mimeType === 'application/pdf') return IconFileTypePdf;
  if (mimeType === 'text/csv') return IconFileTypeCsv;
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel')) return IconFileSpreadsheet;
  if (mimeType.includes('presentation') || mimeType.includes('powerpoint')) return IconPresentation;
  if (mimeType.startsWith('text/') || mimeType === 'application/json' || mimeType.includes('word')) {
    return IconFileText;
  }
  return IconFile;
};

const messageAttachmentTypeLabel = (mimeType: string, name: string) => {
  const ext = name.includes('.') ? name.split('.').pop()?.toUpperCase() : undefined;
  if (ext) return ext;
  if (mimeType === 'application/pdf') return 'PDF';
  if (mimeType.startsWith('image/')) return mimeType.split('/')[1]?.toUpperCase() ?? 'IMAGE';
  if (mimeType.startsWith('text/')) return mimeType.split('/')[1]?.toUpperCase() ?? 'TEXT';
  return 'FILE';
};

const CRISIS_RESOURCES: Record<string, { label: string; value: string }[]> = {
  US: [{ label: 'Suicide & Crisis Lifeline', value: 'Call or text 988' }],
  CA: [{ label: 'Suicide Crisis Helpline', value: 'Call or text 988' }],
  GB: [{ label: 'Samaritans', value: 'Call 116 123' }],
  IE: [{ label: 'Samaritans', value: 'Call 116 123' }],
  AU: [{ label: 'Lifeline', value: 'Call 13 11 14' }],
  NZ: [{ label: 'Need to talk?', value: 'Call or text 1737' }],
  DE: [{ label: 'Telefonseelsorge', value: 'Call 0800 111 0 111' }],
  FR: [{ label: 'Numéro national de prévention du suicide', value: 'Call 3114' }],
};

const SafetyCard = ({ notice, country }: { notice: 'refusal' | 'crisis' | 'csam'; country?: string }) => {
  const code = (country ?? '').toUpperCase();
  const resources = CRISIS_RESOURCES[code] ?? [];
  return (
    <div className={`assistant-safety-card assistant-safety-card--${notice}`}>
      {notice === 'crisis' && (
        <>
          <h3>You deserve support right now</h3>
          <p>If you're in immediate danger, call your local emergency number.</p>
          {resources.length > 0 ? (
            <ul>
              {resources.map((item) => (
                <li key={item.label}>
                  <strong>{item.label}:</strong> {item.value}
                </li>
              ))}
            </ul>
          ) : (
            <p>
              Find a local helpline at{' '}
              <a href="https://findahelpline.com" target="_blank" rel="noopener noreferrer">
                findahelpline.com
              </a>
              .
            </p>
          )}
          <p>
            Please also contact someone you trust and tell them you need help.
          </p>
        </>
      )}
      {notice === 'refusal' && (
        <>
          <h3>I can't help with that</h3>
          <p>
            I can't assist with violence, threats, abuse, sexual harm, or anything involving children.
          </p>
          <p>I can help with safety planning, de-escalation, reporting resources, or support options.</p>
        </>
      )}
      {notice === 'csam' && (
        <>
          <h3>Child safety</h3>
          <p>
            I can't engage with or provide content involving child sexual abuse material or exploitation of
            minors.
          </p>
          <p>
            If you've encountered suspected CSAM, report it to{' '}
            <a href="https://www.cybertipline.org" target="_blank" rel="noopener noreferrer">
              NCMEC CyberTipline
            </a>{' '}
            or your local authorities. You can also find a hotline via{' '}
            <a href="https://www.inhope.org" target="_blank" rel="noopener noreferrer">
              INHOPE
            </a>
            .
          </p>
        </>
      )}
    </div>
  );
};

const CompactionDivider = ({ event }: { event: AssistantCompaction }) => (
  <div
    className="assistant-chat__compaction"
    role="note"
    aria-label={`Compacted from ${formatTokenCount(event.beforeTokens)} to ${formatTokenCount(event.afterTokens)} estimated context tokens`}
  >
    <span className="assistant-chat__compaction-line" aria-hidden="true" />
    <span className="assistant-chat__compaction-label">
      <span>Compacted</span>
      <span>
        ({formatTokenCount(event.beforeTokens)}{' '}
        <IconArrowRight aria-hidden="true" size={12} strokeWidth={1.75} />{' '}
        {formatTokenCount(event.afterTokens)})
      </span>
    </span>
    <span className="assistant-chat__compaction-line" aria-hidden="true" />
  </div>
);

const PendingResponse = () => (
  <span className="assistant-chat__pending" role="status">
    <span className="assistant-chat__skeleton-line" />
    <span className="assistant-chat__skeleton-line" />
    <span className="assistant-chat__skeleton-line assistant-chat__skeleton-line--short" />
  </span>
);

const renderMessageContent = (
  message: LiveAssistantMessage,
  isStreaming: boolean,
  userCountry: string | undefined,
  onToolPermission: (toolId: string, decision: AssistantToolPermissionDecision) => void,
): ReactNode => {
  if (message.safetyNotice) {
    return <SafetyCard notice={message.safetyNotice} country={userCountry} />;
  }

  const groups =
    message.toolGroups && message.toolGroups.length > 0
      ? message.toolGroups
      : message.tools && message.tools.length > 0
        ? [message.tools]
        : [];
  const groupKey = (group: AssistantToolCall[], index: number) =>
    `tool-group-${index}-${group.map((tool) => tool.id).join(',')}`;
  const renderGroup = (group: AssistantToolCall[], index: number) => (
    <ToolGroup
      key={groupKey(group, index)}
      tools={group}
      active={isStreaming && index === groups.length - 1}
      onToolPermission={onToolPermission}
    />
  );

  const withOffsets = groups.filter((group) =>
    group.some((tool) => typeof tool.contentOffset === 'number'),
  );
  const withoutOffsets = groups.filter(
    (group) => !group.some((tool) => typeof tool.contentOffset === 'number'),
  );

  if (withOffsets.length === 0) {
    return (
      <>
        {withoutOffsets.map(renderGroup)}
        <div className="assistant-chat__bubble">
          {message.content ? <AssistantMarkdown content={message.content} /> : isStreaming && <PendingResponse />}
        </div>
      </>
    );
  }

  const toolSlots: Record<string, AssistantToolSlot> = {};
  groups.forEach((group, index) => {
    if (!withOffsets.includes(group)) return;
    const offset = group.find((tool) => typeof tool.contentOffset === 'number')?.contentOffset ?? 0;
    toolSlots[`slot-${index}`] = {
      node: renderGroup(group, index),
      offset: Math.max(0, Math.min(offset, message.content.length)),
    };
  });

  const showMarkdown = Boolean(message.content) || Object.keys(toolSlots).length > 0 || !isStreaming;
  return (
    <>
      {withoutOffsets.map(renderGroup)}
      <div className="assistant-chat__bubble">
        {showMarkdown ? (
          <AssistantMarkdown content={message.content} toolSlots={toolSlots} />
        ) : (
          <PendingResponse />
        )}
      </div>
    </>
  );
};

export const AssistantMessages = forwardRef<AssistantMessagesHandle, AssistantMessagesProps>(
  function AssistantMessages(
    {
      messages,
      compactions = [],
      queuedMessages,
      checklist,
      activity,
      recovery,
      onRetryRecovery,
      streamingMessageId,
      followSignal,
      openMenuId,
      onOpenMenuChange,
      copiedId,
      fallbackVariant,
      userCountry,
      onUndo,
      onFeedback,
      onRegenerate,
      onToolPermission,
      activeQuestion,
      onToolAnswer,
      onCopy,
      onRemoveQueued,
      onMoveQueued,
      onJumpVisibilityChange,
    },
    ref,
  ) {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [now, setNow] = useState(Date.now);
  const hasActivity = Boolean(activity);
  useEffect(() => {
    if (!hasActivity) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasActivity]);
  const containerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const compactionGroups = placeCompactionEvents(messages, compactions);
  const compactionsByAfterMessageId = new Map<number | null, AssistantCompaction[]>();
  for (const group of compactionGroups) {
    compactionsByAfterMessageId.set(group.afterMessageId, group.events);
  }
  const stickToBottomRef = useRef(true);
  const scrollFrameRef = useRef<number | null>(null);
  const scrollbarTimeoutRef = useRef<number | null>(null);
  const jumpTimeoutRef = useRef<number | null>(null);
  const isJumpingRef = useRef(false);
  const menuTriggerRef = useRef<HTMLElement | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);

  // Batch follow-along scrolling into one write per frame. Streaming tokens can
  // arrive faster than the browser paints, which otherwise makes the view jump.
  const scrollToBottom = useCallback(() => {
    scrollFrameRef.current = null;
    const element = containerRef.current;
    if (!element || !stickToBottomRef.current) return;
    element.scrollTop = element.scrollHeight;
    onJumpVisibilityChange(false);
  }, [onJumpVisibilityChange]);

  const scheduleScrollToBottom = useCallback(() => {
    if (scrollFrameRef.current !== null) return;
    scrollFrameRef.current = window.requestAnimationFrame(() => scrollToBottom());
  }, [scrollToBottom]);

  // Only follow new output while the user is at the bottom. A small tolerance
  // keeps programmatic scrolls from turning off follow-along, while any real
  // scroll away from the bottom hands control back to the user.
  const handleScroll = () => {
    const element = containerRef.current;
    if (!element) return;
    const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
    if (distanceFromBottom <= 24) {
      stickToBottomRef.current = true;
      onJumpVisibilityChange(false);
    } else if (!isJumpingRef.current) {
      stickToBottomRef.current = false;
      onJumpVisibilityChange(distanceFromBottom > 160);
    }

    element.classList.add('assistant-chat__messages--scrolling');
    if (scrollbarTimeoutRef.current !== null) window.clearTimeout(scrollbarTimeoutRef.current);
    scrollbarTimeoutRef.current = window.setTimeout(() => {
      element.classList.remove('assistant-chat__messages--scrolling');
      scrollbarTimeoutRef.current = null;
    }, 700);
  };

  useEffect(
    () => () => {
      if (scrollFrameRef.current !== null) window.cancelAnimationFrame(scrollFrameRef.current);
      if (scrollbarTimeoutRef.current !== null) window.clearTimeout(scrollbarTimeoutRef.current);
      if (jumpTimeoutRef.current !== null) window.clearTimeout(jumpTimeoutRef.current);
    },
    [],
  );

  useLayoutEffect(() => {
    scheduleScrollToBottom();
  }, [messages, queuedMessages, streamingMessageId, activity, recovery, checklist, scheduleScrollToBottom]);

  const isLiveRef = useRef(streamingMessageId !== null || hasActivity);
  useEffect(() => {
    isLiveRef.current = streamingMessageId !== null || hasActivity;
  }, [streamingMessageId, hasActivity]);

  // Markdown, thinking panels and tool groups can change height after a token
  // lands. Keep following as the inner content grows during a live response,
  // but avoid snapping the scroll position when a user toggles disclosures at rest.
  useEffect(() => {
    const inner = innerRef.current;
    if (!inner || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (isLiveRef.current) {
        scheduleScrollToBottom();
      }
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, [scheduleScrollToBottom]);

  useEffect(() => {
    stickToBottomRef.current = true;
    scheduleScrollToBottom();
  }, [followSignal, scheduleScrollToBottom]);

  const jumpToLatest = useCallback(() => {
    const element = containerRef.current;
    if (!element) return;
    stickToBottomRef.current = true;
    isJumpingRef.current = true;
    onJumpVisibilityChange(false);
    if (jumpTimeoutRef.current !== null) window.clearTimeout(jumpTimeoutRef.current);
    element.scrollTo({
      top: element.scrollHeight,
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
    if (prefersReducedMotion) {
      isJumpingRef.current = false;
      return;
    }
    jumpTimeoutRef.current = window.setTimeout(() => {
      isJumpingRef.current = false;
      jumpTimeoutRef.current = null;
      const current = containerRef.current;
      if (!current) return;
      const distance = current.scrollHeight - current.scrollTop - current.clientHeight;
      stickToBottomRef.current = distance <= 24;
      onJumpVisibilityChange(distance > 160);
    }, 600);
  }, [onJumpVisibilityChange, prefersReducedMotion]);

  useImperativeHandle(ref, () => ({ jumpToLatest }), [jumpToLatest]);

  const lastMenuIdRef = useRef<number | null>(null);
  const closeMenu = useCallback(() => onOpenMenuChange(null), [onOpenMenuChange]);

  useEffect(() => {
    if (openMenuId !== null) {
      lastMenuIdRef.current = openMenuId;
      return;
    }
    if (lastMenuIdRef.current !== null) {
      menuTriggerRef.current?.focus();
      lastMenuIdRef.current = null;
    }
  }, [openMenuId]);

  useDismiss(null, closeMenu, {
    enabled: openMenuId !== null,
    escape: true,
    isInside: (target) => {
      const menu = document.querySelector('.assistant-chat__menu');
      const chevron = menuTriggerRef.current;
      return Boolean(menu?.contains(target) || chevron?.contains(target));
    },
  });

  useLayoutEffect(() => {
    if (openMenuId === null) return;
    const container = containerRef.current;
    const trigger = container?.querySelector<HTMLElement>(`[data-menu-id="${openMenuId}"]`);
    menuTriggerRef.current = trigger ?? null;
    const place = () => {
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = 180;
      const estimatedHeight = 140;
      const top =
        rect.bottom + estimatedHeight + 8 > window.innerHeight
          ? Math.max(8, rect.top - estimatedHeight - 8)
          : rect.bottom + 6;
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
      setMenuPosition({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    container?.addEventListener('scroll', place, { passive: true });
    return () => {
      window.removeEventListener('resize', place);
      container?.removeEventListener('scroll', place);
    };
  }, [openMenuId]);

  useEffect(() => {
    if (openMenuId === null) return;
    const frame = window.requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>('.assistant-chat__menu-item')?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [openMenuId]);

  return (
    <div className="assistant-chat__viewport">
      <div
        className="assistant-chat__messages"
        ref={containerRef}
        onScroll={handleScroll}
        role="log"
        aria-live="off"
        aria-busy={streamingMessageId !== null || hasActivity}
      >
        <div className="assistant-chat__messages-inner" ref={innerRef}>
        {checklist && <ChecklistPanel checklist={checklist} />}
        {messages.length === 0 && (
          <div className="assistant-chat__empty-state" role="status">
            <h3>Start a conversation</h3>
            <p>Ask a question or describe a task. Iris will stream the response here.</p>
          </div>
        )}
        {messages.map((message) => {
          const isStreaming = streamingMessageId === message.id;
          const isLatestAssistant =
            message.role === 'assistant' && messages[messages.length - 1]?.id === message.id;
          const displayedDurationMs = isStreaming ? message.liveDurationMs : message.durationMs;
          const tokensPerSecond = isStreaming
            ? message.liveTokensPerSecond
            : message.durationMs
              ? message.content.split(/\s+/).filter(Boolean).length / (message.durationMs / 1000)
              : undefined;
          const displayedCreditCost = isStreaming
            ? message.liveCreditCost
            : message.creditCost;
          const isEstimate = isStreaming || Boolean(message.interrupted) || Boolean(message.error);
          const events = compactionsByAfterMessageId.get(message.id) ?? [];

          return (
            <Fragment key={message.id}>
              {events.map((event, index) => (
                <CompactionDivider
                  key={`${event.compactedThroughMessageId}-${event.createdAt}-${event.beforeTokens}-${event.afterTokens}-${index}`}
                  event={event}
                />
              ))}
              <div
                className={`assistant-chat__message assistant-chat__message--${message.role}`}
              >
                {message.role === 'user' ? (
                  <div className="assistant-chat__user-wrap">
                    {message.attachments && message.attachments.length > 0 && (
                      <div className="assistant-chat__message-attachments" aria-label="Attachments">
                        {message.attachments.map((attachment) => {
                          const Icon = messageAttachmentIcon(attachment.mimeType);
                          return (
                            <div key={attachment.id} className="assistant-chat__message-attachment">
                              <span className="assistant-chat__message-attachment-icon" aria-hidden="true">
                                <Icon size={14} strokeWidth={1.75} />
                              </span>
                              <span className="assistant-chat__message-attachment-meta">
                                <span className="assistant-chat__message-attachment-name">{attachment.name}</span>
                                <span className="assistant-chat__message-attachment-type">
                                  {messageAttachmentTypeLabel(attachment.mimeType, attachment.name)}
                                </span>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="assistant-chat__user-row">
                      <button
                        type="button"
                        data-menu-id={message.id}
                        className={`assistant-chat__chevron ${openMenuId === message.id ? 'assistant-chat__chevron--open' : ''}`}
                        onClick={() => onOpenMenuChange(openMenuId === message.id ? null : message.id)}
                        aria-label="Message options"
                        aria-haspopup="menu"
                        aria-expanded={openMenuId === message.id}
                      >
                        <IconChevronDown aria-hidden="true" size={14} strokeWidth={2} />
                      </button>
                      {message.content && <div className="assistant-chat__bubble">{message.content}</div>}
                    </div>
                  </div>
                ) : (
                  <div className="assistant-chat__assistant-wrap">
                    {message.thinking && message.thinking.length > 0 && (
                      <ThinkingPanel steps={message.thinking} streaming={isStreaming} />
                    )}
                    {renderMessageContent(message, isStreaming, userCountry, onToolPermission)}
                    {activeQuestion?.messageId === message.id && onToolAnswer && (
                      <UserQuestionCard
                        question={activeQuestion.question}
                        disabled={!isStreaming}
                        onSubmit={(answers, customAnswer) =>
                          onToolAnswer(activeQuestion.toolId, answers, customAnswer)
                        }
                      />
                    )}
                    {message.error && <p className="assistant-chat__error" role="alert">{message.error}</p>}
                    {message.interrupted && (
                      <p className="assistant-chat__interrupted">You interrupted this response.</p>
                    )}
                    {activity && isLatestAssistant && (
                      <ActivityStatusRow
                        activity={activity}
                        recovery={recovery}
                        now={now}
                        onRetry={onRetryRecovery}
                      />
                    )}
                    {!message.safetyNotice && !(!message.content && !(message.tools && message.tools.length) && !isStreaming) && (
                      <div className="assistant-chat__toolbar">
                      <button
                        type="button"
                        className={`assistant-chat__tool ${message.feedback === 'like' ? 'assistant-chat__tool--active' : ''}`}
                        onClick={() => onFeedback(message.id, 'like')}
                        aria-label="Like response"
                        aria-pressed={message.feedback === 'like'}
                        disabled={isStreaming}
                      >
                        {message.feedback === 'like' ? (
                          <IconThumbUpFilled aria-hidden="true" size={15} strokeWidth={1.75} />
                        ) : (
                          <IconThumbUp aria-hidden="true" size={15} strokeWidth={1.75} />
                        )}
                      </button>
                      <button
                        type="button"
                        className={`assistant-chat__tool ${message.feedback === 'dislike' ? 'assistant-chat__tool--active' : ''}`}
                        onClick={() => onFeedback(message.id, 'dislike')}
                        aria-label="Dislike response"
                        aria-pressed={message.feedback === 'dislike'}
                        disabled={isStreaming}
                      >
                        {message.feedback === 'dislike' ? (
                          <IconThumbDownFilled aria-hidden="true" size={15} strokeWidth={1.75} />
                        ) : (
                          <IconThumbDown aria-hidden="true" size={15} strokeWidth={1.75} />
                        )}
                      </button>
                      {isLatestAssistant && !isStreaming && (
                        <button
                          type="button"
                          className="assistant-chat__tool"
                          onClick={() => onRegenerate(message.id)}
                          aria-label="Regenerate response"
                        >
                          <IconRefresh aria-hidden="true" size={15} strokeWidth={1.75} />
                        </button>
                      )}
                      <button
                        type="button"
                        className={`assistant-chat__tool assistant-chat__tool--copy ${copiedId === message.id ? 'assistant-chat__tool--copied' : ''}`}
                        onClick={() => onCopy(message.id, message.content)}
                        aria-label={copiedId === message.id ? 'Copied' : 'Copy response'}
                      >
                        <span className="assistant-chat__copy-icons">
                          <IconCopy aria-hidden="true" size={15} strokeWidth={1.75} className="assistant-chat__copy-icon" />
                          <IconCopyCheck aria-hidden="true" size={15} strokeWidth={1.75} className="assistant-chat__copied-icon" />
                        </span>
                      </button>
                      <span className="assistant-chat__meta">
                        <span className="sr-only">
                          {isEstimate
                            ? 'Live estimate. Credits are not settled yet.'
                            : 'Settled response details.'}
                        </span>
                        <span title={isStreaming ? 'Model variant in use' : 'Model variant used'}>
                          {getAssistantData(message.variant ?? fallbackVariant).variantLabel}
                          {isStreaming ? ' (draft)' : ''}
                        </span>
                        <span title={isEstimate ? 'Estimated elapsed time' : 'Total time'}>
                          {isEstimate ? '~' : ''}{formatDuration(displayedDurationMs)}
                        </span>
                        <span title={isEstimate ? 'Estimated tokens per second' : 'Average tokens per second'}>
                          {tokensPerSecond == null
                            ? '— tok/s'
                            : `${tokensPerSecond.toFixed(1)} tok/s`}
                        </span>
                        {displayedCreditCost != null && (
                          <span
                            title={
                              isEstimate
                                ? 'Estimated credits for this draft; not a settled charge'
                                : 'Credits charged for this response'
                            }
                          >
                            {isEstimate ? '~' : ''}{formatCreditCost(displayedCreditCost)}
                            {isEstimate ? ' est.' : ''}
                          </span>
                        )}
                      </span>
                    </div>
                    )}
                  </div>
                )}
              </div>
            </Fragment>
          );
        })}
          {(compactionsByAfterMessageId.get(null) ?? []).map((event, index) => (
            <CompactionDivider
              key={`${event.compactedThroughMessageId}-${event.createdAt}-${event.beforeTokens}-${event.afterTokens}-${index}`}
              event={event}
            />
          ))}
          {queuedMessages.map((queued, index) => (
            <div
              key={`queued-${index}`}
              className="assistant-chat__message assistant-chat__message--user assistant-chat__message--queued"
            >
              <div className="assistant-chat__user-wrap">
                {queued.attachments.length > 0 && (
                  <div className="assistant-chat__message-attachments" aria-label="Queued attachments">
                    {queued.attachments.map((attachment) => {
                      const Icon = messageAttachmentIcon(attachment.mimeType);
                      return (
                        <div key={attachment.id} className="assistant-chat__message-attachment">
                          <span className="assistant-chat__message-attachment-icon" aria-hidden="true">
                            <Icon size={14} strokeWidth={1.75} />
                          </span>
                          <span className="assistant-chat__message-attachment-meta">
                            <span className="assistant-chat__message-attachment-name">{attachment.name}</span>
                            <span className="assistant-chat__message-attachment-type">
                              {messageAttachmentTypeLabel(attachment.mimeType, attachment.name)}
                            </span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {queued.text && <div className="assistant-chat__bubble">{queued.text}</div>}
              </div>
              <div className="assistant-chat__queued-row">
                <span className="assistant-chat__queued-label">Queued</span>
                <div className="assistant-chat__queued-actions">
                  <button
                    type="button"
                    onClick={() => onMoveQueued(index, -1)}
                    disabled={index === 0}
                    aria-label="Move queued message earlier"
                  >
                    <IconArrowUp aria-hidden="true" size={12} strokeWidth={2} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveQueued(index, 1)}
                    disabled={index === queuedMessages.length - 1}
                    aria-label="Move queued message later"
                  >
                    <IconArrowDown aria-hidden="true" size={12} strokeWidth={2} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveQueued(index)}
                    aria-label="Remove queued message"
                  >
                    <IconX aria-hidden="true" size={12} strokeWidth={2} />
                  </button>
                </div>
              </div>
            </div>
          ))}
          {activity && messages[messages.length - 1]?.role !== 'assistant' && (
            <ActivityStatusRow
              activity={activity}
              recovery={recovery}
              now={now}
              onRetry={onRetryRecovery}
            />
          )}
        </div>
      </div>
      {openMenuId !== null &&
        (() => {
          const menuMessage = messages.find((message) => message.id === openMenuId);
          if (!menuMessage) return null;
          return createPortal(
            <div
              className="assistant-chat__menu assistant-chat__menu--portal"
              style={{
                top: menuPosition?.top ?? -9999,
                left: menuPosition?.left ?? -9999,
              }}
              role="menu"
            >
              <div className="assistant-chat__menu-time">
                {formatMessageTime(menuMessage.createdAt)}
              </div>
              <button
                type="button"
                role="menuitem"
                className="assistant-chat__menu-item"
                onClick={() => {
                  onUndo(menuMessage.id);
                  closeMenu();
                }}
              >
                <IconArrowBackUp aria-hidden="true" size={14} strokeWidth={2} />
                <span>Undo</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="assistant-chat__menu-item"
                onClick={() => {
                  void onCopy(menuMessage.id, menuMessage.content);
                  closeMenu();
                }}
              >
                <IconCopy aria-hidden="true" size={14} strokeWidth={2} />
                <span>Copy message</span>
              </button>
            </div>,
            document.body,
          );
        })()}
    </div>
  );
  },
);
