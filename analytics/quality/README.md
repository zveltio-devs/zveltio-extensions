# Data Quality

Looks through a collection for rows that seem wrong, and lists them.

1. **Data Quality → Scans → Run scan**. Write the name of the collection and choose
   what to look for: everything, duplicates, missing values, or numbers far from the
   others.
2. Choose the scan to see its problems, with the field and the rows of each.
3. Correct the rows in the collection. **Dismiss** a problem that is not one;
   **Dismiss all** does it for the whole scan.

A scan reads what the person who runs it may read, at most 10,000 rows. When there
are more, the scan says it did not read them all.

**Targets** say how many errors and warnings a collection may have.

The normalization check needs an AI provider that no extension offers today, so it
is listed as skipped. A scan changes nothing in your data.
