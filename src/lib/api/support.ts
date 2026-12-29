import type {
  CreateSupportMessageInput,
  StaffTicketListQuery,
  StaffTicketsSummary,
  SupportTicket,
  SupportTicketAttachment,
  SupportTicketDetail,
  SupportTicketListPayload,
  SupportTicketListQuery,
  SupportTicketMessage,
  UpdateStaffTicketInput,
} from '@common';
import type { RequestClient } from './client';

export type SupportUserListResponse = SupportTicketListPayload & {
  openCount: number;
  openLimit: number | null;
};

function toSearchParams(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') qs.set(key, String(value));
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export function createSupportApi(client: RequestClient) {
  return {
    listMine(query: SupportTicketListQuery = {}) {
      const qs = toSearchParams({
        status: query.status,
        page: query.page,
        pageSize: query.pageSize,
      });
      return client.requestJson<SupportUserListResponse>(`/api/v1/support/tickets${qs}`);
    },
    getMine(id: string) {
      return client.requestJson<SupportTicketDetail>(`/api/v1/support/tickets/${encodeURIComponent(id)}`);
    },
    create(input: { subject: string; body: string; files?: File[] }) {
      if (input.files && input.files.length > 0) {
        const form = new FormData();
        form.set('subject', input.subject);
        form.set('body', input.body);
        for (const file of input.files) form.append('files', file);
        return client.requestJson<{ ticket: SupportTicket }>('/api/v1/support/tickets', {
          method: 'POST',
          body: form,
        });
      }
      return client.requestJson<{ ticket: SupportTicket }>('/api/v1/support/tickets', {
        method: 'POST',
        body: { subject: input.subject, body: input.body },
      });
    },
    uploadAttachments(ticketId: string, files: File[]) {
      const form = new FormData();
      for (const file of files) form.append('files', file);
      return client.requestJson<{ attachments: SupportTicketAttachment[] }>(
        `/api/v1/support/tickets/${encodeURIComponent(ticketId)}/attachments`,
        { method: 'POST', body: form },
      );
    },
    reply(ticketId: string, input: Omit<CreateSupportMessageInput, 'isInternalNote'>) {
      return client.requestJson<{ ticket: SupportTicket; messages: SupportTicketMessage[] }>(
        `/api/v1/support/tickets/${encodeURIComponent(ticketId)}/messages`,
        { method: 'POST', body: input },
      );
    },
    close(ticketId: string) {
      return client.requestJson<{ ticket: SupportTicket }>(
        `/api/v1/support/tickets/${encodeURIComponent(ticketId)}/close`,
        { method: 'POST' },
      );
    },
    attachmentUrl(ticketId: string, attachmentId: string) {
      return `${client.baseUrl}/api/v1/support/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}`;
    },
    staff: {
      summary() {
        return client.requestJson<StaffTicketsSummary>('/api/v1/staff/tickets/summary');
      },
      list(query: StaffTicketListQuery = {}) {
        const qs = toSearchParams({
          view: query.view,
          status: query.status,
          label: query.label,
          priority: query.priority,
          assigneeUuid: query.assigneeUuid,
          q: query.q,
          page: query.page,
          pageSize: query.pageSize,
        });
        return client.requestJson<SupportTicketListPayload>(`/api/v1/staff/tickets${qs}`);
      },
      get(id: string) {
        return client.requestJson<SupportTicketDetail>(`/api/v1/staff/tickets/${encodeURIComponent(id)}`);
      },
      update(id: string, input: UpdateStaffTicketInput) {
        return client.requestJson<{ ticket: SupportTicket }>(
          `/api/v1/staff/tickets/${encodeURIComponent(id)}`,
          { method: 'PATCH', body: input },
        );
      },
      uploadAttachments(ticketId: string, files: File[]) {
        const form = new FormData();
        for (const file of files) form.append('files', file);
        return client.requestJson<{ attachments: SupportTicketAttachment[] }>(
          `/api/v1/staff/tickets/${encodeURIComponent(ticketId)}/attachments`,
          { method: 'POST', body: form },
        );
      },
      postMessage(ticketId: string, input: CreateSupportMessageInput) {
        return client.requestJson<{ ticket: SupportTicket; messages: SupportTicketMessage[] }>(
          `/api/v1/staff/tickets/${encodeURIComponent(ticketId)}/messages`,
          { method: 'POST', body: input },
        );
      },
      delete(id: string) {
        return client.requestJson<{ deleted: true }>(
          `/api/v1/staff/tickets/${encodeURIComponent(id)}`,
          { method: 'DELETE' },
        );
      },
    },
  };
}
