# Changelog

## 1.1.1 (2027-01-01)

- chore: its tests run on the test host of the SDK

## 1.1.0 (2027-01-01)

- feat: each line of a supplier's invoice can be tied to a product (**Product** on the line), with how many stock units one invoiced unit holds. It is remembered for that supplier's next invoices. A line typed by hand takes the product's SKU
- feat: **Into stock** brings an invoice's goods into Inventory (5.2.0), each line once, at their cost in lei. It refuses goods already received on the purchase order the invoice names

## 1.0.5 (2026-12-31)

- chore: leaves out what the engine no longer reads; needs engine 3.0.0-beta.155 or newer

## 1.0.4 (2026-12-28)

- fix: an invoice read from a file takes its id at ANAF when its e-Factura arrives through SPV, instead of staying listed as a problem. What a person changed on it, its supplier among them, stays

## 1.0.3 (2026-12-27)

- docs: a user's guide, `README.md`

## 1.0.2 (2026-12-27)

- requires engine 3.0.0-beta.154. On beta.153 with Valkey, two invoices from the same new supplier in one run made the hourly job fail: a list inside a job could miss a record the job had just written

## 1.0.1 (2026-12-27)

- chore: the VAT sum converts its amounts explicitly, as the engine's gate asks; no result changes

## 1.0.0 (2026-12-27)

- feat: supplier invoices. The e-Facturi that e-Factura RO receives through SPV are recorded by themselves every hour, with their lines, VAT by rate and credit notes, as the supplier wrote them
- each is tied to the shared partner by tax code; a supplier met for the first time becomes a partner
- an e-Factura saved from SPV can be read from its file, and an invoice from abroad or on paper entered by hand. When the e-Factura of an invoice typed by hand arrives, it completes that one and does not make a second
- an invoice is checked, approved, then paid, in full or in parts; a refused one keeps the reason
- an e-Factura that cannot be recorded is listed with what went wrong
