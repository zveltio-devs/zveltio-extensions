# Changelog

## 3.7.1 (2027-01-01)

- chore: its tests run on the test host of the SDK

## 3.7.0 (2027-01-01)

- feat: a purchase with reverse charge at 11%, in Romania or from abroad, has ANAF's code for 11%
- feat: a product's tariff code (NC8) is in the file, in the list of products and in that of stocks; products named on supplier invoices are listed too
- feat: the file names the chart the books are kept by, from the details for returns in Accounting, and accounts are checked against it: general, IFRS, non-profit, leasing and investment, insurance brokers or private pensions
- perf: a long ledger is read about twice as fast: 50,000 entries take 6 seconds instead of 12. Needs Accounting 4.11.0 or newer

## 3.6.2 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 3.6.1 (2026-12-28)

- feat: salaries posted by **Accounting** 4.9.0 are in the declaration, and what is paid to employees is among the payments

## 3.6.0 (2026-12-28)

- feat: the file of a year's **fixed assets** (header A), from `operations/assets`, and the file of **stocks** between two days (header C), which ANAF asks for by letter, from `operations/inventory`. ANAF's validator takes both
- feat: they list what to fill in: an asset without its account or its classification code, depreciation not posted, a product without a cost

## 3.5.0 (2026-12-28)

- feat: what employees spent, posted by **Accounting** 4.8.0, has its tax codes, and what is paid back on it is among the payments

## 3.4.0 (2026-12-28)

- feat: what a till sold, posted by **Accounting** 4.7.0, has its tax codes and is in the journal of sales

## 3.3.0 (2026-12-28)

- feat: VAT booked by hand that says what it is for (**Accounting** 4.6.0) has its tax code, on its line and on the line of its base. Imports have theirs (301204, 301205)

## 3.2.0 (2026-12-28)

- feat: an amount booked by hand on a customer's or a supplier's account is in that partner's balance, when its line names the partner (**Accounting** 4.5.0). Without one it is listed, as before

## 3.1.0 (2026-12-28)

- feat: purchases whose VAT is taken back by half, or not at all, have their own tax codes (series 34 and 39, and 35), and an invoice split over several accounts has each part on its account. Needs **Accounting** 4.4.0

## 3.0.3 (2026-12-28)

- fix: the lines of an advance invoice, and of the final one that takes it off, are reported on 419 with the tax code of their rate

## 3.0.2 (2026-12-28)

- the month-end revaluation of what is owed in another currency, which **Accounting** 4.2.0 posts, stays with its customer or supplier when it is taken back; one that could not be posted is listed, and so is a day's cost of goods

## 3.0.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 3.0.0 (2026-12-27)

- feat!: the file is a whole D406, monthly or quarterly, as ANAF's validator takes it (schema 2.4.9): the firm, accounts with their balances, customers and suppliers with theirs, VAT codes, units, articles, the journal, sales and purchase invoices, payments and receipts
- feat!: it is worked out from the ledger of `finance/accounting` (4.0.0) and the documents behind its entries; the VAT code of each line follows the same rules as the VAT return
- feat: a list of what to check before filing: documents that are not in the books, drafts, partners without a tax code or a town, VAT booked by hand, invoices cancelled after the file they are in, and more
- feat!: the actions are `generate` (year, month, period), `refresh`, `download`, `recordFiling` and `remove`; `saft_exports` is written by them alone. The firm's name, CUI and address are no longer typed on each file: they come from the company details in Invoicing, and the contact from the details for returns in Accounting
- remove files made with 2.x before the update: their columns are gone
- nothing is sent to ANAF: a person signs the file, files it and records that here

## 2.1.2 (2026-12-27)

- the SAF-T file says before it is made that it is a draft, not a complete D406 that ANAF takes; the catalogue says so too

## 2.1.1 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.1.0 (2026-11-19)

- feat: the `download` action hands the caller the generated XML as a stored file of their own (ADR 0052): the request's `$files.write` names it, the result is `{ file }`; an export never generated is refused 404 `not_generated`
- feat: `generate` records the file's name (`SAFT_<cui>_<start>_<end>.xml`) on the export, in the new `file_name` field
- feat: the Studio page is a `zveltio.view/2` list; Download runs `download` instead of reading `saft_files` through a view/1 download button
- needs the `files` capability and engine 3.0.0-beta.129

## 2.0.0 (2026-11-02)

- feat!: exports are the `saft_exports` collection, declared in `schema/collections/` and created and owned by the engine; the generated XML is a row of `saft_files`, one per export; no SQL migrations
- feat!: the file is built from `finance/accounting`'s chart of accounts and posted journal entries (now a dependency, 2.1.1 or later); the extension's own hand-typed accounts and journal entries are gone
- feat!: the hand-written `/ext/compliance/ro/saft` routes are gone — read and write through `/api/data/saft_exports`; building the file is the `generate` action, which reads the ledger as the caller
- feat!: the `saft` resource and the `saft:submit` check are gone; who may generate or read an export is the engine's rules on the collections
- fix: the "Send to ANAF" button, which only ever answered 501, is gone; D406 is signed with DUK Integrator and filed in SPV
- fix: the company CUI is checked (check digit, no RO prefix)
- requires engine 3.0.0-beta.96; the XML download button needs the Studio of the next engine release

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat(alpha.68): studio/pages for all extensions + studio.pages in manifests
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate compliance/ro/saft to declarative schema (download action)
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- fix: validate :id path params as UUID (400 instead of 500)
- ci: a bundle now has to prove it was built from the committed source
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(saft): stop reporting D406 submissions, and make generation work at all
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix(catalogue): every decision route now asks who is asking; baseline is empty
- chore: fiecare extensie își declară namespace-urile de mesaje

## 1.0.0 (2026-03-20)

- Initial commit — move extensions from zveltio monorepo
