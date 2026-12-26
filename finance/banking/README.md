# Banking

Bank accounts, their transactions, category rules, reconciliation and cash flow.

## Importing a statement

On an account, or on the Transactions tab with the account selected:

- **MT940**: the file the bank gives, as it is.
- **CSV**: every bank writes its own, so its format is described once, on the "CSV formats" tab, and chosen at each import.

A CSV format names the bank's columns, as they are written in the file (upper case and accents do not matter):

- the date and the description, always;
- the amount: one column with a minus for money out, or a column for money out and one for money in;
- the reference and the other party, if the bank gives them;
- how a date is written, which decimal sign the bank uses, and how the text is encoded. If the import says the file is not UTF-8, a Romanian, Hungarian or Polish bank usually writes Windows-1250.

The separator is found, and so is the row with the column names: the account's own lines above it are passed over, and so are the balance and the totals under the transactions. A description that goes on over the next rows is joined.

A line that cannot be read stops the import, and the answer names it. A transaction already imported is skipped, so statements may overlap. At most 3,000 transactions at once.

Not read: a bank that writes every amount without a minus and says credit or debit in a separate column.
