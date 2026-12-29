import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  SUPPORT_ATTACHMENT_RETENTION_DAYS,
  SUPPORT_SUBJECT_MAX_LENGTH,
  SUPPORT_TICKET_LABELS,
  SUPPORT_TICKET_LABEL_NAMES,
  SUPPORT_TICKET_PRIORITY_NAMES,
  SUPPORT_TICKET_STATUS_NAMES,
  type StaffTicketView,
  type SupportTicketLabel,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from '@common';
import {
  IconAlertCircle,
  IconArrowLeft,
  IconArrowUp,
  IconCircleCheck,
  IconCircleDashed,
  IconClock,
  IconFlag,
  IconLock,
  IconPaperclip,
  IconSparkles,
  IconTag,
  IconTrash,
  IconUserCircle,
  IconX,
} from '@tabler/icons-react';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/query/keys';
import {
  Avatar,
  BulkActionBar,
  Button,
  Checkbox,
  ConfirmDialog,
  Input,
  Pagination,
  Select,
  useBulkSelection,
} from '../common';
import '../common/Tabs.css';
import { NotificationMarkdown } from '../notifications/NotificationMarkdown';
import {
  SUPPORT_ATTACHMENT_ACCEPT,
  formatBytes,
  formatSupportDate,
  planPriorityLabel,
  priorityBadgeClass,
  validatePendingFiles,
} from '../support/supportFormat';
import '../support/Support.css';

type Props = {
  currentUserUuid?: string;
  initialTicketId?: string | null;
  onTicketChange?: (ticketId: string | null) => void;
};

const PAGE_SIZE = 20;

function renderStatusIcon(status: SupportTicketStatus) {
  if (status === 'closed') {
    return <IconCircleCheck size={15} strokeWidth={1.75} className="ticket-view__prop-icon ticket-view__prop-icon--closed" />;
  }
  if (status === 'pending_staff' || status === 'pending_user') {
    return <IconClock size={15} strokeWidth={1.75} className="ticket-view__prop-icon ticket-view__prop-icon--pending" />;
  }
  return <IconCircleDashed size={15} strokeWidth={1.75} className="ticket-view__prop-icon ticket-view__prop-icon--open" />;
}

function renderPriorityIcon(priority: SupportTicketPriority) {
  if (priority === 'urgent') {
    return <IconAlertCircle size={15} strokeWidth={1.75} className="ticket-view__prop-icon ticket-view__prop-icon--urgent" />;
  }
  if (priority === 'high') {
    return <IconFlag size={15} strokeWidth={1.75} className="ticket-view__prop-icon ticket-view__prop-icon--high" />;
  }
  return <IconFlag size={15} strokeWidth={1.5} className="ticket-view__prop-icon" />;
}

export function TicketsPanel({ currentUserUuid, initialTicketId = null, onTicketChange }: Props) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<StaffTicketView>('untriaged');
  const [search, setSearch] = useState('');
  const [labelFilter, setLabelFilter] = useState<SupportTicketLabel | ''>('');
  const [priorityFilter, setPriorityFilter] = useState<SupportTicketPriority | ''>('');
  const [page, setPage] = useState(1);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(initialTicketId);

  useEffect(() => {
    setSelectedTicketId(initialTicketId);
  }, [initialTicketId]);

  const selection = useBulkSelection<string>();

  // Composer state
  const [messageBody, setMessageBody] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [composerError, setComposerError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Editable metadata state
  const [subjectDraft, setSubjectDraft] = useState('');
  const [isEditingLabels, setIsEditingLabels] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isBulkCloseOpen, setIsBulkCloseOpen] = useState(false);
  const [isBulkWorking, setIsBulkWorking] = useState(false);

  const selectTicket = (id: string | null) => {
    setSelectedTicketId(id);
    setMessageBody('');
    setPendingFiles([]);
    setComposerError(null);
    setMetaError(null);
    setIsInternalNote(false);
    setIsEditingLabels(false);
    onTicketChange?.(id);
  };

  const summaryQuery = useQuery({
    queryKey: queryKeys.staffTicketsSummary(),
    queryFn: () => api.support.staff.summary(),
  });

  const staffUsersQuery = useQuery({
    queryKey: queryKeys.staffMembers(),
    queryFn: () => api.staff.listUsers({ role: 'staff', page: 1, pageSize: 100 }),
  });

  const listQuery = useQuery({
    queryKey: queryKeys.staffTickets({
      view,
      label: labelFilter || undefined,
      priority: priorityFilter || undefined,
      q: search.trim() || undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
    queryFn: () => api.support.staff.list({
      view,
      label: labelFilter || undefined,
      priority: priorityFilter || undefined,
      q: search.trim() || undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
  });

  const detailQuery = useQuery({
    queryKey: queryKeys.staffTicket(selectedTicketId ?? ''),
    queryFn: () => api.support.staff.get(selectedTicketId!),
    enabled: Boolean(selectedTicketId),
  });

  const activeTicket = detailQuery.data?.ticket;
  useEffect(() => {
    if (activeTicket) {
      setSubjectDraft(activeTicket.subject);
      if (activeTicket.status === 'closed') setIsInternalNote(true);
    }
  }, [activeTicket]);

  const invalidateAll = (ticketId?: string) => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.staffTicketsSummary() });
    void queryClient.invalidateQueries({ queryKey: ['staff', 'tickets'] });
    if (ticketId) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.staffTicket(ticketId) });
    }
  };

  const updateMutation = useMutation({
    mutationFn: (patch: Parameters<typeof api.support.staff.update>[1]) =>
      api.support.staff.update(selectedTicketId!, patch),
    onSuccess: (res) => {
      setMetaError(null);
      queryClient.setQueryData(queryKeys.staffTicket(res.ticket.id), (prev: unknown) => {
        if (!prev || typeof prev !== 'object') return prev;
        return { ...(prev as Record<string, unknown>), ticket: res.ticket };
      });
      invalidateAll(res.ticket.id);
    },
    onError: (err) => {
      setMetaError(err instanceof Error ? err.message : 'Failed to update ticket');
    },
  });

  const messageMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTicketId) throw new Error('No ticket selected');
      let attachmentIds: string[] = [];
      if (pendingFiles.length > 0) {
        const uploaded = await api.support.staff.uploadAttachments(selectedTicketId, pendingFiles);
        attachmentIds = uploaded.attachments.map((a) => a.id);
      }
      return api.support.staff.postMessage(selectedTicketId, {
        body: messageBody.trim(),
        isInternalNote,
        attachmentIds,
      });
    },
    onSuccess: (res) => {
      setMessageBody('');
      setPendingFiles([]);
      setComposerError(null);
      invalidateAll(res.ticket.id);
    },
    onError: (err) => {
      setComposerError(err instanceof Error ? err.message : 'Failed to send message');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.support.staff.delete(selectedTicketId!),
    onSuccess: () => {
      setIsDeleteOpen(false);
      selectTicket(null);
      invalidateAll();
    },
    onError: (err) => {
      setIsDeleteOpen(false);
      setMetaError(err instanceof Error ? err.message : 'Failed to delete ticket');
    },
  });

  const handleBulkClose = async () => {
    const ids = Array.from(selection.selectedIds);
    if (ids.length === 0) return;
    setIsBulkWorking(true);
    try {
      await Promise.allSettled(
        ids.map((id) => api.support.staff.update(id, { status: 'closed' })),
      );
      selection.clear();
      setIsBulkCloseOpen(false);
      invalidateAll();
    } finally {
      setIsBulkWorking(false);
    }
  };

  const handleBulkAssignToMe = async () => {
    const ids = Array.from(selection.selectedIds);
    if (!currentUserUuid || ids.length === 0) return;
    setIsBulkWorking(true);
    try {
      await Promise.allSettled(
        ids.map((id) => api.support.staff.update(id, { assigneeUuid: currentUserUuid })),
      );
      selection.clear();
      invalidateAll();
    } finally {
      setIsBulkWorking(false);
    }
  };

  const handlePickFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const incoming = Array.from(files);
    const err = validatePendingFiles(pendingFiles.length, incoming);
    if (err) {
      setComposerError(err);
      return;
    }
    setComposerError(null);
    setPendingFiles([...pendingFiles, ...incoming]);
  };

  const staffOptions = (staffUsersQuery.data?.users ?? []).map((u) => ({
    value: u.uuid,
    label: u.username,
  }));

  if (selectedTicketId) {
    const detail = detailQuery.data;
    const ticket = detail?.ticket;
    const messages = detail?.messages ?? [];
    const openingMessage = messages[0] ?? null;
    const replies = messages.slice(1);
    const isClosed = ticket?.status === 'closed';
    const planLabel = ticket ? planPriorityLabel(ticket.planTier) : null;

    const toggleLabel = (label: SupportTicketLabel) => {
      if (!ticket) return;
      const next = ticket.labels.includes(label)
        ? ticket.labels.filter((l) => l !== label)
        : [...ticket.labels, label];
      updateMutation.mutate({ labels: next });
    };

    const commitSubject = () => {
      if (!ticket) return;
      const trimmed = subjectDraft.trim();
      if (trimmed.length >= 3 && trimmed !== ticket.subject) {
        updateMutation.mutate({ subject: trimmed });
      } else {
        setSubjectDraft(ticket.subject);
      }
    };

    return (
      <div className="ticket-view">
        <div className="ticket-view__topbar">
          <div className="ticket-view__breadcrumb">
            <button type="button" className="ticket-view__back" onClick={() => selectTicket(null)}>
              <IconArrowLeft size={15} strokeWidth={1.75} />
              Tickets
            </button>
            {ticket && <span className="ticket-view__id">#{ticket.ticketNumber}</span>}
          </div>
          {ticket && (
            <div className="ticket-view__actions">
              {!isClosed && (
                <button
                  type="button"
                  className="ticket-view__icon-btn"
                  disabled={updateMutation.isPending}
                  onClick={() => updateMutation.mutate({ status: 'closed' })}
                >
                  <IconCircleCheck size={14} strokeWidth={1.75} />
                  Close
                </button>
              )}
              <button
                type="button"
                className="ticket-view__icon-btn ticket-view__icon-btn--danger"
                aria-label="Delete ticket"
                onClick={() => setIsDeleteOpen(true)}
              >
                <IconTrash size={14} strokeWidth={1.75} />
              </button>
            </div>
          )}
        </div>

        {detailQuery.isError && (
          <div className="support__notice support__notice--error" role="alert" style={{ marginTop: 16 }}>
            <span>{detailQuery.error instanceof Error ? detailQuery.error.message : 'Failed to load ticket'}</span>
            <Button variant="secondary" type="button" onClick={() => void detailQuery.refetch()}>
              Retry
            </Button>
          </div>
        )}

        {detailQuery.isLoading ? (
          <div className="support__empty" style={{ marginTop: 16 }}>Loading ticket…</div>
        ) : ticket && (
          <div className="ticket-view__layout">
            <div className="ticket-view__main">
              <input
                type="text"
                className="ticket-view__title-input"
                aria-label="Ticket subject"
                value={subjectDraft}
                maxLength={SUPPORT_SUBJECT_MAX_LENGTH}
                onChange={(e) => setSubjectDraft(e.target.value)}
                onBlur={commitSubject}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    setSubjectDraft(ticket.subject);
                    e.currentTarget.blur();
                  }
                }}
              />

              {openingMessage && (
                <div className="ticket-view__description">
                  <div className="ticket-view__body">
                    <NotificationMarkdown content={openingMessage.body} />
                  </div>
                  {openingMessage.attachments.length > 0 && (
                    <div className="support__attachments">
                      {openingMessage.attachments.map((att) => (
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
                  <div className="ticket-view__desc-meta">
                    <Avatar
                      username={openingMessage.authorUsername}
                      avatarUrl={openingMessage.authorAvatarUrl ?? ticket.userAvatarUrl}
                      size={20}
                    />
                    <span className="ticket-view__author-name">{openingMessage.authorUsername}</span>
                    <span>opened this ticket · {formatSupportDate(openingMessage.createdAt)}</span>
                  </div>
                </div>
              )}

              <div className="ticket-view__divider" />

              <div className="ticket-view__activity-header">
                <span>Activity</span>
                {replies.length > 0 && (
                  <span className="ticket-view__activity-count">{replies.length}</span>
                )}
              </div>

              {replies.length > 0 && (
                <div className="ticket-view__timeline">
                  {replies.map((msg) => (
                    <div
                      key={msg.id}
                      className={`ticket-view__comment${msg.isInternalNote ? ' ticket-view__comment--internal' : ''}`}
                    >
                      <div className="ticket-view__comment-avatar">
                        <Avatar
                          username={msg.authorUsername}
                          avatarUrl={msg.authorAvatarUrl}
                          size={22}
                        />
                      </div>
                      <div className="ticket-view__comment-content">
                        <div className="ticket-view__comment-header">
                          <span className="ticket-view__author-name">{msg.authorUsername}</span>
                          {msg.isInternalNote ? (
                            <span className="support__badge support__badge--internal">
                              <IconLock size={11} strokeWidth={1.75} />
                              Internal note
                            </span>
                          ) : msg.authorRole === 'staff' ? (
                            <span className="support__badge support__badge--staff">Staff</span>
                          ) : null}
                          <span>{formatSupportDate(msg.createdAt)}</span>
                        </div>
                        <div className="ticket-view__body">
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
                    </div>
                  ))}
                </div>
              )}

              <div className={`ticket-view__composer${isInternalNote ? ' ticket-view__composer--internal' : ''}`}>
                <div className="ticket-view__composer-row">
                  <Avatar
                    username={staffUsersQuery.data?.users.find((u) => u.uuid === currentUserUuid)?.username ?? 'Staff'}
                    avatarUrl={staffUsersQuery.data?.users.find((u) => u.uuid === currentUserUuid)?.avatarUrl}
                    size={22}
                  />
                  <textarea
                    rows={1}
                    className="ticket-view__composer-input"
                    placeholder={isInternalNote ? 'Add an internal note (staff only)…' : 'Leave a comment…'}
                    value={messageBody}
                    onChange={(e) => setMessageBody(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && messageBody.trim() && !messageMutation.isPending) {
                        e.preventDefault();
                        messageMutation.mutate();
                      }
                    }}
                    disabled={messageMutation.isPending}
                  />
                  <div className="ticket-view__composer-actions">
                    <button
                      type="button"
                      className={`ticket-view__composer-icon${isInternalNote ? ' is-active' : ''}`}
                      aria-label="Toggle internal note"
                      aria-pressed={isInternalNote}
                      title={isInternalNote ? 'Internal note (visible only to staff)' : 'Switch to internal note'}
                      disabled={isClosed || messageMutation.isPending}
                      onClick={() => setIsInternalNote((prev) => !prev)}
                    >
                      <IconLock size={15} strokeWidth={1.6} />
                    </button>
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
                      onClick={() => fileRef.current?.click()}
                      disabled={messageMutation.isPending}
                    >
                      <IconPaperclip size={16} strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      className={`ticket-view__send-btn${messageBody.trim() ? ' is-ready' : ''}`}
                      aria-label={isInternalNote ? 'Save internal note' : 'Send reply'}
                      disabled={!messageBody.trim() || messageMutation.isPending}
                      onClick={() => messageMutation.mutate()}
                    >
                      <IconArrowUp size={15} strokeWidth={2} />
                    </button>
                  </div>
                </div>
                {(isInternalNote || pendingFiles.length > 0 || composerError) && (
                  <div className="ticket-view__composer-meta">
                    {isInternalNote && (
                      <span className="ticket-view__composer-hint">
                        <IconLock size={11} strokeWidth={1.75} />
                        {isClosed ? 'Closed ticket — internal notes only' : 'Internal note — visible only to staff'}
                      </span>
                    )}
                    {pendingFiles.length > 0 && (
                      <div className="support__file-list">
                        {pendingFiles.map((file, idx) => (
                          <span key={`${file.name}-${idx}`} className="support__file-pill">
                            <span>{file.name} ({formatBytes(file.size)})</span>
                            <button
                              type="button"
                              className="support__file-remove"
                              aria-label={`Remove ${file.name}`}
                              onClick={() => setPendingFiles(pendingFiles.filter((_, i) => i !== idx))}
                            >
                              <IconX size={13} strokeWidth={1.5} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    {composerError && <p className="support__error" role="alert">{composerError}</p>}
                  </div>
                )}
              </div>
            </div>

            <aside className="ticket-view__sidebar" aria-label="Ticket properties">
              <div className="ticket-view__section">
                <span className="ticket-view__section-title">Properties</span>
                <div className="ticket-view__props">
                  <div className="ticket-view__prop ticket-view__prop--interactive">
                    {renderStatusIcon(ticket.status)}
                    <Select
                      fullWidth
                      aria-label="Status"
                      className="ticket-view__prop-select"
                      value={ticket.status}
                      disabled={isClosed || updateMutation.isPending}
                      onChange={(e) => updateMutation.mutate({ status: e.target.value as SupportTicketStatus })}
                      options={(['open', 'pending_staff', 'pending_user', 'closed'] as const).map((s) => ({
                        value: s,
                        label: SUPPORT_TICKET_STATUS_NAMES[s],
                      }))}
                    />
                  </div>

                  <div className="ticket-view__prop ticket-view__prop--interactive">
                    {renderPriorityIcon(ticket.priority)}
                    <Select
                      fullWidth
                      aria-label="Priority"
                      className="ticket-view__prop-select"
                      value={ticket.priority}
                      disabled={updateMutation.isPending}
                      onChange={(e) => updateMutation.mutate({ priority: e.target.value as SupportTicketPriority })}
                      options={(['urgent', 'high', 'normal', 'low'] as const).map((p) => ({
                        value: p,
                        label: SUPPORT_TICKET_PRIORITY_NAMES[p],
                      }))}
                    />
                  </div>

                  {planLabel && (
                    <div className="ticket-view__prop">
                      <IconSparkles
                        size={15}
                        strokeWidth={1.75}
                        className={`ticket-view__prop-icon ticket-view__prop-icon--${ticket.planTier === 'business' ? 'urgent' : 'high'}`}
                      />
                      <span className="ticket-view__prop-value">{planLabel}</span>
                    </div>
                  )}

                  <div className="ticket-view__prop ticket-view__prop--interactive">
                    {ticket.assigneeUsername ? (
                      <Avatar
                        username={ticket.assigneeUsername}
                        avatarUrl={ticket.assigneeAvatarUrl ?? undefined}
                        size={18}
                      />
                    ) : (
                      <IconUserCircle size={16} strokeWidth={1.5} className="ticket-view__prop-icon" />
                    )}
                    <Select
                      fullWidth
                      aria-label="Assignee"
                      className="ticket-view__prop-select"
                      value={ticket.assigneeUuid ?? ''}
                      disabled={updateMutation.isPending}
                      onChange={(e) => updateMutation.mutate({ assigneeUuid: e.target.value || null })}
                      options={[{ value: '', label: 'Unassigned' }, ...staffOptions]}
                    />
                  </div>
                </div>
              </div>

              <div className="ticket-view__section">
                <span className="ticket-view__section-title">Requester</span>
                <div className="ticket-view__props">
                  <div className="ticket-view__prop">
                    <Avatar
                      username={ticket.userUsername}
                      avatarUrl={ticket.userAvatarUrl}
                      size={18}
                    />
                    <span className="ticket-view__prop-value">{ticket.userUsername}</span>
                  </div>
                  <div className="ticket-view__prop">
                    <IconClock size={15} strokeWidth={1.5} className="ticket-view__prop-icon" />
                    <span className="ticket-view__prop-value ticket-view__prop-value--muted">
                      Updated {formatSupportDate(ticket.lastMessageAt)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="ticket-view__section">
                <span className="ticket-view__section-title">Labels</span>
                {ticket.labels.length > 0 && (
                  <div className="ticket-view__labels">
                    {ticket.labels.map((label) => (
                      <button
                        key={label}
                        type="button"
                        className="ticket-view__label-pill ticket-view__label-pill--btn is-active"
                        disabled={updateMutation.isPending}
                        onClick={() => toggleLabel(label)}
                        title="Click to remove label"
                      >
                        <span className="ticket-view__label-dot" />
                        {SUPPORT_TICKET_LABEL_NAMES[label]}
                      </button>
                    ))}
                  </div>
                )}
                {isEditingLabels ? (
                  <div className="ticket-view__labels">
                    {SUPPORT_TICKET_LABELS.map((label) => {
                      const active = ticket.labels.includes(label);
                      return (
                        <button
                          key={label}
                          type="button"
                          className={`ticket-view__label-pill ticket-view__label-pill--btn${active ? ' is-active' : ''}`}
                          aria-pressed={active}
                          disabled={updateMutation.isPending}
                          onClick={() => toggleLabel(label)}
                        >
                          <span className="ticket-view__label-dot" />
                          {SUPPORT_TICKET_LABEL_NAMES[label]}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      className="ticket-view__add-label"
                      onClick={() => setIsEditingLabels(false)}
                    >
                      Done
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="ticket-view__add-label"
                    onClick={() => setIsEditingLabels(true)}
                  >
                    <IconTag size={14} strokeWidth={1.5} />
                    <span>{ticket.labels.length > 0 ? 'Edit labels' : 'Add label'}</span>
                  </button>
                )}
              </div>

              {metaError && <p className="support__error" role="alert">{metaError}</p>}
            </aside>
          </div>
        )}

        <ConfirmDialog
          isOpen={isDeleteOpen}
          title="Delete ticket permanently?"
          confirmText="Delete"
          cancelText="Cancel"
          isDangerous
          onCancel={() => setIsDeleteOpen(false)}
          onConfirm={() => deleteMutation.mutate()}
        >
          <p>This permanently deletes the ticket, all messages, internal notes, and stored attachments.</p>
        </ConfirmDialog>
      </div>
    );
  }

  const tickets = listQuery.data?.tickets ?? [];
  const totalPages = listQuery.data?.totalPages ?? 1;
  const visibleIds = tickets.map((t) => t.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selection.isSelected(id));
  const summary = summaryQuery.data;

  return (
    <div className="support">
      <div className="support__toolbar">
        <div className="ui-tabs" role="tablist" aria-label="Staff ticket queue">
          {([
            ['untriaged', `Untriaged${summary ? ` (${summary.untriaged})` : ''}`],
            ['mine', `My tickets${summary ? ` (${summary.assignedToMe})` : ''}`],
            ['all', `All${summary ? ` (${summary.open})` : ''}`],
            ['closed', 'Closed'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={view === id}
              className={`ui-tab${view === id ? ' ui-tab--active' : ''}`}
              onClick={() => {
                setView(id);
                setPage(1);
                selection.clear();
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="support__toolbar">
        <div className="support__search">
          <Input
            placeholder="Search #number, subject, or user…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="support__toolbar-group">
          <Select
            aria-label="Filter by label"
            value={labelFilter}
            onChange={(e) => {
              setLabelFilter(e.target.value as SupportTicketLabel | '');
              setPage(1);
            }}
            options={[
              { value: '', label: 'All labels' },
              ...SUPPORT_TICKET_LABELS.map((l) => ({ value: l, label: SUPPORT_TICKET_LABEL_NAMES[l] })),
            ]}
          />
          <Select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value as SupportTicketPriority | '');
              setPage(1);
            }}
            options={[
              { value: '', label: 'All priorities' },
              ...(['urgent', 'high', 'normal', 'low'] as const).map((p) => ({
                value: p,
                label: SUPPORT_TICKET_PRIORITY_NAMES[p],
              })),
            ]}
          />
        </div>
      </div>

      {listQuery.isError && (
        <div className="support__notice support__notice--error" role="alert">
          <span>{listQuery.error instanceof Error ? listQuery.error.message : 'Failed to load tickets'}</span>
          <Button variant="secondary" type="button" onClick={() => void listQuery.refetch()}>
            Retry
          </Button>
        </div>
      )}

      {tickets.length > 0 && view !== 'closed' && (
        <BulkActionBar
          selectedCount={selection.count}
          totalCount={tickets.length}
          allSelected={allVisibleSelected}
          onToggleAll={() => selection.toggleAll(visibleIds)}
          onClear={selection.clear}
          disabled={isBulkWorking}
        >
          <Button variant="secondary" disabled={isBulkWorking || !currentUserUuid} onClick={() => void handleBulkAssignToMe()}>
            Assign to me
          </Button>
          <Button variant="secondary" disabled={isBulkWorking} onClick={() => setIsBulkCloseOpen(true)}>
            Close
          </Button>
        </BulkActionBar>
      )}

      {listQuery.isLoading ? (
        <div className="support__empty">Loading tickets…</div>
      ) : tickets.length === 0 ? (
        <div className="support__empty">No tickets match this filter.</div>
      ) : (
        <>
          <div className="support__list">
            {tickets.map((ticket) => {
              const planLabel = planPriorityLabel(ticket.planTier);
              const isSelected = selection.isSelected(ticket.id);
              return (
                <div
                  key={ticket.id}
                  className={`support__row support__row--clickable${isSelected ? ' support__row--selected' : ''}`}
                  onClick={() => selectTicket(ticket.id)}
                >
                  {view !== 'closed' && (
                    <div onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        checked={isSelected}
                        onChange={() => selection.toggle(ticket.id)}
                        aria-label={`Select ticket #${ticket.ticketNumber}`}
                      />
                    </div>
                  )}
                  <div className="support__row-main">
                    <div className="support__row-title">
                      <span className="support__ticket-num">#{ticket.ticketNumber}</span>
                      <span>{ticket.subject}</span>
                    </div>
                    <div className="support__row-meta">
                      <span className="ticket-view__list-author">
                        <Avatar
                          username={ticket.userUsername}
                          avatarUrl={ticket.userAvatarUrl}
                          size={16}
                        />
                        <span>{ticket.userUsername}</span>
                      </span>
                      <span>·</span>
                      <span>{formatSupportDate(ticket.lastMessageAt)}</span>
                      {ticket.assigneeUsername && (
                        <>
                          <span>·</span>
                          <span className="ticket-view__list-author">
                            <Avatar
                              username={ticket.assigneeUsername}
                              avatarUrl={ticket.assigneeAvatarUrl ?? undefined}
                              size={16}
                            />
                            <span>{ticket.assigneeUsername}</span>
                          </span>
                        </>
                      )}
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
                      <span className={priorityBadgeClass(ticket.priority)}>
                        {SUPPORT_TICKET_PRIORITY_NAMES[ticket.priority]}
                      </span>
                      <span className={`support__badge support__badge--${ticket.status}`}>
                        {SUPPORT_TICKET_STATUS_NAMES[ticket.status]}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {totalPages > 1 && (
            <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
          )}
        </>
      )}

      <ConfirmDialog
        isOpen={isBulkCloseOpen}
        title={`Close ${selection.count} ticket${selection.count === 1 ? '' : 's'}?`}
        confirmText={isBulkWorking ? 'Closing…' : 'Close tickets'}
        cancelText="Cancel"
        isDangerous
        onCancel={() => setIsBulkCloseOpen(false)}
        onConfirm={() => void handleBulkClose()}
      >
        <p>Closed tickets cannot be reopened.</p>
      </ConfirmDialog>
    </div>
  );
}
