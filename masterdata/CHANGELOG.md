# Changelog

## 1.0.1 (2026-12-27)

- docs: a user's guide, `README.md`

## 1.0.0 (2026-12-27)

- feat: one record per partner (a customer, a supplier or both) and one per product or service. CRM, Invoicing, Quotes, Subscriptions, Projects, Time tracking, Inventory, Point of sale, Traceability, the shop and Procurement point at these records instead of each keeping its own list
- a partner's tax ID is unique in the organization: a Romanian CUI is written in digits and its check digit is verified; a foreign one starts with its country code
- a product carries what is sold (code, barcode, unit, price, VAT) and no cost price: the cost stays in Inventory, under its own permissions
