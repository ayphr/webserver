import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  SUPPORT_ATTACHMENT_MAX_TICKET_BYTES,
  SUPPORT_ATTACHMENT_RETENTION_DAYS,
  SUPPORT_SUBJECT_MAX_LENGTH,
  SUPPORT_TICKET_LABEL_NAMES,
  SUPPORT_TICKET_STATUS_NAMES,
  type SupportTicketStatus,
} from '@common';
import {
  IconArrowLeft,
  IconLock,
  IconPaperclip,
  IconPlus,
  IconSend,
  IconX,
} from '@tabler/icons-react';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/query/keys';
import { Button, ConfirmDialog, Input, Modal, Pagination, UsernameDisplay } from '../common';
import '../common/Tabs.css';
import { NotificationMarkdown } from '../notifications/NotificationMarkdown';
import {
  SUPPORT_ATTACHMENT_ACCEPT,
  formatBytes,
  formatSupportDate,
  planPriorityLabel,
  validatePendingFiles,
} from './supportFormat';
import './Support.css';

type StatusTab = 'open' | 'closed' | 'all';

type Props = {
  initialTicketId?: string | null;
  onTicketChange?: (ticketId: string | null) => void;
};

const PAGE_SIZE = 15;

export function SupportPanel({ initialTicketId = null, onTicketChange }: Props) {
  const queryClient = useQueryClient();
  const [statusTab, setStatusTab] = useState<StatusTab>('open');
  const [page, setPage] = useState(1);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(initialTicketId);

  useEffect(() => {
    setSelectedTicketId(initialTicketId);
  }, [initialTicketId]);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isCloseConfirmOpen, setIsCloseConfirmOpen] = useState(false);

  // Create form state
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [createFiles, setCreateFiles] = useState<File[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const createFileRef = useRef<HTMLInputElement>(null);

  // Reply form state
  const [replyBody, setReplyBody] = useState('');
  const [replyFiles, setReplyFiles] = useState<File[]>([]);
  const [replyError, setReplyError] = useState<string | null>(null);
  const replyFileRef = useRef<HTMLInputElement>(null);

  const selectTicket = (id: string | null) => {
    setSelectedTicketId(id);
    setReplyBody('');
    setReplyFiles([]);
    setReplyError(null);
    onTicketChange?.(id);
  };

  const listQuery = useQuery({
    queryKey: queryKeys.supportTickets({ status: statusTab, page, pageSize: PAGE_SIZE }),
    queryFn: () => api.support.listMine({ status: statusTab, page, pageSize: PAGE_SIZE }),
  });

  const detailQuery = useQuery({
    queryKey: queryKeys.supportTicket(selectedTicketId ?? ''),
    queryFn: () => api.support.getMine(selectedTicketId!),
    enabled: Boolean(selectedTicketId),
  });

  const createMutation = useMutation({
    mutationFn: () => api.support.create({ subject: subject.trim(), body: body.trim(), files: createFiles }),
    onSuccess: (res) => {
      setIsCreateOpen(false);
      setSubject('');
      setBody('');
      setCreateFiles([]);
      setCreateError(null);
      void queryClient.invalidateQueries({ queryKey: ['support', 'tickets'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.staffTicketsSummary() });
      selectTicket(res.ticket.id);
    },
    onError: (err) => {
      setCreateError(err instanceof Error ? err.message : 'Failed to create ticket');
    },
  });

  const replyMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTicketId) throw new Error('No ticket selected');
      let attachmentIds: string[] = [];
      if (replyFiles.length > 0) {
        const uploaded = await api.support.uploadAttachments(selectedTicketId, replyFiles);
        attachmentIds = uploaded.attachments.map((a) => a.id);
      }
      return api.support.reply(selectedTicketId, {
        body: replyBody.trim(),
        attachmentIds,
      });
    },
    onSuccess: (res) => {
      setReplyBody('');
      setReplyFiles([]);
      setReplyError(null);
      queryClient.setQueryData(queryKeys.supportTicket(res.ticket.id), (prev: unknown) => {
        const current = (prev ?? {}) as { attachmentBytesUsed?: number };
        return {
          ticket: res.ticket,
          messages: res.messages,
          attachmentBytesUsed: current.attachmentBytesUsed ?? 0,
        };
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.supportTicket(res.ticket.id) });
      void queryClient.invalidateQueries({ queryKey: ['support', 'tickets'] });
    },
    onError: (err) => {
      setReplyError(err instanceof Error ? err.message : 'Failed to send reply');
    },
  });

  const closeMutation = useMutation({
    mutationFn: () => api.support.close(selectedTicketId!),
    onSuccess: () => {
      setIsCloseConfirmOpen(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.supportTicket(selectedTicketId!) });
      void queryClient.invalidateQueries({ queryKey: ['support', 'tickets'] });
    },
    onError: (err) => {
      setIsCloseConfirmOpen(false);
      setReplyError(err instanceof Error ? err.message : 'Failed to close ticket');
    },
  });

  const openLimit = listQuery.data?.openLimit ?? null;
  const openCount = listQuery.data?.openCount ?? 0;
  const atOpenLimit = openLimit !== null && openCount >= openLimit;

  const handlePickFiles = (
    files: FileList | null,
    existing: File[],
    setFiles: (next: File[]) => void,
    setError: (msg: string | null) => void,
  ) => {
    if (!files || files.length === 0) return;
    const incoming = Array.from(files);
    const err = validatePendingFiles(existing.length, incoming);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setFiles([...existing, ...incoming]);
  };

  if (selectedTicketId) {
    const detail = detailQuery.data;
    const ticket = detail?.ticket;
    const messages = detail?.messages ?? [];
    const isClosed = ticket?.status === 'closed';
    const planLabel = ticket ? planPriorityLabel(ticket.planTier) : null;
    const bytesUsed = detail?.attachmentBytesUsed ?? 0;

    return (
      <div className="support">
        <div className="support__detail-header">
          <div className="support__toolbar-group">
            <Button variant="secondary" onClick={() => selectTicket(null)}>
              <IconArrowLeft size={16} strokeWidth={1.5} />
              Back
            </Button>
            {ticket && (
              <div className="support__detail-heading">
                <h2 className="support__detail-title">
                  <span className="support__ticket-num">#{ticket.ticketNumber}</span>{' '}
                  {ticket.subject}
                </h2>
                <div className="support__badges">
                  <span className={`support__badge support__badge--${ticket.status}`}>
                    {SUPPORT_TICKET_STATUS_NAMES[ticket.status as SupportTicketStatus]}
                  </span>
                  {planLabel && (
                    <span className={`support__badge support__badge--${ticket.planTier}`}>
                      {planLabel} priority
                    </span>
                  )}
                  {ticket.labels.map((label) => (
                    <span key={label} className="support__badge">
                      {SUPPORT_TICKET_LABEL_NAMES[label]}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
          {ticket && !isClosed && (
            <Button variant="secondary" onClick={() => setIsCloseConfirmOpen(true)}>
              Close ticket
            </Button>
          )}
        </div>

        {detailQuery.isError && (
          <div className="support__notice support__notice--error" role="alert">
            <span>{detailQuery.error instanceof Error ? detailQuery.error.message : 'Failed to load ticket'}</span>
            <Button variant="secondary" type="button" onClick={() => void detailQuery.refetch()}>
              Retry
            </Button>
          </div>
        )}

        {detailQuery.isLoading ? (
          <div className="support__empty">Loading ticket…</div>
        ) : ticket && (
          <div className="support__thread">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`support__message${msg.authorRole === 'staff' ? ' support__message--staff' : ''}`}
              >
                <div className="support__message-header">
                  <div className="support__message-author">
                    <UsernameDisplay username={msg.authorUsername} avatarSize={22} />
                    {msg.authorRole === 'staff' && (
                      <span className="support__badge support__badge--staff">Staff</span>
                    )}
                  </div>
                  <span>{formatSupportDate(msg.createdAt)}</span>
                </div>
                <div className="support__message-body">
                  <NotificationMarkdown content={msg.body} />
                </div>
                {msg.attachments.length > 0 && (
                  <div className="support__attachments">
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
                          href={api.support.attachmentUrl(ticket.id, att.id)}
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
            ))}

            {isClosed ? (
              <div className="support__notice">
                <IconLock size={16} strokeWidth={1.5} />
                <span>This ticket is closed and cannot be reopened. Open a new ticket if you need further help.</span>
              </div>
            ) : (
              <div className="support__composer">
                <textarea
                  className="support__textarea"
                  placeholder="Write a reply (Markdown supported)…"
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  disabled={replyMutation.isPending}
                />
                {replyFiles.length > 0 && (
                  <div className="support__file-list">
                    {replyFiles.map((file, idx) => (
                      <span key={`${file.name}-${idx}`} className="support__file-pill">
                        <span>{file.name} ({formatBytes(file.size)})</span>
                        <button
                          type="button"
                          className="support__file-remove"
                          aria-label={`Remove ${file.name}`}
                          onClick={() => setReplyFiles(replyFiles.filter((_, i) => i !== idx))}
                        >
                          <IconX size={13} strokeWidth={1.5} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {replyError && <p className="support__error" role="alert">{replyError}</p>}
                <div className="support__composer-actions">
                  <div className="support__toolbar-group">
                    <input
                      ref={replyFileRef}
                      type="file"
                      multiple
                      accept={SUPPORT_ATTACHMENT_ACCEPT}
                      hidden
                      onChange={(e) => {
                        handlePickFiles(e.target.files, replyFiles, setReplyFiles, setReplyError);
                        e.target.value = '';
                      }}
                    />
                    <Button
                      variant="secondary"
                      type="button"
                      onClick={() => replyFileRef.current?.click()}
                      disabled={replyMutation.isPending}
                    >
                      <IconPaperclip size={16} strokeWidth={1.5} />
                      Attach files
                    </Button>
                    <span className="support__label">
                      {formatBytes(bytesUsed)} / {formatBytes(SUPPORT_ATTACHMENT_MAX_TICKET_BYTES)} used
                    </span>
                  </div>
                  <Button
                    variant="primary"
                    isLoading={replyMutation.isPending}
                    disabled={!replyBody.trim() || replyMutation.isPending}
                    onClick={() => replyMutation.mutate()}
                  >
                    <IconSend size={16} strokeWidth={1.5} />
                    Send reply
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        <ConfirmDialog
          isOpen={isCloseConfirmOpen}
          title="Close support ticket?"
          confirmText="Close ticket"
          cancelText="Cancel"
          isDangerous
          onCancel={() => setIsCloseConfirmOpen(false)}
          onConfirm={() => closeMutation.mutate()}
        >
          <p>Closed tickets cannot be reopened. Attachments are automatically removed {SUPPORT_ATTACHMENT_RETENTION_DAYS} days after closure.</p>
        </ConfirmDialog>
      </div>
    );
  }

  const tickets = listQuery.data?.tickets ?? [];
  const totalPages = listQuery.data?.totalPages ?? 1;

  return (
    <div className="support">
      <div className="support__toolbar">
        <div className="ui-tabs" role="tablist" aria-label="Ticket status filter">
          {(['open', 'closed', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={statusTab === tab}
              className={`ui-tab${statusTab === tab ? ' ui-tab--active' : ''}`}
              onClick={() => {
                setStatusTab(tab);
                setPage(1);
              }}
            >
              {tab === 'open' ? 'Open' : tab === 'closed' ? 'Closed' : 'All'}
            </button>
          ))}
        </div>
        <Button
          variant="primary"
          disabled={atOpenLimit}
          onClick={() => {
            setCreateError(null);
            setIsCreateOpen(true);
          }}
        >
          <IconPlus size={16} strokeWidth={1.5} />
          New ticket
        </Button>
      </div>

      {atOpenLimit && (
        <div className="support__notice support__notice--warning">
          <IconLock size={16} strokeWidth={1.5} />
          <span>Suspended accounts can have at most {openLimit} open support tickets at a time. Close an existing ticket to open a new one.</span>
        </div>
      )}

      {listQuery.isError && (
        <div className="support__notice support__notice--error" role="alert">
          <span>{listQuery.error instanceof Error ? listQuery.error.message : 'Failed to load tickets'}</span>
          <Button variant="secondary" type="button" onClick={() => void listQuery.refetch()}>
            Retry
          </Button>
        </div>
      )}

      {listQuery.isLoading ? (
        <div className="support__empty">Loading tickets…</div>
      ) : tickets.length === 0 ? (
        <div className="support__empty">
          {statusTab === 'open'
            ? 'You have no open support tickets.'
            : statusTab === 'closed'
              ? 'No closed tickets yet.'
              : 'No support tickets yet.'}
        </div>
      ) : (
        <>
          <div className="support__list">
            {tickets.map((ticket) => {
              const planLabel = planPriorityLabel(ticket.planTier);
              return (
                <button
                  key={ticket.id}
                  type="button"
                  className="support__row support__row--clickable"
                  onClick={() => selectTicket(ticket.id)}
                >
                  <div className="support__row-main">
                    <div className="support__row-title">
                      <span className="support__ticket-num">#{ticket.ticketNumber}</span>
                      <span>{ticket.subject}</span>
                    </div>
                    <div className="support__row-meta">
                      <span>Updated {formatSupportDate(ticket.lastMessageAt)}</span>
                      {ticket.labels.map((label) => (
                        <span key={label} className="support__badge">
                          {SUPPORT_TICKET_LABEL_NAMES[label]}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="support__row-side">
                    <div className="support__badges">
                      {planLabel && (
                        <span className={`support__badge support__badge--${ticket.planTier}`}>
                          {planLabel}
                        </span>
                      )}
                      <span className={`support__badge support__badge--${ticket.status}`}>
                        {SUPPORT_TICKET_STATUS_NAMES[ticket.status]}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          {totalPages > 1 && (
            <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
          )}
        </>
      )}

      <Modal
        isOpen={isCreateOpen}
        title="Open support ticket"
        confirmText="Submit ticket"
        cancelText="Cancel"
        confirmDisabled={subject.trim().length < 3 || !body.trim() || createMutation.isPending}
        onClose={() => setIsCreateOpen(false)}
        onConfirm={async () => {
          if (subject.trim().length < 3 || !body.trim()) return false;
          try {
            await createMutation.mutateAsync();
            return true;
          } catch {
            return false;
          }
        }}
      >
        <div className="support">
          <div className="support__field">
            <label className="support__label" htmlFor="support-subject">Subject</label>
            <Input
              id="support-subject"
              placeholder="Brief summary of the issue"
              value={subject}
              maxLength={SUPPORT_SUBJECT_MAX_LENGTH}
              onChange={(e) => setSubject(e.target.value)}
              required
              fullWidth
            />
          </div>
          <div className="support__field">
            <label className="support__label" htmlFor="support-body">Message</label>
            <textarea
              id="support-body"
              className="support__textarea"
              placeholder="Describe what happened (Markdown supported)…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              required
            />
          </div>
          <div className="support__field">
            <div className="support__toolbar-group">
              <input
                ref={createFileRef}
                type="file"
                multiple
                accept={SUPPORT_ATTACHMENT_ACCEPT}
                hidden
                onChange={(e) => {
                  handlePickFiles(e.target.files, createFiles, setCreateFiles, setCreateError);
                  e.target.value = '';
                }}
              />
              <Button variant="secondary" type="button" onClick={() => createFileRef.current?.click()}>
                <IconPaperclip size={16} strokeWidth={1.5} />
                Attach files
              </Button>
              <span className="support__label">Images, PDF, or text files (up to 10 MB each)</span>
            </div>
            {createFiles.length > 0 && (
              <div className="support__file-list">
                {createFiles.map((file, idx) => (
                  <span key={`${file.name}-${idx}`} className="support__file-pill">
                    <span>{file.name} ({formatBytes(file.size)})</span>
                    <button
                      type="button"
                      className="support__file-remove"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => setCreateFiles(createFiles.filter((_, i) => i !== idx))}
                    >
                      <IconX size={13} strokeWidth={1.5} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
          {createError && <p className="support__error" role="alert">{createError}</p>}
        </div>
      </Modal>
    </div>
  );
}
