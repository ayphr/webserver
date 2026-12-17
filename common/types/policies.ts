export type PublishedPolicyKey = 'tos' | 'privacy' | 'refund';

export const PUBLISHED_POLICY_KEYS: readonly PublishedPolicyKey[] = ['tos', 'privacy', 'refund'];

export type PolicyCatalogEntry = {
  version: number;
  updatedDate: string;
  content: string;
};

export type PolicyCatalog = Record<PublishedPolicyKey, PolicyCatalogEntry>;

export type PolicyCatalogResponse = {
  generatedAt: string;
  policies: PolicyCatalog;
};

export type PolicyPublishPayload = {
  generated_at?: string;
  policies: Record<
    string,
    {
      version?: number;
      updated_at?: string;
      updated_date_formatted?: string;
      content?: string;
    }
  >;
};

export type PolicyPublishedUpdate = {
  key: PublishedPolicyKey;
  version: number;
  updatedDate: string;
  material: boolean;
};

export type PolicyPublishedEvent = {
  type: 'policy.published';
  policies: PolicyPublishedUpdate[];
  publishedAt: string;
};
