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
var SESSIONS = "pos_sessions";
var ORDERS = "pos_orders";
var LOYALTY = "pos_loyalty";
var SERIES = "pos_order_series";
var PAGE = 500;
var TRIES = 5;
var UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
var POINT_VALUE = 0.01;
var CURRENCY = "RON";
var n = (v) => Number(v ?? 0);
var round2 = (v) => Math.round(v * 100) / 100;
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
    const next = n(s.next_number);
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
    const points = n(c.loyalty_points) + d.points;
    if (points < 0)
      throw new ActionRefusal(409, "insufficient_points", `The customer holds ${n(c.loyalty_points)} points.`);
    try {
      return await host.collections.update(LOYALTY, String(c.id), { loyalty_points: points, total_spent: round2(n(c.total_spent) + d.spent), visit_count: n(c.visit_count) + d.visits }, { expect: { loyalty_points: [String(c.loyalty_points)], total_spent: [String(c.total_spent)], visit_count: [String(c.visit_count)] } });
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
    opening_float: round2(d.opening_float ?? 0),
    notes: d.notes ?? null
  });
};
var recordCashMovement = async (input, host) => {
  const d = input;
  await holdOpen(host, d.session_id);
  return host.collections.insert("pos_cash_movements", {
    session_id: d.session_id,
    type: d.type,
    amount: round2(d.amount),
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
  const unit_price = l.unit_price ?? (p ? n(p.sale_price) : undefined);
  if (!product_name || unit_price === undefined)
    throw new ActionRefusal(400, "line_empty", "A line names a product, or states its own name and price.");
  const tax_rate = l.tax_rate ?? (p ? n(p.tax_rate) : undefined);
  if (tax_rate === undefined)
    throw new ActionRefusal(400, "tax_rate_missing", `"${product_name}" names no product: state its VAT rate.`);
  const net = round2(l.quantity * unit_price * (1 - (l.discount ?? 0) / 100));
  const tax = round2(net * tax_rate / 100);
  const stocked = Boolean(p) && p?.kind !== "service";
  return { stocked, product_id: p?.id ?? null, sku: p?.sku ?? null, product_name, quantity: l.quantity, unit_price, tax_rate, discount: l.discount ?? 0, net, tax, total: round2(net + tax) };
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
  const subtotal = round2(lines.reduce((s, l) => s + l.net, 0));
  const tax_amount = round2(lines.reduce((s, l) => s + l.tax, 0));
  const customer = d.customer_id ? await load(host, "partners", d.customer_id, "customer") : null;
  const points = customer ? n((await loyalty(host, String(customer.id))).loyalty_points) : 0;
  const redeemed = customer ? Math.min(d.redeem_points ?? 0, Math.floor((subtotal + tax_amount) / POINT_VALUE)) : 0;
  if (redeemed > points) {
    throw new ActionRefusal(409, "insufficient_points", `The customer holds ${points} points.`);
  }
  const loyalty_discount = round2(redeemed * POINT_VALUE);
  const total = round2(subtotal + tax_amount - loyalty_discount);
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
  for (const { net: _net, tax: _tax, stocked, ...l } of lines) {
    await host.collections.insert("pos_order_lines", { order_id: order.id, ...l });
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
    const delta = n(o.loyalty_points_redeemed) - n(o.loyalty_points_earned);
    await credit(host, String(o.customer_id), { points: delta, spent: -n(o.total), visits: 0 });
    await host.collections.insert("pos_loyalty_log", { customer_id: o.customer_id, order_id: id, delta, reason: "refund" });
  }
  return refunded;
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
  const sum = (rows, k = "total") => round2(rows.reduce((acc, r) => acc + n(r[k]), 0));
  const total_sales = sum(orders);
  const total_refunds = sum(orders.filter((o) => o.status === "refunded"));
  const cash_sales = sum(paid.filter((o) => o.payment_method === "cash"));
  const cash_movements = round2((await all(host, "pos_cash_movements", { session_id: d.id })).reduce((acc, m) => acc + SIGN[String(m.type)] * n(m.amount), 0));
  const closed = await host.collections.update(SESSIONS, d.id, {
    closing_float: round2(d.closing_float),
    expected_float: round2(n(s.opening_float) + cash_sales + cash_movements),
    ...d.notes ? { notes: d.notes } : {}
  });
  const report = await host.collections.insert("pos_z_reports", {
    session_id: d.id,
    total_sales,
    total_refunds,
    net_sales: round2(total_sales - total_refunds),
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
