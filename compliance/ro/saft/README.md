# SAF-T RO (D406)

Makes the D406 file, monthly or quarterly, from what is already in **Accounting**.
A person signs it and files it: nothing is sent to ANAF from here.

## Before the first file

- the firm's details, in **Invoicing → Company**;
- the details for returns, in **Accounting → Tax reports → Details for returns**;
- the documents in the books: start posting them in **Accounting → Documents**.

If the books are not kept by the general chart of accounts (OMFP 1802/2014), choose the
chart in the same details for returns. Banks, other lenders and insurers have charts that
the postings of Accounting do not fit: no D406 is made for them here.

A product's **Tariff code (NC8)**, in Partners and products, is optional: without one the
file says 0, which ANAF takes.

## Each period

1. **New file**: the year, the month (for a quarter, its last one) and the period.
   Left empty, the period is the one of the VAT return.
2. Read **To check before filing**: documents not in the books yet, partners without
   a tax code or a town, VAT booked by hand, and so on. Correct them where they are,
   then **Work out again**.
3. **Download** the XML, attach it to ANAF's PDF, sign it and file it.
4. **I filed it**: write the number received. From here the file stays as it is; a
   correction is a new file for the same period.

## Fixed assets and stocks

They are files of their own, with the same steps 2 to 4.

- **File of a year's assets**: once a year, from **Assets**. It holds each asset with
  its value, its depreciation and what happened to it. Post the year's depreciation
  first, and give each asset its account and its classification code.
- **File of stocks**: only when ANAF asks for it, for the days it names, from
  **Inventory**. It holds each product in each warehouse, and every movement.

ANAF takes no empty file, so there is none when there is nothing to list. A
revaluation is in the file of assets as **Assets** keeps it; book it in Accounting by
hand. Goods that went out are all written as sold.

The files were accepted by ANAF's own validator, but none was filed for real yet. Have
your accountant look at the first one.
