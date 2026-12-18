import { createHash, randomUUID } from 'node:crypto';
import { deleteObject, getObject, putObject } from '../../lib/objectStorage';
import {
  ASSISTANT_ATTACHMENTS_COLLECTION,
  getCollection,
  trackMongoOperation,
  type AssistantAttachmentDocument,
} from '../../lib/db/internal';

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

const TEXT_LIKE_MIME_TYPES = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
]);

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

function isTextLikeMimeType(mimeType: string): boolean {
  const normalized = normalizeMimeType(mimeType);
  return normalized.startsWith('text/') || TEXT_LIKE_MIME_TYPES.has(normalized);
}

function normalizeAttachmentName(name: string): string {
  const normalized = name.trim().replace(/\s+/g, ' ');
  if (!normalized) return 'attachment';
  return normalized.slice(0, 255);
}

function normalizeTextBytes(bytes: Uint8Array): Uint8Array {
  // Normalize line endings and trim outer whitespace so equivalent text uploads dedupe.
  const text = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes)
    .replace(/\r\n?/g, '\n')
    .trim();
  return new TextEncoder().encode(text);
}

function normalizeAttachmentBytes(mimeType: string, bytes: Uint8Array): Uint8Array {
  if (isTextLikeMimeType(mimeType)) return normalizeTextBytes(bytes);
  // Binary formats (images/pdf/office docs): keep exact bytes.
  return bytes;
}

function attachmentContentHash(userUuid: string, mimeType: string, bytes: Uint8Array): string {
  return createHash('sha256')
    .update(userUuid)
    .update('\0')
    .update(normalizeMimeType(mimeType))
    .update('\0')
    .update(bytes)
    .digest('hex');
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
  if (isTextLikeMimeType(normalized)) {
    return decodeText(bytes);
  }
  return undefined;
}

function attachmentObjectName(userUuid: string, contentHash: string): string {
  return `assistant-attachments/${userUuid}/${contentHash}`;
}

export async function createAssistantAttachment(input: {
  userUuid: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}): Promise<AssistantAttachmentMetadata> {
  const assistantAttachments = await getCollection('assistantAttachments');
  const now = new Date();
  const mimeType = normalizeMimeType(input.mimeType);
  const name = normalizeAttachmentName(input.name);
  const normalizedBytes = normalizeAttachmentBytes(mimeType, input.bytes);
  const contentHash = attachmentContentHash(input.userUuid, mimeType, normalizedBytes);
  const objectName = attachmentObjectName(input.userUuid, contentHash);

  trackMongoOperation('findOne', ASSISTANT_ATTACHMENTS_COLLECTION);
  const existing = await assistantAttachments.findOne(
    { userUuid: input.userUuid, contentHash },
    { projection: { objectName: 1, extractedText: 1, size: 1 } },
  );

  if (!existing?.objectName) {
    await putObject(objectName, normalizedBytes, mimeType);
  }

  const extractedText = existing?.extractedText ?? extractAssistantAttachmentText(mimeType, normalizedBytes);
  const document: AssistantAttachmentDocument = {
    id: randomUUID(),
    userUuid: input.userUuid,
    name,
    mimeType,
    size: normalizedBytes.byteLength,
    createdAt: now,
    updatedAt: now,
    objectName,
    contentHash,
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
    .find({ userUuid, id: { $in: [...ids] } }, { projection: { id: 1, objectName: 1, contentHash: 1 } })
    .toArray();

  trackMongoOperation('deleteMany', ASSISTANT_ATTACHMENTS_COLLECTION);
  await assistantAttachments.deleteMany({ userUuid, id: { $in: [...ids] } });

  const objectNames = [...new Set(
    documents
      .map((document) => document.objectName)
      .filter((name): name is string => Boolean(name)),
  )];

  for (const objectName of objectNames) {
    const hash = documents.find((document) => document.objectName === objectName)?.contentHash;
    if (hash) {
      trackMongoOperation('countDocuments', ASSISTANT_ATTACHMENTS_COLLECTION);
      const remaining = await assistantAttachments.countDocuments({ userUuid, contentHash: hash });
      if (remaining > 0) continue;
    } else {
      trackMongoOperation('countDocuments', ASSISTANT_ATTACHMENTS_COLLECTION);
      const remaining = await assistantAttachments.countDocuments({ userUuid, objectName });
      if (remaining > 0) continue;
    }
    await deleteObject(objectName).catch(() => undefined);
  }
}

export async function deleteAllAssistantAttachmentsForUser(userUuid: string): Promise<void> {
  const assistantAttachments = await getCollection('assistantAttachments');
  trackMongoOperation('find', ASSISTANT_ATTACHMENTS_COLLECTION);
  const documents = await assistantAttachments
    .find({ userUuid }, { projection: { objectName: 1 } })
    .toArray();

  trackMongoOperation('deleteMany', ASSISTANT_ATTACHMENTS_COLLECTION);
  await assistantAttachments.deleteMany({ userUuid });

  const objectNames = [...new Set(
    documents
      .map((document) => document.objectName)
      .filter((name): name is string => Boolean(name)),
  )];
  await Promise.all(objectNames.map((name) => deleteObject(name).catch(() => undefined)));
}
