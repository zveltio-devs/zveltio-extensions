import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testHost } from '@zveltio/sdk/testing';
import { ansvsaActions } from './actions';
import { REFERENCE } from './reference';

const setup = () => testHost({ dir: new URL('..', import.meta.url), actions: ansvsaActions });

const total = REFERENCE.reduce((n, r) => n + r.rows.length, 0);

describe('templates/ansvsa seed', () => {
  it('writes every reference row, its references pointing at stored rows', async () => {
    const host = setup();
    expect(await host.action('seed')).toEqual({ created: total, kept: 0 });
    expect(host.rows('ansvsa_counties')).toHaveLength(42);
    const brut = host.rows('ansvsa_unit_types').find((r) => r.code === 'BRUT');
    expect(host.rows('ansvsa_checklist_sections').every((r) => r.unit_type === brut?.id)).toBe(true);
    for (const row of REFERENCE.flatMap((r) => host.rows(r.collection))) {
      expect(row).not.toHaveProperty('_key');
      for (const v of Object.values(row)) {
        expect(v).not.toBeUndefined();
        expect(String(v).startsWith('@')).toBe(false);
      }
    }
  });

  it('run again adds only what is missing and keeps edits', async () => {
    const host = setup();
    await host.action('seed');
    host.rows('ansvsa_unit_types')[0].name = 'Edited';
    host.rows('ansvsa_counties').splice(0, 2);
    expect(await host.action('seed')).toEqual({ created: 2, kept: total - 2 });
    expect(host.rows('ansvsa_unit_types')[0].name).toBe('Edited');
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
