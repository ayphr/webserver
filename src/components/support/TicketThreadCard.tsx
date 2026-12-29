import { useRef, useState } from 'react';
import {
  SUPPORT_ATTACHMENT_RETENTION_DAYS,
  type SupportTicketMessage,
} from '@common';
import {
  IconArrowUp,
  IconLock,
  IconPaperclip,
  IconX,
} from '@tabler/icons-react';
import { api } from '../../lib/api';
import { Avatar } from '../common';
import { NotificationMarkdown } from '../notifications/NotificationMarkdown';
import {
  SUPPORT_ATTACHMENT_ACCEPT,
  formatBytes,
  formatSupportDate,
  validatePendingFiles,
} from './supportFormat';

type Props = {
  ticketId: string;
  message: SupportTicketMessage;
  replies: SupportTicketMessage[];
  viewerUsername: string;
  viewerAvatarUrl?: string;
  canReply: boolean;
  isStaffView?: boolean;
  forceInternalReply?: boolean;
  onSubmitReply: (payload: {
    parentMessageId: string;
    body: string;
    isInternalNote: boolean;
    files: File[];
  }) => Promise<void>;
};

function MessageBlock({
  ticketId,
  msg,
  isStaffView,
}: {
  ticketId: string;
  msg: SupportTicketMessage;
  isStaffView: boolean;
}) {
  return (
    <div className={`ticket-card__item${msg.isInternalNote ? ' ticket-card__item--internal' : ''}`}>
      <div className="ticket-card__header">
        <Avatar
          username={msg.authorUsername}
          avatarUrl={msg.authorAvatarUrl}
          size={20}
        />
        <span className="ticket-view__author-name">{msg.authorUsername}</span>
        {msg.isInternalNote ? (
          <span className="support__badge support__badge--internal">
            <IconLock size={11} strokeWidth={1.75} />
            Internal note
          </span>
        ) : (msg.authorRole === 'staff' && isStaffView) ? (
          <span className="support__badge support__badge--staff">Staff</span>
        ) : null}
        <span className="ticket-card__time">{formatSupportDate(msg.createdAt)}</span>
      </div>
      <div className="ticket-card__body">
        <NotificationMarkdown content={msg.body} />
      </div>
      {msg.attachments.length > 0 && (
        <div className="support__attachments ticket-card__attachments">
          {msg.attachments.map((att) => (
            att.deletedAt ? (
              <span key={att.id} className="support__attachment support__attachment--removed">
                <IconPaperclip size={14} strokeWidth={1.5} />
                <span className="support__attachment-name">{att.name}</span>
                <span>Removed after {SUPPORT_ATTACHMENT_RETENTION_DAYS} days</span>
              </span>
            ) : (
              <a
                key={att.id}
                className="support__attachment"
                href={api.support.attachmentUrl(ticketId, att.id)}
                target="_blank"
                rel="noreferrer"
              >
                <IconPaperclip size={14} strokeWidth={1.5} />
                <span className="support__attachment-name">{att.name}</span>
                <span>{formatBytes(att.size)}</span>
              </a>
            )
          ))}
        </div>
      )}
    </div>
  );
}

export function TicketThreadCard({
  ticketId,
  message,
  replies,
  viewerUsername,
  viewerAvatarUrl,
  canReply,
  isStaffView = false,
  forceInternalReply = false,
  onSubmitReply,
}: Props) {
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const isInternal = message.isInternalNote || forceInternalReply;

  const handlePickFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const incoming = Array.from(list);
    const err = validatePendingFiles(files.length, incoming);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setFiles([...files, ...incoming]);
  };

  const submit = async () => {
    const trimmed = body.trim();
    if (!trimmed || isSending) return;
    setIsSending(true);
    setError(null);
    try {
      await onSubmitReply({
        parentMessageId: message.id,
        body: trimmed,
        isInternalNote: isInternal,
        files,
      });
      setBody('');
      setFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reply');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className={`ticket-card${message.isInternalNote ? ' ticket-card--internal' : ''}`}>
      <div className="ticket-card__messages">
        <MessageBlock ticketId={ticketId} msg={message} isStaffView={isStaffView} />
        {replies.map((reply) => (
          <div key={reply.id} className="ticket-card__subreply">
            <MessageBlock ticketId={ticketId} msg={reply} isStaffView={isStaffView} />
          </div>
        ))}
      </div>

      {canReply && (
        <div className="ticket-card__reply-bar">
          <div className="ticket-card__reply-row">
            <Avatar username={viewerUsername} avatarUrl={viewerAvatarUrl} size={20} />
            <textarea
              rows={1}
              className="ticket-view__composer-input"
              aria-label={isInternal ? 'Internal reply' : 'Reply'}
              placeholder={isInternal ? 'Leave an internal reply…' : 'Leave a reply…'}
              value={body}
              disabled={isSending}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && body.trim() && !isSending) {
                  e.preventDefault();
                  void submit();
                }
              }}
            />
            <div className="ticket-view__composer-actions">
              <input
                ref={fileRef}
                type="file"
                multiple
                accept={SUPPORT_ATTACHMENT_ACCEPT}
                hidden
                onChange={(e) => {
                  handlePickFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="ticket-view__composer-icon"
                aria-label="Attach files"
                title="Attach files"
                disabled={isSending}
                onClick={() => fileRef.current?.click()}
              >
                <IconPaperclip size={15} strokeWidth={1.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`ticket-view__send-btn${body.trim() ? ' is-ready' : ''}${isInternal ? ' is-internal' : ''}`}
                aria-label={isInternal ? 'Send internal reply' : 'Send reply'}
                title={isInternal ? 'Send internal reply (⌘/Ctrl+Enter)' : 'Send reply (⌘/Ctrl+Enter)'}
                disabled={!body.trim() || isSending}
                onClick={() => void submit()}
              >
                <IconArrowUp size={14} strokeWidth={2} />
              </button>
            </div>
          </div>

          {(files.length > 0 || error) && (
            <div className="ticket-card__reply-meta">
              {files.length > 0 && (
                <div className="support__file-list">
                  {files.map((file, idx) => (
                    <span key={`${file.name}-${idx}`} className="support__file-pill">
                      <span>{file.name} ({formatBytes(file.size)})</span>
                      <button
                        type="button"
                        className="support__file-remove"
                        aria-label={`Remove ${file.name}`}
                        onClick={() => setFiles(files.filter((_, i) => i !== idx))}
                      >
                        <IconX size={13} strokeWidth={1.5} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {error && <p className="support__error" role="alert">{error}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
