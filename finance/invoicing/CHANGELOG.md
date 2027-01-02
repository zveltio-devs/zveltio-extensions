# Changelog

## 4.2.0 (2027-01-02)

- Overdue invoices have a page of their own, drawn on the home of Studio and of the App. It replaces the two cards that Studio's home built in.

## 4.1.5 (2027-01-01)

- chore: a needless conversion removed. The note of 4.1.4 about due dates years away was wrong and is taken out: due dates followed the partner's payment terms before it too

## 4.1.4 (2027-01-01)

- fix: the card of overdue invoices is in the user's language
- chore: leaves out texts no screen shows any more

## 4.1.3 (2027-01-01)

- fix: an invoice to a private person may carry their personal numeric code (CNP), checked by its check digit; before, only a company tax code was taken

## 4.1.2 (2027-01-01)

- fix: the notice about overdue invoices counts in words: "1 overdue invoice", "3 overdue invoices", in each language

## 4.1.1 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 4.1.0 (2026-12-28)

- feat: an advance paid on a proforma has an invoice of its own, as VAT is due when it is received (Cod fiscal art. 282): **Invoice an advance**, for a percentage or an amount, one line for each VAT rate. **Convert to invoice** takes the advances off, less what was credited; when they cover all of it, the final invoice is paid once issued. Only for proformas in RON
- feat: `invoice_lines.advance` marks a line that is an advance, also on an invoice made by hand, and `invoices.advance_for_id` names the proforma

## 4.0.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 4.0.0 (2026-12-27)

- feat!: an invoice or credit note is made out to a partner picked from the new extension Partners and products (`masterdata`), which Invoicing now requires. It copies the partner's name, tax code, registration number, address and e-mail, and its payment terms where no due date is given, so a later change of the partner leaves the document as it was. A client named by hand still works, for a one-off sale
- feat!: a line names a product of the shared list by its code (`product`, before `catalogue_item`), and keeps the link in `invoice_lines.product_id`. The extension's own catalogue and its page are gone
- feat!: `client_type` is `company` or `individual` (before `organization` or `contact`)
- there is no upgrade from 3.x: remove the extension with its data and install it again

## 3.6.1 (2026-12-27)

- fix: the next invoice of a recurring one names the firm as the company profile has it now: it repeated the old address and bank account
- fix: when the firm was registered for VAT since the last invoice, or left it, the next one follows: the standard rate on every line, or no VAT. The scheduled job leaves that one a draft, because the client pays another amount

## 3.6.0 (2026-12-27)

- fix: a firm that is not registered for VAT (company profile) issues invoices without VAT, whatever rate the lines or the catalogue name, and they state why: "not registered for VAT" and the legal basis, a text kept in the company profile (`vat_exemption_reason`). The setting was saved and never read, and such a firm charged 21%
- fix: a firm that applies VAT on collection issues its invoices under that regime unless the invoice names another; that setting was not read either
- fix: a credit note for an invoice without VAT (exempt, not taxable, reverse charge, or a firm not registered) gives back none; it added the standard rate
- `invoices.vat_regime` has the value `not_registered`, set by the engine side only. A regime named on an invoice of a firm that is not registered is refused

## 3.5.0 (2026-12-26)

- feat: a recurring invoice can be issued and e-mailed by itself: `automatic` takes `send`. The client gets the PDF and a text in the invoice's language, through the engine's own mail server; an answer goes to the firm's e-mail. Off unless chosen, and refused for an invoice without the client's address
- the invoice says whether the e-mail went, when, and why not (`email_status`, `emailed_at`, `email_error`), and the list filters by it. `retryEmail` sends one that did not go again, to a corrected address if need be
- fix: a document is printed with its lines in the order they were typed; they came out last to first
- fix: overdue invoices and those due to repeat are taken oldest first; a run that stopped at its limit left the oldest waiting
- needs the capability `mail:send`, which an administrator approves at the update

## 3.4.0 (2026-12-26)

- feat: "Prepare e-mail" on an issued invoice leaves a message to the client among the Mail extension's drafts, with the invoice as PDF and a text in the invoice's language. A person reads it and sends it from there; without the Mail extension the button says so

## 3.3.0 (2026-12-26)

- feat: the next invoice of a recurring one is made on its date when the invoice says so (`automatic`: `by_hand`, the default, `draft` or `issue`). The engine looks every hour; `automateNext` changes the choice, which moves on to each new invoice
- an invoice that would be issued late, or in another currency, or without a series stays a draft for a person; a next invoice that is deleted or cancelled is not made again

## 3.2.0 (2026-12-26)

- feat: an invoice has a language (`language`), and it, its proforma, its credit notes and the invoices it repeats are printed in it: Romanian, English, German, French, Spanish, Italian, Hungarian, Dutch or Polish. Without one they are printed in Romanian, as before
- feat: a document can be printed once in another language: `renderInvoice` and `renderCreditNote` take `language`

## 3.1.0 (2026-12-26)

- feat: a sent invoice becomes overdue by itself, within the hour, once its due date has passed. It stayed "sent" until somebody pressed Mark overdue

## 3.0.3 (2026-12-25)

- fix: quantities, prices and totals of a printed invoice stand under their headings, to the right; the line total says that it includes VAT

## 3.0.2 (2026-12-25)

- feat: long inputs are typed in a text area: `createInvoice.vat_exemption_reason`, `createInvoice.notes`, `createCreditNote.reason`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 3.0.1 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language
- fix: `invoices.paid_at` has a label of its own; it read the same as the field beside it

## 3.0.0 (2026-12-25)

- feat: an invoice has its own page in Studio: its lines, payments, credit notes and reminders, with every action on it. A credit note has one too
- feat: an invoice, proforma, delivery note or credit note is printed as a PDF, from the list or its page. Studio had no way to print one
- feat: a page for the catalogue of products and services, and a line that names an item by its code takes its name, unit, price and VAT. `createInvoice` stored the code and used nothing from the item
- feat: a button marks the issued invoices past their due date as overdue
- feat: a draft prints as a draft, without a number
- feat!: `renderInvoice` answers a stored PDF, `{ file }`, not HTML
- requires engine 3.0.0-beta.147 and the capabilities `documents` and `files`

## 2.7.1 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.7.0 (2026-12-24)

- feat: Studio has a Credit notes page: a new note from a form, Issue, and Apply to an invoice. Cancelling an invoice told the user to issue a credit note, and Studio had no way to do it
- feat: `createCreditNote` takes the client's name and e-mail from the invoice it corrects; with no invoice and no name it answers 422 `client_required`
- feat: the new invoice form asks for the client's city, county and country, the issue date and whether the invoice repeats. Without the city and county, ANAF refuses the e-Factura made from the invoice. An issued invoice that repeats has a button for the next one
- fix: the columns of an invoice's lines, the payment dialog and the new series dialog show their names in the user's language, not `unit_price` or `Payment Method`

## 2.6.2 (2026-12-24)

- fix: the next invoice of a recurring one is issued one interval after it, due in as many days. It was issued the day after the due date, so a monthly invoice with 10 days to pay came back after 11 days, and one of 31 October skipped November
- fix: `generateNext` answers 409 `already_generated` when the next invoice exists; each call made another one. `invoices.generated_from_id` says which invoice it follows, and a deleted or cancelled next can be made again

## 2.6.1 (2026-12-24)

- fix: a line with no VAT rate takes 21%, Romania's standard rate since 1 August 2025, not 19%; the collection defaults too. Rows already written keep their rate
- fix: a line with no VAT rate takes the invoice's own `tax_rate` when it states one; it was charged the standard rate while the invoice recorded the other
- fix: a credit note line with no VAT rate takes the rate its invoice charged, so a note against an invoice of the old rate gives back what was charged

## 2.6.0 (2026-11-13)

- feat: the company settings page is a `zveltio.view/2` form on the `company_profile` record (`record: "singleton"`, ADR 0042). Studio reads the tenant's one record and saves it through the data API, so saving needs `update` on `company_profile` (or `create` for the first save) instead of `execute`; the `saveCompany` action stays for other callers
- the conversion drops the page subtitle and the two-column field widths

## 2.5.0 (2026-11-13)

- feat: the invoice list and the new-invoice form are `zveltio.view/2` views (ADR 0042). The form is an action form on `createInvoice` (page `/admin/finance/invoicing/new`, opened from the list's toolbar); Studio draws its `lines` input as a table of lines
- the conversion drops: fields shown only for a document type, client type, VAT regime or currency (all are drawn), the catalogue picker that filled a line, the series picker, the form's client-side defaults (the action keeps its own: invoice, RON, standard VAT, 30 days), currency formatting of totals, the client's e-mail under the name and the red due date of an overdue invoice
- requires engine 3.0.0-beta.118 (lines on an action form)

## 2.4.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- requires engine 3.0.0-beta.111

## 2.3.0 (2026-10-31)

- feat: an invoice's status, number, series, paid amount, paid date and conversion source, a credit note's status, number and applied amount, every payment and a series' counter are written only by invoicing's actions (`writtenBy: "actions"`); a PATCH through `/api/data` is refused
- feat: `cancelInvoice` cancels an unpaid invoice and `createSeries` adds a series counting from its start number; the Studio's Cancel and new-series form use them
- feat: `claimQuoteNumber` gives `finance/quotes` the next quote number, run through the engine (`host.actions.run`)

## 2.2.0 (2026-10-30)

- feat: a draft credit note holds no number; `issueCreditNote` issues it and claims the next number of the credit note series, so deleting a draft leaves no gap (a draft numbered before keeps its number)

## 2.1.0 (2026-10-30)

- feat: a draft holds no number; `sendInvoice` issues it and claims the next number of its series, so deleting a draft leaves no gap (a draft numbered by 2.0.0 keeps its number)
- feat: `deleteDraft` deletes a draft and refuses an issued invoice; the Studio's Send and Delete use these actions
- feat: a credit note applies in parts: `applied_amount` records what it credited, `partially_applied` keeps the rest for another invoice, and each application is a `credit_note` payment on the invoice naming the note (`credit_note_id`); a note and an invoice in different currencies are refused

## 2.0.0 (2026-10-30)

- feat!: invoices, their lines, payments, reminders, credit notes and their lines, document series, the company profile and the catalogue are collections declared in `schema/collections/`, created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/finance/invoicing/*` routes are gone — plain reads and edits go through `/api/data/<collection>` (sending is `status: sent`, cancelling is `status: cancelled`); the rest is the actions `saveCompany`, `createInvoice`, `recordPayment`, `markOverdue`, `convertProforma`, `generateNext`, `createCreditNote`, `applyCreditNote` and `renderInvoice` (`POST /ext/finance/invoicing/actions/<name>`)
- feat!: who may record a payment or cancel an invoice is the engine's rules on these collections; `invoices:settle` and `invoices:cancel` are gone
- feat!: the published services (`finance/invoicing.lookup`, `findByNumber`, `listByClient`, `recordPayment`, `openReceivables`) and the `invoice.*` events are gone; other extensions read and act through the data API and these actions
- feat!: gone with them: client details looked up from CRM, the inventory products merged into the catalogue, stock moved when a delivery note is sent, `POST /invoices/:id/pay` (`recordPayment` without an amount settles the balance), `/invoices/stats` and the API-key routes
- fix: a series number is claimed only if nobody claimed it since it was read, and a refused document rolls its claim back — no shared numbers, no holes
- fix: an invoice's status goes draft, sent, then paid or cancelled, and a paid or cancelled invoice stays that way; a credit note goes draft, issued, applied and is applied once, to an issued invoice only
- fix: the create form's "due in N days" is honoured; reverse-charge and exempt lines carry no VAT in their totals; a generated recurring invoice keeps its lines' units
- fix: two concurrent first saves of the company profile leave one profile (`singleton` is unique)
- fix: the outstanding-invoices widget reads every open invoice, not the first 500, and sums in cents
- feat: a document series may be a `quote` series, which `finance/quotes` numbers its quotes from
- requires engine 3.0.0-beta.92

## 1.3.2 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.3.1 (2026-10-21)

- fix(extensions): read and write the own tenant's config row, not the caller's read reach (#249)

## 1.3.0 (2026-10-08)

- feat: first-party services move into their extension's namespace (#206)

## 1.2.2 (2026-10-08)

- feat: declare the extensions whose services six extensions call (#205)

## 1.2.1 (2026-10-07)

- fix(finance/invoicing): vat_breakdown is stored as a JSON array, not a string (1.2.1) (#178)

## 1.2.0 (2026-09-28)

- feat(invoicing): API keys list, read and create invoices (1.2.0) (#150)

## 1.1.3 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.1.2 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.1.1 (2026-09-14)

- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.1.0 (2026-09-09)

- chore: fiecare extensie își declară namespace-urile de mesaje
- fix(invoicing): seven defects on the write path, three in the shared test harness

## 1.0.11 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.10 (2026-08-25)

- fix(invoicing): documents and the money they record must land whole

## 1.0.9 (2026-08-25)

- feat(studio): Model 2.5 slots for AI + invoicing; CRM SDUI cleanup
- feat: hero/suggestions slots, validation i18n, CRM widget a11y
- fix(invoicing): POST /series swallowed an error that had aborted the transaction

## 1.0.8 (2026-08-19)

- fix(banking): the cash-flow forecast 500s on any instance without invoicing

## 1.0.7 (2026-08-19)

- fix(payroll,invoicing): a database error paid people at the wrong rates

## 1.0.6 (2026-08-18)

- fix(invoicing): a unary + on one side does not make the addition numeric

## 1.0.5 (2026-08-15)

- fix(inventory,banking): the stock service lied about quantities, and reconciling paid nothing

## 1.0.4 (2026-08-14)

- fix(templates, invoicing): two extensions whose primary write never worked

## 1.0.3 (2026-08-12)

- fix(invoicing): store line metadata as an object, so the dispatch handover can fire

## 1.0.2 (2026-08-11)

- fix(catalogue): every decision route now asks who is asking; baseline is empty

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat: alpha.67 — AI extension, canonical FK refactor, rich Studio UIs for all 54 extensions
- feat(alpha.74): add studio.pages to extension manifests for manifest-driven nav
- fix(alpha.68): remove /extensions/ prefix from studio.pages paths
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: pack the 5 Phase 1 pilot extensions
- fix: bundle hash de-sync — gitattributes + re-pack 5 pilots
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate finance/invoicing to declarative schema
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): the helpers too — 78 → 51, and the parameter that caused the whole class
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(extensions): a user id does not fit in a uuid column
- fix(manifests): declare which resources are confidential
- feat(invoicing): a legally issuable invoice
- fix(invoicing,efactura): declare the migrations, or a fresh install gets none
- fix(invoicing): one catalogue, and stock leaves on the delivery note
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix(accounting,pos,invoicing,payroll): routes that decide, behind no question

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
