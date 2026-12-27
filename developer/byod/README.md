# BYOD Import

Shows the runs of `zveltio adopt`, the command that brings a database you already
have into Zveltio.

Nothing is started from this page. On the server, `zveltio adopt` reads the other
database, which it never writes to, and makes the collections, the accounts and the
rows here. Each run then shows in **Adopt runs**, with what it did and what it could
not.

The other tables it keeps (source keys, fingerprints) let a second run bring only
what changed. Do not edit them.
