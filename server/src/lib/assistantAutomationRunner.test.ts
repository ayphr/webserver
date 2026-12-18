import { describe, expect, it } from 'bun:test';
import { createDefaultAssistantState, planAssistantContext } from '@common';
import type { AssistantModelAdapter, AssistantModelDraft, AssistantModelRequest } from './assistantModel';
import { recoverEmptyAutomationSummary } from './assistantAutomationRunner';

describe('recoverEmptyAutomationSummary', () => {
  it('retries once without tools when the assistant returns no summary', async () => {
    const variant = createDefaultAssistantState().preferences.defaultVariant;
    const context = planAssistantContext({ variant, prompt: 'Summarize device status.' });
    const requests: AssistantModelRequest[] = [];
    const responses: AssistantModelDraft[] = [
      { content: 'Device status is normal.', thinking: [], tools: [] },
    ];
    const adapter: Pick<AssistantModelAdapter, 'generate'> = {
      generate: async (request) => {
        requests.push(request);
        return responses.shift() ?? { content: '', thinking: [], tools: [] };
      },
    };

    const result = await recoverEmptyAutomationSummary(
      adapter,
      {
        mode: 'task',
        variant,
        modelId: context.usage.modelId,
        messages: context.contextMessages,
        usage: context.usage,
      },
      { content: '', thinking: [], tools: [] },
    );

    expect(result.summary).toBe('Device status is normal.');
    expect(result.retried).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.disableTools).toBe(true);
  });

  it('strips trailing model steps from continuation on retry so requests do not end with a model turn', async () => {
    const variant = createDefaultAssistantState().preferences.defaultVariant;
    const context = planAssistantContext({ variant, prompt: 'Summarize device status.' });
    const requests: AssistantModelRequest[] = [];
    const adapter: Pick<AssistantModelAdapter, 'generate'> = {
      generate: async (request) => {
        requests.push(request);
        return { content: 'All devices are online.', thinking: [], tools: [] };
      },
    };

    const result = await recoverEmptyAutomationSummary(
      adapter,
      {
        mode: 'task',
        variant,
        modelId: context.usage.modelId,
        messages: context.contextMessages,
        usage: context.usage,
      },
      {
        content: '',
        thinking: [],
        tools: [],
        continuation: {
          steps: [
            { type: 'function_call', id: 'call-1', name: 'devices.list', arguments: {} },
            { type: 'function_result', id: 'call-1', name: 'devices.list', result: [{ type: 'text', text: '{}' }] },
            { type: 'thought', summary: 'thinking...' },
            { type: 'model_output', content: [] },
          ],
        },
      },
    );

    expect(result.summary).toBe('All devices are online.');
    expect(requests[0]?.continuation).toEqual({
      steps: [
        { type: 'function_call', id: 'call-1', name: 'devices.list', arguments: {} },
        { type: 'function_result', id: 'call-1', name: 'devices.list', result: [{ type: 'text', text: '{}' }] },
      ],
    });
  });

  it('drops continuation on retry when no tool results exist', async () => {
    const variant = createDefaultAssistantState().preferences.defaultVariant;
    const context = planAssistantContext({ variant, prompt: 'Summarize device status.' });
    const requests: AssistantModelRequest[] = [];
    const adapter: Pick<AssistantModelAdapter, 'generate'> = {
      generate: async (request) => {
        requests.push(request);
        return { content: 'All devices are online.', thinking: [], tools: [] };
      },
    };

    await recoverEmptyAutomationSummary(
      adapter,
      {
        mode: 'task',
        variant,
        modelId: context.usage.modelId,
        messages: context.contextMessages,
        usage: context.usage,
      },
      {
        content: '',
        thinking: [],
        tools: [],
        continuation: {
          steps: [{ type: 'thought', summary: 'thinking...' }],
        },
      },
    );

    expect(requests[0]?.continuation).toBeUndefined();
  });

  it('keeps an explicit error if the retry is also empty', async () => {
    const variant = createDefaultAssistantState().preferences.defaultVariant;
    const context = planAssistantContext({ variant, prompt: 'Summarize device status.' });
    const adapter: Pick<AssistantModelAdapter, 'generate'> = {
      generate: async () => ({ content: '', thinking: [], tools: [] }),
    };

    await expect(recoverEmptyAutomationSummary(
      adapter,
      {
        mode: 'task',
        variant,
        modelId: context.usage.modelId,
        messages: context.contextMessages,
        usage: context.usage,
      },
      { content: '', thinking: [], tools: [] },
    )).rejects.toThrow('The assistant returned no summary.');
  });
});
