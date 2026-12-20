import {
  ASSISTANT_MAX_COMPACTIONS,
  ASSISTANT_NOTIFICATION_LEVELS,
  ASSISTANT_PERMISSION_LEVELS,
  ASSISTANT_VARIANTS,
  DEFAULT_ASSISTANT_PREFERENCES,
  createDefaultAssistantState,
  moveAssistantChatsToFolder,
  placeAssistantChat,
  prependAssistantChat,
  reorderAssistantFolders,
  type AssistantChat,
  type AssistantCompaction,
  type AssistantFolder,
  type AssistantMessage,
  type AssistantMessageFeedback,
  type AssistantMode,
  type AssistantNotificationLevel,
  type AssistantPermissionLevel,
  type AssistantPreferences,
  type AssistantState,
  type AssistantVariant,
} from '@common';
import {
  ASSISTANT_STATES_COLLECTION,
  getCollection,
  trackMongoOperation,
  type AssistantStateDocument,
  type StreamResultRecord,
} from './internal';
import { deleteAssistantAttachmentsForUser } from './assistantAttachments';

const normalizePreferences = (
  value: AssistantPreferences | undefined,
): AssistantPreferences => {
  const defaultVariant =
    value?.defaultVariant && ASSISTANT_VARIANTS.includes(value.defaultVariant)
      ? value.defaultVariant
      : DEFAULT_ASSISTANT_PREFERENCES.defaultVariant;
  const permissionLevel =
    value?.permissionLevel && ASSISTANT_PERMISSION_LEVELS.includes(value.permissionLevel)
      ? value.permissionLevel
      : DEFAULT_ASSISTANT_PREFERENCES.permissionLevel;
  const notificationLevel =
    value?.notificationLevel && ASSISTANT_NOTIFICATION_LEVELS.includes(value.notificationLevel)
      ? value.notificationLevel
      : DEFAULT_ASSISTANT_PREFERENCES.notificationLevel;
  const chatRetentionDays =
    typeof value?.chatRetentionDays === 'number' &&
    Number.isInteger(value.chatRetentionDays) &&
    value.chatRetentionDays >= 0 &&
    value.chatRetentionDays <= 3650
      ? value.chatRetentionDays
      : (DEFAULT_ASSISTANT_PREFERENCES.chatRetentionDays ?? 0);
  const piiRedactionEnabled =
    typeof value?.piiRedactionEnabled === 'boolean'
      ? value.piiRedactionEnabled
      : (DEFAULT_ASSISTANT_PREFERENCES.piiRedactionEnabled ?? true);
  return {
    defaultVariant: defaultVariant as AssistantVariant,
    sendShortcut: value?.sendShortcut ?? DEFAULT_ASSISTANT_PREFERENCES.sendShortcut,
    permissionLevel: permissionLevel as AssistantPermissionLevel,
    notificationLevel: notificationLevel as AssistantNotificationLevel,
    allowedTools: Array.isArray(value?.allowedTools)
      ? value.allowedTools.filter((tool): tool is string => typeof tool === 'string')
      : [],
    chatRetentionDays,
    piiRedactionEnabled,
  };
};

/** Mongo field names cannot contain `.` or `$`. */
const streamResultKey = (chatId: string, messageId: number) =>
  `${chatId.replace(/[.$]/g, '_')}:${messageId}`;

/**
 * Fold server-authored stream results into the chats returned to a client.
 * Results win over stale placeholder/error messages with the same id, while
 * client-owned fields such as feedback are kept.
 */
export const mergeStreamResults = (
  state: AssistantState,
  records: Record<string, StreamResultRecord> | undefined,
): AssistantState => {
  const values = Object.values(records ?? {});
  if (values.length === 0) return state;

  const chats = [...state.chats];
  for (const record of values) {
    const existingChatIndex = chats.findIndex((chat) => chat.id === record.chatId);
    const existingChat = existingChatIndex >= 0 ? chats[existingChatIndex]! : undefined;
    const messages = [...(existingChat?.messages ?? [])];

    const upsert = (message: AssistantMessage) => {
      const index = messages.findIndex(
        (item) => item.id === message.id && item.role === message.role,
      );
      if (index < 0) {
        messages.push(message);
        return;
      }
      const existing = messages[index]!;
      messages[index] = {
        ...message,
        feedback: existing.feedback ?? message.feedback ?? null,
      };
    };

    const hasMessage = (message: AssistantMessage) =>
      messages.some((item) => item.id === message.id && item.role === message.role);
    // A newer client chat means the user explicitly changed these messages
    // (for example with Undo). Do not resurrect them from the result store.
    const respectRemovals = Boolean(existingChat && existingChat.updatedAt > record.updatedAt);

    if (record.userMessage && (!respectRemovals || hasMessage(record.userMessage))) {
      upsert(record.userMessage);
    }
    if (record.assistantMessage && (!respectRemovals || hasMessage(record.assistantMessage))) {
      upsert(record.assistantMessage);
    }
    messages.sort((a, b) => a.id - b.id);

    const chat: AssistantChat = {
      id: record.chatId,
      title: existingChat?.title ?? record.chatTitle,
      folderId: existingChat?.folderId ?? null,
      mode: existingChat?.mode ?? record.mode,
      messages,
      createdAt: existingChat?.createdAt ?? record.createdAt,
      updatedAt: Math.max(existingChat?.updatedAt ?? 0, record.updatedAt),
      ...(existingChat?.order === undefined ? {} : { order: existingChat.order }),
      ...(existingChat?.contextSummary === undefined
        ? {}
        : { contextSummary: existingChat.contextSummary }),
      ...(existingChat?.compactedThroughMessageId === undefined
        ? {}
        : { compactedThroughMessageId: existingChat.compactedThroughMessageId }),
      ...(existingChat?.compactions === undefined ? {} : { compactions: existingChat.compactions }),
      ...(existingChat?.checklist === undefined ? {} : { checklist: existingChat.checklist }),
    };

    if (existingChatIndex >= 0) chats[existingChatIndex] = chat;
    else chats.unshift(chat);
  }

  return { ...state, chats };
};

const stripStoredFields = (document: AssistantStateDocument): AssistantState =>
  mergeStreamResults(
    {
      chats: (document.chats ?? []).map((chat) => ({ ...chat, mode: chat.mode ?? 'chat' })),
      folders: document.folders ?? [],
      activeChatId: document.activeChatId ?? null,
      activeFolderId: document.activeFolderId ?? null,
      activeMode: document.activeMode ?? 'chat',
      preferences: normalizePreferences(document.preferences),
    },
    document.streamResults,
  );

export async function getAssistantState(userUuid: string): Promise<AssistantState | null> {
  const assistantStates = await getCollection('assistantStates');
  trackMongoOperation('findOne', ASSISTANT_STATES_COLLECTION);
  const document = await assistantStates.findOne(
    { userUuid },
    { projection: { _id: 0, userUuid: 0, updatedAt: 0 } },
  );
  return document ? stripStoredFields(document as AssistantStateDocument) : null;
}

async function getOrCreateAssistantState(userUuid: string): Promise<AssistantState> {
  return (await getAssistantState(userUuid)) ?? createDefaultAssistantState();
}

/**
 * Build a Mongo upsert update without overlapping paths between `$set` and
 * `$setOnInsert` (Mongo rejects updates that touch the same path in both).
 */
export function buildAssistantStateUpsert(
  userUuid: string,
  setFields: Record<string, unknown>,
  updatedAt: Date = new Date(),
): {
  $set: Record<string, unknown>;
  $setOnInsert: Record<string, unknown>;
} {
  const $set: Record<string, unknown> = { ...setFields, updatedAt };
  const setKeys = Object.keys($set);
  const defaults: Record<string, unknown> = {
    ...createDefaultAssistantState(),
    userUuid,
  };
  const $setOnInsert: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(defaults)) {
    const conflicts = setKeys.some(
      (setKey) => setKey === key || setKey.startsWith(`${key}.`) || key.startsWith(`${setKey}.`),
    );
    if (!conflicts) {
      $setOnInsert[key] = value;
    }
  }
  return { $set, $setOnInsert };
}

export async function updateAssistantPreferences(
  userUuid: string,
  patch: Partial<AssistantPreferences>,
): Promise<AssistantState> {
  const assistantStates = await getCollection('assistantStates');
  const current = await getOrCreateAssistantState(userUuid);
  const preferences = normalizePreferences({ ...current.preferences, ...patch });
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid },
    buildAssistantStateUpsert(userUuid, { preferences }),
    { upsert: true },
  );
  return { ...current, preferences };
}

export async function updateAssistantSelection(
  userUuid: string,
  selection: {
    activeChatId?: string | null;
    activeFolderId?: string | null;
    activeMode?: AssistantMode;
  },
): Promise<AssistantState> {
  const assistantStates = await getCollection('assistantStates');
  const current = await getOrCreateAssistantState(userUuid);
  const activeChatId =
    selection.activeChatId !== undefined ? selection.activeChatId : current.activeChatId;
  const activeFolderId =
    selection.activeFolderId !== undefined ? selection.activeFolderId : current.activeFolderId;
  const activeMode = selection.activeMode !== undefined ? selection.activeMode : current.activeMode;

  if (activeChatId !== null && !current.chats.some((chat) => chat.id === activeChatId)) {
    throw new Error('Assistant chat not found');
  }
  if (activeFolderId !== null && !current.folders.some((folder) => folder.id === activeFolderId)) {
    throw new Error('Assistant folder not found');
  }

  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid },
    buildAssistantStateUpsert(userUuid, { activeChatId, activeFolderId, activeMode }),
    { upsert: true },
  );
  return { ...current, activeChatId, activeFolderId, activeMode };
}

export async function createAssistantFolder(
  userUuid: string,
  input: { id: string; name: string },
): Promise<AssistantState> {
  const assistantStates = await getCollection('assistantStates');
  const current = await getOrCreateAssistantState(userUuid);
  if (current.folders.some((folder) => folder.id === input.id)) {
    throw new Error('Duplicate folder id');
  }
  const firstOrder = current.folders.reduce(
    (minimum, item) => Math.min(minimum, item.order ?? 0),
    0,
  );
  const folder: AssistantFolder = {
    id: input.id,
    name: input.name,
    createdAt: Date.now(),
    order: firstOrder - 1,
  };
  const folders = [folder, ...current.folders];
  const activeFolderId = folder.id;
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid },
    buildAssistantStateUpsert(userUuid, { folders, activeFolderId }),
    { upsert: true },
  );
  return { ...current, folders, activeFolderId };
}

export async function renameAssistantFolder(
  userUuid: string,
  folderId: string,
  name: string,
): Promise<AssistantState> {
  const assistantStates = await getCollection('assistantStates');
  const current = await getOrCreateAssistantState(userUuid);
  if (!current.folders.some((folder) => folder.id === folderId)) {
    throw new Error('Assistant folder not found');
  }
  const folders = current.folders.map((folder) =>
    folder.id === folderId ? { ...folder, name } : folder,
  );
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid },
    { $set: { folders, updatedAt: new Date() } },
  );
  return { ...current, folders };
}

export async function deleteAssistantFolder(
  userUuid: string,
  folderId: string,
): Promise<AssistantState> {
  const assistantStates = await getCollection('assistantStates');
  const current = await getOrCreateAssistantState(userUuid);
  const folders = current.folders.filter((folder) => folder.id !== folderId);
  const chats = moveAssistantChatsToFolder(current.chats, folderId, null);
  const activeFolderId = current.activeFolderId === folderId ? null : current.activeFolderId;
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid },
    { $set: { folders, chats, activeFolderId, updatedAt: new Date() } },
  );
  return { ...current, folders, chats, activeFolderId };
}

export async function reorderAssistantFoldersForUser(
  userUuid: string,
  fromId: string,
  toId: string,
): Promise<AssistantState> {
  const assistantStates = await getCollection('assistantStates');
  const current = await getOrCreateAssistantState(userUuid);
  const folders = reorderAssistantFolders(current.folders, fromId, toId);
  if (folders !== current.folders) {
    trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
    await assistantStates.updateOne(
      { userUuid },
      { $set: { folders, updatedAt: new Date() } },
    );
  }
  return { ...current, folders };
}

export async function createAssistantChat(
  userUuid: string,
  input: { id: string; title: string; folderId: string | null; mode: AssistantMode },
): Promise<{ state: AssistantState; chat: AssistantChat }> {
  const assistantStates = await getCollection('assistantStates');
  const current = await getOrCreateAssistantState(userUuid);
  if (current.chats.some((chat) => chat.id === input.id)) {
    throw new Error('Duplicate chat id');
  }
  if (input.folderId !== null && !current.folders.some((folder) => folder.id === input.folderId)) {
    throw new Error('Assistant folder not found');
  }
  const now = Date.now();
  const chat: AssistantChat = {
    id: input.id,
    title: input.title,
    folderId: input.folderId,
    mode: input.mode,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
  const chats = prependAssistantChat(current.chats, chat);
  const activeChatId = chat.id;
  const activeMode = input.mode;
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid },
    buildAssistantStateUpsert(userUuid, { chats, activeChatId, activeMode }, new Date(now)),
    { upsert: true },
  );
  return { state: { ...current, chats, activeChatId, activeMode }, chat };
}

export async function renameAssistantChat(
  userUuid: string,
  chatId: string,
  title: string,
): Promise<AssistantState> {
  const assistantStates = await getCollection('assistantStates');
  const current = await getOrCreateAssistantState(userUuid);
  if (!current.chats.some((chat) => chat.id === chatId)) {
    throw new Error('Assistant chat not found');
  }
  const now = Date.now();
  const chats = current.chats.map((chat) =>
    chat.id === chatId ? { ...chat, title, updatedAt: now } : chat,
  );
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid },
    { $set: { chats, updatedAt: new Date(now) } },
  );
  return { ...current, chats };
}

export async function moveAssistantChat(
  userUuid: string,
  chatId: string,
  folderId: string | null,
  targetIndex: number,
): Promise<AssistantState> {
  const assistantStates = await getCollection('assistantStates');
  const current = await getOrCreateAssistantState(userUuid);
  if (!current.chats.some((chat) => chat.id === chatId)) {
    throw new Error('Assistant chat not found');
  }
  if (folderId !== null && !current.folders.some((folder) => folder.id === folderId)) {
    throw new Error('Assistant folder not found');
  }
  const chats = placeAssistantChat(current.chats, chatId, folderId, targetIndex);
  if (chats !== current.chats) {
    trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
    await assistantStates.updateOne(
      { userUuid },
      { $set: { chats, updatedAt: new Date() } },
    );
  }
  return { ...current, chats };
}

export async function setAssistantMessageFeedback(
  userUuid: string,
  chatId: string,
  messageId: number,
  feedback: AssistantMessageFeedback,
): Promise<{ state: AssistantState; previousFeedback: AssistantMessageFeedback | undefined }> {
  const assistantStates = await getCollection('assistantStates');
  const current = await getOrCreateAssistantState(userUuid);
  const chat = current.chats.find((item) => item.id === chatId);
  if (!chat) throw new Error('Assistant chat not found');
  const target = chat.messages.find(
    (item) => item.id === messageId && item.role === 'assistant',
  );
  if (!target) throw new Error('Assistant message not found');
  const previousFeedback = target.feedback;

  const now = Date.now();
  const chats = current.chats.map((item) =>
    item.id === chatId
      ? {
          ...item,
          messages: item.messages.map((msg) =>
            msg.id === messageId && msg.role === 'assistant' ? { ...msg, feedback } : msg,
          ),
          updatedAt: now,
        }
      : item,
  );
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid },
    { $set: { chats, updatedAt: new Date(now) } },
  );
  return { state: { ...current, chats }, previousFeedback };
}

export async function undoAssistantChatMessages(
  userUuid: string,
  chatId: string,
  fromMessageId: number,
): Promise<AssistantState> {
  const assistantStates = await getCollection('assistantStates');
  trackMongoOperation('findOne', ASSISTANT_STATES_COLLECTION);
  const document = await assistantStates.findOne(
    { userUuid },
    { projection: { _id: 0, userUuid: 0, updatedAt: 0 } },
  );
  const current = document
    ? stripStoredFields(document as AssistantStateDocument)
    : createDefaultAssistantState();
  const chat = current.chats.find((item) => item.id === chatId);
  if (!chat) throw new Error('Assistant chat not found');

  const removedMessages = chat.messages.filter((msg) => msg.id >= fromMessageId);
  const keptMessages = chat.messages.filter((msg) => msg.id < fromMessageId);
  const attachmentIds = Array.from(
    new Set(
      removedMessages.flatMap((msg) => (msg.attachments ?? []).map((att) => att.id)),
    ),
  );
  const now = Date.now();
  const chats = current.chats.map((item) =>
    item.id === chatId ? { ...item, messages: keptMessages, updatedAt: now } : item,
  );
  const remainingStreamResults = Object.fromEntries(
    Object.entries((document as AssistantStateDocument | null)?.streamResults ?? {}).filter(
      ([, record]) => !(record.chatId === chatId && record.messageId >= fromMessageId),
    ),
  );

  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid },
    {
      $set: {
        chats,
        streamResults: remainingStreamResults,
        updatedAt: new Date(now),
      },
    },
  );
  if (attachmentIds.length > 0) {
    try {
      await deleteAssistantAttachmentsForUser(userUuid, attachmentIds);
    } catch {
      // best-effort cleanup
    }
  }
  return { ...current, chats };
}

/**
 * Store a server-authored stream result atomically. Each result gets its own
 * field so concurrent streams cannot lose each other's updates, and client
 * state saves cannot overwrite them because they never touch `streamResults`.
 */
/** Keeps the server-authored result store from growing without bound. */
const MAX_STREAM_RESULTS = 200;

export async function saveStreamResult(
  userUuid: string,
  record: StreamResultRecord,
): Promise<void> {
  const assistantStates = await getCollection('assistantStates');
  trackMongoOperation('findOne', ASSISTANT_STATES_COLLECTION);
  const existing = await assistantStates.findOne(
    { userUuid },
    { projection: { _id: 0, streamResults: 1 } },
  );
  const key = streamResultKey(record.chatId, record.messageId);
  const olderResults = Object.entries((existing as AssistantStateDocument | null)?.streamResults ?? {})
    .filter(([resultKey]) => resultKey !== key)
    .sort((left, right) => (right[1]?.updatedAt ?? 0) - (left[1]?.updatedAt ?? 0));
  const unset = Object.fromEntries(
    olderResults.slice(MAX_STREAM_RESULTS - 1).map(([resultKey]) => [`streamResults.${resultKey}`, '']),
  );
  const update: Record<string, unknown> = buildAssistantStateUpsert(userUuid, {
    [`streamResults.${key}`]: record,
  });
  if (Object.keys(unset).length > 0) update.$unset = unset;
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne({ userUuid }, update, { upsert: true });
}

export async function deleteAssistantChat(userUuid: string, chatId: string): Promise<AssistantState> {
  const assistantStates = await getCollection('assistantStates');
  trackMongoOperation('findOne', ASSISTANT_STATES_COLLECTION);
  const document = await assistantStates.findOne(
    { userUuid },
    { projection: { _id: 0, userUuid: 0, updatedAt: 0 } },
  );
  const state = document
    ? stripStoredFields(document as AssistantStateDocument)
    : createDefaultAssistantState();
  const removedChat = state.chats.find((chat) => chat.id === chatId);
  const attachmentIds = Array.from(
    new Set(
      (removedChat?.messages ?? []).flatMap((message) =>
        (message.attachments ?? []).map((attachment) => attachment.id),
      ),
    ),
  );
  const next: AssistantState = {
    ...state,
    chats: state.chats.filter((chat) => chat.id !== chatId),
    activeChatId: state.activeChatId === chatId ? null : state.activeChatId,
  };
  const remainingStreamResults = Object.fromEntries(
    Object.entries((document as AssistantStateDocument | null)?.streamResults ?? {}).filter(
      ([, record]) => record.chatId !== chatId,
    ),
  );
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid },
    {
      $set: {
        ...next,
        userUuid,
        updatedAt: new Date(),
        streamResults: remainingStreamResults,
      },
    },
    { upsert: true },
  );
  if (attachmentIds.length > 0) {
    try {
      await deleteAssistantAttachmentsForUser(userUuid, attachmentIds);
    } catch {
      // best-effort cleanup
    }
  }
  return mergeStreamResults(next, remainingStreamResults);
}

/**
 * Build the single Mongo update that stores a compaction summary, marker,
 * and optional event together.
 */
export const buildAssistantContextUpdate = (
  context: { contextSummary: string; compactedThroughMessageId: number },
  event?: AssistantCompaction,
): Record<string, unknown> => {
  const update: Record<string, unknown> = {
    $set: {
      'chats.$[chat].contextSummary': context.contextSummary,
      'chats.$[chat].compactedThroughMessageId': context.compactedThroughMessageId,
      updatedAt: new Date(),
    },
  };
  if (event) {
    update.$push = {
      'chats.$[chat].compactions': {
        $each: [event],
        $slice: -ASSISTANT_MAX_COMPACTIONS,
      },
    };
  }
  return update;
};

/**
 * Persist the server-authored compaction summary for one chat without
 * rewriting message content or stream results.
 */
export async function updateAssistantChatContext(
  userUuid: string,
  chatId: string,
  context: { contextSummary: string; compactedThroughMessageId: number },
  event?: AssistantCompaction,
): Promise<void> {
  const assistantStates = await getCollection('assistantStates');
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid, 'chats.id': chatId },
    buildAssistantContextUpdate(context, event),
    { arrayFilters: [{ 'chat.id': chatId }] },
  );
}

export async function updateAssistantChatChecklist(
  userUuid: string,
  chatId: string,
  checklist: AssistantChat['checklist'],
): Promise<void> {
  const assistantStates = await getCollection('assistantStates');
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  const updatedAt = Date.now();
  const result = await assistantStates.updateOne(
    { userUuid, 'chats.id': chatId },
    {
      $set: {
        'chats.$[chat].checklist': checklist,
        'chats.$[chat].updatedAt': updatedAt,
        updatedAt: new Date(updatedAt),
      },
    },
    { arrayFilters: [{ 'chat.id': chatId }] },
  );
  if (result.matchedCount === 0) throw new Error('Assistant chat not found');
}
