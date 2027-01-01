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
var PROBLEMS = "purchase_problems";
var PARTNERS = "partners";
var ITEMS = "purchase_items";
var MESSAGES = "efactura_messages";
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
var PAGE = 500;
var RUN_MS = 35000;
async function present(host, collection, field, values) {
  if (!values.length)
    return new Set;
  const found = records(await host.collections.list(collection, { filter: { [field]: { in: values } }, fields: `id,${field}`, limit: PAGE, count: "none" }));
  return new Set(found.map((r) => String(r[field])));
}
var receive = async (input, host) => {
  const { again } = input;
  const until = Date.now() + RUN_MS;
  for (let page = 1;; page++) {
    let found;
    try {
      found = records(await host.collections.list(MESSAGES, {
        filter: { tip: "FACTURA PRIMITA", downloaded_at: { not_null: true } },
        fields: "id,anaf_id",
        sort: "created_at",
        order: "asc",
        limit: PAGE,
        page,
        count: "none"
      }));
    } catch (err) {
      if (err.status === 404)
        return;
      throw err;
    }
    const ids = found.map((m) => String(m.anaf_id));
    const here = await present(host, INVOICES, "efactura_id", ids);
    const known = again ? here : new Set([...here, ...await present(host, PROBLEMS, "efactura_id", ids)]);
    for (const m of found) {
      if (known.has(String(m.anaf_id)))
        continue;
      if (Date.now() > until)
        return;
      await take(host, String(m.id));
    }
    if (found.length < PAGE)
      return;
  }
};
async function take(host, messageId) {
  const m = await host.collections.read(MESSAGES, messageId);
  if (!m || typeof m.archive !== "string")
    return;
  const efactura_id = String(m.anaf_id);
  const listed = records(await host.collections.list(PROBLEMS, { filter: { efactura_id }, limit: 1, count: "none" }))[0];
  try {
    const bytes = Uint8Array.from(atob(m.archive), (c) => c.charCodeAt(0));
    await recordRead(host, await readFile(bytes), { source: "efactura", efactura_id });
    if (listed)
      await host.collections.delete(PROBLEMS, String(listed.id));
  } catch (err) {
    const status = err.status ?? 500;
    if (!(err instanceof Unreadable) && status >= 500)
      throw err;
    const problem = err.message.slice(0, 1000);
    if (listed)
      await host.collections.update(PROBLEMS, String(listed.id), { problem });
    else
      await host.collections.insert(PROBLEMS, { efactura_id, details: m.detalii ?? null, problem });
  }
}

// engine/jobs.ts
var jobs_default = { receive };
export {
  jobs_default as default
};
