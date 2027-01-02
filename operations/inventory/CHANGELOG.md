# Changelog

## 5.2.1 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 5.2.0 (2027-01-01)

- feat: the action `takeIn` brings in goods that came with another extension's document, such as a supplier's invoice

## 5.1.2 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 5.1.1 (2026-12-28)

- two people saving the same number at the same moment are told apart by the engine's name for it, `unique_violation`, which it gives from the version after 3.0.0-beta.155. On an older engine that moment ends in a general error instead of a request to try again

## 5.1.0 (2026-12-28)

- feat: a movement records what its goods cost: goods leave at their average cost, whatever was typed. **Accounting** (4.1.0) posts the cost of goods sold from it
- feat: a movement of the type **Returned by a customer**. Goods the shop puts back are recorded so, at the cost they left at
- fix: an order in another currency entered the stock with its price as if it were in lei. Receiving one now asks for the exchange rate of the day (`exchange_rate`)
- fix: a correction with a unit cost of its own did not change the average cost

## 5.0.0 (2026-12-28)

- feat!: `product_variants` is gone: a variant is a product, `variant_of` another, in Partners and products (1.1.0), so it can be stocked, ordered and moved like any other. Nothing could be stocked by the old records. An instance with an older version keeps the collection until the extension is removed with its data
- feat: a warehouse may supply the online shop (`warehouses.for_shop`). `takeOut` takes the goods of an order out of such a warehouse, and `putBack` returns what left under a reference; the shop runs both
- fix: a movement of the type `transfer` was called "Bank transfer" in every language

## 4.0.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 4.0.0 (2026-12-27)

- feat!: products and suppliers are the shared ones of the new extension Partners and products (`masterdata`), which this one now requires. Inventory keeps what is its own about a product, its cost price, average cost and reorder point, in `stock_items`; the row is made with the product's first movement, or by hand to set a reorder point first
- feat!: `lowStock` answers the stocked product with its product's `sku`, `name` and `unit`; `avg_cost`, `cost_price`, `reorder_point` and `reorder_qty` are read from `stock_items`, no longer from `products`
- feat: a service has no stock: it can be ordered and received, and enters no warehouse
- there is no upgrade from 3.x: remove the extension with its data and install it again

## 3.0.0 (2026-12-25)

- feat: the Stock value tab lists each product with its quantity, average cost and value; it showed only the total
- feat!: `valuation` answers `{ rows, totals }` (it answered `{ data, total_value }`)

## 2.6.0 (2026-12-25)

- feat: three reports that only the API gave are in Studio: the products below their reorder point, the batches expired or expiring within a number of days, and what the stock is worth, in total and on a product's page (`showLowStock`, `showExpiring`, `stockValue`)

## 2.5.3 (2026-12-25)

- fix: the stock lists no longer show a reserved quantity: nothing reserves stock, so it always read 0

## 2.5.2 (2026-12-25)

- feat: long inputs are typed in a text area: `moveStock.note`, `createPurchaseOrder.notes`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 2.5.1 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 2.5.0 (2026-12-25)

- feat: a product has a page in Studio: stock in each warehouse, batches, movements, variants and purchase orders. Variants had no screen
- feat: a warehouse has a page with what it holds and what moved

## 2.4.2 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.4.1 (2026-12-24)

- fix(i18n): what a button or a form asks for is named in the user's language, not by the input's English name

## 2.4.0 (2026-12-24)

- feat: purchase orders are run from Studio: New purchase order (a form with lines), mark as sent, receive one line or everything outstanding, cancel. The tab shows the lines of the chosen order
- feat: action `receiveLine` takes goods in against one line; `receivePurchaseOrder` without `lines` receives everything still outstanding
- feat: a line of `createPurchaseOrder` names its product by SKU or by id; an unknown SKU is refused (400 `product_not_found`)
- feat: a Batches tab, the soonest to expire first; products, warehouses, suppliers and orders are edited from their lists

## 2.3.0 (2026-12-24)

- fix: a stock movement picks the product and the warehouses from the list instead of asking for their ids
- requires engine 3.0.0-beta.133

## 2.2.1 (2026-12-24)

- fix: a new product's VAT rate defaults to 21%, Romania's standard rate since 1 August 2025, not 19%. Products already saved keep theirs

## 2.2.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- requires engine 3.0.0-beta.111

## 2.1.2 (2026-11-02)

- fix: a first purchase order that loses the race to create the number series answers 409 `series_busy` (retry) instead of 500; it used to read the winner's row on a transaction Postgres had already aborted

## 2.1.1 (2026-10-31)

- fix: the stock level, batch and purchase order line keys refuse (`RESTRICT`) instead of cascading or clearing: a product, warehouse, batch or purchase order line that nothing names deletes again through the data API, and one still named answers the foreign key refusal instead of 409 `written_by_actions`

## 2.1.0 (2026-10-31)

- feat: stock levels and movements are written only by this extension's actions (`writtenBy: "actions"`), and so are a product's `avg_cost`, a batch's `quantity`, an order's `number`, `status` and `received_date` and a line's `quantity_received`: the data API, sync and every other path answer 409 `written_by_actions`, so stock moves only through `moveStock` and `receivePurchaseOrder`
- feat: purchase orders are numbered from a series (`purchase_order_series`), claimed only if nobody claimed it since it was read, instead of one past the highest number: two orders created together no longer collide on the unique key. The series counts on from the highest number already given out
- feat: `sendPurchaseOrder` (draft to sent) and `cancelPurchaseOrder` (draft, sent or partly received to cancelled) replace a PATCH of the order's status
- note: deleting a product or a warehouse through the data API answers 409 `written_by_actions`, since its stock levels would go with it; so does deleting a batch or a purchase order line (or an order, whose lines go with it), since movements naming them would lose `batch_id` or `po_line_id`
- requires engine 3.0.0-beta.93

## 2.0.0 (2026-10-30)

- feat!: warehouses, suppliers, products and variants, stock levels and movements, batches, purchase orders and their lines are collections declared in `schema/collections/`, created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/operations/inventory/*` routes are gone — plain reads and edits go through `/api/data/<collection>`; the rest is the actions `moveStock`, `createPurchaseOrder`, `receivePurchaseOrder` and the reports `lowStock`, `valuation`, `expiringBatches` (`POST /ext/operations/inventory/actions/<name>`)
- feat!: the `inventory` permission resource is gone; who may move stock or receive an order is the engine's rules on these collections
- feat!: the services `operations/inventory.products.*` and `operations/inventory.stock.*` and the `stock.*` / `product.*` events are gone; until `operations/pos` and `ecommerce/store` move, a sale no longer moves stock and a storefront product is not linked to inventory
- feat!: a product's variants are created through `/api/data/product_variants`, not with the product; `zvd_products.total_value` is gone (the `valuation` report computes it)
- fix: a stock level never goes negative (a collection rule, and `moveStock` refuses with `insufficient_stock`); a level written by two requests at once is refused, not lost
- fix: a receipt names only lines of its order (an unknown line is refused, not skipped); a fractional quantity averages the cost over what is held, not over at least one unit; a product never costed averages from its cost price
- requires engine 3.0.0-beta.92

## 1.1.1 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.1.0 (2026-10-08)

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

- fix: `return` dintr-o tranzacție COMITE — patru locuri unde greșisem

## 1.0.6 (2026-08-25)

- fix(inventory): scrie stocul, mișcarea și costul mediu atomic

## 1.0.5 (2026-08-21)

- fix: four defects a second reviewer found — payroll, helpdesk, inventory, graphql (#40)

## 1.0.4 (2026-08-15)

- fix(inventory,banking): the stock service lied about quantities, and reconciling paid nothing

## 1.0.3 (2026-08-15)

- fix(operations,finance): nine write paths that answered 500 on every call

## 1.0.2 (2026-08-15)

- fix(inventory): stock went negative under load, and a short delivery closed the order

## 1.0.1 (2026-08-12)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat: alpha.67 — AI extension, canonical FK refactor, rich Studio UIs for all 54 extensions
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate operations/inventory to declarative schema (multi-tab)
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- test: per-extension contract suite (53 exts) + fix 12 fresh-install bugs it caught
- ci: a bundle now has to prove it was built from the committed source
- fix(extensions): the helpers too — 78 → 51, and the parameter that caused the whole class
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(extensions): a user id does not fit in a uuid column
- fix(inventory): creating a product or a warehouse no longer 500s
- fix(inventory): the service other extensions move stock through was broken, and add reservations
- fix(extensions): ten extensions wrote columns their tables do not have
- fix(tenancy): 60 unique keys the second company on an instance collided with
- fix: every SDUI create form now posts what its API accepts

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
