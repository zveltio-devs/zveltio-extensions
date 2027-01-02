# Changelog

## 4.1.2 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 4.1.1 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 4.1.0 (2026-12-29)

- feat: **Print receipt** makes a PDF of a sale for a till printer (80 mm): the firm's name from Invoicing, if installed, what was sold, the VAT of each rate, how it was paid. In the nine languages, Romanian unless another is asked for. It is not a fiscal receipt and says so
- fix: the lines of a sale are shown in the order they were rung up; until now two lines of one sale could change places
- the extension asks for two more permissions, `documents` and `files`: until an administrator approves them after the update, only the receipt does not work. The receipt needs an engine newer than 3.0.0-beta.156; the rest works as before

## 4.0.4 (2026-12-28)

- two people saving the same number at the same moment are told apart by the engine's name for it, `unique_violation`, which it gives from the version after 3.0.0-beta.155. On an older engine that moment ends in a general error instead of a request to try again

## 4.0.3 (2026-12-28)

- docs: Accounting can post a closed till

## 4.0.2 (2026-12-27)

- docs: a user's guide, `README.md`

## 4.0.1 (2026-12-27)

- fix: a product priced in another currency was sold as if its price were in lei. The till now refuses it (`product_currency`) unless the line states its own price

## 4.0.0 (2026-12-27)

- feat!: the customer of a sale is a partner picked from the new extension Partners and products (`masterdata`), which Point of sale now requires; the till keeps only what is its own, the points, the money spent and the visits, in `pos_loyalty`, made with the customer's first sale. `pos_customers` and `pos_orders.contact_id` are gone
- feat!: what is sold is a product of the shared list, and a service sold at the till moves no stock
- requires Inventory 4.0.0
- there is no upgrade from 3.x: remove the extension with its data and install it again

## 3.0.2 (2026-12-25)

- feat: long inputs are typed in a text area: `openSession.notes`, `recordCashMovement.reason`, `checkout.notes`, `closeSession.notes`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 3.0.1 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 3.0.0 (2026-12-25)

- feat: the till is used from Studio: a sale by barcode or SKU, cash in and out, refunds, customers with their points, and Z-reports. Studio could only open and close a session
- feat: a session, a sale and a customer have their own pages
- feat: `checkout` sells on the only open till when it names none; a session has a `name`
- BREAKING: a line of `checkout` names its product in `product` (barcode, SKU or id) in place of `product_id` and `sku`, and takes the name, price and VAT rate from it
- BREAKING: a line that is not a product of the inventory states its VAT rate (`tax_rate_missing`). It used to take 21% from the code

## 2.2.5 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.2.4 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.2.3 (2026-12-24)

- fix: no sale, cash movement or refund went through on a running engine (500). Each locks its till session by writing it, and the manifest did not list `pos_sessions` in their `writes`. The unit tests did not catch it: their host does not read the manifest

## 2.2.2 (2026-12-24)

- fix: a sold line with no VAT rate takes 21%, Romania's standard rate since 1 August 2025, not 19%

## 2.2.1 (2026-12-24)

- fix: the session list names its columns in the user's language; it drew the raw field names (`created at`)

## 2.2.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- requires engine 3.0.0-beta.111

## 2.1.0 (2026-10-31)

- feat: `refundOrder` is gated on `pos_z_reports:execute` instead of `pos_orders:execute`, so an operator can let a cashier sell without letting them refund. Who already ran `checkout` needs `pos_z_reports:execute` to keep refunding
- fix: drop a dead catch in the receipt numbering; two first sales of a firm at once still fail the loser's request, and a retry succeeds

## 2.0.0 (2026-10-31)

- feat!: till sessions, orders and their lines, customers, held orders, cash movements, the loyalty log, Z-reports and the receipt series are collections declared in `schema/collections/` (`pos_*`), created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/operations/pos/*` routes are gone — plain reads and edits (customers, held orders, every read) go through `/api/data/<collection>`; a till's life is the actions `openSession`, `recordCashMovement`, `checkout`, `refundOrder` and `closeSession` (`POST /ext/operations/pos/actions/<name>`)
- feat!: sessions, orders, lines, cash movements, the loyalty log, Z-reports and a customer's points, spend and visits are written only by these actions (`writtenBy: "actions"`)
- feat!: the `pos` permission resource and the `pos:refund` check are gone; who may sell, refund or close a till is the engine's rules on these collections
- feat!: a sale moves stock through inventory's `moveStock` in the same transaction (manifest `calls`), out of the session's warehouse; a line the warehouse cannot cover refuses the sale (`insufficient_stock`) instead of selling stock that is not there. A session without a warehouse sells without moving stock
- feat!: a customer is no longer linked to a CRM contact automatically; `contact_id` is a plain field, copied onto the order. The "one open session per cashier" check, `/stats` and the live Z-report of an open session are gone
- fix: a refund can be written (the old status check had no `refunded`), and it takes back the loyalty and spend of every sale to a customer, not only of sales that earned points
- fix: the expected float counts the cash movements (float in and out, drops, payouts), and net sales no longer subtract a refund twice
- fix: two sales to one customer cannot spend the same points; a redemption is refused beyond the customer's balance before the sale, not netted against the points the sale earns, and refused without a customer
- fix: closing a till waits for a sale or cash movement in flight and counts it, or refuses it; a refund is accepted only while the sale's session is open, so a Z-report is final
- fix: each line rounds to cents and the order is the sum of its lines
- requires engine 3.0.0-beta.94 and operations/inventory 2.1.0

## 1.0.14 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.13 (2026-10-21)

- fix(migrations): declared migration order must equal directory order (#210)
- fix(extensions): read and write the own tenant's config row, not the caller's read reach (#249)

## 1.0.12 (2026-10-08)

- feat: first-party services move into their extension's namespace (#206)

## 1.0.11 (2026-10-08)

- feat: declare the extensions whose services six extensions call (#205)

## 1.0.10 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.9 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.8 (2026-09-14)

- chore: fiecare extensie își declară namespace-urile de mesaje
- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.7 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.6 (2026-08-25)

- fix(extensions): seven migrations were written, committed, and never run
- feat(sdui): convert 6 CRUD Studio pages to schemas
- fix(pos): vânzarea, stornarea și închiderea casei

## 1.0.5 (2026-08-15)

- fix(operations,finance): nine write paths that answered 500 on every call

## 1.0.4 (2026-08-15)

- fix(pos,store,assets): 'system' is not a user, and a closed column needs a closed validator

## 1.0.3 (2026-08-14)

- fix(pos): the till could not record a sale, and no report could see one

## 1.0.2 (2026-08-11)

- fix(catalogue): every decision route now asks who is asking; baseline is empty

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat: alpha.67 — AI extension, canonical FK refactor, rich Studio UIs for all 54 extensions
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- ci: a bundle now has to prove it was built from the committed source
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(extensions): a user id does not fit in a uuid column
- fix(extensions): ten extensions wrote columns their tables do not have
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix(accounting,pos,invoicing,payroll): routes that decide, behind no question

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
