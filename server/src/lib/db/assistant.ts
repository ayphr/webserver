import {
  ASSISTANT_MAX_COMPACTIONS,
  ASSISTANT_NOTIFICATION_LEVELS,
  ASSISTANT_PERMISSION_LEVELS,
  ASSISTANT_VARIANTS,
  DEFAULT_ASSISTANT_PREFERENCES,
  createDefaultAssistantState,
  createDefaultOverviewLayout,
  parseOverviewLayout,
  type AssistantChat,
  type AssistantCompaction,
  type AssistantMessage,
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
  let overviewLayout = createDefaultOverviewLayout();
  try {
    if (value?.overviewLayout !== undefined) overviewLayout = parseOverviewLayout(value.overviewLayout);
  } catch {
    overviewLayout = createDefaultOverviewLayout();
  }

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
    overviewLayout,
  };
};

/**
 * Copy server-owned metadata onto a client chat. Fields absent from the stored
 * chat are removed so a client cannot reintroduce stale values.
 */
export const serverOwnedChatFields = (
  serverChat: AssistantChat | undefined,
  clientChat: AssistantChat,
): AssistantChat => {
  const next = { ...clientChat };
  if (serverChat?.contextSummary === undefined) delete next.contextSummary;
  else next.contextSummary = serverChat.contextSummary;
  if (serverChat?.compactedThroughMessageId === undefined) delete next.compactedThroughMessageId;
  else next.compactedThroughMessageId = serverChat.compactedThroughMessageId;
  if (serverChat?.compactions === undefined) delete next.compactions;
  else next.compactions = serverChat.compactions;
  if (serverChat?.checklist === undefined) delete next.checklist;
  else next.checklist = serverChat.checklist;
  return next;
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

export async function saveAssistantState(
  userUuid: string,
  state: AssistantState,
): Promise<AssistantState> {
  const assistantStates = await getCollection('assistantStates');
  trackMongoOperation('findOne', ASSISTANT_STATES_COLLECTION);
  const existing = await assistantStates.findOne(
    { userUuid },
    { projection: { _id: 0, chats: 1, preferences: 1 } },
  );
  // Compaction metadata is server-owned. A client state save may echo an old
  // summary or invent a `compactedThroughMessageId`; neither may move the
  // server-owned marker backwards.
  const serverOwnedFields = new Map(
    ((existing as AssistantStateDocument | null)?.chats ?? [])
      .filter(
        (chat) =>
          chat.contextSummary !== undefined ||
          chat.compactedThroughMessageId !== undefined ||
          chat.compactions !== undefined ||
          chat.checklist !== undefined,
      )
      .map((chat) => [chat.id, chat] as const),
  );
  const chats = state.chats.map((chat) =>
    serverOwnedChatFields(serverOwnedFields.get(chat.id), chat),
  );
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  const document: AssistantStateDocument = {
    ...state,
    preferences: {
      ...state.preferences,
      // The assistant mutation is the canonical writer; stale chat saves must not undo it.
      ...((existing as AssistantStateDocument | null)?.preferences?.overviewLayout !== undefined
        ? { overviewLayout: (existing as AssistantStateDocument).preferences?.overviewLayout }
        : {}),
    },
    chats,
    userUuid,
    updatedAt: new Date(),
  };
  await assistantStates.updateOne(
    { userUuid },
    { $set: document },
    { upsert: true },
  );
  return { ...state, preferences: document.preferences, chats };
}

/** Updates only the persisted dashboard layout, avoiding races with chat saves. */
export async function saveAssistantOverviewLayout(
  userUuid: string,
  layout: NonNullable<AssistantPreferences['overviewLayout']>,
): Promise<void> {
  const validatedLayout = parseOverviewLayout(layout);
  const assistantStates = await getCollection('assistantStates');
  trackMongoOperation('updateOne', ASSISTANT_STATES_COLLECTION);
  await assistantStates.updateOne(
    { userUuid },
    { $set: { 'preferences.overviewLayout': validatedLayout, updatedAt: new Date() } },
    { upsert: true },
  );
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
  const update: Record<string, unknown> = {
    $set: {
      [`streamResults.${key}`]: record,
      updatedAt: new Date(),
    },
    $setOnInsert: { ...createDefaultAssistantState(), userUuid },
  };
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
