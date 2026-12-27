// engine/payments.ts
var PAYMENTS = "ec_payments";
var PAYMENT_SETTINGS = "ec_payment_settings";
var STARTING_MINUTES = 5;
var OPEN_MINUTES = 40;
var openUntil = (payment) => new Date(Date.parse(String(payment.expires_at)) + (OPEN_MINUTES - STARTING_MINUTES) * 60000).toISOString();
var round2 = (v) => Math.round(v * 100) / 100;
var WHOLE = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF"]);
var stripeAmount = (amount, currency) => Math.round(WHOLE.has(currency.toUpperCase()) ? amount : amount * 100);
function form(values, prefix = "") {
  const out = [];
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null)
      continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === "object")
      out.push(...form(value, name));
    else
      out.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
  }
  return out;
}
function stripeSession(payment, order, back) {
  const currency = String(payment.currency);
  const metadata = { payment: payment.id, order: order.order_number };
  return {
    mode: "payment",
    payment_method_types: ["card"],
    success_url: back,
    cancel_url: back,
    client_reference_id: payment.id,
    customer_email: order.customer_email,
    expires_at: Math.floor(Date.parse(openUntil(payment)) / 1000),
    metadata,
    payment_intent_data: { metadata },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: currency.toLowerCase(),
          unit_amount: stripeAmount(Number(payment.amount), currency),
          product_data: { name: String(order.order_number) }
        }
      }
    ]
  };
}
function sessionOutcome(session) {
  const intent = typeof session.payment_intent === "string" ? { intent_id: session.payment_intent } : {};
  if (session.payment_status === "paid")
    return { state: "paid", ...intent };
  return session.status === "expired" ? { state: "expired" } : null;
}
var ROMANIA = 642;
function names(full) {
  const words = full.trim().split(/\s+/).filter(Boolean);
  return { firstName: words[0] ?? "-", lastName: words.slice(1).join(" ") || words[0] || "-" };
}
function netopiaStart(s, payment, order, back, now) {
  const bill = order.billing_address ?? {};
  const at = bill.city || bill.street ? bill : order.shipping_address ?? {};
  const text = (v) => String(v ?? "").trim() || "-";
  const address = {
    email: order.customer_email,
    phone: text(at.phone),
    ...names(String(order.customer_name ?? "")),
    city: text(at.city),
    country: ROMANIA,
    countryName: "Romania",
    state: text(at.region),
    postalCode: text(at.postal_code),
    details: text(at.street)
  };
  const amount = round2(Number(payment.amount));
  return {
    config: {
      emailTemplate: "",
      notifyUrl: `${String(s.site_url).replace(/\/+$/, "")}/ext/ecommerce/store/webhook/netopia`,
      redirectUrl: back,
      cancelUrl: back,
      language: "ro"
    },
    payment: { options: { installments: 0, bonus: 0 }, instrument: null, data: {} },
    order: {
      ntpID: "",
      posSignature: s.netopia_signature,
      dateTime: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"),
      description: String(order.order_number),
      orderID: payment.reference,
      amount,
      currency: payment.currency,
      billing: address,
      shipping: address,
      products: [{ name: String(order.order_number), code: "-", category: "-", price: amount, vat: 0 }],
      installments: { selected: 0, available: [0] },
      data: {}
    }
  };
}

// engine/jobs.ts
var ORDERS = "ec_orders";
var STRIPE = "https://api.stripe.com/v1";
var NETOPIA = "https://secure.mobilpay.ro/pay";
var NETOPIA_TEST = "https://secure.sandbox.netopia-payments.com";
var PER_RUN = 40;
var SILENT_MS = 24 * 3600000;
var yes = (v) => v === true || v === "true";
var said = (err) => (err instanceof Error ? err.message : String(err)).slice(0, 1000);
async function settingsOf(host) {
  const { records } = await host.collections.list(PAYMENT_SETTINGS, { limit: 1, count: "none" });
  return records[0] ?? {};
}
async function ask(host, who, url, init) {
  if (!host.fetch)
    throw new Error("This engine runs jobs without fetch.");
  const res = await host.fetch(url, init).catch((err) => {
    throw said(err).startsWith("[egress]") ? new Error(`The store may not reach ${new URL(url).host} yet: approve it in Studio, on the store's card under Extensions.`) : err;
  });
  const text = await res.text();
  let body = {};
  try {
    body = JSON.parse(text);
  } catch {}
  if (!res.ok) {
    const error = body.error ?? {};
    throw Object.assign(new Error(`${who} answered ${res.status}: ${error.message ?? text.slice(0, 300)}`), { code: error.code });
  }
  return body;
}
function stripe(host, s, method, path, body, idempotency) {
  if (!s.stripe_secret_key)
    throw new Error("Stripe has no secret key yet: save it in the payment settings.");
  return ask(host, "Stripe", `${STRIPE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${String(s.stripe_secret_key)}`,
      "Stripe-Version": "2024-06-20",
      ...body ? { "Content-Type": "application/x-www-form-urlencoded" } : {},
      ...idempotency ? { "Idempotency-Key": idempotency } : {}
    },
    ...body ? { body: form(body).join("&") } : {}
  });
}
async function atProvider(host, payment) {
  const s = await settingsOf(host);
  const order = await host.collections.read(ORDERS, String(payment.order_id));
  if (!order)
    throw new Error("The order is gone.");
  const back = String(payment.return_url || s.site_url || "");
  if (!back)
    throw new Error("There is no address to bring the buyer back to: save the address of this site in the payment settings.");
  if (payment.provider === "stripe") {
    const session = await stripe(host, s, "POST", "/checkout/sessions", stripeSession(payment, order, back), String(payment.id));
    if (!session.id || !session.url)
      throw new Error("Stripe gave no payment page.");
    return { pay_url: String(session.url), external_id: String(session.id) };
  }
  if (!s.netopia_api_key || !s.netopia_signature || !s.netopia_public_key || !s.site_url) {
    throw new Error("NETOPIA needs its API key, the signature and public key of the point of sale, and the address of this site: save them in the payment settings.");
  }
  const started = await ask(host, "NETOPIA", `${yes(s.netopia_sandbox) ? NETOPIA_TEST : NETOPIA}/payment/card/start`, {
    method: "POST",
    headers: { Authorization: String(s.netopia_api_key), "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(netopiaStart(s, payment, order, back, Date.now()))
  });
  const p = started.payment ?? {};
  const url = p.paymentURL || (started.customerAction ?? {}).url;
  if (!url)
    throw new Error(`NETOPIA gave no payment page: ${(started.error ?? {}).message ?? "no reason said"}`);
  return { pay_url: String(url), external_id: String(p.ntpID ?? "") };
}
var openPayment = async (input, host) => {
  const { payment_id } = input;
  const payment = await host.collections.read(PAYMENTS, payment_id);
  if (payment?.state !== "starting")
    return;
  if (Date.parse(String(payment.expires_at)) < Date.now()) {
    await host.collections.update(PAYMENTS, payment_id, { state: "expired" }, { expect: { state: ["starting"] } });
    return;
  }
  const opened = await atProvider(host, payment).then((at) => ({ state: "open", error: null, expires_at: openUntil(payment), ...at }), (err) => ({ state: "failed", error: said(err) }));
  await host.collections.update(PAYMENTS, payment_id, opened, { expect: { state: ["starting"] } });
};
async function settle(host, o) {
  const payment = await host.collections.read(PAYMENTS, o.payment_id);
  if (!payment)
    return;
  const state = String(payment.state);
  const write = (data) => host.collections.update(PAYMENTS, o.payment_id, data, { expect: { state: [state] } });
  const intent = o.intent_id ? { intent_id: o.intent_id } : {};
  if (o.state === "failed" || o.state === "expired") {
    if (state === "starting" || state === "open")
      await write({ state: o.state });
    return;
  }
  const order = await host.collections.read(ORDERS, String(payment.order_id));
  const onOrder = (data) => host.collections.update(ORDERS, String(payment.order_id), data, {
    expect: { payment_status: [String(order?.payment_status)], status: [String(order?.status)] }
  });
  if (o.state === "refunded") {
    if (state === "refunded")
      return;
    if (yes(payment.for_order))
      await onOrder({ payment_status: "refunded", status: "refunded" });
    await write({ state: "refunded", error: null, ...intent });
    return;
  }
  if (state === "paid" || state === "refunding" || state === "refunded")
    return;
  let error = null;
  if (yes(payment.for_order)) {
    if (order?.payment_status === "unpaid")
      await onOrder({ payment_status: "paid" });
  } else if (order?.status === "cancelled" || order?.status === "refunded")
    error = `The order was already ${order.status}: give this money back.`;
  else if (order?.payment_status !== "unpaid")
    error = "The order was already paid: give this money back.";
  else {
    await write({ for_order: true });
    await onOrder({ payment_status: "paid" });
  }
  await write({ state: "paid", paid_at: new Date().toISOString(), error, ...intent });
}
var settlePayment = (input, host) => settle(host, input);
var checkPayments = async (input, host) => {
  const { payment_id } = input;
  const { records } = await host.collections.list(PAYMENTS, {
    filter: { state: "open", ...payment_id ? { id: payment_id } : {} },
    sort: "created_at",
    order: "asc",
    limit: PER_RUN,
    count: "none"
  });
  const open = records;
  if (!open.length)
    return;
  const s = await settingsOf(host);
  const failures = [];
  for (const p of open) {
    try {
      if (p.provider !== "stripe") {
        if (Date.now() - Date.parse(String(p.expires_at)) > SILENT_MS)
          await settle(host, { payment_id: String(p.id), state: "expired" });
        continue;
      }
      const at = sessionOutcome(await stripe(host, s, "GET", `/checkout/sessions/${encodeURIComponent(String(p.external_id))}`));
      if (at)
        await settle(host, { payment_id: String(p.id), ...at });
    } catch (err) {
      failures.push(`${String(p.reference)}: ${said(err)}`);
    }
  }
  if (failures.length)
    throw new Error(failures.join("; ").slice(0, 1000));
};
var refundPayment = async (input, host) => {
  const { payment_id } = input;
  const payment = await host.collections.read(PAYMENTS, payment_id);
  if (payment?.state !== "refunding")
    return;
  try {
    await stripe(host, await settingsOf(host), "POST", "/refunds", { payment_intent: payment.intent_id, metadata: { payment: payment_id } });
  } catch (err) {
    if (err.code !== "charge_already_refunded") {
      await host.collections.update(PAYMENTS, payment_id, { state: "paid", error: said(err) }, { expect: { state: ["refunding"] } });
      const order = yes(payment.for_order) ? await host.collections.read(ORDERS, String(payment.order_id)) : null;
      if (order?.payment_status === "refunded")
        await host.collections.update(ORDERS, String(order.id), { payment_status: "paid" });
      return;
    }
  }
  await settle(host, { payment_id, state: "refunded" });
};
var jobs_default = { openPayment, settlePayment, checkPayments, refundPayment };
export {
  jobs_default as default
};
