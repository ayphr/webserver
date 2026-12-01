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
