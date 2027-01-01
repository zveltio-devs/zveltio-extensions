# Changelog

## 2.4.8 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 2.4.7 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 2.4.6 (2026-12-28)

- chore: the jobs are exported from `engine/jobs.ts` alone. Nothing changes in use.

## 2.4.5 (2026-12-27)

- docs: a user's guide, `README.md`

## 2.4.4 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.4.3 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.4.2 (2026-12-23)

- Fixed: `send` failed with a 500 on a running engine. It writes `sms_messages` through `host.collections`, which needs the `data:write` capability, and the manifest did not declare it. It does now, so installing or updating asks the administrator to approve it. The unit tests did not catch it: their host does not check capabilities

## 2.4.1 (2026-11-30)

- Tests only: `engine/jobs.test.ts` runs the packed `jobs.js` through the engine's Bun job runner (ADR 0062 d6: Deno removed). No runtime change.

## 2.4.0 (2026-11-28)

- fix: the Twilio callback no longer needs the engine to load this extension inline. It kept `ctx.internals.asSystem` from `register()` to read the auth token, which the engine refuses an isolated extension (`register() used ctx.internals`). It now reads `sms_settings` with `host.own.list` (the extension as itself, read only, audited; ADR 0062 no-caller ingress) and queues `deliveryStatus`, which runs in the Deno runner like `deliver`. `register()` is empty. Same URL, signature check (HMAC-SHA1, constant-time compare) and answers; the token never reaches a response
- requires engine 3.0.0-beta.134

## 2.3.0 (2026-11-28)

- feat: the list filter by status again: quick filters above the rows (`facets`, DR-45), one button per status
- requires engine 3.0.0-beta.133

## 2.2.2 (2026-11-21)

- test: seed the stored secret with the engine's `maybeEncrypt`, which every engine version exports; `encryptField` now takes the row it is bound to (ADR 0059). No runtime change

## 2.2.1 (2026-11-20)

- test: `engine/routes.test.ts` posts to `/webhook/twilio` through the harness. No code change; the version moves because the registry keeps a published version's archive immutable and 2.2.0 is stored without this test

## 2.2.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- change: the messages status filter is gone; the list shows every message
- requires engine 3.0.0-beta.111

## 2.1.0 (2026-11-12)

- Twilio's status callback (`POST /webhook/twilio`) is a declared route: the
  manifest's `routes` names it, public, and the engine serves it with the plain
  handler `twilioStatus` (ADR 0039). Same URL, method and answers. The bundle no
  longer contains Hono. Needs engine 3.0.0-beta.110.
- The settings it reads as the system are the request tenant's: the tenant
  transaction admits that tenant's row only, so the handler no longer matches
  `tenant_id` itself.
- fix: the engine refused to load 2.0.x ("manifest job deliveryStatus has no
  implementation"): `deliveryStatus` declares no egress, so the engine runs it
  inline from the module, which now exports it.

## 2.0.1 (2026-11-09)

- build: repacked with hono 4.13.17 and kysely 0.29.8, in lockstep with the engine; no behaviour change

## 2.0.0 (2026-11-07)

Rebuilt on the engine's extension model (phase D): no own tables, no own SQL,
no authorization of its own.

- **Breaking.** The messages, templates and provider settings are the declared
  collections `sms_messages`, `sms_templates` and `sms_settings`, served by the
  data API under the engine's rules. The 1.x tables `zv_sms_messages` and
  `zv_sms_templates` are left as they are and no longer read.
- **Breaking.** Sending is the `send` action (`POST /ext/sms/actions/send`,
  permission `execute` on `sms_messages`): it records the message as `pending`
  and queues the `deliver` job, which calls Twilio or Vonage from the engine's
  Deno runner. The routes `/send`, `/messages`, `/templates` and `/stats` are
  gone.
- **Breaking.** Credentials live per tenant in `sms_settings` (the auth token
  and the API secret are `secret` fields, never served by the data API), no
  longer in `ZVELTIO_EXT_SMS_*` variables. An administrator approves the
  egress capabilities `egress:api.twilio.com` and `egress:rest.nexmo.com`.
- A message is sent at most once: `deliver` claims it as `sending` and is
  never retried. A provider refusal leaves it `failed` with the reason; a
  network failure leaves it `sending` with "outcome unknown".
- Twilio's status callback (`/webhook/twilio`) checks the signature with the
  request tenant's auth token and queues `deliveryStatus`, which only moves a
  message forward (`sent`, `delivered`, `failed`). When the status callback URL
  is saved, each message asks Twilio to report to it.

## 1.0.7 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.6 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.5 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.4 (2026-09-14)

- chore: fiecare extensie își declară namespace-urile de mesaje
- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.3 (2026-09-01)

- feat(sms,efactura): ship Studio pages as SDUI schemas
- chore: drop dead sms component ref; mark gdpr/sms studio true
- fix(securitate): șase extensii de nivel UNU au rămas cu hono vulnerabil

## 1.0.2 (2026-08-18)

- fix(ai,search,billing,sms): stop reading the engine's environment

## 1.0.1 (2026-08-18)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- fix(security): gate postgis RBAC, verify Twilio signature, rate-limit public writes, harden block scrubber
- feat(security): declare publicRoutes + fix broken public-route guards
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): 131 queries moved onto the request's tenant transaction
- refactor: one spelling for the database handle, and a gate I should not have written
- fix(billing,sms): an unconfigured webhook reported the server as broken

## 1.0.0 (2026-04-03)

- upgrades
