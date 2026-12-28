# Data Import

Brings rows into a collection from an Excel, CSV, JSON or NDJSON file.

1. The collection must exist. The columns of the file are matched to its fields by
   name; when they differ, say which goes where (the mapping), as JSON.
2. **Import**: name the collection, then choose the file or paste the text. For CSV
   choose the separator. An Excel file is recognized by itself.
3. If a row is not valid, nothing is imported, and the answer says which rows and
   why, up to 100 of them. Correct the file and try again.

**From Excel** (`.xlsx`): the first sheet that is not hidden is read, with the titles
in its first row. A formula counts as its last result. Times are read on the clock of
your organization's time zone. An old `.xls` must be saved as `.xlsx` first.

At most 10,000 rows at once; split a larger file.

**Roll back** deletes what an import created, within seven days. It takes the rows
out even if they were changed since.

A mapping used often can be kept as a profile, through the API.
