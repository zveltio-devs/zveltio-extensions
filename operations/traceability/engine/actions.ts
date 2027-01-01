import { ActionRefusal, type ExtensionAction, todayIn } from '@zveltio/sdk/extension';
import { LabelService, type LotWithDetails } from './services/LabelService.js';
import { QRService } from './services/QRService.js';

// What traceability does beyond plain edits, as actions
// (`POST /ext/operations/traceability/actions/<name>`). The engine runs each as
// the caller, inside the request transaction, through the data API
// (`host.collections`): a throw rolls back everything the action wrote, so a
// consumption, its movement and the lot it draws from change together or not
// at all. Products and partners are `masterdata`'s records (ADR 0101); what this
// extension adds to a product (`trace_products`), locations and recipes are plain
// edits through `/api/data`; lots, production orders, consumptions, movements, HACCP checks,
// recalls, dispatches and lot decisions are written only here (`writtenBy`).
// Who may do what is the engine's rules on these collections, not this file's:
// a quarantine release or a status change is a row of `trace_lot_decisions`
// (ADR 0015), a recall a row of `trace_recalls`.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const PRODUCTS = 'products';
/** What traceability adds to a product: its kind, allergens, shelf life, storage and alert level. */
const PROFILES = 'trace_products';
const LOTS = 'trace_lots';
const MOVES = 'trace_movements';
const ORDERS = 'trace_production_orders';
const CONSUMPTIONS = 'trace_lot_consumptions';
const DISPATCHES = 'trace_dispatches';
const RECALLS = 'trace_recalls';
const DECISIONS = 'trace_lot_decisions';
const CHECKS = 'trace_haccp_checks';
const PAGE = 500;
const TRIES = 5;

/** Quantities keep three decimals; sums of floats do not stay on them by themselves. */
const qty = (v: unknown) => Math.round(Number(v ?? 0) * 1e3) / 1e3;
const day = (v: unknown) => (v == null ? null : String(v).slice(0, 10));
const now = () => new Date().toISOString();

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/** A quantity the schema accepted can still round to nothing at three decimals. */
function positive(v: unknown): number {
  const q = qty(v);
  if (q <= 0) throw new ActionRefusal(400, 'zero_quantity', 'The quantity rounds to zero.');
  return q;
}
const busy = (err: unknown) => (err as { code?: unknown }).code === 'precondition_failed';

/** `IN-20261102-7KQ2ZD`: a prefix, the tenant's day and six random characters. */
function stamp(host: Host, prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
  return `${prefix}-${todayIn(host.timezone).replace(/-/g, '')}-${rand}`;
}

async function load(host: Host, collection: string, id: string, what: string) {
  const row = await host.collections.read(collection, id);
  if (!row) throw new ActionRefusal(404, `${what}_not_found`, `No such ${what.replace('_', ' ')}.`);
  return row;
}

/** Every record matching `filter`, page by page. */
async function all(host: Host, collection: string, filter: Row = {}, expand?: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 1; ; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE, page, sort: 'id', count: 'none', expand });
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
 * Change a record only if `field` still holds `from`, checked on the row locked
 * for the write. A concurrent change of the same field is refused, not overwritten.
 */
async function move(host: Host, collection: string, id: string, field: string, from: unknown, data: Row, code: string) {
  try {
    return await host.collections.update(collection, id, data, { expect: { [field]: [from == null ? null : String(from)] } });
  } catch (err) {
    if (busy(err)) throw new ActionRefusal(409, code, 'The record was changed by another request; reload and try again.');
    throw err;
  }
}

/**
 * Take `quantity` out of an available lot and answer the lot as it was. The write
 * happens only if nobody changed the lot since it was read (`expect`), so two
 * scans of the last kilogram cannot both pass: the second reads again and is
 * refused. A lot drawn to zero becomes `exhausted`.
 */
async function claim(host: Host, lotId: string, quantity: number): Promise<Row> {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const lot = await load(host, LOTS, lotId, 'lot');
    if (lot.status !== 'available') {
      throw new ActionRefusal(409, 'lot_unavailable', `The lot is ${lot.status}, not available.`);
    }
    const left = qty(qty(lot.quantity_remaining) - quantity);
    if (left < 0) {
      throw new ActionRefusal(409, 'insufficient_stock', `Only ${qty(lot.quantity_remaining)} ${lot.unit} left in the lot.`);
    }
    try {
      await host.collections.update(
        LOTS,
        lotId,
        { quantity_remaining: left, status: left <= 0 ? 'exhausted' : 'available' },
        { expect: { quantity_remaining: [String(lot.quantity_remaining)], status: ['available'] } },
      );
      return lot;
    } catch (err) {
      if (!busy(err)) throw err;
    }
  }
  throw new ActionRefusal(409, 'lot_busy', 'The lot is being changed by other requests; try again.');
}

// ── Lots ────────────────────────────────────────────────────────────────────

const receiveLot: ExtensionAction = async (input, host) => {
  const d = input as Row & { product_id: string; quantity_initial: number; unit: string; lot_type?: string };
  const q = positive(d.quantity_initial);
  const type = d.lot_type ?? 'inbound';
  const lotNumber = stamp(host, type === 'inbound' ? 'IN' : type === 'outbound' ? 'OUT' : 'INT');
  // A scanned GS1 code fills what was not typed: the supplier's lot, the date, the GTIN.
  const gs1 = typeof d.gs1_scan === 'string' ? QRService.parseGS1Barcode(d.gs1_scan) : {};
  const lot = await host.collections.insert(LOTS, {
    product_id: d.product_id,
    lot_type: type,
    lot_number: lotNumber,
    status: 'quarantine',
    quantity_initial: q,
    quantity_remaining: q,
    unit: d.unit,
    supplier_id: d.supplier_id ?? null,
    supplier_lot_ref: d.supplier_lot_ref ?? gs1.supplier_lot_ref ?? null,
    best_before_date: d.best_before_date ?? gs1.best_before_date ?? null,
    production_date: d.production_date ?? null,
    reception_date: d.reception_date ?? todayIn(host.timezone),
    invoice_ref: d.invoice_ref ?? null,
    location_id: d.location_id ?? null,
    location_notes: d.location_notes ?? null,
    sscc: d.sscc ?? null,
    gtin_scanned: d.gtin_scanned ?? gs1.gtin ?? null,
    notes: d.notes ?? null,
  });
  await host.collections.insert(MOVES, {
    lot_id: lot.id,
    type: 'reception',
    quantity: q,
    unit: d.unit,
    reference_type: 'reception',
    reference_number: lotNumber,
    to_location_id: d.location_id ?? null,
  });
  return lot;
};

/** A lot's status changes, and the decision is recorded as a row of its own. */
async function decide(host: Host, id: string, to: string, notes: unknown, allowed: (from: string) => string | null) {
  const lot = await load(host, LOTS, id, 'lot');
  const from = String(lot.status);
  const refusal = allowed(from);
  if (refusal) throw new ActionRefusal(409, refusal, `A ${from} lot cannot become ${to}.`);
  const updated = await move(host, LOTS, id, 'status', from, { status: to }, 'lot_busy');
  await host.collections.insert(DECISIONS, { lot_id: id, from_status: from, to_status: to, notes: notes ?? null });
  return updated;
}

const releaseLot: ExtensionAction = async (input, host) => {
  const d = input as { id: string; notes?: string };
  return decide(host, d.id, 'available', d.notes, (from) => (from === 'quarantine' ? null : 'not_in_quarantine'));
};

/**
 * Any other status change. A lot becomes available only by release from
 * quarantine (`releaseLot`), and recalled only by a recall (`initiateRecall`),
 * which also reaches what was made from it; a recalled lot goes back through
 * quarantine, never straight to stock.
 */
const setLotStatus: ExtensionAction = async (input, host) => {
  const d = input as { id: string; status: string; notes?: string };
  return decide(host, d.id, d.status, d.notes, (from) =>
    from === d.status
      ? 'same_status'
      : d.status === 'available'
        ? 'release_from_quarantine'
        : d.status === 'recalled'
          ? 'use_recall'
          : null,
  );
};

const expiringLots: ExtensionAction = async (input, host) => {
  const days = (input as { days?: number }).days ?? 7;
  const until = new Date(`${todayIn(host.timezone)}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + days);
  const limit = until.toISOString().slice(0, 10);
  const lots = await all(host, LOTS, { status: 'available', best_before_date: { lte: limit } }, 'product_id,location_id');
  return lots.sort((a, b) => String(a.best_before_date).localeCompare(String(b.best_before_date)));
};

/** The active products with an alert level, holding no more than it across their available lots. */
const lowStock: ExtensionAction = async (_input, host) => {
  const products = new Map((await all(host, PRODUCTS, { is_active: true })).map((p) => [String(p.id), p]));
  const items = (await all(host, PROFILES)).filter((i) => i.min_stock_alert != null && products.has(String(i.product_id)));
  const held = new Map<string, number>();
  for (const l of await all(host, LOTS, { status: 'available' })) {
    held.set(String(l.product_id), qty((held.get(String(l.product_id)) ?? 0) + qty(l.quantity_remaining)));
  }
  const short = (i: Row) => (held.get(String(i.product_id)) ?? 0) - qty(i.min_stock_alert);
  return items
    .filter((i) => short(i) <= 0)
    .sort((a, b) => short(a) - short(b))
    .map((i) => {
      const p = products.get(String(i.product_id))!;
      return { ...i, sku: p.sku, name: p.name, unit: p.unit, total_remaining: held.get(String(i.product_id)) ?? 0 };
    });
};

// ── Production ──────────────────────────────────────────────────────────────

/**
 * An order and the internal lot it will produce, in quarantine until the order
 * completes. A recipe says what it makes and in which unit, unless the caller does.
 */
const createProductionOrder: ExtensionAction = async (input, host) => {
  const d = input as { output_product_id?: string; planned_quantity: number; unit?: string; recipe_id?: string; notes?: string };
  const q = positive(d.planned_quantity);
  const recipe = d.recipe_id ? await load(host, 'trace_recipes', d.recipe_id, 'recipe') : null;
  const product = d.output_product_id ?? recipe?.output_product_id;
  const unit = d.unit ?? recipe?.output_unit;
  if (!product || !unit) throw new ActionRefusal(400, 'no_output', 'Pick a recipe, or the product and its unit.');
  const lot = await host.collections.insert(LOTS, {
    product_id: product,
    lot_type: 'internal',
    lot_number: stamp(host, 'INT'),
    status: 'quarantine',
    quantity_initial: q,
    quantity_remaining: q,
    unit,
  });
  return host.collections.insert(ORDERS, {
    order_number: stamp(host, 'PO'),
    recipe_id: d.recipe_id ?? null,
    output_lot_id: lot.id,
    status: 'draft',
    planned_quantity: q,
    unit,
    notes: d.notes ?? null,
  });
};

const startProduction: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const order = await load(host, ORDERS, id, 'order');
  if (order.status !== 'draft') throw new ActionRefusal(409, 'not_draft', `The order is ${order.status}.`);
  return move(host, ORDERS, id, 'status', 'draft', { status: 'in_progress', started_at: now() }, 'order_busy');
};

async function runningOrder(host: Host, id: string) {
  const order = await load(host, ORDERS, id, 'order');
  if (order.status !== 'in_progress') {
    throw new ActionRefusal(409, 'order_not_in_progress', `The order is ${order.status}, not in progress.`);
  }
  return order;
}

/** A scanned lot goes into a running order: the lot shrinks, and the consumption and its movement say where it went. */
const consumeLot: ExtensionAction = async (input, host) => {
  const d = input as { production_order_id: string; lot_id: string; quantity_used: number };
  const order = await runningOrder(host, d.production_order_id);
  if (d.lot_id === order.output_lot_id) {
    throw new ActionRefusal(400, 'own_output', 'An order cannot consume the lot it produces.');
  }
  const q = positive(d.quantity_used);
  const lot = await claim(host, d.lot_id, q);
  const consumption = await host.collections.insert(CONSUMPTIONS, {
    production_order_id: order.id,
    lot_id: d.lot_id,
    quantity_used: q,
    unit: lot.unit,
  });
  await host.collections.insert(MOVES, {
    lot_id: d.lot_id,
    type: 'consumption',
    quantity: -q,
    unit: lot.unit,
    reference_type: 'production_order',
    reference_id: order.id,
    reference_number: order.order_number,
  });
  return consumption;
};

/**
 * An order that will not finish. What it consumed stays consumed: the
 * consumptions say where those lots went. Its own lot never held anything.
 */
const cancelProduction: ExtensionAction = async (input, host) => {
  const d = input as { id: string; notes?: string };
  const order = await load(host, ORDERS, d.id, 'order');
  if (order.status !== 'draft' && order.status !== 'in_progress') {
    throw new ActionRefusal(409, 'order_closed', `The order is ${order.status}.`);
  }
  const done = await move(host, ORDERS, d.id, 'status', order.status, { status: 'cancelled', notes: d.notes ?? order.notes ?? null }, 'order_busy');
  const lot = await load(host, LOTS, String(order.output_lot_id), 'lot');
  // A lot recalled or already set aside keeps its status and its record.
  if (lot.status === 'quarantine') {
    await move(host, LOTS, String(lot.id), 'status', 'quarantine', { status: 'exhausted', quantity_remaining: 0 }, 'lot_busy');
    await host.collections.insert(DECISIONS, { lot_id: lot.id, from_status: 'quarantine', to_status: 'exhausted', notes: `${order.order_number}: cancelled` });
  }
  return done;
};

type Check = { ccp: string; value: number; unit: string; limit_min?: number; limit_max?: number; ok: boolean; checked_at?: string };

/** A reading outside its limits is not ok, whatever was ticked; the time defaults to now. */
const checkRow = (orderId: unknown, c: Check, at = now()) => ({
  production_order_id: orderId,
  ccp: c.ccp,
  value: c.value,
  unit: c.unit,
  limit_min: c.limit_min ?? null,
  limit_max: c.limit_max ?? null,
  ok: c.ok && (c.limit_min == null || c.value >= c.limit_min) && (c.limit_max == null || c.value <= c.limit_max),
  checked_at: c.checked_at ?? at,
});

/** One critical-control-point reading; the engine stamps who recorded it. */
const recordHaccp: ExtensionAction = async (input, host) => {
  const d = input as Check & { production_order_id: string };
  const order = await runningOrder(host, d.production_order_id);
  return host.collections.insert(CHECKS, checkRow(order.id, d));
};

/**
 * The order is done: its lot holds what was actually produced and, if it was
 * still in quarantine, becomes available; the output is recorded as a reception.
 */
const completeProduction: ExtensionAction = async (input, host) => {
  const d = input as { id: string; actual_quantity: number; haccp_checks?: Check[] };
  const order = await runningOrder(host, d.id);
  const q = positive(d.actual_quantity);
  const lot = await load(host, LOTS, String(order.output_lot_id), 'lot');
  // The output lot takes the actual quantity as a whole, so it must still be the untouched one.
  if (lot.status !== 'quarantine') {
    throw new ActionRefusal(409, 'output_lot_not_in_quarantine', `The order's lot is ${lot.status}; it must still be in quarantine.`);
  }
  const done = await move(
    host,
    ORDERS,
    d.id,
    'status',
    'in_progress',
    { status: 'completed', actual_quantity: q, completed_at: now() },
    'order_busy',
  );
  const profile = await first(host, PROFILES, { product_id: lot.product_id });
  const made = todayIn(host.timezone);
  const dates = { production_date: made, best_before_date: profile?.shelf_life_days ? addDays(made, Number(profile.shelf_life_days)) : null };
  await move(host, LOTS, String(lot.id), 'status', 'quarantine', { quantity_initial: q, quantity_remaining: q, status: 'available', ...dates }, 'lot_busy');
  await host.collections.insert(MOVES, {
    lot_id: lot.id,
    type: 'reception',
    quantity: q,
    unit: order.unit,
    reference_type: 'production_order',
    reference_id: order.id,
    reference_number: order.order_number,
  });
  // Checks sent together are of one moment, so the report orders them by name.
  const at = now();
  for (const c of d.haccp_checks ?? []) await host.collections.insert(CHECKS, checkRow(order.id, c, at));
  return done;
};

// ── Tracing and recalls ─────────────────────────────────────────────────────

type Cache = Map<string, Row | null>;

async function cached(host: Host, cache: Cache, collection: string, id: unknown): Promise<Row | null> {
  if (id == null) return null;
  const key = `${collection}:${id}`;
  if (!cache.has(key)) cache.set(key, await host.collections.read(collection, String(id)));
  return cache.get(key)!;
}

/** Everything made from a lot, at any depth, and every dispatch of those lots to a customer. */
async function downstream(host: Host, lotId: string) {
  const cache: Cache = new Map();
  const seenLots = new Set<string>();
  const seenOrders = new Set<string>();
  const affectedLots: Row[] = [];
  const affectedCustomers: Row[] = [];
  const queue = [lotId];
  while (queue.length) {
    const current = queue.shift()!;
    if (seenLots.has(current)) continue;
    seenLots.add(current);
    for (const c of await all(host, CONSUMPTIONS, { lot_id: current })) {
      const orderId = String(c.production_order_id);
      if (seenOrders.has(orderId)) continue;
      seenOrders.add(orderId);
      const order = await cached(host, cache, ORDERS, orderId);
      const lot = await cached(host, cache, LOTS, order?.output_lot_id);
      if (!order || !lot) continue;
      const item = await cached(host, cache, PRODUCTS, lot.product_id);
      affectedLots.push({
        output_lot_id: lot.id,
        order_number: order.order_number,
        lot_number: lot.lot_number,
        status: lot.status,
        quantity_remaining: lot.quantity_remaining,
        unit: lot.unit,
        item_name: item?.name ?? null,
      });
      queue.push(String(lot.id));
    }
    // The dispatch, not its stock movement: only the dispatch has the customer's name.
    for (const s of await all(host, DISPATCHES, { lot_id: current, status: 'confirmed' })) {
      affectedCustomers.push({
        lot_id: current,
        id: s.id,
        quantity: s.quantity_dispatched,
        unit: s.unit,
        customer_id: s.customer_id,
        customer_name: s.customer_name,
        reference_number: s.invoice_number,
        performed_at: s.confirmed_at,
      });
    }
  }
  return {
    origin_lot_id: lotId,
    affected_lots: affectedLots,
    affected_customers: affectedCustomers,
    total_lots_affected: affectedLots.length,
    // Most customers are known by name only: an invoice line or a direct dispatch need not name a record.
    total_customers_affected: new Set(affectedCustomers.map((c) => c.customer_id ?? c.customer_name).filter(Boolean)).size,
  };
}

/** Customers reached means a consumer recall; stock still on sale, a withdrawal; else internal. */
const recommend = (d: Awaited<ReturnType<typeof downstream>>) =>
  d.affected_customers.length > 0
    ? 'consumer_recall'
    : d.affected_lots.some((l) => l.status === 'available')
      ? 'market_withdrawal'
      : 'internal';

/** What a recall of the lot would reach, without recalling anything. */
const simulateRecall: ExtensionAction = async (input, host) => {
  const { lot_id } = input as { lot_id: string };
  await load(host, LOTS, lot_id, 'lot');
  const d = await downstream(host, lot_id);
  return { is_simulation: true, ...d, recommended_action: recommend(d) };
};

/** The lot, and what it was made from, at any depth: the supplier lots behind a finished product. */
const traceUpstream: ExtensionAction = async (input, host) => {
  const { lot_id } = input as { lot_id: string };
  await load(host, LOTS, lot_id, 'lot');
  const cache: Cache = new Map();
  // Per path: a lot used twice appears twice; only a lot among its own ancestors is a cycle.
  const node = async (id: string, path: Set<string> = new Set()): Promise<Row> => {
    if (path.has(id)) return { lot_id: id, circular: true };
    const below = new Set(path).add(id);
    const lot = await cached(host, cache, LOTS, id);
    if (!lot) return { lot_id: id };
    const item = await cached(host, cache, PRODUCTS, lot.product_id);
    const supplier = await cached(host, cache, 'partners', lot.supplier_id);
    const inputs: Row[] = [];
    for (const order of await all(host, ORDERS, { output_lot_id: id })) {
      for (const c of await all(host, CONSUMPTIONS, { production_order_id: order.id })) inputs.push(await node(String(c.lot_id), below));
    }
    return {
      lot_id: lot.id,
      lot_number: lot.lot_number,
      lot_type: lot.lot_type,
      status: lot.status,
      quantity_initial: lot.quantity_initial,
      quantity_remaining: lot.quantity_remaining,
      unit: lot.unit,
      best_before_date: day(lot.best_before_date),
      supplier_lot_ref: lot.supplier_lot_ref,
      reception_date: day(lot.reception_date),
      item_name: item?.name ?? null,
      allergens: (await first(host, PROFILES, { product_id: lot.product_id }))?.allergens ?? [],
      supplier_name: supplier?.name ?? null,
      inputs,
    };
  };
  return node(lot_id);
};

/** The most records one computed list names: its address must fit in a request. */
const SHOWN = 300;
const LABEL = 'operations.traceability.';
const named = (ids: unknown[]) => {
  // A list cut short would read as the whole reach of a recall.
  if (ids.length > SHOWN) throw new ActionRefusal(409, 'too_many_to_show', `${ids.length} records are more than the ${SHOWN} one screen can list; use the reports or the API.`);
  return [{ field: 'id', op: 'in' as const, value: ids.map(String) }];
};

/** The lots behind a lot, at any depth, without the lot itself. */
const sources = (node: Row): string[] => ((node.inputs as Row[]) ?? []).flatMap((x) => [String(x.lot_id), ...sources(x)]);

/**
 * Both directions of a lot on one screen (ADR 0042 decision 4: an action may
 * answer with a view): what it was made from, what was made from it, and which
 * customers received any of it. This is what a recall would reach.
 */
const traceLot: ExtensionAction = async (input, host) => {
  const { lot_id } = input as { lot_id: string };
  const up = [...new Set(sources((await traceUpstream({ lot_id }, host)) as Row))];
  const down = await downstream(host, lot_id);
  const lots = (title: string, ids: unknown[]) => ({
    type: 'list',
    title: LABEL + title,
    collection: LOTS,
    filter: named(ids),
    fields: ['lot_number', 'product_id', 'lot_type', 'status', 'quantity_remaining', 'unit', 'best_before_date', 'supplier_id', 'supplier_lot_ref'],
  });
  return {
    view: {
      type: 'tabs',
      items: [
        lots('trace.sources', up),
        lots('trace.made', [...new Set(down.affected_lots.map((l) => l.output_lot_id))]),
        {
          type: 'list',
          title: `${LABEL}trace.customers`,
          collection: DISPATCHES,
          filter: named(down.affected_customers.map((c) => c.id)),
          fields: ['customer_name', 'lot_id', 'quantity_dispatched', 'unit', 'invoice_number', 'confirmed_at'],
        },
      ],
    },
  };
};

/** What needs attention: lots that expire within `days`, and products at or under their alert level. */
const stockAlerts: ExtensionAction = async (input, host) => {
  const lots = (await expiringLots(input, host)) as Row[];
  const items = (await lowStock({}, host)) as Row[];
  return {
    view: {
      type: 'tabs',
      items: [
        {
          type: 'list',
          title: `${LABEL}alerts.expiring`,
          collection: LOTS,
          filter: named(lots.map((l) => l.id)),
          sort: 'best_before_date',
          fields: ['lot_number', 'product_id', 'best_before_date', 'quantity_remaining', 'unit', 'location_id'],
        },
        {
          type: 'list',
          title: `${LABEL}alerts.low`,
          collection: PROFILES,
          filter: named(items.map((i) => i.id)),
          fields: ['product_id', 'min_stock_alert'],
        },
      ],
    },
  };
};

/** The lot and everything made from it are recalled; the recall row is the decision. */
const initiateRecall: ExtensionAction = async (input, host) => {
  const d = input as { lot_id: string; reason: string; scope: string };
  // The lot is recalled first: from then on no consumption can draw from it, so the reach computed next is complete.
  const source = await load(host, LOTS, d.lot_id, 'lot');
  if (source.status !== 'recalled') await move(host, LOTS, d.lot_id, 'status', source.status, { status: 'recalled' }, 'lot_busy');
  const reach = await downstream(host, d.lot_id);
  const ids = [...new Set(reach.affected_lots.map((l) => String(l.output_lot_id)))];
  for (const id of ids) {
    const lot = await load(host, LOTS, id, 'lot');
    if (lot.status !== 'recalled') await move(host, LOTS, id, 'status', lot.status, { status: 'recalled' }, 'lot_busy');
  }
  return host.collections.insert(RECALLS, {
    lot_id: d.lot_id,
    scope: d.scope,
    reason: d.reason,
    status: 'active',
    affected_downstream_lots: reach.affected_lots,
  });
};

const resolveRecall: ExtensionAction = async (input, host) => {
  const d = input as { id: string; resolution_notes: string };
  const recall = await load(host, RECALLS, d.id, 'recall');
  if (recall.status !== 'active') throw new ActionRefusal(409, 'recall_not_active', `The recall is ${recall.status}.`);
  return move(host, RECALLS, d.id, 'status', 'active', { status: 'resolved', resolved_at: now(), resolution_notes: d.resolution_notes }, 'recall_busy');
};

// ── Dispatches ──────────────────────────────────────────────────────────────

async function pendingDispatch(host: Host, id: string) {
  const dispatch = await load(host, DISPATCHES, id, 'dispatch');
  if (dispatch.status !== 'pending') throw new ActionRefusal(409, 'dispatch_not_pending', `The dispatch is ${dispatch.status}.`);
  return dispatch;
}

const dispatchMove = (lot: Row, q: number, d: Row, reference: Row) => ({
  lot_id: lot.id,
  type: 'dispatch',
  quantity: -q,
  unit: lot.unit,
  customer_id: d.customer_id ?? null,
  notes: d.notes ?? null,
  ...reference,
});

/** The goods leave: the lot shrinks by what actually went, and the movement names the customer and the invoice. */
const confirmDispatch: ExtensionAction = async (input, host) => {
  const d = input as { id: string; quantity_dispatched: number; notes?: string };
  const dispatch = await pendingDispatch(host, d.id);
  if (!dispatch.lot_id) throw new ActionRefusal(409, 'no_lot', 'Assign a lot to the dispatch first.');
  const q = positive(d.quantity_dispatched);
  const lot = await claim(host, String(dispatch.lot_id), q);
  await host.collections.insert(
    MOVES,
    dispatchMove(lot, q, dispatch, {
      notes: d.notes ?? null,
      reference_type: 'invoice',
      reference_id: dispatch.invoice_id ?? null,
      reference_number: dispatch.invoice_number ?? null,
    }),
  );
  return move(
    host,
    DISPATCHES,
    d.id,
    'status',
    'pending',
    { status: 'confirmed', quantity_dispatched: q, confirmed_at: now(), notes: d.notes ?? dispatch.notes ?? null },
    'dispatch_busy',
  );
};

const assignDispatchLot: ExtensionAction = async (input, host) => {
  const d = input as { id: string; lot_id: string };
  await pendingDispatch(host, d.id);
  const lot = await load(host, LOTS, d.lot_id, 'lot');
  if (lot.status !== 'available') throw new ActionRefusal(409, 'lot_unavailable', `The lot is ${lot.status}, not available.`);
  return move(host, DISPATCHES, d.id, 'status', 'pending', { lot_id: d.lot_id }, 'dispatch_busy');
};

const cancelDispatch: ExtensionAction = async (input, host) => {
  const d = input as { id: string; notes?: string };
  const dispatch = await pendingDispatch(host, d.id);
  return move(host, DISPATCHES, d.id, 'status', 'pending', { status: 'cancelled', notes: d.notes ?? dispatch.notes ?? null }, 'dispatch_busy');
};

/** Goods out without an invoice: one confirmed dispatch and its movement, at once. */
const directDispatch: ExtensionAction = async (input, host) => {
  const d = input as { lot_id: string; quantity_dispatched: number; customer_name?: string; customer_id?: string; invoice_number?: string; notes?: string };
  const q = positive(d.quantity_dispatched);
  const customer = d.customer_id ? await load(host, 'partners', d.customer_id, 'customer') : null;
  const customer_name = d.customer_name || customer?.name;
  if (!customer_name) throw new ActionRefusal(422, 'customer_required', 'Pick the customer, or name a one-off one: a recall must reach them.');
  const lot = await claim(host, d.lot_id, q);
  await host.collections.insert(MOVES, dispatchMove(lot, q, d, { reference_type: 'manual', reference_number: d.invoice_number ?? null }));
  return host.collections.insert(DISPATCHES, {
    invoice_number: d.invoice_number ?? null,
    customer_id: d.customer_id ?? null,
    customer_name,
    lot_id: d.lot_id,
    quantity_invoiced: q,
    quantity_dispatched: q,
    unit: lot.unit,
    status: 'confirmed',
    confirmed_at: now(),
    notes: d.notes ?? null,
  });
};

/** The units a lot is counted in; a product's own unit may be another word. */
const UNITS = ['kg', 'g', 'l', 'ml', 'buc', 'cutie', 'sac', 'palet'];

/**
 * One pending dispatch per line of an invoice (`finance/invoicing`) that is a
 * traced product, or whose `metadata.lot_id` names an available lot. For a
 * product it proposes the lot that expires first and still holds all of it;
 * with none, the dispatch waits for a person to assign one. A line already
 * imported is skipped, so importing the same invoice again adds nothing.
 */
const importInvoice: ExtensionAction = async (input, host) => {
  const { invoice_id } = input as { invoice_id: string };
  const invoice = await load(host, 'invoices', invoice_id, 'invoice');
  // Goods leave on an issued invoice: not a draft, a cancelled one, a proforma or a delivery note.
  if (invoice.doc_type !== 'invoice' || invoice.status === 'draft' || invoice.status === 'cancelled') {
    throw new ActionRefusal(409, 'invoice_not_issued', `The ${invoice.doc_type} is ${invoice.status}.`);
  }
  const created: Row[] = [];
  const lines = (await all(host, 'invoice_lines', { invoice_id })).sort((x, y) => Number(x.sort_order ?? 0) - Number(y.sort_order ?? 0));
  const products = [...new Set(lines.flatMap((l) => (l.product_id ? [String(l.product_id)] : [])))];
  const traced = new Set((products.length ? await all(host, PROFILES, { product_id: { in: products } }) : []).map((p) => String(p.product_id)));
  // What other dispatches, and this invoice's earlier lines, already ask of each lot.
  const asked = new Map<string, number>();
  const ask = (lot: unknown, q: unknown) => lot && asked.set(String(lot), qty((asked.get(String(lot)) ?? 0) + qty(q)));
  if (traced.size) for (const d of await all(host, DISPATCHES, { status: 'pending' })) ask(d.lot_id, d.quantity_invoiced);
  const soonest = (l: Row) => String(l.best_before_date ?? '9999').slice(0, 10);
  const unitOf = (line: Row) => UNITS.find((u) => u === String(line.unit ?? '').toLowerCase());
  const propose = async (product: string, q: number, unit?: string) =>
    (await all(host, LOTS, { product_id: product, status: 'available' }))
      .filter((l) => !unit || l.unit === unit)
      .filter((l) => qty(qty(l.quantity_remaining) - (asked.get(String(l.id)) ?? 0)) >= q && soonest(l) >= todayIn(host.timezone))
      .sort((x, y) => soonest(x).localeCompare(soonest(y)) || String(x.lot_number).localeCompare(String(y.lot_number)))[0];
  for (const line of lines) {
    const named = (line.metadata as Row | null)?.lot_id;
    const product = line.product_id && traced.has(String(line.product_id)) ? String(line.product_id) : null;
    if (typeof named !== 'string' && !product) continue;
    if (await first(host, DISPATCHES, { invoice_line_id: line.id })) continue;
    let lot = typeof named === 'string' ? await host.collections.read(LOTS, named) : null;
    if (lot?.status !== 'available') lot = product ? ((await propose(product, qty(line.quantity), unitOf(line))) ?? null) : null;
    if (!lot && !product) continue;
    ask(lot?.id, line.quantity);
    const unit = lot?.unit ?? unitOf(line) ?? 'buc';
    created.push(
      await host.collections.insert(DISPATCHES, {
        invoice_id,
        invoice_number: invoice.number ?? null,
        invoice_line_id: line.id,
        customer_id: invoice.client_id ?? null,
        customer_name: invoice.client_name ?? null,
        lot_id: lot?.id ?? null,
        item_name_from_invoice: line.description ?? null,
        quantity_invoiced: qty(line.quantity),
        unit,
        status: 'pending',
      }),
    );
  }
  return { created: created.length, dispatches: created };
};

// ── Labels, scanning, reports ───────────────────────────────────────────────

const LOT_EXPAND = 'product_id,supplier_id,location_id';

const text = (v: unknown) => (v == null ? undefined : String(v));

async function details(host: Host, l: Row): Promise<LotWithDetails> {
  const item = (l.product_id_expanded ?? {}) as Row;
  const profile = (await first(host, PROFILES, { product_id: l.product_id })) ?? {};
  const supplier = (l.supplier_id_expanded ?? {}) as Row;
  const loc = (l.location_id_expanded ?? {}) as Row;
  return {
    id: String(l.id),
    lot_number: String(l.lot_number),
    quantity_remaining: qty(l.quantity_remaining),
    unit: String(l.unit),
    best_before_date: day(l.best_before_date) ?? undefined,
    item_name: String(item.name ?? ''),
    allergens: Array.isArray(profile.allergens) ? profile.allergens.map(String) : [],
    storage_conditions: text(profile.storage_conditions),
    supplier_name: text(supplier.name),
    supplier_lot_ref: text(l.supplier_lot_ref),
    warehouse: text(loc.warehouse),
    row: text(loc.row),
    shelf: text(loc.shelf),
  };
}

/** Printable labels (a stored PDF file, ADR 0052) for up to 50 lots, one page each. */
const putFile = (host: Host, bytes: Uint8Array, contentType: string) => {
  if (!host.files) throw new Error('This engine gives actions no host.files.');
  return host.files.put(bytes, { contentType });
};

/** A cell starting with one of these runs as a formula when a spreadsheet opens the file. */
const FORMULA_START = /^[=+\-@\t\r]/;
/** `-3.5`, `+2`, `1e9`: values a spreadsheet should still read as numbers. */
const NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
/** One quoted CSV cell a spreadsheet will not execute (the engine's `csvCell` rule). */
const csvCell = (v: unknown) => {
  const raw = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  const safe = FORMULA_START.test(raw) && !NUMERIC.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};
/** The header comes from the report's own column list, so a report with no rows still names its columns. */
const toCsv = (cols: readonly string[], rows: Row[]) => {
  return `${[cols.map(csvCell).join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n')}\n`;
};

const labels: ExtensionAction = async (input, host) => {
  const { lot_ids } = input as { lot_ids: string[] };
  const lots: LotWithDetails[] = [];
  for (const l of await all(host, LOTS, { id: { in: lot_ids } }, LOT_EXPAND)) lots.push(await details(host, l));
  if (!lots.length) throw new ActionRefusal(404, 'lot_not_found', 'No such lot.');
  let pdf: Buffer;
  try {
    pdf = lots.length === 1 ? await LabelService.generateLabel(lots[0]!) : await LabelService.generateBatchLabels(lots);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.startsWith('Cannot print ')) throw new ActionRefusal(422, 'unprintable', message);
    throw err;
  }
  return { file: (await putFile(host, pdf, 'application/pdf')).id };
};

/** A scanned code: the lot it names, if it is available, with its product, supplier and place. */
const scanLot: ExtensionAction = async (input, host) => {
  const { lot_id } = input as { lot_id: string };
  const [lot] = await all(host, LOTS, { id: lot_id }, LOT_EXPAND);
  if (!lot) throw new ActionRefusal(404, 'lot_not_found', 'No such lot.');
  if (lot.status !== 'available') throw new ActionRefusal(409, 'lot_unavailable', `The lot is ${lot.status}, not available.`);
  return { ...(await details(host, lot)), status: lot.status, quantity_initial: lot.quantity_initial };
};

const parseGs1: ExtensionAction = async (input) => QRService.parseGS1Barcode((input as { raw: string }).raw);

/** A moment as the inspector's clock shows it, `YYYY-MM-DD HH:MM`, in the tenant's time zone. */
export function localTime(v: unknown, timeZone: string): string | null {
  if (v == null) return null;
  const at = new Date(v as string | Date);
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `${todayIn(timeZone, at)} ${clock.format(at)}`;
}

/** `d` is a calendar date, `YYYY-MM-DD`. */
const inRange = (d: string | null, from?: string, to?: string) =>
  d != null && (!from || d >= from) && (!to || d <= to);

/** One check as a sentence: `Temperatură: 90 C (min 80) conform`. */
/** The order checks were made in; those recorded at once, by name. */
const byTime = (x: Row, y: Row) =>
  Date.parse(String(x.checked_at)) - Date.parse(String(y.checked_at)) || String(x.ccp).localeCompare(String(y.ccp));
const checkText = (c: Row) => {
  const limits = [c.limit_min == null ? '' : `min ${c.limit_min}`, c.limit_max == null ? '' : `max ${c.limit_max}`].filter(Boolean);
  const value = [c.value, c.unit].filter((v) => v != null && v !== '').join(' ');
  return `${c.ccp}: ${[value, limits.length ? `(${limits.join(', ')})` : '', c.ok ? 'conform' : 'neconform'].filter(Boolean).join(' ')}`;
};

/** Each report's order: the register by lot, stock by product, the logs newest first. */
const REPORT_ORDER: Record<string, [string, 1 | -1]> = {
  ansvsa: ['Număr lot intern', 1],
  stock: ['Produs', 1],
  receptions: ['Data/Ora', -1],
  consumptions: ['Data/Ora', -1],
  haccp: ['Data/Ora finalizare', -1],
};

/** Each report's columns, in the order the rows below write them. */
export const REPORT_COLUMNS: Record<string, readonly string[]> = {
  ansvsa: [
    'Număr lot intern',
    'Cod produs',
    'Denumire produs',
    'Tip',
    'Tip lot',
    'Furnizor',
    'CUI furnizor',
    'Lot furnizor',
    'Cantitate recepționată',
    'Cantitate rămasă',
    'UM',
    'Data recepție',
    'Data valabilitate',
    'Data producție',
    'Referință factură',
    'Status',
    'Depozit',
    'Rând',
    'Raft',
  ],
  stock: [
    'Cod',
    'Produs',
    'Tip',
    'Categorie',
    'Număr lot',
    'Cantitate disponibilă',
    'UM',
    'Valabil până',
    'Data recepție',
    'Furnizor',
    'Depozit',
    'Rând',
    'Raft',
  ],
  receptions: ['Data/Ora', 'Număr lot', 'Produs', 'Cod', 'Cantitate', 'UM', 'Furnizor', 'Factură', 'Depozit', 'Referință'],
  consumptions: ['Data/Ora', 'Lot consumat', 'Materie primă', 'Cantitate', 'UM', 'Ordin producție', 'Lot finit', 'Produs finit'],
  haccp: ['Ordin producție', 'Data/Ora finalizare', 'Lot finit', 'Produs', 'Cantitate produsă', 'UM', 'Verificări CCP'],
};

/**
 * The register reports (ANSVSA traceability, receptions, consumptions, stock,
 * HACCP), as rows with the column names an inspector reads.
 */
// ponytail: date ranges are filtered here, not in the data API, whose JSON filter keeps one operator per field; a narrower server filter when that is fixed.
const report: ExtensionAction = async (input, host) => {
  const { rows } = await buildReport(input, host);
  const cols = REPORT_COLUMNS[(input as { kind: string }).kind]!;
  // A BOM, so a spreadsheet reads the diacritics as UTF-8.
  return { file: (await putFile(host, new TextEncoder().encode(`\uFEFF${toCsv(cols, rows)}`), 'text/csv')).id };
};

export const buildReport = async (input: unknown, host: Host): Promise<{ rows: Row[] }> => {
  const { kind, from, to } = input as { kind: string; from?: string; to?: string };
  if (kind === 'ansvsa' && (!from || !to)) throw new ActionRefusal(400, 'range_required', 'from and to are required.');
  const cache: Cache = new Map();
  const at = (v: unknown) => localTime(v, host.timezone);
  const on = (v: unknown) => at(v)?.slice(0, 10) ?? null;
  const types = new Map<string, unknown>();
  if (kind === 'ansvsa' || kind === 'stock') for (const p of await all(host, PROFILES)) types.set(String(p.product_id), p.type);
  const expanded = (l: Row) => ({
    item: (l.product_id_expanded ?? {}) as Row,
    type: types.get(String(l.product_id)) ?? null,
    supplier: (l.supplier_id_expanded ?? {}) as Row,
    loc: (l.location_id_expanded ?? {}) as Row,
  });
  let rows: Row[];
  if (kind === 'ansvsa' || kind === 'stock') {
    const lots = await all(host, LOTS, kind === 'stock' ? { status: 'available' } : {}, LOT_EXPAND);
    rows = lots
      .filter((l) => kind === 'stock' || inRange(day(l.reception_date) ?? on(l.created_at), from, to))
      .map((l) => {
        const { item, type, supplier, loc } = expanded(l);
        return kind === 'stock'
          ? {
              Cod: item.sku,
              Produs: item.name,
              Tip: type,
              Categorie: item.category,
              'Număr lot': l.lot_number,
              'Cantitate disponibilă': l.quantity_remaining,
              UM: l.unit,
              'Valabil până': day(l.best_before_date),
              'Data recepție': day(l.reception_date),
              Furnizor: supplier.name ?? null,
              Depozit: loc.warehouse ?? null,
              Rând: loc.row ?? null,
              Raft: loc.shelf ?? null,
            }
          : {
              'Număr lot intern': l.lot_number,
              'Cod produs': item.sku,
              'Denumire produs': item.name,
              Tip: type,
              'Tip lot': l.lot_type,
              Furnizor: supplier.name ?? null,
              'CUI furnizor': supplier.tax_id ?? null,
              'Lot furnizor': l.supplier_lot_ref,
              'Cantitate recepționată': l.quantity_initial,
              'Cantitate rămasă': l.quantity_remaining,
              UM: l.unit,
              'Data recepție': day(l.reception_date),
              'Data valabilitate': day(l.best_before_date),
              'Data producție': day(l.production_date),
              'Referință factură': l.invoice_ref,
              Status: l.status,
              Depozit: loc.warehouse ?? null,
              Rând: loc.row ?? null,
              Raft: loc.shelf ?? null,
            };
      });
  } else if (kind === 'receptions') {
    // What production completes is also a `reception` move, but nobody delivered it.
    const moves = (await all(host, MOVES, { type: 'reception', reference_type: 'reception' }, 'lot_id,to_location_id')).filter((m) => inRange(on(m.created_at), from, to));
    rows = [];
    for (const m of moves) {
      const lot = (m.lot_id_expanded ?? {}) as Row;
      const item = await cached(host, cache, PRODUCTS, lot.product_id);
      const supplier = await cached(host, cache, 'partners', lot.supplier_id);
      rows.push({
        'Data/Ora': at(m.created_at),
        'Număr lot': lot.lot_number,
        Produs: item?.name ?? null,
        Cod: item?.sku ?? null,
        Cantitate: m.quantity,
        UM: m.unit,
        Furnizor: supplier?.name ?? null,
        Factură: lot.invoice_ref ?? null,
        Depozit: ((m.to_location_id_expanded ?? {}) as Row).warehouse ?? null,
        Referință: m.reference_number,
      });
    }
  } else if (kind === 'consumptions') {
    const used = (await all(host, CONSUMPTIONS, {}, 'lot_id,production_order_id')).filter((c) => inRange(on(c.created_at), from, to));
    rows = [];
    for (const c of used) {
      const lot = (c.lot_id_expanded ?? {}) as Row;
      const order = (c.production_order_id_expanded ?? {}) as Row;
      const out = await cached(host, cache, LOTS, order.output_lot_id);
      rows.push({
        'Data/Ora': at(c.created_at),
        'Lot consumat': lot.lot_number,
        'Materie primă': (await cached(host, cache, PRODUCTS, lot.product_id))?.name ?? null,
        Cantitate: c.quantity_used,
        UM: c.unit,
        'Ordin producție': order.order_number,
        'Lot finit': out?.lot_number ?? null,
        'Produs finit': (await cached(host, cache, PRODUCTS, out?.product_id))?.name ?? null,
      });
    }
  } else {
    const orders = (await all(host, ORDERS, { status: 'completed' }, 'output_lot_id')).filter((o) => inRange(on(o.completed_at), from, to));
    rows = [];
    for (const o of orders) {
      const lot = (o.output_lot_id_expanded ?? {}) as Row;
      rows.push({
        'Ordin producție': o.order_number,
        'Data/Ora finalizare': at(o.completed_at),
        'Lot finit': lot.lot_number,
        Produs: (await cached(host, cache, PRODUCTS, lot.product_id))?.name ?? null,
        'Cantitate produsă': o.actual_quantity,
        UM: o.unit,
        'Verificări CCP': (await all(host, CHECKS, { production_order_id: o.id })).sort(byTime).map(checkText).join('; '),
      });
    }
  }
  const [key, dir] = REPORT_ORDER[kind]!;
  rows.sort((a, b) => String(a[key] ?? '').localeCompare(String(b[key] ?? '')) * dir);
  return { rows };
};

export const traceabilityActions: Record<string, ExtensionAction> = {
  receiveLot,
  releaseLot,
  setLotStatus,
  expiringLots,
  lowStock,
  createProductionOrder,
  startProduction,
  consumeLot,
  recordHaccp,
  completeProduction,
  cancelProduction,
  simulateRecall,
  traceUpstream,
  traceLot,
  stockAlerts,
  initiateRecall,
  resolveRecall,
  confirmDispatch,
  assignDispatchLot,
  cancelDispatch,
  directDispatch,
  importInvoice,
  labels,
  scanLot,
  parseGs1,
  report,
};
