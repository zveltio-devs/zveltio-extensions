import { ActionRefusal, type ExtensionAction } from '@zveltio/sdk/extension';
import { receiptHtml } from './receipt.js';

// What a till does beyond plain edits, as actions (`POST /ext/operations/pos/actions/<name>`).
// The engine runs each as the caller, inside the request transaction, through
// the data API (`host.collections`): a refusal rolls back everything the action
// wrote — a sale is its order, lines, number, loyalty and stock, or none of them.
// Held orders are plain edits through `/api/data`; sessions, orders, cash
// movements, the loyalty log, Z-reports and a customer's points and totals are
// written only here (`writtenBy`). The customer is a partner and what is sold a
// product, both `masterdata`'s records (ADR 0101). Stock is inventory's: its
// `moveStock` runs here through the engine (`host.actions.run`, manifest
// `calls`), in the same transaction. A refund is gated on `pos_z_reports`, not on
// the orders a cashier sells on, so the operator can give refunds to someone
// other than the cashier. Who may sell, refund or close a till is the
// engine's rules on these collections, not this file's.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const SESSIONS = 'pos_sessions';
const ORDERS = 'pos_orders';
const LOYALTY = 'pos_loyalty';
const SERIES = 'pos_order_series';
const PAGE = 500;
const TRIES = 5;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** 1 point per currency unit spent; 1 point is worth 0.01. */
const POINT_VALUE = 0.01;
/** What the till takes its money in: what the shared products and invoices are in unless they say otherwise. */
const CURRENCY = 'RON';

const n = (v: unknown) => Number(v ?? 0);
const round2 = (v: number) => Math.round(v * 100) / 100;
const busy = (err: unknown) => (err as { code?: unknown }).code === 'precondition_failed';

async function load(host: Host, collection: string, id: string, what: string) {
  const row = await host.collections.read(collection, id);
  if (!row) throw new ActionRefusal(404, `${what}_not_found`, `No such ${what}.`);
  return row;
}

async function all(host: Host, collection: string, filter: Row): Promise<Row[]> {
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

const closedSession = () => new ActionRefusal(409, 'session_closed', 'The till session is closed.');

/**
 * The session, held open for the rest of the request: writing its row with the
 * `open` precondition takes the row lock, so `closeSession` waits for this sale
 * or movement to commit and counts it, or this one waits and is refused.
 */
async function holdOpen(host: Host, id: string) {
  const s = await load(host, SESSIONS, id, 'session');
  if (s.status !== 'open') throw closedSession();
  return host.collections.update(SESSIONS, id, { status: 'open' }, { expect: { status: ['open'] } }).catch((err) => {
    throw busy(err) ? closedSession() : err;
  });
}

/** Inventory's `moveStock`, run by the engine; without inventory the engine answers 404. */
function moveStock(host: Host, input: Row): Promise<unknown> {
  if (!host.actions) throw new ActionRefusal(409, 'engine_too_old', "This engine cannot run another extension's action.");
  return host.actions.run('operations/inventory', 'moveStock', input);
}

/** The next `POS-000001`, claimed only if nobody claimed it since it was read. */
async function nextNumber(host: Host): Promise<string> {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    // Two first sales of a firm at once meet on the singleton key, and the
    // loser's request fails: a refused insert aborts the request transaction,
    // so there is nothing left to read the winner's row with. Retrying succeeds.
    const s = (await first(host, SERIES, {})) ?? (await host.collections.insert(SERIES, {}));
    const next = n(s.next_number);
    try {
      await host.collections.update(SERIES, String(s.id), { next_number: next + 1 }, { expect: { next_number: [String(s.next_number)] } });
    } catch (err) {
      if (busy(err)) continue;
      throw err;
    }
    return `POS-${String(next).padStart(6, '0')}`;
  }
  throw new ActionRefusal(409, 'series_busy', 'The series is being used by other requests; try again.');
}

/** What the till keeps about a customer, made with their first sale. */
async function loyalty(host: Host, customerId: string): Promise<Row> {
  const held = await first(host, LOYALTY, { customer_id: customerId });
  if (held) return held;
  // Two first sales at once meet on the unique customer: the loser's
  // transaction is aborted by then, so it is refused and its retry finds the row.
  return host.collections.insert(LOYALTY, { customer_id: customerId }).catch((err) => {
    if ((err as { code?: unknown }).code === 'unique_violation') throw customerBusy();
    throw err;
  });
}

const customerBusy = () => new ActionRefusal(409, 'customer_busy', 'The customer is being changed by other requests; try again.');

/**
 * Move a customer's points, spend and visits by the given deltas, only if
 * nobody changed the customer since it was read: two sales to one customer
 * cannot both spend the same points.
 */
async function credit(host: Host, id: string, d: { points: number; spent: number; visits: number }) {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const c = await loyalty(host, id);
    const points = n(c.loyalty_points) + d.points;
    if (points < 0) throw new ActionRefusal(409, 'insufficient_points', `The customer holds ${n(c.loyalty_points)} points.`);
    try {
      return await host.collections.update(
        LOYALTY,
        String(c.id),
        { loyalty_points: points, total_spent: round2(n(c.total_spent) + d.spent), visit_count: n(c.visit_count) + d.visits },
        { expect: { loyalty_points: [String(c.loyalty_points)], total_spent: [String(c.total_spent)], visit_count: [String(c.visit_count)] } },
      );
    } catch (err) {
      if (!busy(err)) throw err;
    }
  }
  throw customerBusy();
}

const openSession: ExtensionAction = async (input, host) => {
  const d = input as { name?: string; warehouse_id?: string; opening_float?: number; notes?: string };
  return host.collections.insert(SESSIONS, {
    name: d.name ?? null,
    warehouse_id: d.warehouse_id ?? null,
    opening_float: round2(d.opening_float ?? 0),
    notes: d.notes ?? null,
  });
};

const recordCashMovement: ExtensionAction = async (input, host) => {
  const d = input as { session_id: string; type: string; amount: number; reason?: string };
  await holdOpen(host, d.session_id);
  return host.collections.insert('pos_cash_movements', {
    session_id: d.session_id,
    type: d.type,
    amount: round2(d.amount),
    reason: d.reason ?? null,
  });
};

type LineIn = { product?: string; product_name?: string; quantity: number; unit_price?: number; tax_rate?: number; discount?: number };

/**
 * What a line sells. One that names a product, by barcode, SKU
 * or id, takes from it what the line leaves out; one without says its name, its
 * price and its VAT rate, since no rate holds for every sale.
 */
async function sold(host: Host, l: LineIn) {
  let p: Row | null = null;
  if (l.product) {
    p = UUID.test(l.product)
      ? await host.collections.read('products', l.product)
      : ((await first(host, 'products', { barcode: l.product })) ?? (await first(host, 'products', { sku: l.product })));
    if (!p || !p.is_active) throw new ActionRefusal(404, 'product_not_found', `No product on sale has the barcode or SKU "${l.product}".`);
  }
  const product_name = l.product_name || (p?.name as string | undefined);
  if (p && l.unit_price === undefined && p.currency !== CURRENCY) {
    throw new ActionRefusal(409, 'product_currency', `${p.name} is priced in ${p.currency}, the till sells in ${CURRENCY}: state the line's price.`);
  }
  const unit_price = l.unit_price ?? (p ? n(p.sale_price) : undefined);
  if (!product_name || unit_price === undefined) throw new ActionRefusal(400, 'line_empty', 'A line names a product, or states its own name and price.');
  const tax_rate = l.tax_rate ?? (p ? n(p.tax_rate) : undefined);
  if (tax_rate === undefined) throw new ActionRefusal(400, 'tax_rate_missing', `"${product_name}" names no product: state its VAT rate.`);
  // Each line rounds to cents, and the order is the sum of its lines, so the receipt adds up.
  const net = round2(l.quantity * unit_price * (1 - (l.discount ?? 0) / 100));
  const tax = round2((net * tax_rate) / 100);
  // A service has no stock to take from the till's warehouse.
  const stocked = Boolean(p) && p?.kind !== 'service';
  return { stocked, product_id: (p?.id as string) ?? null, sku: (p?.sku as string) ?? null, product_name, quantity: l.quantity, unit_price, tax_rate, discount: l.discount ?? 0, net, tax, total: round2(net + tax) };
}

/** The till a sale names, or the only one open. */
async function tillOf(host: Host, id?: string): Promise<string> {
  if (id) return id;
  const res = await host.collections.list(SESSIONS, { filter: { status: 'open' }, limit: 2, count: 'none' });
  const open = (res.records as Row[]) ?? [];
  if (open.length === 0) throw new ActionRefusal(409, 'no_open_session', 'No till is open: open one first.');
  if (open.length > 1) throw new ActionRefusal(409, 'which_session', 'More than one till is open: choose which one sells.');
  return String(open[0].id);
}

const checkout: ExtensionAction = async (input, host) => {
  const d = input as { session_id?: string; payment_method?: string; customer_id?: string; redeem_points?: number; notes?: string; lines: LineIn[] };
  if (d.redeem_points && !d.customer_id) throw new ActionRefusal(400, 'no_customer', 'Points are redeemed by a customer.');
  const session_id = await tillOf(host, d.session_id);
  const session = await holdOpen(host, session_id);
  const lines: Awaited<ReturnType<typeof sold>>[] = [];
  for (const l of d.lines) lines.push(await sold(host, l));
  const subtotal = round2(lines.reduce((s, l) => s + l.net, 0));
  const tax_amount = round2(lines.reduce((s, l) => s + l.tax, 0));
  const customer = d.customer_id ? await load(host, 'partners', d.customer_id, 'customer') : null;
  const points = customer ? n((await loyalty(host, String(customer.id))).loyalty_points) : 0;
  // Never more points than the sale is worth, so a redemption cannot push the total below zero.
  const redeemed = customer ? Math.min(d.redeem_points ?? 0, Math.floor((subtotal + tax_amount) / POINT_VALUE)) : 0;
  if (redeemed > points) {
    throw new ActionRefusal(409, 'insufficient_points', `The customer holds ${points} points.`);
  }
  const loyalty_discount = round2(redeemed * POINT_VALUE);
  const total = round2(subtotal + tax_amount - loyalty_discount);
  const earned = customer ? Math.floor(total) : 0;

  const order = await host.collections.insert(ORDERS, {
    session_id,
    number: await nextNumber(host),
    payment_method: d.payment_method ?? 'cash',
    customer_id: customer?.id ?? null,
    customer_name: customer?.name ?? null,
    subtotal,
    tax_amount,
    loyalty_discount,
    total,
    loyalty_points_earned: earned,
    loyalty_points_redeemed: redeemed,
    notes: d.notes ?? null,
  });
  for (const [position, { net: _net, tax: _tax, stocked, ...l }] of lines.entries()) {
    // One transaction gives them all one time, so the order is kept by itself.
    await host.collections.insert('pos_order_lines', { order_id: order.id, position, ...l });
    // A till without a warehouse sells without moving stock; with one, a line
    // the warehouse cannot cover refuses the sale (inventory's `insufficient_stock`).
    if (stocked && session.warehouse_id) {
      await moveStock(host, {
        product_id: l.product_id,
        warehouse_id: session.warehouse_id,
        type: 'out',
        quantity: l.quantity,
        reference: `pos:${order.number}`,
      });
    }
  }
  if (customer) {
    await credit(host, String(customer.id), { points: earned - redeemed, spent: total, visits: 1 });
    await host.collections.insert('pos_loyalty_log', { customer_id: customer.id, order_id: order.id, delta: earned - redeemed, reason: 'order' });
  }
  return order;
};

/**
 * A refund gives the money back and takes back the loyalty the sale moved; the
 * goods are not restocked. Only while the sale's session is open: a closed
 * session's Z-report is final.
 */
const refundOrder: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const o = await load(host, ORDERS, id, 'order');
  if (o.status !== 'paid') throw new ActionRefusal(409, 'not_paid', 'Only a paid order is refunded.');
  await holdOpen(host, String(o.session_id));
  const refunded = await host.collections
    .update(ORDERS, id, { status: 'refunded', refunded_at: new Date().toISOString() }, { expect: { status: ['paid'] } })
    .catch((err) => {
      if (busy(err)) throw new ActionRefusal(409, 'not_paid', 'Only a paid order is refunded.');
      throw err;
    });
  if (o.customer_id) {
    const delta = n(o.loyalty_points_redeemed) - n(o.loyalty_points_earned);
    await credit(host, String(o.customer_id), { points: delta, spent: -n(o.total), visits: 0 });
    await host.collections.insert('pos_loyalty_log', { customer_id: o.customer_id, order_id: id, delta, reason: 'refund' });
  }
  return refunded;
};

/** The firm on the receipt, from invoicing's company profile: none without invoicing, or for a cashier who may not read it. */
async function firm(host: Host): Promise<Row | undefined> {
  const res = await host.collections.list('company_profile', { sort: 'created_at', order: 'asc', limit: 1, count: 'none' }).catch((err) => {
    if ([403, 404].includes((err as { status?: number }).status ?? 0)) return { records: [] };
    throw err;
  });
  return ((res.records as Row[]) ?? [])[0];
}

/** A sale as a PDF for a till printer: answered as it is, the front end hands the file to the person. Not a fiscal receipt. */
const printReceipt: ExtensionAction = async (input, host) => {
  const { id, language } = input as { id: string; language?: string };
  const order = await load(host, ORDERS, id, 'order');
  const lines = (await all(host, 'pos_order_lines', { order_id: id })).sort((a, b) => n(a.position) - n(b.position));
  if (!host.pdf || !host.files) throw new Error('This engine gives actions no host.pdf or host.files.');
  const html = receiptHtml(order, lines, await firm(host), host.timezone, language, CURRENCY);
  const pdf = await host.pdf.render(html, { pageSize: '80mm' });
  return { file: (await host.files.put(pdf, { contentType: 'application/pdf' })).id };
};

const SIGN: Record<string, number> = { float_in: 1, float_out: -1, drop: -1, payout: -1 };

/**
 * Close the till and write its Z-report, as one act: the session's status
 * guard means a till closed without its report could never be closed again.
 * The drawer is expected to hold the opening float, the cash sales and the
 * cash movements.
 */
const closeSession: ExtensionAction = async (input, host) => {
  const d = input as { id: string; closing_float: number; notes?: string };
  const s = await load(host, SESSIONS, d.id, 'session');
  if (s.status !== 'open') throw closedSession();
  // Closed first, so a sale or movement still in flight is either counted below or refused.
  await host.collections.update(SESSIONS, d.id, { status: 'closed', closed_at: new Date().toISOString() }, { expect: { status: ['open'] } }).catch((err) => {
    throw busy(err) ? closedSession() : err;
  });
  const orders = await all(host, ORDERS, { session_id: d.id });
  const paid = orders.filter((o) => o.status === 'paid');
  const sum = (rows: Row[], k = 'total') => round2(rows.reduce((acc, r) => acc + n(r[k]), 0));
  // Sales count every order rung up; a refunded one is also a refund, so net is what stayed sold.
  const total_sales = sum(orders);
  const total_refunds = sum(orders.filter((o) => o.status === 'refunded'));
  const cash_sales = sum(paid.filter((o) => o.payment_method === 'cash'));
  const cash_movements = round2((await all(host, 'pos_cash_movements', { session_id: d.id })).reduce((acc, m) => acc + SIGN[String(m.type)] * n(m.amount), 0));
  const closed = await host.collections.update(SESSIONS, d.id, {
    closing_float: round2(d.closing_float),
    expected_float: round2(n(s.opening_float) + cash_sales + cash_movements),
    ...(d.notes ? { notes: d.notes } : {}),
  });
  const report = await host.collections.insert('pos_z_reports', {
    session_id: d.id,
    total_sales,
    total_refunds,
    net_sales: round2(total_sales - total_refunds),
    cash_sales,
    card_sales: sum(paid.filter((o) => o.payment_method === 'card')),
    cash_movements,
    order_count: paid.length,
    tax_amount: sum(paid, 'tax_amount'),
  });
  return { session: closed, report };
};

export const posActions: Record<string, ExtensionAction> = {
  openSession,
  recordCashMovement,
  checkout,
  refundOrder,
  printReceipt,
  closeSession,
};
