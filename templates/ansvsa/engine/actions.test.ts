import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ansvsaActions } from './actions';
import { REFERENCE } from './reference';

type Row = Record<string, unknown>;

function fakeHost() {
  const db: Record<string, Row[]> = {};
  let n = 0;
  const host = {
    collections: {
      list: async (c: string, q: { filter: Record<string, { in: unknown[] }> }) => {
        const [[field, { in: values }]] = Object.entries(q.filter);
        return { records: (db[c] ?? []).filter((r) => values.includes(r[field])) };
      },
      insert: async (c: string, row: Row) => {
        const stored = { ...row, id: `id-${++n}` };
        // The data API answers a date with a time.
        if (stored.act_date) stored.act_date = `${stored.act_date}T00:00:00.000Z`;
        (db[c] ??= []).push(stored);
        return stored;
      },
    },
  };
  return { db, host: host as never };
}

const total = REFERENCE.reduce((n, r) => n + r.rows.length, 0);

describe('templates/ansvsa seed', () => {
  it('writes every reference row, its references pointing at stored rows', async () => {
    const { db, host } = fakeHost();
    expect(await ansvsaActions.seed({}, host)).toEqual({ created: total, kept: 0 });
    expect(db.ansvsa_counties).toHaveLength(42);
    const brut = db.ansvsa_unit_types.find((r) => r.code === 'BRUT');
    expect(db.ansvsa_checklist_sections.every((r) => r.unit_type === brut?.id)).toBe(true);
    for (const row of Object.values(db).flat()) {
      expect(row).not.toHaveProperty('_key');
      for (const v of Object.values(row)) {
        expect(v).not.toBeUndefined();
        expect(String(v).startsWith('@')).toBe(false);
      }
    }
  });

  it('run again adds only what is missing and keeps edits', async () => {
    const { db, host } = fakeHost();
    await ansvsaActions.seed({}, host);
    db.ansvsa_unit_types[0].name = 'Edited';
    db.ansvsa_counties.splice(0, 2);
    expect(await ansvsaActions.seed({}, host)).toEqual({ created: 2, kept: total - 2 });
    expect(db.ansvsa_unit_types[0].name).toBe('Edited');
  });

  it('names only collections and fields the extension declares', () => {
    for (const { collection, key, rows } of REFERENCE) {
      const file = join(import.meta.dir, `../schema/collections/${collection}.json`);
      const fields = JSON.parse(readFileSync(file, 'utf8')).fields.map((f: { name: string }) => f.name);
      for (const k of [...key, ...rows.flatMap((r) => Object.keys(r))]) {
        if (k !== '_key') expect(fields).toContain(k);
      }
    }
  });
});
