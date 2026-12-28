import { type ActionHost, ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';
import { toXlsxDateTime, writeXlsx, XLSX_MAX_TEXT, type XlsxCell } from '@zveltio/sdk/xlsx';

// Every row comes from the data API as the caller (`host.collections.list`,
// `"*"` in the action's `reads`, ADR 0047): the caller's grants, row policies,
// extension alters, entity access and column permissions decide what is
// exported. Nothing here decides who may export what. The export is the one
// file the request's `$files.write` names (ADR 0052); the engine audits the
// action run itself.

type Row = Record<string, unknown>;
type Input = {
  collection: string;
  format?: 'json' | 'csv' | 'xlsx' | 'ndjson';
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
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ndjson: 'application/x-ndjson',
} as const;

/** A cell starting with one of these runs as a formula when a spreadsheet opens the file. */
const FORMULA_START = /^[=+\-@\t\r]/;
/** `-3.5`, `+2`, `1e9`: values a spreadsheet should still read as numbers. */
const NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

const textOf = (v: unknown) =>
  v === null || v === undefined
    ? ''
    : v instanceof Date
      ? v.toISOString()
      : typeof v === 'object'
        ? JSON.stringify(v)
        : String(v);

/**
 * One quoted CSV cell a spreadsheet will not execute: text that would start a
 * formula (`=HYPERLINK(...)`, a DDE call) gets a leading `'`, the engine's
 * `csvCell` rule; a genuine number keeps its sign.
 */
const cell = (v: unknown) => {
  const raw = textOf(v);
  const safe = FORMULA_START.test(raw) && !NUMERIC.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

const columnsOf = (rows: Row[]) => [...new Set(rows.flatMap((r) => Object.keys(r)))];

function toCsv(rows: Row[], header: string[]): string {
  const cols = header.length ? header : columnsOf(rows);
  return (
    [cols.map(cell).join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join(
      '\n',
    ) + '\n'
  );
}

const NUMBERS = new Set(['number', 'integer', 'smallint', 'float', 'real', 'decimal', 'money']);
/** The data API's own instants, which no collection lists among its fields. */
const INSTANTS: Record<string, string> = { created_at: 'datetime', updated_at: 'datetime' };

/**
 * One Excel cell, by the type of its field: a number adds up and a date sorts.
 * A text of digits (a phone, a tax number) stays text, and so does a number
 * longer than the fifteen digits Excel keeps. A time is the clock of the
 * organization's time zone. Text in a workbook is never a formula.
 */
function excelCell(v: unknown, type: string | undefined, timeZone: string): XlsxCell {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v;
  const text = textOf(v);
  if (type && NUMBERS.has(type)) {
    const digits = text.replace(/^-?0*\.?0*|[eE].*$|\./g, '');
    return NUMERIC.test(text) && digits.length <= 15 ? Number(text) : text;
  }
  const year = Number(text.slice(0, 4));
  // The calendar of a workbook starts in 1900; an older date is its text.
  if (type === 'date' && /^\d{4}-\d\d-\d\d/.test(text) && year > 1900)
    return { date: text.slice(0, 10) };
  if (type === 'datetime' && year > 1900 && !Number.isNaN(Date.parse(text)))
    return toXlsxDateTime(text, timeZone);
  if (type === 'time' && /^\d\d:\d\d:\d\d$/.test(text)) return { time: text };
  return text;
}

const widthOf = (v: XlsxCell) =>
  v === null ? 0 : typeof v === 'object' ? ('dateTime' in v ? 19 : 10) : String(v).length;

async function toXlsx(
  rows: Row[],
  wanted: string[],
  collection: string,
  host: ActionHost,
): Promise<Uint8Array> {
  const { collections = [] } = (await host.collections.catalog?.()) ?? {};
  const fields = collections.find((c) => c.name === collection)?.fields ?? [];
  const types = new Map(fields.map((f) => [f.name, f.type]));
  const cols = wanted.length ? wanted : rows.length ? columnsOf(rows) : fields.map((f) => f.name);
  if (!cols.length) throw new ActionRefusal(400, 'nothing_to_export', 'There is no column to export.');
  const cells = rows.map((r) =>
    cols.map((c) => excelCell(r[c], types.get(c) ?? INSTANTS[c], host.timezone)),
  );
  for (const [i, c] of cols.entries()) {
    if (cells.some((r) => typeof r[i] === 'string' && (r[i] as string).length > XLSX_MAX_TEXT))
      throw new ActionRefusal(
        422,
        'text_too_long',
        `${c} holds a text longer than an Excel cell can (${XLSX_MAX_TEXT} characters). Export it as CSV, or name the fields without it.`,
      );
  }
  return writeXlsx(
    [
      {
        // Excel names a sheet with at most 31 characters.
        name: collection.slice(0, 31),
        columns: cols.map((c, i) => [
          c,
          // Wide enough for the first rows, with room for the filter's arrow, and never the whole screen.
          Math.min(
            50,
            Math.max(c.length + 3, ...cells.slice(0, 200).map((r) => widthOf(r[i] ?? null) + 2)),
          ),
        ]),
        rows: cells,
      },
    ],
    todayIn(host.timezone),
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

  const encode = (text: string) => new TextEncoder().encode(text);
  const bytes =
    format === 'xlsx'
      ? await toXlsx(rows, wanted, collection, host)
      : format === 'csv'
        ? // A BOM, so a spreadsheet reads the diacritics as UTF-8.
          encode(`\uFEFF${toCsv(rows, wanted)}`)
        : format === 'ndjson'
          ? encode(rows.map((r) => JSON.stringify(r)).join('\n'))
          : encode(JSON.stringify({ collection, count: rows.length, truncated, records: rows }));
  return { file: (await host.files.put(bytes, { contentType: TYPES[format] })).id };
};

export const exportActions: Record<string, ExtensionAction> = { export: exportRows };
