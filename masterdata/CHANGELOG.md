# Changelog

## 1.2.0 (2027-01-01)

- feat: a product has a tariff code (NC8), for the D406 and for e-Transport

## 1.1.1 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 1.1.0 (2026-12-28)

- feat: a product may be a variant of another (`variant_of`), with what sets it apart (`attributes`): each size or colour has a code, a barcode, a price and a stock of its own, everywhere a product is named. A product's page lists its variants

## 1.0.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 1.0.0 (2026-12-27)

- feat: one record per partner (a customer, a supplier or both) and one per product or service. CRM, Invoicing, Quotes, Subscriptions, Projects, Time tracking, Inventory, Point of sale, Traceability, the shop and Procurement point at these records instead of each keeping its own list
- a partner's tax ID is unique in the organization: a Romanian CUI is written in digits and its check digit is verified; a foreign one starts with its country code
- a product carries what is sold (code, barcode, unit, price, VAT) and no cost price: the cost stays in Inventory, under its own permissions
