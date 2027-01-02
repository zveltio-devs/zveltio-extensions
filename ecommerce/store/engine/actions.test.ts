// The store actions over the SDK's test host, which answers as the data API does.
import { describe, expect, it } from 'bun:test';
import { ActionRefusal, type HostCollections } from '@zveltio/sdk/extension';
import { testHost } from '@zveltio/sdk/testing';
import { nums, seed as record, through, uid } from '../../../testing/seed';
import { storeActions as a } from './actions';

type Row = Record<string, unknown>;

const DEFAULTS: Record<string, Row> = {
  ec_products: { name: 'P', price: 0, status: 'active', stock_qty: 0 },
  products: { name: 'P', currency: 'RON', tax_rate: 19 },
  ec_product_variants: { name: 'V' },
  ec_coupons: { type: 'percent' },
  ec_abandoned_carts: { items: [], recovery_token: 't' },
  ec_shipping_zones: { name: 'Z' },
  ec_shipping_rates: { name: 'R' },
};

/** `unreadable`: the collections the caller may not read. */
function fakeHost(unreadable: string[] = []) {
  const guard = (c: string) => {
    if (unreadable.includes(c)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  };
  const seen = (c: HostCollections): Partial<HostCollections> => ({
    read: async (name, id) => (guard(name), c.read(name, id)),
    list: async (name, q) => (guard(name), c.list(name, q)),
  });
  const made = testHost({ dir: new URL('..', import.meta.url), actions: through(a, seen), with: [{ dir: new URL('../../../masterdata/', import.meta.url) }] });
  const host = { action: async (name: string, input: Row): Promise<Row> => nums(await made.action(name, input)) };
  const seed = (c: string, data: Row) => record(made, c, { ...DEFAULTS[c], ...data });
  /** A product and its listing in the shop. */
  const listing = ({ sku, tax_rate, currency, ...own }: Row) => {
    const p = seed('products', { name: own.name, ...(sku !== undefined && { sku }), ...(tax_rate !== undefined && { tax_rate }), ...(currency !== undefined && { currency }) });
    return seed('ec_products', { slug: String(own.name).toLowerCase(), ...own, product_id: p.id });
  };
  /** A variant: a product of its own, listed under another. */
  const variant = (of: Row, { sku, ...own }: Row) => {
    const p = seed('products', { name: own.name, variant_of: of.product_id, tax_rate: 10, ...(sku !== undefined && { sku }) });
    return seed('ec_product_variants', { ...own, product_id: of.id, variant_id: p.id });
  };
  return { host, rows: made.rows, seed, listing, variant };
}

const refusal = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(ActionRefusal);
  expect((err as { code: string }).code).toBe(code);
};

const n = (v: unknown) => Number(v);
const buyer = { customer_email: 'ana@example.com', customer_name: 'Ana' };

describe('checkout', () => {
  it('numbers the order, prices it from the shop, applies coupon and shipping, takes stock', async () => {
    const { host, rows, seed, listing, variant } = fakeHost();
    const p = listing({ name: 'Mug', sku: 'MUG', price: 10, tax_rate: 10, stock_qty: 5 });
    const v = variant(p, { name: 'Red', sku: 'MUG-R', price: 12, stock_qty: 1 });
    seed('ec_coupons', { code: 'TEN', value: 10 });
    const zone = seed('ec_shipping_zones', { name: 'RO', is_active: true });
    const rate = seed('ec_shipping_rates', { zone_id: zone.id, type: 'flat', price: 15, is_active: true });
    seed('ec_abandoned_carts', { session_id: 's1', recovered_at: null });
    const o1 = (await host.action('checkout', { ...buyer, coupon_code: 'TEN', shipping_rate_id: rate.id, session_id: 's1', lines: [{ product_id: p.id, quantity: 2 }, { product_id: p.id, variant_id: v.id, quantity: 1 }] })) as Row;
    const o2 = (await host.action('checkout', { ...buyer, lines: [{ product_id: p.id, quantity: 1 }] })) as Row;
    expect([o1.order_number, o2.order_number, o1.currency]).toEqual(['ORD-000001', 'ORD-000002', 'RON']);
    // 2×10 + 12 = 32; 10% off = 3.2; tax 10% of what is left = 1.8 + 1.08; +15 shipping.
    expect([o1.subtotal, o1.discount, o1.tax_amount, o1.shipping_cost, o1.total, o1.shipping_zone_id]).toEqual([32, 3.2, 2.88, 15, 46.68, zone.id]);
    expect(rows('ec_order_items').map((i) => [i.sku, i.unit_price, i.total])).toEqual([
      ['MUG', 10, 20],
      ['MUG-R', 12, 12],
      ['MUG', 10, 10],
    ]);
    expect([rows('ec_products')[0].stock_qty, rows('ec_product_variants')[0].stock_qty]).toEqual([2, 0]);
    expect(rows('ec_coupons')[0].used_count).toBe(1);
    expect(rows('ec_abandoned_carts')[0].recovered_at).toBeTruthy();
  });

  it('refuses a shortfall, an inactive product or variant, and a coupon that does not apply', async () => {
    const { host, rows, seed, listing, variant } = fakeHost();
    const p = listing({ name: 'Mug', price: 10, stock_qty: 1 });
    await refusal(host.action('checkout', { ...buyer, lines: [{ product_id: p.id, quantity: 2 }] }), 'insufficient_stock');
    const draft = listing({ name: 'Draft', status: 'draft' });
    await refusal(host.action('checkout', { ...buyer, lines: [{ product_id: draft.id, quantity: 1 }] }), 'product_not_found');
    const off = variant(p, { name: 'Off', is_active: false });
    await refusal(host.action('checkout', { ...buyer, lines: [{ product_id: p.id, variant_id: off.id, quantity: 1 }] }), 'variant_not_found');
    seed('ec_coupons', { code: 'ONCE', value: 5, max_uses: 1, used_count: 1 });
    seed('ec_coupons', { code: 'BIG', value: 5, min_order_amount: 100 });
    seed('ec_coupons', { code: 'LATER', value: 5, valid_from: new Date(Date.now() + 86_400_000).toISOString() });
    const eur = listing({ name: 'Euro', price: 1, currency: 'EUR', stock_qty: 5 });
    await refusal(host.action('checkout', { ...buyer, lines: [{ product_id: p.id, quantity: 1 }, { product_id: eur.id, quantity: 1 }] }), 'mixed_currencies');
    for (const code of ['ONCE', 'BIG', 'LATER', 'NOPE']) {
      await refusal(host.action('checkout', { ...buyer, coupon_code: code, lines: [{ product_id: p.id, quantity: 1 }] }), 'coupon_invalid');
    }
    // A product sold past zero only when it allows backorders or does not track stock.
    const back = listing({ name: 'Back', price: 1, allow_backorder: true });
    await host.action('checkout', { ...buyer, lines: [{ product_id: back.id, quantity: 3 }] });
    expect(rows('ec_products').find((r) => r.id === back.id)?.stock_qty).toBe(-3);
  });

  it('taxes by the rule nearest to the address, and delivery only when a rule says so', async () => {
    const { host, rows, seed, listing, variant } = fakeHost();
    const mug = listing({ name: 'Mug', price: 100, tax_rate: 19, stock_qty: 50 });
    const book = listing({ name: 'E-book', price: 100, tax_rate: 11, stock_qty: 50, digital_file_url: 'https://x.test/b' });
    const zone = seed('ec_shipping_zones', { is_active: true, regions: ['Cluj', 'Bihor', 'Tenerife'] });
    const rate = seed('ec_shipping_rates', { zone_id: zone.id, name: 'Curier', type: 'flat', price: 10, is_active: true });
    const rule = (country: string, applies_to: string, r: number, region: string | null = null, is_active = true) =>
      seed('ec_tax_rules', { country, applies_to, rate: r, region, is_active });
    rule('ES', 'all', 21);
    rule('ES', 'digital', 4);
    rule('ES', 'all', 7, 'Tenerife');
    rule('ES', 'shipping', 21);
    rule('RO', 'all', 99, null, false);
    const lines = [mug, book].map((p) => ({ product_id: p.id, quantity: 1 }));
    const tax = async (extra: Row) => n(((await host.action('checkout', { ...buyer, lines, ...extra })) as Row).tax_amount);
    // No address, or a country no active rule is for: the products' own rates.
    expect(await tax({})).toBe(30);
    expect(await tax({ shipping_country: 'RO', shipping_rate_id: rate.id })).toBe(30);
    expect(await tax({ shipping_country: ' es ', shipping_rate_id: rate.id })).toBe(27.1);
    expect(await tax({ shipping_address: { country: 'ES', region: 'tenerife' } })).toBe(14);
    expect(await tax({ billing_address: { country: 'ES' } })).toBe(25);
    expect(rows('ec_order_items').slice(-2).map((i) => i.tax_rate)).toEqual([21, 4]);
    await refusal(host.action('checkout', { ...buyer, lines, shipping_rate_id: rate.id, shipping_country: 'ES', shipping_region: 'Madrid' }), 'shipping_zone_region');
  });

  it('ships free above the rate threshold', async () => {
    const { host, seed, listing } = fakeHost();
    const p = listing({ name: 'Mug', price: 60, tax_rate: 0, stock_qty: 5 });
    const zone = seed('ec_shipping_zones', { is_active: true });
    const rate = seed('ec_shipping_rates', { zone_id: zone.id, type: 'free_above', price: 9, free_above_amount: 100, is_active: true });
    const small = (await host.action('checkout', { ...buyer, shipping_rate_id: rate.id, lines: [{ product_id: p.id, quantity: 1 }] })) as Row;
    const big = (await host.action('checkout', { ...buyer, shipping_rate_id: rate.id, lines: [{ product_id: p.id, quantity: 2 }] })) as Row;
    expect([small.shipping_cost, big.shipping_cost]).toEqual([9, 0]);
  });
});

describe('an order after checkout', () => {
  it('is taken by SKU, a variant by its own, and by weight only within the bounds of the rate', async () => {
    const { host, rows, seed, listing, variant } = fakeHost();
    const p = listing({ name: 'Mug', sku: 'MUG', price: 10, tax_rate: 0, weight: 2, stock_qty: 9 });
    variant(p, { name: 'Red', sku: 'MUG-R', price: 12, stock_qty: 9 });
    const zone = seed('ec_shipping_zones', { is_active: true });
    const rate = seed('ec_shipping_rates', { zone_id: zone.id, name: 'Light', type: 'weight', price: 9, min_weight: 0, max_weight: 5, is_active: true });
    const lines = [{ product_id: 'MUG', quantity: 1 }, { product_id: 'MUG-R', quantity: 1 }];
    const o = (await host.action('checkout', { ...buyer, shipping_rate_id: rate.id, lines })) as Row;
    expect([o.subtotal, o.shipping_cost]).toEqual([22, 9]);
    expect(rows('ec_order_items').map((i) => i.sku)).toEqual(['MUG', 'MUG-R']);
    await refusal(host.action('checkout', { ...buyer, shipping_rate_id: rate.id, lines: [{ product_id: 'MUG', quantity: 3 }] }), 'shipping_rate_weight');
    await refusal(host.action('checkout', { ...buyer, lines: [{ product_id: 'NOPE', quantity: 1 }] }), 'product_not_found');
  });

  it('ships only to the countries its zone lists', async () => {
    const { host, seed, listing } = fakeHost();
    listing({ name: 'Mug', sku: 'MUG', price: 10, tax_rate: 0, stock_qty: 9 });
    const zone = seed('ec_shipping_zones', { is_active: true, countries: ['RO', 'BG'] });
    const rate = seed('ec_shipping_rates', { zone_id: zone.id, name: 'Near', type: 'flat', price: 9, is_active: true });
    const order = (country?: string) => host.action('checkout', { ...buyer, shipping_rate_id: rate.id, shipping_address: { country }, lines: [{ product_id: 'MUG', quantity: 1 }] });
    await order('ro');
    await order();
    await refusal(order('DE'), 'shipping_zone_country');
  });

  it('moves forward a step at a time, and cancelling gives back stock and coupon once', async () => {
    const { host, rows, seed, listing, variant } = fakeHost();
    const p = listing({ name: 'Mug', sku: 'MUG', price: 10, stock_qty: 5 });
    const v = variant(p, { name: 'Red', sku: 'MUG-R', stock_qty: 5 });
    seed('ec_coupons', { code: 'TEN', value: 10 });
    const lines = [{ product_id: p.id, quantity: 2 }, { product_id: p.id, variant_id: v.id, quantity: 3 }];
    const stock = () => [rows('ec_products')[0].stock_qty, rows('ec_product_variants')[0].stock_qty];
    const o = (await host.action('checkout', { ...buyer, coupon_code: 'TEN', lines })) as Row;
    expect(stock()).toEqual([3, 2]);
    await refusal(host.action('advanceOrder', { id: o.id, status: 'delivered' }), 'order_status');
    await host.action('advanceOrder', { id: o.id, status: 'processing' });
    await host.action('cancelOrder', { id: o.id });
    expect(stock()).toEqual([5, 5]);
    expect(rows('ec_coupons')[0].used_count).toBe(0);
    await refusal(host.action('cancelOrder', { id: o.id }), 'order_status');
    expect(stock()).toEqual([5, 5]);

    const sent = (await host.action('checkout', { ...buyer, lines })) as Row;
    await host.action('advanceOrder', { id: sent.id, status: 'shipped', tracking_number: 'AWB1' });
    await refusal(host.action('cancelOrder', { id: sent.id }), 'order_status');
    await host.action('advanceOrder', { id: sent.id, status: 'delivered' });
    await refusal(host.action('refundOrder', { id: sent.id, restock: true }), 'order_unpaid');
    Object.assign(rows('ec_orders')[1], { payment_status: 'paid' });
    await host.action('refundOrder', { id: sent.id, restock: true });
    expect(rows('ec_orders')[1]).toMatchObject({ status: 'refunded', payment_status: 'refunded', tracking_number: 'AWB1' });
    expect(stock()).toEqual([5, 5]);

    // Refunded without its goods, and refunded after a cancellation that gave them back already.
    const kept = (await host.action('checkout', { ...buyer, lines })) as Row;
    const off = (await host.action('checkout', { ...buyer, lines: [lines[0]] })) as Row;
    Object.assign(rows('ec_orders')[2], { payment_status: 'paid' });
    Object.assign(rows('ec_orders')[3], { payment_status: 'paid' });
    await host.action('refundOrder', { id: kept.id });
    await host.action('cancelOrder', { id: off.id });
    await host.action('refundOrder', { id: off.id, restock: true });
    expect(stock()).toEqual([3, 2]);
  });
});

describe('the shared records', () => {
  it('puts a product in the shop once, as a draft of its own', async () => {
    const { host, rows, seed } = fakeHost();
    const p = seed('products', { sku: 'CAN', name: 'Cană roșie', sale_price: 25, image_url: 'https://x.test/c.png' });
    const q = seed('products', { sku: 'CAN2', name: 'Cană  Roșie!', sale_price: 30 });
    expect(await host.action('listProduct', { product_id: p.id })).toMatchObject({ product_id: p.id, name: 'Cană roșie', slug: 'cana-rosie', price: 25, images: ['https://x.test/c.png'] });
    expect(await host.action('listProduct', { product_id: q.id, price: 28 })).toMatchObject({ slug: 'cana-rosie-2', price: 28 });
    await refusal(host.action('listProduct', { product_id: p.id }), 'already_listed');
    // The shop does not sell what the firm retired.
    rows('products')[0].is_active = false;
    await refusal(host.action('checkout', { ...buyer, lines: [{ product_id: 'CAN', quantity: 1 }] }), 'product_not_found');
  });

  it('keeps who ordered as one partner, found by e-mail, for all their orders', async () => {
    const { host, rows, seed, listing, variant } = fakeHost();
    listing({ name: 'Mug', sku: 'MUG', price: 10, stock_qty: 9 });
    const order = async (more: Row = {}) => (await host.action('checkout', { ...buyer, shipping_city: 'Cluj', shipping_country: 'ro', lines: [{ product_id: 'MUG', quantity: 1 }], ...more })) as Row;
    const [o1, o2] = [await order(), await order()];
    expect(rows('partners')).toHaveLength(0);
    const linked = (await host.action('linkCustomer', { id: o1.id })) as Row;
    expect(rows('partners')).toMatchObject([{ id: linked.customer_id, name: 'Ana', email: 'ana@example.com', type: 'individual', city: 'Cluj', country: 'RO' }]);
    expect(rows('ec_orders').find((o) => o.id === o2.id)?.customer_id).toBe(linked.customer_id);
    expect(((await host.action('linkCustomer', { id: (await order()).id })) as Row).customer_id).toBe(linked.customer_id);
    const firm = seed('partners', { name: 'Ana SRL', email: 'ana@example.com' });
    const o4 = await order();
    await refusal(host.action('linkCustomer', { id: o4.id }), 'which_customer');
    expect(((await host.action('linkCustomer', { id: o4.id, customer_id: firm.id })) as Row).customer_id).toBe(firm.id);
  });
});

describe('saveCart', () => {
  it('keeps one cart per session and its recovery token', async () => {
    const { host, rows } = fakeHost();
    const c1 = (await host.action('saveCart', { session_id: 's1', items: [{ sku: 'A' }], subtotal: 5 })) as Row;
    const c2 = (await host.action('saveCart', { session_id: 's1', customer_email: 'ana@example.com', items: [{ sku: 'B' }], subtotal: 7 })) as Row;
    expect(c2).toEqual(c1);
    expect(rows('ec_abandoned_carts')).toHaveLength(1);
    expect(rows('ec_abandoned_carts')[0]).toMatchObject({ subtotal: 7, customer_email: 'ana@example.com' });
    expect(String(c1.recovery_token)).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('reviews', () => {
  it('verifies a purchase the caller can see, and recounts the rating on moderation', async () => {
    const { host, rows, listing } = fakeHost();
    const p = listing({ name: 'Mug', price: 10, stock_qty: 5 });
    const o = (await host.action('checkout', { ...buyer, lines: [{ product_id: p.id, quantity: 1 }] })) as Row;
    const r1 = (await host.action('submitReview', { product_id: p.id, customer_name: 'Ana', customer_email: 'ANA@example.com', rating: 5, order_id: o.id })) as Row;
    const r2 = (await host.action('submitReview', { product_id: p.id, customer_name: 'Bo', customer_email: 'bo@example.com', rating: 2, order_id: o.id })) as Row;
    expect([r1.is_verified_purchase, r2.is_verified_purchase, r2.order_id]).toEqual([true, false, null]);
    await host.action('moderateReview', { id: r1.id, status: 'approved' });
    await host.action('moderateReview', { id: r2.id, status: 'approved' });
    expect([rows('ec_products')[0].avg_rating, rows('ec_products')[0].review_count]).toEqual([3.5, 2]);
    await host.action('moderateReview', { id: r1.id, status: 'rejected' });
    expect([rows('ec_products')[0].avg_rating, rows('ec_products')[0].review_count]).toEqual([2, 1]);
  });

  it('writes an unverified review for a caller who cannot read orders', async () => {
    const { host, listing } = fakeHost(['ec_orders']);
    const p = listing({ name: 'Mug' });
    const r = (await host.action('submitReview', { product_id: p.id, customer_name: 'Ana', customer_email: 'ana@example.com', rating: 4, order_id: uid('x') })) as Row;
    expect(r.is_verified_purchase).toBe(false);
    await refusal(host.action('submitReview', { product_id: uid('nope'), customer_name: 'Ana', customer_email: 'a@example.com', rating: 4 }), 'product_not_found');
  });
});
