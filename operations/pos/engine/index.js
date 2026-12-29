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
// engine/receipt.ts
var ro = {
  receipt: "BON",
  refunded: "RAMBURSAT",
  tax_id: "CUI",
  vat: "TVA",
  subtotal: "Total f\u0103r\u0103 TVA",
  points: "Reducere din puncte",
  total: "TOTAL",
  paid: "Pl\u0103tit",
  cash: "numerar",
  card: "card",
  transfer: "transfer bancar",
  voucher: "voucher",
  customer: "Client",
  earned: "Puncte c\xE2\u0219tigate",
  thanks: "V\u0103 mul\u021Bumim!",
  not_fiscal: "Acesta nu este un bon fiscal."
};
var WORDS = {
  ro,
  en: {
    receipt: "RECEIPT",
    refunded: "REFUNDED",
    tax_id: "Tax ID",
    vat: "VAT",
    subtotal: "Total without VAT",
    points: "Points discount",
    total: "TOTAL",
    paid: "Paid",
    cash: "cash",
    card: "card",
    transfer: "bank transfer",
    voucher: "voucher",
    customer: "Customer",
    earned: "Points earned",
    thanks: "Thank you!",
    not_fiscal: "This is not a fiscal receipt."
  },
  de: {
    receipt: "BELEG",
    refunded: "ERSTATTET",
    tax_id: "Steuernummer",
    vat: "MwSt.",
    subtotal: "Summe ohne MwSt.",
    points: "Punkterabatt",
    total: "GESAMT",
    paid: "Bezahlt",
    cash: "bar",
    card: "Karte",
    transfer: "\xDCberweisung",
    voucher: "Gutschein",
    customer: "Kunde",
    earned: "Gesammelte Punkte",
    thanks: "Vielen Dank!",
    not_fiscal: "Dies ist kein Kassenbeleg im steuerlichen Sinn."
  },
  fr: {
    receipt: "RE\xC7U",
    refunded: "REMBOURS\xC9",
    tax_id: "N\xB0 fiscal",
    vat: "TVA",
    subtotal: "Total hors TVA",
    points: "Remise fid\xE9lit\xE9",
    total: "TOTAL",
    paid: "Pay\xE9",
    cash: "esp\xE8ces",
    card: "carte",
    transfer: "virement",
    voucher: "bon",
    customer: "Client",
    earned: "Points gagn\xE9s",
    thanks: "Merci !",
    not_fiscal: "Ceci n\u2019est pas un ticket fiscal."
  },
  es: {
    receipt: "RECIBO",
    refunded: "REEMBOLSADO",
    tax_id: "NIF",
    vat: "IVA",
    subtotal: "Total sin IVA",
    points: "Descuento por puntos",
    total: "TOTAL",
    paid: "Pagado",
    cash: "efectivo",
    card: "tarjeta",
    transfer: "transferencia",
    voucher: "vale",
    customer: "Cliente",
    earned: "Puntos ganados",
    thanks: "\xA1Gracias!",
    not_fiscal: "Este no es un tique fiscal."
  },
  it: {
    receipt: "RICEVUTA",
    refunded: "RIMBORSATO",
    tax_id: "Partita IVA",
    vat: "IVA",
    subtotal: "Totale senza IVA",
    points: "Sconto punti",
    total: "TOTALE",
    paid: "Pagato",
    cash: "contanti",
    card: "carta",
    transfer: "bonifico",
    voucher: "buono",
    customer: "Cliente",
    earned: "Punti guadagnati",
    thanks: "Grazie!",
    not_fiscal: "Questo non \xE8 uno scontrino fiscale."
  },
  hu: {
    receipt: "BLOKK",
    refunded: "VISSZAT\xC9R\xCDTVE",
    tax_id: "Ad\xF3sz\xE1m",
    vat: "\xC1fa",
    subtotal: "\xD6sszesen \xE1fa n\xE9lk\xFCl",
    points: "Pontkedvezm\xE9ny",
    total: "\xD6SSZESEN",
    paid: "Fizetve",
    cash: "k\xE9szp\xE9nz",
    card: "k\xE1rtya",
    transfer: "\xE1tutal\xE1s",
    voucher: "utalv\xE1ny",
    customer: "\xDCgyf\xE9l",
    earned: "Szerzett pontok",
    thanks: "K\xF6sz\xF6nj\xFCk!",
    not_fiscal: "Ez nem ad\xF3\xFCgyi nyugta."
  },
  nl: {
    receipt: "BON",
    refunded: "TERUGBETAALD",
    tax_id: "Btw-nummer",
    vat: "Btw",
    subtotal: "Totaal zonder btw",
    points: "Puntenkorting",
    total: "TOTAAL",
    paid: "Betaald",
    cash: "contant",
    card: "kaart",
    transfer: "overschrijving",
    voucher: "tegoedbon",
    customer: "Klant",
    earned: "Verdiende punten",
    thanks: "Bedankt!",
    not_fiscal: "Dit is geen fiscale kassabon."
  },
  pl: {
    receipt: "POTWIERDZENIE",
    refunded: "ZWR\xD3CONO",
    tax_id: "NIP",
    vat: "VAT",
    subtotal: "Razem bez VAT",
    points: "Rabat za punkty",
    total: "RAZEM",
    paid: "Zap\u0142acono",
    cash: "got\xF3wka",
    card: "karta",
    transfer: "przelew",
    voucher: "bon",
    customer: "Klient",
    earned: "Zdobyte punkty",
    thanks: "Dzi\u0119kujemy!",
    not_fiscal: "To nie jest paragon fiskalny."
  }
};
var n = (v) => Number(v ?? 0);
var round2 = (v) => Math.round(v * 100) / 100;
var esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
function receiptHtml(order, lines, firm, timezone, language, currency) {
  const lang = String(language) in WORDS ? String(language) : "ro";
  const w = WORDS[lang];
  const num = (v) => new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n(v)).replace(/\s/g, " ");
  const qty = (v) => new Intl.NumberFormat(lang, { maximumFractionDigits: 3 }).format(n(v)).replace(/\s/g, " ");
  const at = new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "short", timeZone: timezone }).format(new Date(String(order.created_at))).replace(/\s/g, " ");
  const row = (label, value, bold = false) => {
    const cell = (s) => bold ? `<b>${s}</b>` : s;
    return `<tr><td>${cell(label)}</td><td align="right">${cell(value)}</td></tr>`;
  };
  const vat = new Map;
  for (const l of lines) {
    const net = round2(n(l.quantity) * n(l.unit_price) * (1 - n(l.discount) / 100));
    const rate = n(l.tax_rate);
    vat.set(rate, round2((vat.get(rate) ?? 0) + n(l.total) - net));
  }
  const place = [firm?.address, firm?.city].filter(Boolean).map(esc).join(", ");
  const head = [
    firm && `<b>${esc(firm.legal_name || firm.name)}</b>`,
    place,
    firm?.tax_id && `${w.tax_id}: ${esc(firm.tax_id)}`,
    firm?.phone && esc(firm.phone)
  ].filter(Boolean);
  const center = (text) => `<tr><td colspan="2" align="center">${text}</td></tr>`;
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="UTF-8"></head><body>
<table>${head.map((h) => center(String(h))).join("")}
${center(`<b>${w.receipt} ${esc(order.number)}</b>`)}${center(at)}${order.status === "refunded" ? center(`<b>${w.refunded}</b>`) : ""}</table>
<table>${lines.map((l) => {
    const less = n(l.discount) > 0 ? ` -${qty(l.discount)}%` : "";
    return row(`${esc(l.product_name)}<br>${qty(l.quantity)} x ${num(l.unit_price)}${less} + ${w.vat} ${qty(l.tax_rate)}%`, num(l.total));
  }).join("")}</table>
<table>${row(w.subtotal, num(order.subtotal))}
${[...vat].sort(([a], [b]) => b - a).map(([rate, tax]) => row(`${w.vat} ${qty(rate)}%`, num(tax))).join("")}
${n(order.loyalty_discount) > 0 ? row(w.points, `-${num(order.loyalty_discount)}`) : ""}
${row(w.total, `${num(order.total)} ${currency}`, true)}
${row(w.paid, w[order.payment_method] ?? esc(order.payment_method))}
${order.customer_name ? row(w.customer, esc(order.customer_name)) : ""}
${n(order.loyalty_points_earned) > 0 ? row(w.earned, String(n(order.loyalty_points_earned))) : ""}</table>
<table>${center(w.thanks)}${center(w.not_fiscal)}</table>
</body></html>`;
}

// engine/actions.ts
var SESSIONS = "pos_sessions";
var ORDERS = "pos_orders";
var LOYALTY = "pos_loyalty";
var SERIES = "pos_order_series";
var PAGE = 500;
var TRIES = 5;
var UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
var POINT_VALUE = 0.01;
var CURRENCY = "RON";
var n2 = (v) => Number(v ?? 0);
var round22 = (v) => Math.round(v * 100) / 100;
var busy = (err) => err.code === "precondition_failed";
async function load(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what}_not_found`, `No such ${what}.`);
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
async function first(host, collection, filter) {
  const res = await host.collections.list(collection, { filter, limit: 1, count: "none" });
  return (res.records ?? [])[0] ?? null;
}
var closedSession = () => new ActionRefusal(409, "session_closed", "The till session is closed.");
async function holdOpen(host, id) {
  const s = await load(host, SESSIONS, id, "session");
  if (s.status !== "open")
    throw closedSession();
  return host.collections.update(SESSIONS, id, { status: "open" }, { expect: { status: ["open"] } }).catch((err) => {
    throw busy(err) ? closedSession() : err;
  });
}
function moveStock(host, input) {
  if (!host.actions)
    throw new ActionRefusal(409, "engine_too_old", "This engine cannot run another extension's action.");
  return host.actions.run("operations/inventory", "moveStock", input);
}
async function nextNumber(host) {
  for (let attempt = 0;attempt < TRIES; attempt++) {
    const s = await first(host, SERIES, {}) ?? await host.collections.insert(SERIES, {});
    const next = n2(s.next_number);
    try {
      await host.collections.update(SERIES, String(s.id), { next_number: next + 1 }, { expect: { next_number: [String(s.next_number)] } });
    } catch (err) {
      if (busy(err))
        continue;
      throw err;
    }
    return `POS-${String(next).padStart(6, "0")}`;
  }
  throw new ActionRefusal(409, "series_busy", "The series is being used by other requests; try again.");
}
async function loyalty(host, customerId) {
  const held = await first(host, LOYALTY, { customer_id: customerId });
  if (held)
    return held;
  return host.collections.insert(LOYALTY, { customer_id: customerId }).catch((err) => {
    if (err.code === "unique_violation")
      throw customerBusy();
    throw err;
  });
}
var customerBusy = () => new ActionRefusal(409, "customer_busy", "The customer is being changed by other requests; try again.");
async function credit(host, id, d) {
  for (let attempt = 0;attempt < TRIES; attempt++) {
    const c = await loyalty(host, id);
    const points = n2(c.loyalty_points) + d.points;
    if (points < 0)
      throw new ActionRefusal(409, "insufficient_points", `The customer holds ${n2(c.loyalty_points)} points.`);
    try {
      return await host.collections.update(LOYALTY, String(c.id), { loyalty_points: points, total_spent: round22(n2(c.total_spent) + d.spent), visit_count: n2(c.visit_count) + d.visits }, { expect: { loyalty_points: [String(c.loyalty_points)], total_spent: [String(c.total_spent)], visit_count: [String(c.visit_count)] } });
    } catch (err) {
      if (!busy(err))
        throw err;
    }
  }
  throw customerBusy();
}
var openSession = async (input, host) => {
  const d = input;
  return host.collections.insert(SESSIONS, {
    name: d.name ?? null,
    warehouse_id: d.warehouse_id ?? null,
    opening_float: round22(d.opening_float ?? 0),
    notes: d.notes ?? null
  });
};
var recordCashMovement = async (input, host) => {
  const d = input;
  await holdOpen(host, d.session_id);
  return host.collections.insert("pos_cash_movements", {
    session_id: d.session_id,
    type: d.type,
    amount: round22(d.amount),
    reason: d.reason ?? null
  });
};
async function sold(host, l) {
  let p = null;
  if (l.product) {
    p = UUID.test(l.product) ? await host.collections.read("products", l.product) : await first(host, "products", { barcode: l.product }) ?? await first(host, "products", { sku: l.product });
    if (!p || !p.is_active)
      throw new ActionRefusal(404, "product_not_found", `No product on sale has the barcode or SKU "${l.product}".`);
  }
  const product_name = l.product_name || p?.name;
  if (p && l.unit_price === undefined && p.currency !== CURRENCY) {
    throw new ActionRefusal(409, "product_currency", `${p.name} is priced in ${p.currency}, the till sells in ${CURRENCY}: state the line's price.`);
  }
  const unit_price = l.unit_price ?? (p ? n2(p.sale_price) : undefined);
  if (!product_name || unit_price === undefined)
    throw new ActionRefusal(400, "line_empty", "A line names a product, or states its own name and price.");
  const tax_rate = l.tax_rate ?? (p ? n2(p.tax_rate) : undefined);
  if (tax_rate === undefined)
    throw new ActionRefusal(400, "tax_rate_missing", `"${product_name}" names no product: state its VAT rate.`);
  const net = round22(l.quantity * unit_price * (1 - (l.discount ?? 0) / 100));
  const tax = round22(net * tax_rate / 100);
  const stocked = Boolean(p) && p?.kind !== "service";
  return { stocked, product_id: p?.id ?? null, sku: p?.sku ?? null, product_name, quantity: l.quantity, unit_price, tax_rate, discount: l.discount ?? 0, net, tax, total: round22(net + tax) };
}
async function tillOf(host, id) {
  if (id)
    return id;
  const res = await host.collections.list(SESSIONS, { filter: { status: "open" }, limit: 2, count: "none" });
  const open = res.records ?? [];
  if (open.length === 0)
    throw new ActionRefusal(409, "no_open_session", "No till is open: open one first.");
  if (open.length > 1)
    throw new ActionRefusal(409, "which_session", "More than one till is open: choose which one sells.");
  return String(open[0].id);
}
var checkout = async (input, host) => {
  const d = input;
  if (d.redeem_points && !d.customer_id)
    throw new ActionRefusal(400, "no_customer", "Points are redeemed by a customer.");
  const session_id = await tillOf(host, d.session_id);
  const session = await holdOpen(host, session_id);
  const lines = [];
  for (const l of d.lines)
    lines.push(await sold(host, l));
  const subtotal = round22(lines.reduce((s, l) => s + l.net, 0));
  const tax_amount = round22(lines.reduce((s, l) => s + l.tax, 0));
  const customer = d.customer_id ? await load(host, "partners", d.customer_id, "customer") : null;
  const points = customer ? n2((await loyalty(host, String(customer.id))).loyalty_points) : 0;
  const redeemed = customer ? Math.min(d.redeem_points ?? 0, Math.floor((subtotal + tax_amount) / POINT_VALUE)) : 0;
  if (redeemed > points) {
    throw new ActionRefusal(409, "insufficient_points", `The customer holds ${points} points.`);
  }
  const loyalty_discount = round22(redeemed * POINT_VALUE);
  const total = round22(subtotal + tax_amount - loyalty_discount);
  const earned = customer ? Math.floor(total) : 0;
  const order = await host.collections.insert(ORDERS, {
    session_id,
    number: await nextNumber(host),
    payment_method: d.payment_method ?? "cash",
    customer_id: customer?.id ?? null,
    customer_name: customer?.name ?? null,
    subtotal,
    tax_amount,
    loyalty_discount,
    total,
    loyalty_points_earned: earned,
    loyalty_points_redeemed: redeemed,
    notes: d.notes ?? null
  });
  for (const [position, { net: _net, tax: _tax, stocked, ...l }] of lines.entries()) {
    await host.collections.insert("pos_order_lines", { order_id: order.id, position, ...l });
    if (stocked && session.warehouse_id) {
      await moveStock(host, {
        product_id: l.product_id,
        warehouse_id: session.warehouse_id,
        type: "out",
        quantity: l.quantity,
        reference: `pos:${order.number}`
      });
    }
  }
  if (customer) {
    await credit(host, String(customer.id), { points: earned - redeemed, spent: total, visits: 1 });
    await host.collections.insert("pos_loyalty_log", { customer_id: customer.id, order_id: order.id, delta: earned - redeemed, reason: "order" });
  }
  return order;
};
var refundOrder = async (input, host) => {
  const { id } = input;
  const o = await load(host, ORDERS, id, "order");
  if (o.status !== "paid")
    throw new ActionRefusal(409, "not_paid", "Only a paid order is refunded.");
  await holdOpen(host, String(o.session_id));
  const refunded = await host.collections.update(ORDERS, id, { status: "refunded", refunded_at: new Date().toISOString() }, { expect: { status: ["paid"] } }).catch((err) => {
    if (busy(err))
      throw new ActionRefusal(409, "not_paid", "Only a paid order is refunded.");
    throw err;
  });
  if (o.customer_id) {
    const delta = n2(o.loyalty_points_redeemed) - n2(o.loyalty_points_earned);
    await credit(host, String(o.customer_id), { points: delta, spent: -n2(o.total), visits: 0 });
    await host.collections.insert("pos_loyalty_log", { customer_id: o.customer_id, order_id: id, delta, reason: "refund" });
  }
  return refunded;
};
async function firm(host) {
  const res = await host.collections.list("company_profile", { sort: "created_at", order: "asc", limit: 1, count: "none" }).catch((err) => {
    if ([403, 404].includes(err.status ?? 0))
      return { records: [] };
    throw err;
  });
  return (res.records ?? [])[0];
}
var printReceipt = async (input, host) => {
  const { id, language } = input;
  const order = await load(host, ORDERS, id, "order");
  const lines = (await all(host, "pos_order_lines", { order_id: id })).sort((a, b) => n2(a.position) - n2(b.position));
  if (!host.pdf || !host.files)
    throw new Error("This engine gives actions no host.pdf or host.files.");
  const html = receiptHtml(order, lines, await firm(host), host.timezone, language, CURRENCY);
  const pdf = await host.pdf.render(html, { pageSize: "80mm" });
  return { file: (await host.files.put(pdf, { contentType: "application/pdf" })).id };
};
var SIGN = { float_in: 1, float_out: -1, drop: -1, payout: -1 };
var closeSession = async (input, host) => {
  const d = input;
  const s = await load(host, SESSIONS, d.id, "session");
  if (s.status !== "open")
    throw closedSession();
  await host.collections.update(SESSIONS, d.id, { status: "closed", closed_at: new Date().toISOString() }, { expect: { status: ["open"] } }).catch((err) => {
    throw busy(err) ? closedSession() : err;
  });
  const orders = await all(host, ORDERS, { session_id: d.id });
  const paid = orders.filter((o) => o.status === "paid");
  const sum = (rows, k = "total") => round22(rows.reduce((acc, r) => acc + n2(r[k]), 0));
  const total_sales = sum(orders);
  const total_refunds = sum(orders.filter((o) => o.status === "refunded"));
  const cash_sales = sum(paid.filter((o) => o.payment_method === "cash"));
  const cash_movements = round22((await all(host, "pos_cash_movements", { session_id: d.id })).reduce((acc, m) => acc + SIGN[String(m.type)] * n2(m.amount), 0));
  const closed = await host.collections.update(SESSIONS, d.id, {
    closing_float: round22(d.closing_float),
    expected_float: round22(n2(s.opening_float) + cash_sales + cash_movements),
    ...d.notes ? { notes: d.notes } : {}
  });
  const report = await host.collections.insert("pos_z_reports", {
    session_id: d.id,
    total_sales,
    total_refunds,
    net_sales: round22(total_sales - total_refunds),
    cash_sales,
    card_sales: sum(paid.filter((o) => o.payment_method === "card")),
    cash_movements,
    order_count: paid.length,
    tax_amount: sum(paid, "tax_amount")
  });
  return { session: closed, report };
};
var posActions = {
  openSession,
  recordCashMovement,
  checkout,
  refundOrder,
  printReceipt,
  closeSession
};

// engine/index.ts
var extension = {
  name: "operations/pos",
  category: "operations",
  mountStrategy: "subapp",
  actions: posActions,
  async register() {}
};
var engine_default = extension;
export {
  engine_default as default
};
