# Inventory

What you have in stock, where, and what it is worth. It needs **Partners and
products**, which holds the products.

1. **Warehouses**: add at least one.
2. **Products**: choose a product to keep in stock and its reorder point.
3. **Movements → New**, or **Move stock** on a product: goods in, goods out, a transfer
   to another warehouse, goods a customer returned, or a correction for what a count
   found over. You cannot take out more than there is.

## Buying

**New purchase order** → **Mark as sent** → **Receive all**, or **Receive** on a line
when the goods come in parts, with the batch and its expiry. What comes in raises the
stock and works out the average cost again. An order in another currency asks for the
exchange rate of the day, because stock is valued in lei.

Without an order, a supplier's invoice brings its goods in from **Supplier invoices**, with
**Into stock**.

## What to look at

- **Below the reorder point**, on Products;
- **Expired or expiring soon**, on Batches: 30 days, or as many as you say;
- **Stock value**, at average cost.

Goods leave at their average cost, or at the product's cost price while none came in at a
cost. **Accounting** posts that cost from here (607 = 371).

Movements are not edited: a mistake is put right with another movement. The till
(**Point of Sale**) takes from here, and so does the shop, from the warehouses
with **Supplies the shop** ticked.

A size or a colour is a product of its own, a variant of another in **Partners
and products**: it has its own stock and cost here.
