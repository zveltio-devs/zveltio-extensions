// The actions over the SDK's test host, which answers as the data API does.
import { describe, expect, it } from 'bun:test';
import { testHost } from '@zveltio/sdk/testing';
import { seed, uid } from '../../../testing/seed';
import { mediaActions as a } from './actions';

const file = { id: uid('f1'), name: 'photo.png', size: 3, type: 'image/png' };
const handed = { files: { read: [{ id: file.id, name: file.name, contentType: file.type, bytes: new Uint8Array(3) }] } };

function setup() {
  const host = testHost({ dir: new URL('..', import.meta.url), actions: a });
  return {
    host,
    collection_id: seed(host, 'media_collections', { name: 'A' }).id,
    files: () => host.rows('media_collection_files'),
  };
}

describe('addFile', () => {
  it('stores the file with its name, first in an empty collection', async () => {
    const { host, collection_id, files } = setup();
    const answer = await host.action('addFile', { collection_id, file: file.id }, handed);
    expect(files()).toMatchObject([{ collection_id, file_id: file.id, file, sort_order: 0 }]);
    // The answer carries no `file`: a front end would take it for one to open.
    expect(answer).toEqual({ id: files()[0]!.id });
  });

  it('puts the next file after the last one of its own collection', async () => {
    const { host, collection_id, files } = setup();
    for (const sort_order of [2, 7]) seed(host, 'media_collection_files', { collection_id, file_id: uid(`o${sort_order}`), file, sort_order });
    seed(host, 'media_collection_files', { collection_id: uid('another'), file_id: uid('x'), file, sort_order: 30 });
    await host.action('addFile', { collection_id, file: file.id }, handed);
    expect(files().at(-1)!.sort_order).toBe(8);
  });

  it('refuses a collection the caller cannot see', async () => {
    const { host, files } = setup();
    await expect(host.action('addFile', { collection_id: uid('other'), file: file.id }, handed)).rejects.toMatchObject({ status: 404 });
    expect(files()).toEqual([]);
  });
});

it('placeFile changes only the order', async () => {
  const { host, collection_id, files } = setup();
  const before = { ...seed(host, 'media_collection_files', { collection_id, file_id: file.id, file, sort_order: 0 }) };
  expect(await host.action('placeFile', { id: before.id, sort_order: 3 })).toEqual({ id: before.id });
  expect({ ...files()[0], updated_at: null }).toEqual({ ...before, sort_order: 3, updated_at: null });
});

describe('covers and tags', () => {
  function withFile() {
    const s = setup();
    const row = seed(s.host, 'media_collection_files', { collection_id: s.collection_id, file_id: file.id, file, sort_order: 0 }).id;
    return { ...s, row, tag_id: seed(s.host, 'media_tags', { name: 'T' }).id };
  }

  it('a file of the collection becomes its cover, and the cover is taken off', async () => {
    const { host, collection_id, row } = withFile();
    expect(await host.action('setCover', { id: row })).toEqual({ id: collection_id });
    expect(host.rows('media_collections')).toMatchObject([{ cover_file_id: file.id, cover: file }]);
    expect(await host.action('clearCover', { id: collection_id })).toEqual({ id: collection_id });
    expect(host.rows('media_collections')).toMatchObject([{ cover_file_id: null, cover: null }]);
    await expect(host.action('setCover', { id: uid('gone') })).rejects.toMatchObject({ status: 404 });
  });

  it('a file is tagged once, with its name', async () => {
    const { host, row, tag_id } = withFile();
    const tags = () => host.rows('media_file_tags');
    const first = await host.action('tagFile', { id: row, tag_id });
    expect(tags()).toMatchObject([{ file_id: file.id, file, tag_id }]);
    expect(first).toEqual({ id: tags()[0]!.id });
    expect(await host.action('tagFile', { id: row, tag_id })).toEqual(first);
    expect(tags()).toHaveLength(1);
    await expect(host.action('tagFile', { id: row, tag_id: uid('gone') })).rejects.toMatchObject({ status: 404 });
  });
});
