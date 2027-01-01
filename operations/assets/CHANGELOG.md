# Changelog

## 3.4.1 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 3.4.0 (2027-01-01)

- feat: an asset's supplier is a partner from Partners and products; one that is not there is still typed, under **Other supplier**. Now needs **Partners and products**

## 3.3.1 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 3.3.0 (2026-12-28)

- feat: an asset has its classification code of the legal catalogue (HG 2139/2004), which the yearly D406 of `compliance/ro/saft` writes

## 3.2.2 (2026-12-27)

- docs: a user's guide, `README.md`

## 3.2.1 (2026-12-27)

- fix: maintenance becomes overdue oldest first; a run that stopped at its limit left the oldest waiting

## 3.2.0 (2026-12-26)

- feat: scheduled maintenance becomes overdue by itself, within the hour, once its date has passed. The status existed and nothing set it

## 3.1.0 (2026-12-25)

- feat: an asset's accounts open with the ones it has, and one may be taken off

## 3.0.2 (2026-12-25)

- feat: long inputs are typed in a text area: `createAsset.description`, `disposeAsset.reason`, `transferAsset.reason`, `revalueAsset.notes`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 3.0.1 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 3.0.0 (2026-12-25)

- feat: an asset has its own page in Studio: its depreciation schedule, maintenance, insurance, transfers and revaluations, with the actions on it. The list opens it, filters by status and category, and edits an asset's name, code, serial number, supplier and dates
- feat: depreciation runs by month or by year (`depreciation_period`, monthly unless asked otherwise). By month, it starts the month after the purchase and each period ends with its month; the monthly amounts of a year add up to the year's, to the cent
- feat: `postDepreciationUntil` posts every period that ended by a date, for all assets in use, at most 200 a run. An asset without ledger accounts stops the run and is named, unless `skip_without_accounts` leaves such assets out
- feat: `setAssetAccounts` picks an asset's ledger accounts from the chart of accounts after it was registered
- fix: a revaluation spreads the new value over the periods left, down to the residual value. Before, the schedule kept its old amounts and the asset ended above or below its residual value
- feat!: `postDepreciation` takes the `id` of the schedule's row instead of `asset_id` and `period_date`
- feat!: the four ledger accounts of an asset are written only by `createAsset` and `setAssetAccounts`

## 2.3.2 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.3.1 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.3.0 (2026-12-24)

- fix: a new asset picks its four ledger accounts from the chart of accounts instead of asking for their ids
- requires engine 3.0.0-beta.133

## 2.2.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- requires engine 3.0.0-beta.111

## 2.1.0 (2026-10-31)

- feat: disposing of an asset that has an asset account closes it in the ledger through accounting's `createEntry` and `postEntry`, in the same transaction: accumulated depreciation and the disposal loss account (the part not yet depreciated) debited, the asset account credited at cost. The entry is linked on `disposal_entry_id`. Proceeds of a sale are invoiced, not posted here. An asset without an asset account is disposed in the register only, as before
- feat: new optional fields `asset_account_id` and `disposal_loss_account_id`, plain edits, also accepted by `createAsset` and the Studio form

## 2.0.0 (2026-10-31)

- feat!: the asset register, its depreciation schedule, maintenance, insurance, revaluations and transfers are collections declared in `schema/collections/` (`assets`, `asset_*`), created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/operations/assets/*` routes are gone — every read, and plain edits (name, code, serial, accounts, warranty, next maintenance date, maintenance and insurance records), go through `/api/data/<collection>`; an asset's life is the actions `createAsset`, `postDepreciation`, `transferAsset`, `revalueAsset` and `disposeAsset` (`POST /ext/operations/assets/actions/<name>`)
- feat!: an asset's cost, life, method, value, accumulated depreciation, location, status and disposal, its schedule, revaluations and transfers are written only by these actions (`writtenBy: "actions"`)
- feat!: the `assets` permission resource is gone; who may do what is the engine's rules on these collections
- feat!: a depreciation is posted to the ledger through accounting's `createEntry` and `postEntry` in the same transaction (manifest `calls`), not by writing accounting's tables
- feat!: `/stats`, the aggregated `GET /:id`, the `in_maintenance` status and the recorded-maintenance-moves-the-next-date coupling are gone; the next maintenance date is a plain edit. An asset with a schedule cannot be deleted (its rows restrict it); dispose of it instead
- fix: posting a depreciation works (the schedule was written to `period` and read from `period_date`, so every posting answered "not found"); a period is posted once, under a precondition
- fix: the schedule rounds to cents and its last year lands exactly on the residual value; a residual value at or above the cost is refused
- fix: a posting, a revaluation, a transfer and a disposal at once cannot start from the same value or location; a disposed asset is not posted, moved or revalued
- requires engine 3.0.0-beta.94 and finance/accounting 2.1.1

## 1.0.10 (2026-10-26)

- fix(migrations): declared migration order must equal directory order (#210)
- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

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

- fix(extensions): seven migrations were written, committed, and never run
- fix(assets): a posting is not two writes, and an asset without a schedule never depreciates

## 1.0.4 (2026-08-15)

- fix(operations,finance): nine write paths that answered 500 on every call

## 1.0.3 (2026-08-15)

- fix(pos,store,assets): 'system' is not a user, and a closed column needs a closed validator

## 1.0.2 (2026-08-12)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat: alpha.67 — AI extension, canonical FK refactor, rich Studio UIs for all 54 extensions
- feat(alpha.74): add studio.pages to extension manifests for manifest-driven nav
- fix(alpha.68): remove /extensions/ prefix from studio.pages paths
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate operations/assets to declarative schema
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- ci: a bundle now has to prove it was built from the committed source
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(extensions): a user id does not fit in a uuid column
- fix(extensions): ten extensions wrote columns their tables do not have
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix: every SDUI create form now posts what its API accepts

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
