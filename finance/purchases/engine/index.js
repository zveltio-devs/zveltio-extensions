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
// engine/archive.ts
class Unreadable extends Error {
}
var MAX_XML = 20 * 1024 * 1024;
var EOCD = 101010256;
var CENTRAL = 33639248;
var LOCAL = 67324752;
async function inflate(data) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts = [];
  let size = 0;
  for (;; ) {
    const { done, value } = await reader.read();
    if (done)
      break;
    size += value.length;
    if (size > MAX_XML) {
      await reader.cancel();
      throw new Unreadable("The XML in the archive is too large.");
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
async function invoiceXml(bytes) {
  if (bytes[0] !== 80 || bytes[1] !== 75) {
    if (bytes.length > MAX_XML)
      throw new Unreadable("The XML is too large.");
    return new TextDecoder().decode(bytes);
  }
  try {
    return await fromZip(bytes);
  } catch (err) {
    if (err instanceof Unreadable)
      throw err;
    throw new Unreadable("The archive is damaged.");
  }
}
async function fromZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== EOCD)
    end--;
  if (end < 0)
    throw new Unreadable("The archive is damaged.");
  let at = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true);i > 0; i--) {
    if (v.getUint32(at, true) !== CENTRAL)
      throw new Unreadable("The archive is damaged.");
    const method = v.getUint16(at + 10, true);
    const size = v.getUint32(at + 20, true);
    const nameLength = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    const file = name.slice(name.lastIndexOf("/") + 1);
    if (!/\.xml$/i.test(file) || /^semnatura/i.test(file))
      continue;
    if (v.getUint32(local, true) !== LOCAL)
      throw new Unreadable("The archive is damaged.");
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = new Uint8Array(bytes.slice(from, from + size));
    if (method === 0)
      return new TextDecoder().decode(data);
    if (method === 8)
      return new TextDecoder().decode(await inflate(data));
    throw new Unreadable(`The archive is compressed in a way this does not read (${method}).`);
  }
  throw new Unreadable("The archive holds no invoice.");
}

// engine/xml.ts
var ENTITIES = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
var plain = (s) => s.includes("&") ? s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{1,8});/gi, (all, e) => {
  if (e[0] !== "#")
    return ENTITIES[e] ?? all;
  const code = /^#x/i.test(e) ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code > 0 && code <= 1114111 ? String.fromCodePoint(code) : "";
}) : s;
var local = (name) => name.slice(name.indexOf(":") + 1);
var broken = () => new Unreadable("The file is not well-formed XML.");
function tagEnd(xml, from) {
  let quote = "";
  for (let i = from;i < xml.length; i++) {
    const c = xml[i];
    if (quote) {
      if (c === quote)
        quote = "";
    } else if (c === '"' || c === "'")
      quote = c;
    else if (c === ">")
      return i;
  }
  throw broken();
}
function parseXml(xml) {
  if (xml.includes("\x00"))
    throw broken();
  const top = { name: "", attrs: {}, text: "", children: [] };
  const open = [top];
  const past = (mark, from) => {
    const i = xml.indexOf(mark, from);
    if (i < 0)
      throw broken();
    return i + mark.length;
  };
  let at = 0;
  while (at < xml.length) {
    const here = open[open.length - 1];
    const lt = xml.indexOf("<", at);
    here.text += plain(xml.slice(at, lt < 0 ? xml.length : lt));
    if (lt < 0)
      break;
    if (xml.startsWith("<!--", lt))
      at = past("-->", lt + 4);
    else if (xml.startsWith("<![CDATA[", lt)) {
      at = past("]]>", lt + 9);
      here.text += xml.slice(lt + 9, at - 3);
    } else if (xml.startsWith("<?", lt))
      at = past("?>", lt + 2);
    else if (xml[lt + 1] === "!")
      throw new Unreadable("The XML declares a document type, which an invoice never does.");
    else {
      const gt = tagEnd(xml, lt);
      at = gt + 1;
      if (xml[lt + 1] === "/") {
        if (open.length < 2 || local(xml.slice(lt + 2, gt).trim()) !== here.name)
          throw broken();
        open.pop();
        continue;
      }
      const closed = xml[gt - 1] === "/";
      const tag = xml.slice(lt + 1, closed ? gt - 1 : gt);
      const name = /^[^\s/>]+/.exec(tag)?.[0];
      if (!name)
        throw broken();
      const node = { name: local(name), attrs: {}, text: "", children: [] };
      for (const m of tag.slice(name.length).matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        node.attrs[local(m[1])] = plain(m[2] ?? m[3] ?? "");
      }
      here.children.push(node);
      if (!closed) {
        if (open.length > 100)
          throw broken();
        open.push(node);
      }
    }
  }
  if (open.length !== 1 || top.children.length !== 1)
    throw broken();
  return top.children[0];
}
function all(node, path) {
  let found = node ? [node] : [];
  for (const step of path.split("/"))
    found = found.flatMap((n) => n.children.filter((c) => c.name === step));
  return found;
}
var text = (node, path) => all(node, path).map((n) => n.text.trim()).find(Boolean) ?? null;

// engine/ubl.ts
var round2 = (x) => Math.round(x * 100) / 100;
function isCui(digits) {
  if (!/^\d{2,10}$/.test(digits) || Number(digits) === 0)
    return false;
  const padded = digits.slice(0, -1).padStart(9, "0");
  let sum = 0;
  for (let i = 0;i < 9; i++)
    sum += Number(padded[i]) * Number("753217532"[i]);
  return sum * 10 % 11 % 10 === Number(digits.slice(-1));
}
function taxId(raw, country = "RO") {
  const code = String(raw ?? "").toUpperCase().replace(/[\s.-]/g, "");
  const digits = code.replace(/^RO/, "");
  if (country === "RO")
    return isCui(digits) ? digits : null;
  const foreign = /^[A-Z]{2}/.test(code) ? code : `${country}${code}`;
  return !foreign.startsWith("RO") && /^[A-Z]{2}[A-Z0-9]{2,13}$/.test(foreign) ? foreign : null;
}
function amount(node, path) {
  const t = text(node, path);
  if (t === null)
    return null;
  const n = Number(t);
  if (!Number.isFinite(n))
    throw new Unreadable(`${path} is not a number: "${t.slice(0, 40)}".`);
  return n;
}
function date(node, path) {
  const t = text(node, path);
  if (t === null)
    return null;
  const day = /^\d{4}-\d{2}-\d{2}/.exec(t)?.[0];
  if (!day || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) {
    throw new Unreadable(`${path} is not a date: "${t.slice(0, 40)}".`);
  }
  return day;
}
function supplierOf(party, root) {
  const name = text(party, "PartyLegalEntity/RegistrationName") ?? text(party, "PartyName/Name");
  if (!name)
    throw new Unreadable("The invoice does not name its supplier.");
  const country = (text(party, "PostalAddress/Country/IdentificationCode") ?? "RO").toUpperCase();
  const schemes = all(party, "PartyTaxScheme");
  const vat = schemes.filter((s) => text(s, "TaxScheme/ID") === "VAT").map((s) => text(s, "CompanyID"));
  const legal = text(party, "PartyLegalEntity/CompanyID");
  const others = [...schemes.map((s) => text(s, "CompanyID")), legal, text(party, "PartyIdentification/ID")];
  return {
    name,
    tax_id: [...vat, ...others].map((c) => taxId(c, country)).find(Boolean) ?? null,
    vat_payer: vat.some((c) => c && (country !== "RO" || /^\s*RO/i.test(c))),
    registration_no: legal && /^[JFC]\s*\d/i.test(legal) ? legal : null,
    address: [text(party, "PostalAddress/StreetName"), text(party, "PostalAddress/AdditionalStreetName")].filter(Boolean).join(", ") || null,
    city: text(party, "PostalAddress/CityName"),
    county: text(party, "PostalAddress/CountrySubentity")?.replace(/^RO-/i, "") ?? null,
    country: /^[A-Z]{2}$/.test(country) ? country : "RO",
    iban: text(root, "PaymentMeans/PayeeFinancialAccount/ID")?.replace(/\s/g, "") ?? null,
    email: text(party, "Contact/ElectronicMail"),
    phone: text(party, "Contact/Telephone")
  };
}
function readInvoice(xml) {
  const root = parseXml(xml);
  if (root.name !== "Invoice" && root.name !== "CreditNote")
    throw new Unreadable(`This is not an invoice but "${root.name}".`);
  const need = (value, what) => {
    if (value === null)
      throw new Unreadable(`The invoice states no ${what}.`);
    return value;
  };
  const credit = root.name === "CreditNote" || text(root, "InvoiceTypeCode") === "381";
  const signed = (x) => credit && x !== 0 ? -x : x;
  const currency = need(text(root, "DocumentCurrencyCode"), "currency").toUpperCase();
  const totals = all(root, "LegalMonetaryTotal")[0];
  const total = need(amount(totals, "TaxInclusiveAmount"), "total");
  const taxes = all(root, "TaxTotal");
  const inCurrency = (c) => taxes.find((t) => all(t, "TaxAmount")[0]?.attrs.currencyID?.toUpperCase() === c);
  const tax = inCurrency(currency) ?? taxes[0];
  const vat = amount(tax, "TaxAmount") ?? 0;
  const prepaid = amount(totals, "PrepaidAmount") ?? 0;
  const lines = all(root, root.name === "CreditNote" ? "CreditNoteLine" : "InvoiceLine").map((l) => {
    const quantities = all(l, root.name === "CreditNote" ? "CreditedQuantity" : "InvoicedQuantity");
    const name = text(l, "Item/Name");
    const more = text(l, "Item/Description");
    return {
      description: [name, more === name ? null : more].filter(Boolean).join(": ") || "-",
      item_code: text(l, "Item/SellersItemIdentification/ID") ?? text(l, "Item/StandardItemIdentification/ID"),
      quantity: signed(amount(l, quantities[0]?.name ?? "InvoicedQuantity") ?? 1),
      unit: quantities[0]?.attrs.unitCode ?? null,
      unit_price: (amount(l, "Price/PriceAmount") ?? 0) / (amount(l, "Price/BaseQuantity") || 1),
      vat_category: text(l, "Item/ClassifiedTaxCategory/ID"),
      vat_rate: amount(l, "Item/ClassifiedTaxCategory/Percent") ?? 0,
      net_amount: signed(need(amount(l, "LineExtensionAmount"), "amount on a line"))
    };
  });
  const buyer = all(root, "AccountingCustomerParty/Party")[0];
  return {
    supplier: supplierOf(all(root, "AccountingSupplierParty/Party")[0], root),
    lines,
    head: {
      doc_type: credit ? "credit_note" : "invoice",
      number: need(text(root, "ID"), "number"),
      issue_date: need(date(root, "IssueDate"), "date"),
      due_date: date(root, "DueDate") ?? date(root, "PaymentMeans/PaymentDueDate"),
      vat_date: date(root, "TaxPointDate"),
      vat_on_collection: text(root, "InvoicePeriod/DescriptionCode") === "432",
      currency,
      subtotal: signed(amount(totals, "TaxExclusiveAmount") ?? round2(total - vat)),
      vat_total: signed(vat),
      vat_total_ron: currency === "RON" ? null : ((x) => x === null ? null : signed(x))(amount(inCurrency("RON"), "TaxAmount")),
      total: signed(total),
      prepaid: signed(prepaid),
      payable: signed(amount(totals, "PayableAmount") ?? round2(total - prepaid)),
      vat_breakdown: all(tax, "TaxSubtotal").map((s) => ({
        category: text(s, "TaxCategory/ID"),
        rate: amount(s, "TaxCategory/Percent") ?? 0,
        base: signed(amount(s, "TaxableAmount") ?? 0),
        vat: signed(amount(s, "TaxAmount") ?? 0),
        reason: text(s, "TaxCategory/TaxExemptionReason") ?? text(s, "TaxCategory/TaxExemptionReasonCode")
      })),
      buyer_name: text(buyer, "PartyLegalEntity/RegistrationName") ?? text(buyer, "PartyName/Name"),
      buyer_tax_id: text(buyer, "PartyTaxScheme/CompanyID") ?? text(buyer, "PartyLegalEntity/CompanyID"),
      order_ref: text(root, "OrderReference/ID"),
      original_ref: text(root, "BillingReference/InvoiceDocumentReference/ID"),
      payment_ref: text(root, "PaymentMeans/PaymentID"),
      notes: all(root, "Note").map((n) => n.text.trim()).filter(Boolean).join(`
`) || null
    }
  };
}

// engine/record.ts
var INVOICES = "purchase_invoices";
var LINES = "purchase_lines";
var PAYMENTS = "purchase_payments";
var PARTNERS = "partners";
var ITEMS = "purchase_items";
var records = (res) => res.records ?? [];
async function supplierId(host, s) {
  if (!s.tax_id)
    return null;
  const known = records(await host.collections.list(PARTNERS, { filter: { tax_id: s.tax_id }, limit: 1, count: "none" }))[0];
  if (known) {
    if (!known.is_supplier)
      await host.collections.update(PARTNERS, String(known.id), { is_supplier: true });
    return String(known.id);
  }
  const { email, phone, ...rest } = s;
  const made = await host.collections.insert(PARTNERS, {
    ...rest,
    legal_name: s.name,
    is_supplier: true,
    is_customer: false,
    ...email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { email } : {},
    ...phone && /^\+?[\d\s().-]{6,20}$/.test(phone) ? { phone } : {}
  });
  return String(made.id);
}
var supplierCopy = (s) => ({
  supplier_name: s.name,
  supplier_tax_id: s.tax_id && s.vat_payer && s.country === "RO" ? `RO${s.tax_id}` : s.tax_id,
  supplier_reg_no: s.registration_no,
  supplier_address: s.address,
  supplier_city: s.city,
  supplier_county: s.county,
  supplier_country: s.country,
  supplier_iban: s.iban
});
async function sameDocument(host, of) {
  const filter = {
    number: of.number,
    issue_date: of.issue_date,
    doc_type: of.doc_type,
    ...of.supplier_id ? { supplier_id: of.supplier_id } : { supplier_name: of.supplier_name }
  };
  return records(await host.collections.list(INVOICES, { filter, limit: 1, count: "none" }))[0];
}
var itemOf = (line) => String(line.item_code || line.description).slice(0, 500);
var qty = (v) => Math.round(v * 1e4) / 1e4;
async function withProducts(host, supplierId, lines) {
  const items = [...new Set(lines.filter((l) => !l.product_id).map(itemOf))];
  if (!supplierId || !items.length)
    return lines;
  const known = new Map;
  for (let i = 0;i < items.length; i += 50) {
    const filter = { supplier_id: supplierId, item: { in: items.slice(i, i + 50) } };
    for (const k of records(await host.collections.list(ITEMS, { filter, limit: 50, count: "none" })))
      known.set(String(k.item), k);
  }
  return lines.map((l) => {
    const k = l.product_id ? undefined : known.get(itemOf(l));
    return k ? { ...l, product_id: k.product_id, stock_quantity: qty(Number(l.quantity) * Number(k.units)) } : l;
  });
}
async function insertLines(host, invoiceId, lines) {
  for (const [sort_order, l] of lines.entries())
    await host.collections.insert(LINES, { invoice_id: invoiceId, sort_order, ...l });
}
async function dropLines(host, invoiceId) {
  let stocked = null;
  for (;; ) {
    const ls = records(await host.collections.list(LINES, { filter: { invoice_id: invoiceId }, limit: 500, count: "none" }));
    for (const l of ls) {
      stocked ??= l.stocked_at;
      await host.collections.delete(LINES, String(l.id));
    }
    if (ls.length < 500)
      return stocked;
  }
}
async function recordRead(host, inv, from) {
  const supplier_id = await supplierId(host, inv.supplier);
  const row = { ...inv.head, ...supplierCopy(inv.supplier), supplier_id, ...from };
  const same = await sameDocument(host, row);
  const lines = await withProducts(host, supplier_id, inv.lines);
  if (!same) {
    const made = await host.collections.insert(INVOICES, row);
    try {
      await insertLines(host, made.id, lines);
    } catch (err) {
      await host.collections.delete(INVOICES, String(made.id));
      throw err;
    }
    return made;
  }
  const id = String(same.id);
  if (same.source !== "manual" && !(same.source === "file" && from.efactura_id)) {
    throw new ActionRefusal(409, "already_recorded", `Invoice ${same.number} of ${same.supplier_name} is already recorded.`);
  }
  if (same.source === "manual" && same.status === "received") {
    const stocked_at = await dropLines(host, id);
    await insertLines(host, id, stocked_at ? lines.map((l) => ({ ...l, stocked_at })) : lines);
    return host.collections.update(INVOICES, id, { ...row, due_date: row.due_date ?? same.due_date }, { expect: { status: ["received"] } });
  }
  if (Number(same.total) !== inv.head.total || same.currency !== inv.head.currency) {
    throw new ActionRefusal(409, "recorded_otherwise", `Invoice ${same.number} of ${same.supplier_name} is recorded with a total of ${same.total} ${same.currency}; its e-Factura says ${inv.head.total} ${inv.head.currency}.`);
  }
  return host.collections.update(INVOICES, id, from);
}
var readFile = async (bytes) => readInvoice(await invoiceXml(bytes));

// engine/actions.ts
var n = (v) => Number(v ?? 0);
var round22 = (x) => Math.sign(x) * Math.round(Math.abs(x) * 100 + 0.000001) / 100 || 0;
var filled = (d) => Object.fromEntries(Object.entries(d).filter(([, v]) => v !== "" && v != null));
async function invoice(host, id) {
  const inv = await host.collections.read(INVOICES, id);
  if (!inv)
    throw new ActionRefusal(404, "invoice_not_found", "No such supplier invoice.");
  return inv;
}
var move = (host, inv, data) => host.collections.update(INVOICES, String(inv.id), data, { expect: { status: [String(inv.status)] } });
function only(inv, statuses, why) {
  if (!statuses.includes(String(inv.status)))
    throw new ActionRefusal(409, "wrong_status", why);
}
function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
async function fromPartner(host, id) {
  const p = await host.collections.read(PARTNERS, id);
  if (!p)
    throw new ActionRefusal(404, "supplier_not_found", "No such partner.");
  if (!p.is_supplier)
    await host.collections.update(PARTNERS, id, { is_supplier: true });
  const romanian = String(p.country ?? "RO") === "RO";
  return {
    terms: n(p.payment_terms),
    copy: {
      supplier_id: id,
      supplier_name: p.legal_name || p.name,
      supplier_tax_id: p.tax_id && p.vat_payer && romanian ? `RO${p.tax_id}` : p.tax_id ?? null,
      supplier_reg_no: p.registration_no ?? null,
      supplier_address: p.address ?? null,
      supplier_city: p.city ?? null,
      supplier_county: p.county ?? null,
      supplier_country: p.country ?? "RO",
      supplier_iban: p.iban ?? null
    }
  };
}
async function linesOf(host, invoice_id) {
  const out = [];
  for (let page = 1;; page++) {
    const found = records(await host.collections.list(LINES, { filter: { invoice_id }, sort: "id", limit: 500, page, count: "none" }));
    out.push(...found);
    if (found.length < 500)
      return out;
  }
}
async function bySku(host, lines) {
  const skus = [...new Set(lines.filter((l) => l.product).map((l) => String(l.product).trim()))];
  const found = skus.length ? records(await host.collections.list("products", { filter: { sku: { in: skus } }, limit: 500, count: "none" })) : [];
  const ids = new Map(found.map((p) => [String(p.sku), p.id]));
  const missing = skus.filter((s) => !ids.has(s));
  if (missing.length)
    throw new ActionRefusal(400, "product_not_found", `No product with the SKU ${missing.join(", ")}.`);
  return ids;
}
var createInvoice = async (input, host) => {
  const { lines: typed, ...rest } = input;
  const d = filled(rest);
  const { copy, terms } = await fromPartner(host, String(d.supplier_id));
  const credit = d.doc_type === "credit_note";
  const sign = credit ? -1 : 1;
  const products = await bySku(host, typed);
  const lines = typed.map(filled).map((l) => {
    const quantity = sign * n(l.quantity ?? 1);
    return {
      description: String(l.description),
      quantity,
      unit: l.unit ?? null,
      unit_price: n(l.unit_price),
      vat_rate: n(l.vat_rate),
      net_amount: round22(quantity * n(l.unit_price)),
      ...l.product ? { product_id: products.get(String(l.product).trim()), stock_quantity: qty(quantity) } : {}
    };
  });
  const rates = new Map;
  for (const l of lines)
    rates.set(l.vat_rate, round22((rates.get(l.vat_rate) ?? 0) + n(l.net_amount)));
  const vat_breakdown = [...rates].sort(([a], [b]) => b - a).map(([rate, base]) => ({ category: null, rate, base, vat: round22(base * rate / 100), reason: null }));
  const subtotal = round22(vat_breakdown.reduce((s, b) => s + b.base, 0));
  const vat_total = round22(vat_breakdown.reduce((s, b) => s + b.vat, 0));
  const total = round22(subtotal + vat_total);
  const row = {
    ...copy,
    ...Object.fromEntries(["currency", "exchange_rate", "vat_on_collection", "notes"].filter((k) => (k in d)).map((k) => [k, d[k]])),
    doc_type: credit ? "credit_note" : "invoice",
    source: "manual",
    number: String(d.number).trim(),
    issue_date: d.issue_date,
    due_date: d.due_date ?? addDays(String(d.issue_date), terms),
    subtotal,
    vat_total,
    total,
    payable: total,
    vat_breakdown
  };
  if (await sameDocument(host, row)) {
    throw new ActionRefusal(409, "already_recorded", `Invoice ${row.number} of ${row.supplier_name} is already recorded.`);
  }
  const made = await host.collections.insert(INVOICES, row);
  await insertLines(host, made.id, await withProducts(host, copy.supplier_id, lines));
  return made;
};
var importFile = async (input, host) => {
  if (!host.files)
    throw new Error("This engine gives actions no host.files.");
  const file = await host.files.read(input.file);
  try {
    return await recordRead(host, await readFile(file.bytes), { source: "file" });
  } catch (err) {
    if (err instanceof Unreadable)
      throw new ActionRefusal(422, "unreadable", err.message);
    throw err;
  }
};
var receive = async (_input, host) => ({ job: await host.enqueue("receive", { again: true }) });
var editInvoice = async (input, host) => {
  const { id, ...rest } = input;
  const inv = await invoice(host, id);
  only(inv, ["received", "approved", "partially_paid"], "A paid or refused invoice is not changed.");
  const { supplier_id, ...data } = filled(rest);
  if (supplier_id && supplier_id !== inv.supplier_id) {
    only(inv, ["received"], "The supplier is set before the invoice is approved.");
    await fromPartner(host, String(supplier_id));
    data.supplier_id = supplier_id;
    const same = await sameDocument(host, { ...inv, supplier_id });
    if (same)
      throw new ActionRefusal(409, "already_recorded", `Invoice ${inv.number} of this supplier is already recorded.`);
  }
  if (!Object.keys(data).length)
    return inv;
  const after = await move(host, inv, data);
  if (data.supplier_id) {
    const lines = (await linesOf(host, id)).filter((l) => !l.product_id);
    for (const l of (await withProducts(host, supplier_id, lines)).filter((l) => l.product_id)) {
      await host.collections.update(LINES, String(l.id), { product_id: l.product_id, stock_quantity: l.stock_quantity });
    }
  }
  return after;
};
var setLineProduct = async (input, host) => {
  const d = filled(input);
  const line = await host.collections.read(LINES, String(d.id));
  if (!line)
    throw new ActionRefusal(404, "line_not_found", "No such line.");
  if (line.stocked_at)
    throw new ActionRefusal(409, "in_stock", "These goods are in stock already; correct them with a stock movement.");
  const inv = await invoice(host, String(line.invoice_id));
  const product_id = d.product_id ?? null;
  if (product_id && !await host.collections.read("products", String(product_id))) {
    throw new ActionRefusal(404, "product_not_found", "No such product.");
  }
  const units = n(d.units ?? 1);
  const after = await host.collections.update(LINES, String(line.id), { product_id, stock_quantity: product_id ? qty(n(line.quantity) * units) : null }, { expect: { stocked_at: [null] } });
  if (inv.supplier_id) {
    const key = { supplier_id: inv.supplier_id, item: itemOf(line) };
    const known = records(await host.collections.list(ITEMS, { filter: key, limit: 1, count: "none" }))[0];
    if (!product_id) {
      if (known)
        await host.collections.delete(ITEMS, String(known.id));
    } else if (known)
      await host.collections.update(ITEMS, String(known.id), { product_id, units });
    else
      await host.collections.insert(ITEMS, { ...key, product_id, units });
  }
  return after;
};
var intoStock = async (input, host) => {
  const { id, warehouse } = filled(input);
  const inv = await invoice(host, String(id));
  only(inv, ["received", "approved", "partially_paid", "paid"], "The goods of a refused invoice do not go into stock.");
  if (inv.doc_type !== "invoice")
    throw new ActionRefusal(409, "credit_note", "Goods given back leave the stock with a movement in Inventory.");
  const goods = (await linesOf(host, String(id))).filter((l) => l.product_id && !l.stocked_at && n(l.stock_quantity) > 0).sort((a, b) => n(a.sort_order) - n(b.sort_order));
  if (!goods.length)
    throw new ActionRefusal(409, "nothing_to_stock", "Say first which product each line is; the lines already in stock do not go in again.");
  const rate = inv.currency === "RON" ? 1 : n(inv.exchange_rate);
  if (!rate)
    throw new ActionRefusal(409, "exchange_rate", `The invoice is in ${inv.currency}: set its exchange rate first, stock is valued in lei.`);
  const stocked_at = new Date().toISOString();
  for (const l of [...goods].sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    await host.collections.update(LINES, String(l.id), { stocked_at }, { expect: { stocked_at: [null] } });
  }
  const lines = goods.map((l) => ({
    product_id: String(l.product_id),
    quantity: qty(n(l.stock_quantity)),
    unit_cost: Math.round(n(l.net_amount) * rate / n(l.stock_quantity) * 1e4) / 1e4
  }));
  const gone = new ActionRefusal(409, "inventory_missing", "Stock is kept by the extension Inventory (5.2.0 or newer), which is not active here.");
  if (!host.actions)
    throw gone;
  return host.actions.run("operations/inventory", "takeIn", {
    reference: `${inv.supplier_name}: ${inv.number}`.slice(0, 200),
    ...inv.order_ref ? { order: String(inv.order_ref).slice(0, 200) } : {},
    ...warehouse ? { warehouse } : {},
    lines
  }).catch((err) => {
    if (err.status === 404 && err.code === "not_found")
      throw gone;
    throw err;
  });
};
var statusFor = (inv, paid) => paid === round22(n(inv.payable)) ? "paid" : paid === 0 ? "approved" : "partially_paid";
var approve = async (input, host) => {
  const inv = await invoice(host, input.id);
  only(inv, ["received"], "Only an invoice waiting to be checked is approved.");
  if (!inv.supplier_id)
    throw new ActionRefusal(422, "supplier_needed", "Say first which partner this invoice is from.");
  const status = statusFor(inv, 0);
  const now = new Date().toISOString();
  return move(host, inv, { status, approved_at: now, ...status === "paid" ? { paid_at: now } : {} });
};
var reject = async (input, host) => {
  const { id, reason } = input;
  const inv = await invoice(host, id);
  only(inv, ["received", "approved"], "An invoice with payments is not refused; delete the payments first.");
  return move(host, inv, { status: "rejected", rejection_reason: reason, approved_at: null });
};
var reopen = async (input, host) => {
  const inv = await invoice(host, input.id);
  only(inv, ["approved", "rejected"], "Only an approved or refused invoice without payments goes back to be checked.");
  return move(host, inv, { status: "received", rejection_reason: null, approved_at: null });
};
var recordPayment = async (input, host) => {
  const d = filled(input);
  const inv = await invoice(host, String(d.id));
  only(inv, ["approved", "partially_paid"], "Only an approved invoice is paid.");
  const left = round22(n(inv.payable) - n(inv.amount_paid));
  const amount = round22(n(d.amount ?? left));
  if (amount === 0 || Math.sign(amount) !== Math.sign(left) || Math.abs(amount) > Math.abs(left)) {
    throw new ActionRefusal(409, "exceeds_outstanding", `A payment is at most the ${left} left, with the same sign.`);
  }
  const paid = round22(n(inv.amount_paid) + amount);
  const status = statusFor(inv, paid);
  const after = await host.collections.update(INVOICES, String(inv.id), { amount_paid: paid, status, paid_at: status === "paid" ? new Date().toISOString() : null }, { expect: { amount_paid: [String(inv.amount_paid)], status: [String(inv.status)] } });
  const payment = await host.collections.insert(PAYMENTS, {
    invoice_id: inv.id,
    amount,
    currency: inv.currency,
    payment_date: d.payment_date ?? todayIn(host.timezone),
    payment_method: d.payment_method ?? "transfer",
    reference: d.reference ?? null
  });
  return { payment, invoice: after };
};
var deletePayment = async (input, host) => {
  const { id } = input;
  const p = await host.collections.read(PAYMENTS, id);
  if (!p)
    throw new ActionRefusal(404, "payment_not_found", "No such payment.");
  const inv = await invoice(host, String(p.invoice_id));
  const paid = round22(n(inv.amount_paid) - n(p.amount));
  const after = await host.collections.update(INVOICES, String(inv.id), { amount_paid: paid, status: statusFor(inv, paid), paid_at: null }, { expect: { amount_paid: [String(inv.amount_paid)] } });
  await host.collections.delete(PAYMENTS, id);
  return after;
};
var deleteInvoice = async (input, host) => {
  const inv = await invoice(host, input.id);
  if (inv.efactura_id)
    throw new ActionRefusal(409, "from_anaf", "An invoice received through ANAF is refused, not deleted.");
  only(inv, ["received", "rejected"], "Only an invoice not approved yet is deleted.");
  await move(host, inv, { status: inv.status });
  await host.collections.delete(INVOICES, String(inv.id));
  return { deleted: inv.id };
};
var purchaseActions = {
  createInvoice,
  importFile,
  receive,
  editInvoice,
  setLineProduct,
  intoStock,
  approve,
  reject,
  reopen,
  recordPayment,
  deletePayment,
  deleteInvoice
};

// engine/index.ts
var extension = {
  actions: purchaseActions
};
var engine_default = extension;
export {
  engine_default as default
};
