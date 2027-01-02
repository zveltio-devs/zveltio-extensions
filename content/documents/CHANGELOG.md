# Changelog

## 3.0.8 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 3.0.7 (2027-01-01)

- chore: a text nobody showed is gone

## 3.0.6 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 3.0.5 (2026-12-27)

- docs: a user's guide, `README.md`

## 3.0.4 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 3.0.3 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 3.0.2 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 3.0.1 (2026-12-24)

- fix: a document generated in Studio is saved as `document.pdf`. It had no extension, so the computer did not know how to open it

## 3.0.0 (2026-12-15)

- feat!: `POST /ext/content/documents/generate/:templateId` is gone with every route: the extension loads as a worker and declares the action `generate` (`template_id`, `variables_data`, `source_collection`, `source_record_id`, `output_format`, `expires_hours`). It renders through the engine's `host.pdf.render` (ADR 0062 step 5), stores the PDF as a file of the caller's own and answers `{ document, file }`; `output_format: "html"` answers `{ document, html }` with no file. The `X-Document-Id` / `X-Document-Number` headers are gone: both are in `document`
- feat!: numbering goes through `host.collections` (the same `expect` lock); exhausting the five retries answers 409 `numbering_busy`. A refused write or a failed PDF still keeps no document and takes no number: the action is one transaction
- feat: Studio is `zveltio.view/2`: the list has a Generate button (pick a template, the PDF is saved as a file), and a Signatures page where a signer creates a `document_signatures` row. The 1.x/2.x one-click Sign and Revoke row buttons were data-API calls a view/2 button cannot make; revoking is the row's edit form (`status`)
- fix: the PDF title option (`title`) was passed to the renderer, which does not take it; the renderer's page defaults are used
- chore: requires `content/document-templates` 3.0.0 and engine 3.0.0-beta.147; permissions `documents`, `data:write`, `files`
- known gap: the Studio button cannot enter `variables_data` (view/2 draws no input for an optional object), so documents made from the list get only `_document_number` and `_generated_at`; pass variables through the API

## 2.0.3 (2026-12-08)

- fix: concurrent issues of one template no longer answer 409. The sequence update now expects the number it read (`host.collections` `expect`: the engine locks the row and compares), so a second issue waits for the first one's commit, reads again and takes the next number

## 2.0.2 (2026-11-16)

- build: repacked with hono 4.13.18 (security: GHSA-92p4-j3wq-jmqx, GHSA-39q9-qp46-w8xg, GHSA-h25j-2p75-qj33) and kysely 0.29.9, in lockstep with the engine; no behaviour change

## 2.0.1 (2026-11-09)

- build: repacked with hono 4.13.17 and kysely 0.29.8, in lockstep with the engine; no behaviour change

## 2.0.0 (2026-11-04)

- feat!: generated documents, numbering sequences and signatures are the declared collections `generated_documents`, `document_number_sequences` and `document_signatures`, created and owned by the engine and served by the data API; no SQL migrations. The 1.x tables `zv_generated_docs`, `zv_document_sign_requests`, `zv_document_access_log` and `zv_document_number_sequences` are no longer read or written and their rows are not carried over
- feat!: `POST /generate/:templateId` reads the template (`content/document-templates` 2.0.0, now a required `minVersion`), takes the next number and records the document through the data API as the caller, in one transaction: a refused write or a failed PDF (502) keeps no document and takes no number. Who may generate is who may read `document_templates`, read and write `document_number_sequences`, and create in `generated_documents`
- feat!: signing and sharing by public token are gone (owner decision 2026-11-03, B3): `POST /sign/:token`, `GET /share/:token`, sign requests and the access log are dropped, and the extension has no public routes. A logged-in user signs by creating a row of `document_signatures` (`document_id`), and the engine records who signed (ADR 0015); who may sign is who may create in it
- feat!: no authorization in the extension: the admin checks and the "author or reader of the source collection" filter are gone. `generated_documents` has no default grants, because a document holds the variables it was made from; the operator grants `read` to the roles that should see them, or adds a row rule such as `created_by eq user_id`
- feat!: dropped: `GET /templates`, `/generated`, `/generated/:id`, `DELETE /generated/:id` (revoke is `PATCH /api/data/generated_documents/:id` with `status: "revoked"`), `/sequences` and `/stats`; the data API serves the collections. The template `category` as a number prefix is gone (the sequence's `prefix`, default `DOC`), as is `_generated_by` among the variables (the row's `created_by` records it)
- chore: the legacy `database` permission label is dropped

## 1.0.9 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.8 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.7 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.6 (2026-09-14)

- refactor(documents): the template renderer moves to its only caller (#127)

## 1.0.5 (2026-09-14)

- Merge pull request #79 from zveltio-devs/feat/ext-i18n-on-wire
- fix(pdf-viewer): două prop-uri inventate, și descrierea corectată
- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.4 (2026-09-03)

- chore: fiecare extensie își declară namespace-urile de mesaje
- fix(jsonb): 45 de scrieri pe coloane jsonb stocau text JSON, nu valoarea

## 1.0.3 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.2 (2026-08-25)

- feat(search,time-tracking,documents): ship Studio as SDUI
- fix(documents): semnătura și numărul de document

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat(alpha.74): add studio.pages to extension manifests for manifest-driven nav
- fix(alpha.68): remove /extensions/ prefix from studio.pages paths
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- feat(security): declare publicRoutes + fix broken public-route guards
- fix(tests): repair 2 pre-existing contract failures (cross-ext dep + postgis migrations)
- feat(manifests): declare the capabilities each extension actually uses
- ci: a bundle now has to prove it was built from the committed source
- fix(documents): reading a generated document needs a reason
- fix(extensions): a dashboard that counted other people's staff, and a share link nobody could open
- fix(extensions): the helpers too — 78 → 51, and the parameter that caused the whole class
- refactor: one spelling for the database handle, and a gate I should not have written
- fix(extensions): adopt the engine's table, bound the embedding call, cap query width
- test(review): every extension pressed on a virgin database; nothing unverified left

## 1.0.0 (2026-03-20)

- Initial commit — move extensions from zveltio monorepo
