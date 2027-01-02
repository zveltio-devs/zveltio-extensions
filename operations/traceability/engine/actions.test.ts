// The traceability actions over the SDK's test host, which answers as the data API does.
import { describe, expect, it } from 'bun:test';
import { testHost, type TestHostOptions } from '@zveltio/sdk/testing';
import { expanding, nums, seed, through, uid } from '../../../testing/seed';
import { ActionRefusal } from '@zveltio/sdk/extension';
import { readActionResult } from '@zveltio/sdk/view';
import { buildReport, REPORT_COLUMNS, traceabilityActions as a } from './actions';

const today = () => new Date().toISOString().slice(0, 10);

type Row = Record<string, unknown>;

type Report = Awaited<ReturnType<typeof buildReport>>;

function fakeHost(options: Pick<TestHostOptions, 'beforeWrite' | 'timezone'> = {}) {
  let built: Report = { rows: [] } as unknown as Report;
  const report: typeof a.report = async (input, h) => {
    built = await buildReport(input as Parameters<typeof buildReport>[0], h);
    return a.report(input, h);
  };
  const made = testHost({ ...options, dir: new URL('..', import.meta.url), actions: through({ ...a, report }, expanding) });
  const write = { name: 'out', maxBytes: 10_000_000 };
  const host = {
    rows: made.rows,
    /** An action, which may store one file, as its manifest lets it. */
    action: async (name: string, input: Row) => nums(await made.action(name, input, { files: { write } })),
  };
  return {
    host,
    rows: made.rows,
    stored: made.stored,
    /** What a report holds, before it is written as a file. */
    report: async (input: Row) => {
      await host.action('report', input);
      return built;
    },
  };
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
  const p = id(seed(t.host, 'products', { sku, name }));
  seed(t.host, 'trace_products', { product_id: p, type: 'raw', ...more });
  return p;
}

async function stocked(t: ReturnType<typeof fakeHost>, quantity = 10) {
  const item = await product(t, 'FLOUR', { name: 'Faină' });
  const lot = id(await t.host.action('receiveLot', { product_id: item, quantity_initial: quantity, unit: 'kg' }));
  await t.host.action('releaseLot', { id: lot });
  return { item, lot };
}

describe('lots', () => {
  it('receive into quarantine, release as a decision, and never straight back from a recall', async () => {
    const t = fakeHost();
    const item = await product(t, 'A');
    const lot = (await t.host.action('receiveLot', { product_id: item, quantity_initial: 2.5, unit: 'kg' })) as Row;
    expect([lot.status, lot.quantity_remaining, lot.reception_date]).toEqual(['quarantine', 2.5, expect.any(String)]);
    expect(String(lot.lot_number)).toMatch(/^IN-\d{8}-[0-9A-F]{6}$/);
    expect(t.rows('trace_movements').map((m) => [m.type, m.quantity])).toEqual([['reception', 2.5]]);

    await t.host.action('releaseLot', { id: id(lot), notes: 'QA ok' });
    expect(t.rows('trace_lot_decisions').map((d) => [d.from_status, d.to_status, d.notes])).toEqual([['quarantine', 'available', 'QA ok']]);
    await refusal(t.host.action('releaseLot', { id: id(lot) }), 'not_in_quarantine');

    // Stock comes back only through quarantine, a recall only through initiateRecall.
    await refusal(t.host.action('setLotStatus', { id: id(lot), status: 'recalled' }), 'use_recall');
    await t.host.action('setLotStatus', { id: id(lot), status: 'returned' });
    await refusal(t.host.action('setLotStatus', { id: id(lot), status: 'available' }), 'release_from_quarantine');
    await refusal(t.host.action('setLotStatus', { id: id(lot), status: 'returned' }), 'same_status');
    await refusal(t.host.action('receiveLot', { product_id: item, quantity_initial: 0.0004, unit: 'kg' }), 'zero_quantity');
    await refusal(t.host.action('releaseLot', { id: uid('nope') }), 'lot_not_found');

    // Scanned, not typed: the GS1 code fills the supplier's lot, the date and the GTIN.
    const scanned = (await t.host.action('receiveLot', { product_id: item, quantity_initial: 1, unit: 'kg', gs1_scan: '01054123450000131727123110L42' })) as Row;
    expect([scanned.gtin_scanned, scanned.best_before_date, scanned.supplier_lot_ref]).toEqual(['05412345000013', '2027-12-31', 'L42']);
  });

  it('low stock: available lots against the alert, the furthest below first', async () => {
    const t = fakeHost();
    const { item } = await stocked(t, 3);
    t.rows('trace_products')[0]!.min_stock_alert = '5';
    const none = await product(t, 'B', { min_stock_alert: '1' });
    await product(t, 'C');
    await t.host.action('setLotStatus', { id: String(t.rows('trace_lots')[0]!.id), status: 'returned' });
    const low = (await t.host.action('lowStock', {})) as Row[];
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
    const order = (await t.host.action('createProductionOrder', { output_product_id: item, planned_quantity: 4, unit: 'kg' })) as Row;
    expect(order.status).toBe('draft');
    expect(t.rows('trace_lots').find((l) => l.id === order.output_lot_id)?.status).toBe('quarantine');

    const use = (lot_id: string, quantity_used: number) => t.host.action('consumeLot', { production_order_id: id(order), lot_id, quantity_used });
    await refusal(use(lot, 1), 'order_not_in_progress');
    await t.host.action('startProduction', { id: id(order) });
    await refusal(t.host.action('startProduction', { id: id(order) }), 'not_draft');
    await refusal(use(String(order.output_lot_id), 1), 'own_output');

    await use(lot, 2);
    await refusal(use(lot, 3.5), 'insufficient_stock');
    await use(lot, 3);
    expect(t.rows('trace_lots').find((l) => l.id === lot)).toMatchObject({ quantity_remaining: 0, status: 'exhausted' });
    await refusal(use(lot, 0.1), 'lot_unavailable');
    expect(t.rows('trace_movements').filter((m) => m.type === 'consumption').map((m) => m.quantity)).toEqual([-2, -3]);

    const check = { ccp: 'T', value: 72, unit: 'C', ok: true, checked_at: '2026-11-02T10:00:00Z' };
    await t.host.action('recordHaccp', { production_order_id: id(order), ...check });
    // Ticked ok, but over its limit: recorded as not ok, at the server's time.
    await t.host.action('recordHaccp', { production_order_id: id(order), ccp: 'T', value: 80, unit: 'C', limit_max: 75, ok: true });
    expect({ ...t.rows('trace_haccp_checks').at(-1) }).toMatchObject({ ok: false, checked_at: expect.any(String) });
    const done = (await t.host.action('completeProduction', { id: id(order), actual_quantity: 3.8, haccp_checks: [check] })) as Row;
    expect(done.status).toBe('completed');
    expect(t.rows('trace_lots').find((l) => l.id === order.output_lot_id)).toMatchObject({ quantity_remaining: 3.8, status: 'available' });
    expect(t.rows('trace_haccp_checks')).toHaveLength(3);
    await refusal(t.host.action('completeProduction', { id: id(order), actual_quantity: 1 }), 'order_not_in_progress');
  });

  it('makes what the recipe says, and a cancelled order leaves no lot waiting', async () => {
    const t = fakeHost();
    const { item, lot } = await stocked(t, 5);
    const recipe = id(seed(t.host, 'trace_recipes', { name: 'Pâine', output_product_id: item, output_unit: 'buc', output_quantity: 1 }));
    await refusal(t.host.action('createProductionOrder', { planned_quantity: 4 }), 'no_output');
    await refusal(t.host.action('createProductionOrder', { planned_quantity: 4, recipe_id: uid('nope') }), 'recipe_not_found');
    const order = (await t.host.action('createProductionOrder', { planned_quantity: 4, recipe_id: recipe })) as Row;
    const output = () => t.rows('trace_lots').find((l) => l.id === order.output_lot_id)!;
    expect([order.unit, output().unit, output().product_id]).toEqual(['buc', 'buc', item]);
    await t.host.action('startProduction', { id: id(order) });
    await t.host.action('consumeLot', { production_order_id: id(order), lot_id: lot, quantity_used: 2 });
    await t.host.action('cancelProduction', { id: id(order), notes: 'Oven broke' });
    expect(t.rows('trace_production_orders')[0]).toMatchObject({ status: 'cancelled', notes: 'Oven broke' });
    expect(output()).toMatchObject({ status: 'exhausted', quantity_remaining: 0 });
    // What went into the oven is gone all the same.
    expect(t.rows('trace_lots').find((l) => l.id === lot)!.quantity_remaining).toBe(3);
    await refusal(t.host.action('cancelProduction', { id: id(order) }), 'order_closed');
  });

  it('reads the lot again when another scan took from it first', async () => {
    let lot: string | undefined;
    const t = fakeHost({
      beforeWrite: ({ op, collection, rows }) => {
        if (op !== 'update' || collection !== 'trace_lots' || !lot) return;
        rows('trace_lots').find((l) => l.id === lot)!.quantity_remaining = 1; // a concurrent scan of 2 committed first
        lot = undefined;
      },
    });
    const made = await stocked(t, 3);
    const order = id(await t.host.action('createProductionOrder', { output_product_id: made.item, planned_quantity: 1, unit: 'kg' }));
    await t.host.action('startProduction', { id: order });
    lot = made.lot;
    await refusal(t.host.action('consumeLot', { production_order_id: order, lot_id: made.lot, quantity_used: 2 }), 'insufficient_stock');
    expect(t.rows('trace_lot_consumptions')).toHaveLength(0);
  });
});

describe('tracing, recalls and dispatches', () => {
  async function chain() {
    const t = fakeHost();
    const { item, lot } = await stocked(t, 10);
    const order = id(await t.host.action('createProductionOrder', { output_product_id: item, planned_quantity: 2, unit: 'kg' }));
    await t.host.action('startProduction', { id: order });
    await t.host.action('consumeLot', { production_order_id: order, lot_id: lot, quantity_used: 1 });
    await t.host.action('consumeLot', { production_order_id: order, lot_id: lot, quantity_used: 1 });
    await t.host.action('completeProduction', { id: order, actual_quantity: 2 });
    const finished = String(t.rows('trace_production_orders')[0]!.output_lot_id);
    await t.host.action('directDispatch', { lot_id: finished, quantity_dispatched: 1, customer_name: 'Shop' });
    return { t, lot, finished };
  }

  it('traces down to the finished lot and its customer, and up to the raw lot', async () => {
    const { t, lot, finished } = await chain();
    const sim = (await t.host.action('simulateRecall', { lot_id: lot })) as Row & { affected_lots: Row[]; affected_customers: Row[] };
    // Two consumptions of one lot by one order: the order counts once.
    expect(sim.affected_lots.map((l) => l.output_lot_id)).toEqual([finished]);
    // The customer is known by name only, as most are.
    expect([sim.total_customers_affected, sim.recommended_action]).toEqual([1, 'consumer_recall']);
    expect(sim.affected_customers).toMatchObject([{ customer_name: 'Shop', quantity: 1 }]);

    const up = (await t.host.action('traceUpstream', { lot_id: finished })) as Row & { inputs: Row[] };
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
    expect(ids(await t.host.action('traceLot', { lot_id: lot }))).toEqual([[], [finished], [dispatch]]);
    expect(ids(await t.host.action('traceLot', { lot_id: finished }))).toEqual([[lot], [], [dispatch]]);
    expect(readActionResult(await t.host.action('traceLot', { lot_id: lot })).kind).toBe('view');
    t.rows('trace_lots').find((l) => l.id === lot)!.best_before_date = today();
    t.rows('trace_products')[0]!.min_stock_alert = '50';
    const alerts = await t.host.action('stockAlerts', { days: 3 });
    expect(ids(alerts)).toEqual([[lot], [String(t.rows('trace_products')[0]!.id)]]);
    expect(readActionResult(alerts).kind).toBe('view');
  });

  it('a finished lot is dated from the shelf life of its item', async () => {
    const { t, finished } = await chain();
    const lot = () => t.rows('trace_lots').find((l) => l.id === finished)!;
    expect(lot()).toMatchObject({ production_date: today(), best_before_date: null });
    const item = String(lot().product_id);
    t.rows('trace_products').find((i) => i.product_id === item)!.shelf_life_days = 5;
    const order = id(await t.host.action('createProductionOrder', { output_product_id: item, planned_quantity: 1, unit: 'kg' }));
    await t.host.action('startProduction', { id: order });
    await t.host.action('completeProduction', { id: order, actual_quantity: 1 });
    const made = t.rows('trace_lots').at(-1)!;
    expect(Date.parse(String(made.best_before_date)) - Date.parse(String(made.production_date))).toBe(5 * 86_400_000);
  });

  it('a recall takes the lot and everything made from it; it resolves once', async () => {
    const { t, lot, finished } = await chain();
    const recall = (await t.host.action('initiateRecall', { lot_id: lot, reason: 'Salmonella positive', scope: 'consumer_recall' })) as Row;
    expect(t.rows('trace_lots').filter((l) => [lot, finished].includes(String(l.id))).map((l) => l.status)).toEqual(['recalled', 'recalled']);
    await t.host.action('resolveRecall', { id: id(recall), resolution_notes: 'All withdrawn' });
    await refusal(t.host.action('resolveRecall', { id: id(recall), resolution_notes: 'Again' }), 'recall_not_active');
  });

  it('imports an invoice once, then confirms and cancels its dispatches', async () => {
    const t = fakeHost();
    const { lot } = await stocked(t, 5);
    const draft = id(seed(t.host, 'invoices', { doc_type: 'invoice', status: 'draft' }));
    await refusal(t.host.action('importInvoice', { invoice_id: draft }), 'invoice_not_issued');
    const inv = id(seed(t.host, 'invoices', { number: 'F-1', doc_type: 'invoice', status: 'sent', client_id: uid('cust-1'), client_name: 'Shop' }));
    seed(t.host, 'invoice_lines', { invoice_id: inv, description: 'Pâine', quantity: '2', metadata: { lot_id: lot } });
    seed(t.host, 'invoice_lines', { invoice_id: inv, description: 'Fără lot', quantity: '1', metadata: {} });
    expect(((await t.host.action('importInvoice', { invoice_id: inv })) as Row).created).toBe(1);
    expect(((await t.host.action('importInvoice', { invoice_id: inv })) as Row).created).toBe(0);

    const dispatch = id(t.rows('trace_dispatches')[0]);
    await t.host.action('confirmDispatch', { id: dispatch, quantity_dispatched: 2 });
    expect(t.rows('trace_lots')[0]!.quantity_remaining).toBe(3);
    expect(t.rows('trace_movements').at(-1)).toMatchObject({ type: 'dispatch', quantity: -2, reference_number: 'F-1', customer_id: uid('cust-1') });
    await refusal(t.host.action('cancelDispatch', { id: dispatch }), 'dispatch_not_pending');
  });
});

describe('an invoice whose lines name products', () => {
  it('proposes the lot that expires first and holds enough, once per lot, or waits for a person', async () => {
    const t = fakeHost();
    const item = await product(t, 'FLOUR');
    const lot = async (quantity_initial: number, best_before_date: string) => {
      const l = id(await t.host.action('receiveLot', { product_id: item, quantity_initial, unit: 'kg', best_before_date }));
      await t.host.action('releaseLot', { id: l });
      return l;
    };
    await lot(50, '2020-01-01');
    const late = await lot(50, '2999-12-01');
    const soon = await lot(5, '2999-06-01');
    const inv = id(seed(t.host, 'invoices', { number: 'F-2', doc_type: 'invoice', status: 'sent', client_name: 'Shop' }));
    let n = 0;
    const line = (d: Row) => seed(t.host, 'invoice_lines', { sort_order: n++, invoice_id: inv, description: 'Făină', unit: 'kg', metadata: {}, ...d });
    line({ product_id: item, quantity: '4' });
    line({ product_id: item, quantity: '4' });
    line({ product_id: item, quantity: '400' });
    line({ product_id: item, quantity: '1', unit: 'sac' });
    line({ product_id: uid('not-traced'), quantity: '1' });
    expect(((await t.host.action('importInvoice', { invoice_id: inv })) as Row).created).toBe(4);
    expect(t.rows('trace_dispatches').map((d) => [d.lot_id, d.unit])).toEqual([[soon, 'kg'], [late, 'kg'], [null, 'kg'], [null, 'sac']]);
    expect(((await t.host.action('importInvoice', { invoice_id: inv })) as Row).created).toBe(0);
    await refusal(t.host.action('confirmDispatch', { id: id(t.rows('trace_dispatches')[2]), quantity_dispatched: 1 }), 'no_lot');
  });
});

describe('the shared records', () => {
  it('a lot shows its product, what traceability adds to it, and its supplier; goods go to a partner', async () => {
    const t = fakeHost();
    const p = await product(t, 'SOY', { name: 'Soia', allergens: ['soia'], storage_conditions: 'uscat' });
    const supplier_id = id(seed(t.host, 'partners', { name: 'Moara SRL', tax_id: '14399840' }));
    const lot = id(await t.host.action('receiveLot', { product_id: p, supplier_id, quantity_initial: 5, unit: 'kg' }));
    await t.host.action('releaseLot', { id: lot });
    expect(await t.host.action('scanLot', { lot_id: lot })).toMatchObject({ item_name: 'Soia', allergens: ['soia'], storage_conditions: 'uscat', supplier_name: 'Moara SRL' });
    expect(await t.host.action('traceUpstream', { lot_id: lot })).toMatchObject({ item_name: 'Soia', allergens: ['soia'], supplier_name: 'Moara SRL' });
    const { rows } = await t.report({ kind: 'ansvsa', from: today(), to: today() });
    expect(rows[0]).toMatchObject({ 'Cod produs': 'SOY', 'Denumire produs': 'Soia', Tip: 'raw', 'CUI furnizor': '14399840' });

    const customer_id = id(seed(t.host, 'partners', { name: 'Brutăria' }));
    expect(await t.host.action('directDispatch', { lot_id: lot, quantity_dispatched: 1, customer_id })).toMatchObject({ customer_id, customer_name: 'Brutăria' });
    await refusal(t.host.action('directDispatch', { lot_id: lot, quantity_dispatched: 1 }), 'customer_required');
  });
});

describe('labels and reports', () => {
  it('prints a PDF label for a lot', async () => {
    const t = fakeHost();
    const { lot } = await stocked(t, 1);
    expect(await t.host.action('labels', { lot_ids: [lot] })).toEqual({ file: t.stored[0]!.id });
    expect(t.stored[0]!.contentType).toBe('application/pdf');
    expect(Buffer.from(t.stored[0]!.bytes).subarray(0, 5).toString()).toBe('%PDF-');
    await refusal(t.host.action('labels', { lot_ids: [uid('nope')] }), 'lot_not_found');
  });

  it('the ANSVSA register needs a range and keeps the lots received in it', async () => {
    const t = fakeHost();
    await stocked(t, 1);
    await refusal(t.host.action('report', { kind: 'ansvsa' }), 'range_required');
    const day = String(t.rows('trace_lots')[0]!.reception_date);
    expect(await t.host.action('report', { kind: 'ansvsa', from: day, to: day })).toEqual({ file: t.stored[0]!.id });
    expect(t.stored[0]!.contentType).toBe('text/csv');
    const [head, line] = new TextDecoder().decode(t.stored[0]!.bytes).split('\n');
    expect(head).toStartWith('"Număr lot intern","Cod produs"');
    expect(line).toContain('"FLOUR"');
    expect(head!.replace('\uFEFF', '')).toBe(REPORT_COLUMNS.ansvsa!.map((c) => `"${c}"`).join(','));
  });

  it('a report with no rows still names its columns', async () => {
    for (const kind of Object.keys(REPORT_COLUMNS)) {
      const t = fakeHost();
      await t.host.action('report', { kind, from: '2000-01-01', to: '2000-01-02' });
      const lines = new TextDecoder().decode(t.stored[0]!.bytes).replace('\uFEFF', '').trim().split('\n');
      expect(lines).toEqual([REPORT_COLUMNS[kind]!.map((c) => `"${c}"`).join(',')]);
    }
  });

  it('the HACCP report reads as text, and receptions leave out what production made', async () => {
    const t = fakeHost();
    const { item, lot } = await stocked(t, 5);
    const order = id((await t.host.action('createProductionOrder', { output_product_id: item, planned_quantity: 1, unit: 'kg' })) as Row);
    await t.host.action('startProduction', { id: order });
    await t.host.action('consumeLot', { production_order_id: order, lot_id: lot, quantity_used: 1 });
    const checks = [
      { ccp: 'Temperatură', value: 90, unit: 'C', limit_min: 80, ok: true },
      { ccp: 'pH', value: 9, unit: 'pH', limit_min: 4, limit_max: 7, ok: false },
    ];
    await t.host.action('completeProduction', { id: order, actual_quantity: 1, haccp_checks: checks });
    const range = { from: '2000-01-01', to: '2999-12-31' };
    const haccp = await t.report({ kind: 'haccp', ...range });
    expect(haccp.rows[0]!['Verificări CCP']).toBe('pH: 9 pH (min 4, max 7) neconform; Temperatură: 90 C (min 80) conform');
    const received = t.rows('trace_movements').filter((m) => m.type === 'reception');
    expect(received).toHaveLength(2);
    expect((await t.report({ kind: 'receptions', ...range })).rows).toHaveLength(1);
  });

  it("a report's times and range are the tenant's, not UTC's", async () => {
    const t = fakeHost({ timezone: 'Europe/Bucharest' });
    await stocked(t, 5);
    // 00:30 on 1 December in Bucharest.
    for (const m of t.rows('trace_movements')) m.created_at = '2026-11-30T22:30:00.000Z';
    const { rows } = await t.report({ kind: 'receptions', from: '2026-12-01', to: '2026-12-31' });
    expect(rows.map((r) => r['Data/Ora'])).toEqual(['2026-12-01 00:30']);
    expect((await t.report({ kind: 'receptions', from: '2026-11-01', to: '2026-11-30' })).rows).toEqual([]);
  });

  it("every report's rows carry exactly its declared columns, in order", async () => {
    const t = fakeHost();
    const { item, lot } = await stocked(t, 5);
    const order = id((await t.host.action('createProductionOrder', { output_product_id: item, planned_quantity: 1, unit: 'kg' })) as Row);
    await t.host.action('startProduction', { id: order });
    await t.host.action('consumeLot', { production_order_id: order, lot_id: lot, quantity_used: 1 });
    await t.host.action('completeProduction', { id: order, actual_quantity: 1 });
    for (const kind of Object.keys(REPORT_COLUMNS)) {
      const { rows } = await t.report({ kind, from: '2000-01-01', to: '2999-12-31' });
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) expect(Object.keys(row)).toEqual([...REPORT_COLUMNS[kind]!]);
    }
  });
});
