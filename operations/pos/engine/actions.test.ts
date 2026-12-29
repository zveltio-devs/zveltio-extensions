// The pos actions over an in-memory data API that answers like the
// engine's: decimals may come back as strings, a `date` as an ISO timestamp, a
// filter applies one operator per field, and `expect` guards an update. The
// engine's own data API and its checks are tested in the engine; this proves
// what the actions ask of it.
import { describe, expect, it } from 'bun:test';
import { ActionRefusal } from '@zveltio/sdk/extension';
import { posActions as a } from './actions';

type Row = Record<string, unknown>;

const DEFAULTS: Record<string, Row> = {
  pos_sessions: { status: 'open', opening_float: 0 },
  pos_orders: { status: 'paid' },
  pos_loyalty: { loyalty_points: 0, total_spent: 0, visit_count: 0 },
  pos_order_series: { next_number: 1 },
};

// Decimals as the driver sends NUMERIC: strings.
const out = (r: Row) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? String(v) : v]));

function fakeHost() {
  const tables: Record<string, Row[]> = { products: [{ ...COFFEE }, { id: 'p2', sku: 'OLD', name: 'Old', sale_price: 1, tax_rate: 0, is_active: false }] };
  const runs: { extension: string; action: string; input: Row }[] = [];
  let seq = 0;
  const rows = (c: string) => (tables[c] ??= []);
  const match = (r: Row, filter: Row = {}) => Object.entries(filter).every(([k, v]) => r[k] === v);
  const host = {
    timezone: 'UTC',
    enqueue: async () => '',
    actions: {
      run: async (extension: string, action: string, input: Row) => {
        if (input.quantity === 99) throw new ActionRefusal(409, 'insufficient_stock', 'Only 0 in stock.');
        runs.push({ extension, action, input });
        return {};
      },
    },
    collections: {
      read: async (c: string, id: string) => {
        const r = rows(c).find((x) => x.id === id);
        return r ? out(r) : null;
      },
      list: async (c: string, q: { filter?: Row; limit?: number; page?: number } = {}) => {
        const lim = q.limit ?? 100;
        const from = ((q.page ?? 1) - 1) * lim;
        return { records: rows(c).filter((r) => match(r, q.filter)).slice(from, from + lim).map(out) };
      },
      insert: async (c: string, data: Row) => {
        const row = { id: `id-${++seq}`, ...DEFAULTS[c], ...data };
        rows(c).push(row);
        return out(row);
      },
      update: async (c: string, id: string, data: Row, opts?: { expect?: Record<string, unknown[]> }) => {
        const row = rows(c).find((r) => r.id === id)!;
        for (const [k, vs] of Object.entries(opts?.expect ?? {})) {
          if (!vs.map(String).includes(String(row[k]))) throw new ActionRefusal(409, 'precondition_failed', k);
        }
        return out(Object.assign(row, data));
      },
      delete: async () => {},
    },
  };
  return { host: host as never, rows, runs };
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
async function customer(host: any, points?: number): Promise<Row> {
  const p = await host.collections.insert('partners', { name: 'Ana' });
  if (points !== undefined) await host.collections.insert('pos_loyalty', { customer_id: p.id, loyalty_points: points });
  return p;
}

const COFFEE = { id: 'p1', sku: 'CAF', barcode: '594', name: 'Coffee', sale_price: 10, tax_rate: 10, currency: 'RON', is_active: true };
const line = { product: 'CAF', quantity: 2 };

describe('checkout', () => {
  it('numbers the sale, totals its lines, moves stock and credits the customer', async () => {
    const { host, rows, runs } = fakeHost();
    const s = (await a.openSession({ warehouse_id: 'w1' }, host)) as Row;
    const cust = await customer(host, 100);
    const o1 = (await a.checkout({ session_id: s.id, customer_id: cust.id, redeem_points: 50, lines: [line] }, host)) as Row;
    const o2 = (await a.checkout({ session_id: s.id, lines: [{ product_name: 'Bag', quantity: 1, unit_price: 1, tax_rate: 21 }] }, host)) as Row;
    expect([o1.number, o2.number]).toEqual(['POS-000001', 'POS-000002']);
    expect([o1.subtotal, o1.tax_amount, o1.loyalty_discount, o1.total, o1.loyalty_points_earned]).toEqual(['20', '2', '0.5', '21.5', '21']);
    expect(rows('pos_order_lines').map((l) => l.total)).toEqual([22, 1.21]);
    // Only a line naming a product moves stock, out of the session's warehouse.
    expect(runs).toEqual([
      { extension: 'operations/inventory', action: 'moveStock', input: { product_id: 'p1', warehouse_id: 'w1', type: 'out', quantity: 2, reference: 'pos:POS-000001' } },
    ]);
    const c = rows('pos_loyalty')[0];
    expect([c.loyalty_points, c.total_spent, c.visit_count]).toEqual([71, 21.5, 1]);
    expect(rows('pos_loyalty_log').map((l) => l.delta)).toEqual([-29]);
  });

  it('refuses a closed session, a stock shortfall and points the customer lacks', async () => {
    const { host } = fakeHost();
    const s = (await a.openSession({ warehouse_id: 'w1' }, host)) as Row;
    await refusal(a.checkout({ session_id: s.id, lines: [{ ...line, quantity: 99 }] }, host), 'insufficient_stock');
    const cust = await customer(host);
    // Redeeming more than held is capped at what the sale is worth, then refused against the balance.
    await refusal(a.checkout({ session_id: s.id, customer_id: cust.id, redeem_points: 500, lines: [line] }, host), 'insufficient_points');
    // Points the sale itself earns do not pay for it.
    await refusal(a.checkout({ session_id: s.id, customer_id: cust.id, redeem_points: 20, lines: [line] }, host), 'insufficient_points');
    await refusal(a.checkout({ session_id: s.id, redeem_points: 1, lines: [line] }, host), 'no_customer');
    const sold = (await a.checkout({ session_id: s.id, lines: [line] }, host)) as Row;
    await a.closeSession({ id: s.id, closing_float: 0 }, host);
    await refusal(a.checkout({ session_id: s.id, lines: [line] }, host), 'session_closed');
    await refusal(a.recordCashMovement({ session_id: s.id, type: 'drop', amount: 1 }, host), 'session_closed');
    // A closed session's Z-report is final.
    await refusal(a.refundOrder({ id: sold.id }, host), 'session_closed');
  });

  it('starts a customer’s loyalty with their first sale; a service moves no stock', async () => {
    const { host, rows, runs } = fakeHost();
    rows('products').push({ id: 'p3', sku: 'FIT', name: 'Fitting', kind: 'service', sale_price: 50, tax_rate: 0, currency: 'RON', is_active: true });
    await a.openSession({ warehouse_id: 'w1' }, host);
    const cust = await customer(host);
    for (let i = 0; i < 2; i++) await a.checkout({ customer_id: cust.id, lines: [{ product: 'FIT', quantity: 1 }] }, host);
    expect(rows('pos_loyalty').map((l) => [l.customer_id, l.loyalty_points, l.visit_count])).toEqual([[cust.id, 100, 2]]);
    expect(rows('pos_orders')[0].customer_name).toBe('Ana');
    expect(runs).toEqual([]);
  });

  it('sells without moving stock when the till has no warehouse', async () => {
    const { host, runs } = fakeHost();
    const s = (await a.openSession({}, host)) as Row;
    await a.checkout({ session_id: s.id, lines: [line] }, host);
    expect(runs).toEqual([]);
  });
});

describe('refundOrder', () => {
  it('takes back the loyalty the sale moved, once', async () => {
    const { host, rows } = fakeHost();
    const s = (await a.openSession({}, host)) as Row;
    const cust = await customer(host, 100);
    const o = (await a.checkout({ session_id: s.id, customer_id: cust.id, redeem_points: 50, lines: [line] }, host)) as Row;
    await a.refundOrder({ id: o.id }, host);
    const c = rows('pos_loyalty')[0];
    expect([c.loyalty_points, c.total_spent]).toEqual([100, 0]);
    expect(rows('pos_orders')[0].status).toBe('refunded');
    await refusal(a.refundOrder({ id: o.id }, host), 'not_paid');
  });
});

describe('printReceipt', () => {
  it('names the firm, and prints without it where it cannot be read', async () => {
    const { host, rows } = fakeHost();
    const printed: string[] = [];
    const h = {
      ...(host as object),
      pdf: { render: async (html: string, o: Row) => (expect(o).toEqual({ pageSize: '80mm' }), printed.push(html), new Uint8Array(1)) },
      files: { put: async () => ({ id: 'f1' }) },
    } as any;
    rows('company_profile').push({ id: 'c1', name: 'Firma SRL' });
    await a.openSession({}, h);
    const o = (await a.checkout({ lines: [line] }, h)) as Row;
    rows('pos_orders')[0].created_at = '2026-12-29T10:00:00Z';
    expect(await a.printReceipt({ id: o.id }, h)).toEqual({ file: 'f1' });
    const { list } = h.collections;
    for (const status of [403, 404, 500]) {
      h.collections.list = async (c: string, q: Row) => (c === 'company_profile' ? Promise.reject(Object.assign(new Error('no'), { status })) : list(c, q));
      if (status === 500) await expect(a.printReceipt({ id: o.id }, h)).rejects.toThrow('no');
      else await a.printReceipt({ id: o.id }, h);
    }
    expect(printed.map((x) => x.includes('Firma SRL'))).toEqual([true, false, false]);
  });
});

describe('closeSession', () => {
  it('takes a product by barcode or SKU, and refuses a line that says too little', async () => {
    const { host, rows } = fakeHost();
    await refusal(a.checkout({ lines: [line] }, host), 'no_open_session');
    await a.openSession({ name: 'Till 1' }, host);
    // The only open till sells, unnamed; the line's own price wins over the product's.
    await a.checkout({ lines: [{ product: '594', quantity: 1 }, { product: 'CAF', quantity: 1, unit_price: 8 }] }, host);
    expect(rows('pos_order_lines').map((l) => [l.product_id, l.sku, l.product_name, l.unit_price, l.tax_rate])).toEqual([
      ['p1', 'CAF', 'Coffee', 10, 10],
      ['p1', 'CAF', 'Coffee', 8, 10],
    ]);
    await refusal(a.checkout({ lines: [{ product: 'NOPE', quantity: 1 }] }, host), 'product_not_found');
    await refusal(a.checkout({ lines: [{ product: 'OLD', quantity: 1 }] }, host), 'product_not_found');
    await refusal(a.checkout({ lines: [{ product_name: 'Bag', quantity: 1 }] }, host), 'line_empty');
    await refusal(a.checkout({ lines: [{ product_name: 'Bag', quantity: 1, unit_price: 1 }] }, host), 'tax_rate_missing');
    await a.openSession({}, host);
    await refusal(a.checkout({ lines: [line] }, host), 'which_session');
  });

  it('takes no price in another currency from a product', async () => {
    const { host, rows } = fakeHost();
    await a.openSession({}, host);
    rows('products').push({ ...COFFEE, id: 'p3', sku: 'CAM', barcode: null, name: 'Camera', sale_price: 100, currency: 'EUR' });
    await refusal(a.checkout({ lines: [{ product: 'CAM', quantity: 1 }] }, host), 'product_currency');
    expect(rows('pos_orders')).toHaveLength(0);
    // Priced on the line, in the till's own currency.
    await a.checkout({ lines: [{ product: 'CAM', quantity: 1, unit_price: 500 }] }, host);
    expect(rows('pos_order_lines')[0]).toMatchObject({ product_id: 'p3', unit_price: 500 });
  });

  it('closes once and writes a Z-report counting refunds and cash movements', async () => {
    const { host, rows } = fakeHost();
    const s = (await a.openSession({ opening_float: 100 }, host)) as Row;
    await a.checkout({ session_id: s.id, lines: [{ product_name: 'A', quantity: 1, unit_price: 100, tax_rate: 0 }] }, host);
    const card = (await a.checkout({ session_id: s.id, payment_method: 'card', lines: [{ product_name: 'B', quantity: 1, unit_price: 40, tax_rate: 0 }] }, host)) as Row;
    const back = (await a.checkout({ session_id: s.id, lines: [{ product_name: 'C', quantity: 1, unit_price: 5, tax_rate: 0 }] }, host)) as Row;
    await a.refundOrder({ id: back.id }, host);
    await a.recordCashMovement({ session_id: s.id, type: 'drop', amount: 30 }, host);
    await a.recordCashMovement({ session_id: s.id, type: 'float_in', amount: 10 }, host);
    const { session, report } = (await a.closeSession({ id: s.id, closing_float: 180 }, host)) as { session: Row; report: Row };
    expect([session.status, session.expected_float]).toEqual(['closed', '180']);
    expect(report).toMatchObject({ total_sales: '145', total_refunds: '5', net_sales: '140', cash_sales: '100', card_sales: '40', cash_movements: '-20', order_count: '2' });
    expect(card.status).toBe('paid');
    await refusal(a.closeSession({ id: s.id, closing_float: 0 }, host), 'session_closed');
    expect(rows('pos_z_reports')).toHaveLength(1);
  });
});
