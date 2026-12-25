// @bun
// engine/actions.ts
var refuse = (message, code, status) => {
  throw Object.assign(new Error(message), { code, status });
};
var addFile = async (input, host) => {
  const { collection_id, file } = input;
  if (!await host.collections.read("media_collections", collection_id)) {
    refuse("Media collection not found.", "not_found", 404);
  }
  const stored = await host.files.read(file);
  const { records } = await host.collections.list("media_collection_files", {
    filter: { collection_id },
    sort: "sort_order",
    order: "desc",
    limit: 1
  });
  const row = await host.collections.insert("media_collection_files", {
    collection_id,
    file_id: stored.id,
    file: { id: stored.id, name: stored.name, size: stored.size, type: stored.contentType },
    sort_order: records[0] ? Number(records[0].sort_order) + 1 : 0
  });
  return { id: row.id };
};
var placeFile = async (input, host) => {
  const { id, sort_order } = input;
  await host.collections.update("media_collection_files", id, { sort_order });
  return { id };
};
var mediaActions = { addFile, placeFile };

// engine/index.ts
var extension = {
  name: "content/media",
  category: "content",
  mountStrategy: "subapp",
  actions: mediaActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
