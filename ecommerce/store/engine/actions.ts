import { ActionRefusal, type ExtensionAction } from '@zveltio/sdk/extension';
import { type CourierName, LOCKERS, PARCELS, QUOTES, TITLES, townKey } from './couriers.js';
import { PAYMENTS, STARTING_MINUTES } from './payments.js';

// What a shop does beyond plain edits, as actions (`POST /ext/ecommerce/store/actions/<name>`).
// The engine runs each as the caller, inside the request transaction, through
// the data API (`host.collections`): a refusal rolls back everything the action
// wrote — a purchase is its order, items, number, coupon use and stock, or none
// of them. Categories, products, variants, coupons, shipping and tax
// rules are plain edits through `/api/data`; an order's number, money and status, its
// items, the series, carts, reviews, a coupon's use count and a product's rating
// are written only here (`writtenBy`). A storefront is a client holding an API
// key the operator issues: what it may read and run is the engine's rules on
// these collections, not this file's. A shop product is a listing of a product of
// `masterdata` (ADR 0101): its name, text, pictures and price are the shop's own,
// its code, currency and VAT rate the product's. A variant is a product of its own
// there, and `ec_product_variants` its listing (ADR 0103). Where Inventory runs, a
// warehouse may supply the shop: the goods leave it when they are given to a courier
// or marked sent, and the job `followStock` keeps what the shop offers. A customer becomes a partner only
// when someone of the shop says so (`linkCustomer`), never by a purchase.

type Host = Parameters<ExtensionAction>[1];
type Row = Record<string, unknown>;

const SHARED = 'products';
const PARTNERS = 'partners';
const PRODUCTS = 'ec_products';
const VARIANTS = 'ec_product_variants';
const ORDERS = 'ec_orders';
const SERIES = 'ec_order_series';
const CARTS = 'ec_abandoned_carts';
const ITEMS = 'ec_order_items';
const REVIEWS = 'ec_product_reviews';
const PAGE = 500;
const TRIES = 5;

const n = (v: unknown) => Number(v ?? 0);
const round2 = (v: number) => Math.round(v * 100) / 100;
const busy = (err: unknown) => (err as { code?: unknown }).code === 'precondition_failed';
const yes = (v: unknown) => v === true || v === 'true';
/** `null` where the caller may not read; any other failure stands. */
const unreadable = (err: unknown) => {
  if ((err as { status?: unknown }).status === 403) return null;
  throw err;
};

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

/** The next `ORD-000001`, claimed only if nobody claimed it since it was read. */
async function nextNumber(host: Host): Promise<string> {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    // Two first orders of a firm at once meet on the singleton key, and the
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
    return `ORD-${String(next).padStart(6, '0')}`;
  }
  throw new ActionRefusal(409, 'series_busy', 'The series is being used by other requests; try again.');
}

/**
 * Take `qty` off a product's or variant's stock, only if nobody changed it
 * since it was read: two checkouts for the last unit cannot both have it. A
 * product that does not track stock, or allows backorders, sells past zero.
 */
async function takeStock(host: Host, collection: string, id: string, qty: number, guarded: boolean, name: string) {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const row = await load(host, collection, id, collection === VARIANTS ? 'variant' : 'product');
    const left = n(row.stock_qty);
    if (guarded && left < qty) throw new ActionRefusal(409, 'insufficient_stock', `Insufficient stock for ${name}.`);
    try {
      return await host.collections.update(collection, id, { stock_qty: left - qty }, { expect: { stock_qty: [String(row.stock_qty)] } });
    } catch (err) {
      if (!busy(err)) throw err;
    }
  }
  throw new ActionRefusal(409, 'stock_busy', `The stock of ${name} is being changed by other requests; try again.`);
}

/** The coupon's discount on `subtotal`, its use counted; a code that does not apply refuses the order. */
async function redeem(host: Host, code: string, subtotal: number): Promise<number> {
  const invalid = () => new ActionRefusal(409, 'coupon_invalid', `The coupon ${code} does not apply to this order.`);
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const c = await first(host, 'ec_coupons', { code });
    const now = Date.now();
    if (
      !c ||
      !yes(c.is_active) ||
      (c.valid_from && Date.parse(String(c.valid_from)) > now) ||
      (c.valid_until && Date.parse(String(c.valid_until)) <= now) ||
      (c.max_uses != null && n(c.used_count) >= n(c.max_uses)) ||
      (c.min_order_amount != null && subtotal < n(c.min_order_amount))
    ) {
      throw invalid();
    }
    try {
      await host.collections.update('ec_coupons', String(c.id), { used_count: n(c.used_count) + 1 }, { expect: { used_count: [String(c.used_count)] } });
    } catch (err) {
      if (busy(err)) continue;
      throw err;
    }
    return c.type === 'percent' ? round2((subtotal * Math.min(n(c.value), 100)) / 100) : Math.min(n(c.value), subtotal);
  }
  throw new ActionRefusal(409, 'coupon_busy', 'The coupon is being used by other requests; try again.');
}

/** The movements of an order in Inventory, by this reference. */
const movedAs = (order: Row) => `shop:${order.order_number}`;

/** Inventory's action, run by the engine in the same transaction; null where the firm has no Inventory. */
async function inventory(host: Host, action: 'takeOut' | 'putBack', input: Row): Promise<Row | null> {
  if (!host.actions) return null;
  return (host.actions.run('operations/inventory', action, input) as Promise<Row>).catch((err) => {
    // The engine's answer for an extension that is not there; a refusal of Inventory's own has a code of its own.
    if ((err as { status?: unknown }).status === 404 && (err as { code?: unknown }).code === 'not_found') return null;
    throw err;
  });
}

/**
 * The goods leave the warehouse that supplies the shop, once per order: whoever
 * sends such an order needs the right to move stock. What the shop counts
 * itself (not `in_warehouse`) moves nothing.
 */
async function goodsOut(host: Host, order: Row) {
  if (order.goods_out_at) return;
  const lines = [];
  for (const i of await all(host, ITEMS, { order_id: order.id })) {
    const [collection, id] = i.variant_id ? [VARIANTS, i.variant_id] : [PRODUCTS, i.product_id];
    const sold = id ? await host.collections.read(collection, String(id)) : null;
    if (yes(sold?.in_warehouse)) lines.push({ product_id: String(sold?.variant_id ?? sold?.product_id), quantity: n(i.quantity) });
  }
  const out = lines.length ? await inventory(host, 'takeOut', { reference: movedAs(order), lines }) : null;
  if (n(out?.moved)) await host.collections.update(ORDERS, String(order.id), { goods_out_at: new Date().toISOString() });
}

/** Give back what a cancelled or returned order took, to the shop and to the warehouse it left. */
async function returnStock(host: Host, order: Row) {
  const orderId = String(order.id);
  if (order.goods_out_at) await inventory(host, 'putBack', { reference: movedAs(order) });
  for (const i of await all(host, ITEMS, { order_id: orderId })) {
    const [collection, id] = i.variant_id ? [VARIANTS, i.variant_id] : [PRODUCTS, i.product_id];
    if (id) await takeStock(host, collection, String(id), -n(i.quantity), false, String(i.product_name));
  }
}

/** A coupon's use by an order that never happened does not count. */
async function unredeem(host: Host, code: unknown) {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const c = await first(host, 'ec_coupons', { code });
    if (!c || !n(c.used_count)) return;
    try {
      await host.collections.update('ec_coupons', String(c.id), { used_count: n(c.used_count) - 1 }, { expect: { used_count: [String(c.used_count)] } });
      return;
    } catch (err) {
      if (!busy(err)) throw err;
    }
  }
  throw new ActionRefusal(409, 'coupon_busy', 'The coupon is being used by other requests; try again.');
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** What a line names by an id, or by the SKU a person reads on the label: a variant's own, or a product's. */
async function variantOf(host: Host, key: string): Promise<Row | null> {
  if (UUID.test(key)) return host.collections.read(VARIANTS, key);
  const shared = await first(host, SHARED, { sku: key });
  return shared ? first(host, VARIANTS, { variant_id: shared.id }) : null;
}

async function listingOf(host: Host, key: string): Promise<Row | null> {
  if (UUID.test(key)) return host.collections.read(PRODUCTS, key);
  const shared = await first(host, SHARED, { sku: key });
  return shared ? first(host, PRODUCTS, { product_id: shared.id }) : null;
}

const same = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/** The parts of an address a form asks for one by one, by their key in `shipping_address`. */
const ADDRESS = ['phone', 'street', 'city', 'region', 'postal_code', 'country'];

/**
 * The shop's tax rules for an address, as a rate per kind of thing sold. The
 * rule for the address's region goes before its country's, and one for this
 * kind before one for all; `all` means all products, so delivery is taxed only
 * by a rule for `shipping`. Null when no rule fits: the product's own rate counts.
 */
async function taxRates(host: Host, address: Row) {
  const country = address.country;
  const rules = country
    ? (await all(host, 'ec_tax_rules', { is_active: true })).filter((r) => same(r.country, country) && (!r.region || same(r.region, address.region)))
    : [];
  return (kind: 'physical' | 'digital' | 'shipping'): number | null => {
    const weigh = (r: Row) => (r.region ? 2 : 0) + (r.applies_to === kind ? 1 : 0);
    const fit = rules.filter((r) => r.applies_to === kind || (r.applies_to === 'all' && kind !== 'shipping')).sort((a, b) => weigh(b) - weigh(a));
    return fit.length ? n(fit[0].rate) : null;
  };
}

/** A name as an address writes it: `Cană roșie` is `cana-rosie`. */
const slugOf = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * A product put in the shop, as a draft to dress up: its name, text and price to
 * start from, an address of its own, and its variants.
 */
const listProduct: ExtensionAction = async (input, host) => {
  const d = input as { product_id: string; price?: number };
  const p = await load(host, SHARED, d.product_id, 'product');
  if (await first(host, PRODUCTS, { product_id: p.id })) throw new ActionRefusal(409, 'already_listed', `${p.name} is in the shop already.`);
  const base = slugOf(String(p.name)) || 'product';
  let slug = base;
  for (let i = 2; await first(host, PRODUCTS, { slug }); i++) slug = `${base}-${i}`;
  const price = d.price ?? n(p.sale_price);
  const listing = await host.collections.insert(PRODUCTS, {
    product_id: p.id,
    name: p.name,
    slug,
    description: p.description ?? null,
    price,
    images: p.image_url ? [p.image_url] : [],
  });
  let sort_order = 0;
  for (const v of await all(host, SHARED, { variant_of: p.id, is_active: true })) {
    // One sold by itself already stays as it is.
    if ((await first(host, PRODUCTS, { product_id: v.id })) || (await first(host, VARIANTS, { variant_id: v.id }))) continue;
    await host.collections.insert(VARIANTS, {
      product_id: listing.id,
      variant_id: v.id,
      name: v.name,
      // Empty follows the product's price.
      price: n(v.sale_price) && n(v.sale_price) !== price ? n(v.sale_price) : null,
      image_url: v.image_url ?? null,
      sort_order: sort_order++,
    });
  }
  return listing;
};

type Line = { product_id: string; variant_id?: string; quantity: number };

/** What is bought, each line at the shop's price and tax rate, never the caller's. */
async function priced(host: Host, bought: Line[], address: Row) {
  const rateOf = await taxRates(host, address);
  const lines = [];
  for (const l of bought) {
    // The SKU of a variant names its product too.
    const named = l.variant_id ?? (UUID.test(l.product_id) ? null : l.product_id);
    const v = named ? await variantOf(host, named) : null;
    const p = await listingOf(host, v && !l.variant_id ? String(v.product_id) : l.product_id);
    const shared = p?.status === 'active' ? await host.collections.read(SHARED, String(v?.variant_id ?? p.product_id)) : null;
    if (!p || !shared || !yes(shared.is_active)) throw new ActionRefusal(404, 'product_not_found', `No product ${l.product_id} for sale.`);
    if ((l.variant_id && !v) || (v && (v.product_id !== p.id || !yes(v.is_active)))) {
      throw new ActionRefusal(404, 'variant_not_found', `No variant ${named} of ${p.name}.`);
    }
    const unit_price = n(v?.price ?? p.price);
    const net = round2(unit_price * l.quantity);
    const tax_rate = rateOf(p.digital_file_url ? 'digital' : 'physical') ?? n(shared.tax_rate);
    lines.push({ ...l, p, shared, v, unit_price, net, tax_rate });
  }
  // One order is one currency, the products' own.
  const currency = String(lines[0].shared.currency ?? 'RON');
  if (lines.some((l) => String(l.shared.currency ?? 'RON') !== currency)) {
    throw new ActionRefusal(409, 'mixed_currencies', 'The products of one order are priced in one currency.');
  }
  const subtotal = round2(lines.reduce((s, l) => s + l.net, 0));
  return { lines, currency, subtotal, rateOf, weight: lines.reduce((s, l) => s + n(l.v?.weight ?? l.p.weight) * l.quantity, 0) };
}

/** A delivery rate in use, and its zone, for an address. */
async function rateFor(host: Host, id: string, address: Row) {
  const rate = await host.collections.read('ec_shipping_rates', id);
  const zone = rate ? await host.collections.read('ec_shipping_zones', String(rate.zone_id)) : null;
  if (!rate || !zone || !yes(rate.is_active) || !yes(zone.is_active)) {
    throw new ActionRefusal(404, 'shipping_rate_not_found', 'No such shipping rate.');
  }
  // A zone that lists countries or regions ships to those alone; one that lists none, anywhere. An address that does not say is not judged.
  for (const [part, listed] of [['country', zone.countries], ['region', zone.regions]] as const) {
    const names = ((listed as string[] | null) ?? []).filter((x) => x.trim());
    if (address[part] && names.length && !names.some((x) => same(x, address[part]))) {
      throw new ActionRefusal(409, `shipping_zone_${part}`, `${rate.name} does not ship to ${String(address[part])}.`);
    }
  }
  return { rate, zone };
}

const abroad = (at: Row) => !/^(ro|rou|rom[aâ]nia)?$/i.test(String(at.country ?? '').trim());
const addressAbroad = () => new ActionRefusal(409, 'address_abroad', 'These couriers are asked only for deliveries in Romania.');

const lockerOfAnother = (locker: Row, rate: Row) => new ActionRefusal(409, 'locker_of_another', `The locker ${locker.name} is not of the courier of ${rate.name}.`);

/** How long a courier's price is good for, and how long one may take to come. */
const QUOTE_MS = 6 * 3_600_000;
const ASKING_MS = 2 * 60_000;

/** The buyer's address, whole or by its parts. */
function addressOf(d: Row): Row {
  const address: Row = { ...(d.shipping_address as Row | undefined) };
  for (const k of ADDRESS) if (d[`shipping_${k}`]) address[k] = d[`shipping_${k}`];
  return address;
}

/** What a courier charges for a parcel of this weight, a kilogram when the products do not say, up to the next 100 g. */
const chargeable = (weight: number) => Math.ceil((weight > 0 ? weight : 1) * 10 - 1e-9) / 10;

/**
 * Ask the courier of a delivery rate what this cart costs to send. An action
 * reaches nobody, so the question is recorded and a job asks it: read the row
 * until it is `ready`, and give its id to `checkout`. The same question asked
 * again finds the first one's answer.
 */
const askDeliveryPrice: ExtensionAction = async (input, host) => {
  const d = input as { shipping_rate_id: string; locker_id?: string; cash_on_delivery?: boolean; lines: Line[] } & Row;
  const address = addressOf(d);
  const { rate } = await rateFor(host, d.shipping_rate_id, address);
  if (rate.type !== 'courier' || !rate.courier) throw new ActionRefusal(409, 'rate_not_courier', `${rate.name} has a price of its own: no courier is asked for it.`);
  const locker = d.locker_id ? await load(host, LOCKERS, d.locker_id, 'locker') : null;
  if (locker && locker.courier !== rate.courier) throw lockerOfAnother(locker, rate);
  if (abroad(address)) throw addressAbroad();
  const town = String(address.city ?? locker?.town ?? '').trim();
  const town_key = townKey(town);
  if (!town_key || (town_key !== 'bucuresti' && !String(address.region ?? '').trim())) throw new ActionRefusal(409, 'address_incomplete', "The courier needs the buyer's town and county.");
  const { currency, subtotal, weight } = await priced(host, d.lines, address);
  if (currency !== 'RON') throw new ActionRefusal(409, 'courier_currency', 'The couriers give their prices in RON.');
  const asked = {
    rate_id: rate.id,
    courier: rate.courier,
    locker_id: locker?.id ?? null,
    town_key,
    county: String(address.region ?? '').trim(),
    weight: chargeable(weight),
    cod: d.cash_on_delivery ? subtotal : 0,
  };
  const { records } = await host.collections.list(QUOTES, { filter: { rate_id: rate.id, town_key }, sort: 'created_at', order: 'desc', limit: 50, count: 'none' });
  const now = Date.now();
  const known = (records as Row[]).find(
    (q) =>
      (q.state === 'ready' ? Date.parse(String(q.expires_at)) > now : q.state === 'asking' && Date.parse(String(q.created_at)) > now - ASKING_MS) &&
      (q.locker_id ?? null) === asked.locker_id &&
      same(q.county, asked.county) &&
      n(q.weight) === asked.weight &&
      n(q.cod) === asked.cod,
  );
  if (known) return known;
  const quote = await host.collections.insert(QUOTES, { ...asked, town, postal_code: address.postal_code ?? null, state: 'asking', expires_at: new Date(now + QUOTE_MS).toISOString() });
  await host.enqueue('askPrice', { quote_id: quote.id });
  return quote;
};

/** The courier's price for this very delivery, or a refusal: a price asked for a lighter cart or a nearer town is not it. */
async function quoted(host: Host, id: string, rate: Row, address: Row, locker_id: string | undefined, weight: number): Promise<number> {
  const q = await load(host, QUOTES, id, 'delivery_quote');
  const fits =
    q.state === 'ready' &&
    q.rate_id === rate.id &&
    Date.parse(String(q.expires_at)) > Date.now() &&
    (q.locker_id ?? undefined) === locker_id &&
    (locker_id !== undefined || (q.town_key === townKey(String(address.city ?? '')) && same(q.county, address.region))) &&
    n(q.weight) >= chargeable(weight);
  if (!fits) throw new ActionRefusal(409, 'delivery_quote', "This price is not for this delivery, or is no longer good: ask the courier's price again.");
  return n(q.price);
}

const checkout: ExtensionAction = async (input, host) => {
  const d = input as {
    customer_email: string;
    customer_name: string;
    billing_address?: Row;
    shipping_address?: Row;
    payment_method?: string;
    coupon_code?: string;
    locker_id?: string;
    shipping_rate_id?: string;
    quote_id?: string;
    notes?: string;
    session_id?: string;
    lines: Line[];
  } & Row;
  const address = addressOf(d);
  const locker = d.locker_id ? await load(host, LOCKERS, d.locker_id, 'locker') : null;
  if (locker && !yes(locker.is_active)) {
    throw new ActionRefusal(409, 'locker_gone', 'This locker is no longer in use: choose another.');
  }
  const { lines, currency, subtotal, weight, rateOf } = await priced(host, d.lines, address.country ? address : (d.billing_address ?? {}));
  const discount = d.coupon_code ? await redeem(host, d.coupon_code, subtotal) : 0;
  // A discount given at the sale lowers the taxed amount (Cod fiscal art. 286 (4) a): each line bears its share.
  const paid = subtotal > 0 ? 1 - discount / subtotal : 1;
  const goods_tax = lines.reduce((s, l) => s + round2((l.net * paid * l.tax_rate) / 100), 0);

  let shipping_cost = 0;
  let shipping_zone_id: unknown = null;
  let courier: unknown = null;
  if (d.shipping_rate_id) {
    const { rate, zone } = await rateFor(host, d.shipping_rate_id, address);
    if (locker && rate.type === 'courier' && locker.courier !== rate.courier) throw lockerOfAnother(locker, rate);
    if (rate.type === 'weight') {
      // A rate by weight is for the parcels between its bounds; an open bound does not count.
      if ((rate.min_weight != null && weight < n(rate.min_weight)) || (rate.max_weight != null && weight > n(rate.max_weight))) {
        throw new ActionRefusal(409, 'shipping_rate_weight', `${rate.name} is not for a parcel of ${round2(weight)}.`);
      }
    }
    const free = ['free_above', 'courier'].includes(String(rate.type)) && rate.free_above_amount != null && subtotal >= n(rate.free_above_amount);
    // Where the courier was not asked, or did not answer, the rate's own price stands.
    const price = rate.type === 'courier' && d.quote_id ? await quoted(host, d.quote_id, rate, address, d.locker_id, weight) : n(rate.price);
    shipping_cost = free ? 0 : round2(price);
    if (rate.type === 'courier') courier = rate.courier;
    shipping_zone_id = zone.id;
  }

  const tax_amount = round2(goods_tax + round2((shipping_cost * (rateOf('shipping') ?? 0)) / 100));
  const order = await host.collections.insert(ORDERS, {
    order_number: await nextNumber(host),
    customer_email: d.customer_email,
    customer_name: d.customer_name,
    payment_method: d.payment_method ?? null,
    currency,
    subtotal,
    shipping_cost,
    tax_amount,
    discount,
    total: round2(Math.max(0, subtotal - discount + tax_amount + shipping_cost)),
    billing_address: d.billing_address ?? {},
    shipping_address: address,
    coupon_code: d.coupon_code ?? null,
    shipping_zone_id,
    locker_id: d.locker_id ?? null,
    courier,
    notes: d.notes ?? null,
  });
  for (const l of lines) {
    const name = l.v ? `${l.p.name} (${l.v.name})` : String(l.p.name);
    await host.collections.insert(ITEMS, {
      order_id: order.id,
      product_id: l.p.id,
      variant_id: l.v?.id ?? null,
      product_name: l.p.name,
      sku: l.shared.sku ?? null,
      quantity: l.quantity,
      unit_price: l.unit_price,
      tax_rate: l.tax_rate,
      total: l.net,
    });
    const guarded = yes(l.p.track_stock) && !yes(l.p.allow_backorder);
    if (l.v) await takeStock(host, VARIANTS, String(l.v.id), l.quantity, guarded, name);
    else await takeStock(host, PRODUCTS, String(l.p.id), l.quantity, guarded, name);
  }
  if (d.session_id) {
    const cart = await first(host, CARTS, { session_id: d.session_id });
    if (cart && !cart.recovered_at) await host.collections.update(CARTS, String(cart.id), { recovered_at: new Date().toISOString() });
  }
  return order;
};

/**
 * Whoever ordered, kept as a partner: the one picked, or the one with the
 * order's e-mail address, or a new one made from the order. The other orders of
 * that address follow. A purchase does not do this by itself, so a storefront
 * needs no right on partners and cannot learn who is one.
 */
const linkCustomer: ExtensionAction = async (input, host) => {
  const d = input as { id: string; customer_id?: string };
  const o = await load(host, ORDERS, d.id, 'order');
  let partner = d.customer_id ? await load(host, PARTNERS, d.customer_id, 'customer') : null;
  if (!partner) {
    const res = await host.collections.list(PARTNERS, { filter: { email: o.customer_email }, limit: 2, count: 'none' });
    const known = (res.records as Row[]) ?? [];
    if (known.length > 1) throw new ActionRefusal(409, 'which_customer', `More than one partner has the address ${o.customer_email}: pick one.`);
    const bill = (o.billing_address ?? {}) as Row;
    const at = (bill.city || bill.street ? bill : (o.shipping_address ?? {})) as Row;
    const country = String(at.country ?? 'RO').trim().toUpperCase();
    partner =
      known[0] ??
      (await host.collections.insert(PARTNERS, {
        name: o.customer_name,
        type: 'individual',
        is_customer: true,
        email: o.customer_email,
        address: at.street ?? null,
        city: at.city ?? null,
        county: at.region ?? null,
        ...(/^[A-Z]{2}$/.test(country) && { country }),
      }));
  }
  for (const other of await all(host, ORDERS, { customer_email: o.customer_email })) {
    if (other.id !== o.id && !other.customer_id) await host.collections.update(ORDERS, String(other.id), { customer_id: partner.id });
  }
  return host.collections.update(ORDERS, d.id, { customer_id: partner.id });
};

/** Which status an order may be in to reach the next one. */
const BEFORE: Record<string, string[]> = {
  processing: ['pending'],
  shipped: ['pending', 'processing'],
  delivered: ['shipped'],
  cancelled: ['pending', 'processing'],
};

/** Write `patch` only if the order is still in one of `from`: a step taken twice acts once. */
const step = (host: Host, id: string, from: string[], patch: Row) =>
  host.collections.update(ORDERS, id, patch, { expect: { status: from } }).catch((err) => {
    throw busy(err) ? new ActionRefusal(409, 'order_status', 'The order is not at a step that allows this.') : err;
  });

/** The order moves on: taken into work, sent, delivered. */
const advanceOrder: ExtensionAction = async (input, host) => {
  const d = input as { id: string; status: 'processing' | 'shipped' | 'delivered'; tracking_number?: string };
  const order = await load(host, ORDERS, d.id, 'order');
  const moved = await step(host, d.id, BEFORE[d.status], { status: d.status, ...(d.tracking_number ? { tracking_number: d.tracking_number } : {}) });
  if (d.status === 'shipped') await goodsOut(host, order);
  return moved;
};

/** The order's money came in another way than by card here: in cash, by a transfer, or from a courier that does not say so surely. */
const recordPaid: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const order = await load(host, ORDERS, id, 'order');
  if (order.payment_status !== 'unpaid' || order.status === 'cancelled' || order.status === 'refunded') throw new ActionRefusal(409, 'order_paid', 'Only an order that waits for its money can be marked paid.');
  return host.collections.update(ORDERS, id, { payment_status: 'paid' }, { expect: { payment_status: ['unpaid'], status: [String(order.status)] } }).catch((err) => {
    throw busy(err) ? new ActionRefusal(409, 'order_paid', 'Only an order that waits for its money can be marked paid.') : err;
  });
};

/** An order that never left, or came back unpaid: its goods are back in stock and its coupon use is not counted. */
const cancelOrder: ExtensionAction = async (input, host) => {
  const d = input as { id: string };
  const order = await load(host, ORDERS, d.id, 'order');
  // One that left and came back unpaid is cancelled too; a paid one is refunded.
  const back = order.status === 'shipped' && order.payment_status === 'unpaid' && (await lastParcel(host, d.id))?.state === 'returned';
  const cancelled = await step(host, d.id, back ? ['shipped'] : BEFORE.cancelled, { status: 'cancelled' });
  await returnStock(host, order);
  if (order.coupon_code) await unredeem(host, order.coupon_code);
  return cancelled;
};

/**
 * Ask a card payment for an order: recorded here, opened at the provider by the
 * job `openPayment`, which writes on it the page where the buyer pays
 * (`pay_url`). Asking again while that page is open answers the same payment,
 * so a second press never makes a second one.
 */
const startPayment: ExtensionAction = async (input, host) => {
  const d = input as { order_id: string; provider: 'stripe' | 'netopia'; return_url?: string };
  if (d.return_url && !/^https?:\/\/[^/\s]/i.test(d.return_url)) {
    throw new ActionRefusal(400, 'return_url', 'The address to come back to starts with https://.');
  }
  await load(host, ORDERS, d.order_id, 'order');
  // Written as it is: two asks at once wait here for one another, and the second finds the first one's payment.
  const order = await host.collections
    .update(ORDERS, d.order_id, { payment_status: 'unpaid' }, { expect: { payment_status: ['unpaid'], status: ['pending', 'processing', 'shipped', 'delivered'] } })
    .catch((err) => {
      throw busy(err) ? new ActionRefusal(409, 'order_not_payable', 'The order is paid, cancelled or refunded.') : err;
    });
  if (n(order.total) <= 0) throw new ActionRefusal(409, 'nothing_to_pay', 'The order has nothing to pay.');
  const asked = await all(host, PAYMENTS, { order_id: d.order_id });
  const live = asked.find((p) => (p.state === 'starting' || p.state === 'open') && Date.parse(String(p.expires_at)) > Date.now());
  if (live) {
    if (live.provider === d.provider) return live;
    throw new ActionRefusal(409, 'payment_open', `A payment through ${live.provider} is open for this order until ${live.expires_at}.`);
  }
  const payment = await host.collections.insert(PAYMENTS, {
    order_id: d.order_id,
    provider: d.provider,
    // NETOPIA refuses an order number it has seen, so each try has its own.
    reference: `${order.order_number}-${asked.length + 1}`,
    amount: order.total,
    currency: order.currency,
    state: 'starting',
    return_url: d.return_url ?? null,
    expires_at: new Date(Date.now() + STARTING_MINUTES * 60_000).toISOString(),
  });
  await host.enqueue('openPayment', { payment_id: payment.id });
  return payment;
};

/** Ask Stripe now whether an open payment was made, without waiting for the next check. */
const checkPayment: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const payment = await load(host, PAYMENTS, id, 'payment');
  if (payment.provider !== 'stripe' || payment.state !== 'open') {
    throw new ActionRefusal(409, 'payment_state', 'Only an open Stripe payment can be asked about.');
  }
  await host.enqueue('checkPayments', { payment_id: id });
  return { id };
};

/** Start giving a payment back to the card: `refundPayment` does it, and says on the payment how it went. */
async function giveBack(host: Host, payment: Row) {
  await host.collections.update(PAYMENTS, String(payment.id), { state: 'refunding', error: null }, { expect: { state: ['paid'] } }).catch((err) => {
    throw busy(err) ? new ActionRefusal(409, 'payment_state', 'Only a payment that was made can be given back.') : err;
  });
  await host.enqueue('refundPayment', { payment_id: payment.id });
}

/** Give one card payment back: one made twice, one made for a cancelled order, or one whose refund failed. */
// NETOPIA's API has a call for it (`/operation/credit`), which its specification still marks as not available.
const returnPayment: ExtensionAction = async (input, host) => {
  const payment = await load(host, PAYMENTS, (input as { id: string }).id, 'payment');
  if (payment.provider !== 'stripe') throw new ActionRefusal(409, 'refund_at_provider', 'Give this money back in the NETOPIA account; the payment follows by itself.');
  await giveBack(host, payment);
  return { id: payment.id };
};

/** An order's parcel, the last one: one that came back may be sent again. */
async function lastParcel(host: Host, orderId: string): Promise<Row | undefined> {
  const { records } = await host.collections.list(PARCELS, { filter: { order_id: orderId }, sort: 'created_at', order: 'desc', limit: 1, count: 'none' });
  return (records as Row[])[0];
}

/** After this long, an AWB still being made is one whose run was lost. */
const MAKING_MS = 10 * 60_000;

/** What the order's goods weigh, by the weight of each product; a kilogram when they do not say. */
async function weigh(host: Host, items: Row[]): Promise<number> {
  let sum = 0;
  for (const i of items) {
    const v = i.variant_id ? await host.collections.read(VARIANTS, String(i.variant_id)) : null;
    const p = v?.weight == null && i.product_id ? await host.collections.read(PRODUCTS, String(i.product_id)) : null;
    sum += n(v?.weight ?? p?.weight) * n(i.quantity);
  }
  return sum > 0 ? sum : 1;
}

/** `enqueue`, with the place for a file the request handed, if it handed one. */
const enqueueLabelled = (host: Host, job: string, input: Row) =>
  host.enqueue(job, input, { files: true }).catch((err) => {
    if (/carried no \$files/.test(String((err as Error)?.message))) return host.enqueue(job, input);
    throw err;
  });

/**
 * Give an order to a courier: the parcel is recorded here, and the job
 * `makeAwb` makes its AWB. An order has one parcel under way, so a second
 * press answers the first one's. After a failure the same parcel is tried
 * again, under the same reference, by which the job finds an AWB made at a try
 * whose answer was lost.
 */
const sendParcel: ExtensionAction = async (input, host) => {
  const d = input as { order_id: string; courier?: CourierName; locker_id?: string; weight?: number; phone?: string; cash_on_delivery?: boolean };
  const order = await load(host, ORDERS, d.order_id, 'order');
  // Written as it is: two presses at once wait here for one another, and the second finds the first one's parcel.
  await step(host, d.order_id, ['pending', 'processing', 'shipped'], { status: order.status });
  const last = await lastParcel(host, d.order_id);
  const lost = last?.state === 'making' && Date.now() - Date.parse(String(last.updated_at)) > MAKING_MS;
  if (last && !lost && ['making', 'made', 'sent', 'delivered'].includes(String(last.state))) return last;

  const locker_id = d.locker_id ?? order.locker_id ?? null;
  const locker = locker_id ? await load(host, LOCKERS, String(locker_id), 'locker') : null;
  const courier = d.courier ?? ((locker?.courier ?? order.courier ?? undefined) as CourierName | undefined);
  if (!courier) throw new ActionRefusal(400, 'courier_needed', 'Choose the courier.');
  if (locker && locker.courier !== courier) {
    throw new ActionRefusal(409, 'locker_of_another', `The locker ${locker.name} is ${TITLES[locker.courier as CourierName]}'s: send it with them, or choose another locker.`);
  }
  if (last && last.courier !== courier && (lost || (last.state === 'failed' && last.unsure === true))) {
    throw new ActionRefusal(409, 'parcel_open', `The AWB at ${TITLES[last.courier as CourierName]} may have been made: try with them again, or look in their account, cancel it there and press "The AWB was cancelled" on the parcel.`);
  }

  const at = (order.shipping_address ?? {}) as Row;
  const phone = String(d.phone || at.phone || '').trim();
  const missing = [
    ...(phone ? [] : ['phone']),
    ...(locker ? [] : ['street', 'city', 'region'].filter((k) => !String(at[k] ?? '').trim())),
  ];
  if (missing.length) throw new ActionRefusal(409, 'address_incomplete', `The courier needs the buyer's ${missing.join(', ')}.`);
  if (abroad(at)) throw addressAbroad();

  let cod = 0;
  if (d.cash_on_delivery) {
    if (order.payment_status !== 'unpaid') throw new ActionRefusal(409, 'order_paid', 'The order is paid: there is nothing to collect.');
    if (order.currency !== 'RON') throw new ActionRefusal(409, 'cash_currency', 'Cash is collected only in RON.');
    cod = n(order.total);
  }
  await goodsOut(host, order);
  const items = await all(host, ITEMS, { order_id: d.order_id });
  const row = {
    courier,
    locker_id,
    phone,
    cod,
    weight: d.weight ?? (await weigh(host, items)),
    content: items.map((i) => `${n(i.quantity)} x ${i.product_name}`).join(', ').slice(0, 100),
    state: 'making',
    error: null,
  };
  const again = last && last.courier === courier && (lost || last.state === 'failed');
  const parcel = again
    ? await host.collections.update(PARCELS, String(last.id), { ...row, ...(lost ? { unsure: true } : {}), tries: n(last.tries) + 1 }, { expect: { state: [String(last.state)] } })
    : await host.collections.insert(PARCELS, {
        ...row,
        order_id: d.order_id,
        // Two shops with one contract, or a shop started again, both have an order 7: hence the tail, no other's.
        reference: `${order.order_number}-${crypto.randomUUID().slice(-12)}`.slice(-40),
        tries: 1,
      });
  await enqueueLabelled(host, 'makeAwb', { parcel_id: parcel.id, tries: n(parcel.tries) });
  return parcel;
};

const withAwb = async (host: Host, id: string) => {
  const parcel = await load(host, PARCELS, id, 'parcel');
  if (!parcel.awb) throw new ActionRefusal(409, 'parcel_state', 'The parcel has no AWB yet.');
  return parcel;
};

/** Bring the label from the courier, into the files of whoever asks (`$files.write`): a stored file is its uploader's. */
const getLabel: ExtensionAction = async (input, host) => {
  const parcel = await withAwb(host, (input as { id: string }).id);
  return { file: await host.enqueue('fetchLabel', { parcel_id: parcel.id }, { files: true }) };
};

const openLabel: ExtensionAction = async (input, host) => {
  const parcel = await withAwb(host, (input as { id: string }).id);
  if (!parcel.label) throw new ActionRefusal(409, 'no_label', 'Bring the label from the courier first.');
  return { file: String(parcel.label) };
};

/** Ask the courier now where a parcel is, without waiting for the next look. */
const checkParcel: ExtensionAction = async (input, host) => {
  const parcel = await withAwb(host, (input as { id: string }).id);
  await host.enqueue('followParcels', { parcel_id: parcel.id });
  return { id: parcel.id };
};

/** The AWB was cancelled in the courier's own account, so another may be made. */
const dropParcel: ExtensionAction = async (input, host) => {
  const { id } = input as { id: string };
  const parcel = await load(host, PARCELS, id, 'parcel');
  await host.collections.update(PARCELS, id, { state: 'cancelled', next_look_at: null }, { expect: { state: ['made', 'failed'] } }).catch((err) => {
    throw busy(err) ? new ActionRefusal(409, 'parcel_state', 'Only a parcel the courier has not taken yet can be dropped.') : err;
  });
  if (parcel.awb) await host.collections.update(ORDERS, String(parcel.order_id), { tracking_number: null });
  return { id };
};

/** How long a town's list of lockers is good for. */
const LOCKERS_MS = 24 * 3_600_000;

/** A courier's lockers in a town, for the buyer to choose from: read them in `ec_lockers` by `town_key`, once `ready`. */
const findLockers: ExtensionAction = async (input, host) => {
  const d = input as { courier: CourierName; town: string; county?: string };
  const town_key = townKey(d.town);
  if (!town_key) throw new ActionRefusal(400, 'town', 'Give the name of the town.');
  const { records } = await host.collections.list(LOCKERS, { filter: { courier: d.courier, town_key, is_active: true }, sort: 'seen_at', order: 'desc', limit: 1, count: 'none' });
  const ready = Date.now() - Date.parse(String((records as Row[])[0]?.seen_at)) < LOCKERS_MS;
  if (!ready) await host.enqueue('listLockers', { courier: d.courier, town: d.town, county: d.county ?? '' });
  return { courier: d.courier, town_key, ready };
};

/**
 * The customer's money went back. The goods return to stock only when they
 * came back sellable (`restock`); a cancelled order gave them back already.
 * What was paid by card through Stripe is given back to the card; any other
 * money is recorded here and paid back wherever the customer paid.
 */
const refundOrder: ExtensionAction = async (input, host) => {
  const d = input as { id: string; restock?: boolean };
  const order = await load(host, ORDERS, d.id, 'order');
  if (order.payment_status !== 'paid' && order.payment_status !== 'partial') {
    throw new ActionRefusal(409, 'order_unpaid', 'The order has no payment to return.');
  }
  if (order.status === 'refunded') throw new ActionRefusal(409, 'order_status', 'The order is already refunded.');
  const refunded = await step(host, d.id, [String(order.status)], { status: 'refunded', payment_status: 'refunded' });
  if (d.restock && order.status !== 'cancelled') await returnStock(host, order);
  for (const p of await all(host, PAYMENTS, { order_id: d.id, state: 'paid' })) {
    if (p.provider === 'stripe') await giveBack(host, p);
    // Said on the payment, or the order reads as refunded and nobody gives the money back. NETOPIA's notice clears it.
    else await host.collections.update(PAYMENTS, String(p.id), { error: 'Not given back yet: do it in the NETOPIA account. This payment then follows by itself.' });
  }
  return refunded;
};

/** A shopper's cart, kept by session so an unfinished one can be followed up. */
const saveCart: ExtensionAction = async (input, host) => {
  const d = input as { session_id: string; customer_email?: string; customer_name?: string; items: unknown[]; subtotal: number };
  const patch = {
    items: d.items,
    subtotal: round2(d.subtotal),
    ...(d.customer_email ? { customer_email: d.customer_email } : {}),
    ...(d.customer_name ? { customer_name: d.customer_name } : {}),
  };
  const found = await first(host, CARTS, { session_id: d.session_id });
  const cart = found
    ? await host.collections.update(CARTS, String(found.id), patch)
    : // Two first saves of one session at once meet on its key; as for the series, the loser fails.
      await host.collections.insert(CARTS, { session_id: d.session_id, recovery_token: crypto.randomUUID().replaceAll('-', ''), ...patch });
  return { id: cart.id, recovery_token: cart.recovery_token };
};

/**
 * A review waits for moderation. It is a verified purchase when the caller can
 * read an order of that email, still standing, with this product among its
 * items; a caller who cannot read orders writes unverified reviews.
 */
const submitReview: ExtensionAction = async (input, host) => {
  const d = input as { product_id: string; customer_name: string; customer_email: string; rating: number; title?: string; body?: string; order_id?: string };
  await load(host, PRODUCTS, d.product_id, 'product');
  let verified = false;
  if (d.order_id) {
    const o = await host.collections.read(ORDERS, d.order_id).catch(unreadable);
    verified =
      !!o &&
      String(o.customer_email).toLowerCase() === d.customer_email.toLowerCase() &&
      o.status !== 'cancelled' &&
      o.status !== 'refunded' &&
      !!(await first(host, ITEMS, { order_id: d.order_id, product_id: d.product_id }).catch(unreadable));
  }
  return host.collections.insert(REVIEWS, {
    product_id: d.product_id,
    customer_name: d.customer_name,
    customer_email: d.customer_email,
    rating: d.rating,
    title: d.title ?? null,
    body: d.body ?? null,
    order_id: verified ? d.order_id : null,
    is_verified_purchase: verified,
  });
};

/** Approve or reject a review; the product's rating is its approved reviews', recounted with it. */
const moderateReview: ExtensionAction = async (input, host) => {
  const d = input as { id: string; status: 'approved' | 'rejected' };
  const review = await load(host, REVIEWS, d.id, 'review');
  // The product's row first: a second moderation of the same product waits here,
  // then counts this one's approval instead of writing over it.
  const product = await load(host, PRODUCTS, String(review.product_id), 'product');
  await host.collections.update(PRODUCTS, String(product.id), { review_count: n(product.review_count) });
  const updated = await host.collections.update(REVIEWS, d.id, { status: d.status });
  const approved = await all(host, REVIEWS, { product_id: review.product_id, status: 'approved' });
  await host.collections.update(PRODUCTS, String(review.product_id), {
    avg_rating: approved.length ? round2(approved.reduce((s, r) => s + n(r.rating), 0) / approved.length) : null,
    review_count: approved.length,
  });
  return updated;
};

export const storeActions: Record<string, ExtensionAction> = {
  listProduct,
  checkout,
  advanceOrder,
  recordPaid,
  linkCustomer,
  cancelOrder,
  refundOrder,
  startPayment,
  checkPayment,
  returnPayment,
  sendParcel,
  getLabel,
  openLabel,
  checkParcel,
  dropParcel,
  findLockers,
  askDeliveryPrice,
  saveCart,
  submitReview,
  moderateReview,
};
