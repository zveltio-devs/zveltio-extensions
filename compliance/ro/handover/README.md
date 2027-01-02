# Accountant hand-over (Romania)

For a firm whose books are kept by an outside accountant. Once a month it puts
together, in one file, what is already in **Invoicing**, **Supplier invoices**
and **e-Factura**. Nothing is sent from here.

## Before the first month

- the firm's details, in **Invoicing → Company**; the tax code (CUI) is required;
- the accounts for receipts and payments, in **Accountant hand-over → Accounts**, if
  your accountant uses others than 5121 (bank), 5311 (cash) and 5125 (card).

## Each month

1. **Prepare a month**: the year and the month.
2. Open it and read **To check before handing over**: invoices still in draft, not yet
   accepted in e-Factura, entered by hand (send the paper too), and so on. Correct them
   where they are.
3. **Download** the ZIP and give it to the accountant. It is made from the documents as
   they are at that moment.

If an invoice arrives after its month was handed over, the next month says so: prepare
the earlier month again and send it once more.

## What is in the file

| | |
|---|---|
| `registre.xlsx` | invoices issued and received, receipts, payments, VAT by rate, what to check |
| `saga/F_….xml`, `I_….xml`, `P_….xml` | invoices, receipts and payments for SAGA C., menu *Import date* |
| `efactura/emise` | the XML of each invoice sent through e-Factura |
| `efactura/primite` | ANAF's archive of each invoice received |

The SAGA files follow the format in SAGA's own manual, but were not yet imported in SAGA:
have the accountant try the first month on a copy of the company.

It does not hold bank statements, cash register receipts, expense reports or the PDF of
an invoice.
