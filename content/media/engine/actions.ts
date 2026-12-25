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

export const mediaActions: Record<string, ExtensionAction> = { addFile, placeFile };
