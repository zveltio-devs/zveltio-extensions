# Changelog

## 5.1.1 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 5.1.0 (2027-01-01)

- feat: an order's line can name a product by its SKU, which gives its name and unit and goes on to the reception note
- feat: **Tie an invoice** on an approved order finds the supplier's invoices that name it, or the one with the number given, in Supplier invoices
- a contract needs only its supplier from Partners and products; the name and tax code typed beside it are optional, and the list shows the partner

## 5.0.2 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 5.0.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 5.0.0 (2026-12-27)

- feat!: a supplier is a partner picked from the new extension Partners and products (`masterdata`), which Procurement now requires; `procurement_suppliers` is gone. Documents keep the supplier's name and CUI as they were when written, the CUI with RO in front where the supplier is registered for VAT
- feat!: the Suppliers tab became Supplier evaluations: it lists the scores, adds one for any partner, and opens a supplier's orders, contracts and receptions
- a partner without a CUI is refused on an order until it has one
- there is no upgrade from 4.x: remove the extension with its data and install it again

## 4.2.1 (2026-12-27)

- fix: contracts expire oldest first; a run that stopped at its limit left the oldest waiting

## 4.2.0 (2026-12-26)

- feat: a purchase order and a reception note (NIR, after form 14-3-1A) are printed as PDF from their pages. The buyer is the firm in invoicing's company details; without invoicing, or for a reader not let to see them, the place is left to be filled in by hand
- feat: a reception note keeps the supplier's document it came with (invoice or delivery note)

## 4.1.0 (2026-12-26)

- feat: an active contract becomes expired by itself, within the hour, once its end date has passed; one that renews by itself stays active. The status existed and nothing set it
- feat: an expired contract may be made active again, with a new end date

## 4.0.0 (2026-12-25)

- feat: a Spending tab draws a year's approved and received orders by category, by month and by supplier
- feat!: `spendingReport` takes `by` (`category`, `month` or `supplier`) and answers `{ rows, totals }`; it answered the three together

## 3.0.2 (2026-12-25)

- feat: long inputs are typed in a text area: `createOrder.description`, `createOrder.notes`, `cancelOrder.reason`, `createReceptionNote.discrepancies`, `evaluateSupplier.notes`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 3.0.1 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 3.0.0 (2026-12-25)

- feat: an order, a reception note, a supplier, a contract and a budget line have their own pages in Studio; the items of an order or a note were shown nowhere
- feat: a new order names a registered supplier, its contract and its budget line. Studio could only type a supplier's name, so no order was ever charged to a budget
- feat: a budget line shows what was spent and what is left (`budgetRemaining`)
- feat: a supplier is evaluated from its page
- feat: `createReceptionNote` for an order, without items, receives everything ordered
- fix: an order in one currency is not charged to a budget line in another (`budget_currency`); the sums were added as if equal
- BREAKING: the items of orders and reception notes are records of `procurement_order_lines` and `procurement_reception_lines`. The old JSON field `items` stays declared, because an update cannot drop a field, and nothing writes it

## 2.4.3 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.4.2 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.4.1 (2026-12-24)

- fix(i18n): messages that were still English in the other languages are translated

## 2.4.0 (2026-11-28)

- feat: the lists filter by status again: quick filters above the rows (`facets`, DR-45), one button per status
- requires engine 3.0.0-beta.133

## 2.3.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- change: the orders, receptions and contracts status filters are gone; the lists show every row
- requires engine 3.0.0-beta.111

## 2.2.0 (2026-11-02)

- feat: an order decision names the order's author (`order_author`, copied by `approveOrder` and `cancelOrder`). The row rule `procurement_order_decisions: order_author neq user_id` keeps anyone from approving or cancelling an order they created; the refused action rolls back (ADR 0016). With the rule on, an author no longer reads the decision rows of their own orders; the order's status still shows the outcome

## 2.1.0 (2026-11-01)

- feat: approving or cancelling an order writes a row of the new `procurement_order_decisions` collection (order, decision, reason; the engine stamps who). `approveOrder` and `cancelOrder` are gated on that collection's `execute` instead of `procurement_orders`, so an operator can let one role create orders and another decide them, as `procurement:approve` did in 1.x (ADR 0015)

## 2.0.1 (2026-11-01)

- fix: `evaluateSupplier` converts the three scores to numbers before adding them, so a score sent as a string no longer concatenates into the overall score

## 2.0.0 (2026-11-01)

- feat!: suppliers, budget lines, contracts, purchase orders, reception notes (NIR) and supplier evaluations are collections declared in `schema/collections/`, created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/compliance/ro/procurement/*` routes are gone — suppliers, contracts and budget lines are plain edits through `/api/data`; the rest is the actions `createOrder`, `deleteDraft`, `approveOrder`, `receiveOrder`, `cancelOrder`, `createReceptionNote`, `confirmReceptionNote`, `evaluateSupplier`, `budgetReport` and `spendingReport` (`POST /ext/compliance/ro/procurement/actions/<name>`)
- feat!: orders, reception notes and evaluations are written only by these actions (`writtenBy: actions`); needs engine 3.0.0-beta.96, which defaults a required field left out on create; an order moves draft, approved, received or cancelled, a note is confirmed once, a contract moves draft, active, then expired or terminated (transition rules)
- feat!: who may approve, receive or cancel an order is the engine's rules on these collections; the `procurement` resource and `procurement:approve` are gone
- feat!: an order line carries its `vat_rate`; line totals, subtotal, VAT and total are computed in cents by `createOrder` instead of taken from the client. A note's value is received quantity × unit price
- feat!: an order names its budget line by id (`budget_line_id`) instead of a free code; the budget report charges an order to that line only, so a line's year is its own (1.x summed every year's orders into every line with the same code)
- feat!: a supplier is deactivated with `is_active`, and an inactive supplier takes no new order; deleting a supplier with orders, contracts, notes or evaluations is refused
- feat!: gone: the `disputed` note state and the record of who approved or confirmed (the engine's audit and revisions keep the author); the Studio budget tab lists lines without spent and remaining (the `budgetReport` action returns them)
- fix: a reception note against an order takes the order's supplier and currency, and only an approved or received order is received against
- fix: spending sums are per currency; 1.x added RON and EUR together

## 1.0.3 (2026-09-03)

- feat(sdui): convert 6 CRUD Studio pages to schemas
- chore: fiecare extensie își declară namespace-urile de mesaje
- fix(jsonb): 45 de scrieri pe coloane jsonb stocau text JSON, nu valoarea
- Merge pull request #79 from zveltio-devs/feat/ext-i18n-on-wire
- fix(pdf-viewer): două prop-uri inventate, și descrierea corectată

## 1.0.2 (2026-08-19)

- fix(studio pages): seven dialogs that trapped no focus and ignored Escape

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat(alpha.68): studio/pages for all extensions + studio.pages in manifests
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- ci: a bundle now has to prove it was built from the committed source
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix(extensions): user ids in uuid columns, and two things a used database hid
- fix(ro/procurement): name the query that failed, not just the report
- fix(catalogue): every decision route now asks who is asking; baseline is empty

## 1.0.0 (2026-03-20)

- Initial commit — move extensions from zveltio monorepo
