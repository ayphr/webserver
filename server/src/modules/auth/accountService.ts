import type { User } from '@common';
import { deleteDevicesForTeamId, getDevicesForTeamId } from '../devices/repository';
import { deleteUser } from '../users/repository';
import { getCollection } from '../../lib/db/internal';
import { getTeamForUser } from '../teams/repository';
import { runUserCleanup } from '../../platform/db';

export async function deleteUserAccount(user: User): Promise<void> {
  const team = await getTeamForUser(user);
  const scopeId = team && team.managerUuid === user.uuid ? team.id : null;
  const devices = scopeId ? await getDevicesForTeamId(scopeId) : [];
  const deviceSerials = devices.map((device) => device.serial);

  if (deviceSerials.length > 0) {
    const dataPoints = await getCollection('dataPoints');
    await dataPoints.deleteMany({ deviceSerial: { $in: deviceSerials } });
  }

  await Promise.all([
    scopeId ? deleteDevicesForTeamId(scopeId) : Promise.resolve(),
    runUserCleanup(user.uuid),
  ]);

  if (scopeId) {
    const locations = await getCollection('locations');
    await locations.deleteMany({ teamId: scopeId });
  }

  await deleteUser(user.uuid);
}
