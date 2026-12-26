import { NAME } from '../client/query.js';

type Json = Record<string, unknown>;

/** A field of `collection` that is now called `to`. */
export type Rename = { collection: string; from: string; to: string };

export { NAME };

const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * `node` (a block, a list of blocks, or any value in one) with the renamed
 * field under its new name. A `{{field}}` belongs to the record drawn around
 * it: `record` names that record's collection, and a data block's template has
 * the block's own (the reading `client/bind.ts` gives a page).
 */
export function renameInBlocks(node: unknown, r: Rename, record: unknown): unknown {
  if (typeof node === 'string') {
    if (record !== r.collection) return node;
    // `from` passed NAME, so it holds nothing a pattern reads as syntax.
    return node.replace(new RegExp(`(\\{\\{\\s*)${r.from}(\\s*\\}\\})`, 'g'), `$1${r.to}$2`);
  }
  if (Array.isArray(node)) return node.map((v) => renameInBlocks(v, r, record));
  if (!isObject(node)) return node;
  if (node.type === 'collection_list' && isObject(node.content)) {
    return { ...node, content: renameInList(node.content, r, record) };
  }
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, renameInBlocks(v, r, record)]));
}

/** A data block's content: the columns, conditions, order and template it reads its collection with. */
function renameInList(content: Json, r: Rename, record: unknown): Json {
  const out: Json = Object.fromEntries(
    Object.entries(content).map(([k, v]) => [
      k,
      renameInBlocks(v, r, k === 'item_template' ? content.collection : record),
    ]),
  );
  if (content.collection !== r.collection) return out;
  const name = (v: unknown) => (typeof v === 'string' && v.trim() === r.from ? r.to : v);
  if (Array.isArray(out.fields)) {
    out.fields = out.fields.map((f) =>
      isObject(f)
        ? { ...f, ...('field' in f ? { field: name(f.field) } : 'name' in f ? { name: name(f.name) } : {}) }
        : name(f),
    );
  }
  if (typeof out.display_fields === 'string') {
    out.display_fields = out.display_fields
      .split(',')
      .map((f) => (f.trim() === r.from ? f.replace(r.from, r.to) : f))
      .join(',');
  }
  if ('filters' in out) out.filters = renameInFilters(out.filters, r);
  if ('sort_field' in out) out.sort_field = name(out.sort_field);
  return out;
}

function renameInFilters(filters: unknown, r: Rename): unknown {
  if (!Array.isArray(filters)) return filters;
  return filters.map((f) => (isObject(f) && f.field === r.from ? { ...f, field: r.to } : f));
}

/** The parts of a page (a draft row, or the content of a publication or a revision) that can name a field. */
export function renameInPage(page: Json, r: Rename): Json {
  const own = page.record_collection === r.collection;
  return {
    ...page,
    blocks: renameInBlocks(page.blocks, r, page.record_collection),
    // A record page that names no field is addressed by `slug` (`client/load.ts`).
    record_field: own && (page.record_field || 'slug') === r.from ? r.to : page.record_field,
    record_filter: own ? renameInFilters(page.record_filter, r) : page.record_filter,
  };
}
