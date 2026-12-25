import { ActionRefusal, type ExtensionAction } from '@zveltio/sdk/extension';

// Every row comes from the data API as the caller (`host.collections.list`,
// `"*"` in the action's `reads`, ADR 0047): the caller's grants, row policies,
// extension alters, entity access and column permissions decide what is
// exported. Nothing here decides who may export what. The export is the one
// file the request's `$files.write` names (ADR 0052); the engine audits the
// action run itself.

type Row = Record<string, unknown>;
type Input = {
  collection: string;
  format?: 'json' | 'csv' | 'ndjson';
  filter?: string;
  fields?: string;
  limit?: number;
  sort?: string;
  order?: 'asc' | 'desc';
};

/** The data API's own page ceiling. */
const PAGE = 500;
const TYPES = {
  json: 'application/json',
  csv: 'text/csv',
  ndjson: 'application/x-ndjson',
} as const;

/** A cell starting with one of these runs as a formula when a spreadsheet opens the file. */
const FORMULA_START = /^[=+\-@\t\r]/;
/** `-3.5`, `+2`, `1e9`: values a spreadsheet should still read as numbers. */
const NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/**
 * One quoted CSV cell a spreadsheet will not execute: text that would start a
 * formula (`=HYPERLINK(...)`, a DDE call) gets a leading `'`, the engine's
 * `csvCell` rule; a genuine number keeps its sign.
 */
const cell = (v: unknown) => {
  const raw =
    v === null || v === undefined
      ? ''
      : v instanceof Date
        ? v.toISOString()
        : typeof v === 'object'
          ? JSON.stringify(v)
          : String(v);
  const safe = FORMULA_START.test(raw) && !NUMERIC.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

function toCsv(rows: Row[], header: string[]): string {
  const cols = header.length ? header : [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return (
    [cols.map(cell).join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join(
      '\n',
    ) + '\n'
  );
}

const exportRows: ExtensionAction = async (input, host) => {
  const {
    collection,
    format = 'json',
    filter,
    fields,
    limit = 1000,
    sort,
    order = 'asc',
  } = input as Input;
  if (!host.files) throw new Error('This engine gives actions no host.files.');
  // Offset pages with an exact count, not the cursor: a cursor ends early on a
  // page entity access empties, and its keyset skips rows whose sort value
  // is null. `id` breaks ties, so no row repeats or vanishes between pages.
  const records: Row[] = [];
  let total = 0;
  for (let page = 1; records.length < limit; page++) {
    const body = (await host.collections.list(collection, {
      page,
      limit: PAGE,
      count: 'exact',
      sort: sort ?? 'id',
      order,
      ...(filter ? { filter } : {}),
    })) as { records: Row[]; pagination: { total?: number } };
    records.push(...body.records.slice(0, limit - records.length));
    total = body.pagination.total ?? 0;
    if (page * PAGE >= total) break;
  }
  const truncated = total > limit;
  const wanted =
    fields
      ?.split(',')
      .map((f) => f.trim())
      .filter(Boolean) ?? [];
  // A column the data API does not answer (a typo, or one this caller may not read) would be blank cells.
  const missing = records.length ? wanted.filter((f) => !records.some((r) => f in r)) : [];
  if (missing.length)
    throw new ActionRefusal(
      400,
      'unknown_field',
      `${collection} has no readable column named ${missing.join(', ')}.`,
    );
  const rows = wanted.length
    ? records.map((r) => Object.fromEntries(wanted.filter((f) => f in r).map((f) => [f, r[f]])))
    : records;

  const text =
    format === 'csv'
      ? // A BOM, so a spreadsheet reads the diacritics as UTF-8.
        `\uFEFF${toCsv(rows, wanted)}`
      : format === 'ndjson'
        ? rows.map((r) => JSON.stringify(r)).join('\n')
        : JSON.stringify({ collection, count: rows.length, truncated, records: rows });
  const bytes = new TextEncoder().encode(text);
  return { file: (await host.files.put(bytes, { contentType: TYPES[format] })).id };
};

export const exportActions: Record<string, ExtensionAction> = { export: exportRows };
