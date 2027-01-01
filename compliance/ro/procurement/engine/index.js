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
// engine/print.ts
var esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
var day = (v) => String(v ?? "").slice(0, 10).split("-").reverse().join(".");
var money = (v) => Number(v ?? 0).toFixed(2);
var quantity = (v) => String(Number(v ?? 0));
var BLANK = "....................................";
var th = (name, right = false) => `<th${right ? ' align="right"' : ""}>${name}</th>`;
var td = (value, right = false) => `<td${right ? ' align="right"' : ""}>${value}</td>`;
var line = (name, value) => value ? `${name}: ${esc(value)}<br>` : "";
var party = (title, p) => `<div><h3>${title}</h3>
${p ? `<strong>${esc(p.name)}</strong><br>${line("CUI", p.cui)}${line("Reg. com.", p.reg_com)}${line("Adresa", p.address)}${line("IBAN", p.iban)}${line("Banca", p.bank)}${line("Telefon", p.phone)}${line("E-mail", p.email)}` : `${BLANK}<br>CUI: ${BLANK}<br>Adresa: ${BLANK}`}</div>`;
var signatures = (names) => `<table><tr>${names.map((n) => td(`${n}<br><br><br>${BLANK.slice(0, 24)}`)).join("")}</tr></table>`;
var page = (title, number, date, body) => `<!DOCTYPE html><html lang="ro"><head><meta charset="UTF-8"></head><body>
<h1>${title}</h1><div>nr. ${esc(number)} din ${esc(day(date))}</div>${body}</body></html>`;
function orderHtml(order, lines, buyer, supplier) {
  const cur = esc(order.currency);
  const state = { draft: "CIORN\u0102, neaprobat\u0103", cancelled: "ANULAT\u0102" }[String(order.status)];
  return page(`COMAND\u0102 DE ACHIZI\u021AIE${state ? ` (${state})` : ""}`, order.number, order.date, `<div>${party("Cump\u0103r\u0103tor", buyer)}${party("Furnizor", supplier)}</div>
<p>${esc(order.description)}</p>
<table><tr>${th("Nr.")}${th("Denumire")}${th("U.M.")}${th("Cantitate", true)}${th("Pre\u021B unitar", true)}${th("TVA %", true)}${th("Valoare", true)}${th("TVA", true)}</tr>
${lines.map((l, i) => `<tr>${td(String(i + 1))}${td(esc(l.description))}${td(esc(l.unit))}${td(quantity(l.quantity), true)}${td(money(l.unit_price), true)}${td(quantity(l.vat_rate), true)}${td(money(l.total), true)}${td(money(l.vat), true)}</tr>`).join(`
`)}</table>
<table>
<tr>${td("Valoare f\u0103r\u0103 TVA")}${td(`${money(order.subtotal)} ${cur}`, true)}</tr>
<tr>${td("TVA")}${td(`${money(order.vat_total)} ${cur}`, true)}</tr>
<tr>${td("<strong>TOTAL</strong>")}${td(`<strong>${money(order.total)} ${cur}</strong>`, true)}</tr></table>
${order.notes ? `<p><strong>Observa\u021Bii:</strong> ${esc(order.notes)}</p>` : ""}
${signatures(["\xCEntocmit", "Aprobat", "Confirmat de furnizor"])}`);
}
function receptionHtml(note, lines, order, buyer) {
  return page(`NOT\u0102 DE RECEP\u021AIE \u0218I CONSTATARE DE DIFEREN\u021AE${note.status === "draft" ? " (CIORN\u0102, neconfirmat\u0103)" : ""}`, note.number, note.date, `<div>${party("Unitatea", buyer)}
<div><h3>Furnizor</h3><strong>${esc(note.supplier_name)}</strong><br>
Document \xEEnso\u021Bitor: ${esc(note.supplier_document) || BLANK}<br>${order ? `Comanda: ${esc(order.number)} din ${esc(day(order.date))}` : ""}</div></div>
<table><tr>${th("Nr.")}${th("Denumire")}${th("U.M.")}${th("Cantitate conform documentelor", true)}${th("Cantitate recep\u021Bionat\u0103", true)}${th("Diferen\u021B\u0103", true)}${th("Pre\u021B unitar", true)}${th("Valoare", true)}</tr>
${lines.map((l, i) => {
    const off = Math.round((Number(l.received_qty) - Number(l.ordered_qty)) * 1e6) / 1e6;
    return `<tr>${td(String(i + 1))}${td(esc(l.description))}${td(esc(l.unit))}${td(quantity(l.ordered_qty), true)}${td(quantity(l.received_qty), true)}${td(off ? `${off > 0 ? "+" : ""}${off}` : "-", true)}${td(money(l.unit_price), true)}${td(money(l.total), true)}</tr>`;
  }).join(`
`)}
<tr><td colspan="7"><strong>TOTAL (${esc(note.currency)})</strong></td>${td(`<strong>${money(note.total_value)}</strong>`, true)}</tr></table>
<p><strong>Diferen\u021Be constatate:</strong> ${esc(note.discrepancies) || "-"}</p>
${signatures(["Comisia de recep\u021Bie", "Primit \xEEn gestiune", "Data"])}`);
}

// engine/actions.ts
var O = "procurement_orders";
var N = "procurement_reception_notes";
var S = "partners";
var E = "procurement_supplier_evaluations";
var B = "procurement_budget_lines";
var D = "procurement_order_decisions";
var OL = "procurement_order_lines";
var NL = "procurement_reception_lines";
var OI = "procurement_order_invoices";
var PAGE = 500;
var SPENT = ["approved", "received"];
var cents = (x) => Math.round(x * 100);
var money2 = (c) => c / 100;
async function load(host, collection, id, code, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, code, `No such ${what}.`);
  return row;
}
async function all(host, collection, filter) {
  const out = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE, page, sort: "id", count: "none" });
    const recs = res.records ?? [];
    out.push(...recs);
    if (recs.length < PAGE)
      return out;
  }
}
var cuiOf = (p) => p.vat_payer && /^\d/.test(String(p.tax_id ?? "")) ? `RO${p.tax_id}` : p.tax_id;
async function supplierOf(host, d) {
  let s = null;
  if (d.supplier_id)
    s = await load(host, S, d.supplier_id, "supplier_not_found", "supplier");
  else if (d.supplier_cui)
    [s] = (await host.collections.list(S, { filter: { tax_id: d.supplier_cui.replace(/^\s*RO|\s/gi, "") }, limit: 1 })).records;
  if (s) {
    if (s.is_active === false)
      throw new ActionRefusal(409, "supplier_inactive", "An inactive supplier takes no new orders.");
    const supplier_cui = cuiOf(s) || d.supplier_cui;
    if (!supplier_cui)
      throw new ActionRefusal(409, "supplier_cui_missing", `${s.name} has no CUI: add it to the partner first.`);
    return { supplier_id: s.id, supplier_name: s.legal_name || s.name, supplier_cui };
  }
  if (!d.supplier_name || !d.supplier_cui)
    throw new ActionRefusal(400, "supplier_required", "Name a registered supplier, or give the supplier name and CUI.");
  return { supplier_name: d.supplier_name, supplier_cui: d.supplier_cui };
}
async function move(host, collection, id, from, change, code, message) {
  const r = await load(host, collection, id, collection === O ? "order_not_found" : "note_not_found", collection === O ? "order" : "reception note");
  if (!from.includes(String(r.status)))
    throw new ActionRefusal(409, code, message);
  return host.collections.update(collection, id, change, { expect: { status: from } });
}
async function withProducts(host, items) {
  const skus = [...new Set(items.flatMap((i) => i.product?.trim() || []))];
  const bySku = new Map((skus.length ? await all(host, "products", { sku: { in: skus } }) : []).map((p) => [String(p.sku), p]));
  return items.map(({ product, ...i }, at) => {
    const sku = product?.trim();
    const p = sku ? bySku.get(sku) : undefined;
    if (sku && !p)
      throw new ActionRefusal(400, "product_not_found", `No product with the SKU ${sku}.`);
    const description = i.description || p?.name;
    if (!description)
      throw new ActionRefusal(400, "description_required", `Line ${at + 1}: name a product, or describe what it is.`);
    return { ...i, description: String(description), unit: i.unit || p?.unit || "BUC", ...p ? { product_id: p.id } : {} };
  });
}
var createOrder = async (input, host) => {
  const { items, supplier_id, supplier_name, supplier_cui, ...d } = input;
  const currency = String(d.currency ?? "RON");
  if (d.budget_line_id) {
    const b = await load(host, B, String(d.budget_line_id), "budget_line_not_found", "budget line");
    if (b.currency !== currency)
      throw new ActionRefusal(409, "budget_currency", `Budget line ${b.code} is in ${b.currency}, the order in ${currency}.`);
  }
  let subtotal = 0;
  let vat = 0;
  const lines = (await withProducts(host, items)).map((i) => {
    const net = cents(i.quantity * i.unit_price);
    const tax = Math.round(net * i.vat_rate / 100);
    subtotal += net;
    vat += tax;
    return { ...i, total: money2(net), vat: money2(tax) };
  });
  const order = await host.collections.insert(O, {
    ...d,
    currency,
    ...await supplierOf(host, { supplier_id, supplier_name, supplier_cui }),
    subtotal: money2(subtotal),
    vat_total: money2(vat),
    total: money2(subtotal + vat),
    status: "draft"
  });
  for (const [position, l] of lines.entries())
    await host.collections.insert(OL, { order_id: order.id, position, ...l });
  return order;
};
var deleteDraft = async (input, host) => {
  const { id } = input;
  await move(host, O, id, ["draft"], { status: "draft" }, "order_not_draft", "Only a draft order is deleted; cancel an approved one.");
  await host.collections.delete(O, id);
  return { id };
};
var approveOrder = async (input, host) => {
  const { id } = input;
  const order = await move(host, O, id, ["draft"], { status: "approved", approved_at: new Date().toISOString() }, "order_not_draft", "Only a draft order is approved.");
  await host.collections.insert(D, { order_id: id, decision: "approved", order_author: order.created_by });
  return order;
};
var receiveOrder = async (input, host) => {
  const { id } = input;
  return move(host, O, id, ["approved"], { status: "received", received_at: new Date().toISOString() }, "order_not_approved", "Only an approved order is received.");
};
var cancelOrder = async (input, host) => {
  const { id, reason } = input;
  const order = await move(host, O, id, ["draft", "approved"], { status: "cancelled", cancellation_reason: reason, cancelled_at: new Date().toISOString() }, "order_not_cancellable", "Only a draft or approved order is cancelled.");
  await host.collections.insert(D, { order_id: id, decision: "cancelled", reason, order_author: order.created_by });
  return order;
};
var linkInvoices = async (input, host) => {
  const d = input;
  const o = await load(host, O, d.id, "order_not_found", "order");
  if (!SPENT.includes(String(o.status)))
    throw new ActionRefusal(409, "order_not_approved", "Invoices are tied only to an approved order.");
  const number = d.number?.trim();
  const found = await all(host, "purchase_invoices", {
    ...number ? { number } : { order_ref: o.number },
    ...o.supplier_id ? { supplier_id: o.supplier_id } : { supplier_tax_id: o.supplier_cui }
  }).catch((err) => {
    if (err.status !== 404)
      throw err;
    throw new ActionRefusal(409, "purchases_missing", "Supplier invoices are kept by the extension of that name, which is not active here.");
  });
  const invoices = found.filter((i) => i.status !== "rejected");
  if (!invoices.length) {
    throw new ActionRefusal(404, "invoice_not_found", number ? `No invoice ${number} from ${o.supplier_name}.` : `No invoice from ${o.supplier_name} names order ${o.number}; give its number.`);
  }
  const tied = new Set((await all(host, OI, { order_id: o.id })).map((t) => t.invoice_id));
  const fresh = invoices.filter((i) => !tied.has(i.id));
  for (const i of fresh) {
    await host.collections.insert(OI, { order_id: o.id, invoice_id: i.id, number: i.number, issue_date: i.issue_date, total: i.total, currency: i.currency });
  }
  return { linked: fresh.length };
};
var unlinkInvoice = async (input, host) => {
  const { id } = input;
  await load(host, OI, id, "invoice_not_found", "tied invoice");
  await host.collections.delete(OI, id);
  return { id };
};
var createReceptionNote = async (input, host) => {
  const { items, order_id, supplier_id, supplier_name, ...d } = input;
  let from;
  if (order_id) {
    const o = await load(host, O, order_id, "order_not_found", "order");
    if (!SPENT.includes(String(o.status)))
      throw new ActionRefusal(409, "order_not_approved", "Goods are received only against an approved order.");
    from = { order_id, supplier_id: o.supplier_id ?? null, supplier_name: o.supplier_name, currency: o.currency };
  } else if (supplier_id) {
    const s = await load(host, S, supplier_id, "supplier_not_found", "supplier");
    from = { supplier_id, supplier_name: s.legal_name || s.name };
  } else if (supplier_name) {
    from = { supplier_name };
  } else {
    throw new ActionRefusal(400, "supplier_required", "Name an order, a registered supplier or the supplier name.");
  }
  const received = items ?? (order_id ? await all(host, OL, { order_id }) : []).sort(byPosition).map((l) => ({ ...l.product_id ? { product_id: l.product_id } : {}, description: String(l.description), ordered_qty: Number(l.quantity), received_qty: Number(l.quantity), unit: l.unit, unit_price: Number(l.unit_price) }));
  if (received.length === 0)
    throw new ActionRefusal(400, "items_required", "State what was received, or name the order it came from.");
  let total = 0;
  const lines = (await withProducts(host, received)).map((i) => {
    const c = cents(i.received_qty * i.unit_price);
    total += c;
    return { ...i, total: money2(c) };
  });
  const note = await host.collections.insert(N, { ...d, ...from, total_value: money2(total), status: "draft" });
  for (const [position, l] of lines.entries())
    await host.collections.insert(NL, { note_id: note.id, position, ...l });
  return note;
};
var confirmReceptionNote = async (input, host) => {
  const { id } = input;
  return move(host, N, id, ["draft"], { status: "confirmed", confirmed_at: new Date().toISOString() }, "note_not_draft", "A reception note is confirmed once.");
};
async function buyer(host) {
  try {
    const [c] = (await host.collections.list("company_profile", { limit: 1 })).records;
    if (!c)
      return null;
    const address = [c.address, c.city, c.county].filter(Boolean).join(", ");
    return { name: c.legal_name || c.name, cui: c.tax_id && `${c.vat_payer ? "RO" : ""}${c.tax_id}`, reg_com: c.reg_no, address, phone: c.phone, email: c.email };
  } catch (err) {
    if (![403, 404].includes(Number(err.status)))
      throw err;
    return null;
  }
}
async function print(host, html) {
  if (!host.pdf || !host.files)
    throw new Error("This engine gives actions no host.pdf or host.files.");
  const pdf = await host.pdf.render(html, { pageSize: "A4", margin: 40 });
  return { file: (await host.files.put(pdf, { contentType: "application/pdf" })).id };
}
var byPosition = (x, y) => Number(x.position) - Number(y.position);
var printOrder = async (input, host) => {
  const { id } = input;
  const order = await load(host, O, id, "order_not_found", "order");
  const known = order.supplier_id ? await host.collections.read(S, String(order.supplier_id)) : null;
  const address = [known?.address, known?.city, known?.county].filter(Boolean).join(", ");
  const supplier = { ...known, address, reg_com: known?.registration_no, name: order.supplier_name, cui: order.supplier_cui };
  return print(host, orderHtml(order, (await all(host, OL, { order_id: id })).sort(byPosition), await buyer(host), supplier));
};
var printReceptionNote = async (input, host) => {
  const { id } = input;
  const note = await load(host, N, id, "note_not_found", "reception note");
  const order = note.order_id ? await host.collections.read(O, String(note.order_id)) : null;
  return print(host, receptionHtml(note, (await all(host, NL, { note_id: id })).sort(byPosition), order, await buyer(host)));
};
var evaluateSupplier = async (input, host) => {
  const d = input;
  await load(host, S, d.supplier_id, "supplier_not_found", "supplier");
  const row = {
    ...d,
    notes: d.notes ?? null,
    overall_score: Math.round((Number(d.quality_score) + Number(d.delivery_score) + Number(d.price_score)) / 3 * 100) / 100
  };
  const [prev] = await all(host, E, { supplier_id: d.supplier_id, period: d.period });
  return prev ? host.collections.update(E, String(prev.id), row) : host.collections.insert(E, row);
};
var budgetRemaining = async (input, host) => {
  const { id } = input;
  const line = await load(host, B, id, "budget_line_not_found", "budget line");
  const orders = await all(host, O, { budget_line_id: id, status: { in: SPENT } });
  return money2(orders.reduce((left, o) => left - cents(Number(o.total)), cents(Number(line.allocated))));
};
var budgetReport = async (input, host) => {
  const { year } = input;
  const lines = await all(host, B, year === undefined ? {} : { year });
  const spent = new Map;
  for (const o of await all(host, O, { status: { in: SPENT } }))
    if (o.budget_line_id)
      spent.set(String(o.budget_line_id), (spent.get(String(o.budget_line_id)) ?? 0) + cents(Number(o.total)));
  const data = lines.map((l) => {
    const s = spent.get(String(l.id)) ?? 0;
    return { ...l, spent: money2(s), remaining: money2(cents(Number(l.allocated)) - s) };
  }).sort((x, y) => String(x.code).localeCompare(String(y.code)));
  return { data };
};
var spendingReport = async (input, host) => {
  const d = input;
  const year = d.year ?? Number(todayIn(host.timezone).slice(0, 4));
  const orders = await all(host, O, {
    status: { in: SPENT },
    date: { starts_with: String(year) },
    ...d.supplier_id && { supplier_id: d.supplier_id }
  });
  const group = (key) => {
    const m = new Map;
    for (const o of orders) {
      const k = { ...key(o), currency: o.currency };
      const id = JSON.stringify(k);
      const g = m.get(id) ?? { ...k, total: 0, count: 0 };
      g.total += cents(Number(o.total));
      g.count++;
      m.set(id, g);
    }
    return [...m.values()].map((g) => ({ ...g, total: money2(g.total) }));
  };
  const byTotal = (x, y) => y.total - x.total;
  const rows = {
    category: () => group((o) => ({ category: o.category ?? null })).sort(byTotal),
    month: () => group((o) => ({ month: String(o.date).slice(0, 7) })).sort((x, y) => String(x.month).localeCompare(String(y.month))),
    supplier: () => group((o) => ({ supplier_name: o.supplier_name, supplier_cui: o.supplier_cui })).sort(byTotal).slice(0, 20)
  }[d.by]();
  return { rows, totals: { year } };
};
var procurementActions = {
  createOrder,
  deleteDraft,
  approveOrder,
  receiveOrder,
  cancelOrder,
  linkInvoices,
  unlinkInvoice,
  createReceptionNote,
  confirmReceptionNote,
  printOrder,
  printReceptionNote,
  evaluateSupplier,
  budgetRemaining,
  budgetReport,
  spendingReport
};

// engine/index.ts
var extension = {
  actions: procurementActions
};
var engine_default = extension;
export {
  engine_default as default
};
