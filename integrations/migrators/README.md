# Data Migrators

Brings your data from HubSpot, Notion or Airtable into a collection.

1. On the extension's card in **Marketplace**, approve the addresses it asks to
   reach.
2. In the other program, make a token that can read your data. For Notion, also share
   the pages with the integration.
3. **Connections → create**: the source and the token, then **Refresh objects** to see
   what can be brought.
4. **Fetch rows** of one object, at most 1,000 at once. They wait under **Fetches**,
   where you can look at them.
5. Make the collection, if it does not exist, then **Import into collection** and say
   which column goes into which field.

An import brings every row or none. The other program is only read.

It copies the values of the fields, not files, and a link to another record comes as
the source writes it. Once done, delete the connection and take the token back in the other program.
