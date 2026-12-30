import { json } from '../../lib/http';
import { requireAuth } from '../auth';
import { createLogger } from '../../lib/logger';
import { detectAvatarContentType } from '../../lib/avatars';
import {
  ASSISTANT_ATTACHMENT_ALLOWED_MIME_TYPES,
  ASSISTANT_ATTACHMENT_MAX_FILE_BYTES,
  ASSISTANT_ATTACHMENT_MAX_FILES_PER_MESSAGE,
  ASSISTANT_ATTACHMENT_MAX_TOTAL_BYTES,
  createAssistantAttachment,
  isAllowedAssistantAttachmentMimeType,
} from '../../lib/db/assistantAttachments';
import { getTeamForUser } from '../../lib/db/teams';
import { featureFlagDisabledResponse, isFeatureFlagEnabled } from '../../lib/featureFlags';

const EXTENSION_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

function resolveAttachmentMimeType(file: Blob): string {
  const raw = file.type?.trim().toLowerCase();
  if (raw && raw !== 'application/octet-stream') return raw;
  const name = file instanceof File ? file.name : '';
  const ext = name.includes('.') ? name.split('.').pop()?.toLowerCase() ?? '' : '';
  return EXTENSION_MIME_TYPES[ext] ?? raw ?? 'application/octet-stream';
}

const log = createLogger('assistant-attachments');

const MAX_FILE_MB = Math.round(ASSISTANT_ATTACHMENT_MAX_FILE_BYTES / (1024 * 1024));
const MAX_TOTAL_MB = Math.round(ASSISTANT_ATTACHMENT_MAX_TOTAL_BYTES / (1024 * 1024));

const handleAssistantAttachmentUpload = requireAuth(async (request, user) => {
  const team = await getTeamForUser(user);
  if (!(await isFeatureFlagEnabled('iris.attachmentsEnabled', { team, user }))) {
    return featureFlagDisabledResponse('iris.attachmentsEnabled');
  }
  const form = await request.formData().catch(() => null);
  const files = (form?.getAll('files') ?? []).flatMap((value) => typeof value === 'string' ? [] : [value]);

  if (files.length === 0) {
    return json({ error: 'files are required' }, 400);
  }
  if (files.length > ASSISTANT_ATTACHMENT_MAX_FILES_PER_MESSAGE) {
    return json({ error: `up to ${ASSISTANT_ATTACHMENT_MAX_FILES_PER_MESSAGE} files allowed` }, 400);
  }

  let totalBytes = 0;
  for (const file of files) {
    const name = file instanceof File ? file.name : 'attachment';
    if (!name || name.length > 255) {
      return json({ error: 'invalid attachment name' }, 400);
    }
    const mimeType = resolveAttachmentMimeType(file);
    if (!isAllowedAssistantAttachmentMimeType(mimeType)) {
      return json({
        error: 'unsupported attachment type',
        allowedMimeTypes: ASSISTANT_ATTACHMENT_ALLOWED_MIME_TYPES,
      }, 400);
    }
    if (file.size <= 0) {
      return json({ error: 'attachment file is empty' }, 400);
    }
    if (file.size > ASSISTANT_ATTACHMENT_MAX_FILE_BYTES) {
      return json({ error: `attachment must be at most ${MAX_FILE_MB} MB` }, 400);
    }
    totalBytes += file.size;
    if (totalBytes > ASSISTANT_ATTACHMENT_MAX_TOTAL_BYTES) {
      return json({ error: `attachments must be at most ${MAX_TOTAL_MB} MB total` }, 400);
    }
  }

  try {
    const attachments = [];
    for (const file of files) {
      const name = file instanceof File ? file.name : 'attachment';
      const mimeType = resolveAttachmentMimeType(file);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (mimeType.startsWith('image/')) {
        const detected = detectAvatarContentType(bytes);
        if (!detected || detected !== mimeType) {
          return json({ error: 'image attachment contents do not match its declared format' }, 400);
        }
      } else if (mimeType === 'application/pdf') {
        const isPdf = bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
        if (!isPdf) {
          return json({ error: 'PDF attachment contents do not match PDF format' }, 400);
        }
      }
      attachments.push(await createAssistantAttachment({
        userUuid: user.uuid,
        name,
        mimeType,
        bytes,
      }));
    }
    return json({ attachments }, 201);
  } catch (error) {
    log.warn({ error, userUuid: user.uuid }, 'failed to upload assistant attachments');
    return json({ error: 'Failed to upload attachments' }, 500);
  }
});

export { handleAssistantAttachmentUpload };
