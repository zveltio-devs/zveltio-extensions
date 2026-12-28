// A ZIP and the smallest Excel workbook that opens in Excel, LibreOffice and
// Google Sheets, with nothing but the web platform. A workbook is itself a ZIP.

export type Entry = { name: string; bytes: Uint8Array | string };

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const deflate = async (bytes: Uint8Array) =>
  new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

/** The archive of `entries`, dated `on` (`YYYY-MM-DD`). Names are UTF-8. */
export async function zip(entries: Entry[], on: string): Promise<Uint8Array> {
  const [y, m, d] = on.split('-').map(Number) as [number, number, number];
  const dos = ((y - 1980) << 9) | (m << 5) | d;
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let at = 0;
  const push = (to: Uint8Array[], size: number, name: Uint8Array, fill: (v: DataView) => void) => {
    const head = new Uint8Array(size + name.length);
    fill(new DataView(head.buffer));
    head.set(name, size);
    to.push(head);
    return head.length;
  };
  for (const e of entries) {
    const name = new TextEncoder().encode(e.name);
    const raw = typeof e.bytes === 'string' ? new TextEncoder().encode(e.bytes) : e.bytes;
    const packed = await deflate(raw);
    // What does not get smaller (an archive in the archive) is kept as it is.
    const stored = packed.length >= raw.length;
    const data = stored ? raw : packed;
    const common = (v: DataView, o: number) => {
      v.setUint16(o, 20, true);
      v.setUint16(o + 2, 0x0800, true);
      v.setUint16(o + 4, stored ? 0 : 8, true);
      v.setUint16(o + 8, dos, true);
      v.setUint32(o + 10, crc32(raw), true);
      v.setUint32(o + 14, data.length, true);
      v.setUint32(o + 18, raw.length, true);
      v.setUint16(o + 22, name.length, true);
    };
    const offset = at;
    at += push(parts, 30, name, (v) => {
      v.setUint32(0, 0x04034b50, true);
      common(v, 4);
    });
    parts.push(data);
    at += data.length;
    push(central, 46, name, (v) => {
      v.setUint32(0, 0x02014b50, true);
      v.setUint16(4, 20, true);
      common(v, 6);
      v.setUint32(42, offset, true);
    });
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, entries.length, true);
  v.setUint16(10, entries.length, true);
  v.setUint32(12, size, true);
  v.setUint32(16, at, true);
  const out = new Uint8Array(at + size + 22);
  let o = 0;
  for (const p of [...parts, ...central, end]) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Text as XML content or an attribute: the five signs, and none of the characters XML 1.0 has no place for. */
export const esc = (v: unknown) =>
  String(v ?? '')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: these are what is taken out
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** A number and a `YYYY-MM-DD` date (`{ date }`) are cells of their kind; text is never a formula. */
export type Cell = string | number | { date: string } | null;
export type Sheet = { name: string; columns: [title: string, width: number][]; rows: Cell[][] };

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const letter = (i: number): string => (i > 25 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

function sheetXml(s: Sheet): string {
  const cell = (v: Cell, ref: string, style = 0): string => {
    if (v === null || v === '') return '';
    if (typeof v === 'number') return `<c r="${ref}" s="2"><v>${v}</v></c>`;
    if (typeof v === 'object') return `<c r="${ref}" s="3"><v>${Date.parse(`${v.date}T00:00:00Z`) / 86_400_000 + 25_569}</v></c>`;
    return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  };
  const row = (cells: Cell[], n: number, style = 0) => `<row r="${n}">${cells.map((c, i) => cell(c, `${letter(i)}${n}`, style)).join('')}</row>`;
  const titles = s.columns.map(([t]) => t);
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${s.columns
    .map(([, w], i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('')}</cols><sheetData>${row(titles, 1, 1)}${s.rows.map((r, i) => row(r, i + 2)).join('')}</sheetData><autoFilter ref="A1:${letter(titles.length - 1)}${s.rows.length + 1}"/></worksheet>`;
}

/** An Excel workbook: a bold first row that stays in place, amounts with two decimals, dates as dates. */
export const xlsx = (sheets: Sheet[], on: string) =>
  zip(
    [
      {
        name: '[Content_Types].xml',
        bytes: `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
      },
      { name: '_rels/.rels', bytes: `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      {
        name: 'xl/workbook.xml',
        bytes: `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        bytes: `${HEAD}<Relationships xmlns="${PKG}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
      },
      {
        // Styles by place: 0 text, 1 title, 2 amount, 3 date.
        name: 'xl/styles.xml',
        bytes: `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" numFmtId="4" applyNumberFormat="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
      },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, bytes: sheetXml(s) })),
    ],
    on,
  );
