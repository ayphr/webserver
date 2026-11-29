import { json, readJsonBody } from '../../lib/http';
import { requireAuth } from '../auth';
import {
  createAssistantMemory,
  deleteAssistantMemory,
  listAssistantMemories,
  updateAssistantMemory,
} from '../../lib/db/assistantMemories';

const MAX_MEMORY_CONTENT_LENGTH = 2_000;
const DEFAULT_PAGE_SIZE = 5;
const MAX_PAGE_SIZE = 100;

const parsePositiveInt = (value: string | null, fallback: number): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const handleAssistantMemoriesGet = requireAuth(async (request, user) => {
  const url = new URL(request.url);
  const page = parsePositiveInt(url.searchParams.get('page'), 1);
  const pageSize = Math.min(parsePositiveInt(url.searchParams.get('pageSize'), DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
  const result = await listAssistantMemories(user.uuid, page, pageSize);
  return json(result);
});

export const handleAssistantMemoryCreate = requireAuth(async (request, user) => {
  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body) || typeof body.content !== 'string') {
    return json({ error: 'content is required' }, 400);
  }
  const content = body.content.trim();
  if (!content || content.length > MAX_MEMORY_CONTENT_LENGTH) {
    return json({ error: 'invalid content' }, 400);
  }

  try {
    const memory = await createAssistantMemory(user.uuid, content);
    return json({ memory }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create memory';
    return json({ error: message }, 400);
  }
});

export const handleAssistantMemoryUpdate = requireAuth(async (request, user, params) => {
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);
  const body = await readJsonBody<unknown>(request);
  if (!isRecord(body) || typeof body.content !== 'string') {
    return json({ error: 'content is required' }, 400);
  }
  const content = body.content.trim();
  if (!content || content.length > MAX_MEMORY_CONTENT_LENGTH) {
    return json({ error: 'invalid content' }, 400);
  }

  const memory = await updateAssistantMemory(user.uuid, id, content);
  if (!memory) return json({ error: 'Memory not found' }, 404);
  return json({ memory });
});

export const handleAssistantMemoryDelete = requireAuth(async (_request, user, params) => {
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'invalid id' }, 400);

  const deleted = await deleteAssistantMemory(user.uuid, id);
  if (!deleted) return json({ error: 'Memory not found' }, 404);
  return json({ deleted: true });
});
