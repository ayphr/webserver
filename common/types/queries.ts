export const QUERY_TYPES = ['standard', 'boost'] as const;
export type QueryType = (typeof QUERY_TYPES)[number];

export type QueryContext = {
  /** Device serials whose telemetry the query reads. */
  serials: number[];
};

export type QueryRange = {
  /** ISO timestamps. These are arbitrary user-selected bounds, not dashboard periods. */
  from: string;
  to: string;
};

export type QueryDraft = {
  type: QueryType;
  query: string;
  context: QueryContext;
  range: QueryRange;
};

export const DEFAULT_SQL_QUERY = `SELECT timestamp, temperature, humidity, airPressure, serial, device
FROM readings
WHERE temperature > 20
ORDER BY timestamp DESC
LIMIT 100`;

export const MAX_STANDARD_QUERY_POINTS = 50_000;
export const MAX_BOOST_QUERY_POINTS = 500_000;

export const MAX_QUERY_POINTS_BY_TYPE: Record<QueryType, number> = {
  standard: MAX_STANDARD_QUERY_POINTS,
  boost: MAX_BOOST_QUERY_POINTS,
};

export function createDefaultQueryRange(now = new Date()): QueryRange {
  return {
    from: new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
    to: now.toISOString(),
  };
}

/** Maximum length of a plain-language query request sent to Iris. */
export const QUERY_ASSIST_PROMPT_MAX_LENGTH = 1000;

export type QueryAssistRequest = {
  /** The user's request in plain language. */
  prompt: string;
  /** Device serials already selected in the Queries tab. */
  serials: number[];
  /** ISO timestamps for the selected range. */
  from: string;
  to: string;
  /** Current query mode. Iris may choose a different mode in the response. */
  type: QueryType;
  /** Current editor contents, used as context for follow-up requests. */
  existingQuery?: string;
};

export type QueryAssistResponse = {
  /** Validated, formatted SQL ready for the editor. */
  query: string;
  /** One short sentence explaining what the query does. */
  explanation: string;
  /** ISO start time chosen by Iris to include readings from the selected devices. */
  from: string;
  /** ISO end time chosen by Iris to include readings from the selected devices. */
  to: string;
  /** Query mode chosen by Iris for the query run. */
  type: QueryType;
  /** Credits settled from the model's actual token usage. */
  creditCost: number;
};

/** Maximum saved SQL queries retained per team workspace. */
export const MAX_SAVED_QUERIES_PER_TEAM = 50;
export const SAVED_QUERY_NAME_MAX_LENGTH = 80;
export const SAVED_QUERY_SQL_MAX_LENGTH = 10_000;

/** A server-persisted SQL query shared across a team workspace. */
export type SavedQueryRecord = {
  id: string;
  teamId: string;
  createdByUuid: string;
  createdByUsername: string;
  name: string;
  query: string;
  savedAt: Date;
};

export type SavedQueryCreateInput = {
  name: string;
  query: string;
};

export type SavedQueryListPayload = {
  queries: SavedQueryRecord[];
};

export type SavedQueryPayload = {
  query: SavedQueryRecord;
};
