# Partners and products

One record for each customer and supplier, and one for each product and service.
The other extensions (invoices, quotes, stock, till, shop, CRM) point at these
instead of keeping their own list.

- **Partners**: firms and people. The same record serves a firm that both buys from
  you and sells to you. Fill in the tax code and the address once: the documents
  take them from here.
- **Products and services**: the name, unit, price, currency and VAT rate that a new
  document line starts from. A size or a colour is a product of its own: say what
  it is a **Variant of**, and what sets it apart. It then has its own code, price and
  stock, and the shop shows it with the product it belongs to.

A document keeps the name, address and price it was issued with. Changing a record
here changes the next documents, never the old ones.

Stock is not kept here. It is in **Inventory**; the shop sells from there, or
keeps a count of its own.
