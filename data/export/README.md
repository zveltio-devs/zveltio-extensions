# Data Export

Saves a collection as a file: Excel or CSV for a spreadsheet, JSON or NDJSON for a program.

**Excel**, **CSV**, **JSON** or **NDJSON**: write the name of the collection and, if you want,
the fields, a filter, the order and the number of rows, at most 50,000.

In an Excel file, numbers and dates are real ones: they add up and sort. The first
row holds the names of the fields, so the same file can be changed and brought back
with Data Import. Times are on the clock of your organization's time zone. Excel
keeps fifteen digits of a number; a longer one is written as text.

You get what you may read: a row or a column you have no right to is not in the
file. For a copy of the whole server, use a backup, not this.
