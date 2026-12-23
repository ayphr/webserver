import { json } from '../../lib/http';
import { getSessionToken, requireAuth } from '../auth';
import { deleteSession, getSessionById, getSessionsForUserUuid } from '../../lib/db';
import { hashToken } from '../../lib/tokens';
import { publishDataUpdateToUser } from '../../lib/dataRealtime';
import type { SessionInfo } from '@common';

const guardOptions = { allowSuspended: true, allowPolicyPending: true, allowEmailMissing: true };

const handleListMine = requireAuth(async (request, user) => {
  const token = getSessionToken(request);
  const tokenHash = token ? hashToken(token) : null;
  const sessions = await getSessionsForUserUuid(user.uuid);

  const payload: SessionInfo[] = sessions.map((session) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { tokenHash: storedHash, userUuid, ...rest } = session;
    return { ...rest, current: storedHash === tokenHash };
  });

  return json({ sessions: payload });
}, guardOptions);

const handleRevoke = requireAuth(async (_request, user, params) => {
  const sessionId = params.id;

  if (!sessionId) {
    return json({ error: 'invalid session id' }, 400);
  }

  const session = await getSessionById(sessionId);

  if (!session) {
    return json({ error: 'session not found' }, 404);
  }

  if (session.userUuid !== user.uuid) {
    return json({ error: 'forbidden' }, 403);
  }

  await deleteSession(session.id);
  publishDataUpdateToUser(user.uuid, 'session_revoked');

  return new Response(null, { status: 204 });
}, guardOptions);

export { handleListMine, handleRevoke };
