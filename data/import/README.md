# Data Import

Brings rows into a collection from a CSV, JSON or NDJSON file.

1. The collection must exist. The columns of the file are matched to its fields by
   name; when they differ, say which goes where (the mapping), as JSON.
2. **Import**: name the collection, then choose the file or paste the text. For CSV
   choose the separator.
3. If a row is not valid, nothing is imported, and the answer says which rows and
   why, up to 100 of them. Correct the file and try again.

At most 10,000 rows at once; split a larger file.

**Roll back** deletes what an import created, within seven days. It takes the rows
out even if they were changed since.

A mapping used often can be kept as a profile, through the API.
