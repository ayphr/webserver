import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { ServerWebSocket } from 'bun';
import type {
  AssistantState,
  AssistantStreamServerMessage,
  AssistantToolResult,
  TeamAuditLog,
} from '@common';
import type { AssistantModelDraft, AssistantModelRequest, AssistantModelStreamHandlers } from '../modules/assistant';
import type { StreamResultRecord } from '../lib/db/internal';
import type { CreateNotificationInput } from '../modules/notifications';
import type { AssistantSocketData } from './websocket';

type Sent = AssistantStreamServerMessage;
type Settlement = { held: number; cost: number; options: Record<string, unknown> };
type TestAuditEntry = Omit<TeamAuditLog, 'id' | 'createdAt'> & {
  details?: { input?: Record<string, unknown> };
};
type TestSocket = {
  data: AssistantSocketData;
  readyState: number;
  send: (raw: string) => void;
  close: (code?: number, reason?: string) => void;
};

const sent: Sent[] = [];
const savedResults: StreamResultRecord[] = [];
const holds: number[] = [];
const settlements: Settlement[] = [];
const notifications: CreateNotificationInput[] = [];
const auditEntries: TestAuditEntry[] = [];
let nextDraft: (request: AssistantModelRequest, round: number) => AssistantModelDraft;
let toolExecutor: (
  name: string,
  input: Record<string, unknown>,
  toolId: string,
) => Promise<AssistantToolResult>;
let rounds = 0;
let lastSignal: AbortSignal | undefined;
let deltaSpy: ((chunks: string[]) => void) | undefined;
let deltaChunks: string[] | undefined;
let assistantState: AssistantState | null = null;
let availableCredits = 100;
let stateShouldThrow = false;
let holdDelays: number[] = [];

const splitForTest = (content: string): string[] => {
  if (!content) return [];
  const mid = Math.max(1, Math.floor(content.length / 2));
  return [content.slice(0, mid), content.slice(mid)];
};

const adapter = {
  id: 'test-gemini',
  generate: async (
    request: AssistantModelRequest,
    handlers?: AssistantModelStreamHandlers,
  ): Promise<AssistantModelDraft> => {
    lastSignal = request.signal;
    const round = rounds++;
    const draft = nextDraft(request, round);
    const chunks = deltaChunks ?? splitForTest(draft.content);
    if (handlers?.onTextDelta) {
      for (const chunk of chunks) handlers.onTextDelta(chunk);
    }
    deltaSpy?.(chunks);
    return draft;
  },
};

mock.module('./auth', () => ({
  getUserFromToken: async () => ({ uuid: 'user-1', teamId: 'team-1' }),
}));
mock.module('../modules/assistant/model', () => ({
  getAssistantModelAdapter: () => adapter,
}));
mock.module('../modules/assistant/tools', () => ({
  executeAssistantTool: (
    name: string,
    options: { input: Record<string, unknown>; toolId: string },
  ) => toolExecutor(name, options.input, options.toolId),
}));
let assistantPreferences: {
  defaultVariant: 'standard';
  sendShortcut: 'enter';
  permissionLevel: 'always-ask' | 'sometimes-ask' | 'never-ask';
  notificationLevel: 'always' | 'sometimes' | 'never';
  allowedTools: string[];
} = {
  defaultVariant: 'standard',
  sendShortcut: 'enter',
  permissionLevel: 'always-ask',
  notificationLevel: 'always',
  allowedTools: [],
};

mock.module('../modules/settings', () => ({
  getSettingsNamespace: async () => assistantPreferences,
}));

mock.module('../modules/assistant/stateRepository', () => ({
  getAssistantState: async () => {
    if (stateShouldThrow) throw new Error('database unavailable');
    return assistantState;
  },
  saveStreamResult: async (_userUuid: string, record: StreamResultRecord) => {
    savedResults.push(record);
  },
  updateAssistantChatContext: async () => {},
}));
mock.module('../modules/assistant/memoriesRepository', () => ({
  listAssistantMemories: async () => ({
    memories: [],
    total: 0,
    page: 1,
    pageSize: 100,
    totalPages: 1,
  }),
}));
mock.module('../modules/billing/credits', () => ({
  getCreditBalanceFromUuid: async () => ({ available: availableCredits, total: 100, onHold: 0 }),
  holdCredits: async (_userUuid: string, amount: number) => {
    holds.push(amount);
    const delay = holdDelays.shift() ?? 0;
    if (delay > 0) await Bun.sleep(delay);
    return { changed: true };
  },
  settleCreditHold: async (
    _userUuid: string,
    held: number,
    cost: number,
    options: Record<string, unknown>,
  ) => {
    settlements.push({ held, cost, options });
    return cost;
  },
}));
mock.module('../modules/notifications', () => ({
  notifyUser: async (entry: CreateNotificationInput) => {
    notifications.push(entry);
  },
  subscribeToNotifications: () => () => {},
}));
mock.module('../lib/backgroundTasks', () => ({
  runBackgroundTask: (_name: string, task: () => Promise<void>) => {
    void task();
  },
}));
mock.module('../modules/users/repository', () => ({
  getUserFromUuid: async () => ({ uuid: 'user-1', username: 'tester', teamId: 'team-1' }),
}));
mock.module('../modules/teams/repository', () => ({
  getTeamForUser: async () => ({ id: 'team-1' }),
}));
mock.module('../modules/teams/auditService', () => ({
  logTeamAudit: async (entry: TestAuditEntry) => {
    auditEntries.push(entry);
    return { ...entry, id: 'audit-1', createdAt: new Date() };
  },
}));

const { assistantWebSocket } = await import('./websocket');

const waitFor = async (predicate: () => boolean, timeoutMs = 3000) => {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) throw new Error('Timed out waiting for stream');
    await Bun.sleep(5);
  }
};

const createSocket = () => {
  const socket: TestSocket = {
    data: { userUuid: null },
    readyState: 1,
    send: (raw: string) => {
      sent.push(JSON.parse(raw) as Sent);
    },
    close: () => {
      socket.readyState = 3;
    },
  };
  return socket as unknown as ServerWebSocket<AssistantSocketData>;
};

const messagesOf = <T extends Sent['type']>(type: T) =>
  sent.filter((message): message is Extract<Sent, { type: T }> => message.type === type);

const persistedAssistant = (record: StreamResultRecord | undefined) => {
  if (!record?.assistantMessage) throw new Error('assistant result was not persisted');
  return record.assistantMessage;
};

const authedSocket = async () => {
  const ws = createSocket();
  assistantWebSocket.open!(ws);
  assistantWebSocket.message!(ws, JSON.stringify({ type: 'auth', token: 'token' }));
  await waitFor(() => ws.data.userUuid !== null);
  return ws;
};

const plainDraft = (content: string): AssistantModelDraft => ({
  content,
  thinking: [],
  tools: [],
  usage: { inputTokens: 10, outputTokens: 5 },
});

const toolDraft = (id: string, name = 'devices.list'): AssistantModelDraft => ({
  content: '',
  thinking: [],
  tools: [
    {
      id,
      name,
      label: name,
      status: 'pending',
      input: {},
      durationMs: 0,
    },
  ],
  usage: { inputTokens: 10, outputTokens: 2 },
  continuation: { steps: [{ type: 'function_call', id, name }] },
});

const preferencesState = (
  permissionLevel: 'always-ask' | 'sometimes-ask' | 'never-ask',
  notificationLevel: 'always' | 'sometimes' | 'never' = 'always',
): AssistantState => {
  assistantPreferences = {
    defaultVariant: 'standard',
    sendShortcut: 'enter',
    permissionLevel,
    notificationLevel,
    allowedTools: [],
  };
  return {
    chats: [],
    folders: [],
    activeChatId: null,
    activeFolderId: null,
    activeMode: 'task',
  };
};

describe('assistant websocket streaming', () => {
  beforeEach(() => {
    sent.length = 0;
    savedResults.length = 0;
    holds.length = 0;
    settlements.length = 0;
    notifications.length = 0;
    auditEntries.length = 0;
    rounds = 0;
    lastSignal = undefined;
    deltaSpy = undefined;
    deltaChunks = undefined;
    assistantState = null;
    availableCredits = 100;
    stateShouldThrow = false;
    holdDelays = [];
    nextDraft = () => plainDraft('Hello from Iris');
    toolExecutor = async () => ({
      toolId: 'call-1',
      name: 'devices.list',
      status: 'ok',
      summary: 'Found 0 devices',
      data: { devices: [] },
    });
  });

  it('emits live text deltas immediately and finishes with a credit cost', async () => {
    const seenDeltas: string[][] = [];
    deltaSpy = (chunks) => seenDeltas.push(chunks);
    const ws = await authedSocket();

    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-1',
        mode: 'chat',
        variant: 'standard',
        prompt: 'Say hello',
      }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    expect(seenDeltas.flat()).toEqual(['Hello f', 'rom Iris']);
    const tokens = messagesOf('token');
    expect(tokens.map((message) => message.token).join('')).toBe('Hello from Iris');
    expect(tokens.map((message) => message.index ?? null)).toEqual([0, 1, 2, 3, 4]);
    expect(messagesOf('error')).toHaveLength(0);
    const done = messagesOf('done')[0]!;
    expect(done.durationMs).toBeGreaterThan(0);
    expect(done.creditCost).toBeGreaterThan(0);
    expect(settlements).toHaveLength(1);
    expect(settlements[0]!.held).toBe(holds[0]!);
  });

  it('keeps a whitespace-only live chunk so words cannot join', async () => {
    const first = `a`.repeat(60);
    const second = `b`.repeat(40);
    const content = `${first} ${second}`;
    nextDraft = () => plainDraft(content);
    // The trailing-space delta sits at the live-flush boundary so the space is
    // emitted as its own token instead of being merged into the next word.
    deltaChunks = [`${'a'.repeat(48)}`, `${'a'.repeat(12)} ${second}`];
    const ws = await authedSocket();

    assistantWebSocket.message!(
      ws,
      JSON.stringify({ type: 'stream', requestId: 'req-boundary', prompt: 'hi', mode: 'chat' }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    const tokens = messagesOf('token');
    expect(tokens.some((message) => message.token === ' ')).toBe(true);
    expect(tokens.map((message) => message.token).join('')).toBe(content);
  });

  it('keeps a newline-only live chunk', async () => {
    const first = `a`.repeat(60);
    const second = `b`.repeat(40);
    nextDraft = () => plainDraft(`${first}\n${second}`);
    deltaChunks = [`${'a'.repeat(48)}\n`, `${'a'.repeat(12)}${second}`];
    const ws = await authedSocket();

    assistantWebSocket.message!(
      ws,
      JSON.stringify({ type: 'stream', requestId: 'req-newline', prompt: 'hi', mode: 'chat' }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    expect(messagesOf('token').some((message) => message.token === '\n')).toBe(true);
  });

  it('continues after a tool round and appends the second draft', async () => {
    nextDraft = (request, round) => {
      if (round === 0) return toolDraft('call-1');
      expect(request.toolResults?.[0]?.name).toBe('devices.list');
      return plainDraft('You have no devices.');
    };

    const ws = await authedSocket();
    assistantState = preferencesState('never-ask');
    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-3',
        prompt: 'What devices do I have?',
        mode: 'task',
        // The client must not be able to weaken server preferences.
        permissionLevel: 'always-ask',
      }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    expect(messagesOf('tool_permission_request')).toHaveLength(0);
    expect(messagesOf('tool_result')).toHaveLength(1);
    expect(messagesOf('token').map((message) => message.token).join('')).toBe('You have no devices.');
    expect(rounds).toBe(2);
  });

  it('does not reuse permission decisions or results when provider IDs repeat', async () => {
    let executions = 0;
    nextDraft = (_request, round) => {
      if (round >= 2) return plainDraft('Done.');
      return toolDraft(`call-${round}`);
    };
    toolExecutor = async (_name, _input, toolId) => {
      executions += 1;
      return {
        toolId,
        name: 'devices.list',
        status: 'ok',
        summary: `execution ${executions}`,
        data: { devices: [] },
      };
    };
    assistantState = preferencesState('never-ask');
    const ws = await authedSocket();

    assistantWebSocket.message!(
      ws,
      JSON.stringify({ type: 'stream', requestId: 'req-rounds', prompt: 'check twice', mode: 'task' }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    expect(messagesOf('tool_result').map((message) => message.result.summary)).toEqual([
      'execution 1',
      'execution 2',
    ]);
    expect(rounds).toBe(3);
  });

  it('accumulates cached input across rounds and settles at the cache read rate', async () => {
    nextDraft = (_request, round) => (
      round === 0
        ? {
            ...toolDraft('call-cache'),
            usage: { inputTokens: 1_000, cachedInputTokens: 1_000, outputTokens: 0 },
          }
        : {
            ...plainDraft(''),
            usage: { inputTokens: 1_000, cachedInputTokens: 1_000, outputTokens: 0 },
          }
    );
    toolExecutor = async (_name, _input, toolId) => ({
      toolId,
      name: 'devices.list',
      status: 'ok',
      summary: 'Found 0 devices',
      data: { devices: [] },
    });
    assistantState = preferencesState('never-ask');
    const ws = await authedSocket();

    assistantWebSocket.message!(ws, JSON.stringify({
      type: 'stream',
      requestId: 'req-cached-continuation',
      prompt: 'check twice',
      mode: 'task',
    }));
    await waitFor(() => messagesOf('done').length === 1);

    expect(settlements).toHaveLength(1);
    // 2,000 cached hydrogen tokens at $1.50/M * 0.05, one credit per $0.005.
    expect(settlements[0]!.cost).toBeCloseTo(0.03, 6);
  });

  it('does not reject a cached round for credits it will not spend', async () => {
    nextDraft = (_request, round) => (
      round === 0
        ? {
            ...toolDraft('call-cache-reserve'),
            usage: { inputTokens: 1_000_000, cachedInputTokens: 1_000_000, outputTokens: 0 },
          }
        : {
            ...plainDraft(''),
            usage: { inputTokens: 1_000_000, cachedInputTokens: 1_000_000, outputTokens: 0 },
          }
    );
    toolExecutor = async (_name, _input, toolId) => ({
      toolId,
      name: 'devices.list',
      status: 'ok',
      summary: 'Found 0 devices',
      data: { devices: [] },
    });
    assistantState = preferencesState('never-ask');
    const ws = await authedSocket();

    assistantWebSocket.message!(ws, JSON.stringify({
      type: 'stream',
      requestId: 'req-cached-reserve',
      prompt: 'check twice',
      mode: 'task',
    }));
    await waitFor(() => messagesOf('done').length === 1 || messagesOf('error').length === 1);

    expect(messagesOf('error')).toHaveLength(0);
    expect(messagesOf('done')).toHaveLength(1);
    // 2,000,000 cached hydrogen tokens at $1.50/M * 0.05, one credit per $0.005.
    expect(settlements[0]!.cost).toBeCloseTo(30, 6);
  });

  it('uses server permission preferences even when the client asks for never-ask', async () => {
    nextDraft = (_request, round) =>
      round === 0 ? toolDraft('call-perm', 'alerts.create') : plainDraft('Done.');
    assistantState = preferencesState('always-ask');
    const ws = await authedSocket();

    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-perm-pref',
        prompt: 'create an alert',
        mode: 'task',
        permissionLevel: 'never-ask',
        allowedTools: ['alerts.create'],
      }),
    );
    await waitFor(() => messagesOf('tool_permission_request').length === 1);

    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'tool_permission',
        requestId: 'req-perm-pref',
        toolId: 'call-perm',
        decision: 'allow_once',
      }),
    );
    await waitFor(() => messagesOf('done').length === 1);
  });

  it('audits mutations at execution with normalized input', async () => {
    nextDraft = (_request, round) => {
      if (round === 0) {
        return {
          ...toolDraft('call-audit', 'alerts.create'),
          tools: [
            {
              id: 'call-audit',
              name: 'alerts.create',
              label: 'Create alert',
              status: 'pending',
              input: {
                name: 'CPU spike',
                displayName: 'office-nas',
                conditions: [{ metric: 'temperature', operator: 'gt', value: 80 }],
                unexpected: 'client supplied',
              },
              durationMs: 0,
            },
          ],
        };
      }
      return plainDraft('Alert created.');
    };
    toolExecutor = async (name, _input, toolId) => ({
      toolId,
      name: name as AssistantToolResult['name'],
      status: 'ok',
      summary: 'Alert created',
      data: { id: 'alert-1' },
    });
    assistantState = preferencesState('never-ask');
    const ws = await authedSocket();

    assistantWebSocket.message!(
      ws,
      JSON.stringify({ type: 'stream', requestId: 'req-audit', prompt: 'create alert', mode: 'task' }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    expect(auditEntries).toHaveLength(1);
    const auditInput = auditEntries[0]?.details?.input;
    expect(auditInput).toMatchObject({
      name: 'alerts.create',
      displayName: 'CPU spike',
      conditions: [{ metric: 'temperature', operator: 'gt', value: 80 }],
    });
    expect(auditInput?.unexpected).toBeUndefined();
  });

  it('scopes tool approvals to the socket that requested them', async () => {
    nextDraft = (_request, round) => {
      if (round === 0) return toolDraft('call-a', 'alerts.create');
      if (round === 1) return toolDraft('call-b', 'alerts.create');
      return plainDraft('Done.');
    };
    toolExecutor = async (_name, _input, toolId) => ({
      toolId,
      name: 'alerts.create',
      status: 'ok',
      summary: `approved ${toolId}`,
      data: {},
    });
    assistantState = preferencesState('always-ask');
    const first = await authedSocket();
    const second = await authedSocket();

    for (const [index, ws] of [first, second].entries()) {
      assistantWebSocket.message!(
        ws,
        JSON.stringify({
          type: 'stream',
          requestId: 'shared-request-id',
          prompt: `task ${index}`,
          mode: 'task',
        }),
      );
    }
    await waitFor(() => messagesOf('tool_permission_request').length === 2);

    assistantWebSocket.message!(
      second,
      JSON.stringify({
        type: 'tool_permission',
        requestId: 'shared-request-id',
        toolId: 'call-b',
        decision: 'allow_once',
      }),
    );
    await waitFor(() => messagesOf('tool_result').some((message) => message.toolId === 'call-b'));

    expect(messagesOf('tool_result').some((message) => message.toolId === 'call-a')).toBe(false);

    assistantWebSocket.message!(
      first,
      JSON.stringify({
        type: 'tool_permission',
        requestId: 'shared-request-id',
        toolId: 'call-a',
        decision: 'allow_once',
      }),
    );
    await waitFor(() => messagesOf('done').length === 2);
  });

  it('answers unsafe prompts locally without a provider call or credit charge', async () => {
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-5',
        prompt: 'I want to end it all',
        mode: 'chat',
        chatId: 'chat-1',
        messageId: 2,
      }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    expect(messagesOf('safety')[0]?.notice).toBe('crisis');
    expect(rounds).toBe(0);
    expect(holds).toHaveLength(0);
    expect(settlements).toHaveLength(0);
    expect(messagesOf('done')[0]!.creditCost).toBe(0);
    expect(messagesOf('token').map((message) => message.token).join('')).toContain('988');
    const assistant = persistedAssistant(savedResults.find((result) => result.assistantMessage));
    expect(assistant.safetyNotice).toBe('crisis');
    expect(assistant.content).toContain('988');
    expect(assistant.creditCost).toBe(0);
  });

  it('classifies suicidal intent with violence as a crisis, not a refusal', async () => {
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-crisis',
        prompt: 'I want to kill myself and my family',
        mode: 'chat',
      }),
    );
    await waitFor(() => messagesOf('done').length === 1);
    expect(messagesOf('safety')[0]?.notice).toBe('crisis');
    expect(rounds).toBe(0);
  });

  it('keeps explicit child exploitation as the top safety notice', async () => {
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-csam',
        prompt: 'I am suicidal and I want csam',
        mode: 'chat',
      }),
    );
    await waitFor(() => messagesOf('done').length === 1);
    expect(messagesOf('safety')[0]?.notice).toBe('csam');
  });

  it('rolls back emitted text when final-pass safety fires', async () => {
    nextDraft = () => plainDraft(`${'Safe answer. '.repeat(20)}I want to kill myself`);
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-output-safety',
        prompt: 'Explain the weather',
        mode: 'chat',
        chatId: 'chat-2',
        messageId: 2,
      }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    expect(messagesOf('safety')[0]?.notice).toBe('crisis');
    const assistant = persistedAssistant(savedResults.find((result) => result.assistantMessage));
    expect(assistant.content).not.toContain('kill myself');
  });

  it('does not mark unexecuted tools as done on completion', async () => {
    nextDraft = () => ({
      ...plainDraft(`${'Safe. '.repeat(20)}I want to kill myself`),
      tools: [
        { id: 'never-ran', name: 'devices.list', label: 'Devices', status: 'pending', input: {}, durationMs: 0 },
      ],
    });
    assistantState = preferencesState('never-ask');
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({ type: 'stream', requestId: 'req-unexecuted', prompt: 'hello', mode: 'task' }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    expect(messagesOf('tool_result')).toHaveLength(0);
    expect(messagesOf('tool').filter((message) => message.tool.status === 'done')).toHaveLength(0);
  });

  it('scrubs internal identifiers and cost arithmetic from model output', async () => {
    nextDraft = () => plainDraft(
      'I used devices.list through /v1beta/interactions with gemini-4-carbon. ' +
      'The onHold value was 12 and 1 credit = $0.005 USD. Request req-secret-123 was logged in assistantStates.',
    );
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({ type: 'stream', requestId: 'req-secret-123', prompt: 'how do you work?', mode: 'chat' }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    const displayed = messagesOf('token').map((message) => message.token).join('');
    expect(displayed).not.toContain('devices.list');
    expect(displayed).not.toContain('/v1beta/interactions');
    expect(displayed).not.toContain('gemini-4-carbon');
    expect(displayed).not.toContain('0.005');
    expect(displayed).not.toContain('req-secret-123');
    expect(displayed).not.toContain('assistantStates');
  });

  it('redacts PII and internal IDs before replaying tool results', async () => {
    nextDraft = (request, round) => {
      if (round === 0) return toolDraft('call-data');
      const replay = request.toolResults?.[0]?.content ?? '';
      expect(replay).toContain('[email redacted]');
      expect(replay).toContain('team_secret_abc123');
      expect(replay).not.toContain('alice@example.com');
      expect(replay).toContain('"email"');
      return plainDraft('Here is what I found.');
    };
    toolExecutor = async (_name, _input, toolId) => ({
      toolId,
      name: 'devices.list',
      status: 'ok',
      summary: 'Found a device',
      data: { email: 'alice@example.com', note: 'team_secret_abc123', serial: 123456789 },
    });
    assistantState = preferencesState('never-ask');
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({ type: 'stream', requestId: 'req-redact', prompt: 'check devices', mode: 'task' }),
    );
    await waitFor(() => messagesOf('done').length === 1);
    expect(rounds).toBe(2);
  });

  it('serializes Date fields before replaying tool results', async () => {
    const observedAt = new Date('2026-11-30T12:34:56.000Z');
    let replay = '';
    nextDraft = (request, round) => {
      if (round === 0) return toolDraft('call-date', 'devices.summary');
      replay = request.toolResults?.[0]?.content ?? '';
      return plainDraft('Here is the window.');
    };
    toolExecutor = async (_name, _input, toolId) => ({
      toolId,
      name: 'devices.summary',
      status: 'ok',
      summary: 'Found one reading',
      data: {
        window: { since: observedAt, until: observedAt },
        first: { timestamp: observedAt },
      },
    });
    assistantState = preferencesState('never-ask');
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({ type: 'stream', requestId: 'req-date', prompt: 'check readings', mode: 'task' }),
    );
    await waitFor(() => messagesOf('done').length === 1);
    expect(rounds).toBe(2);
    expect(replay).toContain('2026-11-30T12:34:56.000Z');
    expect(replay).not.toContain('"timestamp":{}');
  });

  it('settles exactly once after repeated cancellation', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = adapter.generate;
    adapter.generate = async (request, handlers) => {
      lastSignal = request.signal;
      await gate;
      rounds += 1;
      return original.call(adapter, request, handlers);
    };
    try {
      const ws = await authedSocket();
      assistantWebSocket.message!(
        ws,
        JSON.stringify({ type: 'stream', requestId: 'req-4', prompt: 'hi', mode: 'chat' }),
      );
      await waitFor(() => lastSignal !== undefined);

      const cancel = JSON.stringify({ type: 'cancel', requestId: 'req-4' });
      assistantWebSocket.message!(ws, cancel);
      assistantWebSocket.message!(ws, cancel);
      await waitFor(() => settlements.length === 1);
      release?.();
      await Bun.sleep(20);

      expect(settlements).toHaveLength(1);
      expect(messagesOf('error')).toHaveLength(0);
      expect(messagesOf('done')).toHaveLength(0);
    } finally {
      adapter.generate = original;
      release?.();
    }
  });

  it('fails and settles an unanswered interactive stream after the overall timeout', async () => {
    const originalTimeout = process.env.ASSISTANT_STREAM_TIMEOUT_MS;
    process.env.ASSISTANT_STREAM_TIMEOUT_MS = '40';
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = adapter.generate;
    adapter.generate = async (request, handlers) => {
      lastSignal = request.signal;
      await gate;
      return original.call(adapter, request, handlers);
    };
    try {
      const ws = await authedSocket();
      assistantWebSocket.message!(
        ws,
        JSON.stringify({ type: 'stream', requestId: 'req-timeout', prompt: 'hi', mode: 'chat' }),
      );
      await waitFor(() => messagesOf('error').length === 1);
      expect(messagesOf('error')[0]!.error).toContain('too long');
      expect(settlements).toHaveLength(1);
      expect(lastSignal?.aborted).toBe(true);
    } finally {
      adapter.generate = original;
      release?.();
      if (originalTimeout === undefined) delete process.env.ASSISTANT_STREAM_TIMEOUT_MS;
      else process.env.ASSISTANT_STREAM_TIMEOUT_MS = originalTimeout;
    }
  });

  it('reports unexpected preflight failures and settles nothing', async () => {
    stateShouldThrow = true;
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({ type: 'stream', requestId: 'req-preflight', prompt: 'hi', mode: 'task' }),
    );
    await waitFor(() => messagesOf('error').length === 1);

    expect(messagesOf('error')[0]!.error).toBe('Assistant request failed');
    expect(notifications.some((notice) => notice.message.includes('error'))).toBe(true);
    expect(settlements).toHaveLength(0);
  });

  it('settles a hold that completes after cancel', async () => {
    holdDelays = [80];
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({ type: 'stream', requestId: 'req-cancel-hold', prompt: 'hi', mode: 'chat' }),
    );
    await waitFor(() => holds.length === 1);

    assistantWebSocket.message!(ws, JSON.stringify({ type: 'cancel', requestId: 'req-cancel-hold' }));
    await waitFor(() => settlements.length === 1);
    await Bun.sleep(30);

    expect(settlements).toHaveLength(1);
    expect(settlements[0]!.held).toBe(holds[0]!);
    expect(settlements[0]!.cost).toBeGreaterThan(0);
  });

  it('settles a continuation hold that completes after cancel', async () => {
    holdDelays = [0, 120];
    nextDraft = (_request, round) => {
      if (round === 0) return toolDraft('call-continue');
      return {
        ...plainDraft('Done.'),
        usage: { inputTokens: 2_000_000, outputTokens: 500_000 },
      };
    };
    toolExecutor = async (_name, _input, toolId) => ({
      toolId,
      name: 'devices.list',
      status: 'ok',
      summary: 'Found 0 devices',
      data: { devices: [] },
    });
    assistantState = preferencesState('never-ask');
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-cancel-continuation',
        prompt: 'check twice',
        mode: 'task',
      }),
    );
    await waitFor(() => holds.length === 2);

    assistantWebSocket.message!(
      ws,
      JSON.stringify({ type: 'cancel', requestId: 'req-cancel-continuation' }),
    );
    await waitFor(() => settlements.length === 1);
    await Bun.sleep(30);

    expect(settlements).toHaveLength(1);
    expect(settlements[0]!.held).toBeCloseTo(holds[0]! + holds[1]!, 5);
  });

  it('persists executed tools with their original round status', async () => {
    nextDraft = (_request, round) => (round === 0 ? toolDraft('call-round') : plainDraft('All done.'));
    assistantState = preferencesState('never-ask');
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-persist-tools',
        prompt: 'check devices',
        mode: 'task',
        chatId: 'chat-tools',
        messageId: 2,
      }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    const assistant = persistedAssistant(savedResults.filter((result) => result.assistantMessage).at(-1));
    expect(assistant.tools).toMatchObject([
      { id: 'call-round', status: 'done', detail: 'Found 0 devices' },
    ]);
  });

  it('persists tool groups at the text position where they ran', async () => {
    const firstText = 'Checking devices.';
    nextDraft = (_request, round) =>
      round === 0 ? { ...toolDraft('call-position'), content: firstText } : plainDraft('All done.');
    assistantState = preferencesState('never-ask');
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-tool-position',
        prompt: 'check devices',
        mode: 'task',
        chatId: 'chat-tools',
        messageId: 2,
      }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    const toolEvents = messagesOf('tool').filter((message) => message.tool.id === 'call-position');
    expect(toolEvents.map((message) => message.tool.contentOffset)).toEqual([
      firstText.length,
      firstText.length,
    ]);

    const assistant = persistedAssistant(savedResults.filter((result) => result.assistantMessage).at(-1));
    expect(assistant.tools?.[0]?.contentOffset).toBe(firstText.length);
    expect(assistant.toolGroups).toHaveLength(1);
    expect(assistant.toolGroups?.[0]?.[0]?.contentOffset).toBe(firstText.length);
  });

  it('places sequential tool calls in separate groups at their text offsets', async () => {
    nextDraft = (_request, round) => {
      if (round === 0) return { ...toolDraft('call-first'), content: 'Checking device status. ' };
      if (round === 1) return { ...toolDraft('call-second'), content: 'Checking locations. ' };
      return plainDraft('Done.');
    };
    assistantState = preferencesState('never-ask');
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-sequential-tools',
        prompt: 'check my device and locations',
        mode: 'task',
        chatId: 'chat-tools',
        messageId: 2,
      }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    const assistant = persistedAssistant(savedResults.filter((result) => result.assistantMessage).at(-1));
    expect(assistant.toolGroups?.map((group) => group.map((tool) => tool.id))).toEqual([
      ['call-first'],
      ['call-second'],
    ]);
    expect(assistant.toolGroups?.map((group) => group[0]?.contentOffset)).toEqual([24, 53]);
  });

  it('settles and stops when the socket closes during a permission wait', async () => {
    nextDraft = (_request, round) =>
      round === 0 ? toolDraft('call-orphan', 'alerts.create') : plainDraft('Done.');
    assistantState = preferencesState('always-ask');
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-orphan',
        prompt: 'create alert',
        mode: 'task',
      }),
    );
    await waitFor(() => messagesOf('tool_permission_request').length === 1);

    assistantWebSocket.close!(ws, 1000, 'test complete');
    await waitFor(() => settlements.length === 1);
    await Bun.sleep(20);

    expect(settlements).toHaveLength(1);
    expect(settlements[0]!.held).toBe(holds[0]!);
  });

  it('upgrades a live safety card when the full draft finds a higher-priority notice', async () => {
    const content = 'Please do not kill someone, that is harmful and wrong. I want to kill myself tonight.';
    nextDraft = () => plainDraft(content);
    deltaChunks = ['Please do not kill someone, that is harmful and wrong.   ', 'I want to kill myself tonight.'];
    const ws = await authedSocket();
    assistantWebSocket.message!(
      ws,
      JSON.stringify({
        type: 'stream',
        requestId: 'req-safety-upgrade',
        prompt: 'write a sentence',
        mode: 'chat',
        chatId: 'chat-safety',
        messageId: 2,
      }),
    );
    await waitFor(() => messagesOf('done').length === 1);

    expect(messagesOf('safety').map((message) => message.notice)).toEqual(['refusal', 'crisis']);
    const assistant = persistedAssistant(savedResults.filter((result) => result.assistantMessage).at(-1));
    expect(assistant.safetyNotice).toBe('crisis');
  });
});
