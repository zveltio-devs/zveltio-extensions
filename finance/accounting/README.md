# Accounting

Double-entry books: the chart of accounts, entries, budgets, the reports, and the
Romanian VAT return (D300). Invoices, payments, tills,
expense reports and salaries post themselves.

## First steps

1. **Fiscal years**: add the current year.
2. **Chart of accounts**: add your accounts. The ones that documents need are added
   by the next step, with their names in the Romanian chart.
3. **Documents → Start and stop → Post documents from a day on**. Choose the day with
   your accountant. From that day the issued and supplier invoices, credit notes and
   payments are posted within minutes. Nothing before it is touched.
   **Post the cost of goods that leave the stock** posts 607 = 371 from Inventory, one
   entry a day, the day after. Tick it if you book what you buy for resale in 371, and
   choose 371 for those suppliers' invoices. Leave it off if you book them straight to 607.
   **Post what the tills sold** posts each session of **Point of Sale** when it is closed:
   the money, the income, and its VAT by rate, with the points customers used taken off.
   Leave it off if you book the Z report of your fiscal cash register instead.
   **Post what employees spent** posts each report of **Expenses** when it is approved, and
   what is paid back on it: 625, 623, 6022, 604 or 628 = 4281. Whether its VAT is taken
   back is read from the company details in **Invoicing**.
   **Post the approved salaries** posts a month of **Payroll** when it is approved, on its
   last day, and what was paid when it is marked as paid. It is one entry of totals,
   without names; in a firm of one or two people a salary can still be worked out from it.

## Every month

- **Documents → To check**: entries a person should look at. **It is right**, or
  **Choose the account**, which can also hold for the supplier's next invoices.
  Say there how much of its VAT is taken back: all, half (cars and their fuel and repairs,
  Cod fiscal art. 298) or none. The rest goes to 635, or into the cost of an asset or stock.
- An invoice for several accounts: open it, **Split by its lines**, then **Choose the
  account** of each part. A smaller amount divides a part in two. An invoice that is mostly
  for assets (class 2) is owed on 404, any other on 401.
- **Documents → Not posted**: what is missing, and why. A day whose goods have no cost
  names them: fill in their cost price in Inventory.
- A posted document that is deleted is taken back within a day, with a reversal.
- **Journal entries**: what no document covers, such as a loan. An entry is a draft
  until **Post entry**, and its debits equal its credits. A posted entry is not
  edited: **Void entry** writes its reversal.
  On a customer's or a supplier's account, opening balances included, give the line its
  partner: D406 reports what is owed by partner.
- **Reverse charge at 11%**: a supplier's invoice with reverse charge, or from another
  EU country, owes VAT at 21% unless you say 11% where you choose its account, for the
  whole of it or for one part.
- **Expense reports**: VAT on receipts is taken back by itself when it is all at 21% or
  11%, and half of it for fuel. It is right only where the receipt names your firm's tax
  code: they wait under **To check**. What the firm paid itself is on 473 until you book its
  line of the bank statement there.
- **Salaries**: 641 = 421, sick leave 6458 and 4382 = 423, meal vouchers 6422 = 5328, then
  what is withheld (4315, 4316, 444, 425 for advances, 427 for other deductions) and what
  the employer owes (646 = 436, 6451 = 4315, 6453 = 4316). They are taken as paid from the
  bank. The purchase of the vouchers, 5328, and the payments to the state are for you to
  book.
- **VAT by hand**: on the line of 4426 or 4427, choose what the VAT is for. A day at a till
  that does not post itself is sold, a receipt is bought, a customs declaration (DVI) is imported, with the customs value
  as its base. The VAT return and D406 then hold it.
- Money put in or taken from a drawer, and a drawer that does not hold what it should, are
  booked by hand. Meal vouchers wait on 473 until they are paid.
- **Recurring entries** make the same entry again; they can run by themselves.
- **Exchange rates**: an entry in another currency needs the rate of its day, and the
  end of a month the rate of its last banking day. What is owed or kept in another currency
  is then revalued by itself. If posting starts while invoices in another currency are
  unpaid, record also the rate their opening balance was drawn up at, and enter the
  opening balance of a currency account with its amount in that currency.
  **Take rates from the BNR** brings them by itself for the currencies you name, from a day
  on, each day soon after 13:00. A rate typed for a day stays. With no currency named, no
  more are brought.

**Reports** has the trial balance, profit and loss, balance sheet, and budget
against actual. **Close year**, when all is posted, closes it for good.

## The VAT return

1. **Tax reports → Details for returns**: who signs, and the period.
2. **Prepare the VAT return**, then open it. Look at **To check before filing** and at
   the documents behind each row.
3. **Balances and options** and **Change a row** are for what the documents do not
   say.
4. **Download** the XML, sign it and file it with ANAF yourself. Then **I filed it**,
   and later **ANAF's answer**.

ANAF's validator accepts the file, but none was filed for real yet. Have your
accountant check the entries and the first return.
