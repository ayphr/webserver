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
  IconArrowLeft,
  IconLock,
  IconPaperclip,
  IconSend,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/query/keys';
import {
  BulkActionBar,
  Button,
  Checkbox,
  ConfirmDialog,
  Input,
  Pagination,
  Select,
  UsernameDisplay,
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
    const isClosed = ticket?.status === 'closed';
    const planLabel = ticket ? planPriorityLabel(ticket.planTier) : null;

    const toggleLabel = (label: SupportTicketLabel) => {
      if (!ticket) return;
      const next = ticket.labels.includes(label)
        ? ticket.labels.filter((l) => l !== label)
        : [...ticket.labels, label];
      updateMutation.mutate({ labels: next });
    };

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
                    {SUPPORT_TICKET_STATUS_NAMES[ticket.status]}
                  </span>
                  <span className={priorityBadgeClass(ticket.priority)}>
                    {SUPPORT_TICKET_PRIORITY_NAMES[ticket.priority]}
                  </span>
                  {planLabel && (
                    <span className={`support__badge support__badge--${ticket.planTier}`}>
                      {planLabel}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
          {ticket && (
            <div className="support__toolbar-group">
              {!isClosed && (
                <Button
                  variant="secondary"
                  isLoading={updateMutation.isPending}
                  onClick={() => updateMutation.mutate({ status: 'closed' })}
                >
                  Close ticket
                </Button>
              )}
              <Button variant="danger" onClick={() => setIsDeleteOpen(true)}>
                <IconTrash size={16} strokeWidth={1.5} />
                Delete
              </Button>
            </div>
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
          <div className="support__split">
            <div className="support__thread">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`support__message${msg.isInternalNote ? ' support__message--internal' : msg.authorRole === 'staff' ? ' support__message--staff' : ''}`}
                >
                  <div className="support__message-header">
                    <div className="support__message-author">
                      <UsernameDisplay username={msg.authorUsername} avatarSize={22} />
                      {msg.isInternalNote ? (
                        <span className="support__badge support__badge--internal">
                          <IconLock size={11} strokeWidth={1.75} />
                          Internal note
                        </span>
                      ) : msg.authorRole === 'staff' ? (
                        <span className="support__badge support__badge--staff">Staff</span>
                      ) : null}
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

              <div className="support__composer">
                <div className="support__toolbar-group">
                  <div className="ui-tabs" role="tablist" aria-label="Message visibility">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={!isInternalNote}
                      className={`ui-tab${!isInternalNote ? ' ui-tab--active' : ''}`}
                      disabled={isClosed}
                      onClick={() => setIsInternalNote(false)}
                    >
                      Reply to user
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isInternalNote}
                      className={`ui-tab${isInternalNote ? ' ui-tab--active' : ''}`}
                      onClick={() => setIsInternalNote(true)}
                    >
                      Internal note
                    </button>
                  </div>
                </div>

                {isClosed && (
                  <div className="support__notice">
                    <IconLock size={15} strokeWidth={1.5} />
                    <span>Ticket is closed. You can still add internal notes or edit metadata.</span>
                  </div>
                )}

                <textarea
                  className="support__textarea"
                  placeholder={isInternalNote ? 'Add a private note visible only to staff…' : 'Write a reply to the user (Markdown supported)…'}
                  value={messageBody}
                  onChange={(e) => setMessageBody(e.target.value)}
                  disabled={messageMutation.isPending}
                />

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

                <div className="support__composer-actions">
                  <div>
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
                    <Button variant="secondary" type="button" onClick={() => fileRef.current?.click()} disabled={messageMutation.isPending}>
                      <IconPaperclip size={16} strokeWidth={1.5} />
                      Attach files
                    </Button>
                  </div>
                  <Button
                    variant="primary"
                    isLoading={messageMutation.isPending}
                    disabled={!messageBody.trim() || messageMutation.isPending}
                    onClick={() => messageMutation.mutate()}
                  >
                    <IconSend size={16} strokeWidth={1.5} />
                    {isInternalNote ? 'Save note' : 'Send reply'}
                  </Button>
                </div>
              </div>
            </div>

            <aside className="support__meta-card" aria-label="Ticket metadata">
              <div className="support__field">
                <span className="support__label">Requester</span>
                <UsernameDisplay username={ticket.userUsername} avatarSize={22} />
              </div>

              <div className="support__field">
                <label className="support__label" htmlFor="staff-ticket-subject">Subject</label>
                <Input
                  id="staff-ticket-subject"
                  value={subjectDraft}
                  maxLength={SUPPORT_SUBJECT_MAX_LENGTH}
                  onChange={(e) => setSubjectDraft(e.target.value)}
                  onBlur={() => {
                    const trimmed = subjectDraft.trim();
                    if (trimmed.length >= 3 && trimmed !== ticket.subject) {
                      updateMutation.mutate({ subject: trimmed });
                    }
                  }}
                />
              </div>

              <div className="support__field">
                <label className="support__label" htmlFor="staff-ticket-status">Status</label>
                <Select
                  id="staff-ticket-status"
                  value={ticket.status}
                  disabled={isClosed || updateMutation.isPending}
                  onChange={(e) => updateMutation.mutate({ status: e.target.value as SupportTicketStatus })}
                  options={(['open', 'pending_staff', 'pending_user', 'closed'] as const).map((s) => ({
                    value: s,
                    label: SUPPORT_TICKET_STATUS_NAMES[s],
                  }))}
                />
              </div>

              <div className="support__field">
                <label className="support__label" htmlFor="staff-ticket-priority">Priority</label>
                <Select
                  id="staff-ticket-priority"
                  value={ticket.priority}
                  disabled={updateMutation.isPending}
                  onChange={(e) => updateMutation.mutate({ priority: e.target.value as SupportTicketPriority })}
                  options={(['urgent', 'high', 'normal', 'low'] as const).map((p) => ({
                    value: p,
                    label: SUPPORT_TICKET_PRIORITY_NAMES[p],
                  }))}
                />
              </div>

              <div className="support__field">
                <label className="support__label" htmlFor="staff-ticket-assignee">Assignee</label>
                <Select
                  id="staff-ticket-assignee"
                  value={ticket.assigneeUuid ?? ''}
                  disabled={updateMutation.isPending}
                  onChange={(e) => updateMutation.mutate({ assigneeUuid: e.target.value || null })}
                  options={[{ value: '', label: 'Unassigned' }, ...staffOptions]}
                />
              </div>

              <div className="support__field">
                <span className="support__label">Labels</span>
                <div className="support__label-chips">
                  {SUPPORT_TICKET_LABELS.map((label) => {
                    const active = ticket.labels.includes(label);
                    return (
                      <button
                        key={label}
                        type="button"
                        className={`support__label-chip${active ? ' is-active' : ''}`}
                        aria-pressed={active}
                        disabled={updateMutation.isPending}
                        onClick={() => toggleLabel(label)}
                      >
                        {SUPPORT_TICKET_LABEL_NAMES[label]}
                      </button>
                    );
                  })}
                </div>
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
                      <span>{ticket.userUsername}</span>
                      <span>·</span>
                      <span>{formatSupportDate(ticket.lastMessageAt)}</span>
                      {ticket.assigneeUsername && (
                        <>
                          <span>·</span>
                          <span>Assigned to {ticket.assigneeUsername}</span>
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
