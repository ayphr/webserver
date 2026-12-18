import { randomUUID } from 'node:crypto';
import { deleteObject, getObject, putObject } from '../../lib/objectStorage';
import { registerUserCleanup } from '../../platform/db';
import {
  getCollection,
  trackMongoOperation,
  AVATARS_COLLECTION,
} from '../../lib/db/internal';

export type AvatarMetadata = {
  contentType: string;
  size: number;
  updatedAt: Date;
};

export type StoredAvatarObject = AvatarMetadata & {
  userUuid: string;
  objectName: string;
  data: Uint8Array;
};

function avatarObjectName(userUuid: string): string {
  return `avatars/${userUuid}/${randomUUID()}`;
}

export async function putAvatar(userUuid: string, data: Uint8Array, contentType: string): Promise<AvatarMetadata> {
  const avatars = await getCollection('avatars');
  const objectName = avatarObjectName(userUuid);
  const metadata: AvatarMetadata = {
    contentType,
    size: data.byteLength,
    updatedAt: new Date(),
  };

  await putObject(objectName, data, contentType);

  trackMongoOperation('findOne', AVATARS_COLLECTION);
  const previous = await avatars.findOne({ userUuid }, { projection: { objectName: 1 } });

  trackMongoOperation('updateOne', AVATARS_COLLECTION);
  await avatars.updateOne(
    { userUuid },
    { $set: { ...metadata, userUuid, objectName } },
    { upsert: true },
  );

  if (previous?.objectName && previous.objectName !== objectName) {
    await deleteObject(previous.objectName).catch(() => undefined);
  }

  return metadata;
}

export async function getAvatar(userUuid: string): Promise<StoredAvatarObject | null> {
  const avatars = await getCollection('avatars');
  trackMongoOperation('findOne', AVATARS_COLLECTION);
  const avatar = await avatars.findOne({ userUuid });
  if (!avatar) return null;

  if (!avatar.objectName) return null;
  const object = await getObject(avatar.objectName);
  if (!object) return null;

  return {
    userUuid: avatar.userUuid,
    contentType: avatar.contentType,
    size: avatar.size,
    updatedAt: avatar.updatedAt,
    objectName: avatar.objectName,
    data: object.data,
  };
}

export async function deleteAvatar(userUuid: string): Promise<void> {
  const avatars = await getCollection('avatars');
  trackMongoOperation('findOne', AVATARS_COLLECTION);
  const avatar = await avatars.findOne({ userUuid }, { projection: { objectName: 1 } });

  trackMongoOperation('deleteOne', AVATARS_COLLECTION);
  await avatars.deleteOne({ userUuid });

  if (avatar?.objectName) {
    await deleteObject(avatar.objectName).catch(() => undefined);
  }
}

registerUserCleanup('avatars', deleteAvatar);
