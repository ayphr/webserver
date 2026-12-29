import type {
  GraphAnnotation,
  GraphAnnotationKind,
  GraphAnnotationLabel,
  GraphAnnotationScopeType,
} from '@common';
import { getCollection, trackMongoOperation } from './internal';
import { AVATARS_COLLECTION, GRAPH_ANNOTATIONS_COLLECTION } from '../../env';

export type GraphAnnotationDocument = {
  id: string;
  teamId: string;
  scopeType: GraphAnnotationScopeType;
  scopeId: string;
  metricKey?: string | null;
  startAt: Date;
  endAt?: Date | null;
  body: string;
  kind: GraphAnnotationKind;
  label?: GraphAnnotationLabel | null;
  authorUuid: string;
  authorUsername: string;
  parentAnnotationId?: string | null;
  createdAt: Date;
  updatedAt: Date;
};

async function getAvatarUuidSet(userUuids: string[]): Promise<Set<string>> {
  const unique = Array.from(new Set(userUuids.filter(Boolean)));
  if (unique.length === 0) return new Set();
  const avatars = await getCollection('avatars');
  trackMongoOperation('find', AVATARS_COLLECTION);
  const rows = await avatars
    .find({ userUuid: { $in: unique } }, { projection: { userUuid: 1 } })
    .toArray();
  return new Set(rows.map((r) => r.userUuid));
}

function avatarUrlFor(authorUuid: string, avatarSet: Set<string>): string | null {
  return avatarSet.has(authorUuid) ? `/api/v1/avatars/${encodeURIComponent(authorUuid)}` : null;
}

export function toGraphAnnotationDto(
  doc: GraphAnnotationDocument,
  avatarUrl?: string | null,
): GraphAnnotation {
  return {
    id: doc.id,
    teamId: doc.teamId,
    scopeType: doc.scopeType,
    scopeId: doc.scopeId,
    metricKey: doc.metricKey ?? null,
    startAt: doc.startAt.toISOString(),
    endAt: doc.endAt ? doc.endAt.toISOString() : null,
    body: doc.body,
    kind: doc.kind,
    label: doc.label ?? null,
    authorUuid: doc.authorUuid,
    authorUsername: doc.authorUsername,
    authorAvatarUrl: avatarUrl ?? null,
    parentAnnotationId: doc.parentAnnotationId ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function getGraphAnnotationById(id: string): Promise<GraphAnnotationDocument | null> {
  const col = await getCollection('graphAnnotations');
  trackMongoOperation('findOne', GRAPH_ANNOTATIONS_COLLECTION);
  return col.findOne({ id });
}

export async function listGraphAnnotationsInRange(params: {
  teamId: string;
  scopeType: GraphAnnotationScopeType;
  scopeId: string;
  metricKey?: string | null;
  from: Date;
  to: Date;
}): Promise<GraphAnnotation[]> {
  const col = await getCollection('graphAnnotations');
  const andClauses: Record<string, unknown>[] = [
    { parentAnnotationId: { $in: [null, undefined] } },
    { startAt: { $lte: params.to } },
    {
      $or: [
        { endAt: { $gte: params.from } },
        { endAt: { $in: [null, undefined] }, startAt: { $gte: params.from } },
      ],
    },
  ];

  if (params.metricKey) {
    andClauses.push({
      $or: [
        { metricKey: null },
        { metricKey: { $exists: false } },
        { metricKey: params.metricKey },
      ],
    });
  }

  trackMongoOperation('find', GRAPH_ANNOTATIONS_COLLECTION);
  const roots = await col
    .find({
      teamId: params.teamId,
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      $and: andClauses,
    })
    .sort({ startAt: 1, createdAt: 1 })
    .limit(500)
    .toArray();

  const rootIds = roots.map((r) => r.id);
  let replies: GraphAnnotationDocument[] = [];
  if (rootIds.length > 0) {
    trackMongoOperation('find', GRAPH_ANNOTATIONS_COLLECTION);
    replies = await col
      .find({
        teamId: params.teamId,
        parentAnnotationId: { $in: rootIds },
      })
      .sort({ createdAt: 1 })
      .toArray();
  }

  const allDocs = [...roots, ...replies];
  const avatarSet = await getAvatarUuidSet(allDocs.map((d) => d.authorUuid));
  return allDocs.map((doc) => toGraphAnnotationDto(doc, avatarUrlFor(doc.authorUuid, avatarSet)));
}

export async function createGraphAnnotation(doc: GraphAnnotationDocument): Promise<GraphAnnotation> {
  const col = await getCollection('graphAnnotations');
  trackMongoOperation('insertOne', GRAPH_ANNOTATIONS_COLLECTION);
  await col.insertOne(doc);

  const avatarSet = await getAvatarUuidSet([doc.authorUuid]);
  return toGraphAnnotationDto(doc, avatarUrlFor(doc.authorUuid, avatarSet));
}

export async function updateGraphAnnotation(
  id: string,
  updates: Partial<Pick<GraphAnnotationDocument, 'body' | 'label' | 'startAt' | 'endAt' | 'metricKey'>>,
): Promise<GraphAnnotation | null> {
  const col = await getCollection('graphAnnotations');
  const setDoc: Record<string, unknown> = {
    updatedAt: new Date(),
  };
  if (updates.body !== undefined) setDoc.body = updates.body;
  if (updates.label !== undefined) setDoc.label = updates.label;
  if (updates.startAt !== undefined) setDoc.startAt = updates.startAt;
  if (updates.endAt !== undefined) setDoc.endAt = updates.endAt;
  if (updates.metricKey !== undefined) setDoc.metricKey = updates.metricKey;

  trackMongoOperation('findOneAndUpdate', GRAPH_ANNOTATIONS_COLLECTION);
  const updated = await col.findOneAndUpdate(
    { id },
    { $set: setDoc },
    { returnDocument: 'after' },
  );
  if (!updated) return null;

  const avatarSet = await getAvatarUuidSet([updated.authorUuid]);
  return toGraphAnnotationDto(updated, avatarUrlFor(updated.authorUuid, avatarSet));
}

export async function deleteGraphAnnotationAndReplies(id: string): Promise<boolean> {
  const col = await getCollection('graphAnnotations');
  trackMongoOperation('deleteOne', GRAPH_ANNOTATIONS_COLLECTION);
  const res = await col.deleteOne({ id });
  if (res.deletedCount === 0) return false;

  // Clean up any child replies attached to this root annotation.
  trackMongoOperation('deleteMany', GRAPH_ANNOTATIONS_COLLECTION);
  await col.deleteMany({ parentAnnotationId: id });
  return true;
}
