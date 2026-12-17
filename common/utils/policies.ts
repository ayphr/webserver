// Use the canonical /main path. GitHub's raw CDN serves stale content on
// /refs/heads/main and ignores query strings and cache-control headers there.
export const POLICIES_VERSIONS_URL =
  'https://raw.githubusercontent.com/ayphr/policies-static/main/versions.json';
