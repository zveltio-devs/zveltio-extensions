# Changelog

## 4.2.0 (2027-01-01)

- feat: who submitted a request takes it back while it is open (`withdrawRequest`, **Withdraw** on the request); until now only the person who decides requests could record it
- fix: a data protection officer who is also a plain member of the tenant was refused with `row_level_security_violation`; the refusal (`decider_is_member`) now says which grade to ask for

## 4.1.5 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 4.1.4 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 4.1.3 (2026-12-25)

- feat: long inputs are typed in a text area: `giveConsent.purpose`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 4.1.2 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 4.1.1 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 4.1.0

- feat: the register is kept from Studio: a request and a consent are recorded, a consent is withdrawn, breaches and processing activities are added and edited. The page only listed them; everything had to be written through the API
- feat: a request and a consent name the person concerned (`subject`), for what staff record from a letter, a mail or a call
- feat: a request's due date shows in the list, and the notes of a decision are asked for
- fix: a request rejected without a reason was accepted; it is refused, 400 `reason_required` (Art. 12(4))
- fix: a processing activity that is no longer active vanished from Studio; it is listed, behind a filter

## 4.0.0 (2026-12-15)

- feat!: `GET /ext/compliance/gdpr/export-my-data` is removed; the extension mounts no route and can load as a worker (ADR 0062 step 5). What kept it inline: the route read the engine's tables about the subject through `ctx.internals.exportUserData` (`auth:users`), which an isolated extension cannot hold. Now the engine answers Art. 15 itself, `GET /api/me/export` (engine 3.0.0-beta.147), and the caller's own consents and requests are data-API reads filtered on `created_by` (README). The `auth:users` permission is gone.
## 3.1.1 (2026-11-20)

- test: `engine/self-service.test.ts` deletes its audit rows through the harness's `asAuditOwner`; the trail is append-only from engine migration 129 (ADR 0060). No code change; the version moves because the registry keeps a published version's archive immutable

## 3.1.0 (2026-11-17)

- feat: `GET /export-my-data` includes the caller's own consents (`consents`) and subject requests (`subject_requests`) in the request's tenant, read as the caller through the data API and filtered on `created_by` (ADR 0058 decision 3; 2.0.0 had dropped them)
- feat(security)!: members are kept apart by what the extension declares (ADR 0058 decision 3, finding U2), no operator step: the owner-only row rule `tenant_member: created_by eq user_id` on `gdpr_consent_records` and `gdpr_subject_requests`, and `"defaultGrants": false` on `gdpr_request_decisions`. Under 3.0.x any member read every consent and request, withdrew another member's consent and completed or rejected anyone's request, an erasure included. Now a member sees and acts on their own consents and requests only, and only a tenant admin or a role the operator grants on `gdpr_request_decisions` decides; that role's holder must not be a `tenant_member` (see `README.md`). A member no longer withdraws their own request

## 3.0.1 (2026-11-16)

- build: repacked with hono 4.13.18 (security: GHSA-92p4-j3wq-jmqx, GHSA-39q9-qp46-w8xg, GHSA-h25j-2p75-qj33) and kysely 0.29.9, in lockstep with the engine; no behaviour change

## 3.0.0 (2026-11-13)

- feat!: `DELETE /delete-my-account` is gone. Erasing one's own account is the engine's `DELETE /api/me` (ADR 0046), re-authenticated there by the account's own sign-in method (a step-up when it has a passkey or TOTP, else its password, else a fresh OAuth sign-in); the extension no longer calls `ctx.internals.deleteUser`, which the engine withdrew because it let an extension delete any account id it named
- the subject records the erasure with `submitRequest` (`request_type: "erasure"`) and passes that request's id to `DELETE /api/me` as `erasure_id`; the engine's `user.deleted` row (`actor: "self"`, `reason: "self.erasure"`) carries it. The `gdpr.account_deleted` audit row is no longer written: the engine's row is the record
- `GET /export-my-data` is unchanged (`auth:users` now covers only `exportUserData`)
- requires engine 3.0.0-beta.115

## 2.1.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- requires engine 3.0.0-beta.111

## 2.0.2 (2026-11-09)

- build: repacked with hono 4.13.17 and kysely 0.29.8, in lockstep with the engine; no behaviour change

## 2.0.1 (2026-11-02)

- fix: an erasure whose account the engine did not find answered `complete: true` and recorded `gdpr.account_deleted`; it now answers 404 and records nothing
- fix: a retention period below one day and a negative affected-records estimate are refused (validation rules), as 1.x refused them
- feat: Studio moves a request to in progress (`Start`), and fulfils or rejects it from pending or in progress
- docs: an erasure keeps a request's `description` and a decision's `notes` as written; whoever handles the erasure reviews them
- chore: the extension-authorization allowlist exempts `engine/self-service.ts` alone, not the whole extension

## 2.0.0 (2026-11-02)

- feat!: the register is 5 collections declared in `schema/collections/` and created and owned by the engine (`gdpr_processing_activities` and `gdpr_breaches` as plain edits; `gdpr_consent_records`, `gdpr_subject_requests`, `gdpr_request_decisions` written only by the actions); no SQL migrations
- feat!: the 16 hand-written consent, access-request, processing-record, breach and stats routes are gone — plain records go through `/api/data/<collection>`, the rest through 4 actions (`giveConsent`, `withdrawConsent`, `submitRequest`, `setRequestStatus`)
- feat!: the admin gate is gone; who may do what is the engine's rules on these collections, so members get the engine's default access to them (read, create, update, execute) unless the operator narrows it — including reading other members' consents and requests and withdrawing a consent they did not give, which 1.x refused; an operator who needs that sets a row rule on `created_by`
- feat!: a request's status change is a row of `gdpr_request_decisions` (ADR 0015), gated on that collection's `execute`, so the operator can give request handling to its own role; `assigned_to` and `resolution_notes` are gone, the decision's `created_by` and `notes` say who and why
- feat!: who gave a consent or submitted a request is the engine's `created_by`; the `user_id`, `email`, `ip`, `user_agent`, `requester_email` and `requester_name` columns are gone, so an erasure (which sets `created_by` to NULL) leaves an anonymous record instead of the subject's email and IP
- feat!: `GET /export-my-data` no longer includes the subject's consents: the route cannot read a collection as its caller in a way the test harness exercises, and the engine's export covers its own tables only; the subject reads them at `/api/data/gdpr_consent_records?created_by[eq]=<id>` (open question for the engine export, ledger)
- feat!: the dashboard stats route is gone; Studio lists each register
- fix: Studio's consents tab read keys that did not exist (`subject_id`, `granted_at`) and showed only the viewer's own consents
- `DELETE /delete-my-account` and `GET /export-my-data` stay routes: they act on the caller's account through the engine (`auth:users`)
- 1.x rows (`zvd_gdpr_*` tables) are not carried over; the new collections have other names, so the 1.x tables do not block the install
- requires engine 3.0.0-beta.96

## 1.1.1 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.1.0 (2026-10-07)

- fix(gdpr): export and erasure go through the engine (1.1.0) (#191)

## 1.0.6 (2026-09-27)

- fix(scim,gdpr): deprovisioning, deactivation and erasure go through the engine's user helpers (#143)

## 1.0.5 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.4 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.3 (2026-09-14)

- chore: fiecare extensie își declară namespace-urile de mesaje
- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.2 (2026-09-01)

- chore: drop dead sms component ref; mark gdpr/sms studio true
- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.1 (2026-08-19)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate finance/subscriptions + compliance/gdpr to schemas
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- test: per-extension contract suite (53 exts) + fix 12 fresh-install bugs it caught
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): 131 queries moved onto the request's tenant transaction
- refactor: one spelling for the database handle, and a gate I should not have written
- fix(gdpr): nine empty columns, and an erasure that always failed
- fix(gdpr): the right-of-access export delivered an incomplete file as complete

## 1.0.0 (2026-03-20)

- Initial commit — move extensions from zveltio monorepo
