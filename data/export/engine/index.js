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
// engine/actions.ts
var PAGE = 500;
var TYPES = {
  json: "application/json",
  csv: "text/csv",
  ndjson: "application/x-ndjson"
};
var FORMULA_START = /^[=+\-@\t\r]/;
var NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
var cell = (v) => {
  const raw = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
  const safe = FORMULA_START.test(raw) && !NUMERIC.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};
function toCsv(rows, header) {
  const cols = header.length ? header : [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return [cols.map(cell).join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join(`
`) + `
`;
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
  const text = format === "csv" ? `\uFEFF${toCsv(rows, wanted)}` : format === "ndjson" ? rows.map((r) => JSON.stringify(r)).join(`
`) : JSON.stringify({ collection, count: rows.length, truncated, records: rows });
  const bytes = new TextEncoder().encode(text);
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
