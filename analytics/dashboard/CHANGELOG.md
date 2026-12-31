# Changelog

## 3.0.3 (2026-12-31)

- chore: leaves out what the engine no longer reads

## 3.0.2 (2026-12-27)

- docs: a user's guide, `README.md`

## 3.0.1 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 3.0.0 (2026-11-29)

- feat!: no engine code. The 2.x routes (`/ext/analytics/dashboard`) are gone; the client home reads layouts through the data API and tenant facts from the engine's `GET /api/tenants/current/overview` (ADR 0065). Needs 3.0.0-beta.136
- feat!: role layouts are removed (ADR 0065 amendment): without authorization logic in the extension any member could rewrite every role's default. The home resolves personal, then the default; `scope: "role"` is no longer written and the Studio checklist screen is deleted. No installation holds role layouts
- feat!: `dashboard_layouts` carries the owner-only row rule (`created_by eq user_id`): each user reads and writes only their own row (`scope: "user"`, `owner` the user id). Fields and the unique index are unchanged
- chore: `audit:read` permission, the Studio page and its messages are dropped

## 2.0.2 (2026-11-16)

- build: repacked with hono 4.13.18 (security: GHSA-92p4-j3wq-jmqx, GHSA-39q9-qp46-w8xg, GHSA-h25j-2p75-qj33) and kysely 0.29.9, in lockstep with the engine; no behaviour change

## 2.0.1 (2026-11-09)

- build: repacked with hono 4.13.17 and kysely 0.29.8, in lockstep with the engine; no behaviour change

## 2.0.0 (2026-11-02)

- feat!: layouts are the collection `dashboard_layouts`, declared in `schema/collections/` and created and owned by the engine (unique per `scope` and `owner`); no SQL migrations, `zv_dashboard_layouts` is no longer created; layouts saved by 1.x are not carried over (users and roles start from the default again), and the old table is left in place
- fix: saving a layout is one upsert; two first saves at once no longer fail the second on the unique key
- feat!: who may read or write layouts through the data API is the engine's rules: with the default grants a member reads every layout and may create or update any, a role's included, until the operator adds a row rule (for `tenant_member`, `owner eq $user.id` keeps members on their own row, but then they no longer read their role's layout and fall back to the default). A member's write changes only which widgets show: a layout still cannot widen what anyone sees: every read is clamped to the viewer's widgets, and the tenant widgets need the engine object `admin` (ADR 0002)
- feat!: resetting a personal layout clears its widgets instead of deleting the row, so it needs only `update`, which members hold
- chore: the legacy `database` permission label is dropped

## 1.0.12 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.11 (2026-10-25)

- fix(traceability): gate writes through isTenantAdmin; the authorization gate accepts it (#258)

## 1.0.10 (2026-10-25)

- fix(dashboard,traceability): gate on the engine object admin, not invented names (#257)

## 1.0.9 (2026-10-07)

- fix(analytics/dashboard): widgets read the engine's tenant facts (1.0.9) (#187)

## 1.0.8 (2026-10-01)

- fix(scim,dashboard): a lapsed tenant's IdP can read and deprovision, not modify; default tenant counts its own members (#167)

## 1.0.7 (2026-10-01)

- fix(scim,dashboard): a lapsed tenant membership is no longer reported as current (#166)

## 1.0.6 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.5 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.4 (2026-09-14)

- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.3 (2026-09-05)

- chore: fiecare extensie își declară namespace-urile de mesaje
- fix(analytics/dashboard): every saved dashboard layout was discarded on read

## 1.0.2 (2026-09-01)

- feat(sdui): dashboard + traceability ops (#50)
- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.1 (2026-08-19)

- refactor(extensions): read configuration from ctx.config, not process.env
- fix(extensions): repack — the shipped bundles did not match their source
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): a dashboard that counted other people's staff, and a share link nobody could open
- fix(extensions): 131 queries moved onto the request's tenant transaction
- fix(extensions): the helpers too — 78 → 51, and the parameter that caused the whole class
- refactor: one spelling for the database handle, and a gate I should not have written
- fix(analytics): declare the pages these extensions already ship
- fix(dashboard): the trust widget asserted a control it never checked
- fix(extensions): the last 29 failures that rendered as successes — and one they hid

## 1.0.0 (2026-07-19)

- feat(analytics/dashboard): role-aware, per-user home dashboard
