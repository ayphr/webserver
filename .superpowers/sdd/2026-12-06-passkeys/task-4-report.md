# Task 4 report: Passkey service

Status: Complete.

Commit: `f69fe65` — `feat(auth): add passkey ceremonies`

Implemented `server/src/lib/passkeyService.ts` and added `server/src/lib/passkeyService.test.ts`. Service covers password-gated registration, credential registration and authentication, five-minute single-use kind-bound challenges, account-scoped authentication, unknown-identifier anti-fallback, ten-passkey limit, sanitized names, and secret-free summaries.

## Verification

- RED: `bun test server/src/lib/passkeyService.test.ts` failed because `./passkeyService` did not exist.
- GREEN: `bun test server/src/lib/passkeyService.test.ts` — 13 passed.
- Full suite: `bun test --parallel=1` — 576 passed across 111 files.
- Lint: `bunx eslint server/src/lib/passkeyService.ts server/src/lib/passkeyService.test.ts` — passed.
- `git diff --check` — passed.
- Typecheck: `bun run --cwd server typecheck` still reports only the known `server/src/api/routes/assistant.test.ts(122,55)` readonly `components` versus mutable `OverviewComponent[]` error. No passkey service errors remain.

A default parallel `bun test` run showed module-mock cross-file failures and two existing `server/src/lib/db/passkeys.test.ts` failures. The serial full suite passed, so no unrelated tests or persistence helpers were changed.

## Compatibility ruling

Brief names `AuthenticatorTransportFuture`, but installed `@simplewebauthn/server` 14 exports `AuthenticatorTransport` instead. Used installed exported type; runtime behavior is unchanged.

Self-review found no further issues. Existing unrelated untracked documentation files remain untouched.

## Parallel test isolation fix

Root cause: `passkeyService.test.ts` mocked common import specifiers with partial `mock.module` factories. Bun parallel workers shared those module replacements with other test files, hiding real named exports. The passkeys DB test then loaded incomplete mocks, causing missing helper functions and null challenge consumption.

Changed service imports to route runtime dependencies through unique `server/src/lib/passkeyServiceDependencies.ts`. Passkey service tests mock only that unique seam. It re-exports the existing functions unchanged; production behavior stays unchanged. This also keeps WebAuthn package mocking isolated.

### RED

- `bun test server/src/lib/passkeyService.test.ts server/src/api/auth.test.ts` — 13 passed, 1 failed, 1 error; auth test reported missing `getExpiryDate` export.
- `bun test server/src/lib/passkeyService.test.ts server/src/lib/db/passkeys.test.ts` — 13 passed, 4 failed; DB tests reported missing `renamePasskey`, `deletePasskeysForUser`, and `deleteWebAuthnChallengesForUser`, plus challenge consume returned `null`.
- After tests switched to the unique seam but before service imports changed, `bun test server/src/lib/passkeyService.test.ts` failed as expected: mocked password verification was bypassed, then real Mongo calls failed with `ECONNREFUSED`.

### GREEN

- `bun test server/src/lib/passkeyService.test.ts` — 13 passed.
- `bun test server/src/lib/passkeyService.test.ts server/src/api/auth.test.ts` — 14 passed.
- `bun test server/src/lib/passkeyService.test.ts server/src/lib/db/passkeys.test.ts` — 17 passed.
- `bun test` — 576 passed across 111 files under default parallel execution.
- `bunx eslint server/src/lib/passkeyService.ts server/src/lib/passkeyService.test.ts server/src/lib/passkeyServiceDependencies.ts` — passed.
- `bun run --cwd server typecheck` — only known `server/src/api/routes/assistant.test.ts(122,55)` error remains; no passkey-related errors.

Fix commit subject: `test(auth): isolate passkey test dependencies`.

## Fix round 1: atomic passkey cap

Root cause: service checked passkey count before insertion. Separate requests could both observe nine and insert, exceeding ten. Enforced capacity inside persistence with per-user numeric slots and a Mongo unique partial index on `{ userUuid, slot }`. Slot assignment uses atomic inserts; duplicate slot conflicts retry. Legacy credentials without slots receive slots before new inserts. Service maps an atomic capacity rejection to HTTP 409. Slot metadata remains internal and summaries still expose no credential material.

### RED

- `bun test server/src/lib/passkeyService.test.ts` — 13 passed, 1 failed. Concurrent registration accepted 2 results; expected 1.
- `bun test server/src/lib/db/passkeys.test.ts` — 4 passed, 1 failed. Concurrent insert result was `[undefined, undefined]`; expected `[false, true]`.

### GREEN

- `bun test server/src/lib/passkeyService.test.ts` — 14 passed, 26 assertions.
- `bun test server/src/lib/db/passkeys.test.ts` — 6 passed, 14 assertions, including concurrent persistence race and legacy slot backfill.
- `bun test server/src/lib/db/internal.test.ts` — 8 passed, 20 assertions, including unique partial index definition.
- `bun test` — 580 passed across 111 files under default parallel execution.
- `bunx eslint server/src/lib/passkeyService.ts server/src/lib/passkeyService.test.ts server/src/lib/passkeyServiceDependencies.ts server/src/lib/db/passkeys.ts server/src/lib/db/passkeys.test.ts server/src/lib/db/internal.ts server/src/lib/db/internal.test.ts` — passed.
- `bun run --cwd server typecheck` — only known unrelated `server/src/api/routes/assistant.test.ts(122,55)` error remains; no new errors.

Fix commit subject: `fix(auth): enforce passkey cap atomically`.
