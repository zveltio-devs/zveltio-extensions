# Changelog

## 4.1.2 (2027-01-02)

- Critical-point checks sent together when an order is completed carry the same time, so the HACCP report lists them by name; they could come in the order they were written.

## 4.1.1 (2027-01-01)

- fix: the title of a sheet of labels reads well for one lot too
- fix: the checks in the HACCP report stand in the order they were made, and the lines of an invoice are given lots in their own order
- chore: leaves out texts no screen shows any more

## 4.1.0 (2027-01-01)

- feat: **From an invoice** proposes a lot for each line that is a traced product: the one that expires first and still holds enough. Where none does, the dispatch waits for a lot to be assigned

## 4.0.2 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 4.0.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 4.0.0 (2026-12-27)

- feat!: what is traced is a product, and who delivers or receives it a partner, of the new extension Partners and products (`masterdata`), which Traceability now requires. `trace_items` and `trace_suppliers` are gone: what traceability adds to a product (raw, semi-finished or finished, allergens, shelf life, storage, alert level) is in `trace_products`. `item_id` became `product_id`, and `output_item_id` `output_product_id`, on lots, recipes and the actions
- feat: a direct dispatch picks its customer, or names a one-off one
- requires Invoicing 4.0.0
- there is no upgrade from 3.x: remove the extension with its data and install it again

## 3.1.3 (2026-12-25)

- fix: a production order's page lists what its recipe asks for, beside the lots used; the ingredients were on the recipe's page alone

## 3.1.2 (2026-12-25)

- feat: long inputs are typed in a text area: `receiveLot.notes`, `releaseLot.notes`, `setLotStatus.notes`, `createProductionOrder.notes`, `cancelProduction.notes`, `initiateRecall.reason`, `resolveRecall.resolution_notes`, `confirmDispatch.notes`, `cancelDispatch.notes`, `directDispatch.notes`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 3.1.1 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 3.1.0 (2026-12-25)

- feat: recipes and their ingredients have screens, and an order made from a recipe takes the recipe's item and unit
- feat: a lot shows both ways of its trace on one screen: what it was made from, what was made from it, and the customers who received any of it (`traceLot`). It is what a recall would reach, before it is started
- feat: `stockAlerts` lists the lots that expire within a number of days (7 unless asked otherwise) and the items at or under their alert level
- feat: `cancelProduction` closes an order that will not finish; its waiting lot is closed with it. What it consumed stays consumed
- feat: dispatches are taken from an issued invoice in Studio, and a lot can be recalled from its own page
- feat: the main page, a lot and a production order are `zveltio.view/2` views (ADR 0042), so their choices are in the user's language. The barcode of a reception is read when the reception is saved, not by a button beside it

## 3.0.6 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 3.0.5 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 3.0.4 (2026-12-24)

- fix: the HACCP report writes each check as text (`Temperatură: 90 C (min 80) conform`). It wrote the stored records as JSON, with their ids
- fix: the reports show date and time in the tenant's time zone and take their `from`/`to` in it. They used UTC, so what happened in the first hours of a month fell into the month before
- fix: the receptions report lists deliveries only. A lot made by production was listed too, with no supplier

## 3.0.3 (2026-12-24)

- fix: a recall, or its simulation, names the customers a lot went to and counts them. Most customers are known by name only, and they were counted as 0 and listed without a name, with a negative quantity
- fix: a lot that production completes gets its production date and, from the item's shelf life, its best-before date. `shelf_life_days` was asked for and never used, so own products never showed among the lots about to expire

## 3.0.2 (2026-12-24)

- fix(i18n): messages that were still English in the other languages are translated

## 3.0.1 (2026-12-10)

- fix: a `report` with no rows (an empty date range, no stock) writes its header line; it used to be an empty file, because the columns were read from the rows. Each report kind has a fixed column list

## 3.0.0 (2026-11-29)

- feat!: the floor scanner PWA (`/ext/operations/traceability/app/`, `scan-app.ts`, `pwa/`) is gone, and with it the engine's inline-list need (ADR 0062 step 4): the extension runs isolated with its actions only
- feat!: `labels` returns `{ file: <id> }`, a stored PDF (ADR 0052), not base64 in the response; `report` returns `{ file: <id> }`, a stored CSV of the report rows, not a JSON `rows` list. Both need the request's `$files.write` grant, which the views hand; the manifest asks the `files` permission
- feat: the scanner is a view, `/admin/traceability/scan` (`traceability.scanner`, tabs of action forms: look up, consume, confirm dispatch, direct dispatch); a front end with a camera package draws it instead, others draw the forms
- feat: reports at `/admin/traceability/reports` and lot labels at `/admin/traceability/labels` (a row action per lot); the old `/app` links of the Traceability page and lot detail point there
- feat: reports at `/admin/traceability/reports` (one button with a date range, one without, for the reports that need none; a UTF-8 BOM so a spreadsheet reads the diacritics) and lot labels at `/admin/traceability/labels` (one lot per row, or the selected lots in one PDF) and `/admin/traceability/labels/:id` (the label of one lot); the old `/app` links of the Traceability page and lot detail point there
## 2.0.2 (2026-11-16)

- build: repacked with hono 4.13.18 (security: GHSA-92p4-j3wq-jmqx, GHSA-39q9-qp46-w8xg, GHSA-h25j-2p75-qj33) and kysely 0.29.9, in lockstep with the engine; no behaviour change

## 2.0.1 (2026-11-09)

- build: repacked with hono 4.13.17 and kysely 0.29.8, in lockstep with the engine; no behaviour change

## 2.0.0 (2026-11-02)

- feat!: the register is 13 collections declared in `schema/collections/` and created and owned by the engine (`trace_suppliers`, `trace_items`, `trace_locations`, `trace_recipes`, `trace_recipe_items` as plain edits; `trace_lots`, `trace_lot_decisions`, `trace_production_orders`, `trace_haccp_checks`, `trace_lot_consumptions`, `trace_movements`, `trace_recalls`, `trace_dispatches` written only by the actions); no SQL migrations
- feat!: the 55 hand-written `/ext/operations/traceability` routes are gone — plain records go through `/api/data/<collection>`, the rest through 23 actions (`receiveLot`, `releaseLot`, `setLotStatus`, `createProductionOrder`, `startProduction`, `consumeLot`, `recordHaccp`, `completeProduction`, `simulateRecall`, `traceUpstream`, `initiateRecall`, `resolveRecall`, `confirmDispatch`, `assignDispatchLot`, `cancelDispatch`, `directDispatch`, `importInvoice`, `labels`, `scanLot`, `parseGs1`, `report`, `expiringLots`, `lowStock`)
- feat!: the tenant-admin write gate is gone; who may do what is the engine's rules on these collections, so members get the engine's default access to them (read, create, update, execute) unless the operator narrows it
- feat!: releasing a lot from quarantine and changing its status are rows of `trace_lot_decisions` (ADR 0015), gated on that collection's `execute`, so the operator can give quality release to its own role; `released_by`/`released_at` on the lot are gone, the decision row's `created_by`/`created_at` say who and when
- feat!: a HACCP reading is a row of `trace_haccp_checks`, stamped with who recorded it, not an entry of a JSON array on the order with a client-supplied `checked_by`
- feat!: who received, consumed, dispatched, initiated or resolved is the engine's `created_by` and revision history; the `received_by`, `scanned_by`, `performed_by`, `operator_id`, `initiated_by`, `resolved_by` and `confirmed_by` columns are gone, and `performed_at`/`scanned_at`/`initiated_at` are `created_at`
- feat!: an invoice no longer creates dispatches by itself (the `record.created` listener on `zvd_invoices` is gone): `importInvoice` creates one pending dispatch per invoice line whose `metadata.lot_id` names an available lot, once per line; depends on `finance/invoicing` 2.3.0
- feat!: a consumption needs an order in progress, from the scanner too (the scanner route did not check), and an order cannot consume its own output lot
- feat!: labels and the register exports are actions returning JSON (`labels`: base64 PDF; `report`: rows); the scanner's `app/tools.html` turns them into the PDF and the CSV, and Studio opens it; the QR image routes are gone (the QR is on the label)
- feat!: Studio drops the recall simulation before initiating (its preview call sends no body) and the upstream tree and QR panels on the lot page (panels load with GET); `simulateRecall` and `traceUpstream` remain actions
- fix: a recall simulation counted an order once per consumption of the same lot
- fix: `setLotStatus` no longer puts a lot back in stock or recalls it: available only by `releaseLot` from quarantine, recalled only by `initiateRecall` (which reaches what was made from it); a recalled lot goes back through quarantine
- fix: completing an order whose output lot left quarantine is refused, instead of recording the actual quantity in a movement the lot never took
- fix: a recall recalls its lot before tracing what was made from it, so a consumption cannot slip between the two
- fix: the upstream trace lists a lot consumed twice with its ancestry each time, instead of marking the repeat circular
- fix: a HACCP reading outside its limits is recorded not ok, whatever was ticked; its time defaults to the server's; readings need an order in progress
- fix: a quantity that rounds to zero at three decimals is refused
- fix: the scanner shows the engine's refusal (`detail`), looks a lot up once per scan, sends one confirmation per tap, and stops a dispatch when it cannot tell whether one is pending (a direct dispatch would have taken the same stock twice)
- `importInvoice` accepts issued invoices only (not drafts, cancelled invoices, proformas or delivery notes); it is called through the API or a flow, Studio has no button for it
- fix: the `trace_lots.document_ids` and `parent_lot_ids` columns, written by nothing, are gone
- 1.x rows (`trace_*` tables) are not carried over
- requires engine 3.0.0-beta.96

## 1.5.7 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.5.6 (2026-10-25)

- fix(traceability): gate writes through isTenantAdmin; the authorization gate accepts it (#258)

## 1.5.5 (2026-10-25)

- fix: type the ctx.internals call sites that had been reaching through `any` (#140)
- fix(dashboard,traceability): gate on the engine object admin, not invented names (#257)

## 1.5.4 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.5.3 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.5.2 (2026-09-14)

- fix(traceability): refuse what the font cannot draw, instead of printing blanks (#124)

## 1.5.1 (2026-09-14)

- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.5.0 (2026-09-14)

- fix(traceability): the labels can now spell the names they carry (#122)

## 1.4.0 (2026-09-14)

- fix(operations/traceability): the GS1 label parser mis-read every label
- fix(operations/traceability): validate report dates, and one transaction
- fix(traceability): labels never printed anywhere except the machine that packed them (#119)

## 1.3.0 (2026-09-06)

- chore: fiecare extensie își declară namespace-urile de mesaje
- fix(operations/traceability): three copies of a read-then-write over-drew lots

## 1.2.2 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.2.1 (2026-08-25)

- fix(traceability): lanțul de urmărire nu se mai poate rupe la mijloc

## 1.2.0 (2026-08-21)

- feat(traceability): host floor scanner PWA at /app

## 1.1.2 (2026-08-21)

- feat(sdui): lot QR tab + forms drag-reorder i18n

## 1.1.1 (2026-08-21)

- feat(traceability): recall preview + report date ranges

## 1.1.0 (2026-08-21)

- feat(sdui): pages + traceability master data (nested routes)
- feat(sdui): Traceability fidelity — detail, GS1, reports

## 1.0.2 (2026-08-11)

- fix(extensions): a user id does not fit in a uuid column
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix(extensions): user ids in uuid columns, and two things a used database hid
- feat(checklists): configurable scoring, and the tick that never worked
- fix(mail,traceability): `::jsonb` on a string parameter is a no-op

## 1.0.1 (2026-08-06)

- fix: bundle extension engine to self-contained JS before registry upload
- feat: add studio.pages to manifests + remove invalid peerDeps
- feat: alpha.67 — AI extension, canonical FK refactor, rich Studio UIs for all 54 extensions
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- test: per-extension contract suite (53 exts) + fix 12 fresh-install bugs it caught
- fix(security): CSV cells cannot execute; harness gets real host crypto
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): the helpers too — 78 → 51, and the parameter that caused the whole class
- refactor: one spelling for the database handle, and a gate I should not have written
- fix(ai,mail,traceability): tenant isolation, a guard that covered everything, and two raw-SQL paths
- chore: bump every extension changed this round so the fixes can reach an install

## 1.0.0 (2026-05-07)

- fixings
