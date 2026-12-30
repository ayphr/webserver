import { json, readJsonBody } from '../../lib/http';
import { requireAuth } from '../auth';
import { getUserFromUuid } from '../../lib/db';
import { startAssistantAutomationNow } from '../../lib/assistantAutomationRunner';
import { featureFlagDisabledResponse, isFeatureFlagEnabled } from '../../lib/featureFlags';
import { publishDataUpdateToUser } from '../../lib/dataRealtime';
import {
  createAssistantAutomation,
  deleteAssistantAutomation,
  listAssistantAutomations,
  updateAssistantAutomation,
  type CreateAssistantAutomationInput,
  type UpdateAssistantAutomationInput,
} from '../../lib/db/assistantAutomations';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function assertOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`Unknown field "${key}".`);
  }
}

function parseCreateInput(value: unknown): CreateAssistantAutomationInput {
  if (!isRecord(value)) throw new Error('Request body must be an object.');
  assertOnlyKeys(value, ['title', 'prompt', 'intervalMinutes', 'delivery']);
  return {
    ...(value.title === undefined ? {} : { title: value.title as string }),
    prompt: value.prompt as string,
    intervalMinutes: value.intervalMinutes as CreateAssistantAutomationInput['intervalMinutes'],
    delivery: value.delivery as CreateAssistantAutomationInput['delivery'],
  };
}

function parseUpdateInput(value: unknown): UpdateAssistantAutomationInput {
  if (!isRecord(value)) throw new Error('Request body must be an object.');
  assertOnlyKeys(value, ['title', 'prompt', 'intervalMinutes', 'delivery', 'enabled']);
  const input: UpdateAssistantAutomationInput = {};
  if ('title' in value) input.title = value.title as string;
  if ('prompt' in value) input.prompt = value.prompt as string;
  if ('intervalMinutes' in value) {
    input.intervalMinutes = value.intervalMinutes as CreateAssistantAutomationInput['intervalMinutes'];
  }
  if ('delivery' in value) input.delivery = value.delivery as CreateAssistantAutomationInput['delivery'];
  if ('enabled' in value) input.enabled = value.enabled as boolean;
  return input;
}

async function requireEmailDestination(userUuid: string, delivery: string): Promise<Response | null> {
  if (delivery !== 'email' && delivery !== 'both') return null;
  const user = await getUserFromUuid(userUuid);
  if (!user?.email || !user.emailVerifiedAt) {
    return json({ error: 'A verified account email is required for email delivery.' }, 400);
  }
  return null;
}

export const handleAssistantAutomationsGet = requireAuth(async (_request, user) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  return json({ automations: await listAssistantAutomations(user.uuid) });
});

export const handleAssistantAutomationCreate = requireAuth(async (request, user) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const body = await readJsonBody<unknown>(request);
  let input: CreateAssistantAutomationInput;
  try {
    input = parseCreateInput(body);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid automation.' }, 400);
  }
  const emailError = await requireEmailDestination(user.uuid, input.delivery);
  if (emailError) return emailError;
  try {
    const automation = await createAssistantAutomation(user.uuid, input);
    publishDataUpdateToUser(user.uuid, 'automations');
    return json({ automation }, 201);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Could not create automation.' }, 400);
  }
});

export const handleAssistantAutomationUpdate = requireAuth(async (request, user, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'Invalid automation id.' }, 400);
  const body = await readJsonBody<unknown>(request);
  let input: UpdateAssistantAutomationInput;
  try {
    input = parseUpdateInput(body);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid automation.' }, 400);
  }
  const emailError = await requireEmailDestination(user.uuid, input.delivery ?? '');
  if (emailError) return emailError;
  try {
    const automation = await updateAssistantAutomation(user.uuid, id, input);
    if (!automation) return json({ error: 'Automation not found.' }, 404);
    publishDataUpdateToUser(user.uuid, 'automations');
    return json({ automation });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Could not update automation.' }, 400);
  }
});

export const handleAssistantAutomationDelete = requireAuth(async (_request, user, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'Invalid automation id.' }, 400);
  const deleted = await deleteAssistantAutomation(user.uuid, id);
  if (!deleted) return json({ error: 'Automation not found.' }, 404);
  publishDataUpdateToUser(user.uuid, 'automations');
  return json({ deleted: true });
});

export const handleAssistantAutomationRunNow = requireAuth(async (_request, user, params) => {
  if (!(await isFeatureFlagEnabled('automations.enabled'))) return featureFlagDisabledResponse('automations.enabled');
  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'Invalid automation id.' }, 400);
  const result = await startAssistantAutomationNow(user.uuid, id);
  if (result === 'not_found') return json({ error: 'Automation not found.' }, 404);
  if (result === 'already_running') {
    return json({ error: 'This automation is already running.' }, 409);
  }
  publishDataUpdateToUser(user.uuid, 'automations');
  return json({ started: true }, 202);
});
