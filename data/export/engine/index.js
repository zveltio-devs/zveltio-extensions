// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "ActionRefusal";
  }
}
// /zveltio-extension/packages/sdk/src/extension/dates.ts
function todayIn(timeZone, now = new Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
}
// /zveltio-extension/packages/sdk/src/extension/reserved-paths.ts
var RESERVED_PATH_SEGMENTS = Object.freeze([
  "api",
  "ext",
  "files",
  "health",
  "metrics",
  "admin",
  "app",
  "auth",
  "_app",
  "_server",
  ".well-known",
  "robots.txt",
  "sitemap.xml"
]);
// /zveltio-extension/packages/sdk/src/xlsx/zip.ts
var CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0;k < 8; k++)
    c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
  return c;
});
function crc32(bytes) {
  let c = 4294967295;
  for (const b of bytes)
    c = CRC[(c ^ b) & 255] ^ c >>> 8;
  return (c ^ 4294967295) >>> 0;
}
var streamOf = (bytes) => new Blob([bytes]).stream();
var deflate = async (bytes) => new Uint8Array(await new Response(streamOf(bytes).pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
async function zip(entries, on) {
  const [y, m, d] = on.split("-").map(Number);
  const dos = y - 1980 << 9 | m << 5 | d;
  const parts = [];
  const central = [];
  let at = 0;
  const push = (to, size, name, fill) => {
    const head = new Uint8Array(size + name.length);
    fill(new DataView(head.buffer));
    head.set(name, size);
    to.push(head);
    return head.length;
  };
  for (const e of entries) {
    const name = new TextEncoder().encode(e.name);
    const raw = typeof e.bytes === "string" ? new TextEncoder().encode(e.bytes) : e.bytes;
    const packed = await deflate(raw);
    const stored = packed.length >= raw.length;
    const data = stored ? raw : packed;
    const common = (v, o) => {
      v.setUint16(o, 20, true);
      v.setUint16(o + 2, 2048, true);
      v.setUint16(o + 4, stored ? 0 : 8, true);
      v.setUint16(o + 8, dos, true);
      v.setUint32(o + 10, crc32(raw), true);
      v.setUint32(o + 14, data.length, true);
      v.setUint32(o + 18, raw.length, true);
      v.setUint16(o + 22, name.length, true);
    };
    const offset = at;
    at += push(parts, 30, name, (v) => {
      v.setUint32(0, 67324752, true);
      common(v, 4);
    });
    parts.push(data);
    at += data.length;
    push(central, 46, name, (v) => {
      v.setUint32(0, 33639248, true);
      v.setUint16(4, 20, true);
      common(v, 6);
      v.setUint32(42, offset, true);
    });
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, 101010256, true);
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
// /zveltio-extension/packages/sdk/src/xlsx/write.ts
var xmlText = (v) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
var XLSX_MAX_TEXT = 32767;
var HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
`;
var MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
var REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
var PKG = "http://schemas.openxmlformats.org/package/2006";
var letter = (i) => (i > 25 ? letter(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + i % 26);
var EPOCH = 25569;
var DAY = 86400000;
var S = { text: 0, title: 1, amount: 2, date: 3, dateTime: 4, time: 5 };
var cellText = (v) => xmlText(v).replace(/_(?=x[0-9A-F]{4}_)/g, "_x005F_");
function sheetXml(s) {
  const cell = (v, ref, col, title) => {
    if (v === null || v === "")
      return "";
    const number = (n, style) => `<c r="${ref}" s="${style}"><v>${n}</v></c>`;
    if (typeof v === "number")
      return number(v, s.columns[col]?.[2] === "amount" ? S.amount : S.text);
    if (typeof v === "boolean")
      return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
    if (typeof v === "object") {
      if ("date" in v)
        return number(Date.parse(`${v.date}T00:00:00Z`) / DAY + EPOCH, S.date);
      if ("dateTime" in v)
        return number(Date.parse(`${v.dateTime}Z`) / DAY + EPOCH, S.dateTime);
      return number(Date.parse(`1970-01-01T${v.time}Z`) / DAY, S.time);
    }
    if (v.length > XLSX_MAX_TEXT)
      throw new RangeError(`${ref}: a cell holds at most ${XLSX_MAX_TEXT} characters.`);
    return `<c r="${ref}" s="${title ? S.title : S.text}" t="inlineStr"><is><t xml:space="preserve">${cellText(v)}</t></is></c>`;
  };
  const row = (cells, n, title = false) => `<row r="${n}">${cells.map((c, i) => cell(c, `${letter(i)}${n}`, i, title)).join("")}</row>`;
  const titles = s.columns.map(([t]) => t);
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${s.columns.map(([, w], i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${row(titles, 1, true)}${s.rows.map((r, i) => row(r, i + 2)).join("")}</sheetData><autoFilter ref="A1:${letter(titles.length - 1)}${s.rows.length + 1}"/></worksheet>`;
}
var writeXlsx = async (sheets, on) => zip([
  {
    name: "[Content_Types].xml",
    bytes: `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`
  },
  {
    name: "_rels/.rels",
    bytes: `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`
  },
  {
    name: "xl/workbook.xml",
    bytes: `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${xmlText(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`
  },
  {
    name: "xl/_rels/workbook.xml.rels",
    bytes: `${HEAD}<Relationships xmlns="${PKG}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`
  },
  {
    name: "xl/styles.xml",
    bytes: `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="3"><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/><numFmt numFmtId="165" formatCode="dd\\.mm\\.yyyy\\ hh:mm:ss"/><numFmt numFmtId="166" formatCode="hh:mm:ss"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" numFmtId="4" applyNumberFormat="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" numFmtId="165" applyNumberFormat="1"/><xf xfId="0" numFmtId="166" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  },
  ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, bytes: sheetXml(s) }))
], on);
// /zveltio-extension/packages/sdk/src/xlsx/zone.ts
function clock(at, timeZone) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    dateStyle: "short",
    timeStyle: "medium"
  }).format(at).replace(" ", "T");
}
var toXlsxDateTime = (instant, timeZone) => ({
  dateTime: clock(new Date(instant), timeZone)
});
// engine/actions.ts
var PAGE = 500;
var TYPES = {
  json: "application/json",
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ndjson: "application/x-ndjson"
};
var FORMULA_START = /^[=+\-@\t\r]/;
var NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
var textOf = (v) => v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
var cell = (v) => {
  const raw = textOf(v);
  const safe = FORMULA_START.test(raw) && !NUMERIC.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};
var columnsOf = (rows) => [...new Set(rows.flatMap((r) => Object.keys(r)))];
function toCsv(rows, header) {
  const cols = header.length ? header : columnsOf(rows);
  return [cols.map(cell).join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join(`
`) + `
`;
}
var NUMBERS = new Set(["number", "integer", "smallint", "float", "real", "decimal", "money"]);
var INSTANTS = { created_at: "datetime", updated_at: "datetime" };
function excelCell(v, type, timeZone) {
  if (v === null || v === undefined)
    return null;
  if (typeof v === "boolean")
    return v;
  const text = textOf(v);
  if (type && NUMBERS.has(type)) {
    const digits = text.replace(/^-?0*\.?0*|[eE].*$|\./g, "");
    return NUMERIC.test(text) && digits.length <= 15 ? Number(text) : text;
  }
  const year = Number(text.slice(0, 4));
  if (type === "date" && /^\d{4}-\d\d-\d\d/.test(text) && year > 1900)
    return { date: text.slice(0, 10) };
  if (type === "datetime" && year > 1900 && !Number.isNaN(Date.parse(text)))
    return toXlsxDateTime(text, timeZone);
  if (type === "time" && /^\d\d:\d\d:\d\d$/.test(text))
    return { time: text };
  return text;
}
var widthOf = (v) => v === null ? 0 : typeof v === "object" ? "dateTime" in v ? 19 : 10 : String(v).length;
async function toXlsx(rows, wanted, collection, host) {
  const { collections = [] } = await host.collections.catalog?.() ?? {};
  const fields = collections.find((c) => c.name === collection)?.fields ?? [];
  const types = new Map(fields.map((f) => [f.name, f.type]));
  const cols = wanted.length ? wanted : rows.length ? columnsOf(rows) : fields.map((f) => f.name);
  if (!cols.length)
    throw new ActionRefusal(400, "nothing_to_export", "There is no column to export.");
  const cells = rows.map((r) => cols.map((c) => excelCell(r[c], types.get(c) ?? INSTANTS[c], host.timezone)));
  for (const [i, c] of cols.entries()) {
    if (cells.some((r) => typeof r[i] === "string" && r[i].length > XLSX_MAX_TEXT))
      throw new ActionRefusal(422, "text_too_long", `${c} holds a text longer than an Excel cell can (${XLSX_MAX_TEXT} characters). Export it as CSV, or name the fields without it.`);
  }
  return writeXlsx([
    {
      name: collection.slice(0, 31),
      columns: cols.map((c, i) => [
        c,
        Math.min(50, Math.max(c.length + 3, ...cells.slice(0, 200).map((r) => widthOf(r[i] ?? null) + 2)))
      ]),
      rows: cells
    }
  ], todayIn(host.timezone));
}
var exportRows = async (input, host) => {
  const {
    collection,
    format = "json",
    filter,
    fields,
    limit = 1000,
    sort,
    order = "asc"
  } = input;
  if (!host.files)
    throw new Error("This engine gives actions no host.files.");
  const records = [];
  let total = 0;
  for (let page = 1;records.length < limit; page++) {
    const body = await host.collections.list(collection, {
      page,
      limit: PAGE,
      count: "exact",
      sort: sort ?? "id",
      order,
      ...filter ? { filter } : {}
    });
    records.push(...body.records.slice(0, limit - records.length));
    total = body.pagination.total ?? 0;
    if (page * PAGE >= total)
      break;
  }
  const truncated = total > limit;
  const wanted = fields?.split(",").map((f) => f.trim()).filter(Boolean) ?? [];
  const missing = records.length ? wanted.filter((f) => !records.some((r) => (f in r))) : [];
  if (missing.length)
    throw new ActionRefusal(400, "unknown_field", `${collection} has no readable column named ${missing.join(", ")}.`);
  const rows = wanted.length ? records.map((r) => Object.fromEntries(wanted.filter((f) => (f in r)).map((f) => [f, r[f]]))) : records;
  const encode = (text) => new TextEncoder().encode(text);
  const bytes = format === "xlsx" ? await toXlsx(rows, wanted, collection, host) : format === "csv" ? encode(`\uFEFF${toCsv(rows, wanted)}`) : format === "ndjson" ? encode(rows.map((r) => JSON.stringify(r)).join(`
`)) : encode(JSON.stringify({ collection, count: rows.length, truncated, records: rows }));
  return { file: (await host.files.put(bytes, { contentType: TYPES[format] })).id };
};
var exportActions = { export: exportRows };

// engine/index.ts
var extension = {
  name: "data/export",
  category: "data",
  mountStrategy: "subapp",
  actions: exportActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
