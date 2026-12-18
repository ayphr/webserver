import {
  coerceUserSettings,
  defaultUserSettings,
  flattenSettingsPatchToDottedPaths,
  type SettingsNamespace,
  type UserSettings,
  type UserSettingsPatch,
} from '@common';
import { USER_SETTINGS_COLLECTION } from '../../env';
import { trackMongoOperation } from '../../lib/db/internal';
import { defineCollection, registerUserCleanup } from '../../platform/db';

export type UserSettingsDocument = UserSettings & {
  userUuid: string;
  createdAt: Date;
  updatedAt: Date;
};

const userSettingsCollection = defineCollection<UserSettingsDocument>(
  USER_SETTINGS_COLLECTION,
  (collection) => collection.createIndex({ userUuid: 1 }, { unique: true }),
);

registerUserCleanup('settings', deleteUserSettings);

export function buildUserSettingsPatchUpdate(
  userUuid: string,
  patch: UserSettingsPatch,
  now = new Date(),
): {
  $set: Record<string, unknown>;
  $setOnInsert: { userUuid: string; createdAt: Date };
} {
  const dotted = flattenSettingsPatchToDottedPaths(patch);
  return {
    $set: {
      ...dotted,
      updatedAt: now,
    },
    $setOnInsert: {
      userUuid,
      createdAt: now,
    },
  };
}

export async function getUserSettings(userUuid: string): Promise<UserSettings> {
  const collection = await userSettingsCollection.get();
  trackMongoOperation('findOne', USER_SETTINGS_COLLECTION);
  const doc = await collection.findOne({ userUuid }, { projection: { _id: 0 } });
  return doc ? coerceUserSettings(doc) : defaultUserSettings();
}

export async function getSettingsNamespace<K extends SettingsNamespace>(
  userUuid: string,
  namespace: K,
): Promise<UserSettings[K]> {
  const settings = await getUserSettings(userUuid);
  return settings[namespace];
}

export async function patchUserSettings(
  userUuid: string,
  patch: UserSettingsPatch,
): Promise<UserSettings> {
  const collection = await userSettingsCollection.get();
  const update = buildUserSettingsPatchUpdate(userUuid, patch);
  trackMongoOperation('findOneAndUpdate', USER_SETTINGS_COLLECTION);
  const updated = await collection.findOneAndUpdate(
    { userUuid },
    update,
    { upsert: true, returnDocument: 'after', projection: { _id: 0 } },
  );
  return updated ? coerceUserSettings(updated) : defaultUserSettings();
}

export async function deleteUserSettings(userUuid: string): Promise<void> {
  const collection = await userSettingsCollection.get();
  trackMongoOperation('deleteMany', USER_SETTINGS_COLLECTION);
  await collection.deleteMany({ userUuid });
}
