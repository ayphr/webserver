import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ASSISTANT_ATTACHMENT_MAX_FILES,
  ASSISTANT_ATTACHMENT_MAX_FILE_BYTES,
  ASSISTANT_ATTACHMENT_MAX_TOTAL_BYTES,
  ASSISTANT_VARIANTS,
  estimateStreamingCredits,
  groupAssistantTools,
  type AssistantChat,
  type AssistantContextUsage,
  type AssistantMessageAttachment,
  type AssistantState,
  type AssistantThinkingStep,
  type AssistantToolCall,
  type AssistantToolPermissionDecision,
  type AssistantToolResult,
  type AssistantUserQuestion,
  type AssistantVariant,
} from '@common';
import irisAnimation from '../../assets/animations/iris.webm';
import { AssistantStreamClient, OrderedTokenBuffer } from '../../lib/assistantStream';
import { api } from '../../lib/api';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { ConfirmDialog } from '../common';
import { AssistantComposer } from './AssistantComposer';
import { buildFallbackContextUsage, getCompactDisabledReason } from './contextUsage';
import { ContextGauge } from './ContextGauge';
import { Link } from 'react-router-dom';
import { AssistantMessages, type AssistantMessagesHandle } from './AssistantMessages';
import { AssistantToolbar } from './AssistantToolbar';
import type {
  AssistantChatAction,
  AssistantRunActivity,
  AssistantRunStatus,
  AssistantStreamRecovery,
  LiveAssistantMessage,
  QueuedAssistantMessage,
} from './types';
import type { AssistantController } from './useAssistantState';
import { createChatTitle, createId, mergeById, toPersistableMessage } from './utils';
import './AssistantInput.css';

export interface AssistantInputProps {
  placeholder?: string;
  className?: string;
  availableVariants?: AssistantVariant[];
  username?: string;
  userCountry?: string;
  defaultVariant?: AssistantVariant;
  dataShared?: boolean;
  sendShortcut?: 'enter' | 'shift-enter';
  assistant: AssistantController;
  activity?: AssistantRunActivity;
  onRunActivityChange?: (chatId: string, activity: AssistantRunActivity | null) => void;
  chatAction?: AssistantChatAction | null;
  onChatCreated?: (chatId: string) => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
  suggestionsEnabled?: boolean;
}

const CHAT_SUBTITLE_TEXTS = (displayName: string) => [
  `What should we tackle, ${displayName}?`,
  'How can I help?',
  'Ready when you are.',
  'Let’s get to work.',
  'Ask me anything.',
  'What’s the plan today?',
  'Let’s make progress.',
  'How can I support you?',
  'What are we solving?',
  'Let’s get started.',
  'What’s on your agenda?',
  'Need a hand with something?',
  'Let’s dive in.',
  'What would you like to explore?',
  'Let’s turn data into answers.',
  'What can Iris do for you?',
  'Where should we begin?',
  'Let’s make today productive.',
  'What’s the next big question?',
  'I’m here to help.',
  'Let’s uncover some insights.',
  'What would you like to learn?',
  'Ready to explore your data?',
  'Let’s get things done.',
  'What’s on your mind?',
  'How can Iris assist?',
  'Let’s find the answer together.',
  'What should we focus on?',
  'Let’s take a look.',
  'What’s the challenge today?',
  'Let’s get to the bottom of it.',
  'How can I make things easier?',
  'What are we curious about?',
  'Let’s start something new.',
];

const TASK_SUBTITLE_TEXTS = (displayName: string) => [
  `What are we building, ${displayName}?`,
  'Let’s think long-term.',
  'Give me the big picture.',
  'Let’s break it down.',
  'What’s the end goal?',
  'Ready for a deep dive.',
  'Let’s map out the work.',
  'What should we tackle first?',
  'Tell me about the project.',
  'Let’s plan the next steps.',
  'Where are we headed?',
  'Let’s work through it together.',
  'What needs to get done?',
  'Let’s make a plan.',
  'What’s the real challenge?',
  'Let’s connect the dots.',
  'Think bigger with me.',
  'What does success look like?',
  'Let’s get strategic.',
  'I’m ready for the details.',
  'Let’s solve something complex.',
  'What’s the roadmap?',
  'Let’s dig deeper.',
  'Where should we start?',
  'Let’s build something great.',
  'What’s the scope?',
  'Let’s take it step by step.',
  'What’s the vision?',
  'Let’s see it through.',
  'What are we aiming for?',
  'Let’s lay the groundwork.',
  'Where do you want to go?',
  'Let’s make it happen.',
  'What’s the long game?',
];

const createShuffledOrder = (length: number, excludeFirst?: number): number[] => {
  const order = Array.from({ length }, (_, index) => index);
  for (let index = length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [order[index], order[randomIndex]] = [order[randomIndex], order[index]];
  }
  if (excludeFirst !== undefined && length > 1 && order[0] === excludeFirst) {
    [order[0], order[1]] = [order[1], order[0]];
  }
  return order;
};

const NEW_CHAT_DRAFT_KEY = '__new_chat__';
const DRAFT_STORAGE_KEY = 'ayphr.assistant.drafts.v1';

const loadChatDrafts = (): Map<string, string> => {
  if (typeof window === 'undefined') return new Map();
  try {
    const raw = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return new Map();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return new Map();
    const drafts = new Map<string, string>();
    for (const [key, draft] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof draft === 'string' && draft) drafts.set(key, draft);
    }
    return drafts;
  } catch {
    return new Map();
  }
};

const persistChatDrafts = (drafts: Map<string, string>) => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(Object.fromEntries(drafts)));
  } catch {
    // Storage can be unavailable or full; drafts simply stop persisting.
  }
};

export const AssistantInput = ({
  placeholder = 'Ask Iris',
  className = '',
  availableVariants = ASSISTANT_VARIANTS,
  username,
  userCountry,
  defaultVariant,
  dataShared = true,
  sendShortcut = 'enter',
  assistant,
  activity,
  onRunActivityChange,
  chatAction = null,
  onChatCreated,
  onToggleSidebar,
  isSidebarOpen = false,
  suggestionsEnabled = true,
}: AssistantInputProps) => {
  const displayName = username?.trim() || 'there';
  const prefersReducedMotion = usePrefersReducedMotion();
  const { state } = assistant;
  const subtitles =
    state.activeMode === 'task'
      ? TASK_SUBTITLE_TEXTS(displayName)
      : CHAT_SUBTITLE_TEXTS(displayName);
  const updateAssistant = assistant.update;

  const [chatDrafts] = useState<Map<string, string>>(loadChatDrafts);
  const chatDraftsRef = useRef(chatDrafts);

  const [value, setValue] = useState(
    () => chatDrafts.get(state.activeChatId ?? NEW_CHAT_DRAFT_KEY) ?? '',
  );
  const fallbackVariant = availableVariants.includes('standard')
    ? 'standard'
    : (availableVariants[0] ?? 'nano');
  const initialVariant =
    defaultVariant && availableVariants.includes(defaultVariant) ? defaultVariant : fallbackVariant;
  const [variant, setVariant] = useState<AssistantVariant>(initialVariant);
  const [draftAttachments, setDraftAttachments] = useState<AssistantMessageAttachment[]>([]);
  const [messages, setMessages] = useState<LiveAssistantMessage[]>(() => {
    const chat = state.chats.find((item) => item.id === state.activeChatId);
    return chat?.messages ?? [];
  });
  const safetyLocked = messages.some((message) => Boolean(message.safetyNotice));
  const safetyNotice = [...messages].reverse().find((message) => message.safetyNotice)?.safetyNotice;
  const safetyReason =
    safetyNotice === 'crisis'
      ? 'Iris paused the answer to share crisis-support resources.'
      : safetyNotice === 'csam'
        ? 'Iris paused the answer to protect child safety.'
        : 'Iris could not answer this request safely (violence, threats, abuse, sexual harm, or anything involving children).';
  const [isGenerating, setIsGenerating] = useState(false);
  const [recovery, setRecovery] = useState<AssistantStreamRecovery | undefined>(undefined);
  const [streamingMessageId, setStreamingMessageId] = useState<number | null>(null);
  const [subtitleSequence, setSubtitleSequence] = useState(() => ({
    mode: state.activeMode,
    order: createShuffledOrder(subtitles.length),
    position: 0,
    cycle: 0,
  }));
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [queuedMessages, setQueuedMessages] = useState<QueuedAssistantMessage[]>([]);
  const [followSignal, setFollowSignal] = useState(0);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [promptSuggestion, setPromptSuggestion] = useState<string | null>(null);
  const [contextUsage, setContextUsage] = useState<AssistantContextUsage | undefined>();
  const [isCompacting, setIsCompacting] = useState(false);
  const [activeQuestion, setActiveQuestion] = useState<{
    messageId: number;
    toolId: string;
    question: AssistantUserQuestion;
  } | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [confirmUndoSafety, setConfirmUndoSafety] = useState(false);

  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const assistantMessagesRef = useRef<AssistantMessagesHandle>(null);
  const introRef = useRef<HTMLDivElement>(null);
  const composerBoxRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef(messages);
  const currentChatIdRef = useRef(state.activeChatId);
  const queuedMessagesRef = useRef<QueuedAssistantMessage[]>([]);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const serverRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recoveryRef = useRef<AssistantStreamRecovery | undefined>(undefined);
  const streamClientRef = useRef<AssistantStreamClient | null>(null);
  const streamRequestIdRef = useRef<string | null>(null);
  const streamGenerationRef = useRef(0);
  const streamMessageIdRef = useRef<number | null>(null);
  const streamStartRef = useRef<number | null>(null);
  const runStartedAtRef = useRef<number | null>(null);
  const runChatIdRef = useRef<string | null>(null);
  const activeToolStartRef = useRef<{ id: string; startedAt: number } | null>(null);
  const safetyTerminatedRequestRef = useRef<string | null>(null);
  const safetyLockedRef = useRef(safetyLocked);
  const tokenBufferRef = useRef(new OrderedTokenBuffer());
  const announcementSequenceRef = useRef(0);
  const compactRequestRef = useRef<{ id: string; estimateOnly: boolean } | null>(null);
  const contextUsageRef = useRef<AssistantContextUsage | undefined>(undefined);
  const questionRequestIdRef = useRef<string | null>(null);
  const processQueueRef = useRef<() => void>(() => {});
  const nextIdRef = useRef(messages.reduce((max, message) => Math.max(max, message.id), 0) + 1);

  useEffect(() => {
    const drafts = chatDraftsRef.current;
    const key = currentChatIdRef.current ?? NEW_CHAT_DRAFT_KEY;
    if (value) drafts.set(key, value);
    else drafts.delete(key);
    persistChatDrafts(drafts);
  }, [value]);

  // Catch active-chat changes that bypass the open/new handlers (deletion,
  // memories route, legacy URL sync) so drafts stay with the right chat.
  useEffect(() => {
    if (state.activeChatId === currentChatIdRef.current) return;
    const drafts = chatDraftsRef.current;
    const previousKey = currentChatIdRef.current ?? NEW_CHAT_DRAFT_KEY;
    const previousChatExists =
      previousKey === NEW_CHAT_DRAFT_KEY || state.chats.some((chat) => chat.id === previousKey);
    if (value && previousChatExists) drafts.set(previousKey, value);
    else drafts.delete(previousKey);
    currentChatIdRef.current = state.activeChatId;
    persistChatDrafts(drafts);
    setValue(drafts.get(state.activeChatId ?? NEW_CHAT_DRAFT_KEY) ?? '');
  }, [state.activeChatId, state.chats, value]);

  const reportRunActivity = (
    status: AssistantRunStatus,
    details: Partial<AssistantRunActivity> = {},
  ) => {
    const chatId = currentChatIdRef.current;
    if (!chatId) return;
    const startedAt = runStartedAtRef.current ?? Date.now();
    runStartedAtRef.current = startedAt;
    runChatIdRef.current = chatId;
    onRunActivityChange?.(chatId, { chatId, startedAt, status, ...details });
  };

  const clearRunActivity = (chatId = runChatIdRef.current) => {
    if (!chatId) return;
    onRunActivityChange?.(chatId, null);
    if (runChatIdRef.current === chatId) {
      runStartedAtRef.current = null;
      runChatIdRef.current = null;
    }
  };

  const isChat = messages.length > 0;
  const activeChat = state.chats.find((item) => item.id === state.activeChatId);
  const fallbackContextUsage = useMemo(
    () =>
      buildFallbackContextUsage({
        chat: activeChat,
        messages,
        chatId: state.activeChatId,
        variant,
      }),
    [activeChat, messages, state.activeChatId, variant],
  );
  const displayedContextUsage = contextUsage ?? fallbackContextUsage;
  const compactDisabledReason = getCompactDisabledReason({ chat: activeChat, messages });
  const isChatView = state.activeChatId !== null;
  const toolbarFolderId = isChatView ? (activeChat?.folderId ?? null) : state.activeFolderId;
  const toolbarMode = isChatView ? (activeChat?.mode ?? state.activeMode) : state.activeMode;
  const currentSubtitle = subtitles[subtitleSequence.order[subtitleSequence.position] ?? 0] ?? '';

  const handleOpenMenuChange = useCallback((id: number | null) => setOpenMenuId(id), []);
  const handleJumpToLatest = useCallback(() => {
    assistantMessagesRef.current?.jumpToLatest();
    setShowJumpToLatest(false);
  }, []);

  const commitMessages = useCallback(
    (updater: (previous: LiveAssistantMessage[]) => LiveAssistantMessage[]) => {
      setMessages((previous) => {
        const next = updater(previous);
        messagesRef.current = next;
        return next;
      });
    },
    [],
  );

  const persistMessages = useCallback(
    (chatId: string | null, nextMessages: LiveAssistantMessage[]) => {
      if (!chatId) return;
      updateAssistant((current) => ({
        ...current,
        chats: current.chats.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                messages: nextMessages.map(toPersistableMessage),
                updatedAt: Date.now(),
              }
            : chat,
        ),
      }));
    },
    [updateAssistant],
  );

  // A zero-width suffix forces React to update the live region even when the
  // same event repeats; screen readers ignore the character itself.
  const announce = useCallback((text: string) => {
    announcementSequenceRef.current += 1;
    const suffix = announcementSequenceRef.current % 2 === 0 ? '\u200b' : '';
    setAnnouncement(`${text}${suffix}`);
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    safetyLockedRef.current = safetyLocked;
  }, [safetyLocked]);

  useEffect(() => {
    if (!availableVariants.includes(variant)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setVariant(fallbackVariant);
    }
  }, [availableVariants, fallbackVariant, variant]);

  // Restart the rotation after a task/chat switch so the first subtitle gets a full turn.
  useEffect(() => {
    if (prefersReducedMotion) return;
    const id = setInterval(() => {
      if (document.hidden) return;
      setSubtitleSequence((current) => {
        const nextPosition = current.position + 1;
        if (nextPosition < current.order.length) {
          return { ...current, position: nextPosition };
        }
        return {
          mode: current.mode,
          order: createShuffledOrder(current.order.length, current.order[current.order.length - 1]),
          position: 0,
          cycle: current.cycle + 1,
        };
      });
    }, 4000);
    return () => clearInterval(id);
  }, [prefersReducedMotion, subtitleSequence.mode]);

  useEffect(() => {
    if (subtitleSequence.mode === state.activeMode) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSubtitleSequence({
      mode: state.activeMode,
      order: createShuffledOrder(subtitles.length),
      position: 0,
      cycle: 0,
    });
  }, [state.activeMode, subtitles.length, subtitleSequence.mode]);

  useEffect(() => {
    const chatId = state.activeChatId;
    if (isGenerating) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShowJumpToLatest(false);
    const chat = state.chats.find((item) => item.id === chatId);
    currentChatIdRef.current = chatId;
    safetyLockedRef.current = (chat?.messages ?? []).some((message) => Boolean(message.safetyNotice));
    setContextUsage(undefined);
    contextUsageRef.current = undefined;
    setActiveQuestion(null);
    questionRequestIdRef.current = null;
    nextIdRef.current = Math.max(
      nextIdRef.current,
      (chat?.messages ?? []).reduce((max, message) => Math.max(max, message.id), 0) + 1,
    );
    commitMessages(() => chat?.messages ?? []);

    const pendingCompact = compactRequestRef.current;
    if (pendingCompact?.estimateOnly) {
      compactRequestRef.current = null;
    }
    if (!chatId) {
      setIsCompacting(false);
    } else {
      const requestId = createId();
      compactRequestRef.current = { id: requestId, estimateOnly: true };
      getStreamClient().compact(requestId, chatId, variant, true);
    }
    // Sync only when opening or leaving a chat; message content is persisted by the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activeChatId, variant]);

  useEffect(() => {
    if (isChat || prefersReducedMotion) return;
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = 0;
    void video.play().catch(() => {
      // Autoplay can be blocked; the muted video element will still display its first frame.
    });
  }, [isChat, prefersReducedMotion, state.activeMode]);

  const setQueue = (next: QueuedAssistantMessage[]) => {
    queuedMessagesRef.current = next;
    setQueuedMessages(next);
  };

  const enqueueMessage = (message: QueuedAssistantMessage) => {
    setQueue([...queuedMessagesRef.current, message]);
  };

  const dequeueMessage = () => {
    const [next, ...rest] = queuedMessagesRef.current;
    setQueue(rest);
    return next;
  };

  const removeQueuedMessage = (index: number) => {
    setQueue(queuedMessagesRef.current.filter((_, itemIndex) => itemIndex !== index));
  };

  const moveQueuedMessage = (index: number, direction: -1 | 1) => {
    const next = [...queuedMessagesRef.current];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
    setQueue(next);
  };

  const takeStreamDuration = () => {
    const started = streamStartRef.current;
    streamStartRef.current = null;
    return started === null ? undefined : Math.max(1, Date.now() - started);
  };

  const cancelStream = () => {
    clearServerRefresh();
    clearRunActivity();
    recoveryRef.current = undefined;
    setRecovery(undefined);
    streamGenerationRef.current += 1;
    tokenBufferRef.current.reset();
    setActiveQuestion(null);
    questionRequestIdRef.current = null;
    const requestId = streamRequestIdRef.current;
    const messageId = streamMessageIdRef.current;
    if (requestId) streamClientRef.current?.cancel(requestId);
    streamRequestIdRef.current = null;
    safetyTerminatedRequestRef.current = null;
    streamMessageIdRef.current = null;
    streamStartRef.current = null;
    if (messageId !== null) {
      commitMessages((previous) =>
        previous.map((m) =>
          m.id === messageId
            ? {
                ...m,
                liveDurationMs: undefined,
                liveTokensPerSecond: undefined,
                liveCreditCost: undefined,
                creditCost: m.liveCreditCost,
              }
            : m,
        ),
      );
    }
    setStreamingMessageId(null);
    setIsGenerating(false);
  };

  const appendTokenText = (text: string) => {
    const messageId = streamMessageIdRef.current;
    if (messageId === null) return;

    const elapsedMs = Math.max(1, Date.now() - (streamStartRef.current ?? Date.now()));
    commitMessages((previous) =>
      previous.map((m) => {
        if (m.id !== messageId) return m;
        const content = m.content + text;
        const tokenCount = content.split(/\s+/).filter(Boolean).length;
        const usage = contextUsageRef.current;
        return {
          ...m,
          content,
          liveDurationMs: elapsedMs,
          liveTokensPerSecond: tokenCount / (elapsedMs / 1000),
          liveCreditCost: usage
            ? estimateStreamingCredits(usage.modelId, usage.usedTokens, content)
            : undefined,
        };
      }),
    );
  };

  const handleStreamToken = (requestId: string, token: string, index?: number) => {
    if (requestId !== streamRequestIdRef.current) return;
    if (safetyTerminatedRequestRef.current === requestId) return;
    const ready = tokenBufferRef.current.push(token, index);
    if (ready.length === 0) return;
    appendTokenText(ready.join(''));
  };

  const handleStreamThinking = (requestId: string, step: AssistantThinkingStep) => {
    if (requestId !== streamRequestIdRef.current) return;
    const messageId = streamMessageIdRef.current;
    if (messageId === null) return;
    commitMessages((previous) =>
      previous.map((m) =>
        m.id === messageId && m.role === 'assistant'
          ? { ...m, thinking: mergeById(m.thinking, step) }
          : m,
      ),
    );
  };

  const handleStreamSafety = (requestId: string, notice: 'refusal' | 'crisis' | 'csam') => {
    if (requestId !== streamRequestIdRef.current) return;
    const messageId = streamMessageIdRef.current;
    if (messageId === null) return;

    safetyTerminatedRequestRef.current = requestId;
    safetyLockedRef.current = true;
    tokenBufferRef.current.reset();
    setQueue([]);
    announce('Iris stopped this response for safety reasons.');
    commitMessages((previous) =>
      previous.map((m) =>
        m.id === messageId && m.role === 'assistant' ? { ...m, safetyNotice: notice } : m,
      ),
    );
  };

  const handleStreamContext = (requestId: string, usage: AssistantContextUsage) => {
    if (usage.chatId && usage.chatId !== currentChatIdRef.current) return;
    setContextUsage(usage);
    contextUsageRef.current = usage;
    const pendingCompact = compactRequestRef.current;
    if (pendingCompact && requestId === pendingCompact.id) {
      compactRequestRef.current = null;
      setIsCompacting(false);
      if (!pendingCompact.estimateOnly) {
        void refreshAndReconcile(currentChatIdRef.current);
      }
    }
  };

  const handleCompactContext = () => {
    const chatId = currentChatIdRef.current;
    if (!chatId || compactRequestRef.current || compactDisabledReason) return;
    const requestId = createId();
    compactRequestRef.current = { id: requestId, estimateOnly: false };
    setIsCompacting(true);
    getStreamClient().compact(requestId, chatId, variant);
  };

  const handleStreamTool = (requestId: string, tool: AssistantToolCall) => {
    if (requestId !== streamRequestIdRef.current) return;
    const messageId = streamMessageIdRef.current;
    if (messageId === null) return;
    if (tool.status === 'awaiting_permission') {
      activeToolStartRef.current = null;
      reportRunActivity('needs_approval');
    } else if (tool.status === 'running') {
      if (activeToolStartRef.current?.id !== tool.id) {
        activeToolStartRef.current = { id: tool.id, startedAt: Date.now() };
      }
      reportRunActivity('waiting_tool', {
        waitingStartedAt: activeToolStartRef.current.startedAt,
      });
    } else {
      activeToolStartRef.current = null;
      reportRunActivity('working');
    }
    commitMessages((previous) =>
      previous.map((m) => {
        if (m.id !== messageId || m.role !== 'assistant') return m;
        const offset = m.content.length;
        const toolWithOffset = { ...tool, contentOffset: offset };
        const tools = mergeById(m.tools, toolWithOffset);
        return { ...m, tools, toolGroups: groupAssistantTools(tools) };
      }),
    );
  };

  const handleToolPermissionRequest = (requestId: string, tool: AssistantToolCall) => {
    handleStreamTool(requestId, tool);
  };

  const handleToolPermission = (toolId: string, decision: AssistantToolPermissionDecision) => {
    const requestId = streamRequestIdRef.current;
    if (!requestId) return;

    const activeTool = messagesRef.current
      .find((message) => message.id === streamMessageIdRef.current)
      ?.tools?.find((tool) => tool.id === toolId);
    if (decision === 'allow_always' && activeTool) {
      assistant.allowTool(activeTool.name);
    }

    reportRunActivity('working');
    getStreamClient().respondToToolPermission(requestId, toolId, decision);
  };

  const handleStreamToolResult = (
    requestId: string,
    toolId: string,
    result: AssistantToolResult,
  ) => {
    if (requestId !== streamRequestIdRef.current) return;
    const messageId = streamMessageIdRef.current;
    if (messageId === null) return;

    setActiveQuestion((current) => (current?.toolId === toolId ? null : current));
    questionRequestIdRef.current = null;
    activeToolStartRef.current = null;
    reportRunActivity('working');
    commitMessages((previous) =>
      previous.map((message) => {
        if (message.id !== messageId || message.role !== 'assistant') return message;
        const updateTool = (tool: AssistantToolCall): AssistantToolCall =>
          tool.id === toolId
            ? {
                ...tool,
                status: result.status === 'ok' ? 'done' : 'error',
                detail: result.summary,
                error: result.error,
                result,
              }
            : tool;
        return {
          ...message,
          tools: (message.tools ?? []).map(updateTool),
          toolGroups: message.toolGroups?.map((group) => group.map(updateTool)),
        };
      }),
    );
  };

  const handleStreamUserQuestion = (
    requestId: string,
    toolId: string,
    question: AssistantUserQuestion,
  ) => {
    if (requestId !== streamRequestIdRef.current) return;
    const messageId = streamMessageIdRef.current;
    if (messageId === null) return;
    questionRequestIdRef.current = requestId;
    setActiveQuestion({ messageId, toolId, question });
    reportRunActivity('needs_answer');
  };

  const handleToolAnswer = (
    toolId: string,
    answers: Record<string, string>,
    customAnswer?: string,
  ) => {
    const requestId = questionRequestIdRef.current ?? streamRequestIdRef.current;
    if (requestId) {
      getStreamClient().respondToTool(requestId, toolId, answers, customAnswer);
    }
    reportRunActivity('working');
    questionRequestIdRef.current = null;
    setActiveQuestion(null);
  };

  const clearServerRefresh = () => {
    if (serverRefreshTimerRef.current) clearTimeout(serverRefreshTimerRef.current);
    serverRefreshTimerRef.current = null;
  };

  /** Replace local display state with the server's authoritative messages. */
  const reconcileMessages = (
    latest: AssistantState,
    chatId: string | null,
    messageIds?: readonly number[],
  ) => {
    const targetChatId = chatId ?? currentChatIdRef.current;
    if (!targetChatId) return;
    const chat = latest.chats.find((item) => item.id === targetChatId);
    if (!chat) return;
    commitMessages((previous) =>
      previous.map((message) => {
        if (messageIds && !messageIds.includes(message.id)) return message;
        const authoritative = chat.messages.find(
          (item) => item.id === message.id && item.role === message.role,
        );
        // A locally handled safety stop is a UI lock; keep it even if the stored
        // message has not been rewritten by the server yet.
        return authoritative
          ? { ...message, ...authoritative, safetyNotice: message.safetyNotice ?? authoritative.safetyNotice }
          : message;
      }),
    );
  };

  const refreshAndReconcile = async (
    chatId: string | null,
    messageIds?: readonly number[],
    generation = streamGenerationRef.current,
  ) => {
    const latest = await assistant.refresh();
    if (
      generation !== streamGenerationRef.current ||
      streamRequestIdRef.current !== null ||
      (chatId !== null && currentChatIdRef.current !== chatId)
    ) {
      return;
    }
    reconcileMessages(latest, chatId, messageIds);
  };

  /**
   * A disconnected socket only stops the live feed; the server keeps running and
   * persists the final response. Poll the authoritative state until it appears.
   */
  const waitForServerResult = (chatId: string, messageId: number, attempt = 0) => {
    clearServerRefresh();
    const generation = streamGenerationRef.current;
    const delays = [1000, 2000, 4000, 8000, 12000];
    const delay = delays[Math.min(attempt, delays.length - 1)] ?? 12000;
    serverRefreshTimerRef.current = setTimeout(async () => {
      serverRefreshTimerRef.current = null;
      const currentRecovery = recoveryRef.current;
      if (
        !currentRecovery ||
        generation !== streamGenerationRef.current ||
        streamRequestIdRef.current !== null ||
        currentRecovery.chatId !== chatId ||
        currentRecovery.messageId !== messageId
      ) {
        return;
      }
      let latest: AssistantState;
      try {
        latest = await assistant.refresh();
      } catch {
        if (recoveryRef.current?.messageId !== messageId) return;
        const nextRecovery = {
          ...currentRecovery,
          detail: 'Could not reach the server. Still checking for the saved response.',
          retryAvailable: true,
        };
        recoveryRef.current = nextRecovery;
        setRecovery(nextRecovery);
        waitForServerResult(chatId, messageId, attempt + 1);
        return;
      }
      if (
        generation !== streamGenerationRef.current ||
        streamRequestIdRef.current !== null ||
        recoveryRef.current?.messageId !== messageId
      ) {
        return;
      }
      const chat = latest.chats.find((item) => item.id === chatId);
      const result = chat?.messages.find(
        (item) => item.id === messageId && item.role === 'assistant' && Boolean(item.content),
      );
      if (result) {
        if (currentChatIdRef.current === chatId) {
          reconcileMessages(latest, chatId, [messageId]);
          announce('Iris finished responding.');
        }
        recoveryRef.current = undefined;
        setRecovery(undefined);
        clearRunActivity(chatId);
        return;
      }
      const nextRecovery = {
        ...currentRecovery,
        retryAvailable: attempt >= 4,
        detail: attempt >= 4 ? 'The response is still being saved. You can check again.' : undefined,
      };
      recoveryRef.current = nextRecovery;
      setRecovery(nextRecovery);
      waitForServerResult(chatId, messageId, attempt + 1);
    }, delay);
  };

  const finishStream = (
    requestId: string,
    error?: string,
    serverDurationMs?: number,
    serverCreditCost?: number,
  ) => {
    if (requestId !== streamRequestIdRef.current) return;
    const messageId = streamMessageIdRef.current;
    const generation = streamGenerationRef.current;
    const elapsedMs = takeStreamDuration();
    const durationMs = serverDurationMs ?? elapsedMs;
    const isDisconnect = error === 'Stream disconnected';
    const safetyTerminated = safetyTerminatedRequestRef.current === requestId;

    // Release any out-of-order tail before the response is finalized.
    const buffered = tokenBufferRef.current.flush();
    if (buffered.length > 0) appendTokenText(buffered.join(''));

    streamRequestIdRef.current = null;
    safetyTerminatedRequestRef.current = null;
    streamMessageIdRef.current = null;
    setStreamingMessageId(null);
    setActiveQuestion(null);
    questionRequestIdRef.current = null;

    if (messageId !== null) {
      // Streamed content is display-only; only the final fields are settled here.
      commitMessages((previous) =>
        previous.map((m) =>
          m.id === messageId
            ? {
                ...m,
                durationMs: m.durationMs ?? durationMs,
                liveDurationMs: undefined,
                liveTokensPerSecond: undefined,
                liveCreditCost: undefined,
                creditCost: serverCreditCost ?? m.liveCreditCost,
                ...(error && !isDisconnect ? { error } : {}),
              }
            : m,
        ),
      );
    }

    if (error) {
      setQueue([]);
      announce(
        isDisconnect
          ? 'The live connection dropped. Looking for the saved response.'
          : `Iris could not respond. ${error}`,
      );
    }

    if (!error) {
      void refreshAndReconcile(currentChatIdRef.current, messageId === null ? undefined : [messageId], generation);
      clearRunActivity();
      if (!safetyTerminated) announce('Iris finished responding.');
    } else if (isDisconnect && currentChatIdRef.current && messageId !== null) {
      const chatId = currentChatIdRef.current;
      const startedAt = runStartedAtRef.current ?? Date.now();
      const nextRecovery: AssistantStreamRecovery = {
        chatId,
        messageId,
        retryAvailable: false,
      };
      recoveryRef.current = nextRecovery;
      setRecovery(nextRecovery);
      runStartedAtRef.current = startedAt;
      runChatIdRef.current = chatId;
      onRunActivityChange?.(chatId, { chatId, startedAt, status: 'recovering' });
      waitForServerResult(chatId, messageId);
    } else {
      clearRunActivity();
    }

    // Queued work and explicit interruptions are the only reasons to keep going.
    if (error || safetyTerminated) {
      setQueue([]);
      setIsGenerating(false);
    } else {
      processQueueRef.current();
    }
  };

  const handleStreamDone = (requestId: string, durationMs?: number, creditCost?: number) => {
    finishStream(requestId, undefined, durationMs, creditCost);
  };

  const handleStreamError = (requestId: string, error: string) => {
    finishStream(requestId, error);
  };

  function getStreamClient() {
    if (!streamClientRef.current) {
      streamClientRef.current = new AssistantStreamClient({
        onToken: handleStreamToken,
        onThinking: handleStreamThinking,
        onTool: handleStreamTool,
        onSafety: handleStreamSafety,
        onToolPermissionRequest: handleToolPermissionRequest,
        onContext: handleStreamContext,
        onToolResult: handleStreamToolResult,
        onUserQuestion: handleStreamUserQuestion,
        onDone: handleStreamDone,
        onError: handleStreamError,
      });
    }
    return streamClientRef.current;
  }

  const stopGeneration = (options: { continueQueue?: boolean } = {}) => {
    const messageId = streamMessageIdRef.current;
    const durationMs = takeStreamDuration();
    cancelStream();

    if (messageId !== null) {
      commitMessages((previous) =>
        previous.map((m) =>
          m.id === messageId && m.role === 'assistant'
            ? {
                ...m,
                interrupted: true,
                durationMs: m.durationMs ?? durationMs,
                liveDurationMs: undefined,
                liveTokensPerSecond: undefined,
                liveCreditCost: undefined,
                creditCost: m.liveCreditCost,
              }
            : m,
        ),
      );
      announce('Response stopped.');
    }

    if (safetyLockedRef.current) {
      setQueue([]);
      setIsGenerating(false);
      return;
    }
    if (options.continueQueue && queuedMessagesRef.current.length > 0) processQueueRef.current();
    else setIsGenerating(false);
  };

  const stashDraft = () => {
    const drafts = chatDraftsRef.current;
    const key = currentChatIdRef.current ?? NEW_CHAT_DRAFT_KEY;
    if (value) drafts.set(key, value);
    else drafts.delete(key);
    persistChatDrafts(drafts);
  };

  const createChat = (folderId: string | null, mode: AssistantChat['mode']) => {
    const chat = assistant.createChat(folderId, mode);
    onChatCreated?.(chat.id);
    return chat;
  };

  const handleNewChat = () => {
    stashDraft();
    stopGeneration();
    setQueue([]);
    commitMessages(() => []);
    currentChatIdRef.current = null;
    safetyLockedRef.current = false;
    setValue(chatDraftsRef.current.get(NEW_CHAT_DRAFT_KEY) ?? '');
    setDraftAttachments([]);
    setAttachmentError(null);
    setConfirmUndoSafety(false);
    setOpenMenuId(null);
    assistant.update((current) => ({ ...current, activeChatId: null }));
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleOpenChat = (id: string) => {
    const chat = state.chats.find((item) => item.id === id);
    if (!chat) return;
    stashDraft();
    stopGeneration();
    setQueue([]);
    commitMessages(() => chat.messages);
    currentChatIdRef.current = chat.id;
    setValue(chatDraftsRef.current.get(chat.id) ?? '');
    safetyLockedRef.current = chat.messages.some((message) => Boolean(message.safetyNotice));
    nextIdRef.current = chat.messages.reduce((max, message) => Math.max(max, message.id), 0) + 1;
    setDraftAttachments([]);
    setAttachmentError(null);
    assistant.update((current) => ({
      ...current,
      activeChatId: chat.id,
      activeMode: chat.mode,
    }));
    setOpenMenuId(null);

    const lastVariant = [...chat.messages]
      .reverse()
      .find((message) => message.role === 'assistant' && message.variant)?.variant;
    if (lastVariant && availableVariants.includes(lastVariant)) setVariant(lastVariant);

    textareaRef.current?.focus();
  };

  const lastChatActionTokenRef = useRef(chatAction?.token);

  useEffect(() => {
    if (!chatAction || chatAction.token === lastChatActionTokenRef.current) return;
    lastChatActionTokenRef.current = chatAction.token;
    if (chatAction.type === 'new') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      handleNewChat();
    } else {
      handleOpenChat(chatAction.chatId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatAction]);

  const handleFeedback = (messageId: number, feedback: 'like' | 'dislike') => {
    const next = messagesRef.current.map((m) =>
      m.id === messageId && m.role === 'assistant'
        ? { ...m, feedback: m.feedback === feedback ? null : feedback }
        : m,
    );
    commitMessages(() => next);
    persistMessages(currentChatIdRef.current, next);
  };

  const handleUndo = (messageId: number) => {
    const snapshot = messagesRef.current;
    const index = snapshot.findIndex((m) => m.id === messageId);
    if (index === -1) return;
    const userMessage = snapshot[index];
    const assistantMessage =
      index + 1 < snapshot.length && snapshot[index + 1].role === 'assistant'
        ? snapshot[index + 1]
        : undefined;

    const removedIds = new Set(snapshot.slice(index).map((m) => m.id));
    if (streamMessageIdRef.current !== null && removedIds.has(streamMessageIdRef.current)) {
      stopGeneration();
    }
    if (assistantMessage?.variant) {
      setVariant(assistantMessage.variant);
    }
    setValue(userMessage?.content ?? '');
    setQueue([]);
    setDraftAttachments([]);
    setAttachmentError(null);
    safetyLockedRef.current = false;

    const trimmed = snapshot.slice(0, index);
    commitMessages((previous) => {
      const previousIndex = previous.findIndex((m) => m.id === messageId);
      return previousIndex === -1 ? previous : previous.slice(0, previousIndex);
    });
    persistMessages(currentChatIdRef.current, trimmed);
    setOpenMenuId(null);
    setConfirmUndoSafety(false);
    announce('Last message undone.');
    // The composer is mounted only after the lock is lifted.
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleUndoSafety = () => {
    const lastUserMessage = [...messagesRef.current].reverse().find((message) => message.role === 'user');
    if (lastUserMessage) handleUndo(lastUserMessage.id);
    setConfirmUndoSafety(false);
  };

  const handleRegenerate = (messageId: number) => {
    if (messagesRef.current[messagesRef.current.length - 1]?.id !== messageId) return;
    stopGeneration();
    const resetMessage = (m: LiveAssistantMessage) =>
      m.id === messageId && m.role === 'assistant'
        ? {
            ...m,
            content: '',
            interrupted: false,
            error: undefined,
            safetyNotice: undefined,
            durationMs: undefined,
            creditCost: undefined,
            variant,
            thinking: [],
            tools: [],
            toolGroups: [],
          }
        : m;
    commitMessages((previous) => previous.map(resetMessage));
    const previousUserMessage = messagesRef.current
      .filter((message) => message.role === 'user' && message.id < messageId)
      .pop();
    safetyLockedRef.current = false;
    startStreaming(
      messageId,
      previousUserMessage?.content,
      previousUserMessage?.attachments?.map((attachment) => attachment.id),
    );
  };

  const copyMessage = async (messageId: number, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      setCopiedId(messageId);
      copyTimeoutRef.current = setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard access can be unavailable; ignore.
    }
  };

  const startStreaming = (messageId: number, prompt?: string, attachmentIds?: string[]) => {
    clearServerRefresh();
    if (recoveryRef.current) {
      clearRunActivity(recoveryRef.current.chatId);
      recoveryRef.current = undefined;
      setRecovery(undefined);
    }
    streamGenerationRef.current += 1;
    tokenBufferRef.current.reset();
    safetyTerminatedRequestRef.current = null;
    const requestId = createId();
    streamRequestIdRef.current = requestId;
    streamMessageIdRef.current = messageId;
    streamStartRef.current = Date.now();
    runStartedAtRef.current = Date.now();
    runChatIdRef.current = currentChatIdRef.current;
    activeToolStartRef.current = null;
    reportRunActivity('working');
    setStreamingMessageId(messageId);
    setIsGenerating(true);
    commitMessages((previous) =>
      previous.map((m) =>
        m.id === messageId && m.role === 'assistant'
          ? {
              ...m,
              thinking: [],
              tools: [],
              toolGroups: [],
              interrupted: false,
              durationMs: undefined,
              liveDurationMs: 0,
              liveTokensPerSecond: 0,
              liveCreditCost: 0,
              creditCost: undefined,
              safetyNotice: undefined,
            }
          : m,
      ),
    );
    getStreamClient().stream(requestId, {
      mode: state.activeMode,
      variant,
      permissionLevel: assistant.preferences.permissionLevel,
      allowedTools: assistant.preferences.allowedTools,
      chatId: currentChatIdRef.current ?? undefined,
      messageId,
      prompt,
      attachmentIds,
      notificationLevel: assistant.preferences.notificationLevel,
    });
  };

  const hasUploadingAttachments = draftAttachments.some((attachment) => attachment.status === 'uploading');
  const uploadedAttachments = draftAttachments.filter((attachment) => attachment.status === 'uploaded');

  const appendAndStream = (text: string, attachments: AssistantMessageAttachment[] = []) => {
    const trimmed = text.trim();
    const sendableAttachments = attachments.filter((attachment) => attachment.status === 'uploaded');
    if (!trimmed && sendableAttachments.length === 0) return false;

    let chatId = state.activeChatId;
    if (!chatId) {
      const chat = createChat(state.activeFolderId, state.activeMode);
      chatId = chat.id;
      assistant.renameChat(
        chat.id,
        createChatTitle(
          trimmed || sendableAttachments[0]?.name || 'Attachment',
          state.activeMode === 'task' ? 'New task' : 'New chat',
        ),
      );
    }
    currentChatIdRef.current = chatId;

    const now = Date.now();
    const userMessage: LiveAssistantMessage = {
      id: nextIdRef.current++,
      role: 'user',
      content: trimmed,
      createdAt: now,
      ...(sendableAttachments.length > 0 ? { attachments: sendableAttachments } : {}),
    };
    const assistantId = nextIdRef.current++;
    commitMessages((previous) => [
      ...previous,
      userMessage,
      {
        id: assistantId,
        role: 'assistant',
        content: '',
        createdAt: now,
        interrupted: false,
        feedback: null,
        variant,
        thinking: [],
        tools: [],
      },
    ]);
    chatDraftsRef.current.delete(NEW_CHAT_DRAFT_KEY);
    setValue('');
    setDraftAttachments([]);
    setAttachmentError(null);
    setFollowSignal((signal) => signal + 1);

    startStreaming(assistantId, trimmed, sendableAttachments.map((attachment) => attachment.id));
    return true;
  };

  const handleAddFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setAttachmentError(null);

    const current = draftAttachments;
    const remainingSlots = ASSISTANT_ATTACHMENT_MAX_FILES - current.length;
    if (remainingSlots <= 0) {
      setAttachmentError(`Up to ${ASSISTANT_ATTACHMENT_MAX_FILES} files per message.`);
      return;
    }

    const selected = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      setAttachmentError(`Only ${remainingSlots} more file${remainingSlots === 1 ? '' : 's'} can be added.`);
    }

    const currentTotal = current.reduce((sum, attachment) => sum + attachment.size, 0);
    let nextTotal = currentTotal;
    const accepted: File[] = [];
    for (const file of selected) {
      if (file.size > ASSISTANT_ATTACHMENT_MAX_FILE_BYTES) {
        setAttachmentError(`"${file.name}" is larger than 10 MB.`);
        continue;
      }
      if (nextTotal + file.size > ASSISTANT_ATTACHMENT_MAX_TOTAL_BYTES) {
        setAttachmentError('Attachments must be at most 20 MB total per message.');
        continue;
      }
      nextTotal += file.size;
      accepted.push(file);
    }

    if (accepted.length === 0) return;

    const pending: AssistantMessageAttachment[] = accepted.map((file) => ({
      id: `pending-${createId()}`,
      name: file.name,
      mimeType: file.type || (file.name.toLowerCase().endsWith('.txt') ? 'text/plain' : 'application/octet-stream'),
      size: file.size,
      createdAt: Date.now(),
      status: 'uploading',
    }));
    setDraftAttachments((previous) => [...previous, ...pending]);
    const pendingIds = new Set(pending.map((attachment) => attachment.id));

    try {
      const uploaded = await api.assistant.uploadAttachments(accepted);
      setDraftAttachments((previous) => {
        let uploadIndex = 0;
        return previous.map((attachment) => {
          if (!pendingIds.has(attachment.id) || attachment.status !== 'uploading') return attachment;
          const next = uploaded[uploadIndex++];
          if (!next) return { ...attachment, status: 'error', error: 'Upload failed' };
          return { ...next, status: 'uploaded' };
        });
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to upload attachments';
      setAttachmentError(message);
      setDraftAttachments((previous) =>
        previous.map((attachment) =>
          pendingIds.has(attachment.id) && attachment.status === 'uploading'
            ? { ...attachment, status: 'error', error: message }
            : attachment,
        ),
      );
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setDraftAttachments((previous) => previous.filter((attachment) => attachment.id !== id));
  };

  // processQueue is intentionally refreshed every render so queued sends always
  // see the latest stream/variant state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const processQueue = () => {
    if (safetyLockedRef.current) {
      setQueue([]);
      setIsGenerating(false);
      return;
    }
    if (hasUploadingAttachments) return;
    const next = dequeueMessage();
    if (next) appendAndStream(next.text, next.attachments);
    else setIsGenerating(false);
  };

  useEffect(() => {
    processQueueRef.current = processQueue;
  }, [processQueue]);

  const sendMessageText = (text: string) => {
    if (appendAndStream(text, uploadedAttachments)) {
      textareaRef.current?.focus();
    }
  };

  const handleSend = () => {
    if (isGenerating) {
      stopGeneration({ continueQueue: true });
      return;
    }
    if (safetyLockedRef.current) return;
    if (hasUploadingAttachments) {
      setAttachmentError('Wait for attachments to finish uploading.');
      return;
    }
    const currentValue = value.trim() ? value : (textareaRef.current?.value ?? '');
    sendMessageText(currentValue);
  };

  const queueCurrentMessage = () => {
    if (safetyLockedRef.current) return;
    if (hasUploadingAttachments) {
      setAttachmentError('Wait for attachments to finish uploading.');
      return;
    }
    const currentValue = value.trim() ? value : (textareaRef.current?.value ?? '');
    const trimmed = currentValue.trim();
    if (!trimmed) return;
    enqueueMessage({ text: trimmed, attachments: uploadedAttachments });
    chatDraftsRef.current.delete(NEW_CHAT_DRAFT_KEY);
    setValue('');
    setDraftAttachments([]);
    setAttachmentError(null);
    if (!isGenerating) processQueue();
    textareaRef.current?.focus();
  };

  useEffect(() => {
    if (isChat || !suggestionsEnabled) {
      return;
    }
    let cancelled = false;
    void api.assistant.getSuggestion()
      .then((next) => {
        if (!cancelled) setPromptSuggestion(next);
      })
      .catch(() => {
        if (!cancelled) setPromptSuggestion(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isChat, suggestionsEnabled, state.chats.length, state.activeChatId]);

  const visiblePromptSuggestion = isChat || !suggestionsEnabled ? null : promptSuggestion;

  const acceptPromptSuggestion = useCallback(() => {
    if (!visiblePromptSuggestion) return;
    setValue(visiblePromptSuggestion);
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      textarea?.focus();
      const end = visiblePromptSuggestion.length;
      textarea?.setSelectionRange(end, end);
    });
  }, [visiblePromptSuggestion]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(pointer: coarse)')?.matches) return;
    // Defer one frame so dialogs/overlays that mount with autofocus win.
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body) return;
      textareaRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (isChat) return;
    const intro = introRef.current;
    const composer = composerBoxRef.current;
    if (!intro || !composer) return;

    const update = () => {
      const height = composer.getBoundingClientRect().height;
      intro.style.setProperty('--assistant-composer-height', `${height}px`);
    };
    update();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(composer);
    return () => observer.disconnect();
  }, [isChat, draftAttachments.length, attachmentError, value]);

  useEffect(
    () => () => {
      if (serverRefreshTimerRef.current) clearTimeout(serverRefreshTimerRef.current);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      if (runChatIdRef.current) onRunActivityChange?.(runChatIdRef.current, null);
      streamClientRef.current?.close();
    },
    [onRunActivityChange],
  );

  return (
    <div className={`assistant-input ${isChat ? 'assistant-input--chat' : 'assistant-input--new-chat'} ${className}`}>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      <div className="assistant-input__stack">
        {!isChat && (
          <div className="assistant-input__intro" ref={introRef}>
            <video
              ref={videoRef}
              className="assistant-input__animation"
              src={irisAnimation}
              autoPlay={!prefersReducedMotion}
              muted
              playsInline
              preload="auto"
              aria-hidden="true"
            />
            <p
              key={`${state.activeMode}-${subtitleSequence.cycle}-${subtitleSequence.position}`}
              className="assistant-input__subtitle"
            >
              {currentSubtitle}
            </p>
          </div>
        )}
        {isChat && (
          <AssistantMessages
            key={state.activeChatId ?? 'new'}
            ref={assistantMessagesRef}
            messages={messages}
            compactions={activeChat?.compactions ?? []}
            checklist={activeChat?.checklist}
            activity={activity}
            recovery={recovery?.chatId === state.activeChatId ? recovery : undefined}
            onRetryRecovery={() => {
              const currentRecovery = recoveryRef.current;
              if (currentRecovery) {
                waitForServerResult(currentRecovery.chatId, currentRecovery.messageId);
              }
            }}
            queuedMessages={queuedMessages}
            streamingMessageId={streamingMessageId}
            followSignal={followSignal}
            openMenuId={openMenuId}
            onOpenMenuChange={handleOpenMenuChange}
            copiedId={copiedId}
            fallbackVariant={variant}
            userCountry={userCountry}
            onUndo={handleUndo}
            onFeedback={handleFeedback}
            onRegenerate={handleRegenerate}
            onToolPermission={handleToolPermission}
            activeQuestion={activeQuestion}
            onToolAnswer={handleToolAnswer}
            onCopy={copyMessage}
            onRemoveQueued={removeQueuedMessage}
            onMoveQueued={moveQueuedMessage}
            onJumpVisibilityChange={setShowJumpToLatest}
          />
        )}
        <div className="assistant-input__composer">
          <AssistantToolbar
            folders={state.folders}
            activeFolderId={toolbarFolderId}
            activeMode={toolbarMode}
            permissionLevel={assistant.preferences.permissionLevel}
            notificationLevel={assistant.preferences.notificationLevel}
            onSelectFolder={assistant.selectFolder}
            onSelectMode={assistant.selectMode}
            onSelectPermissionLevel={assistant.selectPermissionLevel}
            onSelectNotificationLevel={assistant.selectNotificationLevel}
            onCreateFolder={assistant.createFolder}
            showControls={!state.activeChatId}
            onToggleSidebar={onToggleSidebar}
            isSidebarOpen={isSidebarOpen}
            showJumpToLatest={showJumpToLatest}
            onJumpToLatest={handleJumpToLatest}
          />
          {safetyLocked && (
            <div className="assistant-input__safety-lock" aria-labelledby="assistant-safety-lock-title">
              <h2 id="assistant-safety-lock-title">Conversation paused for safety</h2>
              <p>{safetyReason}</p>
              {isChatView && (
                <ContextGauge
                  usage={displayedContextUsage}
                  onCompact={handleCompactContext}
                  disabled
                  compactDisabledReason={compactDisabledReason}
                />
              )}
              <div className="assistant-input__safety-lock-actions">
                <button type="button" onClick={handleNewChat}>
                  Start a new chat
                </button>
                <button type="button" onClick={() => setConfirmUndoSafety(true)}>
                  Undo last message
                </button>
                {isGenerating && (
                  <button type="button" onClick={() => stopGeneration()} aria-label="Stop generating">
                    Stop
                  </button>
                )}
              </div>
            </div>
          )}
          {!safetyLocked && (
            <div ref={composerBoxRef}>
              <AssistantComposer
                placeholder={placeholder}
                suggestion={visiblePromptSuggestion}
                value={value}
                onValueChange={setValue}
                variant={variant}
                onVariantChange={setVariant}
                availableVariants={availableVariants}
                isChat={isChat}
                isGenerating={isGenerating}
                sendShortcut={sendShortcut}
                isMac={isMac}
                textareaRef={textareaRef}
                dataShared={dataShared}
                onSend={handleSend}
                onQueue={queueCurrentMessage}
                contextUsage={displayedContextUsage}
                onCompact={handleCompactContext}
                showContextGauge={isChatView}
                isCompacting={isCompacting}
                contextGaugeDisabled={safetyLocked || isGenerating || isCompacting}
                compactDisabledReason={compactDisabledReason}
                attachments={draftAttachments}
                onAddFiles={handleAddFiles}
                onRemoveAttachment={handleRemoveAttachment}
                attachmentError={attachmentError}
                onClearAttachmentError={() => setAttachmentError(null)}
                onAcceptSuggestion={acceptPromptSuggestion}
              />
            </div>
          )}
        </div>
        {safetyLocked && (
          <p className="assistant-input__disclaimer">
            Iris is AI. By using it, you agree to our{' '}
            <Link to="/policies/terms">Terms</Link> &amp;{' '}
            <Link to="/policies/privacy">Privacy Policy</Link>.{' '}
            {dataShared
              ? 'Chats may be reviewed and used to improve our AI models and enforce the Terms.'
              : 'Chats may be reviewed to enforce the Terms.'}
          </p>
        )}
        <ConfirmDialog
          isOpen={confirmUndoSafety}
          onCancel={() => setConfirmUndoSafety(false)}
          onConfirm={handleUndoSafety}
          title="Undo the last message?"
          confirmText="Undo message"
          isDangerous
        >
          <p>This removes your last message and Iris&apos;s reply so you can try again.</p>
        </ConfirmDialog>
      </div>
    </div>
  );
};
