# Changelog

## 5.1.4 (2027-01-01)

- fix: an order refunded here and paid through NETOPIA says on its payment that the money is still to be given back, in the NETOPIA account; before, nothing said it

## 5.1.3 (2027-01-01)

- chore: leaves out texts no screen shows any more

## 5.1.2 (2027-01-01)

- fix: a refused parcel that FAN Courier takes out again is followed on, and its order is delivered when it arrives; it stayed `returned`

## 5.1.1 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 5.1.0 (2026-12-28)

- feat: a delivery rate may take the courier's own price. A rate of the new type `courier` names Sameday, Cargus or FAN Courier; `askDeliveryPrice` asks it for this cart, town or locker, in the new `ec_delivery_quotes`, and `checkout` takes the answer as `quote_id`. The price is refused when it is older than six hours, or was asked for another place or a lighter cart. Where the courier does not answer, the rate's own price stands
- feat: an order remembers the courier of its rate (`ec_orders.courier`), and **Give to a courier** uses it when none is chosen
- none of the three was asked with a real account yet

## 5.0.0 (2026-12-28)

- feat!: a variant sold is a product of Partners and products (`ec_product_variants.variant_id`): its code, currency and VAT rate are read there. `sku`, `cost` and `attributes` are no longer on `ec_product_variants`. Putting a product on sale brings its variants
- feat: the shop sells from the stock of Inventory, where a warehouse supplies it: every five minutes `followStock` sets what is offered to what is there, less what is ordered and not sent; the goods leave the warehouse when the order is given to a courier or marked sent (`ec_orders.goods_out_at`), and return when it is cancelled or refunded as fit to sell. Sending such an order needs the right to move stock
- there is no upgrade from 4.x for a shop with variants: remove the extension with its data and install it again

## 4.3.0 (2026-12-27)

- fix: a parcel that came back, or was not delivered, could be read as delivered, and its order as paid. A return or a refusal is now asked about first. Sameday's delivery is read from its own flag and FAN Courier's from its code `S2`; Cargus gives words only, and just the plain ones count ("Livrat la destinatar", not "nu a fost livrat")
- fix: cash on delivery pays the order only on Sameday's flag or FAN Courier's code. For Cargus the order becomes delivered, and a person confirms the money
- feat: `recordPaid` (The money came) marks an order paid when its money came in cash, by a transfer, or from Cargus. There was no button for it
- fix: with many NETOPIA payments left open, Stripe was not asked about its own. Each is now looked at apart
- fix: after an AWB whose answer was lost, another courier could be asked, and the order had two. It is refused until the first try is cleared up (`ec_parcels.unsure`); a courier that said no still leaves the way open for another

## 4.2.0 (2026-12-27)

- feat: couriers, Sameday, Cargus and FAN Courier. `sendParcel` (Give to a courier) records a parcel in the new `ec_parcels`, and a job makes its AWB, with its label and, if asked, the cash to collect. An order has one parcel under way: a second press answers the first one's, and a try after a failure asks the courier first whether it has the AWB already, so none is made twice
- parcels are followed: taken by the courier, the order is shipped; delivered, it is delivered, and paid where the cash was collected. A parcel that came back may be sent again, or its unpaid order cancelled (`cancelOrder` refused any order that had left)
- lockers: `findLockers` (Bring a town's lockers) lists a courier's easybox, Ship & Go or FANbox in a town, in the new `ec_lockers`; `checkout` takes the `locker_id` the buyer chose, and `shipping_phone`, which couriers ask for
- the accounts are saved in Studio under Courier settings, a collection no role reads by default. The extension asks for a new permission, `files`, for the labels, and for access to `api.sameday.ro`, `sameday-api.demo.zitec.com`, `urgentcargus.azure-api.net` and `api.fancourier.ro`
- what a delivery costs the buyer is still the shop's own rates; the couriers are not asked for a price
- none of the three was tried with a real account yet

## 4.1.0 (2026-12-27)

- feat: card payments, through Stripe and NETOPIA Payments. `startPayment` (Ask for a card payment) records a payment in the new `ec_payments` and a job opens it at the provider; `pay_url` is the page where the buyer pays. Asking again while that page is open answers the same payment, so a second press never makes a second one
- the provider's signed notice (`/webhook/stripe`, `/webhook/netopia`) marks the order paid. Stripe is also asked every ten minutes, or at once with `checkPayment` (Check now). Money that comes for an order already paid or cancelled is kept on the payment and pointed out
- `refundOrder` now also gives back what was paid by card through Stripe, and `returnPayment` (Give the money back) gives back one payment. NETOPIA money is given back in the NETOPIA account; the order follows
- the accounts are saved in Studio under Card payment settings, a collection no role reads by default. The extension asks for a new permission, `data:system`, for the two webhooks, and for access to `api.stripe.com`, `secure.mobilpay.ro` and `secure.sandbox.netopia-payments.com`
- neither provider was tried with a real account yet
- docs: a guide for shop keepers, `README.md`

## 4.0.0 (2026-12-27)

- feat!: a shop product is a listing of a product of the new extension Partners and products (`masterdata`), which the shop now requires. Its name, text, pictures, stock and price stay the shop's own; its code, currency and VAT rate are the product's, so `sku`, `currency`, `tax_rate` and `cost` left `ec_products`. `listProduct` (Put a product on sale) makes the listing as a draft, with an address made from the name
- feat!: `ec_customers` is gone, a second list nobody's purchase filled. `linkCustomer` (Keep as partner) ties an order to a partner: the one picked, the one with the order's e-mail address, or a new one made from the order; the other orders of that address follow. An order's page shows the orders of the same address
- a storefront's API key that runs `checkout` now also needs to read `products`; it needs nothing on `partners`. A product retired from the shared list is no longer sold
- there is no upgrade from 3.x: remove the extension with its data and install it again

## 3.2.0 (2026-12-26)

- fix: the tax rules count. They were kept and never read. `checkout` taxes a product by the rule for the address's country, or its region, and by the product's own rate where no rule fits; a rule may be for physical or for digital products only
- feat: delivery is taxed when a rule says so (`applies_to: "shipping"`); it never was
- fix: a delivery zone's regions count, the way its countries do
- feat: Studio has a tab for the tax rules, and an order taken by phone has a delivery address: `checkout` takes `shipping_street`, `shipping_city`, `shipping_region`, `shipping_postal_code` and `shipping_country`

## 3.1.0 (2026-12-25)

- fix: a shipping zone's countries count. `checkout` took a rate for any address; it refuses one whose zone lists countries and not the address's `country`

## 3.0.2 (2026-12-25)

- feat: long inputs are typed in a text area: `checkout.notes`, once Studio draws one for a limit of 1000 characters or more; they had none or a lower one

## 3.0.1 (2026-12-25)

- feat: the name in Studio's side menu and search follows the reader's language

## 3.0.0 (2026-12-25)

- feat: Studio runs the whole shop. New tabs for categories, customers, reviews, coupons, delivery zones and abandoned carts; a page for an order (its lines, its steps), a product (its variants and reviews), a customer (their orders) and a delivery zone (its rates); and a form for an order taken by phone
- feat: `advanceOrder` takes an order through processing, shipped (with its tracking number) and delivered; `cancelOrder` puts the goods back in stock and does not count the coupon's use; `refundOrder` records the money returned, and puts the goods back when asked
- feat: `checkout` takes a line by the SKU of the product or of its variant, not only by id
- fix: a cancelled order kept its goods out of stock and its coupon used
- fix: a delivery rate by weight is refused for a parcel outside its bounds; it was accepted for any weight
- fix: a percentage coupon above 100 takes off the whole price, not more: the order's VAT went below zero
- feat!: an order's `status` is written only by the actions above, not by a plain edit; its payment status, tracking number and notes stay plain edits

## 2.1.4 (2026-12-25)

- feat: every collection, field and choice is named in Studio's nine languages, in forms, filters, badges and the data browser

## 2.1.3 (2026-12-24)

- fix: a coupon lowers the VAT of the order. VAT was computed on the full price, before the discount, so the customer paid VAT on money they did not spend

## 2.1.2 (2026-12-24)

- fix: the VAT rate of a new product or tax rule defaults to 21%, Romania's standard rate since 1 August 2025, not 19%. Rows already saved keep theirs

## 2.1.1 (2026-12-24)

- fix(i18n): messages that were still English in the other languages are translated

## 2.1.0 (2026-11-12)

- feat: the Studio page is a `zveltio.view/2` view (ADR 0042): it names its collections and actions instead of URLs, and Studio draws it from the specification
- change: stock is no longer coloured and an order status is changed through the row form, not in the cell
- requires engine 3.0.0-beta.111

## 2.0.0 (2026-10-31)

- feat!: categories, products, variants, customers, shipping zones and rates, tax rules, coupons, orders and their items, carts, reviews and the order series are collections declared in `schema/collections/` (`ec_*`), created and owned by the engine; no SQL migrations
- feat!: the hand-written `/ext/ecommerce/store/*` routes are gone — reads and plain edits go through `/api/data/<collection>`; a purchase and what follows it are the actions `checkout`, `saveCart`, `submitReview` and `moderateReview` (`POST /ext/ecommerce/store/actions/<name>`)
- feat!: an order's number, customer and money, its items, the series, carts, reviews, a coupon's use count and a product's rating are written only by these actions (`writtenBy: "actions"`); an order's status, payment status, tracking number and notes stay plain edits
- feat!: the `store` permission resource and the `/public/*` storefront routes are gone. A storefront is a client holding an API key the operator issues; what it may read and run is the engine's rules on these collections. The per-IP limit of the public writes goes with them (the engine limits keys)
- feat!: a product is no longer created in inventory or linked to a CRM contact automatically; `product_id` is a plain field naming the inventory product. The inventory and CRM dependencies, `/admin/stats`, the shipping-rate listing by country and the seeded Romanian tax rules are gone
- fix: a coupon that does not apply refuses the order (`coupon_invalid`) instead of being recorded on it unapplied, and one not yet valid (`valid_from`) is refused
- fix: a free-above shipping rate is free above its threshold; an inactive zone's rate is refused
- fix: an order takes its currency from its products, and refuses products priced in different ones (`mixed_currencies`); the caller no longer names it
- fix: order numbers come from a series, not `COUNT(*) + 1`; each line rounds to cents
- feat!: `moderateReview` is gated on `ec_products` (`execute`), not on reviews: a storefront key that may submit reviews never needs it, so it cannot approve its own
- fix: two moderations of one product's reviews cannot write over each other's rating
- requires engine 3.0.0-beta.93

## 1.0.18 (2026-10-31)

- chore: the test of the inventory product link is gone with inventory 2.0.0 (#288), which changed the published archive without a version

## 1.0.17 (2026-10-26)

- chore(deps): zod 4.6.7 and kysely 0.29.7 in every extension bundle (#264)

## 1.0.16 (2026-10-08)

- feat: first-party services move into their extension's namespace (#206)

## 1.0.15 (2026-10-08)

- feat: declare the extensions whose services six extensions call (#205)

## 1.0.14 (2026-10-07)

- fix(hr/employees,ecommerce/store): retries read Bun.SQL's SQLSTATE; ecommerce JSON columns store JSON (#177)

## 1.0.12 (2026-10-07)

- fix(store): a new product is linked to inventory again (1.0.12) (#194)

## 1.0.11 (2026-09-22)

- chore: repack all 50 bundles reproducibly, and gate the spelling that let them drift (#139)

## 1.0.10 (2026-09-22)

- build(deps): hono 4.13.8, in lockstep with the engine (#136)

## 1.0.9 (2026-09-14)

- chore(deps): hono 4.13.7 and zod 4.6.5 — 50 bundles repacked (#123)

## 1.0.8 (2026-09-14)

- chore: fiecare extensie își declară namespace-urile de mesaje
- fix(efactura): restore settings row a bespoke test mutates (#105)

## 1.0.7 (2026-09-01)

- fix(securitate): cele 44 de bundle-uri repachetate — includeau hono vulnerabil

## 1.0.6 (2026-08-25)

- fix(store): comanda, cuponul, stocul — și un SAVEPOINT care nu se derula

## 1.0.5 (2026-08-19)

- fix(extensions): the last 29 failures that rendered as successes — and one they hid

## 1.0.4 (2026-08-15)

- fix(store): the canonical product was never created, so nothing was ever linked

## 1.0.3 (2026-08-15)

- fix(pos,store,assets): 'system' is not a user, and a closed column needs a closed validator

## 1.0.2 (2026-08-12)

- fix: every SDUI create form now posts what its API accepts

## 1.0.1 (2026-08-11)

- fix: normalize all manifests + 2-phase sync script (metadata + ZIP upload)
- feat: alpha.67 — AI extension, canonical FK refactor, rich Studio UIs for all 54 extensions
- feat(alpha.74): add studio.pages to extension manifests for manifest-driven nav
- fix(alpha.68): remove /extensions/ prefix from studio.pages paths
- feat(studio): extension pages i18n, shell, and ConfirmModal
- v2: batch pack remaining 49 official extensions
- fix: raise zveltioMaxVersion 2.0.0 → 4.0.0 for 3.x engine line
- feat(sdui): migrate ecommerce/store to declarative schema (inline-edit orders)
- fix(security): route extension data access through ctx.reqDb(c) — restore table guard
- fix(security): gate postgis RBAC, verify Twilio signature, rate-limit public writes, harden block scrubber
- feat(security): declare publicRoutes + fix broken public-route guards
- ci: a bundle now has to prove it was built from the committed source
- fix(store): rate-limit public cart creation, like its sibling already was
- refactor: one spelling for the database handle, and a gate I should not have written
- feat(manifests): declare the resources each extension guards
- fix(extensions): ten extensions wrote columns their tables do not have
- fix(tenancy): 60 unique keys the second company on an instance collided with
- test(review): every extension pressed on a virgin database; nothing unverified left

## 1.0.0 (2026-03-23)

- feat: add 17 business extensions (finance, HR, ops, projects, ecommerce)
