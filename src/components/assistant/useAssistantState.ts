import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createDefaultAssistantState,
  moveAssistantChatsToFolder,
  placeAssistantChat,
  prependAssistantChat,
  reorderAssistantFolders,
  type AssistantChat,
  type AssistantMessageFeedback,
  type AssistantMode,
  type AssistantNotificationLevel,
  type AssistantPermissionLevel,
  type AssistantPreferences,
  type AssistantState,
} from '@common';
import { api } from '../../lib/api';
import { STORAGE_KEYS, removeStorage } from '../../lib/storage';
import { queryKeys } from '../../lib/query';
import { useUserSettings } from '../../hooks/useUserSettings';
import { createId } from './utils';

export type AssistantController = {
  state: AssistantState;
  preferences: AssistantPreferences;
  isLoading: boolean;
  error: string | null;
  retry: () => void;
  /** Wait for pending CRUD mutations and reload the authoritative state from the server. */
  refresh: () => Promise<AssistantState>;
  updatePreferences: (patch: Partial<AssistantPreferences>) => void;
  selectChat: (chatId: string | null, mode?: AssistantMode) => void;
  selectFolder: (folderId: string | null) => void;
  selectMode: (mode: AssistantMode) => void;
  selectPermissionLevel: (level: AssistantPermissionLevel) => void;
  selectNotificationLevel: (level: AssistantNotificationLevel) => void;
  allowTool: (name: string) => void;
  createFolder: (name: string) => void;
  createChat: (folderId: string | null, mode: AssistantMode, title?: string) => AssistantChat;
  renameFolder: (id: string, name: string) => void;
  deleteFolder: (id: string) => void;
  renameChat: (id: string, title: string) => void;
  deleteChat: (id: string) => void;
  reorderFolders: (fromId: string, toId: string) => void;
  reorderChat: (chatId: string, folderId: string | null, targetIndex: number) => void;
  moveChat: (chatId: string, folderId: string | null, targetIndex: number) => void;
  setMessageFeedback: (chatId: string, messageId: number, feedback: AssistantMessageFeedback) => void;
  undoChatMessages: (chatId: string, fromMessageId: number) => void;
};

const LEGACY_ASSISTANT_STORAGE_KEYS = [
  STORAGE_KEYS.assistantFolders,
  STORAGE_KEYS.assistantChats,
  STORAGE_KEYS.assistantActiveChat,
  STORAGE_KEYS.assistantActiveFolder,
  STORAGE_KEYS.assistantVariant,
  STORAGE_KEYS.assistantSendShortcut,
  'ayphr-assistant-dirty-v1',
];

export const useAssistantState = (): AssistantController => {
  const queryClient = useQueryClient();
  const { settings, patchSettings, error: settingsError } = useUserSettings();
  const preferences = settings.assistant;
  const assistantQuery = useQuery({
    queryKey: queryKeys.assistantState(),
    queryFn: () => api.assistant.getState(),
    staleTime: 30_000,
  });

  const cached =
    queryClient.getQueryData<AssistantState>(queryKeys.assistantState()) ??
    assistantQuery.data ??
    createDefaultAssistantState();
  const [state, setState] = useState<AssistantState>(cached);
  const [error, setError] = useState<string | null>(null);
  const stateRef = useRef(state);
  const mutationQueueRef = useRef<Promise<void>>(Promise.resolve());
  const retryRef = useRef<(() => void) | null>(null);

  const applyState = useCallback(
    (next: AssistantState) => {
      stateRef.current = next;
      setState(next);
      queryClient.setQueryData(queryKeys.assistantState(), next);
    },
    [queryClient],
  );

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const incoming = assistantQuery.data;
    if (!incoming) return;
    if (JSON.stringify(incoming) !== JSON.stringify(stateRef.current)) {
      applyState(incoming);
    }
  }, [applyState, assistantQuery.data]);

  const runMutation = useCallback(
    (
      optimisticUpdater: (current: AssistantState) => AssistantState,
      request: () => Promise<AssistantState>,
      fallbackError: string,
    ) => {
      const next = optimisticUpdater(stateRef.current);
      applyState(next);

      const execute = async () => {
        setError(null);
        try {
          const saved = await request();
          applyState(saved);
          retryRef.current = null;
        } catch (err) {
          setError(err instanceof Error ? err.message : fallbackError);
          retryRef.current = () => {
            mutationQueueRef.current = mutationQueueRef.current.then(execute);
          };
        }
      };

      mutationQueueRef.current = mutationQueueRef.current.then(execute);
    },
    [applyState],
  );

  const refresh = useCallback(async (): Promise<AssistantState> => {
    await mutationQueueRef.current;
    const res = await queryClient.fetchQuery({
      queryKey: queryKeys.assistantState(),
      queryFn: () => api.assistant.getState(),
      staleTime: 0,
    });
    applyState(res);
    return res;
  }, [applyState, queryClient]);

  const retry = useCallback(() => {
    const fn = retryRef.current;
    retryRef.current = null;
    if (fn) fn();
  }, []);

  const updatePreferences = useCallback(
    (patch: Partial<AssistantPreferences>) => {
      setError(null);
      void patchSettings({ assistant: patch }).catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to update assistant preferences');
      });
    },
    [patchSettings],
  );

  const selectChat = useCallback(
    (chatId: string | null, mode?: AssistantMode) => {
      const selection =
        mode !== undefined
          ? { activeChatId: chatId, activeMode: mode }
          : { activeChatId: chatId };
      runMutation(
        (current) => ({
          ...current,
          activeChatId: chatId,
          ...(mode !== undefined ? { activeMode: mode } : {}),
        }),
        () => api.assistant.updateSelection(selection),
        'Failed to select assistant chat',
      );
    },
    [runMutation],
  );

  const selectFolder = useCallback(
    (folderId: string | null) => {
      runMutation(
        (current) => ({ ...current, activeFolderId: folderId }),
        () => api.assistant.updateSelection({ activeFolderId: folderId }),
        'Failed to select folder',
      );
    },
    [runMutation],
  );

  const selectMode = useCallback(
    (mode: AssistantMode) => {
      runMutation(
        (current) => ({ ...current, activeMode: mode }),
        () => api.assistant.updateSelection({ activeMode: mode }),
        'Failed to select mode',
      );
    },
    [runMutation],
  );

  const selectPermissionLevel = useCallback(
    (level: AssistantPermissionLevel) => {
      updatePreferences({ permissionLevel: level });
    },
    [updatePreferences],
  );

  const selectNotificationLevel = useCallback(
    (level: AssistantNotificationLevel) => {
      updatePreferences({ notificationLevel: level });
    },
    [updatePreferences],
  );

  const allowTool = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed || preferences.allowedTools.includes(trimmed)) return;
      const nextAllowed = [...preferences.allowedTools, trimmed];
      updatePreferences({ allowedTools: nextAllowed });
    },
    [preferences.allowedTools, updatePreferences],
  );

  const createFolder = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const id = createId();
      const createdAt = Date.now();
      runMutation(
        (current) => {
          const firstOrder = current.folders.reduce(
            (minimum, item) => Math.min(minimum, item.order ?? 0),
            0,
          );
          return {
            ...current,
            folders: [{ id, name: trimmed, createdAt, order: firstOrder - 1 }, ...current.folders],
            activeFolderId: id,
          };
        },
        () => api.assistant.createFolder({ id, name: trimmed }),
        'Failed to create folder',
      );
    },
    [runMutation],
  );

  const createChat = useCallback(
    (folderId: string | null, mode: AssistantMode, title?: string): AssistantChat => {
      const now = Date.now();
      const resolvedTitle = title?.trim() || (mode === 'task' ? 'New task' : 'New chat');
      const chat: AssistantChat = {
        id: createId(),
        title: resolvedTitle,
        folderId,
        mode,
        messages: [],
        createdAt: now,
        updatedAt: now,
      };
      runMutation(
        (current) => ({
          ...current,
          chats: prependAssistantChat(current.chats, chat),
          activeChatId: chat.id,
          activeMode: mode,
        }),
        () =>
          api.assistant
            .createChat({ id: chat.id, title: resolvedTitle, folderId, mode })
            .then((res) => res.state),
        'Failed to create chat',
      );
      return chat;
    },
    [runMutation],
  );

  const renameFolder = useCallback(
    (id: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      runMutation(
        (current) => ({
          ...current,
          folders: current.folders.map((folder) =>
            folder.id === id ? { ...folder, name: trimmed } : folder,
          ),
        }),
        () => api.assistant.renameFolder(id, trimmed),
        'Failed to rename folder',
      );
    },
    [runMutation],
  );

  const deleteFolder = useCallback(
    (id: string) => {
      runMutation(
        (current) => ({
          ...current,
          folders: current.folders.filter((folder) => folder.id !== id),
          chats: moveAssistantChatsToFolder(current.chats, id, null),
          activeFolderId: current.activeFolderId === id ? null : current.activeFolderId,
        }),
        () => api.assistant.deleteFolder(id),
        'Failed to delete folder',
      );
    },
    [runMutation],
  );

  const renameChat = useCallback(
    (id: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      runMutation(
        (current) => ({
          ...current,
          chats: current.chats.map((chat) =>
            chat.id === id ? { ...chat, title: trimmed, updatedAt: Date.now() } : chat,
          ),
        }),
        () => api.assistant.renameChat(id, trimmed),
        'Failed to rename chat',
      );
    },
    [runMutation],
  );

  const deleteChat = useCallback(
    (id: string) => {
      runMutation(
        (current) => ({
          ...current,
          chats: current.chats.filter((chat) => chat.id !== id),
          activeChatId: current.activeChatId === id ? null : current.activeChatId,
        }),
        () => api.assistant.deleteChat(id),
        'Failed to delete assistant chat',
      );
    },
    [runMutation],
  );

  const reorderFolders = useCallback(
    (fromId: string, toId: string) => {
      runMutation(
        (current) => {
          const folders = reorderAssistantFolders(current.folders, fromId, toId);
          return folders === current.folders ? current : { ...current, folders };
        },
        () => api.assistant.reorderFolders(fromId, toId),
        'Failed to reorder folders',
      );
    },
    [runMutation],
  );

  const moveOrReorderChat = useCallback(
    (chatId: string, folderId: string | null, targetIndex: number) => {
      runMutation(
        (current) => {
          const chats = placeAssistantChat(current.chats, chatId, folderId, targetIndex);
          return chats === current.chats ? current : { ...current, chats };
        },
        () => api.assistant.moveChat(chatId, folderId, targetIndex),
        'Failed to move chat',
      );
    },
    [runMutation],
  );

  const setMessageFeedback = useCallback(
    (chatId: string, messageId: number, feedback: AssistantMessageFeedback) => {
      runMutation(
        (current) => ({
          ...current,
          chats: current.chats.map((chat) =>
            chat.id === chatId
              ? {
                  ...chat,
                  messages: chat.messages.map((msg) =>
                    msg.id === messageId && msg.role === 'assistant'
                      ? { ...msg, feedback }
                      : msg,
                  ),
                  updatedAt: Date.now(),
                }
              : chat,
          ),
        }),
        () => api.assistant.setMessageFeedback(chatId, messageId, feedback),
        'Failed to save message feedback',
      );
    },
    [runMutation],
  );

  const undoChatMessages = useCallback(
    (chatId: string, fromMessageId: number) => {
      runMutation(
        (current) => ({
          ...current,
          chats: current.chats.map((chat) =>
            chat.id === chatId
              ? {
                  ...chat,
                  messages: chat.messages.filter((msg) => msg.id < fromMessageId),
                  updatedAt: Date.now(),
                }
              : chat,
          ),
        }),
        () => api.assistant.undoChatMessages(chatId, fromMessageId),
        'Failed to undo messages',
      );
    },
    [runMutation],
  );

  useEffect(() => {
    for (const key of LEGACY_ASSISTANT_STORAGE_KEYS) removeStorage(key, 'local');
  }, []);

  const isLoading = !assistantQuery.data && assistantQuery.isPending;

  return useMemo(
    () => ({
      state,
      preferences,
      isLoading,
      error: error ?? (settingsError instanceof Error ? settingsError.message : null),
      retry,
      refresh,
      updatePreferences,
      selectChat,
      selectFolder,
      selectMode,
      selectPermissionLevel,
      selectNotificationLevel,
      allowTool,
      createFolder,
      createChat,
      renameFolder,
      deleteFolder,
      renameChat,
      deleteChat,
      reorderFolders,
      reorderChat: moveOrReorderChat,
      moveChat: moveOrReorderChat,
      setMessageFeedback,
      undoChatMessages,
    }),
    [
      state,
      preferences,
      isLoading,
      error,
      settingsError,
      retry,
      refresh,
      updatePreferences,
      selectChat,
      selectFolder,
      selectMode,
      selectPermissionLevel,
      selectNotificationLevel,
      allowTool,
      createFolder,
      createChat,
      renameFolder,
      deleteFolder,
      renameChat,
      deleteChat,
      reorderFolders,
      moveOrReorderChat,
      setMessageFeedback,
      undoChatMessages,
    ],
  );
};
