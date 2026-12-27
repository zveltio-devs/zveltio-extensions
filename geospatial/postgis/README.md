# PostGIS

Where things were, and when: a table of positions, shown as a list and on a map.

Your app or device records each position through the API: what it is about (its kind
and id), the point, the time and, if known, the accuracy, speed and heading. **Map**
shows the ones you may see.

Rows can be asked for around a point or inside a rectangle, through the data API.
The same works for any collection that has a location field.

The database must have the PostGIS extension. The history grows with every position,
and it says where people were: decide how long you keep it and who may read it.
