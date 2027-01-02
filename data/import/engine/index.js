// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  errors;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message, errors) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.name = "ActionRefusal";
  }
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
var streamOf = (bytes) => new Blob([bytes]).stream();
class ZipError extends Error {
  name = "ZipError";
}
async function inflate(bytes, limit) {
  const parts = [];
  let size = 0;
  const reader = streamOf(bytes).pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  for (;; ) {
    const { done, value } = await reader.read().catch(() => {
      throw new ZipError("The archive is damaged.");
    });
    if (done)
      break;
    size += value.length;
    if (size > limit) {
      await reader.cancel().catch(() => {
        return;
      });
      throw new ZipError("The archive is too large unpacked.");
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
function unzip(bytes, maxBytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const stop = Math.max(0, end - 65535);
  while (end >= stop && v.getUint32(end, true) !== 101010256)
    end--;
  if (end < stop)
    throw new ZipError("Not a ZIP archive.");
  const files = new Map;
  let left = maxBytes;
  try {
    let at = v.getUint32(end + 16, true);
    for (let n = v.getUint16(end + 10, true);n > 0; n--) {
      if (v.getUint32(at, true) !== 33639248)
        throw new RangeError;
      const nameLength = v.getUint16(at + 28, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
      files.set(name, {
        method: v.getUint16(at + 10, true),
        packed: v.getUint32(at + 20, true),
        at: v.getUint32(at + 42, true)
      });
      at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
  } catch {
    throw new ZipError("The archive is damaged.");
  }
  return {
    names: [...files.keys()],
    async read(name) {
      const f = files.get(name);
      if (!f)
        return null;
      if (f.at + 30 > bytes.length || v.getUint32(f.at, true) !== 67324752)
        throw new ZipError("The archive is damaged.");
      const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
      const data = bytes.subarray(from, from + f.packed);
      if (data.length !== f.packed)
        throw new ZipError("The archive is damaged.");
      if (f.method !== 0 && f.method !== 8)
        throw new ZipError("The archive uses a compression this cannot read.");
      if (f.method === 0 && data.length > left)
        throw new ZipError("The archive is too large unpacked.");
      const out = f.method === 0 ? data : await inflate(data, left);
      left -= out.length;
      return out;
    }
  };
}

// /zveltio-extension/packages/sdk/src/xlsx/read.ts
var DAY = 86400000;
var ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
var plain = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, name) => {
  if (name)
    return ENTITIES[name] ?? whole;
  const code = hex ? Number.parseInt(hex, 16) : Number(dec);
  return code <= 1114111 ? String.fromCodePoint(code) : whole;
}).replace(/_x([0-9A-F]{4})_/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
var MAX_PLACES = 20000000;
function walk(xml, on) {
  let at = 0;
  for (;; ) {
    const lt = xml.indexOf("<", at);
    if (lt < 0)
      return;
    if (lt > at)
      on.text?.(plain(xml.slice(at, lt)));
    if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt);
      if (end < 0)
        return;
      on.text?.(xml.slice(lt + 9, end));
      at = end + 3;
      continue;
    }
    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt);
      if (end < 0)
        return;
      at = end + 3;
      continue;
    }
    const gt = xml.indexOf(">", lt);
    if (gt < 0)
      return;
    at = gt + 1;
    const closing = xml[lt + 1] === "/";
    const body = xml.slice(lt + (closing ? 2 : 1), xml[gt - 1] === "/" ? gt - 1 : gt);
    const space = body.search(/\s/);
    const full = space < 0 ? body : body.slice(0, space);
    const tag = full.slice(full.indexOf(":") + 1);
    if (closing) {
      on.close?.(tag);
      continue;
    }
    const rest = space < 0 ? "" : body.slice(space);
    on.open(tag, (name) => {
      const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(rest);
      return m ? plain(m[1] ?? m[2] ?? "") : undefined;
    });
    if (xml[gt - 1] === "/")
      on.close?.(tag);
  }
}
function kindOf(id, code) {
  if (code === undefined) {
    if (id >= 14 && id <= 17 || id >= 27 && id <= 36 || id >= 50 && id <= 58)
      return "date";
    if (id === 22)
      return "dateTime";
    return id >= 18 && id <= 21 || id >= 45 && id <= 47 ? "time" : "number";
  }
  const shown = code.split(";")[0].replace(/"[^"]*"|\\.|_.|\*./g, "").replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, "").replace(/general/gi, "");
  const time = /[hs]/i.test(shown);
  const date = /[yd]/i.test(shown) || !time && /m/i.test(shown);
  return date ? time ? "dateTime" : "date" : time ? "time" : "number";
}
function stylesOf(xml) {
  const codes = new Map;
  const kinds = [];
  let inCells = false;
  walk(xml, {
    open(tag, attrs) {
      if (tag === "numFmt")
        codes.set(Number(attrs("numFmtId")), attrs("formatCode") ?? "");
      else if (tag === "cellXfs")
        inCells = true;
      else if (tag === "xf" && inCells) {
        const id = Number(attrs("numFmtId") ?? 0);
        kinds.push(kindOf(id, codes.get(id)));
      }
    },
    close(tag) {
      if (tag === "cellXfs")
        inCells = false;
    }
  });
  return kinds;
}
function sharedOf(xml) {
  const out = [];
  let text = "";
  let inText = false;
  let aid = false;
  walk(xml, {
    open(tag) {
      if (tag === "si")
        text = "";
      else if (tag === "rPh")
        aid = true;
      else if (tag === "t")
        inText = !aid;
    },
    text(s) {
      if (inText)
        text += s;
    },
    close(tag) {
      if (tag === "t")
        inText = false;
      else if (tag === "rPh")
        aid = false;
      else if (tag === "si")
        out.push(text);
    }
  });
  return out;
}
function columnOf(ref) {
  let n = 0;
  for (const c of ref) {
    const code = c.charCodeAt(0) - 64;
    if (code < 1 || code > 26)
      break;
    n = n * 26 + code;
  }
  return n - 1;
}
function dated(serial, kind, from1904) {
  const s = Math.round(serial * 86400);
  if (kind === "time") {
    if (s < 0)
      return serial;
    const two = (n) => String(Math.floor(n)).padStart(2, "0");
    const time = `${two(s / 3600)}:${two(s / 60 % 60)}:${two(s % 60)}`;
    return s < 86400 ? { time } : time;
  }
  const day = from1904 ? s / 86400 + 1462 : s / 86400 < 60 ? s / 86400 + 1 : s / 86400;
  const at = new Date(Math.round((day - 25569) * DAY));
  if (Number.isNaN(at.getTime()) || at.getUTCFullYear() > 9999)
    return serial;
  const iso = at.toISOString();
  return kind === "date" ? { date: iso.slice(0, 10) } : { dateTime: iso.slice(0, 19) };
}
var partOf = (target) => target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
async function readXlsx(bytes, options) {
  const zip = unzip(bytes, options.maxBytes);
  const part = async (name) => {
    const b = await zip.read(name);
    return b ? new TextDecoder().decode(b) : null;
  };
  const book = await part("xl/workbook.xml");
  if (!book)
    throw new ZipError("Not an Excel workbook.");
  let sheetId;
  let firstId;
  let from1904 = false;
  walk(book, {
    open(tag, attrs) {
      if (tag === "workbookPr")
        from1904 = /^(1|true)$/.test(attrs("date1904") ?? "");
      if (tag !== "sheet")
        return;
      const id = attrs("(?:\\w+:)id");
      firstId ??= id;
      if ((attrs("state") ?? "visible") === "visible")
        sheetId ??= id;
    }
  });
  const targets = new Map;
  let shared = "xl/sharedStrings.xml";
  let styles = "xl/styles.xml";
  walk(await part("xl/_rels/workbook.xml.rels") ?? "", {
    open(tag, attrs) {
      if (tag !== "Relationship")
        return;
      const target = partOf(attrs("Target") ?? "");
      const type = attrs("Type") ?? "";
      targets.set(attrs("Id") ?? "", target);
      if (type.endsWith("/sharedStrings"))
        shared = target;
      else if (type.endsWith("/styles"))
        styles = target;
    }
  });
  const sheet = await part(targets.get(sheetId ?? firstId ?? "") ?? "xl/worksheets/sheet1.xml");
  if (sheet === null)
    throw new ZipError("The workbook has no sheet of cells.");
  const texts = sharedOf(await part(shared) ?? "");
  const kinds = stylesOf(await part(styles) ?? "");
  const rows = [];
  let row = [];
  let column = -1;
  let places = 0;
  let type = "n";
  let kind = "number";
  let value = "";
  let reading = false;
  let aid = false;
  const cell = () => {
    if (type === "s")
      return texts[Number(value)] ?? null;
    if (type === "b")
      return value === "1" || value === "true";
    if (type === "d")
      return value.length > 10 ? { dateTime: value.slice(0, 19) } : { date: value };
    if (type !== "n")
      return value;
    if (value.trim() === "")
      return null;
    const n = Number(value);
    if (!Number.isFinite(n))
      return value;
    return kind === "number" ? Number(n.toPrecision(15)) : dated(n, kind, from1904);
  };
  walk(sheet, {
    open(tag, attrs) {
      if (tag === "row") {
        const n = Number(attrs("r") ?? rows.length + 1);
        if (!(n > rows.length && n <= 1048576))
          throw new ZipError("The sheet is damaged.");
        while (rows.length < n - 1)
          rows.push([]);
        row = [];
        column = -1;
      } else if (tag === "c") {
        const ref = attrs("r");
        column = ref ? columnOf(ref) : column + 1;
        if (column < 0 || column > 16383)
          throw new ZipError("The sheet is damaged.");
        type = attrs("t") ?? "n";
        kind = kinds[Number(attrs("s") ?? 0)] ?? "number";
        value = "";
      } else if (tag === "rPh")
        aid = true;
      else if (tag === "v" || tag === "t")
        reading = !aid;
    },
    text(s) {
      if (reading)
        value += s;
    },
    close(tag) {
      if (tag === "v" || tag === "t")
        reading = false;
      else if (tag === "rPh")
        aid = false;
      else if (tag === "c") {
        while (row.length < column)
          row.push(null);
        row[column] = cell();
      } else if (tag === "row") {
        places += row.length;
        if (places > MAX_PLACES)
          throw new ZipError("The sheet is too large.");
        rows.push(row);
      }
    }
  });
  return rows;
}
// /zveltio-extension/packages/sdk/src/xlsx/zone.ts
function clock(at, timeZone) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    dateStyle: "short",
    timeStyle: "medium"
  }).format(at).replace(" ", "T");
}
function fromXlsxDateTime(dateTime, timeZone) {
  const wall = Date.parse(`${dateTime}Z`);
  const offsetAt = (at) => Date.parse(`${clock(new Date(at), timeZone)}Z`) - at;
  const before = offsetAt(wall - 86400000);
  const after = offsetAt(wall + 86400000);
  const right = [before, after].find((o) => offsetAt(wall - o) === o);
  const offset = right ?? after;
  const local = right === undefined ? wall + after - before : wall;
  const minutes = Math.round(Math.abs(offset) / 60000);
  const two = (n) => String(n).padStart(2, "0");
  return `${new Date(local).toISOString().slice(0, 19)}${offset < 0 ? "-" : "+"}${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}
// engine/csv.ts
function parseCSVRecords(text, delimiter) {
  const records = [];
  let record = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0;i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"')
        inQuotes = false;
      else
        field += char;
    } else if (char === '"')
      inQuotes = true;
    else if (char === delimiter) {
      record.push(field);
      field = "";
    } else if (char === `
` || char === "\r") {
      if (char === "\r" && text[i + 1] === `
`)
        i++;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else
      field += char;
  }
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records;
}
function parseCSV(text, delimiter = ",") {
  const [headers, ...records] = parseCSVRecords(text, delimiter);
  if (!headers)
    return [];
  const rows = [];
  for (const values of records) {
    if (values.every((v) => !v.trim()))
      continue;
    const row = {};
    headers.forEach((h, idx) => {
      const value = (values[idx] ?? "").trim();
      row[h.trim()] = value === "" ? null : value;
    });
    rows.push(row);
  }
  return rows;
}

// engine/excel.ts
var MAX_BYTES = 104857600;
var digits = (n) => /e/.test(String(n)) ? n.toFixed(20).replace(/\.?0+$/, "") : String(n);
function textOf(cell, timeZone) {
  if (cell === null || cell === undefined)
    return null;
  if (typeof cell === "string")
    return cell.trim() || null;
  if (typeof cell === "number")
    return digits(cell);
  if (typeof cell === "boolean")
    return String(cell);
  if ("date" in cell)
    return cell.date;
  if ("time" in cell)
    return cell.time;
  return fromXlsxDateTime(cell.dateTime, timeZone);
}
async function parseExcel(bytes, timeZone) {
  const table = (await readXlsx(bytes, { maxBytes: MAX_BYTES })).map((r) => r.map((c) => textOf(c, timeZone))).filter((r) => r.some((c) => c !== null));
  const [titles, ...rows] = table;
  if (!titles)
    return [];
  return rows.map((r) => Object.fromEntries(titles.flatMap((t, i) => t === null ? [] : [[t, r[i] ?? null]])));
}

// engine/actions.ts
var MAX_ROWS = 1e4;
var MAX_ERRORS = 100;
var ROLLBACK_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
var JOBS = "data_import_jobs";
var PROFILES = "data_import_profiles";
var REFUSAL_STATUSES = new Set([400, 403, 404, 409, 410, 412, 422, 423, 429]);
var bad = (message) => {
  throw new ActionRefusal(400, "invalid_import", message);
};
var startsWith = (bytes, sign) => sign.every((b, i) => bytes[i] === b);
var isZip = (bytes) => startsWith(bytes, [80, 75, 3, 4]);
var OLD_EXCEL = [208, 207, 17, 224];
var isPlainObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var statusOf = (err) => err?.status;
function parseText(text, format, delimiter) {
  let rows;
  try {
    if (format === "csv")
      return parseCSV(text, delimiter);
    if (format === "ndjson") {
      return text.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
    }
    rows = JSON.parse(text);
  } catch {
    return bad(`Could not parse the ${format} text.`);
  }
  return Array.isArray(rows) ? rows : bad("JSON must be an array of objects.");
}
function asMapping(value) {
  if (value === undefined || value === null)
    return {};
  const targets = isPlainObject(value) ? Object.values(value) : null;
  if (!targets || targets.some((t) => typeof t !== "string") || new Set(targets).size !== targets.length) {
    bad("mapping must be an object of source column to target field, each target once.");
  }
  return value;
}
function detailOf(err) {
  const { errors, problemDetail, message } = err;
  if (Array.isArray(errors)) {
    return errors.map((e) => e.pointer ? `${e.pointer.slice(1)}: ${e.detail}` : String(e.detail)).join(", ");
  }
  return String(problemDetail ?? message ?? "refused");
}
var importRows = async (input, host) => {
  const { collection, ...opts } = input;
  const sources = [opts.rows, opts.text, opts.file].filter((s) => s !== undefined).length;
  if (sources !== 1)
    bad("Send exactly one of rows, text or file.");
  let text = opts.text;
  let workbook;
  let filename = opts.filename;
  if (opts.file !== undefined) {
    if (!host.files)
      throw new Error("This engine cannot hand an action its files (ADR 0052).");
    const file = await host.files.read(opts.file);
    if (isZip(file.bytes) && (opts.format ?? "xlsx") === "xlsx")
      workbook = file.bytes;
    else if (startsWith(file.bytes, OLD_EXCEL))
      bad("This is an old Excel file (.xls). Save it as .xlsx and import that.");
    else if (opts.format === "xlsx")
      bad("This is not an Excel workbook (.xlsx).");
    else
      text = new TextDecoder().decode(file.bytes);
    filename ??= file.name;
  }
  const format = opts.rows ? "json" : workbook ? "xlsx" : opts.format ?? "csv";
  if (format === "xlsx" && !workbook)
    bad("An Excel workbook is imported from a file, not from text.");
  const rows = opts.rows ?? (workbook ? await parseExcel(workbook, host.timezone).catch((err) => {
    if (err instanceof ZipError)
      return bad(`Could not read the Excel workbook. ${err.message}`);
    throw err;
  }) : parseText(text, format, opts.delimiter ?? ","));
  if (rows.length === 0)
    bad("No rows to import.");
  if (rows.length > MAX_ROWS)
    bad("Import limited to 10,000 rows per call.");
  if (!rows.every(isPlainObject))
    bad("Every row must be an object.");
  let mapping = asMapping(opts.mapping);
  if (opts.profile_id && !Object.keys(mapping).length) {
    const profile = await host.collections.read(PROFILES, opts.profile_id);
    if (!profile)
      throw new ActionRefusal(404, "profile_not_found", "Import profile not found.");
    if (profile.target_collection !== collection)
      bad(`The import profile is for ${String(profile.target_collection)}.`);
    mapping = asMapping(profile.mappings);
  }
  const ids = [];
  const invalid = [];
  for (const [i, raw] of rows.entries()) {
    const row = {};
    for (const [col, value] of Object.entries(raw))
      row[Object.hasOwn(mapping, col) ? mapping[col] : col] = value;
    try {
      ids.push(String((await host.collections.insert(collection, row)).id));
    } catch (err) {
      const status = statusOf(err);
      const code = err.code;
      if (status === 422 && (code === "action_data_refused" || code === "validation_failed")) {
        invalid.push(`row ${i + 1}: ${detailOf(err)}`);
        if (invalid.length >= MAX_ERRORS)
          break;
        continue;
      }
      if (typeof status !== "number" || !REFUSAL_STATUSES.has(status))
        throw err;
      throw new ActionRefusal(status, typeof code === "string" ? code : "import_refused", `Row ${i + 1}: ${detailOf(err)}`);
    }
  }
  if (invalid.length) {
    throw new ActionRefusal(422, "invalid_rows", `Nothing was imported; invalid ${invalid.join("; ")}`);
  }
  const job = await host.collections.insert(JOBS, {
    target_collection: collection,
    format,
    filename: filename ?? null,
    imported_rows: ids.length,
    record_ids: ids
  });
  return { job, imported_rows: ids.length };
};
var rollbackImport = async (input, host) => {
  const { id } = input;
  const job = await host.collections.read(JOBS, id);
  if (!job)
    throw new ActionRefusal(404, "import_not_found", "No such import.");
  if (job.rolled_back_at)
    throw new ActionRefusal(409, "already_rolled_back", "Already rolled back.");
  if (Date.now() - new Date(String(job.created_at)).getTime() > ROLLBACK_WINDOW_MS) {
    throw new ActionRefusal(409, "rollback_window_expired", "Rollback window expired.");
  }
  try {
    await host.collections.update(JOBS, id, { rolled_back_at: new Date().toISOString() }, {
      expect: { rolled_back_at: [null] }
    });
  } catch (err) {
    if (err.code === "precondition_failed") {
      throw new ActionRefusal(409, "already_rolled_back", "Already rolled back.");
    }
    throw err;
  }
  const ids = typeof job.record_ids === "string" ? JSON.parse(job.record_ids) : job.record_ids;
  let deleted = 0;
  for (const recordId of ids ?? []) {
    try {
      await host.collections.delete(String(job.target_collection), String(recordId));
      deleted++;
    } catch (err) {
      if (statusOf(err) !== 404)
        throw err;
    }
  }
  return { deleted_records: deleted };
};
var importActions = { importRows, rollbackImport };

// engine/index.ts
var extension = {
  actions: importActions
};
var engine_default = extension;
export {
  engine_default as default
};
