// The calls to the payment providers, and what their answers change. The ones
// that reach a provider run in the engine's job runner (ADR 0022), toward the
// authorities the manifest's `egress` lists and the operator approved, and each
// of their writes is its own transaction. `settlePayment` reaches nobody, so
// what a notice changes is written whole or not at all.
import type { ExtensionJob, JobHost } from '@zveltio/sdk/extension';
import { type Outcome, PAYMENTS, PAYMENT_SETTINGS, form, netopiaStart, openUntil, sessionOutcome, stripeSession } from './payments.js';

type Row = Record<string, unknown>;

const ORDERS = 'ec_orders';
const STRIPE = 'https://api.stripe.com/v1';
const NETOPIA = 'https://secure.mobilpay.ro/pay';
const NETOPIA_TEST = 'https://secure.sandbox.netopia-payments.com';
/** A run may ask at most 50 times. */
const PER_RUN = 40;
/** After a day a payment nobody spoke of is not coming; a late notice still counts. */
const SILENT_MS = 24 * 3_600_000;

const yes = (v: unknown) => v === true || v === 'true';
const said = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 1000);

async function settingsOf(host: JobHost): Promise<Row> {
  const { records } = await host.collections.list(PAYMENT_SETTINGS, { limit: 1, count: 'none' });
  return (records as Row[])[0] ?? {};
}

async function ask(host: JobHost, who: string, url: string, init: RequestInit): Promise<Row> {
  if (!host.fetch) throw new Error('This engine runs jobs without fetch.');
  const res = await host.fetch(url, init).catch((err) => {
    // The engine lets a job reach a host only once an administrator approved it.
    throw said(err).startsWith('[egress]') ? new Error(`The store may not reach ${new URL(url).host} yet: approve it in Studio, on the store's card under Extensions.`) : err;
  });
  const text = await res.text();
  let body: Row = {};
  try {
    body = JSON.parse(text) as Row;
  } catch {
    // Not JSON: said below by the status.
  }
  if (!res.ok) {
    const error = (body.error ?? {}) as { message?: string; code?: string };
    throw Object.assign(new Error(`${who} answered ${res.status}: ${error.message ?? text.slice(0, 300)}`), { code: error.code });
  }
  return body;
}

function stripe(host: JobHost, s: Row, method: 'GET' | 'POST', path: string, body?: Record<string, unknown>, idempotency?: string): Promise<Row> {
  if (!s.stripe_secret_key) throw new Error('Stripe has no secret key yet: save it in the payment settings.');
  return ask(host, 'Stripe', `${STRIPE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${String(s.stripe_secret_key)}`,
      'Stripe-Version': '2024-06-20',
      ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(idempotency ? { 'Idempotency-Key': idempotency } : {}),
    },
    ...(body ? { body: form(body).join('&') } : {}),
  });
}

/** Where the buyer pays, and what the provider calls the payment. */
async function atProvider(host: JobHost, payment: Row): Promise<{ pay_url: string; external_id: string }> {
  const s = await settingsOf(host);
  const order = await host.collections.read(ORDERS, String(payment.order_id));
  if (!order) throw new Error('The order is gone.');
  const back = String(payment.return_url || s.site_url || '');
  if (!back) throw new Error('There is no address to bring the buyer back to: save the address of this site in the payment settings.');
  if (payment.provider === 'stripe') {
    const session = await stripe(host, s, 'POST', '/checkout/sessions', stripeSession(payment, order, back), String(payment.id));
    if (!session.id || !session.url) throw new Error('Stripe gave no payment page.');
    return { pay_url: String(session.url), external_id: String(session.id) };
  }
  if (!s.netopia_api_key || !s.netopia_signature || !s.netopia_public_key || !s.site_url) {
    throw new Error('NETOPIA needs its API key, the signature and public key of the point of sale, and the address of this site: save them in the payment settings.');
  }
  const started = await ask(host, 'NETOPIA', `${yes(s.netopia_sandbox) ? NETOPIA_TEST : NETOPIA}/payment/card/start`, {
    method: 'POST',
    headers: { Authorization: String(s.netopia_api_key), 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(netopiaStart(s, payment, order, back, Date.now())),
  });
  const p = (started.payment ?? {}) as Row;
  const url = p.paymentURL || ((started.customerAction ?? {}) as Row).url;
  if (!url) throw new Error(`NETOPIA gave no payment page: ${((started.error ?? {}) as Row).message ?? 'no reason said'}`);
  return { pay_url: String(url), external_id: String(p.ntpID ?? '') };
}

/** Open the payment `startPayment` recorded. A failure is written on it, and the buyer may ask again. */
const openPayment: ExtensionJob = async (input, host) => {
  const { payment_id } = input as { payment_id: string };
  const payment = await host.collections.read(PAYMENTS, payment_id);
  if (payment?.state !== 'starting') return;
  // Too late: by now the buyer may have asked for another, and two open pages can take the money twice.
  if (Date.parse(String(payment.expires_at)) < Date.now()) {
    await host.collections.update(PAYMENTS, payment_id, { state: 'expired' }, { expect: { state: ['starting'] } });
    return;
  }
  const opened = await atProvider(host, payment).then(
    (at) => ({ state: 'open', error: null, expires_at: openUntil(payment), ...at }),
    (err) => ({ state: 'failed', error: said(err) }),
  );
  await host.collections.update(PAYMENTS, payment_id, opened, { expect: { state: ['starting'] } });
};

/**
 * What a provider said, written on the payment and its order. Said twice it
 * changes nothing the second time. Money that came for an order already paid,
 * cancelled or refunded is recorded and pointed out, never dropped: someone has
 * to give it back, and the order is not touched then, now or at the refund.
 */
async function settle(host: JobHost, o: Outcome): Promise<void> {
  const payment = await host.collections.read(PAYMENTS, o.payment_id);
  if (!payment) return;
  const state = String(payment.state);
  const write = (data: Row) => host.collections.update(PAYMENTS, o.payment_id, data, { expect: { state: [state] } });
  const intent = o.intent_id ? { intent_id: o.intent_id } : {};
  if (o.state === 'failed' || o.state === 'expired') {
    if (state === 'starting' || state === 'open') await write({ state: o.state });
    return;
  }
  const order = await host.collections.read(ORDERS, String(payment.order_id));
  const onOrder = (data: Row) =>
    host.collections.update(ORDERS, String(payment.order_id), data, {
      expect: { payment_status: [String(order?.payment_status)], status: [String(order?.status)] },
    });
  if (o.state === 'refunded') {
    if (state === 'refunded') return;
    if (yes(payment.for_order)) await onOrder({ payment_status: 'refunded', status: 'refunded' });
    await write({ state: 'refunded', error: null, ...intent });
    return;
  }
  if (state === 'paid' || state === 'refunding' || state === 'refunded') return;
  let error: string | null = null;
  // Marked first: a run cut short after the order was written finds here that this payment is the one that paid it.
  if (yes(payment.for_order)) {
    if (order?.payment_status === 'unpaid') await onOrder({ payment_status: 'paid' });
  } else if (order?.status === 'cancelled' || order?.status === 'refunded') error = `The order was already ${order.status}: give this money back.`;
  else if (order?.payment_status !== 'unpaid') error = 'The order was already paid: give this money back.';
  else {
    await write({ for_order: true });
    await onOrder({ payment_status: 'paid' });
  }
  await write({ state: 'paid', paid_at: new Date().toISOString(), error, ...intent });
}

/** A verified notice, applied. */
const settlePayment: ExtensionJob = (input, host) => settle(host, input as Outcome);

/**
 * Ask Stripe about the payments still open, for a webhook that was never set up
 * or did not come: every ten minutes, or for one payment when someone asks.
 * NETOPIA answers no such question yet, so its payments wait for their notice.
 */
const checkPayments: ExtensionJob = async (input, host) => {
  const { payment_id } = input as { payment_id?: string };
  const { records } = await host.collections.list(PAYMENTS, {
    filter: { state: 'open', ...(payment_id ? { id: payment_id } : {}) },
    sort: 'created_at',
    order: 'asc',
    limit: PER_RUN,
    count: 'none',
  });
  const open = records as Row[];
  if (!open.length) return;
  const s = await settingsOf(host);
  const failures: string[] = [];
  for (const p of open) {
    try {
      if (p.provider !== 'stripe') {
        if (Date.now() - Date.parse(String(p.expires_at)) > SILENT_MS) await settle(host, { payment_id: String(p.id), state: 'expired' });
        continue;
      }
      const at = sessionOutcome(await stripe(host, s, 'GET', `/checkout/sessions/${encodeURIComponent(String(p.external_id))}`));
      if (at) await settle(host, { payment_id: String(p.id), ...at });
    } catch (err) {
      // One that cannot be asked about does not hold back the others.
      failures.push(`${String(p.reference)}: ${said(err)}`);
    }
  }
  if (failures.length) throw new Error(failures.join('; ').slice(0, 1000));
};

/**
 * Give the whole payment back to the card. Asked twice, Stripe says the second
 * time that it is refunded already, which is what was wanted. Refused, the
 * payment and its order say paid again, with the reason.
 */
const refundPayment: ExtensionJob = async (input, host) => {
  const { payment_id } = input as { payment_id: string };
  const payment = await host.collections.read(PAYMENTS, payment_id);
  if (payment?.state !== 'refunding') return;
  try {
    await stripe(host, await settingsOf(host), 'POST', '/refunds', { payment_intent: payment.intent_id, metadata: { payment: payment_id } });
  } catch (err) {
    if ((err as { code?: string }).code !== 'charge_already_refunded') {
      await host.collections.update(PAYMENTS, payment_id, { state: 'paid', error: said(err) }, { expect: { state: ['refunding'] } });
      const order = yes(payment.for_order) ? await host.collections.read(ORDERS, String(payment.order_id)) : null;
      if (order?.payment_status === 'refunded') await host.collections.update(ORDERS, String(order.id), { payment_status: 'paid' });
      return;
    }
  }
  await settle(host, { payment_id, state: 'refunded' });
};

export default { openPayment, settlePayment, checkPayments, refundPayment };
