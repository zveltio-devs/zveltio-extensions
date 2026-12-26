// The actions over an in-memory data API and file store. Grants, the unique
// (collection, file) key and `host.files`' own checks are tested in the engine.
import { describe, expect, it } from 'bun:test';
import { mediaActions as a } from './actions';

type Row = Record<string, unknown>;

function fakeHost(files: Row[] = []) {
  const queries: unknown[] = [];
  const updates: unknown[] = [];
  const host = {
    collections: {
      read: async (_c: string, id: string) => (id === 'c1' ? { id } : null),
      list: async (_c: string, q: unknown) => {
        queries.push(q);
        return { records: [...files].sort((x, y) => Number(y.sort_order) - Number(x.sort_order)).slice(0, 1) };
      },
      insert: async (_c: string, data: Row) => {
        files.push(data);
        return { id: 'new', ...data };
      },
      update: async (c: string, id: string, data: Row) => {
        updates.push([c, id, data]);
        return { id, ...data, file: {} };
      },
    },
    files: {
      read: async (id: string) => ({
        id,
        name: 'photo.png',
        contentType: 'image/png',
        size: 3,
        bytes: new Uint8Array(3),
      }),
    },
  };
  return { host: host as never, files, queries, updates };
}

describe('addFile', () => {
  it('stores the file with its name, first in an empty collection', async () => {
    const { host, files, queries } = fakeHost();
    // The answer carries no `file`: a front end would take it for one to open.
    expect(await a.addFile!({ collection_id: 'c1', file: 'f1' }, host)).toEqual({ id: 'new' });
    expect(files).toEqual([
      {
        collection_id: 'c1',
        file_id: 'f1',
        file: { id: 'f1', name: 'photo.png', size: 3, type: 'image/png' },
        sort_order: 0,
      },
    ]);
    expect(queries).toEqual([{ filter: { collection_id: 'c1' }, sort: 'sort_order', order: 'desc', limit: 1 }]);
  });

  it('puts the next file after the last one', async () => {
    const { host, files } = fakeHost([{ sort_order: 2 }, { sort_order: 7 }]);
    await a.addFile!({ collection_id: 'c1', file: 'f2' }, host);
    expect(files.at(-1)!.sort_order).toBe(8);
  });

  it('refuses a collection the caller cannot see', async () => {
    const { host, files } = fakeHost();
    const refused = a.addFile!({ collection_id: 'other', file: 'f1' }, host);
    await expect(refused).rejects.toMatchObject({ status: 404 });
    expect(files).toEqual([]);
  });
});

it('placeFile changes only the order', async () => {
  const { host, updates } = fakeHost();
  expect(await a.placeFile!({ id: 'r1', sort_order: 3 }, host)).toEqual({ id: 'r1' });
  expect(updates).toEqual([['media_collection_files', 'r1', { sort_order: 3 }]]);
});

describe('covers and tags', () => {
  const file = { id: 'f1', name: 'photo.png', size: 3, type: 'image/png' };
  function host(tagged: Row[] = []) {
    const rows: Record<string, Row> = { r1: { id: 'r1', collection_id: 'c1', file_id: 'f1', file }, t1: { id: 't1' } };
    const writes: unknown[] = [];
    const collections = {
      read: async (_c: string, id: string) => rows[id] ?? null,
      list: async () => ({ records: tagged }),
      insert: async (c: string, data: Row) => (writes.push([c, data]), { id: 'new', ...data }),
      update: async (c: string, id: string, data: Row) => (writes.push([c, id, data]), { id, ...data }),
    };
    return { host: { collections } as never, writes };
  }

  it('a file of the collection becomes its cover, and the cover is taken off', async () => {
    const { host: h, writes } = host();
    expect(await a.setCover!({ id: 'r1' }, h)).toEqual({ id: 'c1' });
    expect(await a.clearCover!({ id: 'c1' }, h)).toEqual({ id: 'c1' });
    expect(writes).toEqual([
      ['media_collections', 'c1', { cover_file_id: 'f1', cover: file }],
      ['media_collections', 'c1', { cover_file_id: null, cover: null }],
    ]);
    await expect(a.setCover!({ id: 'gone' }, h)).rejects.toMatchObject({ status: 404 });
  });

  it('a file is tagged once, with its name', async () => {
    const { host: h, writes } = host();
    expect(await a.tagFile!({ id: 'r1', tag_id: 't1' }, h)).toEqual({ id: 'new' });
    expect(writes).toEqual([['media_file_tags', { file_id: 'f1', file, tag_id: 't1' }]]);
    const again = host([{ id: 'x' }]);
    expect(await a.tagFile!({ id: 'r1', tag_id: 't1' }, again.host)).toEqual({ id: 'x' });
    expect(again.writes).toEqual([]);
    await expect(a.tagFile!({ id: 'r1', tag_id: 'gone' }, h)).rejects.toMatchObject({ status: 404 });
  });
});
