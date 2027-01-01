# Changelog

## 3.0.3 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 3.0.2 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 3.0.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 3.0.0 (2026-12-27)

- feat!: a project's client is a partner picked from the new extension Partners and products (`masterdata`), which Time tracking now requires; `client_name` and `client_tax_id` are gone from the project and from `invoiceEntries`, whose invoice is made out to that partner, with its tax code, address and payment terms
- invoicing the hours needs Invoicing 4.0.0
- there is no upgrade from 2.x: remove the extension with its data and install it again

## 2.5.2 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 2.5.1 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.5.0

- feat: a project's hours are invoiced from Studio: `invoiceEntries` without `entry_ids` takes every billable hour not yet invoiced, up to the day `until`; the client's tax code comes from the project (`client_tax_id`)
- feat: timesheets in Studio, with `recomputeTimesheet`, `submitTimesheet`, `approveTimesheet` and `rejectTimesheet`; approval refuses (409 `timesheet_out_of_date`) when hours were logged or deleted since it was submitted
- feat: running timers have their own list, each with its stop button; entries, timers and timesheets say whose they are (`employee_name`)
- feat: a project can be edited and archived in Studio
- fix: time logged with "Billable" left unticked was billable. The input is now `not_billable`, in place of `is_billable`, for `logTime` and `startTimer`
- fix: time on a project that is not billable was marked billable, and could be invoiced
- fix: a rejected timesheet could never be corrected; computed again, it is a draft
- fix: a timesheet asked for a day other than Monday covered a week of its own, over another's; it is the Monday to Sunday week that holds the day
- fix: a timer stopped after midnight was dated by UTC, not by the tenant's time zone

## 2.4.2 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.4.1 (2026-12-24)

- fix: a timer started without a description answered 422 `task_description is required` on a running engine; it starts now, and stopping it logs the time

## 2.4.0 (2026-12-24)

- fix: starting or stopping a timer and logging time pick the employee and the project from the list instead of asking for their ids
- fix: the button that logs time says "Log time"; it said "New project"
- fix: the duration column says minutes, which is what it holds; it said hours
- requires engine 3.0.0-beta.133

## 2.3.1 (2026-12-24)

- fix(i18n): messages that were still English in the other languages are translated

## 2.3.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- requires engine 3.0.0-beta.111

## 2.2.0 (2026-10-31)

- feat: billed hours become an invoice through finance/invoicing's own `createInvoice`, run by the engine (`host.actions.run`, manifest `calls`), instead of invoicing's code copied into this bundle; needs engine 3.0.0-beta.94 and invoicing 2.3.0

## 2.1.2 (2026-10-30)

- fix: bundles finance/invoicing 2.2.0 (credit notes numbered when issued)

## 2.1.1 (2026-10-30)

- fix: bundles finance/invoicing 2.1.0: an invoice created here is a draft without a number until it is sent (`sendInvoice`)

## 2.1.0 (2026-10-30)

- feat: `invoiceEntries` bills a project's billable, unbilled entries as one invoice through `finance/invoicing`'s own `createInvoice` (an optional dependency, 2.0.0 or later): a number from the invoice series, hours at the rate each entry carries, and each entry marked billed only if it still is not — two invoices for the same hours fail one of them

## 2.0.0 (2026-10-30)

- feat!: projects, time entries, timesheets and running timers are collections declared in `schema/collections/`, created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/hr/time-tracking/*` routes are gone — plain reads and edits go through `/api/data/<collection>`; the rest is the actions `logTime`, `startTimer`, `stopTimer` and `computeTimesheet` (`POST /ext/hr/time-tracking/actions/<name>`); a timesheet is submitted, approved or rejected by a PATCH its transition rule checks
- feat!: who may log, approve or reject time for whom is the engine's rules on these collections; the self-approval refusal, the manager check through `hr/employees` and "my timer" (timers take an `employee_id`) are gone
- feat!: invoicing time entries (`/entries/invoice`) is gone with the `finance/invoicing` dependency, until that extension is ported; an entry's `amount` is gone (it is `duration_minutes / 60 × hourly_rate` when billable); the unused tags, `approved_by`/`submitted_at`/`approved_at`, project totals, `/stats` are gone
- fix: a billed entry stays billed (transition rule); timer durations are computed in UTC
- requires engine 3.0.0-beta.92 and `hr/employees` 2.0.0

## 1.0.11 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.10 (2026-10-08)

- feat: first-party services move into their extension's namespace (#206)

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

- fix(forms, time-tracking): trimiterea publică și facturarea orelor

## 1.0.4 (2026-08-25)

- feat(search,time-tracking,documents): ship Studio as SDUI
- fix: three more halves that must land together

## 1.0.3 (2026-08-12)

- refactor(hr): identity and authorisation move to the module that owns them

## 1.0.2 (2026-08-11)

- fix(catalogue): every decision route now asks who is asking; baseline is empty

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat: alpha.67 — AI extension, canonical FK refactor, rich Studio UIs for all 54 extensions
- feat(alpha.74): add studio.pages to extension manifests for manifest-driven nav
- fix(alpha.68): remove /extensions/ prefix from studio.pages paths
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- ci: a bundle now has to prove it was built from the committed source
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(manifests): declare which resources are confidential
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix(time-tracking): approving your own timesheet was issuing your own invoice line

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
