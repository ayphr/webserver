export type GraphAnnotationScopeType = 'device' | 'location';

export type GraphAnnotationKind = 'comment' | 'event' | 'alert';

export type GraphAnnotationLabel =
  | 'maintenance'
  | 'anomaly'
  | 'note'
  | 'calibration'
  | 'other';

export const GRAPH_ANNOTATION_SCOPES: readonly GraphAnnotationScopeType[] = ['device', 'location'];
export const GRAPH_ANNOTATION_KINDS: readonly GraphAnnotationKind[] = ['comment', 'event', 'alert'];
export const GRAPH_ANNOTATION_LABELS: readonly GraphAnnotationLabel[] = [
  'maintenance',
  'anomaly',
  'note',
  'calibration',
  'other',
];

export const GRAPH_ANNOTATION_BODY_MAX_LENGTH = 4000;

export type GraphAnnotation = {
  id: string;
  teamId: string;
  scopeType: GraphAnnotationScopeType;
  scopeId: string;
  /** Optional metric key (e.g. 'temperature', 'humidity', 'airPressure'); null/omitted means chart-wide. */
  metricKey?: string | null;
  startAt: string;
  /** Present for range annotations; omitted/null for point pins. */
  endAt?: string | null;
  body: string;
  kind: GraphAnnotationKind;
  label?: GraphAnnotationLabel | null;
  authorUuid: string;
  authorUsername: string;
  authorAvatarUrl?: string | null;
  /** Flattened to the root thread annotation ID for sub-replies. */
  parentAnnotationId?: string | null;
  /** True for synthesized read-only alerts/logs returned alongside user annotations. */
  readOnly?: boolean;
  /** Optional source metadata for synthesized system events/alerts. */
  source?: {
    type: 'alert' | 'device_log';
    level?: 'info' | 'warning' | 'error';
    deviceSerial?: number;
    event?: string;
    name?: string;
  };
  createdAt: string;
  updatedAt: string;
};

export type GraphAnnotationListQuery = {
  scopeType: GraphAnnotationScopeType;
  scopeId: string;
  metricKey?: string | null;
  from: string;
  to: string;
  includeEvents?: boolean;
};

export type GraphAnnotationListPayload = {
  annotations: GraphAnnotation[];
};

export type GraphAnnotationPayload = {
  annotation: GraphAnnotation;
};

export type CreateGraphAnnotationInput = {
  scopeType: GraphAnnotationScopeType;
  scopeId: string;
  metricKey?: string | null;
  startAt: string;
  endAt?: string | null;
  body: string;
  label?: GraphAnnotationLabel | null;
  parentAnnotationId?: string | null;
};

export type UpdateGraphAnnotationInput = {
  body?: string;
  label?: GraphAnnotationLabel | null;
  startAt?: string;
  endAt?: string | null;
  metricKey?: string | null;
};
