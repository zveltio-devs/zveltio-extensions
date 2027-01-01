// The inventory actions over the SDK's test host, which answers as the data API does.
import { describe, expect, it } from 'bun:test';
import { testHost, type TestHostOptions } from '@zveltio/sdk/testing';
import { reading, seed, uid } from '../../../testing/seed';
import { ActionRefusal } from '@zveltio/sdk/extension';
import { readActionResult } from '@zveltio/sdk/view';
import { inventoryActions as a } from './actions';

type Row = Record<string, unknown>;

const W1 = uid('w1');
const W2 = uid('w2');
const S = uid('s');

type Host = ReturnType<typeof fakeHost>['host'];

function fakeHost(beforeWrite?: TestHostOptions['beforeWrite']) {
  const host = testHost({ dir: new URL('..', import.meta.url), actions: a, beforeWrite });
  return { host: reading(host), rows: host.rows };
}

const refusal = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ActionRefusal);
  expect((err as { code: string }).code).toBe(code);
};

/** A product and what inventory keeps about it. */
const stocked = async (host: Host, sku: string, item: Row = {}) => {
  const id = String(seed(host, 'products', { sku }).id);
  seed(host, 'stock_items', { product_id: id, ...item });
  return id;
};

const level = (rows: (c: string) => Row[], p: string, w: string) =>
  Number(rows('stock_levels').find((l) => l.product_id === p && l.warehouse_id === w)?.quantity ?? 0);

describe('moveStock', () => {
  it('takes stock in, out and across, and never below zero', async () => {
    const { host, rows } = fakeHost();
    const p = await stocked(host, 'A', { cost_price: '4' });
    await host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'in', quantity: 2.5 });
    await host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'transfer', quantity: 1, destination_warehouse_id: W2 });
    expect([level(rows, p, W1), level(rows, p, W2)]).toEqual([1.5, 1]);
    await refusal(host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'out', quantity: 2 }), 'insufficient_stock');
    await refusal(host.action('moveStock', { product_id: p, warehouse_id: W2, type: 'out', quantity: 1, destination_warehouse_id: W1 }), 'destination');
    await refusal(host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'transfer', quantity: 1, destination_warehouse_id: W1 }), 'same_warehouse');
    expect(rows('stock_movements').map((m) => m.type)).toEqual(['in', 'transfer']);
  });

  it('averages cost over what is held, from the cost price when never costed', async () => {
    const { host, rows } = fakeHost();
    const p = await stocked(host, 'A', { cost_price: '4' });
    await host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'adjustment', quantity: 1 });
    // 1 held at the cost price 4, 0.5 in at 10: (4 + 5) / 1.5 = 6.
    const m = await host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'in', quantity: 0.5, unit_cost: 10 });
    expect(Number((m as Row).avg_cost_after)).toBe(6);
    expect(Number(rows('stock_items')[0].avg_cost)).toBe(6);
  });

  it('keeps an average of zero as a cost, not as never costed', async () => {
    const { host } = fakeHost();
    const p = await stocked(host, 'F', { cost_price: '4' });
    await host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'in', quantity: 1, unit_cost: 0 });
    const m = await host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'in', quantity: 1, unit_cost: 2 });
    expect(Number((m as Row).avg_cost_after)).toBe(1);
  });

  it('keeps cost apart from the product, from its first movement on; a service has no stock', async () => {
    const { host, rows } = fakeHost();
    const p = String(seed(host, 'products', { sku: 'N' }).id);
    await host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'in', quantity: 2, unit_cost: 7 });
    expect(rows('stock_items').map((i) => [i.product_id, Number(i.avg_cost)])).toEqual([[p, 7]]);
    expect(rows('products')[0]).not.toHaveProperty('avg_cost');
    const s = String(seed(host, 'products', { name: 'Fitting', kind: 'service' }).id);
    await refusal(host.action('moveStock', { product_id: s, warehouse_id: W1, type: 'in', quantity: 1 }), 'not_stocked');
    const po = (await host.action('createPurchaseOrder', { supplier_id: S, warehouse_id: W1, lines: [{ product_id: s, quantity_ordered: 1, unit_cost: 5 }] })) as Row;
    expect(await host.action('receivePurchaseOrder', { id: po.id })).toMatchObject({ status: 'received' });
    expect(rows('stock_levels')).toHaveLength(1);
  });

  it('reads a level again when another request changed it', async () => {
    let raced = true;
    const { host, rows } = fakeHost(({ op, collection, rows }) => {
      if (op !== 'update' || collection !== 'stock_levels' || raced) return;
      raced = true;
      rows('stock_levels')[0].quantity = 1; // a concurrent sale of 2 committed first
    });
    const p = seed(host, 'products', { sku: 'A' }).id;
    await host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'in', quantity: 3 });
    raced = false;
    await refusal(host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'out', quantity: 2 }), 'insufficient_stock');
    expect(rows('stock_movements')).toHaveLength(1);
  });
});

/** A product a line names by id; no action here reads it. */
const P = '00000000-0000-4000-9000-000000000001';

describe('purchase orders', () => {
  it('a line names its product by SKU; an order is received line by line, then whole', async () => {
    const { host, rows } = fakeHost();
    const p1 = String(seed(host, 'products', { name: 'A', sku: 'A-1' }).id);
    const p2 = String(seed(host, 'products', { name: 'B', sku: 'B-1' }).id);
    const line = (product_id: string) => ({ product_id, quantity_ordered: 10, unit_cost: 1 });
    await refusal(host.action('createPurchaseOrder', { supplier_id: S, lines: [line('A-1'), line('nope')] }), 'product_not_found');
    expect(rows('purchase_orders')).toHaveLength(0);
    const po = (await host.action('createPurchaseOrder', { supplier_id: S, warehouse_id: W1, lines: [line('A-1 '), line(p2)] })) as Row;
    expect(rows('purchase_order_lines').map((l) => l.product_id)).toEqual([p1, p2]);
    const line_id = String(rows('purchase_order_lines')[0].id);
    expect(await host.action('receiveLine', { line_id, quantity_received: 4, batch_number: 'L1' })).toMatchObject({ id: po.id, status: 'partial' });
    expect(await host.action('receivePurchaseOrder', { id: po.id })).toMatchObject({ status: 'received' });
    expect(rows('stock_levels').map((l) => [l.product_id, Number(l.quantity)])).toEqual([[p1, 10], [p2, 10]]);
    expect(rows('stock_movements').map((m) => m.quantity)).toEqual([4, 6, 10]);
    await refusal(host.action('receivePurchaseOrder', { id: po.id }), 'not_receivable');
  });

  it('numbers, totals and receives an order in parts', async () => {
    const { host, rows } = fakeHost();
    const p = seed(host, 'products', { sku: 'A' }).id as string;
    const po = (await host.action('createPurchaseOrder', { supplier_id: S, warehouse_id: W1, lines: [{ product_id: p, quantity_ordered: 10, unit_cost: 2, tax_rate: 19 }] })) as Row;
    expect([po.number, Number(po.subtotal), Number(po.tax_amount), Number(po.total)]).toEqual(['PO-00001', 20, 3.8, 23.8]);
    const second = (await host.action('createPurchaseOrder', { supplier_id: S, lines: [{ product_id: p, quantity_ordered: 1, unit_cost: 1 }] })) as Row;
    expect(second.number).toBe('PO-00002');

    const line = rows('purchase_order_lines')[0].id as string;
    // 9 of 10 is partial: compared as numbers, not as the strings "9" >= "10".
    let res = (await host.action('receivePurchaseOrder', { id: po.id, lines: [{ line_id: line, quantity_received: 9, batch_number: 'B1' }] })) as Row;
    expect(res.status).toBe('partial');
    res = (await host.action('receivePurchaseOrder', { id: po.id, lines: [{ line_id: line, quantity_received: 1, batch_number: 'B1' }] })) as Row;
    expect(res.status).toBe('received');
    expect(level(rows, p, W1)).toBe(10);
    expect(rows('product_batches').map((b) => Number(b.quantity))).toEqual([10]);
    expect(rows('stock_movements').every((m) => m.reference === 'PO-00001' && m.po_line_id === line)).toBe(true);
    await refusal(host.action('receivePurchaseOrder', { id: po.id, lines: [{ line_id: line, quantity_received: 1 }] }), 'not_receivable');
  });

  it('numbers from a series that counts on from 2.0.0 orders; sends and cancels', async () => {
    const { host, rows } = fakeHost();
    seed(host, 'purchase_orders', { number: 'PO-00007', status: 'received' });
    const po = (await host.action('createPurchaseOrder', { supplier_id: S, lines: [{ product_id: P, quantity_ordered: 1, unit_cost: 1 }] })) as Row;
    expect(po.number).toBe('PO-00008');
    expect(rows('purchase_order_series').map((s) => s.next_number)).toEqual([9]);
    expect(((await host.action('createPurchaseOrder', { supplier_id: S, lines: [{ product_id: P, quantity_ordered: 1, unit_cost: 1 }] })) as Row).number).toBe('PO-00009');

    expect(await host.action('sendPurchaseOrder', { id: po.id })).toMatchObject({ status: 'sent' });
    await refusal(host.action('sendPurchaseOrder', { id: po.id }), 'not_draft');
    expect(await host.action('cancelPurchaseOrder', { id: po.id })).toMatchObject({ status: 'cancelled' });
    await refusal(host.action('cancelPurchaseOrder', { id: po.id }), 'not_cancellable');
  });

  it('a first order that loses the series insert is refused, not read on an aborted transaction', async () => {
    // Another request creates the series between this one's read and its insert, then claims 1.
    const { host, rows } = fakeHost(({ op, collection, rows }) => {
      if (op === 'insert' && collection === 'purchase_order_series' && rows(collection).length === 0)
        seed({ rows }, collection, { singleton: 'po', next_number: 2 });
    });
    await refusal(host.action('createPurchaseOrder', { supplier_id: S, lines: [{ product_id: P, quantity_ordered: 1, unit_cost: 1 }] }), 'series_busy');
    expect(rows('purchase_orders')).toHaveLength(0);
  });

  it('refuses a line of another order and an order with no warehouse', async () => {
    const { host, rows } = fakeHost();
    const one = (await host.action('createPurchaseOrder', { supplier_id: S, warehouse_id: W1, lines: [{ product_id: P, quantity_ordered: 1, unit_cost: 1 }] })) as Row;
    const two = (await host.action('createPurchaseOrder', { supplier_id: S, lines: [{ product_id: P, quantity_ordered: 1, unit_cost: 1 }] })) as Row;
    const otherLine = rows('purchase_order_lines')[1].id as string;
    await refusal(host.action('receivePurchaseOrder', { id: one.id, lines: [{ line_id: otherLine, quantity_received: 1 }] }), 'line_not_found');
    await refusal(host.action('receivePurchaseOrder', { id: two.id, lines: [{ line_id: otherLine, quantity_received: 1 }] }), 'no_warehouse');
  });
});

describe('what a movement cost', () => {
  it('goods leave at their average cost and come back at the cost they left at', async () => {
    const { host, rows } = fakeHost();
    const w = String(seed(host, 'warehouses', { name: 'W', for_shop: true, is_active: true }).id);
    const p = await stocked(host, 'A');
    const move = (type: string, quantity: number, more: Row = {}) => host.action('moveStock', { product_id: p, warehouse_id: w, type, quantity, ...more }) as Promise<Row>;
    await move('in', 4, { unit_cost: 10 });
    // What a person writes on goods out is not what they cost.
    expect((await move('out', 1, { unit_cost: 99 })).unit_cost).toBe(10);
    await host.action('takeOut', { reference: 'shop:1', lines: [{ product_id: p, quantity: 1 }] });
    await move('in', 2, { unit_cost: 20 });
    expect(rows('stock_items')[0].avg_cost).toBe(15);
    await host.action('putBack', { reference: 'shop:1' });
    expect(rows('stock_movements').at(-1)).toMatchObject({ type: 'return', unit_cost: 10, avg_cost_after: 14 });
    expect(await host.action('putBack', { reference: 'shop:1' })).toEqual({ moved: 0 });
    expect(await move('return', 1)).toMatchObject({ type: 'return', unit_cost: 14 });
  });

  it('is empty while nobody said what the product costs', async () => {
    const { host } = fakeHost();
    const p = await stocked(host, 'A');
    await host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'in', quantity: 2 });
    expect(((await host.action('moveStock', { product_id: p, warehouse_id: W1, type: 'out', quantity: 1 })) as Row).unit_cost).toBeNull();
  });

  it('an order in another currency is received at the rate of its day', async () => {
    const { host, rows } = fakeHost();
    const p = await stocked(host, 'A');
    const po = (await host.action('createPurchaseOrder', { supplier_id: S, warehouse_id: W1, currency: 'EUR', lines: [{ product_id: p, quantity_ordered: 2, unit_cost: 3 }] })) as Row;
    await refusal(host.action('receivePurchaseOrder', { id: po.id }), 'exchange_rate');
    await host.action('receivePurchaseOrder', { id: po.id, exchange_rate: 5.1 });
    expect(rows('stock_items')[0].avg_cost).toBe(15.3);
    expect(rows('stock_movements')[0].unit_cost).toBe(15.3);
  });
});

describe('reports', () => {
  it('low stock, valuation and expiring batches', async () => {
    const { host, rows } = fakeHost();
    const low = await stocked(host, 'L', { reorder_point: '5', cost_price: '2' });
    const ok = await stocked(host, 'K', { reorder_point: '1', cost_price: '3' });
    await host.action('moveStock', { product_id: low, warehouse_id: W1, type: 'in', quantity: 2 });
    await host.action('moveStock', { product_id: ok, warehouse_id: W1, type: 'in', quantity: 4 });
    expect(((await host.action('lowStock', {})) as Row[]).map((r) => r.sku)).toEqual(['L']);
    const v = (await host.action('valuation', {})) as { rows: Row[]; totals: Row };
    expect([v.rows.map((r) => r.sku), v.totals.inventory_value]).toEqual([['K', 'L'], 16]);

    expect(await host.action('stockValue', {})).toBe(16);
    expect(await host.action('stockValue', { product_id: low })).toBe(4);
    const shown = (await host.action('showLowStock', {})) as { view: { filter: Row[] } };
    expect(shown.view.filter[0].value).toEqual([String(rows('stock_items').find((i) => i.product_id === low)!.id)]);
    expect(readActionResult(shown).kind).toBe('view');

    const today = new Date().toISOString().slice(0, 10);
    const soon = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
    const late = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
    const past = new Date(Date.now() - 5 * 864e5).toISOString().slice(0, 10);
    for (const [n, d, q] of [['soon', soon, 1], ['late', late, 1], ['past', past, 1], ['empty', today, 0]] as const) {
      seed(host, 'product_batches', { batch_number: n, expiry_date: d, quantity: q });
    }
    expect(((await host.action('expiringBatches', {})) as Row[]).map((b) => b.batch_number)).toEqual(['soon']);
    expect(readActionResult(await host.action('showExpiring', { days: 5 }))).toMatchObject({ kind: 'view', view: { filter: [{ value: soon }, { value: 0 }] } });
  });
});

describe('takeIn', () => {
  it('brings goods into the named warehouse, or the only one, and not what an order received', async () => {
    const { host, rows } = fakeHost();
    const id = async (c: string, d: Row) => String(seed(host, c, d).id);
    const p = await id('products', { name: 'Cablu' });
    const s = await id('products', { name: 'Montaj', kind: 'service' });
    const lines = [{ product_id: p, quantity: 10, unit_cost: 2.5 }, { product_id: s, quantity: 1, unit_cost: 50 }];
    const taken = (o: Row) => host.action('takeIn', { reference: 'F-1', lines, ...o });
    await expect(taken({})).rejects.toMatchObject({ code: 'no_warehouse' });
    await id('warehouses', { name: 'Central', is_active: true });
    expect(await taken({})).toEqual({ moved: 1, warehouse: 'Central' });
    await id('warehouses', { name: 'Nord', is_active: true });
    await expect(taken({})).rejects.toMatchObject({ code: 'which_warehouse' });
    expect(await taken({ warehouse: ' nord' })).toEqual({ moved: 1, warehouse: 'Nord' });
    expect(rows('stock_levels')).toHaveLength(2);
    await id('purchase_orders', { number: 'PO-00001', status: 'partial' });
    await expect(taken({ warehouse: 'Nord', order: 'PO-00001' })).rejects.toMatchObject({ code: 'already_received' });
  });
});
