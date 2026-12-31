# Changelog

## 3.0.3 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 3.0.2 (2026-12-27)

- docs: a user's guide, `README.md`

## 3.0.1 (2026-11-20)

- docs: `SETUP.md` says a tenant administrator mints the SCIM key in Studio (ADR 0046). No code change; the version moves because the registry keeps a published version's archive immutable and 3.0.0 is stored without this text

## 3.0.0 (2026-11-12)

- feat!: the directory is the engine's (ADR 0039 decision 9). SCIM maps the protocol onto `host.identity`'s `provision`, `update`, `setActive`, `remove`, `list` and `get`; the extension no longer holds `auth:users` and calls no directory internal (`provisionUser`, `listTenantUsers`, `updateUserProfile`, `setUserActive`, `liftOwnBan`, `addTenantMember`, `removeTenantMember`, `setTenantMembershipEnd`, `revokeUserSessions`, `deleteUser`), uses no `ctx.internals` and writes no SQL. Needs engine 3.0.0-beta.114
- feat!: **upgrade step — the bearer token is an engine API key (ADR 0045).** A tenant administrator issues an API key holding `$ext:auth/scim` (read, create, update, delete) — Studio → API keys — and pastes it into the identity provider as its Secret Token. The engine checks the key (tenant, expiry, revocation, its issuer still allowed in) and the directory answers only a key whose issuer administers the tenant (a member's key: `403 admin_required`); revoking the key or demoting its issuer stops provisioning at once. `zvscim_` tokens answer 401: the collection `scim_tokens`, `POST /tokens` and the Studio page that minted them are gone, and a token cannot become a key (only its hash was kept). Every `/v2/*` route is a `caller` route listed in `apiKeyRoutes`; nobody and an unknown or another tenant's key get the engine's 401 (`EXT_AUTH_REQUIRED` / `Unauthorized`), not a SCIM error; a refusal by the directory is still a SCIM error. `ServiceProviderConfig` asks the directory too, so an IdP's "Test Connection" fails for a key that cannot provision
- feat!: a provider reaches only the accounts it provisioned, in its tenant. A member an administrator invited, another tenant's or another provider's account answers 404 and is not listed (the `userName eq` probe included); 2.x read, renamed, suspended and removed every member of its tenant. Accounts 2.x provisioned are carried over by the engine (migration 120, from `scim_users`), with the SCIM `id` the IdP holds
- feat!: **upgrade step — every identity provider must be reconfigured:** every route is declared in the manifest (ADR 0039) and SCIM moves from `/scim/v2` to `/ext/auth/scim/v2`, with no alias at the old address: change the provider's Tenant URL and its Secret Token (above)
- feat!: `externalId` is no longer stored or returned (RFC 7643 makes it optional; Entra ID and Okta match on `userName`). The collection `scim_users` is gone with it; 2.x's `scim_tokens` and `scim_users` tables are left in place, unread. `data:system`, `data:write` and `secrets` are no longer requested: `identity:provision` is the only capability
- feat: the engine audits each act (`identity.provisioned`, `identity.updated`, `identity.active_set`, `identity.removed`) with `ext:auth/scim` as the actor and the API key as `caller`; a deleted account's `user.deleted` names `ext:auth/scim`
- feat: a provisioning refused after a write rolls the whole request back (a profile changed while the deactivation sent with it was refused); refused before any write, it answers the SCIM error as before. A refusal the engine names (`not_in_force`, `user_not_owned`, `role_not_allowed`, `admin_required`) answers 403
- test: the suite runs the packed bundle on the engine's own `/ext/*` chain (`onEngine`) with an API key a tenant administrator issued, and proves a member the provider did not provision is out of its reach, and that nobody, a forged key, another tenant's key, a key without the scope, a member and a member's key are refused

## 2.0.2 (2026-11-09)

- build: repacked with hono 4.13.17 and kysely 0.29.8, in lockstep with the engine; no behaviour change

## 2.0.1 (2026-11-05)

- feat: the `extension.as_system` audit row for a SCIM request names the bearer token that called (`metadata.claimed_actor = scim:<token id>`, the same name `user.deleted` carries), not only "system". Needs engine 3.0.0-beta.102

## 2.0.0 (2026-11-05)

- feat!: bearer tokens are the collection `scim_tokens` and provisioning state is the collection `scim_users`, declared in `schema/collections/` and created and owned by the engine; no SQL migrations. **Upgrade step:** 2.0.0 does not read `zv_scim_tokens` or `zv_scim_users` (an extension reaches only its declared collections), so the rows are not carried over. Mint a new token in Studio (SCIM Provisioning) and paste it into the identity provider. Sign-in blocks stay the engine's (`ban_source`), so a single-tenant provider's `active: true` still lifts its own; until the provider resends `active: false`, `GET /Users` reports a person it had deactivated as active. On a multi-tenant instance a membership the provider ended under 1.x stays ended, but 2.0.0 no longer knows the end was the provider's: its `active: true` answers 403 until a tenant administrator reopens the membership, and the end date the business had set before the suspension is not restored. The 1.x tables are left in place
- feat!: `GET /tokens` and `DELETE /tokens/:id` are dropped; the data API serves `scim_tokens`, so who may list and revoke tokens is the engine's rules. `POST /tokens` still mints (the raw token exists only there) and writes the row through the data API as the caller: no default grants, so tenant administrators mint, other roles only when granted. 1.x gated all three on `admin`
- feat!: the token is looked up in the request's tenant, as the system (`data:system`, audited per request); SCIM's writes to `scim_users` run as the system inside that tenant. A multi-tenant provider reaches SCIM at its tenant's hostname (or with `x-tenant-slug`). `tenant:enter` and `database` are no longer requested
- chore: the token gate no longer swallows a failed `last_used_at` write
- test: the suite runs every SCIM request in its tenant's transaction, one identity provider per tenant, and proves a tenant's token is refused (401) at another tenant

## 1.1.1 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.1.0 (2026-10-07)

- fix(scim): provisioning goes through the engine's identity helpers (1.1.0) (#188)

## 1.0.16 (2026-10-01)

- fix(scim): use the engine's ban provenance; drop the marker table and the trigger on "user" (#171)

## 1.0.15 (2026-10-01)

- fix(scim): an IdP lifts only the ban SCIM placed, and DELETE keeps sessions other tenants still cover (#170)

## 1.0.14 (2026-10-01)

- fix(scim): an IdP's active:false deactivates the person in that tenant only (#169)

## 1.0.13 (2026-10-01)

- fix(scim): an IdP can no longer claim an existing account by POSTing its email (#168)

## 1.0.12 (2026-10-01)

- fix(scim,dashboard): a lapsed tenant's IdP can read and deprovision, not modify; default tenant counts its own members (#167)

## 1.0.11 (2026-10-01)

- fix(scim,dashboard): a lapsed tenant membership is no longer reported as current (#166)

## 1.0.10 (2026-09-27)

- fix: type the ctx.internals call sites that had been reaching through `any` (#140)
- fix(scim,gdpr): deprovisioning, deactivation and erasure go through the engine's user helpers (#143)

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

- fix(scim): dezactivarea nu mai poate raporta succes cu utilizatorul conectat

## 1.0.4 (2026-08-25)

- fix: three more halves that must land together

## 1.0.3 (2026-08-20)

- fix(auth/scim): add PUT /Users/:id, and run the decision-routes gate

## 1.0.2 (2026-08-15)

- fix(scim): ask whether the instance is single-tenant, not which tenant the token holds
- docs(scim): the two things that make it look broken when it is not
- fix(scim): the read paths used the shortcut this module documents as forbidden

## 1.0.1 (2026-08-06)

- feat(sdui): Studio pages for auth/scim and integrations/migrators
- refactor(extensions): delegate crypto to the host keyring
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): one isolation predicate, a real HMAC, and a SCIM token that belongs to a tenant
- refactor: one spelling for the database handle, and a gate I should not have written
- fix(media,manifests): media used the mail extension's search label
- chore: bump every extension changed this round so the fixes can reach an install

## 1.0.0 (2026-07-19)

- feat(auth/scim): SCIM 2.0 user provisioning (Azure AD / Entra, Okta)
