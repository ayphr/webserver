import type { CreateAutomatedReportInput, UpdateAutomatedReportInput } from '@common';
import { json, readJsonBody } from '../../lib/http';
import { requireAuth } from '../auth';
import { getTeamContext } from '../../lib/teamContext';
import { getTeamMembers } from '../../lib/db/teams';
import { getDevicesForTeamId } from '../../lib/db/devices';
import { getTeamMaxAutomatedReports, requireAutomatedReportsPlan } from '../../lib/planAccess';
import {
  createAutomatedReport,
  deleteAutomatedReport,
  getAutomatedReport,
  listAutomatedReports,
  updateAutomatedReport,
} from '../../lib/db/reports';
import { buildReportPdfForConfig, startAutomatedReportSendNow } from '../../lib/reports/reportRunner';
import { publishDataUpdateToUser } from '../../lib/dataRealtime';
import { featureFlagDisabledResponse, isFeatureFlagEnabled } from '../../lib/featureFlags';

async function notifyTeam(teamId: string): Promise<void> {
  const members = await getTeamMembers(teamId).catch(() => []);
  for (const m of members) {
    publishDataUpdateToUser(m.uuid, 'automations');
  }
}

async function validateRecipientsBelongToTeam(teamId: string, uuids: string[]): Promise<string | null> {
  const members = await getTeamMembers(teamId);
  const valid = new Set(members.map((m) => m.uuid));
  const invalid = uuids.filter((id) => !valid.has(id));
  if (invalid.length > 0) {
    return 'All recipients must be members of your team.';
  }
  return null;
}

async function validateDevicesBelongToTeam(teamId: string, serials: number[]): Promise<string | null> {
  if (serials.length === 0) return null;
  const devices = await getDevicesForTeamId(teamId);
  const valid = new Set(devices.map((d) => d.serial));
  const invalid = serials.filter((s) => !valid.has(s));
  if (invalid.length > 0) {
    return 'All selected devices must belong to your team.';
  }
  return null;
}

export const handleReportsList = requireAuth(async (_request, user) => {
  const planErr = await requireAutomatedReportsPlan(user);
  if (planErr) return planErr;
  const { team } = await getTeamContext(user);
  if (!team) return json({ error: 'A team is required for automated reports.' }, 403);
  const reports = await listAutomatedReports(team.id);
  const maxReports = getTeamMaxAutomatedReports(team);
  return json({ reports, maxReports });
});

export const handleReportCreate = requireAuth(async (request, user) => {
  const planErr = await requireAutomatedReportsPlan(user);
  if (planErr) return planErr;
  const { team, role } = await getTeamContext(user);
  if (!team) return json({ error: 'A team is required for automated reports.' }, 403);
  if (!(await isFeatureFlagEnabled('reports.automatedEnabled', { team, user }))) {
    return featureFlagDisabledResponse('reports.automatedEnabled');
  }
  if (role !== 'manager') return json({ error: 'Only team managers can create automated reports.' }, 403);

  const body = await readJsonBody<CreateAutomatedReportInput>(request);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid request body.' }, 400);

  if (Array.isArray(body.recipientMemberUuids)) {
    const recipientErr = await validateRecipientsBelongToTeam(team.id, body.recipientMemberUuids);
    if (recipientErr) return json({ error: recipientErr }, 400);
  }
  if (Array.isArray(body.deviceSerials)) {
    const deviceErr = await validateDevicesBelongToTeam(team.id, body.deviceSerials);
    if (deviceErr) return json({ error: deviceErr }, 400);
  }

  try {
    const maxReports = getTeamMaxAutomatedReports(team);
    const report = await createAutomatedReport(team.id, user.uuid, body, maxReports);
    await notifyTeam(team.id);
    return json({ report }, 201);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Could not create report.' }, 400);
  }
});

export const handleReportUpdate = requireAuth(async (request, user, params) => {
  const planErr = await requireAutomatedReportsPlan(user);
  if (planErr) return planErr;
  const { team, role } = await getTeamContext(user);
  if (!team) return json({ error: 'A team is required for automated reports.' }, 403);
  if (!(await isFeatureFlagEnabled('reports.automatedEnabled', { team, user }))) {
    return featureFlagDisabledResponse('reports.automatedEnabled');
  }
  if (role !== 'manager') return json({ error: 'Only team managers can update automated reports.' }, 403);

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'Invalid report id.' }, 400);

  const body = await readJsonBody<UpdateAutomatedReportInput>(request);
  if (!body || typeof body !== 'object') return json({ error: 'Invalid request body.' }, 400);

  if (Array.isArray(body.recipientMemberUuids)) {
    const recipientErr = await validateRecipientsBelongToTeam(team.id, body.recipientMemberUuids);
    if (recipientErr) return json({ error: recipientErr }, 400);
  }
  if (Array.isArray(body.deviceSerials)) {
    const deviceErr = await validateDevicesBelongToTeam(team.id, body.deviceSerials);
    if (deviceErr) return json({ error: deviceErr }, 400);
  }

  try {
    const report = await updateAutomatedReport(team.id, id, body);
    if (!report) return json({ error: 'Report not found.' }, 404);
    await notifyTeam(team.id);
    return json({ report });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Could not update report.' }, 400);
  }
});

export const handleReportDelete = requireAuth(async (_request, user, params) => {
  const planErr = await requireAutomatedReportsPlan(user);
  if (planErr) return planErr;
  const { team, role } = await getTeamContext(user);
  if (!team) return json({ error: 'A team is required for automated reports.' }, 403);
  if (role !== 'manager') return json({ error: 'Only team managers can delete automated reports.' }, 403);

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'Invalid report id.' }, 400);

  const deleted = await deleteAutomatedReport(team.id, id);
  if (!deleted) return json({ error: 'Report not found.' }, 404);
  await notifyTeam(team.id);
  return json({ deleted: true });
});

export const handleReportSendNow = requireAuth(async (_request, user, params) => {
  const planErr = await requireAutomatedReportsPlan(user);
  if (planErr) return planErr;
  const { team, role } = await getTeamContext(user);
  if (!team) return json({ error: 'A team is required for automated reports.' }, 403);
  if (!(await isFeatureFlagEnabled('reports.automatedEnabled', { team, user }))) {
    return featureFlagDisabledResponse('reports.automatedEnabled');
  }
  if (role !== 'manager') return json({ error: 'Only team managers can send reports.' }, 403);

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'Invalid report id.' }, 400);

  const result = await startAutomatedReportSendNow(team.id, id);
  if (result === 'not_found') return json({ error: 'Report not found.' }, 404);
  if (result === 'already_running') return json({ error: 'This report is already generating.' }, 409);
  return json({ started: true }, 202);
});

export const handleReportPreviewPdf = requireAuth(async (_request, user, params) => {
  const planErr = await requireAutomatedReportsPlan(user);
  if (planErr) return planErr;
  const { team } = await getTeamContext(user);
  if (!team) return json({ error: 'A team is required for automated reports.' }, 403);

  const id = typeof params.id === 'string' ? params.id : '';
  if (!id) return json({ error: 'Invalid report id.' }, 400);

  const report = await getAutomatedReport(team.id, id);
  if (!report) return json({ error: 'Report not found.' }, 404);

  try {
    const { pdf, filename } = await buildReportPdfForConfig(report);
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Failed to generate PDF preview.' }, 500);
  }
});
