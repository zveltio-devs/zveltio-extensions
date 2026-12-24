import type { ActionHost, ExtensionAction } from '@zveltio/sdk/extension';
import { REFERENCE } from './reference.js';

type Row = Record<string, unknown>;

/** A key's value as one string; a stored date comes back with a time. */
const keyOf = (row: Row, key: string[]) =>
  JSON.stringify(key.map((k) => String(row[k]).replace(/^(\d{4}-\d\d-\d\d)T.*/, '$1')));

/** The stored rows whose first key field is one of `rows`' own, by their whole key. */
async function stored(host: ActionHost, collection: string, key: string[], rows: Row[]) {
  const found = new Map<string, unknown>();
  const page = await host.collections.list(collection, {
    filter: { [key[0]]: { in: [...new Set(rows.map((r) => r[key[0]]))] } },
    limit: 500,
    sort: 'id',
    count: 'none',
  });
  for (const row of (page.records as Row[]) ?? []) found.set(keyOf(row, key), row.id);
  return found;
}

/**
 * Write the reference rows (`reference.ts`) as the caller. A row the unit
 * already has is left as it is, edits included, so running it again adds only
 * what is missing. One transaction: a refused row leaves none.
 */
const seed: ExtensionAction = async (_input, host) => {
  const ids = new Map<string, unknown>();
  let created = 0;
  let kept = 0;
  for (const { collection, key, rows } of REFERENCE) {
    const named = rows.map(({ _key, ...row }) => ({
      name: _key as string | undefined,
      row: Object.fromEntries(
        Object.entries(row).map(([k, v]) => [
          k,
          typeof v === 'string' && v.startsWith('@') ? ids.get(v.slice(1)) : v,
        ]),
      ) as Row,
    }));
    const have = await stored(host, collection, key, named.map((n) => n.row));
    for (const { name, row } of named) {
      let id = have.get(keyOf(row, key));
      if (id === undefined) {
        ({ id } = await host.collections.insert(collection, row));
        created++;
      } else {
        kept++;
      }
      if (name) ids.set(name, id);
    }
  }
  return { created, kept };
};

export const ansvsaActions: Record<string, ExtensionAction> = { seed };
