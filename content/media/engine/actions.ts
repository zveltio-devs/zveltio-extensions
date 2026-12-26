import type { ExtensionAction } from '@zveltio/sdk/extension';

const refuse = (message: string, code: string, status: number): never => {
  throw Object.assign(new Error(message), { code, status });
};

/**
 * Add a stored file at the end of a media collection. The file is one the
 * request hands in `$files.read`, so the caller can read it; the row keeps its
 * name, size and type beside its id, which is what a screen shows and opens.
 */
const addFile: ExtensionAction = async (input, host) => {
  const { collection_id, file } = input as { collection_id: string; file: string };
  if (!(await host.collections.read('media_collections', collection_id))) {
    refuse('Media collection not found.', 'not_found', 404);
  }
  const stored = await host.files!.read(file);
  const { records } = (await host.collections.list('media_collection_files', {
    filter: { collection_id },
    sort: 'sort_order',
    order: 'desc',
    limit: 1,
  })) as { records: { sort_order: number }[] };
  const row = await host.collections.insert('media_collection_files', {
    collection_id,
    file_id: stored.id,
    file: { id: stored.id, name: stored.name, size: stored.size, type: stored.contentType },
    sort_order: records[0] ? Number(records[0].sort_order) + 1 : 0,
  });
  // Not the row: a `file` in an action's answer hands the caller a file to open.
  return { id: row.id };
};

/** Give a file of a media collection another place in its order. */
const placeFile: ExtensionAction = async (input, host) => {
  const { id, sort_order } = input as { id: string; sort_order: number };
  await host.collections.update('media_collection_files', id, { sort_order });
  return { id };
};

/** A file of a media collection, as its row there holds it. */
async function collectionFile(host: Parameters<ExtensionAction>[1], id: string) {
  const row = await host.collections.read('media_collection_files', id);
  return row ?? refuse('File not found in the media collection.', 'not_found', 404);
}

/** Show one of a collection's own files as its cover. */
const setCover: ExtensionAction = async (input, host) => {
  const row = await collectionFile(host, (input as { id: string }).id);
  const id = String(row.collection_id);
  await host.collections.update('media_collections', id, { cover_file_id: row.file_id, cover: row.file ?? null });
  return { id };
};

const clearCover: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  await host.collections.update('media_collections', id, { cover_file_id: null, cover: null });
  return { id };
};

/** Put a tag on a file of a media collection; a tag it already carries is left as it is. */
const tagFile: ExtensionAction = async (input, host) => {
  const { id, tag_id } = input as { id: string; tag_id: string };
  const { file_id, file } = await collectionFile(host, id);
  if (!(await host.collections.read('media_tags', tag_id))) refuse('Tag not found.', 'not_found', 404);
  const { records } = (await host.collections.list('media_file_tags', { filter: { file_id, tag_id }, limit: 1 })) as { records: { id: string }[] };
  if (records[0]) return { id: records[0].id };
  const row = await host.collections.insert('media_file_tags', { file_id, file: file ?? null, tag_id });
  return { id: row.id };
};

export const mediaActions: Record<string, ExtensionAction> = { addFile, placeFile, setCover, clearCover, tagFile };
