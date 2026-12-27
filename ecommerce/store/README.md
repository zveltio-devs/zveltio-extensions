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
   active. Only active products are sold.
3. **Delivery** tab: add a zone (the countries or regions it serves), then its
   rates.
4. **Orders** tab: take an order by phone here, or let the site do it. Prices,
   taxes, delivery and coupons are worked out by the shop, never by the buyer's
   browser, and the stock goes down with the order.

An order moves pending, processing, shipped, delivered. **Cancel** puts the goods
back in stock. **Refund** is for an order that was paid; say whether the goods
came back fit to sell. **Keep as partner** ties the order to a partner, so it can
be invoiced.

Taxes: each product has its own VAT rate. A line in **Tax rules** replaces it for
a country or a region, for goods, digital products or delivery.

## Card payments

Neither provider was tried with a real account yet. Make a small payment and give
it back before you rely on it.

First, on the store's card under **Extensions**, approve the addresses it asks to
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
- **NETOPIA:** give it back in the NETOPIA account. Its notice then marks the
  payment and the order.
- Always the whole payment. A part of it is given back in the provider's account,
  and does not change the order here.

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
