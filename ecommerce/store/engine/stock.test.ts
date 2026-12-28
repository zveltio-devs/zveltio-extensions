// The shop's stock and the warehouse's (ADR 0102): the store's actions with
// Inventory's own beside them, and the PACKED `followStock` in the engine's job
// runner, on one in-memory data API (`testing/shop.ts`).
import { describe, expect, it } from 'bun:test';
import { type Row, shop } from '../../../testing/shop';

const buyer = { customer_email: 'ana@example.ro', customer_name: 'Ana' };

/** A mug in the shop with a red variant, five and three of them in the warehouse that supplies it. */
function stocked(opts: { for_shop?: boolean } = {}) {
  const s = shop({}, { ec_order_series: { next_number: 1 } });
  const product = s.put('products', { name: 'Mug', sku: 'MUG', kind: 'product', is_active: true, sale_price: 10, currency: 'RON', tax_rate: 21 });
  const red = s.put('products', { name: 'Mug, red', sku: 'MUG-R', kind: 'product', is_active: true, sale_price: 12, currency: 'RON', tax_rate: 21, variant_of: product.id });
  const main = s.put('warehouses', { name: 'Main', is_active: true, for_shop: opts.for_shop ?? true });
  const other = s.put('warehouses', { name: 'Other', is_active: true, for_shop: false });
  for (const [p, q] of [[product, '5'], [red, '3']] as const) {
    s.put('stock_items', { product_id: p.id });
    s.put('stock_levels', { product_id: p.id, warehouse_id: main.id, quantity: q });
    s.put('stock_levels', { product_id: p.id, warehouse_id: other.id, quantity: '100' });
  }
  const level = (p: Row) => Number([...s.table('stock_levels').values()].find((l) => l.product_id === p.id && l.warehouse_id === main.id)?.quantity);
  const moves = () => [...s.table('stock_movements').values()].map((m) => [m.type, Number(m.quantity), m.reference]);
  /** The product put in the shop, and what the shop offers of it and of its variant. */
  const list = async () => {
    const l = await s.act('listProduct', { product_id: product.id });
    s.table('ec_products').set(l.id, { stock_qty: 0, track_stock: true, in_warehouse: false, ...l, status: 'active' });
    const v = [...s.table('ec_product_variants').values()][0]!;
    s.table('ec_product_variants').set(v.id, { stock_qty: 0, in_warehouse: false, is_active: true, ...v });
    const offered = () => [s.table('ec_products').get(l.id)!, s.table('ec_product_variants').get(v.id)!].map((r) => [r.stock_qty, r.in_warehouse]);
    return { l, v, offered };
  };
  /** Two mugs and a red one ordered. */
  const buy = async () => {
    const o = await s.act('checkout', { ...buyer, lines: [{ product_id: 'MUG', quantity: 2 }, { product_id: 'MUG-R', quantity: 1 }] });
    return s.table('ec_orders').set(o.id, { status: 'pending', payment_status: 'unpaid', ...o }).get(o.id)!;
  };
  return { s, product, red, main, level, moves, list, buy };
}

describe('the shop sells from the warehouse', () => {
  it('lists a product with its variants, priced apart only where the price differs', async () => {
    const { s, red, list } = stocked();
    const { l, v } = await list();
    expect([v.product_id, v.variant_id, v.name, v.price]).toEqual([l.id, red.id, 'Mug, red', 12]);
    expect(s.table('ec_product_variants').size).toBe(1);
  });

  it('offers what the warehouse has, less what is ordered and still there', async () => {
    const { s, level, moves, product, red, list, buy } = stocked();
    const { offered } = await list();
    await s.run('followStock');
    expect(offered()).toEqual([[5, true], [3, true]]);

    const order = await buy();
    expect(offered()).toEqual([[3, true], [2, true]]);
    await s.run('followStock');
    expect(offered()).toEqual([[3, true], [2, true]]);
    expect([level(product), level(red), moves()]).toEqual([5, 3, []]);

    // Sent: the goods leave the warehouse, and what is offered stays.
    await s.act('advanceOrder', { id: order.id, status: 'shipped' });
    expect([level(product), level(red)]).toEqual([3, 2]);
    expect(moves().sort()).toEqual([['out', 1, 'shop:ORD-000001'], ['out', 2, 'shop:ORD-000001']]);
    await s.run('followStock');
    expect(offered()).toEqual([[3, true], [2, true]]);
  });

  it('puts the goods back where they left from when they come back sellable, once', async () => {
    const { s, level, product, red, list, buy } = stocked();
    const { offered } = await list();
    await s.run('followStock');
    const order = await buy();
    await s.act('advanceOrder', { id: order.id, status: 'shipped' });
    s.table('ec_orders').get(order.id)!.payment_status = 'paid';
    await s.act('refundOrder', { id: order.id, restock: true });
    expect([level(product), level(red), offered()]).toEqual([5, 3, [[5, true], [3, true]]]);
    await s.run('followStock');
    expect(offered()).toEqual([[5, true], [3, true]]);
  });

  it('cancels an order that never left without a movement', async () => {
    const { s, moves, list, buy } = stocked();
    const { offered } = await list();
    await s.run('followStock');
    await s.act('cancelOrder', { id: (await buy()).id });
    expect([moves(), offered()]).toEqual([[], [[5, true], [3, true]]]);
  });

  it('refuses to send what no warehouse that supplies the shop has', async () => {
    const { s, main, product, list, buy } = stocked();
    await list();
    await s.run('followStock');
    const order = await buy();
    for (const l of s.table('stock_levels').values()) if (l.product_id === product.id && l.warehouse_id === main.id) l.quantity = '1';
    expect(await s.act('advanceOrder', { id: order.id, status: 'shipped' }).then(() => null, (e) => [e.code, e.message])).toEqual([
      'insufficient_stock',
      'Mug: 2 to send and only 1 in one warehouse that supplies the shop.',
    ]);
  });

  it('leaves the count to the shop where no warehouse supplies it, or Inventory is not there', async () => {
    const { s, moves, main, list, buy } = stocked({ for_shop: false });
    const { l, v, offered } = await list();
    s.table('ec_products').get(l.id)!.stock_qty = 7;
    s.table('ec_product_variants').get(v.id)!.stock_qty = 7;
    await s.run('followStock');
    expect(offered()).toEqual([[7, false], [7, false]]);
    await s.act('advanceOrder', { id: (await buy()).id, status: 'shipped' });
    expect([offered(), moves()]).toEqual([[[5, false], [6, false]], []]);

    s.table('warehouses').get(main.id)!.for_shop = true;
    await s.run('followStock');
    expect(offered()).toEqual([[5, true], [3, true]]);
    // Inventory removed: the last count stands, and is the shop's to change.
    for (const c of ['warehouses', 'stock_items', 'stock_levels']) s.absent.add(c);
    const order = await buy();
    await s.act('advanceOrder', { id: order.id, status: 'shipped' });
    await s.run('followStock');
    expect(offered()).toEqual([[3, false], [2, false]]);
  });
});
