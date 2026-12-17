import {
  ASSISTANT_MODES,
  ASSISTANT_NOTIFICATION_LEVELS,
  ASSISTANT_PERMISSION_LEVELS,
  ASSISTANT_VARIANTS,
  createDefaultAssistantState,
  type AssistantMode,
  type AssistantNotificationLevel,
  type AssistantPermissionLevel,
  type AssistantPreferences,
  type AssistantVariant,
  type User,
} from '@common';
import {
  createAssistantChat,
  createAssistantFolder,
  deleteAssistantChat,
  deleteAssistantFolder,
  getAssistantState,
  moveAssistantChat,
  renameAssistantChat,
  renameAssistantFolder,
  reorderAssistantFoldersForUser,
  setAssistantMessageFeedback,
  undoAssistantChatMessages,
  updateAssistantPreferences,
  updateAssistantSelection,
} from '../../lib/db';
import { json, readJsonBody } from '../../lib/http';
import { assistantChatsTotal, assistantFeedbackTotal } from '../../lib/metrics';
import { requireAuth } from '../auth';

const MAX_TITLE_LENGTH = 200;
const MAX_FOLDER_NAME_LENGTH = 100;
const MAX_ALLOWED_TOOLS = 100;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const requireString = (value: unknown, label: string, maxLength: number): string => {
  if (typeof value !== 'string' || value.length > maxLength) {
    throw new Error(`invalid ${label}`);
  }
  return value;
};

const requireNonEmptyString = (value: unknown, label: string, maxLength: number): string => {
  const trimmed = requireString(value, label, maxLength).trim();
  if (!trimmed) throw new Error(`invalid ${label}`);
  return trimmed;
};

const requireNumber = (value: unknown, label: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`invalid ${label}`);
  }
  return value;
};

const requireId = (value: unknown, label: string): string => {
  const id = requireString(value, label, 200);
  if (!id) throw new Error(`invalid ${label}`);
  return id;
};

const requireNullableId = (value: unknown, label: string): string | null => {
  if (value === null) return null;
  return requireId(value, label);
};

const requireVariant = (value: unknown, label: string): AssistantVariant => {
  if (typeof value !== 'string' || !ASSISTANT_VARIANTS.includes(value as AssistantVariant)) {
    throw new Error(`invalid ${label}`);
  }
  return value as AssistantVariant;
};

const requireMode = (value: unknown, label: string): AssistantMode => {
  if (typeof value !== 'string' || !ASSISTANT_MODES.includes(value as AssistantMode)) {
    throw new Error(`invalid ${label}`);
  }
  return value as AssistantMode;
};

const requirePermissionLevel = (value: unknown, label: string): AssistantPermissionLevel => {
  if (
    typeof value !== 'string' ||
    !ASSISTANT_PERMISSION_LEVELS.includes(value as AssistantPermissionLevel)
  ) {
    throw new Error(`invalid ${label}`);
  }
  return value as AssistantPermissionLevel;
};

const requireNotificationLevel = (value: unknown, label: string): AssistantNotificationLevel => {
  if (
    typeof value !== 'string' ||
    !ASSISTANT_NOTIFICATION_LEVELS.includes(value as AssistantNotificationLevel)
  ) {
    throw new Error(`invalid ${label}`);
  }
  return value as AssistantNotificationLevel;
};

export function parsePreferencesPatch(value: unknown): Partial<AssistantPreferences> {
  if (!isRecord(value)) throw new Error('invalid preferences');
  const patch: Partial<AssistantPreferences> = {};

  if (value.defaultVariant !== undefined) {
    patch.defaultVariant = requireVariant(value.defaultVariant, 'defaultVariant');
  }
  if (value.sendShortcut !== undefined) {
    if (value.sendShortcut !== 'enter' && value.sendShortcut !== 'shift-enter') {
      throw new Error('invalid sendShortcut');
    }
    patch.sendShortcut = value.sendShortcut;
  }
  if (value.permissionLevel !== undefined) {
    patch.permissionLevel = requirePermissionLevel(value.permissionLevel, 'permissionLevel');
  }
  if (value.notificationLevel !== undefined) {
    patch.notificationLevel = requireNotificationLevel(value.notificationLevel, 'notificationLevel');
  }
  if (value.allowedTools !== undefined) {
    if (!Array.isArray(value.allowedTools) || value.allowedTools.length > MAX_ALLOWED_TOOLS) {
      throw new Error('invalid allowedTools');
    }
    const allowedTools = value.allowedTools.map((tool, index) =>
      requireId(tool, `allowedTools[${index}]`),
    );
    if (new Set(allowedTools).size !== allowedTools.length) {
      throw new Error('duplicate allowed tool');
    }
    patch.allowedTools = allowedTools;
  }
  if (value.chatRetentionDays !== undefined) {
    const days = requireNumber(value.chatRetentionDays, 'chatRetentionDays');
    if (!Number.isInteger(days) || days < 0 || days > 3650) {
      throw new Error('invalid chatRetentionDays');
    }
    patch.chatRetentionDays = days;
  }
  if (value.piiRedactionEnabled !== undefined) {
    if (typeof value.piiRedactionEnabled !== 'boolean') {
      throw new Error('invalid piiRedactionEnabled');
    }
    patch.piiRedactionEnabled = value.piiRedactionEnabled;
  }

  return patch;
}

const errorResponse = (error: unknown, fallback: string) => {
  const message = error instanceof Error ? error.message : fallback;
  const status = message.endsWith('not found') ? 404 : 400;
  return json({ error: message }, status);
};

export const handleGetState = requireAuth(async (_request, user: User) => {
  const state = await getAssistantState(user.uuid);
  return json({ state: state ?? createDefaultAssistantState() });
});

export const handleAssistantPreferencesUpdate = requireAuth(async (request, user: User) => {
  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body)) return json({ error: 'request body must be valid JSON' }, 400);

  try {
    const patch = parsePreferencesPatch(body);
    const state = await updateAssistantPreferences(user.uuid, patch);
    return json({ state });
  } catch (error) {
    return errorResponse(error, 'invalid preferences');
  }
});

export const handleAssistantSelectionUpdate = requireAuth(async (request, user: User) => {
  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body)) return json({ error: 'request body must be valid JSON' }, 400);

  try {
    const selection: {
      activeChatId?: string | null;
      activeFolderId?: string | null;
      activeMode?: AssistantMode;
    } = {};
    if (body.activeChatId !== undefined) {
      selection.activeChatId = requireNullableId(body.activeChatId, 'activeChatId');
    }
    if (body.activeFolderId !== undefined) {
      selection.activeFolderId = requireNullableId(body.activeFolderId, 'activeFolderId');
    }
    if (body.activeMode !== undefined) {
      selection.activeMode = requireMode(body.activeMode, 'activeMode');
    }
    const state = await updateAssistantSelection(user.uuid, selection);
    return json({ state });
  } catch (error) {
    return errorResponse(error, 'invalid selection');
  }
});

export const handleAssistantFolderCreate = requireAuth(async (request, user: User) => {
  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body)) return json({ error: 'request body must be valid JSON' }, 400);

  try {
    const id = body.id !== undefined ? requireId(body.id, 'id') : crypto.randomUUID();
    const name = requireNonEmptyString(body.name, 'name', MAX_FOLDER_NAME_LENGTH);
    const state = await createAssistantFolder(user.uuid, { id, name });
    return json({ state }, 201);
  } catch (error) {
    return errorResponse(error, 'invalid folder');
  }
});

export const handleAssistantFolderRename = requireAuth(async (request, user: User, params) => {
  const folderId = typeof params.id === 'string' ? params.id : '';
  if (!folderId) return json({ error: 'invalid id' }, 400);

  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body)) return json({ error: 'request body must be valid JSON' }, 400);

  try {
    const name = requireNonEmptyString(body.name, 'name', MAX_FOLDER_NAME_LENGTH);
    const state = await renameAssistantFolder(user.uuid, folderId, name);
    return json({ state });
  } catch (error) {
    return errorResponse(error, 'invalid folder');
  }
});

export const handleAssistantFolderDelete = requireAuth(async (_request, user: User, params) => {
  const folderId = typeof params.id === 'string' ? params.id : '';
  if (!folderId) return json({ error: 'invalid id' }, 400);

  const state = await deleteAssistantFolder(user.uuid, folderId);
  return json({ state });
});

export const handleAssistantFoldersReorder = requireAuth(async (request, user: User) => {
  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body)) return json({ error: 'request body must be valid JSON' }, 400);

  try {
    const fromId = requireId(body.fromId, 'fromId');
    const toId = requireId(body.toId, 'toId');
    const state = await reorderAssistantFoldersForUser(user.uuid, fromId, toId);
    return json({ state });
  } catch (error) {
    return errorResponse(error, 'invalid folder reorder');
  }
});

export const handleAssistantChatCreate = requireAuth(async (request, user: User) => {
  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body)) return json({ error: 'request body must be valid JSON' }, 400);

  try {
    const id = body.id !== undefined ? requireId(body.id, 'id') : crypto.randomUUID();
    const mode = body.mode === undefined ? 'chat' : requireMode(body.mode, 'mode');
    const folderId =
      body.folderId === undefined ? null : requireNullableId(body.folderId, 'folderId');
    const defaultTitle = mode === 'task' ? 'New task' : 'New chat';
    const title =
      body.title === undefined
        ? defaultTitle
        : requireNonEmptyString(body.title, 'title', MAX_TITLE_LENGTH);
    const result = await createAssistantChat(user.uuid, { id, title, folderId, mode });
    assistantChatsTotal.labels('created').inc();
    return json(result, 201);
  } catch (error) {
    return errorResponse(error, 'invalid chat');
  }
});

export const handleAssistantChatRename = requireAuth(async (request, user: User, params) => {
  const chatId = typeof params.id === 'string' ? params.id : '';
  if (!chatId) return json({ error: 'invalid id' }, 400);

  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body)) return json({ error: 'request body must be valid JSON' }, 400);

  try {
    const title = requireNonEmptyString(body.title, 'title', MAX_TITLE_LENGTH);
    const state = await renameAssistantChat(user.uuid, chatId, title);
    assistantChatsTotal.labels('renamed').inc();
    return json({ state });
  } catch (error) {
    return errorResponse(error, 'invalid chat');
  }
});

export const handleAssistantChatMove = requireAuth(async (request, user: User, params) => {
  const chatId = typeof params.id === 'string' ? params.id : '';
  if (!chatId) return json({ error: 'invalid id' }, 400);

  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body)) return json({ error: 'request body must be valid JSON' }, 400);

  try {
    const folderId =
      body.folderId === undefined ? null : requireNullableId(body.folderId, 'folderId');
    const targetIndex = requireNumber(body.targetIndex, 'targetIndex');
    if (!Number.isInteger(targetIndex) || targetIndex < 0) {
      throw new Error('invalid targetIndex');
    }
    const state = await moveAssistantChat(user.uuid, chatId, folderId, targetIndex);
    assistantChatsTotal.labels('moved').inc();
    return json({ state });
  } catch (error) {
    return errorResponse(error, 'invalid chat move');
  }
});

const handleDeleteChat = requireAuth(async (_request, user: User, params) => {
  const chatId = typeof params.id === 'string' ? params.id : '';
  if (!chatId) return json({ error: 'invalid id' }, 400);

  const state = await deleteAssistantChat(user.uuid, chatId);
  assistantChatsTotal.labels('deleted').inc();
  return json({ state });
});

export { handleDeleteChat as handleAssistantDeleteChat };

export const handleAssistantMessageFeedback = requireAuth(async (request, user: User, params) => {
  const chatId = typeof params.id === 'string' ? params.id : '';
  const rawMessageId = typeof params.messageId === 'string' ? Number(params.messageId) : NaN;
  if (!chatId || !Number.isInteger(rawMessageId) || rawMessageId < 0) {
    return json({ error: 'invalid parameters' }, 400);
  }

  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body)) return json({ error: 'request body must be valid JSON' }, 400);

  const feedback = body.feedback;
  if (feedback !== null && feedback !== 'like' && feedback !== 'dislike') {
    return json({ error: 'invalid feedback' }, 400);
  }

  try {
    const { state, previousFeedback } = await setAssistantMessageFeedback(
      user.uuid,
      chatId,
      rawMessageId,
      feedback,
    );
    if ((feedback === 'like' || feedback === 'dislike') && previousFeedback !== feedback) {
      assistantFeedbackTotal.labels(feedback).inc();
    }
    return json({ state });
  } catch (error) {
    return errorResponse(error, 'invalid feedback');
  }
});

export const handleAssistantChatUndo = requireAuth(async (request, user: User, params) => {
  const chatId = typeof params.id === 'string' ? params.id : '';
  if (!chatId) return json({ error: 'invalid id' }, 400);

  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body)) return json({ error: 'request body must be valid JSON' }, 400);

  try {
    const fromMessageId = requireNumber(body.fromMessageId, 'fromMessageId');
    if (!Number.isInteger(fromMessageId) || fromMessageId < 0) {
      throw new Error('invalid fromMessageId');
    }
    const state = await undoAssistantChatMessages(user.uuid, chatId, fromMessageId);
    return json({ state });
  } catch (error) {
    return errorResponse(error, 'invalid undo');
  }
});
