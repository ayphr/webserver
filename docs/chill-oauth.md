# Chill sign in and cloud saves

Chill is a public OAuth client named `chill`. It uses Authorization Code with
PKCE S256 and does not receive Ayphr account session tokens or a client secret.
Authorization requests are approved on the Ayphr site after signing in with an
Ayphr account. The consent page grants only the requested Chill save scopes.

## Authorization flow

1. Chill creates a random `state` and PKCE verifier, derives its S256 challenge,
   then opens `GET /api/v1/oauth/authorize` with `response_type=code`,
   `client_id=chill`, the exact registered `redirect_uri`, a space separated
   `scope`, `state`, `code_challenge`, and `code_challenge_method=S256`.
2. The API validates the request, stores a short lived request, and redirects to
   the Ayphr `/oauth/chill` consent page. Ayphr login returns to this page after
   authentication. Users can approve or deny the Chill save permissions.
3. After approval, Ayphr redirects to the exact callback with a one time
   authorization `code` and the original `state`. Denial returns
   `error=access_denied` and the original `state`.
4. Chill exchanges the code using a form encoded
   `POST /api/v1/oauth/token` containing `grant_type=authorization_code`,
   `client_id=chill`, `redirect_uri`, `code`, and `code_verifier`. The response
   contains `access_token`, `token_type`, `expires_in`, and `scope`. Tokens last
   one hour; no refresh token is issued.
5. Chill sends the returned token as a Bearer token to the save API. Tokens and
   one time codes are stored only as SHA 256 hashes, and code redemption is
   atomic.

Authorization requests accept only the `chill.save.read` and
`chill.save.write` scopes. The API checks the corresponding scope for each save
operation. The Ayphr account session remains in Ayphr browser storage and is
never returned to Chill.

## Save API

- `GET /api/v1/games/chill/save` returns `{ save, revision, updatedAt }`, or
  `404` when the account has no saved game yet.
- `PUT /api/v1/games/chill/save` accepts `{ expectedRevision, save }`. Use
  `expectedRevision: 0` to create the first save. A successful write returns
  the updated envelope. A stale revision returns `409` with the latest
  envelope; when no save exists, the conflict envelope is
  `{ save: null, revision: 0, updatedAt: null }`.

The version 1 save payload is exactly:

```json
{
  "schemaVersion": 1,
  "droplets": 0,
  "runEarned": 0,
  "lifetimeEarned": 0,
  "upgrades": {
    "gutters": 0,
    "cisterns": 0,
    "moonwells": 0
  },
  "moonseeds": 0,
  "lastSimulatedAt": "2026-01-01T00:00:00.000Z"
}
```

Droplet amounts are finite, nonnegative numbers no larger than
`Number.MAX_SAFE_INTEGER`; fractional production is allowed.
`runEarned` cannot exceed `lifetimeEarned`. Upgrade counts and `moonseeds` are
nonnegative safe integers. `lastSimulatedAt` must be a valid ISO 8601 date-time.
The client applies offline gains, capped at eight hours, before updating that
timestamp.

## Deployment configuration

Chill OAuth is disabled while `CHILL_OAUTH_REDIRECT_URI` is empty. To enable it,
set `CHILL_OAUTH_REDIRECT_URI` to the exact production callback:
`https://chill.ayphr.com/oauth/callback`. Add its origin,
`https://chill.ayphr.com`, to `CORS_ALLOWED_ORIGINS`. Environment validation
fails if the URI is not exact, production does not use HTTPS, or its origin is
not allowlisted. Local HTTP callbacks are allowed outside production.

The repository includes a Docker Compose server stack, but does not document or
configure a production release procedure. These values are deployment
requirements, not a claim that the callback is registered or that this API
version is live. OAuth must remain disabled until the server is deployed with
the callback and CORS values configured. No client secret is required or
supported.
