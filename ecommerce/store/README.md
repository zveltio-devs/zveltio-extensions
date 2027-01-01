# Store (`ecommerce/store`)

A shop: products for sale, orders, card payments, coupons, delivery, taxes,
carts and reviews. Studio is where the shop is run; the shop's own site or app
talks to it through the API.

It needs **Partners and products** (`masterdata`), which holds the products
themselves. The same product can be invoiced, stocked and sold in the shop.

## The first sale

1. **Products → Put a product on sale.** Pick a product and give a price, or
   leave it empty for the product's own. It becomes a draft.
2. Open it, write its text, add pictures and the stock, and set its status to
   active. Only active products are sold. Its variants (a size, a colour) come
   with it from **Partners and products**; give each its own stock, and a price
   where it differs.
3. **Delivery** tab: add a zone (the countries or regions it serves), then its
   rates.
4. **Orders** tab: take an order by phone here, or let the site do it. Prices,
   taxes, delivery and coupons are worked out by the shop, never by the buyer's
   browser, and the stock goes down with the order.

An order moves pending, processing, shipped, delivered. **The money came** marks it
paid when the buyer paid in cash or by a transfer. **Cancel** puts the goods
back in stock. **Refund** is for an order that was paid; say whether the goods
came back fit to sell. **Keep as partner** ties the order to a partner, so it can
be invoiced.

### Selling from the warehouse

With **Inventory** installed, tick **Supplies the shop** on a warehouse. Every five
minutes the shop then offers what is there, less what is ordered and not sent
yet, for each product and variant that Inventory keeps (**Stock from the
warehouse** on its page). The goods leave the warehouse when you give the order to a
courier or mark it sent, and come back when you cancel it or refund it as fit to
sell. An order whose goods are not in one such warehouse is not sent: correct
the stock or move the goods first. Whoever sends orders needs the right to move
stock. Without such a warehouse, the shop keeps the numbers you type.

Taxes: each product has its own VAT rate. A line in **Tax rules** replaces it for
a country or a region, for goods, digital products or delivery.

## Card payments

Neither provider was tried with a real account yet. Make a small payment and give
it back before you rely on it.

First, on the store's card under **Marketplace**, approve the addresses it asks to
reach. Without this no payment opens, and the payment says so.

Then open **Card payments → Card payment settings** and fill in **Address of this
site**: the address at which this Zveltio is reached from the internet, with
`https://`. Only administrators see these settings until you give someone the
right.

### Stripe

1. In Stripe, under Developers, copy the **secret key** into the settings. A key
   that starts with `sk_test_` takes only test cards.
2. Add a webhook endpoint at `https://<your site>/ext/ecommerce/store/webhook/stripe`,
   for the events `checkout.session.completed`, `checkout.session.expired` and
   `charge.refunded`. Copy its **signing secret** (`whsec_…`) into the settings.

Without the webhook, payments are still found: Stripe is asked every ten minutes.

### NETOPIA Payments

1. In the NETOPIA account, copy the **API key**, the **signature** of the point of
   sale and its **public key** into the settings.
2. Leave **NETOPIA test account** on until you have tried a payment, then turn it
   off and use the keys of the live account.

The address for notices is sent with each payment, so there is nothing to set for
it. NETOPIA cannot be asked about a payment: the order is marked paid only when
its notice arrives, so the site must be reachable from the internet.

### Taking a payment

On an order, press **Ask for a card payment**, then open the payment listed on that
page. A moment later it has a **payment page**: send that address to the buyer. It is open for 40
minutes. Pressing again in that time shows the same payment, so the buyer cannot
be charged twice by a second press.

When the buyer pays, the order becomes paid by itself. If the payment has text
under **What went wrong**, open it and read: a payment can fail to open, or money can come
for an order that was cancelled or paid another way in the meantime. That money is
kept on the payment, and you give it back with **Give the money back**.

### Giving money back

- **Stripe:** refunding the order also gives the card its money back. If Stripe
  refuses, the order says paid again and the payment says why.
- **NETOPIA:** give it back in the NETOPIA account: its specification has a call
  for it, marked as not available yet. An order you refund here first says so on
  its payment. NETOPIA's notice then marks the payment and the order.
- Always the whole payment. A part of it is given back in the provider's account,
  and does not change the order here.

## Couriers

Sameday, Cargus and FAN Courier, for deliveries in Romania. None of them was tried
with a real account yet: make one AWB, look at it in the courier's account, and
cancel it there before you rely on this.

As for payments, approve first the addresses the store asks to reach, on its card
under **Marketplace**. Then open **Parcels → Courier settings** and fill in the
account of each courier you work with:

- **Sameday:** the user and password of the API account. **Test account** is for
  one Sameday gives you for trying.
- **Cargus:** the API key (the subscription key of Cargus's developer portal), the
  user and the password. The pick-up point may stay empty: the first is used.
- **FAN Courier:** the client number, the user and the password.

### Sending a parcel

On an order, press **Give to a courier** and choose which. The rest may stay empty:

- **Collect the order's total at delivery** is for an order not paid yet.
- **Locker:** empty sends it to the buyer's door.
- **Weight:** empty adds up the weights of the products, in kilograms, or takes one
  kilogram if they have none.
- **Phone:** needed when the order has none.

A moment later the parcel has its AWB, and **Open the label** gives the PDF to
print. A label belongs to whoever brought it; a colleague presses **Get the label**.

Pressing **Give to a courier** again shows the same parcel. If making the AWB
failed, open the parcel, read **What went wrong**, correct it, and press again: the courier is asked
first whether it has the AWB already, so a second one is not made.

If the courier did not answer, its AWB may exist. Another courier is then refused
until you either try again with the first, or look in its account, cancel the AWB
there, and press **The AWB was cancelled**.

If you cancel an AWB in the courier's account, press **The AWB was cancelled** on
the parcel, and then send it again.

### What happens next

Every few hours the courier is asked where the parcel is, for 30 days. **Where is
it?** asks now.

- Taken by the courier: the order becomes shipped.
- Delivered: the order becomes delivered. If cash was collected, Sameday and FAN
  Courier say it surely enough for the order to become paid. Cargus says it only in
  words, so there you press **The money came** on the order once you have the cash.
- **Came back**, or the buyer refused it: the order stays shipped, for you to decide: send it again, cancel
  it if it was not paid, or refund it if it was. Cancelling puts the goods back in
  stock.

The buyer is not written to.

### The courier's price

What a buyer pays for delivery is the rate they chose, from the zones in the
**Delivery** tab. A rate of the type **The courier's price** is asked of the courier
instead:

1. Open the zone, add a rate, and choose the type and the **Courier**.
2. **Price** is what the buyer pays when the courier does not answer, so do not
   leave it at zero.
3. **Free above** still makes the delivery free from that amount.

The shop's site asks for the price before the order (see below). An order made in
Studio takes the rate's own price. The courier's price is taken without VAT, and
the VAT of a delivery comes from your tax rules, as for the other rates. Sameday
does not say whether its price holds VAT: compare one with your contract.

The **Couriers' prices** tab shows what was asked and what came back, or why a
price did not come. A price is good for six hours. The ones that expired over a day
ago are deleted as new ones come.

### Lockers

In the **Lockers** tab, press **Bring a town's lockers**. They can then be chosen
on an order.

## For the shop's site

The site's server uses an API key; keep the key off the buyer's browser, because
whoever holds it can read the orders. Its scopes:

| Collection | Actions |
| --- | --- |
| `$ext:ecommerce/store` | `checkout`, `startPayment` |
| `products`, `ec_tax_rules` | `read` |
| `ec_products` | `read`, `update` |
| `ec_orders` | `read`, `create`, `update` |
| `ec_order_items` | `create` |
| `ec_order_series` | `read`, `create`, `update` |
| `ec_payments` | `read`, `create` |

Add `ec_product_variants`, `ec_coupons` and `ec_abandoned_carts` (`read`,
`update`), and `ec_shipping_rates` and `ec_shipping_zones` (`read`), where the
shop uses them.

1. `POST /ext/ecommerce/store/actions/checkout` with the buyer and the `lines`
   makes the order.
2. `POST /ext/ecommerce/store/actions/startPayment` with `order_id`, `provider`
   (`stripe` or `netopia`) and `return_url`, the page the buyer comes back to,
   answers a payment in the state `starting`.
3. Read `/api/data/ec_payments/<id>` every second or so until its state is `open`,
   and send the buyer to `pay_url`. `failed` says why in `error`.
4. When the buyer is back, read the payment again. Coming back does not mean it was
   paid: only the state `paid` does.

For delivery to a locker, add the action `findLockers` to the key's first scope,
and `read` on `ec_lockers`:

1. `POST …/actions/findLockers` with `courier` (`sameday`, `cargus` or
   `fancourier`), `town` and `county` answers a `town_key` and whether the list is
   `ready`. When it is not, ask again after a second or two.
2. Read `/api/data/ec_lockers`, filtered by `courier`, `town_key` and `is_active`,
   and let the buyer choose.
3. Give `checkout` the locker's id as `locker_id`, and the buyer's phone as
   `shipping_phone`.

For a rate of the type `courier`, add the action `askDeliveryPrice` to the key's
first scope, and `read` and `create` on `ec_delivery_quotes`:

1. `POST …/actions/askDeliveryPrice` with `shipping_rate_id`, the `lines`,
   `shipping_city`, `shipping_region` and, for a locker, `locker_id`. Set
   `cash_on_delivery` when the courier is to collect the money.
2. Read `/api/data/ec_delivery_quotes/<id>` every second or so until its state is
   `ready`, and show its `price`, which is without VAT. When it is `failed`, or does
   not come in half a minute, show the rate's own price.
3. Give `checkout` the same rate and address, and the quote's id as `quote_id`. A
   price that is too old, for another place, or for a lighter cart is refused with
   `delivery_quote`: ask again.
