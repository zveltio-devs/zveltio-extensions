// The traceability actions over an in-memory data API that answers like the
// engine's: decimals come back as strings, the engine stamps `created_at`, a
// filter applies one operator per field, `expand` fills `<field>_expanded`, and
// `expect` guards an update. The engine's own data API and its checks are
// tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from 'bun:test';
import { ActionRefusal } from '@zveltio/sdk/extension';
import { readActionResult } from '@zveltio/sdk/view';
import { buildReport, REPORT_COLUMNS, traceabilityActions as a } from './actions';

const today = () => new Date().toISOString().slice(0, 10);

type Row = Record<string, unknown>;

const DEFAULTS: Record<string, Row> = {
  products: { is_active: true, unit: 'kg' },
  trace_products: { allergens: [] },
};
// What each m2o field points at, for `expand`.
const TARGET: Record<string, string> = {
  product_id: 'products',
  supplier_id: 'partners',
  location_id: 'trace_locations',
  to_location_id: 'trace_locations',
  lot_id: 'trace_lots',
  output_lot_id: 'trace_lots',
  production_order_id: 'trace_production_orders',
};

const out = (r: Row) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? String(v) : v]));

function matches(r: Row, filter: Row) {
  return Object.entries(filter).every(([k, cond]) => {
    if (cond === null || typeof cond !== 'object') return r[k] === cond;
    const [op, v] = Object.entries(cond as Row)[0]!;
    if (op === 'lte') return String(r[k]) <= String(v);
    if (op === 'in') return (v as unknown[]).includes(r[k]);
    throw new Error(`fake: op ${op}`);
  });
}

function fakeHost() {
  const tables: Record<string, Row[]> = {};
  let seq = 0;
  const rows = (c: string) => (tables[c] ??= []);
  const find = (c: string, id: unknown) => rows(c).find((x) => x.id === id);
  const stored: { bytes: Uint8Array; contentType?: string }[] = [];
  const host = {
    timezone: 'UTC',
    files: {
      put: async (bytes: Uint8Array, o?: { contentType?: string }) => {
        stored.push({ bytes, contentType: o?.contentType });
        return { id: `file-${stored.length}` };
      },
    },
    enqueue: async () => '',
    collections: {
      read: async (c: string, id: string) => {
        const r = find(c, id);
        return r ? out(r) : null;
      },
      list: async (c: string, q: { filter?: Row; limit?: number; page?: number; expand?: string } = {}) => {
        const hit = rows(c).filter((r) => matches(r, q.filter ?? {}));
        const lim = q.limit ?? 100;
        const from = ((q.page ?? 1) - 1) * lim;
        const records = hit.slice(from, from + lim).map((r) => {
          const o = out(r);
          for (const f of q.expand?.split(',') ?? []) {
            const target = find(TARGET[f]!, r[f]);
            o[`${f}_expanded`] = target ? out(target) : null;
          }
          return o;
        });
        return { records };
      },
      insert: async (c: string, data: Row) => {
        const row = { id: `id-${++seq}`, created_at: `2026-11-02T10:00:${String(seq).padStart(2, '0')}Z`, ...DEFAULTS[c], ...data };
        rows(c).push(row);
        return out(row);
      },
      update: async (c: string, id: string, data: Row, opts?: { expect?: Record<string, unknown[]> }) => {
        const row = find(c, id)!;
        for (const [k, vs] of Object.entries(opts?.expect ?? {})) {
          if (!vs.map(String).includes(String(row[k]))) throw Object.assign(new Error(k), { code: 'precondition_failed' });
        }
        return out(Object.assign(row, data));
      },
      delete: async () => {},
    },
  };
  return { host: host as never, rows, c: host.collections, stored };
}

const refusal = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ActionRefusal);
  expect((err as { code: string }).code).toBe(code);
};

const id = (r: unknown) => String((r as Row).id);

/** A product, with what traceability keeps about it; its id. */
async function product(t: ReturnType<typeof fakeHost>, sku: string, profile: Row = {}) {
  const { name = sku, ...more } = profile;
  const p = id(await t.c.insert('products', { sku, name }));
  await t.c.insert('trace_products', { product_id: p, type: 'raw', ...more });
  return p;
}

async function stocked(t: ReturnType<typeof fakeHost>, quantity = 10) {
  const item = await product(t, 'FLOUR', { name: 'Faină' });
  const lot = id(await a.receiveLot({ product_id: item, quantity_initial: quantity, unit: 'kg' }, t.host));
  await a.releaseLot({ id: lot }, t.host);
  return { item, lot };
}

describe('lots', () => {
  it('receive into quarantine, release as a decision, and never straight back from a recall', async () => {
    const t = fakeHost();
    const item = await product(t, 'A');
    const lot = (await a.receiveLot({ product_id: item, quantity_initial: 2.5, unit: 'kg' }, t.host)) as Row;
    expect([lot.status, lot.quantity_remaining, lot.reception_date]).toEqual(['quarantine', '2.5', expect.any(String)]);
    expect(String(lot.lot_number)).toMatch(/^IN-\d{8}-[0-9A-F]{6}$/);
    expect(t.rows('trace_movements').map((m) => [m.type, m.quantity])).toEqual([['reception', 2.5]]);

    await a.releaseLot({ id: id(lot), notes: 'QA ok' }, t.host);
    expect(t.rows('trace_lot_decisions').map((d) => [d.from_status, d.to_status, d.notes])).toEqual([['quarantine', 'available', 'QA ok']]);
    await refusal(a.releaseLot({ id: id(lot) }, t.host), 'not_in_quarantine');

    // Stock comes back only through quarantine, a recall only through initiateRecall.
    await refusal(a.setLotStatus({ id: id(lot), status: 'recalled' }, t.host), 'use_recall');
    await a.setLotStatus({ id: id(lot), status: 'returned' }, t.host);
    await refusal(a.setLotStatus({ id: id(lot), status: 'available' }, t.host), 'release_from_quarantine');
    await refusal(a.setLotStatus({ id: id(lot), status: 'returned' }, t.host), 'same_status');
    await refusal(a.receiveLot({ product_id: item, quantity_initial: 0.0004, unit: 'kg' }, t.host), 'zero_quantity');
    await refusal(a.releaseLot({ id: 'nope' }, t.host), 'lot_not_found');

    // Scanned, not typed: the GS1 code fills the supplier's lot, the date and the GTIN.
    const scanned = (await a.receiveLot({ product_id: item, quantity_initial: 1, unit: 'kg', gs1_scan: '01054123450000131727123110L42' }, t.host)) as Row;
    expect([scanned.gtin_scanned, scanned.best_before_date, scanned.supplier_lot_ref]).toEqual(['05412345000013', '2027-12-31', 'L42']);
  });

  it('low stock: available lots against the alert, the furthest below first', async () => {
    const t = fakeHost();
    const { item } = await stocked(t, 3);
    t.rows('trace_products')[0]!.min_stock_alert = '5';
    const none = await product(t, 'B', { min_stock_alert: '1' });
    await product(t, 'C');
    await a.setLotStatus({ id: String(t.rows('trace_lots')[0]!.id), status: 'returned' }, t.host);
    const low = (await a.lowStock({}, t.host)) as Row[];
    // A returned lot is not stock: 0 of 5 is further below than 0 of 1.
    expect(low.map((i) => [i.product_id, i.total_remaining])).toEqual([
      [item, 0],
      [none, 0],
    ]);
  });
});

describe('production', () => {
  it('consumes only into a running order, never its own output, never below zero', async () => {
    const t = fakeHost();
    const { item, lot } = await stocked(t, 5);
    const order = (await a.createProductionOrder({ output_product_id: item, planned_quantity: 4, unit: 'kg' }, t.host)) as Row;
    expect(order.status).toBe('draft');
    expect(t.rows('trace_lots').find((l) => l.id === order.output_lot_id)?.status).toBe('quarantine');

    const use = (lot_id: string, quantity_used: number) => a.consumeLot({ production_order_id: id(order), lot_id, quantity_used }, t.host);
    await refusal(use(lot, 1), 'order_not_in_progress');
    await a.startProduction({ id: id(order) }, t.host);
    await refusal(a.startProduction({ id: id(order) }, t.host), 'not_draft');
    await refusal(use(String(order.output_lot_id), 1), 'own_output');

    await use(lot, 2);
    await refusal(use(lot, 3.5), 'insufficient_stock');
    await use(lot, 3);
    expect(t.rows('trace_lots').find((l) => l.id === lot)).toMatchObject({ quantity_remaining: 0, status: 'exhausted' });
    await refusal(use(lot, 0.1), 'lot_unavailable');
    expect(t.rows('trace_movements').filter((m) => m.type === 'consumption').map((m) => m.quantity)).toEqual([-2, -3]);

    const check = { ccp: 'T', value: 72, unit: 'C', ok: true, checked_at: '2026-11-02T10:00:00Z' };
    await a.recordHaccp({ production_order_id: id(order), ...check }, t.host);
    // Ticked ok, but over its limit: recorded as not ok, at the server's time.
    await a.recordHaccp({ production_order_id: id(order), ccp: 'T', value: 80, unit: 'C', limit_max: 75, ok: true }, t.host);
    expect(t.rows('trace_haccp_checks').at(-1)).toMatchObject({ ok: false, checked_at: expect.any(String) });
    const done = (await a.completeProduction({ id: id(order), actual_quantity: 3.8, haccp_checks: [check] }, t.host)) as Row;
    expect(done.status).toBe('completed');
    expect(t.rows('trace_lots').find((l) => l.id === order.output_lot_id)).toMatchObject({ quantity_remaining: 3.8, status: 'available' });
    expect(t.rows('trace_haccp_checks')).toHaveLength(3);
    await refusal(a.completeProduction({ id: id(order), actual_quantity: 1 }, t.host), 'order_not_in_progress');
  });

  it('makes what the recipe says, and a cancelled order leaves no lot waiting', async () => {
    const t = fakeHost();
    const { item, lot } = await stocked(t, 5);
    const recipe = id(await t.c.insert('trace_recipes', { name: 'Pâine', output_product_id: item, output_unit: 'buc', output_quantity: 1 }));
    await refusal(a.createProductionOrder({ planned_quantity: 4 }, t.host), 'no_output');
    await refusal(a.createProductionOrder({ planned_quantity: 4, recipe_id: 'nope' }, t.host), 'recipe_not_found');
    const order = (await a.createProductionOrder({ planned_quantity: 4, recipe_id: recipe }, t.host)) as Row;
    const output = () => t.rows('trace_lots').find((l) => l.id === order.output_lot_id)!;
    expect([order.unit, output().unit, output().product_id]).toEqual(['buc', 'buc', item]);
    await a.startProduction({ id: id(order) }, t.host);
    await a.consumeLot({ production_order_id: id(order), lot_id: lot, quantity_used: 2 }, t.host);
    await a.cancelProduction({ id: id(order), notes: 'Oven broke' }, t.host);
    expect(t.rows('trace_production_orders')[0]).toMatchObject({ status: 'cancelled', notes: 'Oven broke' });
    expect(output()).toMatchObject({ status: 'exhausted', quantity_remaining: 0 });
    // What went into the oven is gone all the same.
    expect(t.rows('trace_lots').find((l) => l.id === lot)!.quantity_remaining).toBe(3);
    await refusal(a.cancelProduction({ id: id(order) }, t.host), 'order_closed');
  });

  it('reads the lot again when another scan took from it first', async () => {
    const t = fakeHost();
    const { item, lot } = await stocked(t, 3);
    const order = id(await a.createProductionOrder({ output_product_id: item, planned_quantity: 1, unit: 'kg' }, t.host));
    await a.startProduction({ id: order }, t.host);
    const update = t.c.update;
    let raced = false;
    t.c.update = async (col, rid, data, opts) => {
      if (col === 'trace_lots' && !raced) {
        raced = true;
        t.rows('trace_lots').find((l) => l.id === lot)!.quantity_remaining = 1; // a concurrent scan of 2 committed first
      }
      return update(col, rid, data, opts);
    };
    await refusal(a.consumeLot({ production_order_id: order, lot_id: lot, quantity_used: 2 }, t.host), 'insufficient_stock');
    expect(t.rows('trace_lots').find((l) => l.id === lot)!.quantity_remaining).toBe(1);
  });
});

describe('tracing, recalls and dispatches', () => {
  async function chain() {
    const t = fakeHost();
    const { item, lot } = await stocked(t, 10);
    const order = id(await a.createProductionOrder({ output_product_id: item, planned_quantity: 2, unit: 'kg' }, t.host));
    await a.startProduction({ id: order }, t.host);
    await a.consumeLot({ production_order_id: order, lot_id: lot, quantity_used: 1 }, t.host);
    await a.consumeLot({ production_order_id: order, lot_id: lot, quantity_used: 1 }, t.host);
    await a.completeProduction({ id: order, actual_quantity: 2 }, t.host);
    const finished = String(t.rows('trace_production_orders')[0]!.output_lot_id);
    await a.directDispatch({ lot_id: finished, quantity_dispatched: 1, customer_name: 'Shop' }, t.host);
    return { t, lot, finished };
  }

  it('traces down to the finished lot and its customer, and up to the raw lot', async () => {
    const { t, lot, finished } = await chain();
    const sim = (await a.simulateRecall({ lot_id: lot }, t.host)) as Row & { affected_lots: Row[]; affected_customers: Row[] };
    // Two consumptions of one lot by one order: the order counts once.
    expect(sim.affected_lots.map((l) => l.output_lot_id)).toEqual([finished]);
    // The customer is known by name only, as most are.
    expect([sim.total_customers_affected, sim.recommended_action]).toEqual([1, 'consumer_recall']);
    expect(sim.affected_customers).toMatchObject([{ customer_name: 'Shop', quantity: '1' }]);

    const up = (await a.traceUpstream({ lot_id: finished }, t.host)) as Row & { inputs: Row[] };
    // Consumed twice, listed twice, each with its own ancestry: a repeat is not a cycle.
    expect(up.inputs.map((n) => [n.lot_id, n.circular ?? false])).toEqual([
      [lot, false],
      [lot, false],
    ]);
  });

  it('shows a lot both ways, and what needs attention, as views', async () => {
    const { t, lot, finished } = await chain();
    type Shown = { view: { items: { collection: string; filter: { value: string[] }[] }[] } };
    const ids = (r: unknown) => (r as Shown).view.items.map((v) => v.filter[0]!.value);
    const dispatch = String(t.rows('trace_dispatches')[0]!.id);
    expect(ids(await a.traceLot({ lot_id: lot }, t.host))).toEqual([[], [finished], [dispatch]]);
    expect(ids(await a.traceLot({ lot_id: finished }, t.host))).toEqual([[lot], [], [dispatch]]);
    expect(readActionResult(await a.traceLot({ lot_id: lot }, t.host)).kind).toBe('view');
    t.rows('trace_lots').find((l) => l.id === lot)!.best_before_date = today();
    t.rows('trace_products')[0]!.min_stock_alert = '50';
    const alerts = await a.stockAlerts({ days: 3 }, t.host);
    expect(ids(alerts)).toEqual([[lot], [String(t.rows('trace_products')[0]!.id)]]);
    expect(readActionResult(alerts).kind).toBe('view');
  });

  it('a finished lot is dated from the shelf life of its item', async () => {
    const { t, finished } = await chain();
    const lot = () => t.rows('trace_lots').find((l) => l.id === finished)!;
    expect(lot()).toMatchObject({ production_date: today(), best_before_date: null });
    const item = String(lot().product_id);
    t.rows('trace_products').find((i) => i.product_id === item)!.shelf_life_days = 5;
    const order = id(await a.createProductionOrder({ output_product_id: item, planned_quantity: 1, unit: 'kg' }, t.host));
    await a.startProduction({ id: order }, t.host);
    await a.completeProduction({ id: order, actual_quantity: 1 }, t.host);
    const made = t.rows('trace_lots').at(-1)!;
    expect(Date.parse(String(made.best_before_date)) - Date.parse(String(made.production_date))).toBe(5 * 86_400_000);
  });

  it('a recall takes the lot and everything made from it; it resolves once', async () => {
    const { t, lot, finished } = await chain();
    const recall = (await a.initiateRecall({ lot_id: lot, reason: 'Salmonella positive', scope: 'consumer_recall' }, t.host)) as Row;
    expect(t.rows('trace_lots').filter((l) => [lot, finished].includes(String(l.id))).map((l) => l.status)).toEqual(['recalled', 'recalled']);
    await a.resolveRecall({ id: id(recall), resolution_notes: 'All withdrawn' }, t.host);
    await refusal(a.resolveRecall({ id: id(recall), resolution_notes: 'Again' }, t.host), 'recall_not_active');
  });

  it('imports an invoice once, then confirms and cancels its dispatches', async () => {
    const t = fakeHost();
    const { lot } = await stocked(t, 5);
    const draft = id(await t.c.insert('invoices', { doc_type: 'invoice', status: 'draft' }));
    await refusal(a.importInvoice({ invoice_id: draft }, t.host), 'invoice_not_issued');
    const inv = id(await t.c.insert('invoices', { number: 'F-1', doc_type: 'invoice', status: 'sent', client_id: 'cust-1', client_name: 'Shop' }));
    await t.c.insert('invoice_lines', { invoice_id: inv, description: 'Pâine', quantity: '2', metadata: { lot_id: lot } });
    await t.c.insert('invoice_lines', { invoice_id: inv, description: 'Fără lot', quantity: '1', metadata: {} });
    expect(((await a.importInvoice({ invoice_id: inv }, t.host)) as Row).created).toBe(1);
    expect(((await a.importInvoice({ invoice_id: inv }, t.host)) as Row).created).toBe(0);

    const dispatch = id(t.rows('trace_dispatches')[0]);
    await a.confirmDispatch({ id: dispatch, quantity_dispatched: 2 }, t.host);
    expect(t.rows('trace_lots')[0]!.quantity_remaining).toBe(3);
    expect(t.rows('trace_movements').at(-1)).toMatchObject({ type: 'dispatch', quantity: -2, reference_number: 'F-1', customer_id: 'cust-1' });
    await refusal(a.cancelDispatch({ id: dispatch }, t.host), 'dispatch_not_pending');
  });
});

describe('an invoice whose lines name products', () => {
  it('proposes the lot that expires first and holds enough, once per lot, or waits for a person', async () => {
    const t = fakeHost();
    const item = await product(t, 'FLOUR');
    const lot = async (quantity_initial: number, best_before_date: string) => {
      const l = id(await a.receiveLot({ product_id: item, quantity_initial, unit: 'kg', best_before_date }, t.host));
      await a.releaseLot({ id: l }, t.host);
      return l;
    };
    await lot(50, '2020-01-01');
    const late = await lot(50, '2999-12-01');
    const soon = await lot(5, '2999-06-01');
    const inv = id(await t.c.insert('invoices', { number: 'F-2', doc_type: 'invoice', status: 'sent', client_name: 'Shop' }));
    const line = (d: Row) => t.c.insert('invoice_lines', { invoice_id: inv, description: 'Făină', unit: 'kg', metadata: {}, ...d });
    await line({ product_id: item, quantity: '4' });
    await line({ product_id: item, quantity: '4' });
    await line({ product_id: item, quantity: '400' });
    await line({ product_id: item, quantity: '1', unit: 'sac' });
    await line({ product_id: 'not-traced', quantity: '1' });
    expect(((await a.importInvoice({ invoice_id: inv }, t.host)) as Row).created).toBe(4);
    expect(t.rows('trace_dispatches').map((d) => [d.lot_id, d.unit])).toEqual([[soon, 'kg'], [late, 'kg'], [null, 'kg'], [null, 'sac']]);
    expect(((await a.importInvoice({ invoice_id: inv }, t.host)) as Row).created).toBe(0);
    await refusal(a.confirmDispatch({ id: id(t.rows('trace_dispatches')[2]), quantity_dispatched: 1 }, t.host), 'no_lot');
  });
});

describe('the shared records', () => {
  it('a lot shows its product, what traceability adds to it, and its supplier; goods go to a partner', async () => {
    const t = fakeHost();
    const p = await product(t, 'SOY', { name: 'Soia', allergens: ['soia'], storage_conditions: 'uscat' });
    const supplier_id = id(await t.c.insert('partners', { name: 'Moara SRL', tax_id: '14399840' }));
    const lot = id(await a.receiveLot({ product_id: p, supplier_id, quantity_initial: 5, unit: 'kg' }, t.host));
    await a.releaseLot({ id: lot }, t.host);
    expect(await a.scanLot({ lot_id: lot }, t.host)).toMatchObject({ item_name: 'Soia', allergens: ['soia'], storage_conditions: 'uscat', supplier_name: 'Moara SRL' });
    expect(await a.traceUpstream({ lot_id: lot }, t.host)).toMatchObject({ item_name: 'Soia', allergens: ['soia'], supplier_name: 'Moara SRL' });
    const { rows } = await buildReport({ kind: 'ansvsa', from: today(), to: today() }, t.host);
    expect(rows[0]).toMatchObject({ 'Cod produs': 'SOY', 'Denumire produs': 'Soia', Tip: 'raw', 'CUI furnizor': '14399840' });

    const customer_id = id(await t.c.insert('partners', { name: 'Brutăria' }));
    expect(await a.directDispatch({ lot_id: lot, quantity_dispatched: 1, customer_id }, t.host)).toMatchObject({ customer_id, customer_name: 'Brutăria' });
    await refusal(a.directDispatch({ lot_id: lot, quantity_dispatched: 1 }, t.host), 'customer_required');
  });
});

describe('labels and reports', () => {
  it('prints a PDF label for a lot', async () => {
    const t = fakeHost();
    const { lot } = await stocked(t, 1);
    expect(await a.labels({ lot_ids: [lot] }, t.host)).toEqual({ file: 'file-1' });
    expect(t.stored[0]!.contentType).toBe('application/pdf');
    expect(Buffer.from(t.stored[0]!.bytes).subarray(0, 5).toString()).toBe('%PDF-');
    await refusal(a.labels({ lot_ids: ['nope'] }, t.host), 'lot_not_found');
  });

  it('the ANSVSA register needs a range and keeps the lots received in it', async () => {
    const t = fakeHost();
    await stocked(t, 1);
    await refusal(a.report({ kind: 'ansvsa' }, t.host), 'range_required');
    const day = String(t.rows('trace_lots')[0]!.reception_date);
    expect(await a.report({ kind: 'ansvsa', from: day, to: day }, t.host)).toEqual({ file: 'file-1' });
    expect(t.stored[0]!.contentType).toBe('text/csv');
    const [head, line] = new TextDecoder().decode(t.stored[0]!.bytes).split('\n');
    expect(head).toStartWith('"Număr lot intern","Cod produs"');
    expect(line).toContain('"FLOUR"');
    expect(head!.replace('\uFEFF', '')).toBe(REPORT_COLUMNS.ansvsa!.map((c) => `"${c}"`).join(','));
  });

  it('a report with no rows still names its columns', async () => {
    for (const kind of Object.keys(REPORT_COLUMNS)) {
      const t = fakeHost();
      await a.report({ kind, from: '2000-01-01', to: '2000-01-02' }, t.host);
      const lines = new TextDecoder().decode(t.stored[0]!.bytes).replace('\uFEFF', '').trim().split('\n');
      expect(lines).toEqual([REPORT_COLUMNS[kind]!.map((c) => `"${c}"`).join(',')]);
    }
  });

  it('the HACCP report reads as text, and receptions leave out what production made', async () => {
    const t = fakeHost();
    const { item, lot } = await stocked(t, 5);
    const order = id((await a.createProductionOrder({ output_product_id: item, planned_quantity: 1, unit: 'kg' }, t.host)) as Row);
    await a.startProduction({ id: order }, t.host);
    await a.consumeLot({ production_order_id: order, lot_id: lot, quantity_used: 1 }, t.host);
    const checks = [
      { ccp: 'Temperatură', value: 90, unit: 'C', limit_min: 80, ok: true },
      { ccp: 'pH', value: 9, limit_min: 4, limit_max: 7, ok: false },
    ];
    await a.completeProduction({ id: order, actual_quantity: 1, haccp_checks: checks }, t.host);
    const range = { from: '2000-01-01', to: '2999-12-31' };
    const haccp = await buildReport({ kind: 'haccp', ...range }, t.host);
    expect(haccp.rows[0]!['Verificări CCP']).toBe('Temperatură: 90 C (min 80) conform; pH: 9 (min 4, max 7) neconform');
    const received = t.rows('trace_movements').filter((m) => m.type === 'reception');
    expect(received).toHaveLength(2);
    expect((await buildReport({ kind: 'receptions', ...range }, t.host)).rows).toHaveLength(1);
  });

  it("a report's times and range are the tenant's, not UTC's", async () => {
    const t = fakeHost();
    await stocked(t, 5);
    // 00:30 on 1 December in Bucharest.
    for (const m of t.rows('trace_movements')) m.created_at = '2026-11-30T22:30:00.000Z';
    const host = { ...t.host, timezone: 'Europe/Bucharest' } as typeof t.host;
    const { rows } = await buildReport({ kind: 'receptions', from: '2026-12-01', to: '2026-12-31' }, host);
    expect(rows.map((r) => r['Data/Ora'])).toEqual(['2026-12-01 00:30']);
    expect((await buildReport({ kind: 'receptions', from: '2026-11-01', to: '2026-11-30' }, host)).rows).toEqual([]);
  });

  it("every report's rows carry exactly its declared columns, in order", async () => {
    const t = fakeHost();
    const { item, lot } = await stocked(t, 5);
    const order = id((await a.createProductionOrder({ output_product_id: item, planned_quantity: 1, unit: 'kg' }, t.host)) as Row);
    await a.startProduction({ id: order }, t.host);
    await a.consumeLot({ production_order_id: order, lot_id: lot, quantity_used: 1 }, t.host);
    await a.completeProduction({ id: order, actual_quantity: 1 }, t.host);
    for (const kind of Object.keys(REPORT_COLUMNS)) {
      const { rows } = await buildReport({ kind, from: '2000-01-01', to: '2999-12-31' }, t.host);
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) expect(Object.keys(row)).toEqual([...REPORT_COLUMNS[kind]!]);
    }
  });
});
