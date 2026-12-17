import type { PolicyPublishPayload } from '@common';
import { createLogger } from '../../lib/logger';
import {
  InvalidPolicyPayloadError,
  getPolicyCatalog,
  notifyUsersOfMaterialPolicyUpdate,
  publishPolicies,
  verifyPolicyPublishSignature,
} from '../../lib/policies';
import { publishPolicyUpdate } from '../../lib/policyRealtime';
import { policiesEventsTotal } from '../../lib/metrics';

const log = createLogger('policies-route');

export async function handleGetPolicies(): Promise<Response> {
  const catalog = await getPolicyCatalog();
  if (!catalog) {
    return Response.json({ error: 'policies are not available' }, { status: 503 });
  }
  return Response.json(catalog);
}

export async function handlePublishPolicies(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return Response.json({ error: 'method not allowed' }, { status: 405 });
  }

  const rawBody = await request.text();
  const verification = verifyPolicyPublishSignature(
    rawBody,
    request.headers.get('x-ayphr-timestamp'),
    request.headers.get('x-ayphr-signature'),
  );

  if (!verification.ok) {
    log.warn({ status: verification.status, error: verification.error }, 'rejected policy publish request');
    return Response.json({ error: verification.error }, { status: verification.status });
  }

  let payload: PolicyPublishPayload;
  try {
    payload = JSON.parse(rawBody) as PolicyPublishPayload;
  } catch {
    return Response.json({ error: 'invalid JSON body' }, { status: 400 });
  }

  try {
    const { changed, catalog } = await publishPolicies(payload);
    policiesEventsTotal.labels('published').inc(changed.length || 1);

    if (changed.length > 0) {
      publishPolicyUpdate({
        type: 'policy.published',
        policies: changed,
        publishedAt: catalog.generatedAt,
      });

      void notifyUsersOfMaterialPolicyUpdate(changed).catch((error) => {
        log.error({ error }, 'failed to send material policy update emails');
      });
    }

    log.info(
      { changed: changed.map((c) => `${c.key}@v${c.version}`) },
      changed.length > 0 ? 'published updated policies' : 'policies unchanged on publish',
    );

    return Response.json({
      ok: true,
      changed,
      generatedAt: catalog.generatedAt,
    });
  } catch (error) {
    if (error instanceof InvalidPolicyPayloadError) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    log.error({ error }, 'failed to publish policies');
    return Response.json({ error: 'failed to publish policies' }, { status: 500 });
  }
}
