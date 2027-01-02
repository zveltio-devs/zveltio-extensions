# Changelog

## 2.7.2 (2027-01-01)

- fix: the refusal of a statement says how many lines could not be read without "line(s)"
- chore: leaves out texts no screen shows any more

## 2.7.1 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 2.7.0 (2026-12-26)

- feat: a statement is imported from a bank's CSV file (`importCSV`). A format (`bank_csv_formats`, the "CSV formats" tab) names the bank's columns once: the date, the description, one signed amount or money out and money in, the reference and the other party, and how dates, decimals and text are written. The separator and the row of the headings are found. A line that cannot be read stops the import and is named, and a statement imported twice adds nothing

## 2.6.0 (2026-12-25)

- fix: a bank rule's "type to set" is applied: a transaction it matches is recorded, imported or categorised again as the credit or debit the rule names, and the balance follows. The setting was saved and ignored

## 2.5.1 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 2.5.0 (2026-12-25)

- feat: an account has a page in Studio: transactions, balance history and imports. The balance history had no screen, nor a button to record it
- feat: a transaction has a page that shows what it was matched to

## 2.4.2 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.4.1 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.4.0 (2026-12-24)

- feat: the Transactions tab adds a transaction, imports an MT940 statement from its file and applies the category rules again. Category rules, imports and cash flow have tabs of their own
- feat: `importMT940` takes the statement as a stored file (`file`) or as text (`content`); a Latin-1 file is read too. The extension asks for the new capability `files`
- fix: a category rule for every account (no account named) never applied on a running engine; only an account's own rules did
- fix: two identical lines of one statement (two equal card fees on a day) are two transactions. The second was skipped as already imported, and the account's balance was wrong by its amount. Importing the same statement again still adds nothing

## 2.3.0 (2026-12-24)

- fix: "Pay invoice" picks the invoice from the list instead of asking for its id
- requires engine 3.0.0-beta.133

## 2.2.1 (2026-12-24)

- fix: the account list of the Transactions tab names its columns in the user's language; it drew the raw field names (`bank name`)

## 2.2.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- requires engine 3.0.0-beta.111

## 2.1.0 (2026-10-31)

- feat: a reconciled credit pays its invoice through finance/invoicing's own `recordPayment`, run by the engine (`host.actions.run`, manifest `calls`), instead of invoicing's code copied into this bundle; needs engine 3.0.0-beta.94 and invoicing 2.3.0

## 2.0.2 (2026-10-30)

- fix: bundles finance/invoicing 2.2.0 (credit notes numbered when issued)

## 2.0.1 (2026-10-30)

- fix: bundles finance/invoicing 2.1.0: an invoice created here is a draft without a number until it is sent (`sendInvoice`)

## 2.0.0 (2026-10-30)

- feat!: accounts, transactions, imports, categorization rules, reconciliations, balance history and cash-flow entries are collections declared in `schema/collections/`, created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/finance/banking/*` routes are gone — accounts, rules and cash-flow entries are plain edits through `/api/data`; the rest is the actions `addTransaction`, `importTransactions`, `importMT940`, `recategorize`, `reconcile`, `snapshotBalance` and `refreshBalance` (`POST /ext/finance/banking/actions/<name>`)
- feat!: who may import, reconcile or edit is the engine's rules on these collections; the `banking` resource and its sensitive flag are gone
- feat!: gone with them: `/suggest-matches`, `/stats`, and the open receivables merged into `/cash-flow` (they read invoicing's tables directly)
- fix: a credit reconciled against an invoice records the payment through invoicing's own `recordPayment` in the same transaction; an invoice that cannot take it refuses the reconciliation, instead of a reconciled line whose invoice still reads unpaid (1.x logged a warning and carried on)
- fix: an account's balance is recomputed from its opening balance and every transaction, never incremented, so it cannot drift; `refreshBalance` recomputes it on demand
- fix: the transactions list reads the columns that exist (`date`, `is_reconciled`), not `booking_date` and `reconciled`
- requires engine 3.0.0-beta.92 and `finance/invoicing` 2.0.0

## 1.0.13 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.12 (2026-10-08)

- feat: first-party services move into their extension's namespace (#206)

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

- feat(sdui): convert 6 CRUD Studio pages to schemas
- fix(accounting,banking): the ledger and the balance stop depending on luck

## 1.0.6 (2026-08-19)

- fix(banking): the cash-flow forecast 500s on any instance without invoicing

## 1.0.5 (2026-08-19)

- fix(banking): the cash-flow forecast dropped every open invoice and still rendered

## 1.0.4 (2026-08-18)

- fix(extensions): seven migrations were written, committed, and never run
- fix(banking): five of seven statement line shapes were dropped without a word

## 1.0.3 (2026-08-15)

- fix(inventory,banking): the stock service lied about quantities, and reconciling paid nothing

## 1.0.2 (2026-08-15)

- fix(banking): re-import doubled the balance, and cash flow threw on its second row

## 1.0.1 (2026-08-14)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat: alpha.67 — AI extension, canonical FK refactor, rich Studio UIs for all 54 extensions
- fix(alpha.80): extension manifest fixes — banking studio.pages, cloud nanoid peerDep
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): the helpers too — 78 → 51, and the parameter that caused the whole class
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(extensions): a user id does not fit in a uuid column
- fix(manifests): declare which resources are confidential
- fix(extensions): ten extensions wrote columns their tables do not have
- fix(extensions): six criticals — AI SQL, accounting reports, three dead write paths

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
