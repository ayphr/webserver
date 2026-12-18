import {
  isSettingsNamespace,
  parseNamespaceSettingsPatch,
  parseUserSettingsPatch,
  type SettingsNamespace,
} from '@common';
import { json, readValidatedJsonBody } from '../../lib/http';
import { requireAuth } from '../../api/auth';
import { BadRequestError } from '../../platform/http/errors';
import { getSettingsNamespace, getUserSettings, patchUserSettings } from './repository';

const parseNamespaceParam = (raw: string | undefined): SettingsNamespace => {
  if (!raw || !isSettingsNamespace(raw)) {
    throw new BadRequestError(`unknown settings namespace: ${raw ?? ''}`);
  }
  return raw;
};

export const handleGetSettings = requireAuth(async (_request, user) => {
  return json(await getUserSettings(user.uuid));
});

export const handlePatchSettings = requireAuth(async (request, user) => {
  const parsed = await readValidatedJsonBody(request, parseUserSettingsPatch);
  if ('error' in parsed) return parsed.error;
  return json(await patchUserSettings(user.uuid, parsed.value));
});

export const handleGetSettingsNamespace = requireAuth(async (_request, user, params) => {
  let namespace: SettingsNamespace;
  try {
    namespace = parseNamespaceParam(params.namespace);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'invalid namespace' }, 400);
  }
  return json(await getSettingsNamespace(user.uuid, namespace));
});

export const handlePatchSettingsNamespace = requireAuth(async (request, user, params) => {
  let namespace: SettingsNamespace;
  try {
    namespace = parseNamespaceParam(params.namespace);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'invalid namespace' }, 400);
  }

  const parsed = await readValidatedJsonBody(request, (body) =>
    parseNamespaceSettingsPatch(namespace, body),
  );
  if ('error' in parsed) return parsed.error;

  const updated = await patchUserSettings(user.uuid, { [namespace]: parsed.value });
  return json(updated[namespace]);
});
