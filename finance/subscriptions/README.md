# Subscriptions

Customers who pay you every month, quarter or year, with what they used on top.

1. **Plans**: add a plan with its price, interval and trial days. If you bill usage,
   say what is measured, how much is included and the price of a unit over it.
2. **Subscribers → New subscriber**: the client and the plan.
3. **Record usage** as it happens, by hand or from your app.
4. **Issue invoice** bills the current period (the plan, the usage over what is
   included, and the difference from a change of plan) and moves to the next one.
5. **Mark paid** when the money came. **Payment failed** plans the next try, after 1,
   3, 7 and 14 days; after the last one the subscriber is past due.

**Change plan** takes effect now, and the difference goes on the next invoice.
**Cancel at period end** lets them use what they paid for; **Cancel now** does not.

## What it does not do

- No card is charged from here.
- **Issue invoice** is pressed by a person, or called from a flow; it does not run by
  itself.
- These are its own invoices, without a fiscal number. The one for the client is made
  in **Invoicing**.
