// The pos actions on `testHost`. The engine's own data API and its checks are
// tested in the engine; this proves what the actions ask of it.
import { describe, expect, it } from 'bun:test';
import { testHost, type TestHost, type TestHostOptions } from '@zveltio/sdk/testing';
import { reading, seed, through, uid } from '../../../testing/seed';
import { ActionRefusal, type HostCollections } from '@zveltio/sdk/extension';
import { posActions as a } from './actions';

type Row = Record<string, unknown>;

const warehouse_id = uid('w1');
const COFFEE = { id: uid('p1'), sku: 'CAF', barcode: '594', name: 'Coffee', sale_price: 10, tax_rate: 10, currency: 'RON', is_active: true };
const line = { product: 'CAF', quantity: 2 };

function fakeHost(pdf?: TestHostOptions['pdf']) {
  // Inventory's own action, replaced by a record of what it was asked.
  const runs: Row[] = [];
  const moveStock = async (input: unknown) => {
    if ((input as Row).quantity === 99) throw new ActionRefusal(409, 'insufficient_stock', 'Only 0 in stock.');
    runs.push(input as Row);
    return {};
  };
  const sizes: unknown[] = [];
  const printReceipt: typeof a.printReceipt = (input, h) =>
    a.printReceipt(input, { ...h, pdf: { render: (html, o) => (sizes.push(o?.pageSize), h.pdf.render(html, o)) } });
  let change: (c: HostCollections) => Partial<HostCollections> = () => ({});
  const host = testHost({
    dir: new URL('..', import.meta.url),
    actions: through({ ...a, printReceipt }, (c) => change(c)),
    with: [{ dir: new URL('../../inventory', import.meta.url), actions: { moveStock } }],
    rows: { products: [COFFEE, { id: uid('p2'), sku: 'OLD', name: 'Old', sale_price: 1, tax_rate: 0, is_active: false }] },
    pdf,
  });
  return { host: reading(host), rows: host.rows, runs, sizes, see: (f: typeof change) => void (change = f) };
}

const refusal = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ActionRefusal);
  expect((err as { code: string }).code).toBe(code);
};

/** A partner, with the points it already holds at the till if any. */
async function customer(host: Pick<TestHost, 'rows'>, points?: number): Promise<Row> {
  const p = seed(host, 'partners', { name: 'Ana' });
  if (points !== undefined) seed(host, 'pos_loyalty', { customer_id: p.id, loyalty_points: points });
  return p;
}

describe('checkout', () => {
  it('numbers the sale, totals its lines, moves stock and credits the customer', async () => {
    const { host, rows, runs } = fakeHost();
    const s = (await host.action('openSession', { warehouse_id })) as Row;
    const cust = await customer(host, 100);
    const o1 = (await host.action('checkout', { session_id: s.id, customer_id: cust.id, redeem_points: 50, lines: [line] })) as Row;
    const o2 = (await host.action('checkout', { session_id: s.id, lines: [{ product_name: 'Bag', quantity: 1, unit_price: 1, tax_rate: 21 }] })) as Row;
    expect([o1.number, o2.number]).toEqual(['POS-000001', 'POS-000002']);
    expect([o1.subtotal, o1.tax_amount, o1.loyalty_discount, o1.total, o1.loyalty_points_earned]).toEqual([20, 2, 0.5, 21.5, 21]);
    expect(rows('pos_order_lines').map((l) => l.total)).toEqual([22, 1.21]);
    // Only a line naming a product moves stock, out of the session's warehouse.
    expect(runs).toEqual([
      expect.objectContaining({ product_id: uid('p1'), warehouse_id, type: 'out', quantity: 2, reference: 'pos:POS-000001' }),
    ]);
    const c = rows('pos_loyalty')[0];
    expect([c.loyalty_points, c.total_spent, c.visit_count]).toEqual([71, 21.5, 1]);
    expect(rows('pos_loyalty_log').map((l) => l.delta)).toEqual([-29]);
  });

  it('refuses a closed session, a stock shortfall and points the customer lacks', async () => {
    const { host } = fakeHost();
    const s = (await host.action('openSession', { warehouse_id })) as Row;
    await refusal(host.action('checkout', { session_id: s.id, lines: [{ ...line, quantity: 99 }] }), 'insufficient_stock');
    const cust = await customer(host);
    // Redeeming more than held is capped at what the sale is worth, then refused against the balance.
    await refusal(host.action('checkout', { session_id: s.id, customer_id: cust.id, redeem_points: 500, lines: [line] }), 'insufficient_points');
    // Points the sale itself earns do not pay for it.
    await refusal(host.action('checkout', { session_id: s.id, customer_id: cust.id, redeem_points: 20, lines: [line] }), 'insufficient_points');
    await refusal(host.action('checkout', { session_id: s.id, redeem_points: 1, lines: [line] }), 'no_customer');
    const sold = (await host.action('checkout', { session_id: s.id, lines: [line] })) as Row;
    await host.action('closeSession', { id: s.id, closing_float: 0 });
    await refusal(host.action('checkout', { session_id: s.id, lines: [line] }), 'session_closed');
    await refusal(host.action('recordCashMovement', { session_id: s.id, type: 'drop', amount: 1 }), 'session_closed');
    // A closed session's Z-report is final.
    await refusal(host.action('refundOrder', { id: sold.id }), 'session_closed');
  });

  it('starts a customer’s loyalty with their first sale; a service moves no stock', async () => {
    const { host, rows, runs } = fakeHost();
    rows('products').push({ id: uid('p3'), sku: 'FIT', name: 'Fitting', kind: 'service', sale_price: 50, tax_rate: 0, currency: 'RON', is_active: true });
    await host.action('openSession', { warehouse_id });
    const cust = await customer(host);
    for (let i = 0; i < 2; i++) await host.action('checkout', { customer_id: cust.id, lines: [{ product: 'FIT', quantity: 1 }] });
    expect(rows('pos_loyalty').map((l) => [l.customer_id, l.loyalty_points, l.visit_count])).toEqual([[cust.id, 100, 2]]);
    expect(rows('pos_orders')[0].customer_name).toBe('Ana');
    expect(runs).toEqual([]);
  });

  it('sells without moving stock when the till has no warehouse', async () => {
    const { host, runs } = fakeHost();
    const s = (await host.action('openSession', {})) as Row;
    await host.action('checkout', { session_id: s.id, lines: [line] });
    expect(runs).toEqual([]);
  });
});

describe('refundOrder', () => {
  it('takes back the loyalty the sale moved, once', async () => {
    const { host, rows } = fakeHost();
    const s = (await host.action('openSession', {})) as Row;
    const cust = await customer(host, 100);
    const o = (await host.action('checkout', { session_id: s.id, customer_id: cust.id, redeem_points: 50, lines: [line] })) as Row;
    await host.action('refundOrder', { id: o.id });
    const c = rows('pos_loyalty')[0];
    expect([c.loyalty_points, c.total_spent]).toEqual([100, 0]);
    expect(rows('pos_orders')[0].status).toBe('refunded');
    await refusal(host.action('refundOrder', { id: o.id }), 'not_paid');
  });
});

describe('printReceipt', () => {
  it('names the firm, and prints without it where it cannot be read', async () => {
    const printed: string[] = [];
    const { host, rows, sizes, see } = fakeHost((html) => (printed.push(html), new Uint8Array(1)));
    const print = (id: unknown) => host.action('printReceipt', { id }, { files: { write: { name: 'bon.pdf', maxBytes: 1000 } } });
    rows('company_profile').push({ id: 'c1', name: 'Firma SRL' });
    await host.action('openSession', {});
    const o = (await host.action('checkout', { lines: [line] })) as Row;
    rows('pos_orders')[0].created_at = '2026-12-29T10:00:00Z';
    expect(await print(o.id)).toEqual({ file: host.stored[0]!.id });
    for (const status of [403, 404, 500]) {
      see((c) => ({ list: (name, q) => (name === 'company_profile' ? Promise.reject(Object.assign(new Error('no'), { status })) : c.list(name, q)) as never }));
      if (status === 500) await expect(print(o.id)).rejects.toThrow('no');
      else await print(o.id);
    }
    expect(sizes).toEqual(['80mm', '80mm', '80mm']);
    expect(printed.map((x) => x.includes('Firma SRL'))).toEqual([true, false, false]);
  });
});

describe('closeSession', () => {
  it('takes a product by barcode or SKU, and refuses a line that says too little', async () => {
    const { host, rows } = fakeHost();
    await refusal(host.action('checkout', { lines: [line] }), 'no_open_session');
    await host.action('openSession', { name: 'Till 1' });
    // The only open till sells, unnamed; the line's own price wins over the product's.
    await host.action('checkout', { lines: [{ product: '594', quantity: 1 }, { product: 'CAF', quantity: 1, unit_price: 8 }] });
    expect(rows('pos_order_lines').map((l) => [l.product_id, l.sku, l.product_name, l.unit_price, l.tax_rate])).toEqual([
      [uid('p1'), 'CAF', 'Coffee', 10, 10],
      [uid('p1'), 'CAF', 'Coffee', 8, 10],
    ]);
    await refusal(host.action('checkout', { lines: [{ product: 'NOPE', quantity: 1 }] }), 'product_not_found');
    await refusal(host.action('checkout', { lines: [{ product: 'OLD', quantity: 1 }] }), 'product_not_found');
    await refusal(host.action('checkout', { lines: [{ product_name: 'Bag', quantity: 1 }] }), 'line_empty');
    await refusal(host.action('checkout', { lines: [{ product_name: 'Bag', quantity: 1, unit_price: 1 }] }), 'tax_rate_missing');
    await host.action('openSession', {});
    await refusal(host.action('checkout', { lines: [line] }), 'which_session');
  });

  it('takes no price in another currency from a product', async () => {
    const { host, rows } = fakeHost();
    await host.action('openSession', {});
    rows('products').push({ ...COFFEE, id: uid('p3'), sku: 'CAM', barcode: null, name: 'Camera', sale_price: 100, currency: 'EUR' });
    await refusal(host.action('checkout', { lines: [{ product: 'CAM', quantity: 1 }] }), 'product_currency');
    expect(rows('pos_orders')).toHaveLength(0);
    // Priced on the line, in the till's own currency.
    await host.action('checkout', { lines: [{ product: 'CAM', quantity: 1, unit_price: 500 }] });
    expect(rows('pos_order_lines')[0]).toMatchObject({ product_id: uid('p3'), unit_price: 500 });
  });

  it('closes once and writes a Z-report counting refunds and cash movements', async () => {
    const { host, rows } = fakeHost();
    const s = (await host.action('openSession', { opening_float: 100 })) as Row;
    await host.action('checkout', { session_id: s.id, lines: [{ product_name: 'A', quantity: 1, unit_price: 100, tax_rate: 0 }] });
    const card = (await host.action('checkout', { session_id: s.id, payment_method: 'card', lines: [{ product_name: 'B', quantity: 1, unit_price: 40, tax_rate: 0 }] })) as Row;
    const back = (await host.action('checkout', { session_id: s.id, lines: [{ product_name: 'C', quantity: 1, unit_price: 5, tax_rate: 0 }] })) as Row;
    await host.action('refundOrder', { id: back.id });
    await host.action('recordCashMovement', { session_id: s.id, type: 'drop', amount: 30 });
    await host.action('recordCashMovement', { session_id: s.id, type: 'float_in', amount: 10 });
    const { session, report } = (await host.action('closeSession', { id: s.id, closing_float: 180 })) as { session: Row; report: Row };
    expect([session.status, session.expected_float]).toEqual(['closed', 180]);
    expect(report).toMatchObject({ total_sales: 145, total_refunds: 5, net_sales: 140, cash_sales: 100, card_sales: 40, cash_movements: -20, order_count: 2 });
    expect(card.status).toBe('paid');
    await refusal(host.action('closeSession', { id: s.id, closing_float: 0 }), 'session_closed');
    expect(rows('pos_z_reports')).toHaveLength(1);
  });
});
