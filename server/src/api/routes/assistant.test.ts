import { describe, expect, it } from 'bun:test';
import type { AssistantState, OverviewLayout } from '@common';
import * as assistantRoutes from './assistant';

const tool = {
  id: 'call-position',
  name: 'devices.list',
  label: 'devices.list',
  status: 'done',
  detail: 'Found 0 devices',
  contentOffset: 17,
};

const stateWithPlacedTool = {
  chats: [
    {
      id: 'chat-1',
      title: 'Chat',
      folderId: null,
      mode: 'task',
      messages: [
        { id: 1, role: 'user', content: 'check devices', createdAt: 1 },
        {
          id: 2,
          role: 'assistant',
          content: 'Checking devices.',
          createdAt: 2,
          tools: [tool],
          toolGroups: [[tool]],
        },
      ],
      createdAt: 1,
      updatedAt: 2,
    },
  ],
  folders: [],
  activeChatId: 'chat-1',
  activeFolderId: null,
  activeMode: 'task',
  preferences: {
    defaultVariant: 'standard',
    sendShortcut: 'enter',
    permissionLevel: 'never-ask',
    notificationLevel: 'always',
    allowedTools: [],
    chatRetentionDays: 0,
    piiRedactionEnabled: true,
  },
};

describe('assistant state parsing', () => {
  it('preserves persisted tool offsets and groups', () => {
    const parse = (assistantRoutes as Record<string, unknown>).parseAssistantState as
      | ((value: unknown) => AssistantState)
      | undefined;
    expect(parse).toBeDefined();
    if (!parse) return;

    const parsed = parse(stateWithPlacedTool);
    const assistant = parsed.chats[0]!.messages[1]!;
    expect(assistant.tools?.[0]?.contentOffset).toBe(17);
    expect(assistant.toolGroups?.[0]?.[0]?.contentOffset).toBe(17);
  });

  const compaction = {
    createdAt: 3,
    compactedThroughMessageId: 4,
    beforeTokens: 344_000,
    afterTokens: 12_000,
  };

  it('accepts persisted compaction events', () => {
    const parse = (assistantRoutes as Record<string, unknown>).parseAssistantState as
      | ((value: unknown) => AssistantState)
      | undefined;
    expect(parse).toBeDefined();
    if (!parse) return;

    const parsed = parse({
      ...stateWithPlacedTool,
      chats: [{ ...stateWithPlacedTool.chats[0]!, compactions: [compaction] }],
    });
    expect(parsed.chats[0]?.compactions).toEqual([compaction]);
  });

  it('rejects malformed or oversized compaction events', () => {
    const parse = (assistantRoutes as Record<string, unknown>).parseAssistantState as
      | ((value: unknown) => AssistantState)
      | undefined;
    expect(parse).toBeDefined();
    if (!parse) return;

    expect(() =>
      parse({
        ...stateWithPlacedTool,
        chats: [{ ...stateWithPlacedTool.chats[0]!, compactions: [{ ...compaction, beforeTokens: -1 }] }],
      }),
    ).toThrow();
    expect(() =>
      parse({
        ...stateWithPlacedTool,
        chats: [{ ...stateWithPlacedTool.chats[0]!, compactions: Array.from({ length: 51 }, () => compaction) }],
      }),
    ).toThrow();
  });

  it('validates and preserves the saved overview layout in assistant preferences', () => {
    const parse = (assistantRoutes as Record<string, unknown>).parseAssistantState as
      | ((value: unknown) => AssistantState)
      | undefined;
    expect(parse).toBeDefined();
    if (!parse) return;

    const overviewLayout: OverviewLayout = {
      version: 1,
      components: [{ id: 'fleet', type: 'fleet', width: 'wide' }],
    };
    const parsed = parse({
      ...stateWithPlacedTool,
      preferences: { ...stateWithPlacedTool.preferences, overviewLayout },
    });
    expect(parsed.preferences.overviewLayout).toEqual(overviewLayout);
    expect(() =>
      parse({
        ...stateWithPlacedTool,
        preferences: {
          ...stateWithPlacedTool.preferences,
          overviewLayout: { version: 1, components: [{ id: 'bad', type: 'script' }] },
        },
      }),
    ).toThrow('unsupported component type');
  });
});
