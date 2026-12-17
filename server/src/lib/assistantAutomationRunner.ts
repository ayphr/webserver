import {
  ASSISTANT_TOOL_DEFINITIONS,
  estimateAssistantUsageCredits,
  estimateTokens,
  planAssistantContext,
  createDefaultAssistantState,
  type AssistantModelId,
  type AssistantContextMessage,
} from '@common';
import { getAssistantState, listAssistantMemories } from './db';
import {
  claimDueAssistantAutomation,
  claimAssistantAutomationById,
  finishAssistantAutomationRun,
  getAssistantAutomation,
  type ClaimedAssistantAutomation,
} from './db/assistantAutomations';
import { executeAssistantTool } from './assistantTools';
import {
  getAssistantModelAdapter,
  type AssistantModelAdapter,
  type AssistantModelDraft,
  type AssistantModelRequest,
  type AssistantModelToolResult,
} from './assistantModel';
import { buildAssistantSystemPrompt } from './geminiAdapter';
import { getCreditBalanceFromUuid, holdCredits, settleCreditHold } from './credits';
import { createLogger } from './logger';
import {
  assistantAutomationDuration,
  assistantAutomationRecoveryTotal,
  assistantAutomationRunsTotal,
  assistantCreditsTotal,
} from './metrics';

const MAX_TOOL_ROUNDS = 4;
const MAX_TOOL_CALLS_PER_ROUND = 2;
const MAX_TOOL_CALLS_PER_RUN = MAX_TOOL_ROUNDS * MAX_TOOL_CALLS_PER_ROUND;
const MAX_TOOL_RESULT_CHARS = 2_000;
const MAX_OUTPUT_TOKENS = 1_000;
const MAX_AUTOMATIONS_PER_TICK = 3;
const log = createLogger('assistant-automation');

type AutomationSummaryRequest = Pick<
  AssistantModelRequest,
  'mode' | 'variant' | 'modelId' | 'messages' | 'usage'
>;

export async function recoverEmptyAutomationSummary(
  adapter: Pick<AssistantModelAdapter, 'generate'>,
  request: AutomationSummaryRequest,
  draft: AssistantModelDraft,
): Promise<{ draft: AssistantModelDraft; summary: string; retried: boolean }> {
  let finalDraft = draft;
  const retried = !finalDraft.content.trim();
  if (retried) {
    finalDraft = await adapter.generate({
      ...request,
      messages: [
        ...request.messages,
        {
          role: 'system',
          content: 'Your previous response was empty. Provide the requested concise summary now, without calling tools. If the available information is insufficient, say so.',
        },
      ],
      continuation: finalDraft.continuation,
      disableTools: true,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    });
  }

  const summary = finalDraft.content.trim().slice(0, 1_000);
  if (!summary) throw new Error('The assistant returned no summary.');
  return { draft: finalDraft, summary, retried };
}

const automationInstructions = [
  'This is an unattended scheduled task explicitly requested by the account owner.',
  'Use read-only workspace tools only. Do not change account data, create or update alerts, send messages, or ask the user questions.',
  'If the requested task requires a change or clarification, explain that in the final summary instead of attempting it.',
].join(' ');
const AUTOMATION_READ_TOOLS = new Set([
  'devices.list',
  'devices.data',
  'devices.summary',
  'devices.overview',
  'devices.range',
  'devices.compare',
  'devices.anomalies',
  'devices.gaps',
  'devices.uptime',
  'devices.logs',
  'devices.tokens',
  'devices.forecast',
  'locations.list',
  'locations.detail',
  'alerts.list',
  'integrations.list',
  'team.settings',
  'team.members',
]);

async function runAssistantAutomation(automation: ClaimedAssistantAutomation): Promise<string> {
  const state = (await getAssistantState(automation.userUuid)) ?? createDefaultAssistantState();
  const variant = state.preferences.defaultVariant;
  const memories = await listAssistantMemories(automation.userUuid, 1, 100);
  const context = planAssistantContext({
    variant,
    prompt: automation.prompt,
    memories: memories.memories.map((memory) => memory.content),
  });
  const systemMessage: AssistantContextMessage = { role: 'system', content: automationInstructions };
  const messages = [systemMessage, ...context.contextMessages];
  const modelId: AssistantModelId = context.usage.modelId;
  const reservedRounds = MAX_TOOL_ROUNDS + 2;
  const inputReserve =
    context.usage.usedTokens +
    estimateTokens(buildAssistantSystemPrompt()) +
    estimateTokens(automationInstructions) +
    estimateTokens(JSON.stringify(ASSISTANT_TOOL_DEFINITIONS));
  const reservedCredits = estimateAssistantUsageCredits(
    modelId,
    {
      inputTokens: inputReserve * reservedRounds,
      outputTokens: MAX_OUTPUT_TOKENS * reservedRounds + MAX_TOOL_CALLS_PER_RUN * 500,
    },
  );
  const requestId = `automation-${automation.id}-${automation.lastRunAt?.getTime() ?? Date.now()}`;
  const balance = await getCreditBalanceFromUuid(automation.userUuid);
  if (!balance || balance.available < reservedCredits) {
    throw new Error('Not enough credits to run this automation.');
  }
  const hold = await holdCredits(automation.userUuid, reservedCredits, undefined, {
    referenceId: requestId,
    reason: 'assistant_automation_reserve',
  });
  if (!hold?.changed) throw new Error('Could not reserve credits for this automation.');

  let inputTokens = 0;
  let cachedInputTokens = 0;
  let outputTokens = 0;
  let settled = false;
  const settle = async () => {
    if (settled) return;
    settled = true;
    const cost = estimateAssistantUsageCredits(modelId, {
      inputTokens: inputTokens || inputReserve,
      cachedInputTokens,
      outputTokens,
    });
    const result = await settleCreditHold(
      automation.userUuid,
      reservedCredits,
      cost,
      { referenceId: requestId, reason: 'assistant_automation' },
    );
    if (result < 0) {
      assistantCreditsTotal.labels('settlement_failed', 'automation').inc();
      throw new Error('Could not settle automation credits.');
    }
    assistantCreditsTotal.labels('settled', 'automation').inc(result);
  };

  try {
    const adapter = getAssistantModelAdapter();
    let draft = await adapter.generate({
      mode: 'task',
      variant,
      modelId,
      messages,
      usage: context.usage,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    });
    inputTokens += draft.usage?.inputTokens ?? inputReserve;
    cachedInputTokens += draft.usage?.cachedInputTokens ?? 0;
    outputTokens += draft.usage?.outputTokens ?? estimateTokens(draft.content);

    let toolCallsUsed = 0;
    for (let round = 0; draft.tools.length > 0 && round < MAX_TOOL_ROUNDS; round += 1) {
      const results: AssistantModelToolResult[] = [];
      for (const [index, call] of draft.tools.entries()) {
        if (index >= MAX_TOOL_CALLS_PER_ROUND || toolCallsUsed >= MAX_TOOL_CALLS_PER_RUN) {
          results.push({
            toolId: call.id,
            name: call.name,
            content: JSON.stringify({ error: 'Too many tool calls in one round.' }),
            isError: true,
          });
          continue;
        }
        if (!AUTOMATION_READ_TOOLS.has(call.name)) {
          results.push({
            toolId: call.id,
            name: call.name,
            content: JSON.stringify({ error: 'This action is unavailable in scheduled runs.' }),
            isError: true,
          });
          continue;
        }
        toolCallsUsed += 1;
        const result = await executeAssistantTool(call.name, {
          userUuid: automation.userUuid,
          requestId,
          toolId: call.id,
          input: call.input ?? {},
          askUser: async () => {
            throw new Error('Scheduled runs cannot ask the user questions.');
          },
        });
        results.push({
          toolId: call.id,
          name: call.name,
          content: JSON.stringify(
            result.status === 'ok'
              ? { summary: result.summary, data: result.data }
              : { error: result.error ?? result.summary },
          ).slice(0, MAX_TOOL_RESULT_CHARS),
          isError: result.status === 'error',
        });
      }

      draft = await adapter.generate({
        mode: 'task',
        variant,
        modelId,
        messages,
        usage: context.usage,
        continuation: draft.continuation,
        toolResults: results,
        disableTools: round + 1 === MAX_TOOL_ROUNDS,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
      });
      inputTokens += draft.usage?.inputTokens ?? inputReserve;
      cachedInputTokens += draft.usage?.cachedInputTokens ?? 0;
      outputTokens += draft.usage?.outputTokens ?? estimateTokens(draft.content);
    }

    const result = await recoverEmptyAutomationSummary(adapter, {
      mode: 'task',
      variant,
      modelId,
      messages,
      usage: context.usage,
    }, draft);
    if (result.retried) {
      assistantAutomationRecoveryTotal.labels('recovered').inc();
    }
    const { summary } = result;
    if (result.retried) {
      inputTokens += result.draft.usage?.inputTokens ?? inputReserve;
      cachedInputTokens += result.draft.usage?.cachedInputTokens ?? 0;
      outputTokens += result.draft.usage?.outputTokens ?? estimateTokens(result.draft.content);
    }

    const notification = await executeAssistantTool('notifications.send', {
      userUuid: automation.userUuid,
      requestId,
      toolId: `${requestId}-notification`,
      input: {
        channel: automation.delivery,
        title: automation.title,
        body: summary,
      },
      askUser: async () => {
        throw new Error('Scheduled runs cannot ask the user questions.');
      },
    });
    if (notification.status === 'error') {
      throw new Error(notification.error ?? 'Could not deliver the automation result.');
    }
    return summary;
  } finally {
    await settle();
  }
}

async function runClaimedAutomation(
  automation: ClaimedAssistantAutomation,
  trigger: 'scheduled' | 'manual',
): Promise<void> {
  const startedAt = performance.now();
  try {
    const summary = await runAssistantAutomation(automation);
    assistantAutomationRunsTotal.labels(trigger, 'success').inc();
    assistantAutomationDuration.labels('success').observe((performance.now() - startedAt) / 1000);
    await finishAssistantAutomationRun(automation, { status: 'success', summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Automation run failed.';
    if (message === 'The assistant returned no summary.') {
      assistantAutomationRecoveryTotal.labels('failed').inc();
    }
    assistantAutomationRunsTotal.labels(trigger, 'error').inc();
    assistantAutomationDuration.labels('error').observe((performance.now() - startedAt) / 1000);
    log.warn({ error, automationId: automation.id, userUuid: automation.userUuid }, 'automation run failed');
    await finishAssistantAutomationRun(automation, { status: 'error', error: message });
  }
}

export async function startAssistantAutomationNow(
  userUuid: string,
  automationId: string,
): Promise<'started' | 'already_running' | 'not_found'> {
  const automation = await claimAssistantAutomationById(userUuid, automationId);
  if (!automation) {
    return await getAssistantAutomation(userUuid, automationId) ? 'already_running' : 'not_found';
  }
  void runClaimedAutomation(automation, 'manual').catch((error: unknown) => {
    log.error({ error, automationId, userUuid }, 'could not finish manually started automation');
  });
  return 'started';
}

export async function runDueAssistantAutomations(): Promise<void> {
  for (let index = 0; index < MAX_AUTOMATIONS_PER_TICK; index += 1) {
    const automation = await claimDueAssistantAutomation();
    if (!automation) return;
    await runClaimedAutomation(automation, 'scheduled');
  }
}

export { runAssistantAutomation };
