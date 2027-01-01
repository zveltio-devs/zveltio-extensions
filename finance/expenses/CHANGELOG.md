# Changelog

## 3.2.4 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 3.2.3 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 3.2.2 (2026-12-28)

- docs: Accounting can post an approved report

## 3.2.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 3.2.0 (2026-12-25)

- feat: editing a draft report opens with what is stored; claimant and notes may be emptied

## 3.1.0 (2026-12-25)

- feat: a partial day pays a share of the per diem: `addPerDiem` takes `day_percent` (1 to 100, the whole day when empty), and the report's totals count it. It replaces the `partial_day` input, which changed no amount; the entry's `partial_day` is now set from it

## 3.0.4 (2026-12-25)

- fix: a report's per diem list shows which days were partial; the form asked and nothing showed it

## 3.0.3 (2026-12-25)

- feat: long inputs are typed in a text area: `createReport.notes`, `updateDraft.notes`, `addMileage.purpose`, `reject.reason`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 3.0.2 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 3.0.1 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 3.0.0

- feat: a report opens on its own page, where expenses, trips by car and per diem are added and removed, and its reimbursements show. Studio could create a report and put nothing on it, so none could ever be submitted
- feat!: `addExpense`, `addMileage` and `addPerDiem` take the entry's own fields and replace `addEntry`; each keeps the report's totals up to date, and so does `removeEntry`
- feat: a rejected report is corrected and submitted again (`reopen`); rejected was final
- feat: a report names whom the money is paid back to (`claimant`)
- fix: an expense marked as not reimbursable was paid back; it is in `total_amount` and not in `grand_total`
- fix: an expense in another currency without an exchange rate counted one for one; it is refused, 400 `exchange_rate_required`. A report with entries keeps its currency (409 `report_has_entries`), and a per diem is in the report's
- fix: a per diem with more meals deducted than its rate lowered the total; it is refused, 400 `meals_exceed_rate`

## 2.4.1 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.4.0 (2026-11-28)

- feat: the list filter by status again: quick filters above the rows (`facets`, DR-45), one button per status
- requires engine 3.0.0-beta.133

## 2.3.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- change: the reports status filter is gone; the list shows every report
- requires engine 3.0.0-beta.111

## 2.2.0 (2026-10-31)

- feat: a report and its expenses, mileage and per diem entries are written only by this extension's actions (`writtenBy: "actions"`): the data API, sync and every other path answer 409 `written_by_actions`, so a submitted report cannot be edited, nor its entries changed under its frozen totals
- feat: `createReport`, `updateDraft` and `deleteDraft` create, edit and delete a draft report; `addEntry` and `removeEntry` add an expense, mileage or per diem entry to a draft and take one out; a report that is not a draft is refused (`report_not_draft`). Each holds the draft's row for the request, so a concurrent `submit` cannot slip in between the check and the change
- feat(studio): the new-report form posts to `createReport`

## 2.1.0 (2026-10-31)

- feat: a report's status, its dates, rejection reason, totals and reimbursed amount are written only by this extension's actions (`writtenBy: "actions"`), and reimbursements are written only by `reimburse`: the data API, sync and every other path answer 409 `written_by_actions`, so a report is submitted, approved, rejected and paid back only through `submit`, `approve`, `reject` and `reimburse`
- requires engine 3.0.0-beta.93

## 2.0.0 (2026-10-30)

- feat!: expense reports, their expenses, mileage and per diem entries and reimbursements are collections declared in `schema/collections/`, created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/finance/expenses/*` routes are gone — plain reads and edits go through `/api/data/<collection>`; the rest is the actions `recalculate`, `submit`, `approve`, `reject` and `reimburse` (`POST /ext/finance/expenses/actions/<name>`)
- feat!: who may file, see, approve or reimburse whose report is the engine's rules on these collections; `expenses:approve`, `expenses:reimburse`, the self-approval refusal and `/reports/my` are gone
- feat!: the report's owner is its `created_by`; `employee_id`, `approved_by`, the stored `amount_local` and mileage `amount`, and `/stats` are gone
- fix: totals are computed when a report is submitted and frozen with it; per diem counts net of the meals deducted; an empty report is not submitted
- fix: a reimbursement is at most the outstanding balance and moves it only if nobody moved it since it was read; a report's status goes draft, submitted, approved or rejected, reimbursed
- requires engine 3.0.0-beta.92

## 1.0.9 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.8 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.7 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.6 (2026-09-14)

- chore: fiecare extensie își declară namespace-urile de mesaje
- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.5 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.4 (2026-08-25)

- fix: decontarea, locala implicită, proprietarul proiectului, trecerea de zonă

## 1.0.3 (2026-08-12)

- fix: every SDUI create form now posts what its API accepts

## 1.0.2 (2026-08-11)

- fix(catalogue): every decision route now asks who is asking; baseline is empty

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate finance/expenses + hr/leave to declarative schemas
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): the helpers too — 78 → 51, and the parameter that caused the whole class
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(extensions): a user id does not fit in a uuid column
- fix(manifests): declare which resources are confidential
- fix(expenses): file it, approve it, pay it — one permission, no accomplice

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
