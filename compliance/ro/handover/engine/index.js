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
// engine/saga.ts
var HEAD2 = `<?xml version="1.0" encoding="UTF-8"?>
`;
var roDay = (d) => d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : "";
var amount = (cents) => (cents / 100).toFixed(2);
var yes = (v) => v ? "Da" : "Nu";
var num = (v) => String(Math.round(v * 1e6) / 1e6);
var tag = (name, v) => `<${name}>${xmlText(v)}</${name}>`;
var maybe = (name, v) => v ? tag(name, v) : "";
function settle(shares, total) {
  if (!shares.length)
    return shares;
  const out = [...shares];
  out[out.length - 1] = out.at(-1) + total - out.reduce((s, x) => s + x, 0);
  return out;
}
function invoicesXml(documents) {
  const one = (d) => `<Factura><Antet>${[
    tag("FurnizorNume", d.supplier.name),
    tag("FurnizorCIF", d.supplier.tax_id),
    tag("FurnizorNrRegCom", d.supplier.reg_no),
    tag("FurnizorCapital", ""),
    tag("FurnizorTara", d.supplier.country || "RO"),
    tag("FurnizorLocalitate", d.supplier.city),
    tag("FurnizorJudet", d.supplier.county),
    tag("FurnizorAdresa", d.supplier.address),
    tag("FurnizorBanca", d.supplier.bank),
    tag("FurnizorIBAN", d.supplier.iban),
    tag("FurnizorInformatiiSuplimentare", ""),
    tag("ClientNume", d.client.name),
    tag("ClientInformatiiSuplimentare", ""),
    tag("ClientCIF", d.client.tax_id),
    tag("ClientNrRegCom", d.client.reg_no),
    maybe("ClientJudet", d.client.county),
    maybe("ClientTara", d.client.country || "RO"),
    tag("ClientLocalitate", d.client.city),
    tag("ClientAdresa", d.client.address),
    tag("ClientBanca", d.client.bank),
    tag("ClientIBAN", d.client.iban),
    tag("FacturaNumar", d.number),
    tag("FacturaData", roDay(d.date)),
    tag("FacturaScadenta", roDay(d.due || d.date)),
    tag("FacturaTaxareInversa", yes(d.reverse)),
    tag("FacturaTVAIncasare", yes(d.on_payment)),
    maybe("FacturaTip", d.reverse ? "T" : ""),
    tag("FacturaInformatiiSuplimentare", ""),
    maybe("FacturaMoneda", d.currency === "RON" ? "" : d.currency)
  ].join("")}</Antet><Detalii><Continut>${d.lines.map((l, i) => `<Linie>${[
    tag("LinieNrCrt", i + 1),
    tag("Descriere", l.description),
    tag("UM", l.unit),
    tag("Cantitate", num(l.quantity)),
    tag("Pret", num(l.price)),
    tag("Valoare", amount(l.net)),
    tag("ProcTVA", num(l.rate)),
    tag("TVA", amount(l.vat))
  ].join("")}</Linie>`).join("")}</Continut></Detalii>${tag("FacturaID", d.id)}</Factura>`;
  return `${HEAD2}<Facturi>
${documents.map(one).join(`
`)}
</Facturi>
`;
}
function moneyXml(root, rows) {
  return `${HEAD2}<${root}>
${rows.map((r) => `<Linie>${[
    tag("Data", roDay(r.date)),
    tag("Numar", r.number),
    tag("Suma", amount(r.amount)),
    tag("Cont", r.account),
    tag("Explicatie", r.text),
    tag("FacturaID", r.document_id),
    tag("FacturaNumar", r.document_number),
    maybe("CodFiscal", r.tax_id),
    maybe("Moneda", r.currency === "RON" ? "" : r.currency)
  ].join("")}</Linie>`).join(`
`)}
</${root}>
`;
}

// engine/month.ts
var PAGE = 500;
var text = (v) => (v === null || v === undefined ? "" : String(v)).trim();
var day = (v) => text(v).slice(0, 10);
var num2 = (v) => Number.isFinite(Number(v)) ? Number(v) : 0;
var cents = (v) => Math.round(num2(v) * 100);
async function all(host, collection, filter, limit = PAGE) {
  const out = [];
  for (let page = 1;; page++) {
    const { records } = await host.collections.list(collection, { filter, limit, page, sort: "id", count: "none" });
    if (!Array.isArray(records))
      throw new Error(`The data API listed ${collection} without records.`);
    out.push(...records);
    if (records.length < limit)
      return out;
  }
}
async function installed(read, none) {
  try {
    return await read;
  } catch (err) {
    if (err.status === 404)
      return none;
    throw err;
  }
}
var some = (host, collection, filter) => installed(all(host, collection, filter), []);
async function among(host, collection, field, values, chunk = 100) {
  const ids = [...new Set([...values].map(text))].filter(Boolean);
  const out = [];
  for (let i = 0;i < ids.length; i += chunk)
    out.push(...await some(host, collection, { [field]: { in: ids.slice(i, i + chunk) } }));
  return out;
}
var first = (host, collection) => installed(host.collections.list(collection, { sort: "created_at", order: "asc", limit: 1, count: "none" }).then((r) => r.records[0]), undefined);
var by = (rows, field) => new Map(rows.map((r) => [text(r[field]), r]));
var chargesVat = (regime) => !regime || regime === "standard" || regime === "vat_on_collection";
function linesOf(raw, breakdown, totals, charged = true) {
  const groups = new Map;
  for (const b of Array.isArray(breakdown) ? breakdown : []) {
    const rate = charged ? num2(b.rate) : 0;
    const g = groups.get(rate) ?? { rate, base: 0, vat: 0 };
    groups.set(rate, { rate, base: g.base + cents(b.base), vat: g.vat + cents(b.vat) });
  }
  if (!groups.size) {
    for (const l of raw) {
      const g = groups.get(l.rate) ?? { rate: l.rate, base: 0, vat: 0 };
      groups.set(l.rate, { rate: l.rate, base: g.base + l.net, vat: g.vat + Math.round(l.net * l.rate / 100) });
    }
    if (!groups.size)
      groups.set(0, { rate: totals.net ? Math.round(totals.vat / totals.net * 100) : 0, base: 0, vat: 0 });
    const g = [...groups.values()];
    const nets = settle(g.map((x) => x.base), totals.net);
    const vats = settle(g.map((x) => x.vat), totals.vat);
    g.forEach((x, i) => groups.set(x.rate, { ...x, base: nets[i], vat: vats[i] }));
  }
  return [...groups.values()].flatMap((g) => {
    const own = raw.filter((l) => l.rate === g.rate);
    const off = g.base - own.reduce((s, l) => s + l.net, 0);
    if (!own.length || Math.abs(off) > own.length)
      own.push({ description: "Diferen\u021B\u0103 p\xE2n\u0103 la totalul facturii", unit: "buc", quantity: 1, price: off / 100, net: off, rate: g.rate });
    const nets = settle(own.map((l) => l.net), g.base);
    const vats = settle(nets.map((net) => Math.round(net * g.rate / 100)), g.vat);
    return own.map((l, i) => ({ ...l, net: nets[i], vat: vats[i] }));
  });
}
var grouped = (rows, field) => {
  const m = new Map;
  for (const r of [...rows].sort((a, b) => num2(a.sort_order) - num2(b.sort_order)))
    m.set(text(r[field]), [...m.get(text(r[field])) ?? [], r]);
  return m;
};
var party = (r, prefix) => ({
  name: text(r[`${prefix}_name`]),
  tax_id: text(r[`${prefix}_tax_id`]),
  reg_no: text(r[`${prefix}_reg_no`]),
  country: text(r[`${prefix}_country`]),
  county: text(r[`${prefix}_county`]),
  city: text(r[`${prefix}_city`]),
  address: text(r[`${prefix}_address`]),
  iban: text(r[`${prefix}_iban`]),
  bank: text(r[`${prefix}_bank`])
});
var ownParty = (c) => ({
  name: text(c.legal_name) || text(c.name),
  tax_id: text(c.tax_id),
  reg_no: text(c.reg_no),
  country: text(c.country),
  county: text(c.county),
  city: text(c.city),
  address: text(c.address),
  iban: text(c.iban),
  bank: text(c.bank)
});
var exchangeOf = (r) => currencyOf(r) === "RON" ? 1 : num2(r.exchange_rate) || null;
var currencyOf = (r) => text(r.currency) || "RON";
var sumsOf = (r, vat, sign = 1) => ({ net: sign * cents(r.subtotal), vat: sign * cents(r[vat]), total: sign * cents(r.total) });
var fileName = (v) => v.normalize("NFD").replace(/\p{M}+/gu, "").replace(/[^\w.-]+/g, "-").replace(/^[.-]+|-+$/g, "") || "document";
async function monthOf(host, own, accounts, from, to, earlier) {
  const notes = [];
  const files = new Map;
  const put = (folder, name, ext, bytes) => {
    let path = `${folder}/${fileName(name)}.${ext}`;
    for (let i = 2;files.has(path); i++)
      path = `${folder}/${fileName(name)}_${i}.${ext}`;
    files.set(path, bytes);
  };
  const inMonth = async (collection, field) => (await some(host, collection, { [field]: { gte: from } })).filter((r) => day(r[field]) <= to);
  const order = (a, b) => day(a.issue_date).localeCompare(day(b.issue_date)) || text(a.number).localeCompare(text(b.number), undefined, { numeric: true });
  const about = (r, partner) => ({ date: day(r.issue_date), number: text(r.number), partner, amount: cents(r.total) });
  const sold = (await inMonth("invoices", "issue_date")).filter((i) => i.doc_type === "invoice").sort(order);
  for (const i of sold) {
    if (i.status === "draft")
      notes.push({ note: "draft_invoice", ...about(i, text(i.client_name)) });
    if (i.status === "cancelled")
      notes.push({ note: "cancelled", ...about(i, text(i.client_name)) });
  }
  const invoices = sold.filter((i) => i.status !== "draft" && i.status !== "cancelled");
  const back = (await inMonth("credit_notes", "issue_date")).sort(order);
  for (const n of back)
    if (n.status === "draft")
      notes.push({ note: "draft_invoice", ...about(n, text(n.client_name)) });
  const creditNotes = back.filter((n) => n.status !== "draft");
  const originals = by(await among(host, "invoices", "id", creditNotes.map((n) => n.original_invoice_id)), "id");
  const loose = by(await among(host, "partners", "id", creditNotes.filter((n) => !n.original_invoice_id).map((n) => n.client_id)), "id");
  const soldLines = grouped(await among(host, "invoice_lines", "invoice_id", invoices.map((i) => i.id)), "invoice_id");
  const noteLines = grouped(await among(host, "credit_note_lines", "credit_note_id", creditNotes.map((n) => n.id)), "credit_note_id");
  const issued = [];
  const free = new Set;
  for (const [r, credit] of [...invoices.map((i) => [i, false]), ...creditNotes.map((n) => [n, true])]) {
    const src = credit ? originals.get(text(r.original_invoice_id)) : r;
    const p = credit && !src ? loose.get(text(r.client_id)) : undefined;
    const client = src ? party(src, "client") : p ? { ...ownParty(p), reg_no: text(p.registration_no) } : { name: "" };
    client.name ||= text(r.client_name);
    const regime = src?.vat_regime;
    const charged = credit || chargesVat(regime);
    const sums = sumsOf(r, "tax_amount", credit ? -1 : 1);
    const keep = 1 - num2(r.discount_percent) / 100;
    const raw = ((credit ? noteLines : soldLines).get(text(r.id)) ?? []).map((l) => {
      const quantity = num2(l.quantity) * (credit ? -1 : 1);
      const price = num2(l.unit_price) * keep;
      return { description: text(l.description), unit: text(l.unit), quantity, price, net: Math.round(quantity * price * 100), rate: charged ? num2(l.tax_rate) : 0 };
    });
    const abroad = (client.country || "RO").toUpperCase() !== "RO";
    if (abroad && !chargesVat(regime))
      free.add(text(r.id));
    if (!client.tax_id && (src?.client_type ?? p?.type) !== "individual")
      notes.push({ note: "no_tax_code", ...about(r, client.name) });
    const seller = src && text(src.seller_name) ? { ...party(src, "seller"), tax_id: own.tax_id } : own;
    issued.push({
      id: text(r.id),
      number: text(r.number),
      date: day(r.issue_date),
      due: day(r.due_date),
      currency: currencyOf(r),
      exchange: exchangeOf(r) ?? (src && currencyOf(src) === currencyOf(r) ? exchangeOf(src) : null),
      supplier: seller,
      client,
      reverse: regime === "reverse_charge",
      on_payment: regime === "vat_on_collection",
      lines: linesOf(raw, r.vat_breakdown, sums, charged),
      credit,
      ...sums
    });
  }
  if (await first(host, "efactura_invoices")) {
    const sent = new Map;
    for (const [field, of] of [["source_invoice_id", invoices], ["source_credit_note_id", creditNotes]])
      for (const e of await among(host, "efactura_invoices", field, of.map((r) => r.id)))
        sent.set(text(e[field]), e);
    for (const d of issued) {
      if (!free.has(d.id) && sent.get(d.id)?.status !== "accepted" && sent.get(d.id)?.status !== "left_out")
        notes.push({ note: "not_in_efactura", date: d.date, number: d.number, partner: d.client.name, amount: d.total });
    }
    const alone = (await inMonth("efactura_invoices", "invoice_date")).filter((e) => !e.source_invoice_id && !e.source_credit_note_id && ["submitted", "accepted"].includes(text(e.status)));
    for (const e of alone)
      notes.push({ note: "only_in_efactura", date: day(e.invoice_date), number: text(e.invoice_number), partner: text(e.buyer_name), amount: cents(e.total) });
    const named = by([...sent.values(), ...alone], "id");
    for (const f of await among(host, "efactura_files", "invoice_id", named.keys(), 20)) {
      const e = named.get(text(f.invoice_id));
      if (e && text(f.xml))
        put("efactura/emise", text(e.invoice_number), "xml", text(f.xml));
    }
  }
  const bought = (await inMonth("purchase_invoices", "issue_date")).filter((i) => i.status !== "rejected").sort(order);
  const boughtLines = grouped(await among(host, "purchase_lines", "invoice_id", bought.map((i) => i.id)), "invoice_id");
  const received = bought.map((r) => {
    const supplier = party(r, "supplier");
    if (r.status === "received")
      notes.push({ note: "not_approved", ...about(r, supplier.name) });
    if (r.source === "manual")
      notes.push({ note: "no_document", ...about(r, supplier.name) });
    if (!supplier.tax_id)
      notes.push({ note: "no_tax_code", ...about(r, supplier.name) });
    const ls = boughtLines.get(text(r.id)) ?? [];
    const sums = sumsOf(r, "vat_total");
    return {
      id: text(r.id),
      number: text(r.number),
      date: day(r.issue_date),
      due: day(r.due_date),
      currency: currencyOf(r),
      exchange: exchangeOf(r),
      supplier,
      client: own,
      reverse: ls.some((l) => l.vat_category === "AE"),
      on_payment: r.vat_on_collection === true,
      lines: linesOf(ls.map((l) => ({ description: text(l.description), unit: text(l.unit), quantity: num2(l.quantity), price: num2(l.unit_price), net: cents(l.net_amount), rate: num2(l.vat_rate) })), r.vat_breakdown, sums),
      credit: r.doc_type === "credit_note",
      ...sums
    };
  });
  const archives = by(bought.filter((r) => r.efactura_id), "efactura_id");
  for (const m of await among(host, "efactura_messages", "anaf_id", archives.keys(), 20)) {
    const r = archives.get(text(m.anaf_id));
    if (r && text(m.archive))
      put("efactura/primite", `${text(r.supplier_name).slice(0, 40)}_${text(r.number)}`, "zip", Uint8Array.from(atob(text(m.archive)), (c) => c.charCodeAt(0)));
  }
  for (const p of await some(host, "purchase_problems", {}))
    notes.push({ note: "unreadable", partner: text(p.details).slice(0, 200) });
  for (const d of [...issued, ...received]) {
    if (d.exchange === null)
      notes.push({ note: "no_exchange_rate", date: d.date, number: d.number, partner: d.client === own ? d.supplier.name : d.client.name, amount: d.total });
  }
  const money = async (collection, invoicesOf, side, what, noMoney) => {
    const rows = (await inMonth(collection, "payment_date")).filter((p) => p.payment_method !== noMoney);
    const docs = by(await among(host, invoicesOf, "id", rows.map((p) => p.invoice_id)), "id");
    return rows.map((p) => {
      const d = docs.get(text(p.invoice_id)) ?? {};
      const partner = text(d[`${side}_name`]);
      const method = text(p.payment_method);
      return {
        date: day(p.payment_date),
        number: text(p.reference),
        amount: cents(p.amount),
        account: method === "cash" ? accounts.cash : method === "card" ? accounts.card : accounts.bank,
        text: `${what} factura ${text(d.number)}, ${partner}`,
        document_id: text(p.invoice_id),
        document_number: text(d.number),
        tax_id: text(d[`${side}_tax_id`]),
        currency: text(p.currency) || currencyOf(d),
        partner,
        method
      };
    }).sort((a, b) => a.date.localeCompare(b.date));
  };
  const receipts = await money("invoice_payments", "invoices", "client", "\xCEncasare", "credit_note");
  const payments = await money("purchase_payments", "purchase_invoices", "supplier", "Plat\u0103", "offset");
  const handed = new Map(earlier.map((h) => [day(h.period_start).slice(0, 7), Date.parse(text(h.prepared_at))]));
  for (const [collection, who] of [["purchase_invoices", "supplier_name"], ["invoices", "client_name"]]) {
    for (const r of handed.size ? await some(host, collection, { created_at: { gte: from } }) : []) {
      const at = handed.get(day(r.issue_date).slice(0, 7));
      if (at && day(r.issue_date) < from && Date.parse(text(r.created_at)) > at && !["draft", "rejected"].includes(text(r.status)) && (collection !== "invoices" || r.doc_type === "invoice"))
        notes.push({ note: "came_late", ...about(r, text(r[who])) });
    }
  }
  return { issued, received, receipts, payments, notes, files: [...files].map(([name, bytes]) => ({ name, bytes })) };
}

// engine/package.ts
var NOTES = {
  draft_invoice: "Factura este \xEEnc\u0103 ciorn\u0103, deci nu este \xEEn pachet",
  cancelled: "Factur\u0103 anulat\u0103: num\u0103rul este folosit, nu este nimic de \xEEnregistrat",
  not_in_efactura: "Nu este \xEEnc\u0103 acceptat\u0103 \xEEn e-Factura",
  only_in_efactura: "Emis\u0103 direct \xEEn e-Factura: XML-ul este \xEEn pachet, dar nu \u0219i \xEEn registre",
  not_approved: "Firma nu a aprobat \xEEnc\u0103 aceast\u0103 factur\u0103",
  no_document: "Introdus\u0103 manual: documentul nu este \xEEn pachet",
  unreadable: "Factur\u0103 primit\u0103 prin e-Factura care nu s-a putut \xEEnregistra",
  no_tax_code: "Partenerul nu are cod fiscal",
  no_exchange_rate: "Factur\u0103 \xEEn valut\u0103 f\u0103r\u0103 curs: lipsesc valorile \xEEn lei",
  came_late: "\xCEnregistrat\u0103 dup\u0103 ce luna ei a fost predat\u0103: luna aceea se preg\u0103te\u0219te din nou"
};
var METHODS = { cash: "Numerar", card: "Card", transfer: "Transfer", check: "Cec", other: "Altele" };
var lei = (cents) => cents / 100;
var at = (date) => date ? { date } : null;
function invoices(name, side, of) {
  return {
    name,
    columns: [["Data", 11], ["Num\u0103r", 16], ["Tip", 11], [side === "client" ? "Client" : "Furnizor", 34], ["Cod fiscal", 14], ["Scaden\u021B\u0103", 11], ["Moned\u0103", 9], ["Curs", 9], ["Valoare", 14, "amount"], ["TVA", 13, "amount"], ["Total", 14, "amount"], ["Valoare lei", 14, "amount"], ["TVA lei", 13, "amount"], ["Total lei", 14, "amount"], ["Men\u021Biuni TVA", 18]],
    rows: of.map((d) => {
      const ron = (c) => d.exchange === null ? null : Math.round(c * d.exchange) / 100;
      return [
        at(d.date),
        d.number,
        d.credit ? "Storno" : "Factur\u0103",
        d[side].name,
        d[side].tax_id ?? null,
        at(d.due ?? ""),
        d.currency,
        d.currency === "RON" ? null : d.exchange && String(d.exchange),
        lei(d.net),
        lei(d.vat),
        lei(d.total),
        ron(d.net),
        ron(d.vat),
        ron(d.total),
        d.reverse ? "Taxare invers\u0103" : d.on_payment ? "TVA la \xEEncasare" : null
      ];
    })
  };
}
function rates(m) {
  const rows = [];
  for (const [what, of] of [["Emise", m.issued], ["Primite", m.received]]) {
    const sums = new Map;
    for (const d of of)
      for (const l of d.lines) {
        const [net, vat] = sums.get(l.rate) ?? [0, 0];
        sums.set(l.rate, [net + l.net * (d.exchange ?? 0), vat + l.vat * (d.exchange ?? 0)]);
      }
    for (const [rate, [net, vat]] of [...sums].sort(([a], [b]) => b - a))
      rows.push([what, `${rate}%`, Math.round(net) / 100, Math.round(vat) / 100]);
  }
  return { name: "TVA pe cote", columns: [["Facturi", 12], ["Cota", 9], ["Baz\u0103 lei", 16, "amount"], ["TVA lei", 16, "amount"]], rows };
}
var money = (name, who, of) => ({
  name,
  columns: [["Data", 11], ["Document", 18], [who, 34], ["Cod fiscal", 14], ["Factura", 16], ["Metoda", 12], ["Cont", 9], ["Moned\u0103", 9], ["Suma", 14, "amount"]],
  rows: of.map((p) => [at(p.date), p.number, p.partner, p.tax_id, p.document_number, METHODS[p.method] ?? p.method, p.account, p.currency, lei(p.amount)])
});
var ABOUT = (firm, month) => `Documentele firmei ${firm}, luna ${month}

registre.xlsx     facturi emise \u0219i primite, \xEEncas\u0103ri, pl\u0103\u021Bi, TVA pe cote \u0219i ce este de verificat
saga/             fi\u0219iere pentru SAGA C. (Import date): F_ facturi, I_ \xEEncas\u0103ri, P_ pl\u0103\u021Bi
efactura/emise    XML-ul facturilor emise prin e-Factura
efactura/primite  arhivele ANAF ale facturilor primite

Bonurile casei de marcat \u0219i extrasele de cont nu sunt \xEEn acest pachet.
`;
async function handoverZip(m, firm, to) {
  const book = await writeXlsx([
    invoices("Facturi emise", "client", m.issued),
    invoices("Facturi primite", "supplier", m.received),
    money("\xCEncas\u0103ri", "Client", m.receipts),
    money("Pl\u0103\u021Bi", "Furnizor", m.payments),
    rates(m),
    {
      name: "De verificat",
      columns: [["Ce este de verificat", 70], ["Data", 11], ["Num\u0103r", 16], ["Partener sau detalii", 40], ["Suma", 14, "amount"]],
      rows: m.notes.map((n) => [NOTES[n.note], at(n.date ?? ""), n.number ?? null, n.partner ?? null, n.amount === undefined ? null : lei(n.amount)])
    }
  ], to);
  const on = roDay(to).replaceAll(".", "-");
  const entries = [
    { name: "citeste-ma.txt", bytes: ABOUT(firm.name, to.slice(5, 7) + "." + to.slice(0, 4)) },
    { name: "registre.xlsx", bytes: book }
  ];
  if (m.issued.length)
    entries.push({ name: `saga/F_${firm.cui}_iesiri_${on}.xml`, bytes: invoicesXml(m.issued) });
  if (m.received.length)
    entries.push({ name: `saga/F_${firm.cui}_intrari_${on}.xml`, bytes: invoicesXml(m.received) });
  if (m.receipts.length)
    entries.push({ name: `saga/I_${on}.xml`, bytes: moneyXml("Incasari", m.receipts) });
  if (m.payments.length)
    entries.push({ name: `saga/P_${on}.xml`, bytes: moneyXml("Plati", m.payments) });
  return zip([...entries, ...m.files], to);
}

// engine/actions.ts
var C = "accountant_handovers";
var NOTES2 = "handover_notes";
var MAX_NOTES = 150;
var iso = (year, month, date) => new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10);
async function company(host) {
  const c = await first(host, "company_profile");
  if (!c)
    throw new ActionRefusal(409, "company_missing", "Fill in the company details in Invoicing first: the files name the firm.");
  const own = ownParty(c);
  const cui = text(own.tax_id).toUpperCase().replace(/^RO|[\s.-]/g, "");
  if (!cui)
    throw new ActionRefusal(409, "tax_code_missing", "Fill in the firm's tax code (CUI) in Invoicing, Company: SAGA tells sales from purchases by it.");
  return { own, cui };
}
async function compute(host, h) {
  const id = text(h.id);
  const { own, cui } = await company(host);
  const s = await first(host, "handover_settings");
  const accounts = { bank: text(s?.bank_account) || "5121", cash: text(s?.cash_account) || "5311", card: text(s?.card_account) || "5125" };
  const earlier = (await all(host, C, {})).filter((o) => day(o.period_start) < day(h.period_start));
  const month = await monthOf(host, own, accounts, day(h.period_start), day(h.period_end), earlier);
  for (const old of await all(host, NOTES2, { handover_id: id }))
    await host.collections.delete(NOTES2, text(old.id));
  for (const x of month.notes.slice(0, MAX_NOTES)) {
    await host.collections.insert(NOTES2, {
      handover_id: id,
      note: x.note,
      document_date: x.date || null,
      document_number: x.number || null,
      partner: x.partner || null,
      amount: x.amount === undefined ? null : x.amount / 100
    });
  }
  const row = await host.collections.update(C, id, {
    issued_count: month.issued.length,
    received_count: month.received.length,
    receipts_count: month.receipts.length,
    payments_count: month.payments.length,
    notes_count: month.notes.length,
    file_name: `contabil_${cui}_${day(h.period_start).slice(0, 7)}.zip`,
    prepared_at: new Date().toISOString()
  });
  return { row, month, firm: { name: own.name, cui } };
}
async function load(host, id) {
  const h = await host.collections.read(C, id);
  if (!h)
    throw new ActionRefusal(404, "handover_not_found", "No such hand-over.");
  return h;
}
var prepare = async (input, host) => {
  const { year, month } = input;
  const from = iso(year, month, 1);
  if (from > todayIn(host.timezone))
    throw new ActionRefusal(400, "future_period", "This month has not begun.");
  await company(host);
  const [known] = await all(host, C, { period_start: from });
  return (await compute(host, known ?? await host.collections.insert(C, { period_start: from, period_end: iso(year, month + 1, 0) }))).row;
};
var refresh = async (input, host) => (await compute(host, await load(host, input.id))).row;
var download = async (input, host) => {
  if (!host.files)
    throw new Error("This engine gives actions no host.files.");
  const { row, month, firm } = await compute(host, await load(host, input.id));
  const bytes = await handoverZip(month, firm, day(row.period_end));
  return { file: (await host.files.put(bytes, { contentType: "application/zip" })).id };
};
var remove = async (input, host) => {
  const { id } = input;
  await load(host, id);
  await host.collections.delete(C, id);
  return { id };
};
var handoverActions = { prepare, refresh, download, remove };

// engine/index.ts
var extension = {
  name: "compliance/ro/handover",
  category: "compliance",
  mountStrategy: "subapp",
  actions: handoverActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
