import type { AssistantChat, AssistantState } from '@common';

export type AssistantDirtyMeta = {
  dirtyChatIds: string[];
  dirtyPreferences?: boolean;
  dirtyFolders?: boolean;
};

export function mergeServerOwnedChatFields(
  localChat: AssistantChat,
  serverChat: AssistantChat | undefined,
): AssistantChat {
  const next = { ...localChat };
  if (serverChat?.contextSummary === undefined) delete next.contextSummary;
  else next.contextSummary = serverChat.contextSummary;
  if (serverChat?.compactedThroughMessageId === undefined) delete next.compactedThroughMessageId;
  else next.compactedThroughMessageId = serverChat.compactedThroughMessageId;
  if (serverChat?.compactions === undefined) delete next.compactions;
  else next.compactions = serverChat.compactions;
  if (serverChat?.checklist === undefined) delete next.checklist;
  else next.checklist = serverChat.checklist;
  return next;
}

export function mergeAssistantState(
  local: AssistantState,
  server: AssistantState,
  dirty: AssistantDirtyMeta,
): AssistantState {
  const dirtyChatIds = new Set(dirty.dirtyChatIds);
  const serverChatsById = new Map(server.chats.map((c) => [c.id, c]));
  const localChatsById = new Map(local.chats.map((c) => [c.id, c]));

  const mergedChats = server.chats.map((serverChat) => {
    if (!dirtyChatIds.has(serverChat.id)) return serverChat;
    return mergeServerOwnedChatFields(localChatsById.get(serverChat.id) ?? serverChat, serverChat);
  });

  for (const localChat of local.chats) {
    if (dirtyChatIds.has(localChat.id) && !serverChatsById.has(localChat.id)) {
      mergedChats.unshift(mergeServerOwnedChatFields(localChat, undefined));
    }
  }

  return {
    ...server,
    ...((dirty.dirtyPreferences || dirty.dirtyFolders) ? {
      preferences: dirty.dirtyPreferences ? local.preferences : server.preferences,
      folders: dirty.dirtyFolders ? local.folders : server.folders,
    } : {}),
    chats: mergedChats,
    // Keep local active selection when user has local state; avoids jarring jump.
    activeChatId: local.activeChatId ?? server.activeChatId,
    activeFolderId: local.activeFolderId ?? server.activeFolderId,
    activeMode: local.activeMode ?? server.activeMode,
  };
}
