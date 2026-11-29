import { randomUUID } from 'node:crypto';
import { deleteObject, getObject, putObject } from '../objectStorage';
import {
  ASSISTANT_ATTACHMENTS_COLLECTION,
  getCollection,
  trackMongoOperation,
  type AssistantAttachmentDocument,
} from './internal';

export const ASSISTANT_ATTACHMENT_MAX_FILES_PER_MESSAGE = 5;
export const ASSISTANT_ATTACHMENT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const ASSISTANT_ATTACHMENT_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const ASSISTANT_ATTACHMENT_EXTRACTED_TEXT_MAX_CHARS = 40_000;

export const ASSISTANT_ATTACHMENT_ALLOWED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export type AssistantAttachmentMetadata = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  createdAt: number;
};

export type AssistantAttachmentRecord = AssistantAttachmentMetadata & {
  userUuid: string;
  data: Uint8Array;
  extractedText?: string;
};

const normalizeMimeType = (mimeType: string) => mimeType.trim().toLowerCase();

export function isAllowedAssistantAttachmentMimeType(mimeType: string): boolean {
  const normalized = normalizeMimeType(mimeType);
  return (ASSISTANT_ATTACHMENT_ALLOWED_MIME_TYPES as readonly string[]).includes(normalized);
}

function toMetadata(document: AssistantAttachmentDocument): AssistantAttachmentMetadata {
  return {
    id: document.id,
    name: document.name,
    mimeType: document.mimeType,
    size: document.size,
    createdAt: document.createdAt.getTime(),
  };
}

function decodeText(bytes: Uint8Array): string | undefined {
  try {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
    if (!text) return undefined;
    return text.slice(0, ASSISTANT_ATTACHMENT_EXTRACTED_TEXT_MAX_CHARS);
  } catch {
    return undefined;
  }
}

export function extractAssistantAttachmentText(mimeType: string, bytes: Uint8Array): string | undefined {
  const normalized = normalizeMimeType(mimeType);
  if (normalized.startsWith('text/') || normalized === 'application/json') {
    return decodeText(bytes);
  }
  return undefined;
}

function attachmentObjectName(userUuid: string, id: string): string {
  return `assistant-attachments/${userUuid}/${id}`;
}

export async function createAssistantAttachment(input: {
  userUuid: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}): Promise<AssistantAttachmentMetadata> {
  const assistantAttachments = await getCollection('assistantAttachments');
  const id = randomUUID();
  const now = new Date();
  const mimeType = normalizeMimeType(input.mimeType);
  const extractedText = extractAssistantAttachmentText(mimeType, input.bytes);
  const objectName = attachmentObjectName(input.userUuid, id);

  await putObject(objectName, input.bytes, mimeType);

  const document: AssistantAttachmentDocument = {
    id,
    userUuid: input.userUuid,
    name: input.name,
    mimeType,
    size: input.bytes.byteLength,
    createdAt: now,
    updatedAt: now,
    objectName,
    ...(extractedText ? { extractedText } : {}),
  };

  trackMongoOperation('insertOne', ASSISTANT_ATTACHMENTS_COLLECTION);
  await assistantAttachments.insertOne(document);
  return toMetadata(document);
}

export async function getAssistantAttachmentsForUser(
  userUuid: string,
  ids: readonly string[],
): Promise<AssistantAttachmentRecord[]> {
  if (ids.length === 0) return [];
  const assistantAttachments = await getCollection('assistantAttachments');
  trackMongoOperation('find', ASSISTANT_ATTACHMENTS_COLLECTION);
  const documents = await assistantAttachments
    .find({ userUuid, id: { $in: [...ids] } })
    .toArray();

  const byId = new Map(documents.map((document) => [document.id, document]));
  const records: AssistantAttachmentRecord[] = [];
  for (const id of ids) {
    const document = byId.get(id);
    if (!document?.objectName) continue;
    const object = await getObject(document.objectName);
    if (!object) continue;
    records.push({
      ...toMetadata(document),
      userUuid: document.userUuid,
      data: object.data,
      extractedText: document.extractedText,
    });
  }
  return records;
}

export async function deleteAssistantAttachmentsForUser(userUuid: string, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const assistantAttachments = await getCollection('assistantAttachments');
  trackMongoOperation('find', ASSISTANT_ATTACHMENTS_COLLECTION);
  const documents = await assistantAttachments
    .find({ userUuid, id: { $in: [...ids] } }, { projection: { id: 1, objectName: 1 } })
    .toArray();

  trackMongoOperation('deleteMany', ASSISTANT_ATTACHMENTS_COLLECTION);
  await assistantAttachments.deleteMany({ userUuid, id: { $in: [...ids] } });

  await Promise.all(
    documents
      .map((document) => document.objectName)
      .filter((name): name is string => Boolean(name))
      .map((name) => deleteObject(name).catch(() => undefined)),
  );
}

export async function deleteAllAssistantAttachmentsForUser(userUuid: string): Promise<void> {
  const assistantAttachments = await getCollection('assistantAttachments');
  trackMongoOperation('find', ASSISTANT_ATTACHMENTS_COLLECTION);
  const documents = await assistantAttachments
    .find({ userUuid }, { projection: { objectName: 1 } })
    .toArray();

  trackMongoOperation('deleteMany', ASSISTANT_ATTACHMENTS_COLLECTION);
  await assistantAttachments.deleteMany({ userUuid });

  await Promise.all(
    documents
      .map((document) => document.objectName)
      .filter((name): name is string => Boolean(name))
      .map((name) => deleteObject(name).catch(() => undefined)),
  );
}
