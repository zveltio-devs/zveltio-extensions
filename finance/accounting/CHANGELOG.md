# Changelog

## 4.11.1 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 4.11.0 (2027-01-01)

- feat: **Reverse charge at 11%** on a purchase, on one of its parts and on what is remembered for a supplier: the VAT owed is worked out at 11%, and it is in row 12.2 of the D300. Until now every reverse charge was at 21%
- feat: **Chart of accounts** in the details for returns says which chart the books are kept by, for the D406: the general one when left empty, or IFRS, non-profit, leasing and investment, insurance brokers, private pensions

## 4.10.3 (2027-01-01)

- test: the checks pass in 2027 too; they took today for a day of 2026. Nothing changes in use

## 4.10.2 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 4.10.1 (2026-12-29)

- test: the check of the entries for goods passes in the first ten minutes after midnight UTC too. Nothing changes in use

## 4.10.0 (2026-12-28)

- feat: the exchange rates of the National Bank of Romania come by themselves, for the currencies chosen with **Take rates from the BNR**, from the start of the year or another day. A rate typed for a day stays as it is. It is off until chosen. The administrator approves the new address `curs.bnr.ro` at update

## 4.9.1 (2026-12-28)

- fix: a document deleted after it was posted keeps no entry: within a day what it posted is taken back with a reversal, its payments too, and a credit note that corrected it stands by itself. Where the other extension was removed, the books stay as they are

## 4.9.0 (2026-12-28)

- feat: the salaries of a month post by themselves when **Payroll** approves them, as one entry of totals: 641 = 421, 6458 and 4382 = 423, 6422 = 5328, what is withheld from both, and what the employer owes; then 421 and 423 = 5121 when they are marked as paid. Choose it with **Post documents from a day on**; it is off until then

## 4.8.0 (2026-12-28)

- feat: an expense report posts by itself when it is approved, and so does what is paid back on it: 625, 623, 6022, 604 or 628 and 4426 = 4281, then 4281 = 5121 or 5311. VAT is taken back from receipts in lei at 21% or 11%, half of it for fuel, and D300 holds it. What the firm paid itself waits on 473. Choose it with **Post documents from a day on**; it is off until then

## 4.7.0 (2026-12-28)

- feat: a till of **Point of Sale** posts by itself when its session is closed: 5311, 5125 or 5121 = 707/704 + 4427, by VAT rate, with the loyalty points used taken off the price. D300 holds it. Choose it with **Post documents from a day on**; it is off until then. A sale without VAT, or at a rate the return has no row for, is under **To check**

## 4.6.0 (2026-12-28)

- feat: VAT booked by hand says what it is for: sold, bought or imported, and its rate. The line of 4426 or 4427 takes `vat_kind`, and `vat_base` where the rate does not make it. D300 holds it in its row (9, 10, 11, 24 or 25), so a customs declaration, a day at the till or an expense no longer needs a change by hand in the return. A reversal takes it back on its own day

## 4.5.0 (2026-12-28)

- feat: a line of an entry names its partner, by tax code, name or id, for what is booked by hand on a customer's or a supplier's account, opening balances included. A template's lines too, and a reversal keeps it. Needs **Partners and products**

## 4.4.0 (2026-12-28)

- feat: a supplier's invoice says how much of its VAT is taken back: all, half (cars, Cod fiscal art. 298) or none, also for the supplier's next invoices. What is not goes to 635, or into the cost of an asset or stock. D300 has the whole VAT in its row, and row 31 only what is taken back
- feat: **Split by its lines** gives each line of a supplier's invoice an account and a VAT rule of its own, and a line can be divided by amount. An invoice sent back to be corrected is whole again
- feat: an invoice that is mostly for assets (class 2) is owed on 404
- **Choose the account** posts the invoice again through the posting job, a moment later. It needs posting to be on
- where posting was started before this version, use **Post documents from a day on** once more, with the same day: it adds the new purposes 404 and 635

## 4.3.0 (2026-12-28)

- feat: a line of an invoice marked as an advance (**Invoicing** 4.1.0) is posted to advances from customers (419) and its VAT is collected at once; the final invoice takes it out of 419 and books the whole income. Money recorded on a proforma itself is still posted to 419 without VAT: invoice it as an advance instead

## 4.2.0 (2026-12-28)

- feat: once a month is over, what customers and suppliers owe in another currency, and the money in bank and cash in another currency, are revalued at the rate of its last day (OMFP 1802/2014): the difference is income (7651) or expense (6651) of that month, and a payment settles against the last value. It was all shown at the payment. The rate of each month's last day is needed in **Exchange rates**; without it the document waits under **Not posted**
- fix: the reversal of an entry in another currency left out the amount in that currency

## 4.1.0 (2026-12-28)

- feat: the cost of the goods that leave the stock of **Inventory** (5.1.0) is posted, 607 = 371: one entry for each day, once the day is over, less what customers returned and what a count found over. Asked for with **Post documents from a day on**, and off until then: a firm that books its goods straight to 607 leaves it off. A day with a product nobody costed waits under **Not posted**, with the product's name
- fix: with **Invoicing** or **Purchases** missing, no document was posted at all: the job ended on the collection it did not find
- the accounts **Goods in stock** (371) and **Cost of goods sold** (607) can be changed like the others, in **Accounts for documents**

## 4.0.2 (2026-12-27)

- requires engine 3.0.0-beta.154. On an engine before it, with Valkey, a list inside an action or a job could miss a record the same run had just written: an adjustment of the VAT return was left out of the return, and the job that posts documents could post one twice or fail

## 4.0.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 4.0.0 (2026-12-27)

- feat!: the VAT return (D300) is a return, not a draft of account balances. `generateD300` takes the year, the last month of the period and the VAT period, and works out every row of the form in use since January 2026 (OPANAF 174/2026) from the invoices, credit notes, supplier invoices, receipts and payments
- feat: the file is the XML of ANAF's schema v12, checked with ANAF's own validator (J12.0.1); a person files it in SPV. Nothing is sent from here
- feat: the return lists the documents behind each row, compares itself with accounts 4426 and 4427, and says what to check before filing
- feat: a row can be changed by hand with a reason; refund, balances, pro-rata and the questions of the form are options of the return
- feat: a return recorded as filed stays as it was. An invoice recorded, changed or cancelled after that goes into the next return's rows for corrections
- feat!: `tax_reports` is written by the actions only; the declarant and the CAEN code are kept in "Details for returns"
- not done: D301, D390 and D394, group returns, and the returns of periods before 2026

## 3.4.0 (2026-12-27)

- feat: invoices post themselves. From the day given in "Documents, Start and stop", every five minutes the engine posts what `finance/invoicing` issued, its credit notes and receipts, and what `finance/purchases` approved and its payments. A document that changed, was cancelled or lost a payment has its entry taken back and posted again
- feat: VAT follows the firm (registered, not registered, on collection), the supplier (on collection) and reverse charge; an amount in another currency is posted at its day's rate, with the exchange difference apart
- feat: starting adds the accounts the entries need where the chart lacks them; each can be changed in "Accounts for documents"
- feat: a supplier's invoice goes to the account chosen for that supplier, else to 628 and to the "To check" list; "Choose the account" moves it and remembers the choice
- a document that cannot be posted is listed with the reason and tried again by itself
- not done: cost of goods sold and stock, fixed assets, VAT that is only partly deductible, VAT on advances, month-end revaluation of balances in other currencies, and the declarations

## 3.3.1 (2026-12-27)

- the D300 draft says before it is made that it is a draft for the accountant, not the return ANAF takes

## 3.3.0 (2026-12-26)

- feat: a recurring entry runs by itself when its template says so (`automatic`: `by_hand`, the default, `draft` or `post`). Every hour the engine makes the entries due by today, one per missed period, and posts them for `post`; `automateRecurring` changes the choice
- feat: a template the scheduled run could not book says why (`last_error`), a closed fiscal year for one, and is tried again the next hour
- requires engine 3.0.0-beta.147 and the `data:system` capability, for the scheduled job

## 3.2.0 (2026-12-26)

- feat: a line of a recurring entry names its cost centre, and every entry made from the template carries it, so a cost centre's profit and loss counts rent and other repeated costs

## 3.1.0 (2026-12-26)

- feat: an entry line in another currency that names no rate takes the newest exchange rate recorded on or before the entry's date, and works out its amount in that currency
- fix: such a line was stored with a rate of 1; with no rate recorded for its currency it is now refused

## 3.0.0 (2026-12-25)

- feat: a Reports tab draws the trial balance, the profit and loss, the balance sheet, and budget beside actual
- feat!: `trialBalance`, `profitAndLoss`, `balanceSheet` and `budgetVsActual` answer `{ rows, totals }` (they answered `{ data }`); the trial balance answers its column totals, a budget line its difference
- fix: a balance sheet lists assets, then liabilities, then equity, each account on its normal side; the accounts of liabilities and equity came out negative

## 2.4.0 (2026-12-25)

- feat: editing a draft entry opens with its date, description and reference; the reference may be emptied

## 2.3.5 (2026-12-25)

- feat: long inputs are typed in a text area: `createEntry.description`, `updateDraft.description`, `createRecurring.description`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 2.3.4 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 2.3.3 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.3.2 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.3.1 (2026-12-24)

- chore: `createRecurring` lists `cost_centers` in its `reads`: the helper it shares with `createEntry` can look one up. A recurring line carries no cost centre, so nothing changes for the caller

## 2.3.0 (2026-12-24)

- feat: a journal entry with its lines is written in Studio (New entry), and a draft's date, description and reference are edited there; the entries tab shows the lines of the chosen entry
- feat: recurring entries, budgets, exchange rates and tax reports have tabs of their own: a template with its lines is created there and its next entry run, and a D300 draft is made for a period
- feat: a line of `createEntry`, `updateDraft` and `createRecurring` names its account and its cost centre by code ("4111") or by id. A code nobody has is refused (400 `account_not_found`, `cost_center_not_found`)
- fix: `runRecurring` always answered 409 `precondition_failed` on a running engine, so no recurring entry was ever created: it expected the next run date as `2026-03-01` where the engine compares the timestamp it answers
- requires engine 3.0.0-beta.133

## 2.2.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- requires engine 3.0.0-beta.111

## 2.1.1 (2026-10-31)

- fix: a journal line's `cost_center_id` refuses (`RESTRICT`) instead of clearing: a cost center that no line names deletes again through the data API, and one still named answers the foreign key refusal instead of 409 `written_by_actions`

## 2.1.0 (2026-10-31)

- feat: journal entries and their lines are written only by this extension's actions (`writtenBy: "actions"`): the data API, sync and every other path answer 409 `written_by_actions`, so a posted entry or its lines cannot be changed outside `voidEntry`; a fiscal year's `status` and `closed_at` move only through `closeFiscalYear`
- feat: `updateDraft` changes a draft entry's date, description or reference, or replaces its lines whole (balanced, in an open year); a posted entry is refused (`entry_not_draft`)
- note: deleting a cost centre through the data API answers 409 `written_by_actions`, since it would clear `cost_center_id` on journal lines
- requires engine 3.0.0-beta.93

## 2.0.1 (2026-10-30)

- fix: an entry dated where two fiscal years overlap is refused (`overlapping_years`) instead of landing in whichever year came first
- fix: a posted entry of a closed year can be voided: the reversal is booked today in the open year (storno in the current period) and the closed year stays closed

## 2.0.0 (2026-10-30)

- feat!: accounts, cost centres, fiscal years, exchange rates, budgets, journal entries and lines, recurring templates and their lines, and tax reports are collections declared in `schema/collections/`, created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/finance/accounting/*` routes are gone — plain reads and edits go through `/api/data/<collection>`; the rest is the actions `createEntry`, `postEntry`, `voidEntry`, `deleteEntry`, `closeFiscalYear`, `createRecurring`, `runRecurring`, `generateD300` and the reports `trialBalance`, `profitAndLoss`, `balanceSheet`, `budgetVsActual` (`POST /ext/finance/accounting/actions/<name>`)
- feat!: who may post, void, close a year or submit a tax report is the engine's rules on these collections; `accounting:post`, `accounting:void`, `accounting:close` and `accounting:submit` are gone
- feat!: the balance and closed-period database triggers are gone; the actions check both, and a direct edit of a posted entry's lines or a raw status change is the operator's rules on the collections
- feat!: exchange rates and budgets are no longer upserted: the unique key refuses a second row, and the existing one is edited; a fiscal year's dates are entered, not derived from the year
- fix: a voided entry counts in the reports with its reversal, so a void no longer takes the amount out twice
- fix: amounts are summed in cents; the D300 draft escapes account names in its XML; a void is refused in a closed year
- requires engine 3.0.0-beta.92

## 1.0.12 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.11 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.10 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.9 (2026-09-14)

- chore: fiecare extensie își declară namespace-urile de mesaje
- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.8 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.7 (2026-08-25)

- fix(extensions): seven migrations were written, committed, and never run
- fix(accounting,banking): the ledger and the balance stop depending on luck

## 1.0.6 (2026-08-16)

- fix(accounting): the ledger can no longer be unbalanced, and the balance sheet balances

## 1.0.5 (2026-08-15)

- fix(accounting): a closed fiscal year now actually closes

## 1.0.4 (2026-08-15)

- fix(accounting): the D300 declaration reported zero deductible VAT, whatever was paid

## 1.0.3 (2026-08-14)

- fix(extensions): six criticals — AI SQL, accounting reports, three dead write paths

## 1.0.2 (2026-08-12)

- fix: every SDUI create form now posts what its API accepts

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- refactor(finance/accounting): migrate Studio page to SDUI schema
- ci: a bundle now has to prove it was built from the committed source
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(extensions): a user id does not fit in a uuid column
- fix(manifests): declare which resources are confidential
- fix(extensions): ten extensions wrote columns their tables do not have
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix(accounting,pos,invoicing,payroll): routes that decide, behind no question

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
