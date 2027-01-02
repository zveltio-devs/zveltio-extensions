# Changelog

## 3.1.2 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 3.1.1 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 3.1.0 (2026-12-28)

- feat: a collection can be saved as an Excel workbook (`.xlsx`): numbers add up, dates and times sort, and a phone or a tax number keeps its zeros
- needs engine 3.0.0-beta.135

## 3.0.5 (2026-12-27)

- docs: a user's guide, `README.md`

## 3.0.4 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 3.0.3 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 3.0.2 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 3.0.1 (2026-12-24)

- fix: a CSV export starts with a byte order mark, so a spreadsheet shows ă, ș and ț instead of broken letters
- fix: a name in `fields` that is no column the caller may read is refused with 400 `unknown_field`. The export was a file of empty cells

## 3.0.0 (2026-11-28)

- breaking: `GET /ext/data/export/:collection` is gone. It was a Hono route built on the engine's `ctx.internals.listRecords`, `recordsToCsv` and `audit`, so the extension could not load isolated (ADR 0062). The export is now the declared action `export` (`POST /ext/data/export/actions/export`, gated on `execute` on `data_export_templates`): same parameters (`collection`, `format`, `filter`, `fields`, `limit` 1..50000, `sort`, `order`), rows read through `host.collections.list` with `"*"` in `reads`, so the caller's grants, row policies and column permissions decide what is exported (ADR 0047). The result is `{ file }`, the one file the request's `$files.write` names (ADR 0052), in place of a streamed download
- change: CSV is written here (every cell quoted, header from the requested fields when no row matches); the `X-Export-Truncated` header is gone, a JSON export still carries `truncated`; the extension's own `data.export` audit row is gone, the engine audits every action run
- change: declares the `files` capability (stores the export file) and `"*"` in the action's `reads` (consented at install as `collections:any:read`)
- change: the Studio page is a `view/2` list of the templates: CSV, JSON and NDJSON buttons ask for collection, limit, filter and fields; a template row offers its own format
- test: the export test runs on `onEngine` against the action

## 2.1.0 (2026-11-28)

- fix: the `data.export` audit row records `filtered: true|false` in place of the filter expression, whose values may be personal data. Engines from extension-api v2 entry 12 refuse audit metadata that is not ids, numbers, booleans or enum-like tokens (ADR 0060), and refused every filtered export

## 2.0.3 (2026-11-20)

- test: `engine/export.test.ts` deletes its audit rows through the harness's `asAuditOwner`; the trail is append-only from engine migration 129 (ADR 0060). No code change; the version moves because the registry keeps a published version's archive immutable

## 2.0.2 (2026-11-16)

- build: repacked with hono 4.13.18 (security: GHSA-92p4-j3wq-jmqx, GHSA-39q9-qp46-w8xg, GHSA-h25j-2p75-qj33) and kysely 0.29.9, in lockstep with the engine; no behaviour change

## 2.0.1 (2026-11-09)

- build: repacked with hono 4.13.17 and kysely 0.29.8, in lockstep with the engine; no behaviour change

## 2.0.0 (2026-11-03)

- feat!: an export reads through the data API as the exporting user (`ctx.internals.listRecords`, paged by cursor): the caller's grants, row policies, extension alters, entity access and column permissions decide what is exported, the answer `GET /api/data` gives them. The 1.x admin-only gate and the `export` permission resource are gone; who may export a collection is who may read it
- feat!: `GET /:collection` takes the data API's own `filter` (any operator it accepts, not only equality) and `sort`/`order` (renamed from `sort_field`/`sort_order`); `fields` keeps the named columns of what the data API returned. An export longer than `limit` (default 1000, at most 50000) says so: `truncated: true` in JSON and the header `X-Export-Truncated: true`. The page drops the never-implemented XLSX option A refusal from the data API (403, 404, 400 for a bad filter) is answered as the data API answered it
- feat!: background export jobs (`POST /jobs`, `GET`/`DELETE /jobs/:id`), the export audit table, `GET /stats` and `GET /audit` are dropped: a job has no request to read as the caller. Each delivered export is recorded in the engine's audit log (`data.export`, with format, row count, fields, filter and whether it was truncated)
- feat!: saved exports are the declared collection `data_export_templates` (name, target collection, format, fields, row limit), created and owned by the engine and served by the data API; the Studio page lists them with a Download action. The 1.x tables `zvd_export_jobs`, `zvd_export_templates` and `zvd_export_audit_log` are no longer written or read, their rows are not carried over, and the tables are left in place
- chore: no SQL migrations; the legacy `database` permission label is dropped

## 1.0.13 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.12 (2026-10-23)

- fix(export): an async export through an API key carries the key's issuer to row rules (#255)

## 1.0.11 (2026-10-22)

- fix(extensions): own-tenant id lookups, fail-closed graphql field policies, inline isolation (#253)

## 1.0.10 (2026-10-18)

- fix(export,ai): stop assuming every collection has a status column (#226)

## 1.0.9 (2026-10-11)

- fix: nine update handlers bind their jsonb column with toJsonb (#208)

## 1.0.8 (2026-09-30)

- fix: type the ctx.internals call sites that had been reaching through `any` (#140)
- fix(export,pages): a hidden column is no longer a filter, sort or search key (#158)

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

## 1.0.2 (2026-08-12)

- fix(hr): an employee whose manager left vanished from the org chart
- fix(data/export): apply the column and row guards on the synchronous route too

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- chore: align all 54 extensions to v2 layout
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate data/export + data/import to declarative schemas
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- fix(security): CSV cells cannot execute; harness gets real host crypto
- fix(extensions): repack — the shipped bundles did not match their source
- ci: a bundle now has to prove it was built from the committed source
- fix(export,import): background jobs run in the tenant that asked for them
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(import,export,media): three guards that were fixed on the copy nobody runs

## 1.0.0 (2026-03-20)

- Initial commit — move extensions from zveltio monorepo
