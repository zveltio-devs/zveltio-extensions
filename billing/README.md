# Billing & Usage

For whoever sells access to their own app: the plans, each company's subscription
as Stripe reports it, and the usage recorded.

## First steps

1. **Available Plans**: add a plan with its price in cents, monthly or yearly, and
   the price ID it has in Stripe.
2. In Stripe, add a webhook endpoint at
   `https://<your site>/ext/billing/webhook/stripe`.
3. **Settings**: paste the endpoint's signing secret (`whsec_…`).
4. On an engine newer than 3.0.0-beta.155, let the notices from Stripe link a plan. An
   administrator opens **Collections**, `billing_subscriptions`, the **Schema** tab, and
   presses **Links to records the writer cannot see**, then **Permit**, on `plan_id`. Until then a
   subscription that has a plan is not recorded: its notice fails.

From then on a subscription made or changed in Stripe shows in the
**Subscription** tab by itself. A notice whose signature does not match is refused.

## What it does not do

- It opens no payment page and takes no card: people subscribe through Stripe.
- It does not measure by itself. The **Usage** tab shows what your app records
  through the API.
- The limits written on a plan are for your app to apply.

To bill your own customers from here, see **Subscriptions** or **Invoicing**.
