# Changelog

## 2.3.11 (2027-01-02)

- fix: a path parameter that is `.` or `..` is refused, so that a call stays on its endpoint's path

## 2.3.10 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 2.3.9 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 2.3.8 (2026-12-28)

- docs: the guide says which field an administrator permits on an engine newer than 3.0.0-beta.155,
  so that the webhook's job may link its records

## 2.3.7 (2026-12-28)

- chore: the jobs are exported from `engine/jobs.ts` alone. Nothing changes in use.

## 2.3.6 (2026-12-27)

- docs: a user's guide, `README.md`

## 2.3.5 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 2.3.4 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.3.3 (2026-12-24)

- Fixed: every signed webhook delivery answered 500 on a running engine and was lost. The route hands the `receive` job a `delivery_key` its input schema did not list, and the job looks for an earlier copy of the delivery in `connector_webhook_events`, which its `reads` did not list. The unit tests did not catch either: their host does not read the manifest

## 2.3.2 (2026-12-23)

- Fixed: `execute` failed with a 500 on a running engine. It writes `connector_calls` through `host.collections`, which needs the `data:write` capability, and the manifest did not declare it. It does now, so installing or updating asks the administrator to approve it. The unit tests did not catch it: their host does not check capabilities

## 2.3.1 (2026-11-30)

- Tests only: `engine/jobs.test.ts` runs the packed `jobs.js` through the engine's Bun job runner (ADR 0062 d6: Deno removed). No runtime change.

## 2.3.0 (2026-11-28)

- fix: the incoming webhook no longer needs the engine to load this extension inline. It kept `ctx.internals.asSystem` from `register()` to read the webhook's secret, which the engine refuses an isolated extension (`register() used ctx.internals`). It now reads `connector_webhooks` with `host.own.read` (the extension as itself, read only, audited; ADR 0062 no-caller ingress) and queues `receive`, which runs in the Deno runner like `call`; the module no longer exports it. `register()` is empty. Same URL, signature check (HMAC-SHA256, constant-time compare) and answers; the secret never reaches a response
- requires engine 3.0.0-beta.134

## 2.2.1 (2026-11-28)

- fix: the extension loads again when the engine runs it inline (ADR 0062 d1 inline list). The `receive` job declares no egress, so an inline load runs it from the module (ADR 0022 d1), but only `engine/jobs.js` held it and the load was refused (`manifest job "receive" has no implementation`). The module now exports the same `receive`, as `sms` does with `deliveryStatus`

## 2.2.0 (2026-11-13)

- The incoming-webhook receiver (`POST /webhooks/receive`) is a declared route (ADR 0039): the manifest's `routes` names it, public, and the engine serves it with the plain handler `receiveWebhook`. Same URL, signature check and answers; no Hono. The webhook is read in the request's tenant transaction, so another tenant's webhook is not found (same 401 as before)
- requires engine 3.0.0-beta.111

## 2.1.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- change: the call column shows the call id, not the composed label
- requires engine 3.0.0-beta.111

## 2.0.3 (2026-11-09)

- build: repacked with hono 4.13.17 and kysely 0.29.8, in lockstep with the engine; no behaviour change

## 2.0.2 (2026-11-08)

- Needs engine 3.0.0-beta.105, the first that judges validation rules on a
  secret's plaintext: on an earlier engine the 32-character minimum for a
  webhook secret was never enforced.

## 2.0.1 (2026-11-08)

- An incoming webhook delivery is stored once per signature. A captured,
  signed delivery replayed later is dropped, as is the sender's own redelivery
  of the same body. The new `connector_webhook_events.delivery_key` holds the
  signature, unique per webhook. Deleting a stored event lets its replay in again.
- A webhook secret is at least 32 characters (a validation rule). Engines before
  3.0.0-beta.105 judged rules on an encrypted field's ciphertext and so never
  refuse a short secret. A secret stored before is not re-checked: rotate one
  shorter than 32 characters.
- Two calls refreshing the same OAuth2 token at once: when the provider rotated
  the refresh token, the slower call takes the token the faster one stored,
  instead of falling back to client credentials.

## 2.0.0 (2026-11-07)

Rebuilt on the engine's extension model (phase D): no own tables, no own SQL,
no authorization of its own, and no network from a route.

- **Breaking.** Connections, endpoints, the call log, incoming webhooks and
  their events are the declared collections `connector_connections`,
  `connector_endpoints`, `connector_calls`, `connector_webhooks` and
  `connector_webhook_events`, served by the data API under the engine's rules.
  The 1.x tables (`zvd_api_connections`, `zvd_api_endpoints`, `zvd_api_logs`,
  `zvd_api_oauth_tokens`, `zvd_incoming_webhooks`, `zvd_webhook_events`) are
  left as they are and no longer read.
- **Breaking.** A call is the `execute` action
  (`POST /ext/integrations/api-connector/actions/execute`). It records the call
  as `pending` and returns it; the `call` job performs the request in the
  engine's Deno runner and writes the outcome to `connector_calls`. The answer
  is no longer returned by the request that asked for it.
- **Breaking.** The job reaches only the hosts the operator bound to the `api`
  egress slot (ADR 0026). Until the slot is bound, every call fails with a
  message that says so. A private or loopback host works only when the operator
  marks the binding private. The endpoint path must start with `/` and stay on
  the connection's own origin, so its credentials never reach another bound host.
- Retries on a 5xx or a network error apply to idempotent methods only (`GET`,
  `HEAD`, `PUT`, `DELETE`); a `POST` or `PATCH` is sent once. An OAuth2 token the
  remote refuses with 401 is replaced once.
- **Breaking.** Credentials are fields on the connection: `auth_secret` (a
  `secret`) holds the bearer token, API key, password or client secret;
  `auth_username` the basic-auth user or OAuth2 client ID; `auth_header` the API
  key header (default `X-API-Key`). OAuth2 needs `token_url`; the job stores the
  token on the connection. The static `access_token` fallback is gone: use
  `bearer`.
- **Breaking.** The webhook receiver is `POST /webhooks/receive?id=<webhook id>`.
  The secret is required and set by the admin; it is no longer generated.
  Deliveries are stored by the `receive` job. A body that is not a JSON object
  or array is stored as `{}`.
- Removed: the connection health check, and the endpoint fields
  `default_body` and `response_mapping`, which 1.x stored and never used.

## 1.0.11 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.10 (2026-10-07)

- fix(integrations/api-connector): JSON columns store JSON; execute sends endpoint headers and logs any body (1.0.10) (#179)

## 1.0.9 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.8 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.7 (2026-09-14)

- chore: fiecare extensie își declară namespace-urile de mesaje
- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.6 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.5 (2026-08-25)

- chore(extensions): repack eleven bundles so they record their sources
- fix(api-connector): evenimentul de webhook și ștampila de primire

## 1.0.4 (2026-08-13)

- fix(api-connector): encrypt incoming webhook signing secrets at rest

## 1.0.3 (2026-08-13)

- fix(api-connector): incoming webhooks must be signed

## 1.0.2 (2026-08-13)

- fix(api-connector): take the SSRF guard the engine already had

## 1.0.1 (2026-08-12)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat(alpha.68): studio/pages for all extensions + studio.pages in manifests
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate integrations/api-connector to declarative schema (cards+conditional+json)
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- feat(security): declare publicRoutes + fix broken public-route guards
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): one isolation predicate, a real HMAC, and a SCIM token that belongs to a tenant
- fix(extensions): the helpers too — 78 → 51, and the parameter that caused the whole class
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix: every SDUI create form now posts what its API accepts

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
