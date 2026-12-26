import employees from '../schema/collections/employees.json';
import details from '../schema/collections/employee_private.json';

// The file a company brings its people in: a CSV with one employee a row. A
// column is named by the field (`hire_date`) or by its label in any language
// the collections carry ("Data angajării"), so an export of these collections
// and a sheet somebody typed both read.

export type Row = Record<string, unknown>;
interface Field {
  name: string;
  type: string;
  label: string;
  options?: { values?: string[] };
  translations?: Record<string, { label?: string; values?: Record<string, string> }>;
}

/** What the actions set, or a sheet has no use for. */
const NOT_IN_A_FILE = ['user_id', 'end_date', 'status', 'avatar_url', 'employee_id', 'main_workplace'];
const FIELDS = ([...employees.fields, ...details.fields] as Field[]).filter((f) => !NOT_IN_A_FILE.includes(f.name));
const REQUIRED = ['first_name', 'last_name', 'email', 'hire_date'];

const key = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

/** Every name a column may have, and its field. */
export const COLUMNS = new Map<string, Field>();
for (const f of FIELDS) {
  const names = [f.name, f.name.replace(/_id$/, ''), f.label, ...Object.values(f.translations ?? {}).map((t) => t.label ?? '')];
  for (const n of names) if (n && !COLUMNS.has(key(n))) COLUMNS.set(key(n), f);
}

/** RFC 4180: a quoted cell may hold the separator, `""` and line breaks. */
function cells(text: string, separator: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === separator || c === '\n') {
      rows[rows.length - 1].push(cell.trim());
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  rows[rows.length - 1].push(cell.trim());
  return rows;
}

function choice(f: Field, text: string): string | undefined {
  const values = f.options?.values ?? [];
  return values.find(
    (v) => key(v) === key(text) || Object.values(f.translations ?? {}).some((t) => key(t.values?.[v] ?? '') === key(text)),
  );
}

/** A cell as its field stores it, or `undefined` for one it cannot be. */
function valueOf(f: Field, text: string): unknown {
  if (f.type === 'date') {
    const [, d, m, y] = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text) ?? [];
    const day = y ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : text.slice(0, 10);
    const at = new Date(`${day}T00:00:00Z`);
    return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === day ? day : undefined;
  }
  // "6,000" is six thousand to some and six to others: only two decimals or none.
  if (f.type === 'decimal') return /^\d+([.,]\d{1,2})?$/.test(text) ? Number(text.replace(',', '.')) : undefined;
  if (f.type === 'integer') return /^\d+$/.test(text) ? Number(text) : undefined;
  if (f.type === 'enum') return choice(f, text);
  return text;
}

/** The file's rows by field, each with its line in the sheet, and what is wrong with it. */
export function readPeople(text: string): { people: { line: number; values: Row }[]; problems: string[] } {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const head = clean.split('\n', 1)[0];
  const separator = [';', '\t', ','].reduce((a, b) => (head.split(b).length > head.split(a).length ? b : a));
  const [names, ...rows] = cells(clean, separator);
  const columns = names.map((n) => COLUMNS.get(key(n)));
  const problems = names.filter((n, i) => n && !columns[i]).map((n) => `the column "${n}" is not one of an employee's`);
  const found = columns.flatMap((f) => (f ? [f.name] : []));
  problems.push(...REQUIRED.filter((r) => !found.includes(r)).map((r) => `the column ${r} is missing`));
  problems.push(...found.filter((n, i) => found.indexOf(n) !== i).map((n) => `two columns are ${n}`));
  if (problems.length) return { people: [], problems };

  const people: { line: number; values: Row }[] = [];
  for (const [i, row] of rows.entries()) {
    if (!row.some(Boolean)) continue;
    const line = i + 2;
    const values: Row = {};
    for (const [c, f] of columns.entries()) {
      const cell = row[c] ?? '';
      if (!f || !cell) continue;
      const value = valueOf(f, cell);
      if (value === undefined) problems.push(`row ${line}: ${f.name} cannot be "${cell}"`);
      else values[f.name] = value;
    }
    for (const r of REQUIRED) if (!columns.some((f, c) => f?.name === r && row[c])) problems.push(`row ${line}: ${r} is empty`);
    people.push({ line, values });
  }
  return { people, problems };
}
