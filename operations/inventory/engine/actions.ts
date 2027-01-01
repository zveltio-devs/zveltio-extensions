import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';

// What inventory does beyond plain edits, as actions (`POST /ext/operations/inventory/actions/<name>`).
// The engine runs each as the caller, inside the request transaction, through
// the data API (`host.collections`): the collections' permissions, column
// rules, revisions, flows and audit are a PATCH's own, and a throw rolls back
// everything the action wrote — a transfer leaves both warehouses or neither.
// Warehouses, batches and what is stocked of a product (its cost price
// and reorder point) are plain edits through `/api/data`; stock, movements, average cost, batch quantities and an
// order's number, status and receipts are written only here (`writtenBy`). Who may move stock or receive an order is the engine's
// rules on these collections, not this file's. The product itself and the
// supplier are `masterdata`'s records (ADR 0101), and so is a variant, a product
// `variant_of` another (ADR 0103); a product costs what its
// `stock_items` row says, so who sells it need not see that.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const ITEMS = 'stock_items';
const PRODUCTS = 'products';
const LEVELS = 'stock_levels';
const MOVES = 'stock_movements';
const SERIES = 'purchase_order_series';
const PAGE = 500;
const TRIES = 5;

/** Quantities keep four decimals; sums of floats do not stay on them by themselves. */
const qty = (v: unknown) => Math.round(Number(v ?? 0) * 1e4) / 1e4;
const round2 = (v: number) => Math.round(v * 100) / 100;
const day = (v: unknown) => String(v ?? '').slice(0, 10);
const busy = (err: unknown) => (err as { code?: unknown }).code === 'precondition_failed';

async function load(host: Host, collection: string, id: string, what: string) {
  const row = await host.collections.read(collection, id);
  if (!row) throw new ActionRefusal(404, `${what}_not_found`, `No such ${what.replace('_', ' ')}.`);
  return row;
}

/** Every record matching `filter`, page by page. */
async function all(host: Host, collection: string, filter: Row = {}): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; ; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE, page, sort: 'id', count: 'none' });
    const recs = (res.records as Row[]) ?? [];
    out.push(...recs);
    if (recs.length < PAGE) return out;
  }
}

async function first(host: Host, collection: string, filter: Row): Promise<Row | null> {
  const res = await host.collections.list(collection, { filter, limit: 1, count: 'none' });
  return ((res.records as Row[]) ?? [])[0] ?? null;
}

/**
 * Add `delta` to what a warehouse holds of a product, and answer the new
 * quantity. The write happens only if nobody changed the level since it was
 * read (`expect`), so two sales of the last unit cannot both pass: the second
 * waits on the row, fails the precondition, reads again and is refused.
 */
async function shift(host: Host, productId: string, warehouseId: string, delta: number): Promise<number> {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const level = await first(host, LEVELS, { product_id: productId, warehouse_id: warehouseId });
    const before = qty(level?.quantity);
    const after = qty(before + delta);
    if (after < 0) throw new ActionRefusal(409, 'insufficient_stock', `Only ${before} in stock.`);
    if (!level) {
      await host.collections.insert(LEVELS, { product_id: productId, warehouse_id: warehouseId, quantity: after });
      return after;
    }
    try {
      await host.collections.update(LEVELS, String(level.id), { quantity: after }, { expect: { quantity: [String(level.quantity)] } });
      return after;
    } catch (err) {
      if (!busy(err)) throw err;
    }
  }
  throw new ActionRefusal(409, 'stock_busy', 'The stock level is being changed by other requests; try again.');
}

/** What is kept about a product in stock, made with its first movement. */
async function stockItem(host: Host, productId: string): Promise<Row> {
  const item = await first(host, ITEMS, { product_id: productId });
  if (item) return item;
  // Two first movements at once meet on the unique product: the loser's
  // transaction is aborted by then, so it is refused and its retry finds the row.
  return host.collections.insert(ITEMS, { product_id: productId }).catch((err) => {
    if ((err as { code?: unknown }).code === 'unique_violation') throw productBusy();
    throw err;
  });
}

const productBusy = () => new ActionRefusal(409, 'product_busy', 'The product is being changed by other requests; try again.');

/**
 * The product's weighted-average cost after `added` units at `cost` came in,
 * already counted in its levels. A product never costed (`avg_cost` null) averages
 * from its cost price, so the first receipt does not dilute the stock on hand to zero.
 */
async function average(host: Host, productId: string, added: number, cost: number): Promise<number> {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const item = await stockItem(host, productId);
    const held = qty((await all(host, LEVELS, { product_id: productId })).reduce((s, l) => s + Number(l.quantity), 0));
    const before = Math.max(0, held - added);
    const avg = held > 0 ? Math.round(((before * unitCost(item) + added * cost) / held) * 1e4) / 1e4 : cost;
    try {
      await host.collections.update(ITEMS, String(item.id), { avg_cost: avg }, { expect: { avg_cost: [item.avg_cost == null ? null : String(item.avg_cost)] } });
      return avg;
    } catch (err) {
      if (!busy(err)) throw err;
    }
  }
  throw productBusy();
}

const moveStock: ExtensionAction = async (input, host) => {
  const d = input as {
    product_id: string;
    warehouse_id: string;
    type: 'in' | 'out' | 'transfer' | 'adjustment' | 'return';
    quantity: number;
    destination_warehouse_id?: string;
    unit_cost?: number;
    reference?: string;
    note?: string;
  };
  const transfer = d.type === 'transfer';
  if (transfer !== Boolean(d.destination_warehouse_id)) {
    throw new ActionRefusal(400, 'destination', 'A transfer names a destination warehouse, and only a transfer does.');
  }
  if (transfer && d.destination_warehouse_id === d.warehouse_id) {
    throw new ActionRefusal(400, 'same_warehouse', 'A transfer goes to another warehouse.');
  }
  const product = await load(host, PRODUCTS, d.product_id, 'product');
  if (product.kind === 'service') throw new ActionRefusal(409, 'not_stocked', `${product.name} is a service and has no stock.`);
  const item = await stockItem(host, d.product_id);
  const q = qty(d.quantity);
  await shift(host, d.product_id, d.warehouse_id, d.type === 'out' || transfer ? -q : q);
  if (transfer) await shift(host, d.product_id, d.destination_warehouse_id!, q);
  // Goods leave at what they cost; only what comes in may say a cost of its own.
  const adds = d.type === 'in' || d.type === 'return' || d.type === 'adjustment';
  const own = adds ? d.unit_cost : undefined;
  const avg = own === undefined ? null : await average(host, d.product_id, q, own);
  return host.collections.insert(MOVES, {
    product_id: d.product_id,
    warehouse_id: d.warehouse_id,
    destination_warehouse_id: d.destination_warehouse_id ?? null,
    type: d.type,
    quantity: q,
    unit_cost: own ?? (d.type === 'in' ? null : knownCost(item)),
    avg_cost_after: avg,
    reference: d.reference ?? null,
    note: d.note ?? null,
  });
};

/**
 * Goods sent for an order of another extension, the shop's say, in one call:
 * each line from the first of the warehouses that supply the shop (`for_shop`)
 * to have all of it. Only what is kept in stock moves, so a firm that does not
 * say which warehouse supplies its shop, or a product it does not count, is not
 * held up (ADR 0103).
 */
const takeOut: ExtensionAction = async (input, host) => {
  const d = input as { reference: string; lines: { product_id: string; quantity: number }[] };
  const wanted = new Map<string, number>();
  for (const l of d.lines) wanted.set(l.product_id, qty((wanted.get(l.product_id) ?? 0) + Number(l.quantity)));
  const warehouses = (await all(host, 'warehouses', { for_shop: true, is_active: true })).sort((x, y) => String(x.name).localeCompare(String(y.name)));
  const ids = [...wanted.keys()].sort();
  const kept = new Map((warehouses.length ? await all(host, ITEMS, { product_id: { in: ids } }) : []).map((i) => [String(i.product_id), i]));
  let moved = 0;
  // Products in one order: two orders take the same rows in the same order and never deadlock.
  for (const id of ids.filter((x) => kept.has(x))) {
    const q = wanted.get(id)!;
    const held = new Map((await all(host, LEVELS, { product_id: id })).map((l) => [String(l.warehouse_id), qty(l.quantity)]));
    const from = warehouses.find((w) => (held.get(String(w.id)) ?? 0) >= q);
    if (!from) {
      const product = await load(host, PRODUCTS, id, 'product');
      const most = Math.max(...warehouses.map((w) => held.get(String(w.id)) ?? 0));
      throw new ActionRefusal(409, 'insufficient_stock', `${product.name}: ${q} to send and only ${most} in one warehouse that supplies the shop.`);
    }
    await shift(host, id, String(from.id), -q);
    await host.collections.insert(MOVES, { product_id: id, warehouse_id: from.id, type: 'out', quantity: q, unit_cost: knownCost(kept.get(id)!), reference: d.reference });
    moved++;
  }
  return { moved };
};

/** The warehouse of that name, or the only one there is. */
async function warehouseNamed(host: Host, name?: string): Promise<Row> {
  const found = await all(host, 'warehouses', { is_active: true });
  const same = (w: Row) => String(w.name).trim().toLowerCase() === name?.trim().toLowerCase();
  const of = name ? found.filter(same) : found;
  if (of.length === 1) return of[0]!;
  const names = found.map((w) => w.name).sort().join(', ');
  if (!names) throw new ActionRefusal(409, 'no_warehouse', 'Add a warehouse in Inventory first.');
  throw new ActionRefusal(409, 'which_warehouse', `Say which warehouse the goods go into: ${names}.`);
}

/**
 * Goods that came in with a document of another extension, a supplier's invoice
 * say, each line at its cost in lei. `order` is the purchase order the document
 * names: what was received on that order is in stock already, so it is refused.
 */
const takeIn: ExtensionAction = async (input, host) => {
  const d = input as { reference: string; order?: string; warehouse?: string; lines: { product_id: string; quantity: number; unit_cost: number }[] };
  const order = d.order ? await first(host, 'purchase_orders', { number: d.order.trim() }) : null;
  if (order && ['partial', 'received'].includes(String(order.status))) {
    throw new ActionRefusal(409, 'already_received', `Goods of order ${order.number} were received on the order; what is left comes in there too.`);
  }
  const warehouse = await warehouseNamed(host, d.warehouse);
  let moved = 0;
  // Products in one order, as `takeOut`.
  for (const l of [...d.lines].sort((x, y) => x.product_id.localeCompare(y.product_id))) {
    const product = await load(host, PRODUCTS, l.product_id, 'product');
    const q = qty(l.quantity);
    if (product.kind === 'service' || q <= 0) continue;
    await shift(host, l.product_id, String(warehouse.id), q);
    const avg = await average(host, l.product_id, q, l.unit_cost);
    await host.collections.insert(MOVES, {
      product_id: l.product_id,
      warehouse_id: warehouse.id,
      type: 'in',
      quantity: q,
      unit_cost: l.unit_cost,
      avg_cost_after: avg,
      reference: d.reference,
    });
    moved++;
  }
  return { moved, warehouse: warehouse.name };
};

/** What `takeOut` took under a reference and is not back yet, back where it was, at the cost it left at. */
const putBack: ExtensionAction = async (input, host) => {
  const { reference } = input as { reference: string };
  const out = new Map<string, { product_id: string; warehouse_id: string; quantity: number; unit_cost: number | null }>();
  for (const m of await all(host, MOVES, { reference })) {
    const key = `${m.product_id} ${m.warehouse_id}`;
    const at = out.get(key) ?? { product_id: String(m.product_id), warehouse_id: String(m.warehouse_id), quantity: 0, unit_cost: null };
    at.quantity = qty(at.quantity + (m.type === 'out' ? 1 : -1) * Number(m.quantity));
    if (m.type === 'out' && m.unit_cost != null) at.unit_cost = Number(m.unit_cost);
    out.set(key, at);
  }
  const back = [...out.values()].filter((x) => x.quantity > 0).sort((x, y) => x.product_id.localeCompare(y.product_id));
  for (const x of back) {
    await shift(host, x.product_id, x.warehouse_id, x.quantity);
    const avg = x.unit_cost === null ? null : await average(host, x.product_id, x.quantity, x.unit_cost);
    await host.collections.insert(MOVES, { ...x, type: 'return', avg_cost_after: avg, reference });
  }
  return { moved: back.length };
};

/**
 * The tenant's one series row. The first order since 2.1.0 creates it, counting
 * on from the highest number 2.0.0 gave out. Two such orders at once meet on its
 * unique key; the loser's request transaction is aborted by then (the insert
 * takes no savepoint), so it is refused and its retry finds the row.
 */
async function series(host: Host): Promise<Row> {
  const s = await first(host, SERIES, {});
  if (s) return s;
  const res = await host.collections.list('purchase_orders', { sort: 'number', order: 'desc', limit: 1, count: 'none' });
  const last = Number(/(\d+)$/.exec(String(((res.records as Row[]) ?? [])[0]?.number ?? ''))?.[1] ?? 0);
  return host.collections.insert(SERIES, { next_number: last + 1 }).catch((err) => {
    if ((err as { code?: unknown }).code === 'unique_violation') throw seriesBusy();
    throw err;
  });
}

const seriesBusy = () => new ActionRefusal(409, 'series_busy', 'The series is being used by other requests; try again.');

/**
 * The next `PO-00001` number, claimed from the series only if nobody claimed it
 * since it was read (`expect`): no two orders share a number, and a refused
 * order rolls its claim back.
 */
async function nextNumber(host: Host): Promise<string> {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const s = await series(host);
    const n = Number(s.next_number);
    try {
      await host.collections.update(SERIES, String(s.id), { next_number: n + 1 }, { expect: { next_number: [String(s.next_number)] } });
    } catch (err) {
      if ((err as { code?: unknown }).code === 'precondition_failed') continue;
      throw err;
    }
    return `PO-${String(n).padStart(5, '0')}`;
  }
  throw seriesBusy();
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The products lines name by SKU (what a person types) or by id (what a program holds), as ids. */
async function productIds(host: Host, refs: string[]): Promise<(ref: string) => string> {
  const skus = [...new Set(refs.filter((x) => !UUID.test(x)).map((x) => x.trim()))];
  const found = skus.length ? await all(host, PRODUCTS, { sku: { in: skus } }) : [];
  const bySku = new Map(found.map((p) => [String(p.sku), String(p.id)]));
  const missing = skus.filter((s) => !bySku.has(s));
  if (missing.length) throw new ActionRefusal(400, 'product_not_found', `No product with the SKU ${missing.join(', ')}.`);
  return (ref) => bySku.get(ref.trim()) ?? ref;
}

const createPurchaseOrder: ExtensionAction = async (input, host) => {
  const d = input as {
    supplier_id: string;
    warehouse_id?: string;
    expected_date?: string;
    currency?: string;
    notes?: string;
    lines: { product_id: string; quantity_ordered: number; unit_cost: number; tax_rate?: number }[];
  };
  const productId = await productIds(host, d.lines.map((l) => l.product_id));
  const lines = d.lines.map((l) => {
    const net = l.quantity_ordered * l.unit_cost;
    const tax = (net * (l.tax_rate ?? 0)) / 100;
    return { ...l, net, tax, total: round2(net + tax) };
  });
  const subtotal = round2(lines.reduce((s, l) => s + l.net, 0));
  const tax_amount = round2(lines.reduce((s, l) => s + l.tax, 0));
  const po = await host.collections.insert('purchase_orders', {
    number: await nextNumber(host),
    supplier_id: d.supplier_id,
    warehouse_id: d.warehouse_id ?? null,
    expected_date: d.expected_date ?? null,
    currency: d.currency ?? 'RON',
    subtotal,
    tax_amount,
    total: round2(subtotal + tax_amount),
    notes: d.notes ?? null,
  });
  let sort = 0;
  for (const l of lines) {
    await host.collections.insert('purchase_order_lines', {
      po_id: po.id,
      product_id: productId(l.product_id),
      quantity_ordered: l.quantity_ordered,
      unit_cost: l.unit_cost,
      tax_rate: l.tax_rate ?? 0,
      total: l.total,
      sort_order: sort++,
    });
  }
  return po;
};

/** A draft order sent to its supplier; its status moves only from draft (`expect`). */
const sendPurchaseOrder: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const po = await load(host, 'purchase_orders', id, 'purchase_order');
  if (po.status !== 'draft') throw new ActionRefusal(409, 'not_draft', `A ${po.status} order is not sent again.`);
  return host.collections.update('purchase_orders', id, { status: 'sent' }, { expect: { status: ['draft'] } });
};

/** An order called off before it is fully received; what came in stays in stock. */
const cancelPurchaseOrder: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const po = await load(host, 'purchase_orders', id, 'purchase_order');
  if (!['draft', 'sent', 'partial'].includes(String(po.status))) {
    throw new ActionRefusal(409, 'not_cancellable', `A ${po.status} order is not cancelled.`);
  }
  return host.collections.update('purchase_orders', id, { status: 'cancelled' }, { expect: { status: [String(po.status)] } });
};

type Receipt = { line_id: string; quantity_received: number; batch_number?: string; expiry_date?: string };

/**
 * Take goods in against an order: each line's received quantity, its batch,
 * the warehouse's level, a movement and the product's average cost, then the
 * order's status from all its lines. One receipt, so an interrupted one leaves
 * nothing behind. With no lines named, everything still outstanding came in.
 */
const receivePurchaseOrder: ExtensionAction = async (input, host) => {
  const d = input as {
    id: string;
    received_date?: string;
    exchange_rate?: number;
    lines?: Receipt[];
  };
  const po = await load(host, 'purchase_orders', d.id, 'purchase_order');
  if (!['draft', 'sent', 'partial'].includes(String(po.status))) {
    throw new ActionRefusal(409, 'not_receivable', `A ${po.status} order takes no more goods.`);
  }
  if (!po.warehouse_id) throw new ActionRefusal(409, 'no_warehouse', 'Name the warehouse the order is received into first.');
  // Stock is valued in lei, whatever currency the order is in.
  const foreign = String(po.currency ?? 'RON') !== 'RON';
  if (foreign && !d.exchange_rate) {
    throw new ActionRefusal(409, 'exchange_rate', `The order is in ${po.currency}: say how many lei one is worth on the day the goods came in.`);
  }
  const inLei = (cost: unknown) => (foreign ? Math.round(Number(cost) * d.exchange_rate! * 1e4) / 1e4 : Number(cost));
  const warehouseId = String(po.warehouse_id);
  // Hold the order first, so a concurrent receipt waits and then sees these lines
  // when it sets the status.
  await host.collections.update('purchase_orders', d.id, { status: po.status }, { expect: { status: [String(po.status)] } });
  const receiving =
    d.lines ??
    (await all(host, 'purchase_order_lines', { po_id: po.id }))
      .map((l) => ({ line_id: String(l.id), quantity_received: qty(Number(l.quantity_ordered) - Number(l.quantity_received)) }) as Receipt)
      .filter((l) => l.quantity_received > 0);
  // Lines in one order: two receipts take the same rows in the same order and never deadlock.
  const receipts = [...receiving].sort((x, y) => x.line_id.localeCompare(y.line_id));
  for (const recv of receipts) {
    const line = await host.collections.read('purchase_order_lines', recv.line_id);
    if (!line || line.po_id !== po.id) throw new ActionRefusal(404, 'line_not_found', 'A line is not on this order.');
    const q = qty(recv.quantity_received);
    await host.collections.update(
      'purchase_order_lines',
      recv.line_id,
      { quantity_received: qty(Number(line.quantity_received) + q) },
      { expect: { quantity_received: [String(line.quantity_received)] } },
    );
    const productId = String(line.product_id);
    // A service ordered is received on its line and enters no stock.
    if ((await load(host, PRODUCTS, productId, 'product')).kind === 'service') continue;
    let batchId: unknown = null;
    if (recv.batch_number) {
      const key = { product_id: line.product_id, warehouse_id: warehouseId, batch_number: recv.batch_number };
      const batch = await first(host, 'product_batches', key);
      batchId = batch
        ? (await host.collections.update('product_batches', String(batch.id), { quantity: qty(Number(batch.quantity) + q) }, { expect: { quantity: [String(batch.quantity)] } })).id
        : (await host.collections.insert('product_batches', { ...key, quantity: q, expiry_date: recv.expiry_date ?? null, unit_cost: inLei(line.unit_cost) })).id;
    }
    await shift(host, productId, warehouseId, q);
    const avg = await average(host, productId, q, inLei(line.unit_cost));
    await host.collections.insert(MOVES, {
      product_id: productId,
      warehouse_id: warehouseId,
      type: 'in',
      quantity: q,
      unit_cost: inLei(line.unit_cost),
      avg_cost_after: avg,
      reference: po.number,
      batch_id: batchId,
      po_line_id: line.id,
    });
  }
  // Numbers, not the strings the columns may come back as: "9" >= "10" as text.
  const lines = await all(host, 'purchase_order_lines', { po_id: po.id });
  const status = lines.every((l) => Number(l.quantity_received) >= Number(l.quantity_ordered))
    ? 'received'
    : lines.some((l) => Number(l.quantity_received) > 0)
      ? 'partial'
      : String(po.status);
  return host.collections.update(
    'purchase_orders',
    d.id,
    { status, received_date: d.received_date ?? todayIn(host.timezone) },
    { expect: { status: [String(po.status)] } },
  );
};

/** Goods in against one line, from the line itself: the order is the line's. */
const receiveLine: ExtensionAction = async (input, host) => {
  const { received_date, exchange_rate, ...line } = input as Receipt & { received_date?: string; exchange_rate?: number };
  const row = await load(host, 'purchase_order_lines', line.line_id, 'order_line');
  return receivePurchaseOrder({ id: row.po_id, received_date, exchange_rate, lines: [line] }, host);
};

/** The most products `showLowStock` lists. */
const SHOWN = 200;
const NONE = '00000000-0000-0000-0000-000000000000';

/** What each active stocked product holds across all warehouses. */
async function holdings(host: Host) {
  const [levels, items, products] = await Promise.all([all(host, LEVELS), all(host, ITEMS), all(host, PRODUCTS, { is_active: true })]);
  const held = new Map<string, number>();
  for (const l of levels) held.set(String(l.product_id), (held.get(String(l.product_id)) ?? 0) + Number(l.quantity));
  const byId = new Map(products.map((p) => [String(p.id), p]));
  return items.flatMap((item) => {
    const product = byId.get(String(item.product_id));
    return product ? [{ item, product, total_stock: qty(held.get(String(product.id)) ?? 0) }] : [];
  });
}

/** Active products at or below their reorder point, the furthest below first. */
const lowStock: ExtensionAction = async (_input, host) =>
  (await holdings(host))
    .filter(({ item, total_stock }) => Number(item.reorder_point) > 0 && total_stock <= Number(item.reorder_point))
    .sort((a, b) => a.total_stock - Number(a.item.reorder_point) - (b.total_stock - Number(b.item.reorder_point)))
    .map(({ item, product, total_stock }) => ({ ...item, sku: product.sku, name: product.name, unit: product.unit, total_stock }));

/** Studio's screen of `lowStock`: the stocked products themselves, each opening its page. */
const showLowStock: ExtensionAction = async (input, host) => {
  const low = (await lowStock(input, host)) as Row[];
  return {
    view: {
      type: 'list',
      collection: ITEMS,
      title: 'inventory.lowStock',
      // The ids go in a query address, so the furthest below only. With none, an id no record has: an empty list, not every product.
      filter: [{ field: 'id', op: 'in', value: low.length ? low.slice(0, SHOWN).map((p) => String(p.id)) : [NONE] }],
      fields: ['product_id', 'reorder_point', 'reorder_qty'],
      open: 'inventory.product',
    },
  };
};

/** A product's unit cost: its average, or its cost price where never received at a cost. */
const unitCost = (item: Row) => Number(item.avg_cost ?? item.cost_price ?? 0);

/** The same for a movement's record: null while nobody said what the product costs. */
const knownCost = (item: Row) => (item.avg_cost == null && !Number(item.cost_price ?? 0) ? null : unitCost(item));

/** Stock on hand at average cost, most valuable first. */
const valuation: ExtensionAction = async (_input, host) => {
  const rows = (await holdings(host))
    .map(({ item, product, total_stock }) => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      avg_cost: unitCost(item),
      total_qty: total_stock,
      inventory_value: round2(total_stock * unitCost(item)),
    }))
    .sort((a, b) => b.inventory_value - a.inventory_value);
  return { rows, totals: { inventory_value: round2(rows.reduce((s, r) => s + r.inventory_value, 0)) } };
};

/** What the stock is worth at average cost: one product's, or every active product's. */
const stockValue: ExtensionAction = async (input, host) => {
  const { product_id } = input as { product_id?: string };
  if (!product_id) return ((await valuation({}, host)) as { totals: { inventory_value: number } }).totals.inventory_value;
  const item = await first(host, ITEMS, { product_id });
  if (!item) return 0;
  const held = (await all(host, LEVELS, { product_id })).reduce((s, l) => s + Number(l.quantity), 0);
  return round2(qty(held) * unitCost(item));
};

/** The first and last day of the next `days` (30 by default), in the organization's zone. */
function window(input: unknown, host: Host): [string, string] {
  const today = todayIn(host.timezone);
  const until = new Date(`${today}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + ((input as { days?: number }).days ?? 30));
  return [today, until.toISOString().slice(0, 10)];
}

/** Batches still holding stock that expire within `days`, soonest first. */
const expiringBatches: ExtensionAction = async (input, host) => {
  const [today, until] = window(input, host);
  // One operator per field reaches the data API, so the lower bound is applied here.
  return (await all(host, 'product_batches', { expiry_date: { lte: until } }))
    .filter((b) => day(b.expiry_date) >= today && Number(b.quantity) > 0)
    .sort((a, b) => day(a.expiry_date).localeCompare(day(b.expiry_date)));
};

/** Studio's screen of what expires within `days`, with what already expired and is still in stock. */
const showExpiring: ExtensionAction = async (input, host) => {
  const [today, until] = window(input, host);
  return {
    view: {
      type: 'list',
      collection: 'product_batches',
      title: 'inventory.expiring',
      filter: [
        { field: 'expiry_date', op: 'lte', value: until },
        { field: 'quantity', op: 'gt', value: 0 },
      ],
      fields: ['product_id', 'warehouse_id', { field: 'batch_number', display: 'mono' }, 'quantity', 'expiry_date'],
      sort: 'expiry_date',
      emphasisWhen: [{ field: 'expiry_date', op: 'lt', value: today }],
    },
  };
};

export const inventoryActions: Record<string, ExtensionAction> = {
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
  showExpiring,
};
