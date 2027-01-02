import { fromXlsxDateTime, readXlsx, type XlsxCell } from '@zveltio/sdk/xlsx';

/** What a workbook may unpack to: the size a text may have. */
const MAX_BYTES = 104_857_600;

/** A number as its digits: `1e-7` is not what a text or an amount field takes. */
const digits = (n: number) => (/e/.test(String(n)) ? n.toFixed(20).replace(/\.?0+$/, '') : String(n));

/**
 * A cell as the text a CSV would hold, which the data API reads by the type of
 * the field: the same digits are an amount in one field and a phone in another.
 */
function textOf(cell: XlsxCell | undefined, timeZone: string): string | null {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'string') return cell.trim() || null;
  if (typeof cell === 'number') return digits(cell);
  if (typeof cell === 'boolean') return String(cell);
  if ('date' in cell) return cell.date;
  if ('time' in cell) return cell.time;
  return fromXlsxDateTime(cell.dateTime, timeZone);
}

/**
 * The rows of a workbook's first sheet, by the titles in its first row that is
 * not blank. A blank row and a column with no title are left out.
 */
export async function parseExcel(
  bytes: Uint8Array,
  timeZone: string,
): Promise<Record<string, string | null>[]> {
  const table = (await readXlsx(bytes, { maxBytes: MAX_BYTES }))
    .map((r) => r.map((c) => textOf(c, timeZone)))
    .filter((r) => r.some((c) => c !== null));
  const [titles, ...rows] = table;
  if (!titles) return [];
  return rows.map((r) =>
    Object.fromEntries(titles.flatMap((t, i) => (t === null ? [] : [[t, r[i] ?? null]]))),
  );
}
