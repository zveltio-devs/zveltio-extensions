# Changelog

## 3.0.6 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 3.0.5 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 3.0.4 (2026-12-27)

- docs: a user's guide, `README.md`

## 3.0.3 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 3.0.2 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 3.0.1 (2026-12-24)

- fix: the Studio page was headed "undefined}": its title message was the text `{{title}}` in all nine languages, which the message compiler reads as a parameter nobody passes. It is now "Document templates", translated
- chore: the unused message `bodyHint`, with the same fault, is gone

## 3.0.0 (2026-12-15)

- feat!: `POST /ext/content/document-templates/:id/generate` is gone with every route: the extension loads as a worker and declares the action `generate` (`{ id, variables? }`), which renders through the engine's `host.pdf.render` (ADR 0062 step 5) instead of `ctx.internals.generatePDFAsync`. It stores the PDF as a file of the caller's own and answers `{ file }`; the Studio list offers it as a row action. A client that took the PDF as the response body takes the stored file instead
- fix: a template's `pdf_options` reached the renderer whole, and any key it did not know (1.x kept `title`, `format`...) was passed on. Only `pageSize` (1.x `page_size` still read), `orientation` and `margin` are passed now
- fix: an inactive or missing template answers the action's 400 `template_inactive` / 404 `template_not_found`; a failed PDF rolls the request back, render row included
- chore: permissions `documents`, `data:write`, `files`; requires engine 3.0.0-beta.147
- known gap: the Studio button cannot enter `variables` (view/2 draws no input for an optional object), so it renders the template with none; pass them through the API

## 2.1.1 (2026-11-16)

- build: repacked with hono 4.13.18 (security: GHSA-92p4-j3wq-jmqx, GHSA-39q9-qp46-w8xg, GHSA-h25j-2p75-qj33) and kysely 0.29.9, in lockstep with the engine; no behaviour change

## 2.1.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- requires engine 3.0.0-beta.111

## 2.0.1 (2026-11-09)

- build: repacked with hono 4.13.17 and kysely 0.29.8, in lockstep with the engine; no behaviour change

## 2.0.0 (2026-11-04)

- feat!: templates and the render log are the declared collections `document_templates` and `document_renders`, created and owned by the engine and served by the data API; no SQL migrations. The 1.x tables `zv_document_templates`, `zv_document_renders`, `zv_document_template_versions`, `zv_document_template_access` and `zv_document_render_jobs` are no longer read or written and their rows are not carried over
- feat!: no authorization in the extension: the admin-only gate on every route is gone. Who may manage templates is who may write `document_templates`; who may generate is who may read the template and create in `document_renders`
- feat!: the one route left is `POST /:id/generate`, which reads the template and logs the render through the data API as the caller, then answers the PDF; a failed PDF answers 502 and keeps no render row. The hand-written CRUD, `/stats` and `/:id/generations` are dropped (the data API serves both collections)
- feat!: template history is the engine's record revisions (`/api/revisions`, with revert); the hand-made `/versions` snapshots and restore are dropped. Batch jobs (`/batch-jobs`), which were stored and never processed, are dropped, as are the never-applied `template_type`, `output_format`, `usage_count` and `last_used_at`
- fix: variables are HTML-escaped when filled in; 1.x inserted them raw, so a caller's value could add markup (an `<img src>` the PDF renderer fetches) to the document
- fix: the Studio form posts `html_body` (1.x posted `body` and `format`, which the route rejected)
- chore: the legacy `database` permission label is dropped

## 1.0.8 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.7 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.6 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.5 (2026-09-14)

- Merge pull request #79 from zveltio-devs/feat/ext-i18n-on-wire
- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.4 (2026-09-03)

- chore: fiecare extensie își declară namespace-urile de mesaje
- fix(jsonb): 45 de scrieri pe coloane jsonb stocau text JSON, nu valoarea

## 1.0.3 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.2 (2026-08-25)

- chore(extensions): repack eleven bundles so they record their sources
- fix(document-templates): contorul de folosire și instantaneul dinainte de restaurare

## 1.0.1 (2026-08-14)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat(alpha.68): studio/pages for all extensions + studio.pages in manifests
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate content/document-templates + content/drafts to schemas
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- feat(manifests): declare the capabilities each extension actually uses
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): 131 queries moved onto the request's tenant transaction
- refactor: one spelling for the database handle, and a gate I should not have written
- fix(extensions): ten extensions wrote columns their tables do not have
- fix(templates, invoicing): two extensions whose primary write never worked

## 1.0.0 (2026-03-20)

- Initial commit — move extensions from zveltio monorepo
