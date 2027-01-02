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
// engine/actions.ts
var ITEMS = "stock_items";
var PRODUCTS = "products";
var LEVELS = "stock_levels";
var MOVES = "stock_movements";
var SERIES = "purchase_order_series";
var PAGE = 500;
var TRIES = 5;
var qty = (v) => Math.round(Number(v ?? 0) * 1e4) / 1e4;
var round2 = (v) => Math.round(v * 100) / 100;
var day = (v) => String(v ?? "").slice(0, 10);
var busy = (err) => err.code === "precondition_failed";
async function load(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what}_not_found`, `No such ${what.replace("_", " ")}.`);
  return row;
}
async function all(host, collection, filter = {}) {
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
async function shift(host, productId, warehouseId, delta) {
  for (let attempt = 0;attempt < TRIES; attempt++) {
    const level = await first(host, LEVELS, { product_id: productId, warehouse_id: warehouseId });
    const before = qty(level?.quantity);
    const after = qty(before + delta);
    if (after < 0)
      throw new ActionRefusal(409, "insufficient_stock", `Only ${before} in stock.`);
    if (!level) {
      await host.collections.insert(LEVELS, { product_id: productId, warehouse_id: warehouseId, quantity: after });
      return after;
    }
    try {
      await host.collections.update(LEVELS, String(level.id), { quantity: after }, { expect: { quantity: [String(level.quantity)] } });
      return after;
    } catch (err) {
      if (!busy(err))
        throw err;
    }
  }
  throw new ActionRefusal(409, "stock_busy", "The stock level is being changed by other requests; try again.");
}
async function stockItem(host, productId) {
  const item = await first(host, ITEMS, { product_id: productId });
  if (item)
    return item;
  return host.collections.insert(ITEMS, { product_id: productId }).catch((err) => {
    if (err.code === "unique_violation")
      throw productBusy();
    throw err;
  });
}
var productBusy = () => new ActionRefusal(409, "product_busy", "The product is being changed by other requests; try again.");
async function average(host, productId, added, cost) {
  for (let attempt = 0;attempt < TRIES; attempt++) {
    const item = await stockItem(host, productId);
    const held = qty((await all(host, LEVELS, { product_id: productId })).reduce((s, l) => s + Number(l.quantity), 0));
    const before = Math.max(0, held - added);
    const avg = held > 0 ? Math.round((before * unitCost(item) + added * cost) / held * 1e4) / 1e4 : cost;
    try {
      await host.collections.update(ITEMS, String(item.id), { avg_cost: avg }, { expect: { avg_cost: [item.avg_cost == null ? null : String(item.avg_cost)] } });
      return avg;
    } catch (err) {
      if (!busy(err))
        throw err;
    }
  }
  throw productBusy();
}
var moveStock = async (input, host) => {
  const d = input;
  const transfer = d.type === "transfer";
  if (transfer !== Boolean(d.destination_warehouse_id)) {
    throw new ActionRefusal(400, "destination", "A transfer names a destination warehouse, and only a transfer does.");
  }
  if (transfer && d.destination_warehouse_id === d.warehouse_id) {
    throw new ActionRefusal(400, "same_warehouse", "A transfer goes to another warehouse.");
  }
  const product = await load(host, PRODUCTS, d.product_id, "product");
  if (product.kind === "service")
    throw new ActionRefusal(409, "not_stocked", `${product.name} is a service and has no stock.`);
  const item = await stockItem(host, d.product_id);
  const q = qty(d.quantity);
  await shift(host, d.product_id, d.warehouse_id, d.type === "out" || transfer ? -q : q);
  if (transfer)
    await shift(host, d.product_id, d.destination_warehouse_id, q);
  const adds = d.type === "in" || d.type === "return" || d.type === "adjustment";
  const own = adds ? d.unit_cost : undefined;
  const avg = own === undefined ? null : await average(host, d.product_id, q, own);
  return host.collections.insert(MOVES, {
    product_id: d.product_id,
    warehouse_id: d.warehouse_id,
    destination_warehouse_id: d.destination_warehouse_id ?? null,
    type: d.type,
    quantity: q,
    unit_cost: own ?? (d.type === "in" ? null : knownCost(item)),
    avg_cost_after: avg,
    reference: d.reference ?? null,
    note: d.note ?? null
  });
};
var takeOut = async (input, host) => {
  const d = input;
  const wanted = new Map;
  for (const l of d.lines)
    wanted.set(l.product_id, qty((wanted.get(l.product_id) ?? 0) + Number(l.quantity)));
  const warehouses = (await all(host, "warehouses", { for_shop: true, is_active: true })).sort((x, y) => String(x.name).localeCompare(String(y.name)));
  const ids = [...wanted.keys()].sort();
  const kept = new Map((warehouses.length ? await all(host, ITEMS, { product_id: { in: ids } }) : []).map((i) => [String(i.product_id), i]));
  let moved = 0;
  for (const id of ids.filter((x) => kept.has(x))) {
    const q = wanted.get(id);
    const held = new Map((await all(host, LEVELS, { product_id: id })).map((l) => [String(l.warehouse_id), qty(l.quantity)]));
    const from = warehouses.find((w) => (held.get(String(w.id)) ?? 0) >= q);
    if (!from) {
      const product = await load(host, PRODUCTS, id, "product");
      const most = Math.max(...warehouses.map((w) => held.get(String(w.id)) ?? 0));
      throw new ActionRefusal(409, "insufficient_stock", `${product.name}: ${q} to send and only ${most} in one warehouse that supplies the shop.`);
    }
    await shift(host, id, String(from.id), -q);
    await host.collections.insert(MOVES, { product_id: id, warehouse_id: from.id, type: "out", quantity: q, unit_cost: knownCost(kept.get(id)), reference: d.reference });
    moved++;
  }
  return { moved };
};
async function warehouseNamed(host, name) {
  const found = await all(host, "warehouses", { is_active: true });
  const same = (w) => String(w.name).trim().toLowerCase() === name?.trim().toLowerCase();
  const of = name ? found.filter(same) : found;
  if (of.length === 1)
    return of[0];
  const names = found.map((w) => w.name).sort().join(", ");
  if (!names)
    throw new ActionRefusal(409, "no_warehouse", "Add a warehouse in Inventory first.");
  throw new ActionRefusal(409, "which_warehouse", `Say which warehouse the goods go into: ${names}.`);
}
var takeIn = async (input, host) => {
  const d = input;
  const order = d.order ? await first(host, "purchase_orders", { number: d.order.trim() }) : null;
  if (order && ["partial", "received"].includes(String(order.status))) {
    throw new ActionRefusal(409, "already_received", `Goods of order ${order.number} were received on the order; what is left comes in there too.`);
  }
  const warehouse = await warehouseNamed(host, d.warehouse);
  let moved = 0;
  for (const l of [...d.lines].sort((x, y) => x.product_id.localeCompare(y.product_id))) {
    const product = await load(host, PRODUCTS, l.product_id, "product");
    const q = qty(l.quantity);
    if (product.kind === "service" || q <= 0)
      continue;
    await shift(host, l.product_id, String(warehouse.id), q);
    const avg = await average(host, l.product_id, q, l.unit_cost);
    await host.collections.insert(MOVES, {
      product_id: l.product_id,
      warehouse_id: warehouse.id,
      type: "in",
      quantity: q,
      unit_cost: l.unit_cost,
      avg_cost_after: avg,
      reference: d.reference
    });
    moved++;
  }
  return { moved, warehouse: warehouse.name };
};
var putBack = async (input, host) => {
  const { reference } = input;
  const out = new Map;
  for (const m of await all(host, MOVES, { reference })) {
    const key = `${m.product_id} ${m.warehouse_id}`;
    const at = out.get(key) ?? { product_id: String(m.product_id), warehouse_id: String(m.warehouse_id), quantity: 0, unit_cost: null };
    at.quantity = qty(at.quantity + (m.type === "out" ? 1 : -1) * Number(m.quantity));
    if (m.type === "out" && m.unit_cost != null)
      at.unit_cost = Number(m.unit_cost);
    out.set(key, at);
  }
  const back = [...out.values()].filter((x) => x.quantity > 0).sort((x, y) => x.product_id.localeCompare(y.product_id));
  for (const x of back) {
    await shift(host, x.product_id, x.warehouse_id, x.quantity);
    const avg = x.unit_cost === null ? null : await average(host, x.product_id, x.quantity, x.unit_cost);
    await host.collections.insert(MOVES, { ...x, type: "return", avg_cost_after: avg, reference });
  }
  return { moved: back.length };
};
async function series(host) {
  const s = await first(host, SERIES, {});
  if (s)
    return s;
  const res = await host.collections.list("purchase_orders", { sort: "number", order: "desc", limit: 1, count: "none" });
  const last = Number(/(\d+)$/.exec(String((res.records ?? [])[0]?.number ?? ""))?.[1] ?? 0);
  return host.collections.insert(SERIES, { next_number: last + 1 }).catch((err) => {
    if (err.code === "unique_violation")
      throw seriesBusy();
    throw err;
  });
}
var seriesBusy = () => new ActionRefusal(409, "series_busy", "The series is being used by other requests; try again.");
async function nextNumber(host) {
  for (let attempt = 0;attempt < TRIES; attempt++) {
    const s = await series(host);
    const n = Number(s.next_number);
    try {
      await host.collections.update(SERIES, String(s.id), { next_number: n + 1 }, { expect: { next_number: [String(s.next_number)] } });
    } catch (err) {
      if (err.code === "precondition_failed")
        continue;
      throw err;
    }
    return `PO-${String(n).padStart(5, "0")}`;
  }
  throw seriesBusy();
}
var UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function productIds(host, refs) {
  const skus = [...new Set(refs.filter((x) => !UUID.test(x)).map((x) => x.trim()))];
  const found = skus.length ? await all(host, PRODUCTS, { sku: { in: skus } }) : [];
  const bySku = new Map(found.map((p) => [String(p.sku), String(p.id)]));
  const missing = skus.filter((s) => !bySku.has(s));
  if (missing.length)
    throw new ActionRefusal(400, "product_not_found", `No product with the SKU ${missing.join(", ")}.`);
  return (ref) => bySku.get(ref.trim()) ?? ref;
}
var createPurchaseOrder = async (input, host) => {
  const d = input;
  const productId = await productIds(host, d.lines.map((l) => l.product_id));
  const lines = d.lines.map((l) => {
    const net = l.quantity_ordered * l.unit_cost;
    const tax = net * (l.tax_rate ?? 0) / 100;
    return { ...l, net, tax, total: round2(net + tax) };
  });
  const subtotal = round2(lines.reduce((s, l) => s + l.net, 0));
  const tax_amount = round2(lines.reduce((s, l) => s + l.tax, 0));
  const po = await host.collections.insert("purchase_orders", {
    number: await nextNumber(host),
    supplier_id: d.supplier_id,
    warehouse_id: d.warehouse_id ?? null,
    expected_date: d.expected_date ?? null,
    currency: d.currency ?? "RON",
    subtotal,
    tax_amount,
    total: round2(subtotal + tax_amount),
    notes: d.notes ?? null
  });
  let sort = 0;
  for (const l of lines) {
    await host.collections.insert("purchase_order_lines", {
      po_id: po.id,
      product_id: productId(l.product_id),
      quantity_ordered: l.quantity_ordered,
      unit_cost: l.unit_cost,
      tax_rate: l.tax_rate ?? 0,
      total: l.total,
      sort_order: sort++
    });
  }
  return po;
};
var sendPurchaseOrder = async (input, host) => {
  const { id } = input;
  const po = await load(host, "purchase_orders", id, "purchase_order");
  if (po.status !== "draft")
    throw new ActionRefusal(409, "not_draft", `A ${po.status} order is not sent again.`);
  return host.collections.update("purchase_orders", id, { status: "sent" }, { expect: { status: ["draft"] } });
};
var cancelPurchaseOrder = async (input, host) => {
  const { id } = input;
  const po = await load(host, "purchase_orders", id, "purchase_order");
  if (!["draft", "sent", "partial"].includes(String(po.status))) {
    throw new ActionRefusal(409, "not_cancellable", `A ${po.status} order is not cancelled.`);
  }
  return host.collections.update("purchase_orders", id, { status: "cancelled" }, { expect: { status: [String(po.status)] } });
};
var receivePurchaseOrder = async (input, host) => {
  const d = input;
  const po = await load(host, "purchase_orders", d.id, "purchase_order");
  if (!["draft", "sent", "partial"].includes(String(po.status))) {
    throw new ActionRefusal(409, "not_receivable", `A ${po.status} order takes no more goods.`);
  }
  if (!po.warehouse_id)
    throw new ActionRefusal(409, "no_warehouse", "Name the warehouse the order is received into first.");
  const foreign = String(po.currency ?? "RON") !== "RON";
  if (foreign && !d.exchange_rate) {
    throw new ActionRefusal(409, "exchange_rate", `The order is in ${po.currency}: say how many lei one is worth on the day the goods came in.`);
  }
  const inLei = (cost) => foreign ? Math.round(Number(cost) * d.exchange_rate * 1e4) / 1e4 : Number(cost);
  const warehouseId = String(po.warehouse_id);
  await host.collections.update("purchase_orders", d.id, { status: po.status }, { expect: { status: [String(po.status)] } });
  const receiving = d.lines ?? (await all(host, "purchase_order_lines", { po_id: po.id })).map((l) => ({ line_id: String(l.id), quantity_received: qty(Number(l.quantity_ordered) - Number(l.quantity_received)) })).filter((l) => l.quantity_received > 0);
  const receipts = [...receiving].sort((x, y) => x.line_id.localeCompare(y.line_id));
  for (const recv of receipts) {
    const line = await host.collections.read("purchase_order_lines", recv.line_id);
    if (!line || line.po_id !== po.id)
      throw new ActionRefusal(404, "line_not_found", "A line is not on this order.");
    const q = qty(recv.quantity_received);
    await host.collections.update("purchase_order_lines", recv.line_id, { quantity_received: qty(Number(line.quantity_received) + q) }, { expect: { quantity_received: [String(line.quantity_received)] } });
    const productId = String(line.product_id);
    if ((await load(host, PRODUCTS, productId, "product")).kind === "service")
      continue;
    let batchId = null;
    if (recv.batch_number) {
      const key = { product_id: line.product_id, warehouse_id: warehouseId, batch_number: recv.batch_number };
      const batch = await first(host, "product_batches", key);
      batchId = batch ? (await host.collections.update("product_batches", String(batch.id), { quantity: qty(Number(batch.quantity) + q) }, { expect: { quantity: [String(batch.quantity)] } })).id : (await host.collections.insert("product_batches", { ...key, quantity: q, expiry_date: recv.expiry_date ?? null, unit_cost: inLei(line.unit_cost) })).id;
    }
    await shift(host, productId, warehouseId, q);
    const avg = await average(host, productId, q, inLei(line.unit_cost));
    await host.collections.insert(MOVES, {
      product_id: productId,
      warehouse_id: warehouseId,
      type: "in",
      quantity: q,
      unit_cost: inLei(line.unit_cost),
      avg_cost_after: avg,
      reference: po.number,
      batch_id: batchId,
      po_line_id: line.id
    });
  }
  const lines = await all(host, "purchase_order_lines", { po_id: po.id });
  const status = lines.every((l) => Number(l.quantity_received) >= Number(l.quantity_ordered)) ? "received" : lines.some((l) => Number(l.quantity_received) > 0) ? "partial" : String(po.status);
  return host.collections.update("purchase_orders", d.id, { status, received_date: d.received_date ?? todayIn(host.timezone) }, { expect: { status: [String(po.status)] } });
};
var receiveLine = async (input, host) => {
  const { received_date, exchange_rate, ...line } = input;
  const row = await load(host, "purchase_order_lines", line.line_id, "order_line");
  return receivePurchaseOrder({ id: row.po_id, received_date, exchange_rate, lines: [line] }, host);
};
var SHOWN = 200;
var NONE = "00000000-0000-0000-0000-000000000000";
async function holdings(host) {
  const [levels, items, products] = await Promise.all([all(host, LEVELS), all(host, ITEMS), all(host, PRODUCTS, { is_active: true })]);
  const held = new Map;
  for (const l of levels)
    held.set(String(l.product_id), (held.get(String(l.product_id)) ?? 0) + Number(l.quantity));
  const byId = new Map(products.map((p) => [String(p.id), p]));
  return items.flatMap((item) => {
    const product = byId.get(String(item.product_id));
    return product ? [{ item, product, total_stock: qty(held.get(String(product.id)) ?? 0) }] : [];
  });
}
var lowStock = async (_input, host) => (await holdings(host)).filter(({ item, total_stock }) => Number(item.reorder_point) > 0 && total_stock <= Number(item.reorder_point)).sort((a, b) => a.total_stock - Number(a.item.reorder_point) - (b.total_stock - Number(b.item.reorder_point))).map(({ item, product, total_stock }) => ({ ...item, sku: product.sku, name: product.name, unit: product.unit, total_stock }));
var showLowStock = async (input, host) => {
  const low = await lowStock(input, host);
  return {
    view: {
      type: "list",
      collection: ITEMS,
      title: "inventory.lowStock",
      filter: [{ field: "id", op: "in", value: low.length ? low.slice(0, SHOWN).map((p) => String(p.id)) : [NONE] }],
      fields: ["product_id", "reorder_point", "reorder_qty"],
      open: "inventory.product"
    }
  };
};
var unitCost = (item) => Number(item.avg_cost ?? item.cost_price ?? 0);
var knownCost = (item) => item.avg_cost == null && !Number(item.cost_price ?? 0) ? null : unitCost(item);
var valuation = async (_input, host) => {
  const rows = (await holdings(host)).map(({ item, product, total_stock }) => ({
    id: product.id,
    name: product.name,
    sku: product.sku,
    avg_cost: unitCost(item),
    total_qty: total_stock,
    inventory_value: round2(total_stock * unitCost(item))
  })).sort((a, b) => b.inventory_value - a.inventory_value);
  return { rows, totals: { inventory_value: round2(rows.reduce((s, r) => s + r.inventory_value, 0)) } };
};
var stockValue = async (input, host) => {
  const { product_id } = input;
  if (!product_id)
    return (await valuation({}, host)).totals.inventory_value;
  const item = await first(host, ITEMS, { product_id });
  if (!item)
    return 0;
  const held = (await all(host, LEVELS, { product_id })).reduce((s, l) => s + Number(l.quantity), 0);
  return round2(qty(held) * unitCost(item));
};
function window(input, host) {
  const today = todayIn(host.timezone);
  const until = new Date(`${today}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + (input.days ?? 30));
  return [today, until.toISOString().slice(0, 10)];
}
var expiringBatches = async (input, host) => {
  const [today, until] = window(input, host);
  return (await all(host, "product_batches", { expiry_date: { lte: until } })).filter((b) => day(b.expiry_date) >= today && Number(b.quantity) > 0).sort((a, b) => day(a.expiry_date).localeCompare(day(b.expiry_date)));
};
var showExpiring = async (input, host) => {
  const [today, until] = window(input, host);
  return {
    view: {
      type: "list",
      collection: "product_batches",
      title: "inventory.expiring",
      filter: [
        { field: "expiry_date", op: "lte", value: until },
        { field: "quantity", op: "gt", value: 0 }
      ],
      fields: ["product_id", "warehouse_id", { field: "batch_number", display: "mono" }, "quantity", "expiry_date"],
      sort: "expiry_date",
      emphasisWhen: [{ field: "expiry_date", op: "lt", value: today }]
    }
  };
};
var inventoryActions = {
  moveStock,
  takeOut,
  takeIn,
  putBack,
  createPurchaseOrder,
  sendPurchaseOrder,
  cancelPurchaseOrder,
  receivePurchaseOrder,
  receiveLine,
  lowStock,
  showLowStock,
  valuation,
  stockValue,
  expiringBatches,
  showExpiring
};

// engine/index.ts
var extension = {
  actions: inventoryActions
};
var engine_default = extension;
export {
  engine_default as default
};
