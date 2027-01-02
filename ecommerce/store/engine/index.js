// @bun
// /zveltio-extension/packages/sdk/src/extension/action-refusal.ts
var ACTION_REFUSAL = Symbol.for("zveltio.extension.action-refusal");

class ActionRefusal extends Error {
  status;
  code;
  [ACTION_REFUSAL] = true;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = "ActionRefusal";
  }
}
// /zveltio-extension/packages/sdk/src/extension/reserved-paths.ts
var RESERVED_PATH_SEGMENTS = Object.freeze([
  "api",
  "ext",
  "files",
  "health",
  "metrics",
  "admin",
  "app",
  "auth",
  "_app",
  "_server",
  ".well-known",
  "robots.txt",
  "sitemap.xml"
]);
// engine/payments.ts
var PAYMENTS = "ec_payments";
var PAYMENT_SETTINGS = "ec_payment_settings";
var STARTING_MINUTES = 5;
var WHOLE = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF"]);
function sessionOutcome(session) {
  const intent = typeof session.payment_intent === "string" ? { intent_id: session.payment_intent } : {};
  if (session.payment_status === "paid")
    return { state: "paid", ...intent };
  return session.status === "expired" ? { state: "expired" } : null;
}
function netopiaOutcome(status) {
  switch (Number(status)) {
    case 3:
    case 5:
      return "paid";
    case 8:
    case 17:
      return "refunded";
    case 4:
    case 11:
    case 12:
    case 13:
      return "failed";
    case 23:
      return "expired";
    default:
      return null;
  }
}

// engine/couriers.ts
var PARCELS = "ec_parcels";
var LOCKERS = "ec_lockers";
var QUOTES = "ec_delivery_quotes";
function townKey(name) {
  const plain = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return /^(bucuresti)?(sector(ul)?[1-6])?$/.test(plain) && plain ? "bucuresti" : plain;
}
var FAN_BACK = new Set(["S6", "S7", "S15", "S16", "S33", "S43"]);
var TITLES = { sameday: "Sameday", cargus: "Cargus", fancourier: "FAN Courier" };

// engine/actions.ts
var SHARED = "products";
var PARTNERS = "partners";
var PRODUCTS = "ec_products";
var VARIANTS = "ec_product_variants";
var ORDERS = "ec_orders";
var SERIES = "ec_order_series";
var CARTS = "ec_abandoned_carts";
var ITEMS = "ec_order_items";
var REVIEWS = "ec_product_reviews";
var PAGE = 500;
var TRIES = 5;
var n = (v) => Number(v ?? 0);
var round2 = (v) => Math.round(v * 100) / 100;
var busy = (err) => err.code === "precondition_failed";
var yes = (v) => v === true || v === "true";
var unreadable = (err) => {
  if (err.status === 403)
    return null;
  throw err;
};
async function load(host, collection, id, what) {
  const row = await host.collections.read(collection, id);
  if (!row)
    throw new ActionRefusal(404, `${what}_not_found`, `No such ${what}.`);
  return row;
}
async function all(host, collection, filter) {
  const out = [];
  for (let page = 1;; page++) {
    const res = await host.collections.list(collection, { filter, limit: PAGE, page, sort: "id", count: "none" });
    const recs = res.records ?? [];
    out.push(...recs);
    if (recs.length < PAGE)
      return out;
  }
}
async function first(host, collection, filter) {
  const res = await host.collections.list(collection, { filter, limit: 1, count: "none" });
  return (res.records ?? [])[0] ?? null;
}
async function nextNumber(host) {
  for (let attempt = 0;attempt < TRIES; attempt++) {
    const s = await first(host, SERIES, {}) ?? await host.collections.insert(SERIES, {});
    const next = n(s.next_number);
    try {
      await host.collections.update(SERIES, String(s.id), { next_number: next + 1 }, { expect: { next_number: [String(s.next_number)] } });
    } catch (err) {
      if (busy(err))
        continue;
      throw err;
    }
    return `ORD-${String(next).padStart(6, "0")}`;
  }
  throw new ActionRefusal(409, "series_busy", "The series is being used by other requests; try again.");
}
async function takeStock(host, collection, id, qty, guarded, name) {
  for (let attempt = 0;attempt < TRIES; attempt++) {
    const row = await load(host, collection, id, collection === VARIANTS ? "variant" : "product");
    const left = n(row.stock_qty);
    if (guarded && left < qty)
      throw new ActionRefusal(409, "insufficient_stock", `Insufficient stock for ${name}.`);
    try {
      return await host.collections.update(collection, id, { stock_qty: left - qty }, { expect: { stock_qty: [String(row.stock_qty)] } });
    } catch (err) {
      if (!busy(err))
        throw err;
    }
  }
  throw new ActionRefusal(409, "stock_busy", `The stock of ${name} is being changed by other requests; try again.`);
}
async function redeem(host, code, subtotal) {
  const invalid = () => new ActionRefusal(409, "coupon_invalid", `The coupon ${code} does not apply to this order.`);
  for (let attempt = 0;attempt < TRIES; attempt++) {
    const c = await first(host, "ec_coupons", { code });
    const now = Date.now();
    if (!c || !yes(c.is_active) || c.valid_from && Date.parse(String(c.valid_from)) > now || c.valid_until && Date.parse(String(c.valid_until)) <= now || c.max_uses != null && n(c.used_count) >= n(c.max_uses) || c.min_order_amount != null && subtotal < n(c.min_order_amount)) {
      throw invalid();
    }
    try {
      await host.collections.update("ec_coupons", String(c.id), { used_count: n(c.used_count) + 1 }, { expect: { used_count: [String(c.used_count)] } });
    } catch (err) {
      if (busy(err))
        continue;
      throw err;
    }
    return c.type === "percent" ? round2(subtotal * Math.min(n(c.value), 100) / 100) : Math.min(n(c.value), subtotal);
  }
  throw new ActionRefusal(409, "coupon_busy", "The coupon is being used by other requests; try again.");
}
var movedAs = (order) => `shop:${order.order_number}`;
async function inventory(host, action, input) {
  if (!host.actions)
    return null;
  return host.actions.run("operations/inventory", action, input).catch((err) => {
    if (err.status === 404 && err.code === "not_found")
      return null;
    throw err;
  });
}
async function goodsOut(host, order) {
  if (order.goods_out_at)
    return;
  const lines = [];
  for (const i of await all(host, ITEMS, { order_id: order.id })) {
    const [collection, id] = i.variant_id ? [VARIANTS, i.variant_id] : [PRODUCTS, i.product_id];
    const sold = id ? await host.collections.read(collection, String(id)) : null;
    if (yes(sold?.in_warehouse))
      lines.push({ product_id: String(sold?.variant_id ?? sold?.product_id), quantity: n(i.quantity) });
  }
  const out = lines.length ? await inventory(host, "takeOut", { reference: movedAs(order), lines }) : null;
  if (n(out?.moved))
    await host.collections.update(ORDERS, String(order.id), { goods_out_at: new Date().toISOString() });
}
async function returnStock(host, order) {
  const orderId = String(order.id);
  if (order.goods_out_at)
    await inventory(host, "putBack", { reference: movedAs(order) });
  for (const i of await all(host, ITEMS, { order_id: orderId })) {
    const [collection, id] = i.variant_id ? [VARIANTS, i.variant_id] : [PRODUCTS, i.product_id];
    if (id)
      await takeStock(host, collection, String(id), -n(i.quantity), false, String(i.product_name));
  }
}
async function unredeem(host, code) {
  for (let attempt = 0;attempt < TRIES; attempt++) {
    const c = await first(host, "ec_coupons", { code });
    if (!c || !n(c.used_count))
      return;
    try {
      await host.collections.update("ec_coupons", String(c.id), { used_count: n(c.used_count) - 1 }, { expect: { used_count: [String(c.used_count)] } });
      return;
    } catch (err) {
      if (!busy(err))
        throw err;
    }
  }
  throw new ActionRefusal(409, "coupon_busy", "The coupon is being used by other requests; try again.");
}
var UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function variantOf(host, key) {
  if (UUID.test(key))
    return host.collections.read(VARIANTS, key);
  const shared = await first(host, SHARED, { sku: key });
  return shared ? first(host, VARIANTS, { variant_id: shared.id }) : null;
}
async function listingOf(host, key) {
  if (UUID.test(key))
    return host.collections.read(PRODUCTS, key);
  const shared = await first(host, SHARED, { sku: key });
  return shared ? first(host, PRODUCTS, { product_id: shared.id }) : null;
}
var same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
var ADDRESS = ["phone", "street", "city", "region", "postal_code", "country"];
async function taxRates(host, address) {
  const country = address.country;
  const rules = country ? (await all(host, "ec_tax_rules", { is_active: true })).filter((r) => same(r.country, country) && (!r.region || same(r.region, address.region))) : [];
  return (kind) => {
    const weigh = (r) => (r.region ? 2 : 0) + (r.applies_to === kind ? 1 : 0);
    const fit = rules.filter((r) => r.applies_to === kind || r.applies_to === "all" && kind !== "shipping").sort((a, b) => weigh(b) - weigh(a));
    return fit.length ? n(fit[0].rate) : null;
  };
}
var slugOf = (name) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
var listProduct = async (input, host) => {
  const d = input;
  const p = await load(host, SHARED, d.product_id, "product");
  if (await first(host, PRODUCTS, { product_id: p.id }))
    throw new ActionRefusal(409, "already_listed", `${p.name} is in the shop already.`);
  const base = slugOf(String(p.name)) || "product";
  let slug = base;
  for (let i = 2;await first(host, PRODUCTS, { slug }); i++)
    slug = `${base}-${i}`;
  const price = d.price ?? n(p.sale_price);
  const listing = await host.collections.insert(PRODUCTS, {
    product_id: p.id,
    name: p.name,
    slug,
    description: p.description ?? null,
    price,
    images: p.image_url ? [p.image_url] : []
  });
  let sort_order = 0;
  for (const v of await all(host, SHARED, { variant_of: p.id, is_active: true })) {
    if (await first(host, PRODUCTS, { product_id: v.id }) || await first(host, VARIANTS, { variant_id: v.id }))
      continue;
    await host.collections.insert(VARIANTS, {
      product_id: listing.id,
      variant_id: v.id,
      name: v.name,
      price: n(v.sale_price) && n(v.sale_price) !== price ? n(v.sale_price) : null,
      image_url: v.image_url ?? null,
      sort_order: sort_order++
    });
  }
  return listing;
};
async function priced(host, bought, address) {
  const rateOf = await taxRates(host, address);
  const lines = [];
  for (const l of bought) {
    const named = l.variant_id ?? (UUID.test(l.product_id) ? null : l.product_id);
    const v = named ? await variantOf(host, named) : null;
    const p = await listingOf(host, v && !l.variant_id ? String(v.product_id) : l.product_id);
    const shared = p?.status === "active" ? await host.collections.read(SHARED, String(v?.variant_id ?? p.product_id)) : null;
    if (!p || !shared || !yes(shared.is_active))
      throw new ActionRefusal(404, "product_not_found", `No product ${l.product_id} for sale.`);
    if (l.variant_id && !v || v && (v.product_id !== p.id || !yes(v.is_active))) {
      throw new ActionRefusal(404, "variant_not_found", `No variant ${named} of ${p.name}.`);
    }
    const unit_price = n(v?.price ?? p.price);
    const net = round2(unit_price * l.quantity);
    const tax_rate = rateOf(p.digital_file_url ? "digital" : "physical") ?? n(shared.tax_rate);
    lines.push({ ...l, p, shared, v, unit_price, net, tax_rate });
  }
  const currency = String(lines[0].shared.currency ?? "RON");
  if (lines.some((l) => String(l.shared.currency ?? "RON") !== currency)) {
    throw new ActionRefusal(409, "mixed_currencies", "The products of one order are priced in one currency.");
  }
  const subtotal = round2(lines.reduce((s, l) => s + l.net, 0));
  return { lines, currency, subtotal, rateOf, weight: lines.reduce((s, l) => s + n(l.v?.weight ?? l.p.weight) * l.quantity, 0) };
}
async function rateFor(host, id, address) {
  const rate = await host.collections.read("ec_shipping_rates", id);
  const zone = rate ? await host.collections.read("ec_shipping_zones", String(rate.zone_id)) : null;
  if (!rate || !zone || !yes(rate.is_active) || !yes(zone.is_active)) {
    throw new ActionRefusal(404, "shipping_rate_not_found", "No such shipping rate.");
  }
  for (const [part, listed] of [["country", zone.countries], ["region", zone.regions]]) {
    const names = (listed ?? []).filter((x) => x.trim());
    if (address[part] && names.length && !names.some((x) => same(x, address[part]))) {
      throw new ActionRefusal(409, `shipping_zone_${part}`, `${rate.name} does not ship to ${String(address[part])}.`);
    }
  }
  return { rate, zone };
}
var abroad = (at) => !/^(ro|rou|rom[a\u00E2]nia)?$/i.test(String(at.country ?? "").trim());
var addressAbroad = () => new ActionRefusal(409, "address_abroad", "These couriers are asked only for deliveries in Romania.");
var lockerOfAnother = (locker, rate) => new ActionRefusal(409, "locker_of_another", `The locker ${locker.name} is not of the courier of ${rate.name}.`);
var QUOTE_MS = 6 * 3600000;
var ASKING_MS = 2 * 60000;
function addressOf(d) {
  const address = { ...d.shipping_address };
  for (const k of ADDRESS)
    if (d[`shipping_${k}`])
      address[k] = d[`shipping_${k}`];
  return address;
}
var chargeable = (weight) => Math.ceil((weight > 0 ? weight : 1) * 10 - 0.000000001) / 10;
var askDeliveryPrice = async (input, host) => {
  const d = input;
  const address = addressOf(d);
  const { rate } = await rateFor(host, d.shipping_rate_id, address);
  if (rate.type !== "courier" || !rate.courier)
    throw new ActionRefusal(409, "rate_not_courier", `${rate.name} has a price of its own: no courier is asked for it.`);
  const locker = d.locker_id ? await load(host, LOCKERS, d.locker_id, "locker") : null;
  if (locker && locker.courier !== rate.courier)
    throw lockerOfAnother(locker, rate);
  if (abroad(address))
    throw addressAbroad();
  const town = String(address.city ?? locker?.town ?? "").trim();
  const town_key = townKey(town);
  if (!town_key || town_key !== "bucuresti" && !String(address.region ?? "").trim())
    throw new ActionRefusal(409, "address_incomplete", "The courier needs the buyer's town and county.");
  const { currency, subtotal, weight } = await priced(host, d.lines, address);
  if (currency !== "RON")
    throw new ActionRefusal(409, "courier_currency", "The couriers give their prices in RON.");
  const asked = {
    rate_id: rate.id,
    courier: rate.courier,
    locker_id: locker?.id ?? null,
    town_key,
    county: String(address.region ?? "").trim(),
    weight: chargeable(weight),
    cod: d.cash_on_delivery ? subtotal : 0
  };
  const { records } = await host.collections.list(QUOTES, { filter: { rate_id: rate.id, town_key }, sort: "created_at", order: "desc", limit: 50, count: "none" });
  const now = Date.now();
  const known = records.find((q) => (q.state === "ready" ? Date.parse(String(q.expires_at)) > now : q.state === "asking" && Date.parse(String(q.created_at)) > now - ASKING_MS) && (q.locker_id ?? null) === asked.locker_id && same(q.county, asked.county) && n(q.weight) === asked.weight && n(q.cod) === asked.cod);
  if (known)
    return known;
  const quote = await host.collections.insert(QUOTES, { ...asked, town, postal_code: address.postal_code ?? null, state: "asking", expires_at: new Date(now + QUOTE_MS).toISOString() });
  await host.enqueue("askPrice", { quote_id: quote.id });
  return quote;
};
async function quoted(host, id, rate, address, locker_id, weight) {
  const q = await load(host, QUOTES, id, "delivery_quote");
  const fits = q.state === "ready" && q.rate_id === rate.id && Date.parse(String(q.expires_at)) > Date.now() && (q.locker_id ?? undefined) === locker_id && (locker_id !== undefined || q.town_key === townKey(String(address.city ?? "")) && same(q.county, address.region)) && n(q.weight) >= chargeable(weight);
  if (!fits)
    throw new ActionRefusal(409, "delivery_quote", "This price is not for this delivery, or is no longer good: ask the courier's price again.");
  return n(q.price);
}
var checkout = async (input, host) => {
  const d = input;
  const address = addressOf(d);
  const locker = d.locker_id ? await load(host, LOCKERS, d.locker_id, "locker") : null;
  if (locker && !yes(locker.is_active)) {
    throw new ActionRefusal(409, "locker_gone", "This locker is no longer in use: choose another.");
  }
  const { lines, currency, subtotal, weight, rateOf } = await priced(host, d.lines, address.country ? address : d.billing_address ?? {});
  const discount = d.coupon_code ? await redeem(host, d.coupon_code, subtotal) : 0;
  const paid = subtotal > 0 ? 1 - discount / subtotal : 1;
  const goods_tax = lines.reduce((s, l) => s + round2(l.net * paid * l.tax_rate / 100), 0);
  let shipping_cost = 0;
  let shipping_zone_id = null;
  let courier = null;
  if (d.shipping_rate_id) {
    const { rate, zone } = await rateFor(host, d.shipping_rate_id, address);
    if (locker && rate.type === "courier" && locker.courier !== rate.courier)
      throw lockerOfAnother(locker, rate);
    if (rate.type === "weight") {
      if (rate.min_weight != null && weight < n(rate.min_weight) || rate.max_weight != null && weight > n(rate.max_weight)) {
        throw new ActionRefusal(409, "shipping_rate_weight", `${rate.name} is not for a parcel of ${round2(weight)}.`);
      }
    }
    const free = ["free_above", "courier"].includes(String(rate.type)) && rate.free_above_amount != null && subtotal >= n(rate.free_above_amount);
    const price = rate.type === "courier" && d.quote_id ? await quoted(host, d.quote_id, rate, address, d.locker_id, weight) : n(rate.price);
    shipping_cost = free ? 0 : round2(price);
    if (rate.type === "courier")
      courier = rate.courier;
    shipping_zone_id = zone.id;
  }
  const tax_amount = round2(goods_tax + round2(shipping_cost * (rateOf("shipping") ?? 0) / 100));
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
    notes: d.notes ?? null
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
      total: l.net
    });
    const guarded = yes(l.p.track_stock) && !yes(l.p.allow_backorder);
    if (l.v)
      await takeStock(host, VARIANTS, String(l.v.id), l.quantity, guarded, name);
    else
      await takeStock(host, PRODUCTS, String(l.p.id), l.quantity, guarded, name);
  }
  if (d.session_id) {
    const cart = await first(host, CARTS, { session_id: d.session_id });
    if (cart && !cart.recovered_at)
      await host.collections.update(CARTS, String(cart.id), { recovered_at: new Date().toISOString() });
  }
  return order;
};
var linkCustomer = async (input, host) => {
  const d = input;
  const o = await load(host, ORDERS, d.id, "order");
  let partner = d.customer_id ? await load(host, PARTNERS, d.customer_id, "customer") : null;
  if (!partner) {
    const res = await host.collections.list(PARTNERS, { filter: { email: o.customer_email }, limit: 2, count: "none" });
    const known = res.records ?? [];
    if (known.length > 1)
      throw new ActionRefusal(409, "which_customer", `More than one partner has the address ${o.customer_email}: pick one.`);
    const bill = o.billing_address ?? {};
    const at = bill.city || bill.street ? bill : o.shipping_address ?? {};
    const country = String(at.country ?? "RO").trim().toUpperCase();
    partner = known[0] ?? await host.collections.insert(PARTNERS, {
      name: o.customer_name,
      type: "individual",
      is_customer: true,
      email: o.customer_email,
      address: at.street ?? null,
      city: at.city ?? null,
      county: at.region ?? null,
      .../^[A-Z]{2}$/.test(country) && { country }
    });
  }
  for (const other of await all(host, ORDERS, { customer_email: o.customer_email })) {
    if (other.id !== o.id && !other.customer_id)
      await host.collections.update(ORDERS, String(other.id), { customer_id: partner.id });
  }
  return host.collections.update(ORDERS, d.id, { customer_id: partner.id });
};
var BEFORE = {
  processing: ["pending"],
  shipped: ["pending", "processing"],
  delivered: ["shipped"],
  cancelled: ["pending", "processing"]
};
var step = (host, id, from, patch) => host.collections.update(ORDERS, id, patch, { expect: { status: from } }).catch((err) => {
  throw busy(err) ? new ActionRefusal(409, "order_status", "The order is not at a step that allows this.") : err;
});
var advanceOrder = async (input, host) => {
  const d = input;
  const order = await load(host, ORDERS, d.id, "order");
  const moved = await step(host, d.id, BEFORE[d.status], { status: d.status, ...d.tracking_number ? { tracking_number: d.tracking_number } : {} });
  if (d.status === "shipped")
    await goodsOut(host, order);
  return moved;
};
var recordPaid = async (input, host) => {
  const { id } = input;
  const order = await load(host, ORDERS, id, "order");
  if (order.payment_status !== "unpaid" || order.status === "cancelled" || order.status === "refunded")
    throw new ActionRefusal(409, "order_paid", "Only an order that waits for its money can be marked paid.");
  return host.collections.update(ORDERS, id, { payment_status: "paid" }, { expect: { payment_status: ["unpaid"], status: [String(order.status)] } }).catch((err) => {
    throw busy(err) ? new ActionRefusal(409, "order_paid", "Only an order that waits for its money can be marked paid.") : err;
  });
};
var cancelOrder = async (input, host) => {
  const d = input;
  const order = await load(host, ORDERS, d.id, "order");
  const back = order.status === "shipped" && order.payment_status === "unpaid" && (await lastParcel(host, d.id))?.state === "returned";
  const cancelled = await step(host, d.id, back ? ["shipped"] : BEFORE.cancelled, { status: "cancelled" });
  await returnStock(host, order);
  if (order.coupon_code)
    await unredeem(host, order.coupon_code);
  return cancelled;
};
var startPayment = async (input, host) => {
  const d = input;
  if (d.return_url && !/^https?:\/\/[^/\s]/i.test(d.return_url)) {
    throw new ActionRefusal(400, "return_url", "The address to come back to starts with https://.");
  }
  await load(host, ORDERS, d.order_id, "order");
  const order = await host.collections.update(ORDERS, d.order_id, { payment_status: "unpaid" }, { expect: { payment_status: ["unpaid"], status: ["pending", "processing", "shipped", "delivered"] } }).catch((err) => {
    throw busy(err) ? new ActionRefusal(409, "order_not_payable", "The order is paid, cancelled or refunded.") : err;
  });
  if (n(order.total) <= 0)
    throw new ActionRefusal(409, "nothing_to_pay", "The order has nothing to pay.");
  const asked = await all(host, PAYMENTS, { order_id: d.order_id });
  const live = asked.find((p) => (p.state === "starting" || p.state === "open") && Date.parse(String(p.expires_at)) > Date.now());
  if (live) {
    if (live.provider === d.provider)
      return live;
    throw new ActionRefusal(409, "payment_open", `A payment through ${live.provider} is open for this order until ${live.expires_at}.`);
  }
  const payment = await host.collections.insert(PAYMENTS, {
    order_id: d.order_id,
    provider: d.provider,
    reference: `${order.order_number}-${asked.length + 1}`,
    amount: order.total,
    currency: order.currency,
    state: "starting",
    return_url: d.return_url ?? null,
    expires_at: new Date(Date.now() + STARTING_MINUTES * 60000).toISOString()
  });
  await host.enqueue("openPayment", { payment_id: payment.id });
  return payment;
};
var checkPayment = async (input, host) => {
  const { id } = input;
  const payment = await load(host, PAYMENTS, id, "payment");
  if (payment.provider !== "stripe" || payment.state !== "open") {
    throw new ActionRefusal(409, "payment_state", "Only an open Stripe payment can be asked about.");
  }
  await host.enqueue("checkPayments", { payment_id: id });
  return { id };
};
async function giveBack(host, payment) {
  await host.collections.update(PAYMENTS, String(payment.id), { state: "refunding", error: null }, { expect: { state: ["paid"] } }).catch((err) => {
    throw busy(err) ? new ActionRefusal(409, "payment_state", "Only a payment that was made can be given back.") : err;
  });
  await host.enqueue("refundPayment", { payment_id: payment.id });
}
var returnPayment = async (input, host) => {
  const payment = await load(host, PAYMENTS, input.id, "payment");
  if (payment.provider !== "stripe")
    throw new ActionRefusal(409, "refund_at_provider", "Give this money back in the NETOPIA account; the payment follows by itself.");
  await giveBack(host, payment);
  return { id: payment.id };
};
async function lastParcel(host, orderId) {
  const { records } = await host.collections.list(PARCELS, { filter: { order_id: orderId }, sort: "created_at", order: "desc", limit: 1, count: "none" });
  return records[0];
}
var MAKING_MS = 10 * 60000;
async function weigh(host, items) {
  let sum = 0;
  for (const i of items) {
    const v = i.variant_id ? await host.collections.read(VARIANTS, String(i.variant_id)) : null;
    const p = v?.weight == null && i.product_id ? await host.collections.read(PRODUCTS, String(i.product_id)) : null;
    sum += n(v?.weight ?? p?.weight) * n(i.quantity);
  }
  return sum > 0 ? sum : 1;
}
var enqueueLabelled = (host, job, input) => host.enqueue(job, input, { files: true }).catch((err) => {
  if (/carried no \$files/.test(String(err?.message)))
    return host.enqueue(job, input);
  throw err;
});
var sendParcel = async (input, host) => {
  const d = input;
  const order = await load(host, ORDERS, d.order_id, "order");
  await step(host, d.order_id, ["pending", "processing", "shipped"], { status: order.status });
  const last = await lastParcel(host, d.order_id);
  const lost = last?.state === "making" && Date.now() - Date.parse(String(last.updated_at)) > MAKING_MS;
  if (last && !lost && ["making", "made", "sent", "delivered"].includes(String(last.state)))
    return last;
  const locker_id = d.locker_id ?? order.locker_id ?? null;
  const locker = locker_id ? await load(host, LOCKERS, String(locker_id), "locker") : null;
  const courier = d.courier ?? (locker?.courier ?? order.courier ?? undefined);
  if (!courier)
    throw new ActionRefusal(400, "courier_needed", "Choose the courier.");
  if (locker && locker.courier !== courier) {
    throw new ActionRefusal(409, "locker_of_another", `The locker ${locker.name} is ${TITLES[locker.courier]}'s: send it with them, or choose another locker.`);
  }
  if (last && last.courier !== courier && (lost || last.state === "failed" && last.unsure === true)) {
    throw new ActionRefusal(409, "parcel_open", `The AWB at ${TITLES[last.courier]} may have been made: try with them again, or look in their account, cancel it there and press "The AWB was cancelled" on the parcel.`);
  }
  const at = order.shipping_address ?? {};
  const phone = String(d.phone || at.phone || "").trim();
  const missing = [
    ...phone ? [] : ["phone"],
    ...locker ? [] : ["street", "city", "region"].filter((k) => !String(at[k] ?? "").trim())
  ];
  if (missing.length)
    throw new ActionRefusal(409, "address_incomplete", `The courier needs the buyer's ${missing.join(", ")}.`);
  if (abroad(at))
    throw addressAbroad();
  let cod = 0;
  if (d.cash_on_delivery) {
    if (order.payment_status !== "unpaid")
      throw new ActionRefusal(409, "order_paid", "The order is paid: there is nothing to collect.");
    if (order.currency !== "RON")
      throw new ActionRefusal(409, "cash_currency", "Cash is collected only in RON.");
    cod = n(order.total);
  }
  await goodsOut(host, order);
  const items = await all(host, ITEMS, { order_id: d.order_id });
  const row = {
    courier,
    locker_id,
    phone,
    cod,
    weight: d.weight ?? await weigh(host, items),
    content: items.map((i) => `${n(i.quantity)} x ${i.product_name}`).join(", ").slice(0, 100),
    state: "making",
    error: null
  };
  const again = last && last.courier === courier && (lost || last.state === "failed");
  const parcel = again ? await host.collections.update(PARCELS, String(last.id), { ...row, ...lost ? { unsure: true } : {}, tries: n(last.tries) + 1 }, { expect: { state: [String(last.state)] } }) : await host.collections.insert(PARCELS, {
    ...row,
    order_id: d.order_id,
    reference: `${order.order_number}-${crypto.randomUUID().slice(-12)}`.slice(-40),
    tries: 1
  });
  await enqueueLabelled(host, "makeAwb", { parcel_id: parcel.id, tries: n(parcel.tries) });
  return parcel;
};
var withAwb = async (host, id) => {
  const parcel = await load(host, PARCELS, id, "parcel");
  if (!parcel.awb)
    throw new ActionRefusal(409, "parcel_state", "The parcel has no AWB yet.");
  return parcel;
};
var getLabel = async (input, host) => {
  const parcel = await withAwb(host, input.id);
  return { file: await host.enqueue("fetchLabel", { parcel_id: parcel.id }, { files: true }) };
};
var openLabel = async (input, host) => {
  const parcel = await withAwb(host, input.id);
  if (!parcel.label)
    throw new ActionRefusal(409, "no_label", "Bring the label from the courier first.");
  return { file: String(parcel.label) };
};
var checkParcel = async (input, host) => {
  const parcel = await withAwb(host, input.id);
  await host.enqueue("followParcels", { parcel_id: parcel.id });
  return { id: parcel.id };
};
var dropParcel = async (input, host) => {
  const { id } = input;
  const parcel = await load(host, PARCELS, id, "parcel");
  await host.collections.update(PARCELS, id, { state: "cancelled", next_look_at: null }, { expect: { state: ["made", "failed"] } }).catch((err) => {
    throw busy(err) ? new ActionRefusal(409, "parcel_state", "Only a parcel the courier has not taken yet can be dropped.") : err;
  });
  if (parcel.awb)
    await host.collections.update(ORDERS, String(parcel.order_id), { tracking_number: null });
  return { id };
};
var LOCKERS_MS = 24 * 3600000;
var findLockers = async (input, host) => {
  const d = input;
  const town_key = townKey(d.town);
  if (!town_key)
    throw new ActionRefusal(400, "town", "Give the name of the town.");
  const { records } = await host.collections.list(LOCKERS, { filter: { courier: d.courier, town_key, is_active: true }, sort: "seen_at", order: "desc", limit: 1, count: "none" });
  const ready = Date.now() - Date.parse(String(records[0]?.seen_at)) < LOCKERS_MS;
  if (!ready)
    await host.enqueue("listLockers", { courier: d.courier, town: d.town, county: d.county ?? "" });
  return { courier: d.courier, town_key, ready };
};
var refundOrder = async (input, host) => {
  const d = input;
  const order = await load(host, ORDERS, d.id, "order");
  if (order.payment_status !== "paid" && order.payment_status !== "partial") {
    throw new ActionRefusal(409, "order_unpaid", "The order has no payment to return.");
  }
  if (order.status === "refunded")
    throw new ActionRefusal(409, "order_status", "The order is already refunded.");
  const refunded = await step(host, d.id, [String(order.status)], { status: "refunded", payment_status: "refunded" });
  if (d.restock && order.status !== "cancelled")
    await returnStock(host, order);
  for (const p of await all(host, PAYMENTS, { order_id: d.id, state: "paid" })) {
    if (p.provider === "stripe")
      await giveBack(host, p);
    else
      await host.collections.update(PAYMENTS, String(p.id), { error: "Not given back yet: do it in the NETOPIA account. This payment then follows by itself." });
  }
  return refunded;
};
var saveCart = async (input, host) => {
  const d = input;
  const patch = {
    items: d.items,
    subtotal: round2(d.subtotal),
    ...d.customer_email ? { customer_email: d.customer_email } : {},
    ...d.customer_name ? { customer_name: d.customer_name } : {}
  };
  const found = await first(host, CARTS, { session_id: d.session_id });
  const cart = found ? await host.collections.update(CARTS, String(found.id), patch) : await host.collections.insert(CARTS, { session_id: d.session_id, recovery_token: crypto.randomUUID().replaceAll("-", ""), ...patch });
  return { id: cart.id, recovery_token: cart.recovery_token };
};
var submitReview = async (input, host) => {
  const d = input;
  await load(host, PRODUCTS, d.product_id, "product");
  let verified = false;
  if (d.order_id) {
    const o = await host.collections.read(ORDERS, d.order_id).catch(unreadable);
    verified = !!o && String(o.customer_email).toLowerCase() === d.customer_email.toLowerCase() && o.status !== "cancelled" && o.status !== "refunded" && !!await first(host, ITEMS, { order_id: d.order_id, product_id: d.product_id }).catch(unreadable);
  }
  return host.collections.insert(REVIEWS, {
    product_id: d.product_id,
    customer_name: d.customer_name,
    customer_email: d.customer_email,
    rating: d.rating,
    title: d.title ?? null,
    body: d.body ?? null,
    order_id: verified ? d.order_id : null,
    is_verified_purchase: verified
  });
};
var moderateReview = async (input, host) => {
  const d = input;
  const review = await load(host, REVIEWS, d.id, "review");
  const product = await load(host, PRODUCTS, String(review.product_id), "product");
  await host.collections.update(PRODUCTS, String(product.id), { review_count: n(product.review_count) });
  const updated = await host.collections.update(REVIEWS, d.id, { status: d.status });
  const approved = await all(host, REVIEWS, { product_id: review.product_id, status: "approved" });
  await host.collections.update(PRODUCTS, String(review.product_id), {
    avg_rating: approved.length ? round2(approved.reduce((s, r) => s + n(r.rating), 0) / approved.length) : null,
    review_count: approved.length
  });
  return updated;
};
var storeActions = {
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
  moderateReview
};

// engine/signed.ts
import { createHash, createHmac, createPublicKey, timingSafeEqual, verify } from "crypto";
var TOLERANCE_SECONDS = 300;
function stripeSigned(header, body, secret, now = Date.now()) {
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1] ?? "";
  if (!/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > TOLERANCE_SECONDS)
    return false;
  const mac = createHmac("sha256", secret).update(`${t}.${body}`).digest();
  return parts.some(([k, v]) => {
    const given = k === "v1" ? Buffer.from(v ?? "", "hex") : null;
    return given?.length === mac.length && timingSafeEqual(given, mac);
  });
}
function netopiaSigned(token, body, s, now = Date.now()) {
  try {
    const [head, payload, signature] = token.split(".");
    if (!head || !payload || !signature)
      return false;
    const read = (part) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    if (read(head).alg !== "RS512")
      return false;
    const saved = String(s.netopia_public_key ?? "").trim();
    const key = createPublicKey(saved.startsWith("-----") ? saved : `-----BEGIN PUBLIC KEY-----
${saved}
-----END PUBLIC KEY-----`);
    if (!verify("sha512", Buffer.from(`${head}.${payload}`), key, Buffer.from(signature, "base64url")))
      return false;
    const claims = read(payload);
    if (claims.iss !== "NETOPIA Payments" || !s.netopia_signature)
      return false;
    if (![claims.aud].flat().includes(s.netopia_signature))
      return false;
    if (typeof claims.exp === "number" && claims.exp * 1000 < now)
      return false;
    return claims.sub === createHash("sha512").update(body).digest("base64");
  } catch {
    return false;
  }
}

// engine/routes.ts
var say = (status, message) => Response.json({ message }, { status });
async function own(host, collection, filter) {
  if (!host.own)
    throw new Error("ecommerce/store: a payment notice needs data:system");
  const { records } = await host.own.list(collection, { filter, limit: 1, count: "none" });
  return records[0];
}
async function hand(host, filter, outcome) {
  if (!outcome)
    return;
  const payment = await own(host, PAYMENTS, filter);
  if (payment)
    await host.enqueue("settlePayment", { payment_id: payment.id, ...outcome });
}
var stripeWebhook = async (request, { host }) => {
  const body = await request.text();
  const s = await own(host, PAYMENT_SETTINGS, {});
  if (!s?.stripe_webhook_secret)
    return say(503, "The signing secret of the webhook is not saved.");
  if (!stripeSigned(request.headers.get("stripe-signature") ?? "", body, String(s.stripe_webhook_secret)))
    return say(400, "Not signed by Stripe.");
  const event = JSON.parse(body);
  const object = event.data?.object ?? {};
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.expired") {
    await hand(host, { external_id: String(object.id), provider: "stripe" }, sessionOutcome(object));
  } else if (event.type === "charge.refunded" && object.refunded === true && object.payment_intent) {
    await hand(host, { intent_id: String(object.payment_intent), provider: "stripe" }, { state: "refunded" });
  }
  return say(200, "ok");
};
var netopiaWebhook = async (request, { host }) => {
  const body = await request.text();
  const s = await own(host, PAYMENT_SETTINGS, {});
  if (!s?.netopia_public_key)
    return say(503, "The public key of NETOPIA is not saved.");
  if (!netopiaSigned(request.headers.get("verification-token") ?? "", body, s))
    return say(400, "Not signed by NETOPIA.");
  const notice = JSON.parse(body);
  const state = netopiaOutcome(notice.payment?.status);
  await hand(host, { reference: String(notice.order?.orderID), provider: "netopia" }, state && { state });
  return Response.json({ errorType: 0, errorCode: null, errorMessage: "" });
};

// engine/index.ts
var extension = {
  actions: storeActions,
  routes: { stripeWebhook, netopiaWebhook }
};
var engine_default = extension;
export {
  engine_default as default
};
