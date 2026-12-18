import { randomUUID } from 'node:crypto';
import { ASSISTANT_MEMORIES_COLLECTION, getCollection, trackMongoOperation, type AssistantMemoryDocument } from '../../lib/db/internal';

export const ASSISTANT_MEMORY_MAX_CONTENT_LENGTH = 2_000;
export const ASSISTANT_MEMORY_MAX_PER_USER = 200;
export const ASSISTANT_MEMORY_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export type AssistantMemory = {
  id: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  lastAccessedAt: number;
  expiresAt: number;
};

function toMemory(document: AssistantMemoryDocument): AssistantMemory {
  return {
    id: document.id,
    content: document.content,
    createdAt: document.createdAt.getTime(),
    updatedAt: document.updatedAt.getTime(),
    lastAccessedAt: document.lastAccessedAt.getTime(),
    expiresAt: document.expiresAt.getTime(),
  };
}

function touchDates(now = new Date()): Pick<AssistantMemoryDocument, 'lastAccessedAt' | 'expiresAt'> {
  return {
    lastAccessedAt: now,
    expiresAt: new Date(now.getTime() + ASSISTANT_MEMORY_TTL_MS),
  };
}

export type AssistantMemoryListPage = {
  memories: AssistantMemory[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export async function listAssistantMemories(
  userUuid: string,
  page = 1,
  pageSize = 5,
): Promise<AssistantMemoryListPage> {
  const assistantMemories = await getCollection('assistantMemories');
  const safePage = Math.max(1, Math.floor(page));
  const safePageSize = Math.min(Math.max(1, Math.floor(pageSize)), 100);
  const now = new Date();
  const filter = { userUuid, expiresAt: { $gt: now } };

  trackMongoOperation('countDocuments', ASSISTANT_MEMORIES_COLLECTION);
  const total = await assistantMemories.countDocuments(filter);
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const currentPage = Math.min(safePage, totalPages);
  const skip = (currentPage - 1) * safePageSize;

  trackMongoOperation('find', ASSISTANT_MEMORIES_COLLECTION);
  const documents = await assistantMemories
    .find(filter)
    .sort({ updatedAt: -1 })
    .skip(skip)
    .limit(safePageSize)
    .toArray();

  if (documents.length > 0) {
    const ids = documents.map((document) => document.id);
    const touched = touchDates(now);
    trackMongoOperation('updateMany', ASSISTANT_MEMORIES_COLLECTION);
    await assistantMemories.updateMany({ userUuid, id: { $in: ids } }, { $set: touched });
    return {
      memories: documents.map((document) => toMemory({ ...document, ...touched })),
      total,
      page: currentPage,
      pageSize: safePageSize,
      totalPages,
    };
  }

  return { memories: [], total, page: currentPage, pageSize: safePageSize, totalPages };
}

export async function createAssistantMemory(userUuid: string, content: string): Promise<AssistantMemory> {
  const assistantMemories = await getCollection('assistantMemories');
  const now = new Date();
  trackMongoOperation('countDocuments', ASSISTANT_MEMORIES_COLLECTION);
  const count = await assistantMemories.countDocuments({ userUuid, expiresAt: { $gt: now } });
  if (count >= ASSISTANT_MEMORY_MAX_PER_USER) {
    throw new Error('Memory limit reached');
  }

  const document: AssistantMemoryDocument = {
    id: randomUUID(),
    userUuid,
    content,
    createdAt: now,
    updatedAt: now,
    ...touchDates(now),
  };
  trackMongoOperation('insertOne', ASSISTANT_MEMORIES_COLLECTION);
  await assistantMemories.insertOne(document);
  return toMemory(document);
}

export async function updateAssistantMemory(
  userUuid: string,
  id: string,
  content: string,
): Promise<AssistantMemory | null> {
  const assistantMemories = await getCollection('assistantMemories');
  const now = new Date();
  const touched = touchDates(now);
  trackMongoOperation('findOneAndUpdate', ASSISTANT_MEMORIES_COLLECTION);
  const updated = await assistantMemories.findOneAndUpdate(
    { userUuid, id, expiresAt: { $gt: now } },
    { $set: { content, updatedAt: now, ...touched } },
    { returnDocument: 'after' },
  );
  return updated ? toMemory(updated) : null;
}

export async function deleteAssistantMemory(userUuid: string, id: string): Promise<boolean> {
  const assistantMemories = await getCollection('assistantMemories');
  trackMongoOperation('deleteOne', ASSISTANT_MEMORIES_COLLECTION);
  const result = await assistantMemories.deleteOne({ userUuid, id });
  return result.deletedCount === 1;
}

export async function deleteAllAssistantMemoriesForUser(userUuid: string): Promise<void> {
  const assistantMemories = await getCollection('assistantMemories');
  trackMongoOperation('deleteMany', ASSISTANT_MEMORIES_COLLECTION);
  await assistantMemories.deleteMany({ userUuid });
}
