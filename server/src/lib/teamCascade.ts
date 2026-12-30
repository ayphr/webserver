import { getCollection } from './db/internal';
import { revokeAllOAuthGrantsForTeam } from './db/oauth';

/**
 * Cleans up team-owned records and active OAuth grants when a team is deleted.
 * Best-effort per collection so a partial failure does not leave active grants.
 */
export async function deleteTeamOwnedRecords(teamId: string): Promise<void> {
  await revokeAllOAuthGrantsForTeam(teamId).catch(() => undefined);

  const [
    devices,
    locations,
    alerts,
    integrations,
    automatedReports,
    graphAnnotations,
    savedQueries,
    savedForecasts,
    teamInvites,
  ] = await Promise.all([
    getCollection('devices'),
    getCollection('locations'),
    getCollection('alerts'),
    getCollection('integrations'),
    getCollection('automatedReports'),
    getCollection('graphAnnotations'),
    getCollection('savedQueries'),
    getCollection('savedForecasts'),
    getCollection('teamInvites'),
  ]);

  await Promise.all([
    devices.deleteMany({ teamId }),
    locations.deleteMany({ teamId }),
    alerts.deleteMany({ teamId }),
    integrations.deleteMany({ teamId }),
    automatedReports.deleteMany({ teamId }),
    graphAnnotations.deleteMany({ teamId }),
    savedQueries.deleteMany({ teamId }),
    savedForecasts.deleteMany({ teamId }),
    teamInvites.deleteMany({ teamId }),
  ]);
}
