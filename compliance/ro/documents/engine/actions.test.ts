// The register's actions over an in-memory data API that answers like the
// engine's: `expect` refuses a stale write with `precondition_failed`, and a
// unique key refuses a second row. What the data API checks is tested in the
// engine; this proves what the actions ask of it and what they write.
import { describe, expect, it } from 'bun:test';
import { nums, uid } from '../../../../testing/seed';
import { testHost, type TestHostOptions } from '@zveltio/sdk/testing';
import { documentsActions as a } from './actions';

type Row = Record<string, unknown>;

function fakeHost(rows: Record<string, Row[]> = {}, beforeWrite?: TestHostOptions['beforeWrite']) {
  const host = testHost({ dir: new URL('..', import.meta.url), actions: a, rows, timezone: 'Europe/Bucharest', beforeWrite });
  return { host, rows: host.rows };
}

const year = new Date().getFullYear();

describe('create', () => {
  it('numbers each type from its own series, and keeps a number it is given', async () => {
    const { host } = fakeHost();
    const one = await host.action('create', { type: 'contract', date: '2026-11-02', title: 'A' });
    const two = await host.action('create', { type: 'contract', date: '2026-11-02', title: 'B' });
    const pv = await host.action('create', { type: 'pv', date: '2026-11-02', title: 'C' });
    const own = await host.action('create', { type: 'nir', number: 'X-1', date: '2026-11-02', title: 'D' });
    const blank = await host.action('create', { type: 'nir', number: '', date: '2026-11-02', title: 'E' });
    expect([one.number, two.number, pv.number, own.number, blank.number]).toEqual([`CTR-${year}-0001`, `CTR-${year}-0002`, `PV-${year}-0001`, 'X-1', `NIR-${year}-0001`]);
    await expect(host.action('create', { type: 'contract', number: `CTR-${year}-0009`, date: '2026-11-02', title: 'F' })).rejects.toMatchObject({ code: 'number_reserved' });
  });
});

describe('series', () => {
  it('a first claim of the year that loses the race is refused, not retried on an aborted transaction', async () => {
    // Another request's claim lands between this one's read and its insert.
    const { host } = fakeHost({}, (w) => {
      if (w.op === 'insert' && w.collection === 'ro_document_series') throw Object.assign(new Error('duplicate'), { code: 'unique_violation' });
    });
    await expect(host.action('create', { type: 'pv', date: '2026-11-02', title: 'A' })).rejects.toMatchObject({ code: 'series_busy' });
  });
});

describe('edit and restore', () => {
  it('keep the replaced text as a version, and only on a draft', async () => {
    const { host, rows } = fakeHost();
    const d = await host.action('create', { type: 'contract', date: '2026-11-02', title: 'A', content: 'v1' });
    await host.action('edit', { id: d.id, content: 'v2' });
    await host.action('restore', { id: d.id, version: 1 });
    expect(rows('ro_documents')[0]).toMatchObject({ content: 'v1', version_number: 3 });
    expect(rows('ro_document_versions').map((v) => [v.version, v.content])).toEqual([[1, 'v1'], [2, 'v2']]);

    await host.action('sign', { id: d.id });
    await expect(host.action('edit', { id: d.id, content: 'v3' })).rejects.toMatchObject({ code: 'document_not_draft' });
    await expect(host.action('restore', { id: d.id, version: 1 })).rejects.toMatchObject({ code: 'document_not_draft' });
    await expect(host.action('restore', { id: uid('nope'), version: 1 })).rejects.toMatchObject({ code: 'document_not_found' });
  });
});

describe('parties', () => {
  it('are rows of the document, replaced as a whole and only on a draft', async () => {
    const { host, rows } = fakeHost();
    const other = await host.action('create', { type: 'pv', date: '2026-11-02', title: 'B', parties: [{ name: 'Gama', role: 'client' }] });
    const d = await host.action('create', { type: 'contract', date: '2026-11-02', title: 'A', parties: [{ name: 'Alfa', role: 'prestator' }, { name: 'Beta', cui: '1', role: 'client' }] });
    const names = () => rows('ro_document_parties').filter((p) => p.document_id === d.id).map((p) => [p.position, p.name]);
    expect(names()).toEqual([[0, 'Alfa'], [1, 'Beta']]);
    expect(rows('ro_documents')[1].parties).toBeNull();
    await host.action('edit', { id: d.id, title: 'A2' });
    expect(names()).toHaveLength(2);
    await host.action('edit', { id: d.id, parties: [{ name: 'Delta', role: 'client' }] });
    expect(names()).toEqual([[0, 'Delta']]);
    expect(rows('ro_document_parties').filter((p) => p.document_id === other.id)).toHaveLength(1);
    await host.action('sign', { id: d.id });
    await expect(host.action('edit', { id: d.id, parties: [] })).rejects.toMatchObject({ code: 'document_not_draft' });
    expect(names()).toHaveLength(1);
  });
});

describe('sign, archive, remove', () => {
  it('a signature names the author; a signed document is not signed again or removed', async () => {
    const { host, rows } = fakeHost();
    const d = await host.action('create', { type: 'pv', date: '2026-11-02', title: 'A' });
    rows('ro_documents')[0].created_by = 'u1';
    await host.action('sign', { id: d.id });
    expect(rows('ro_documents')[0].status).toBe('signed');
    expect(nums(rows('ro_document_signatures'))).toMatchObject([{ document_id: d.id, document_author: 'u1', signed_version: 1 }]);
    await expect(host.action('sign', { id: d.id })).rejects.toMatchObject({ code: 'document_not_draft' });
    await expect(host.action('remove', { id: d.id })).rejects.toMatchObject({ code: 'document_not_draft' });
    await host.action('archive', { id: d.id });
    await expect(host.action('archive', { id: d.id })).rejects.toMatchObject({ code: 'document_archived' });
  });

  it('a draft is removed', async () => {
    const { host, rows } = fakeHost();
    const d = await host.action('create', { type: 'pv', date: '2026-11-02', title: 'A' });
    await host.action('remove', { id: d.id });
    expect(rows('ro_documents')).toEqual([]);
  });
});
