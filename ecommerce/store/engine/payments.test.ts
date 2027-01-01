// Card payments end to end short of the providers: the actions over an
// in-memory data API, the PACKED webhooks with notices signed here, and the
// PACKED jobs in the engine's own job runner, each request checked against the
// job's manifest `egress`. What stands in for Stripe and NETOPIA answers as
// their documentation says; none of it was tried with a real account.
import { describe, expect, it } from 'bun:test';
import { createHash, createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { ORDER, type Route, type Row, shop as open } from '../../../testing/shop';
import { form, names, netopiaOutcome, stripeAmount } from './payments';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SETTINGS = {
  site_url: 'https://shop.example.ro/',
  stripe_secret_key: 'sk_test_1',
  stripe_webhook_secret: 'whsec_1',
  netopia_api_key: 'ntp-key',
  netopia_signature: 'AAAA-BBBB',
  netopia_public_key: publicKey.export({ type: 'spki', format: 'pem' }),
  netopia_sandbox: true,
};
const shop = (provider: Record<string, Route> = {}, settings: Row | null = SETTINGS) => open(provider, settings ? { ec_payment_settings: settings } : {});

const SESSIONS = 'POST /v1/checkout/sessions';
const opens: Route = () => ({ body: { id: 'cs_1', url: 'https://checkout.stripe.com/c/cs_1' } });
const stripeNotice = (type: string, object: Row, secret = 'whsec_1', t = Math.floor(Date.now() / 1000)) => {
  const body = JSON.stringify({ type, data: { object } });
  return [body, { 'stripe-signature': `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}` }] as const;
};
const netopiaNotice = (reference: string, status: number, claims: Row = {}, key = privateKey) => {
  const body = JSON.stringify({ order: { orderID: reference }, payment: { status } });
  const part = (o: Row) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const signed = `${part({ alg: 'RS512', typ: 'JWT' })}.${part({
    iss: 'NETOPIA Payments',
    aud: ['AAAA-BBBB'],
    sub: createHash('sha512').update(body).digest('base64'),
    exp: Math.floor(Date.now() / 1000) + 60,
    ...claims,
  })}`;
  return [body, { 'verification-token': `${signed}.${sign('sha512', Buffer.from(signed), key).toString('base64url')}` }] as const;
};
const PAID = { id: 'cs_1', payment_status: 'paid', status: 'complete', payment_intent: 'pi_1' };

/** A Stripe payment asked for and opened. */
async function opened(provider: Record<string, Route> = {}) {
  const s = shop({ [SESSIONS]: opens, ...provider });
  const p = await s.act('startPayment', { order_id: s.order.id, provider: 'stripe' });
  await s.drain();
  return { ...s, id: p.id as string };
}
const refusal = (p: Promise<unknown>) => p.then(() => null, (e) => e.code);

describe('asking for a payment', () => {
  it('opens one Stripe session for the order total, and a second ask answers the same payment', async () => {
    const s = await opened();
    expect(s.payment(s.id)).toMatchObject({ state: 'open', reference: 'ORD-7-1', pay_url: 'https://checkout.stripe.com/c/cs_1', external_id: 'cs_1' });
    expect((await s.act('startPayment', { order_id: s.order.id, provider: 'stripe' })).id).toBe(s.id);
    expect(await refusal(s.act('startPayment', { order_id: s.order.id, provider: 'netopia' }))).toBe('payment_open');
    expect(s.queued).toEqual([]);
    expect(s.seen).toHaveLength(1);
    const { headers, body } = s.seen[0]!;
    expect(headers.get('idempotency-key')).toBe(s.id);
    expect(headers.get('authorization')).toBe('Bearer sk_test_1');
    expect(Object.fromEntries(new URLSearchParams(body))).toMatchObject({
      'line_items[0][price_data][unit_amount]': '12050',
      'line_items[0][price_data][currency]': 'ron',
      'payment_method_types[0]': 'card',
      success_url: 'https://shop.example.ro/',
    });
  }, 30_000);

  it('asks Stripe for the very same session when a run is repeated', async () => {
    const s = shop({ [SESSIONS]: opens });
    const p = await s.act('startPayment', { order_id: s.order.id, provider: 'stripe' });
    await s.run('openPayment', { payment_id: p.id });
    s.table('ec_payments').set(p.id, p);
    await s.run('openPayment', { payment_id: p.id });
    expect(s.seen[1]!.body).toBe(s.seen[0]!.body);
  }, 30_000);

  it('does not open one the buyer may have replaced by now', async () => {
    const s = shop();
    const p = s.put('ec_payments', { order_id: s.order.id, provider: 'stripe', state: 'starting', expires_at: new Date(Date.now() - 1000).toISOString() });
    await s.run('openPayment', { payment_id: p.id });
    expect(s.seen).toEqual([]);
    expect(s.payment(p.id).state).toBe('expired');
  }, 30_000);

  it('says on the payment why it could not be opened, and lets the buyer ask again', async () => {
    const s = shop({ [SESSIONS]: () => ({ status: 401, body: { error: { message: 'Invalid API Key' } } }) });
    const p = await s.act('startPayment', { order_id: s.order.id, provider: 'stripe' });
    await s.drain();
    expect(s.payment(p.id)).toMatchObject({ state: 'failed', error: 'Stripe answered 401: Invalid API Key' });
    expect((await s.act('startPayment', { order_id: s.order.id, provider: 'stripe' })).reference).toBe('ORD-7-2');
  }, 30_000);

  it('takes no payment for an order that is paid, cancelled, or free', async () => {
    const s = shop();
    for (const [row, code] of [
      [{ payment_status: 'paid' }, 'order_not_payable'],
      [{ status: 'cancelled' }, 'order_not_payable'],
      [{ total: '0' }, 'nothing_to_pay'],
    ] as const) {
      const o = s.put('ec_orders', { ...ORDER, ...row });
      expect(await refusal(s.act('startPayment', { order_id: o.id, provider: 'stripe' }))).toBe(code);
    }
    expect(await refusal(s.act('startPayment', { order_id: s.order.id, provider: 'stripe', return_url: 'javascript:alert(1)' }))).toBe('return_url');
  });
});

describe('Stripe says', () => {
  it('paid: the order is paid, once', async () => {
    const s = await opened();
    for (let i = 0; i < 2; i++) {
      expect((await s.hear('stripeWebhook', ...stripeNotice('checkout.session.completed', PAID))).status).toBe(200);
      await s.drain();
    }
    expect(s.payment(s.id)).toMatchObject({ state: 'paid', intent_id: 'pi_1', for_order: true, error: null });
    expect(s.order_().payment_status).toBe('paid');
  }, 30_000);

  it('nothing, when the signature is another, old or missing', async () => {
    const s = await opened();
    const [body, good] = stripeNotice('checkout.session.completed', PAID);
    for (const headers of [
      stripeNotice('checkout.session.completed', PAID, 'whsec_other')[1],
      stripeNotice('checkout.session.completed', PAID, 'whsec_1', Math.floor(Date.now() / 1000) - 600)[1],
      { 'stripe-signature': '' },
    ]) {
      expect((await s.hear('stripeWebhook', body, headers)).status).toBe(400);
    }
    expect((await s.hear('stripeWebhook', body.replace('pi_1', 'pi_2'), good)).status).toBe(400);
    expect(s.queued).toEqual([]);
    expect((await shop({}, null).hear('stripeWebhook', body, good)).status).toBe(503);
  }, 30_000);

  it("hears another shop's payment on the same account, and leaves it", async () => {
    const s = await opened();
    expect((await s.hear('stripeWebhook', ...stripeNotice('checkout.session.completed', { ...PAID, id: 'cs_other' }))).status).toBe(200);
    expect(s.queued).toEqual([]);
  }, 30_000);

  it('is asked, when no notice came', async () => {
    const s = await opened({ 'GET /v1/checkout/sessions/cs_1': () => ({ body: PAID }) });
    await s.act('checkPayment', { id: s.id });
    await s.drain();
    expect(s.payment(s.id).state).toBe('paid');
    expect(s.order_().payment_status).toBe('paid');
    await s.run('checkPayments');
    expect(s.seen).toHaveLength(2);
  }, 30_000);

  it('is asked, however many NETOPIA payments were left open', async () => {
    const s = await opened({ 'GET /v1/checkout/sessions/cs_1': () => ({ body: PAID }) });
    const old = (hours: number) => ({ order_id: s.order.id, provider: 'netopia', state: 'open', for_order: false, created_at: '2026-01-01T00:00:00Z', expires_at: new Date(Date.now() - hours * 3_600_000).toISOString() });
    const waiting = Array.from({ length: 45 }, () => s.put('ec_payments', old(1)));
    const silent = s.put('ec_payments', old(25));
    await s.run('checkPayments');
    expect(s.payment(s.id).state).toBe('paid');
    expect(s.payment(silent.id).state).toBe('expired');
    expect(s.payment(waiting[0]!.id).state).toBe('open');
  }, 30_000);
});

describe('money for an order that needed none', () => {
  it.each([
    [{ status: 'cancelled' }, 'The order was already cancelled: give this money back.'],
    [{ payment_status: 'paid' }, 'The order was already paid: give this money back.'],
  ])('%o: recorded, pointed out, and given back without touching the order', async (now, error) => {
    const s = await opened({ 'POST /v1/refunds': () => ({ body: { id: 're_1' } }) });
    const order = { ...s.order_(), ...now };
    s.table('ec_orders').set(s.order.id, order);
    await s.run('settlePayment', { payment_id: s.id, state: 'paid', intent_id: 'pi_1' });
    expect(s.payment(s.id)).toMatchObject({ state: 'paid', error });
    await s.act('returnPayment', { id: s.id });
    await s.drain();
    expect(s.payment(s.id)).toMatchObject({ state: 'refunded', error: null });
    expect(s.order_()).toEqual(order);
  }, 30_000);

  it('is not what a run cut short after paying the order finds', async () => {
    const s = await opened();
    s.table('ec_payments').set(s.id, { ...s.payment(s.id), for_order: true });
    s.table('ec_orders').set(s.order.id, { ...s.order_(), payment_status: 'paid' });
    await s.run('settlePayment', { payment_id: s.id, state: 'paid' });
    expect(s.payment(s.id)).toMatchObject({ state: 'paid', error: null });
  }, 30_000);
});

describe('refundOrder', () => {
  const paid = async (refunds: Route) => {
    const s = await opened({ 'POST /v1/refunds': refunds });
    await s.run('settlePayment', { payment_id: s.id, state: 'paid', intent_id: 'pi_1' });
    await s.act('refundOrder', { id: s.order.id });
    expect(s.payment(s.id).state).toBe('refunding');
    await s.drain();
    return s;
  };

  it('gives the card money back; what Stripe had given back already counts', async () => {
    for (const answer of [{ body: {} }, { status: 400, body: { error: { code: 'charge_already_refunded', message: 'x' } } }]) {
      const s = await paid(() => answer);
      expect(new URLSearchParams(s.seen.at(-1)!.body).get('payment_intent')).toBe('pi_1');
      expect(s.payment(s.id).state).toBe('refunded');
      expect(s.order_()).toMatchObject({ status: 'refunded', payment_status: 'refunded' });
    }
  }, 30_000);

  it('says the money is still here when Stripe refuses, and can be tried again', async () => {
    const s = await paid(() => ({ status: 400, body: { error: { message: 'Insufficient funds' } } }));
    expect(s.payment(s.id)).toMatchObject({ state: 'paid', error: 'Stripe answered 400: Insufficient funds' });
    expect(s.order_().payment_status).toBe('paid');
    await s.act('returnPayment', { id: s.id });
    expect(s.queued.map((q) => q.job)).toEqual(['refundPayment']);
  }, 30_000);
});

describe('NETOPIA', () => {
  const start = async (settings: Row = SETTINGS) => {
    const s = shop({ 'POST /payment/card/start': () => ({ body: { payment: { paymentURL: 'https://secure.sandbox.netopia-payments.com/ui/card?p=1', ntpID: '99' } } }) }, settings);
    const p = await s.act('startPayment', { order_id: s.order.id, provider: 'netopia', return_url: 'https://shop.example.ro/thanks' });
    await s.drain();
    return { ...s, id: p.id as string };
  };

  it('opens a payment for the total, in the test environment while the account is a test one', async () => {
    const s = await start();
    expect(s.payment(s.id)).toMatchObject({ state: 'open', external_id: '99' });
    expect(s.seen[0]!.url).toBe('https://secure.sandbox.netopia-payments.com/payment/card/start');
    expect(JSON.parse(s.seen[0]!.body)).toMatchObject({
      config: { notifyUrl: 'https://shop.example.ro/ext/ecommerce/store/webhook/netopia', redirectUrl: 'https://shop.example.ro/thanks' },
      order: { orderID: 'ORD-7-1', amount: 120.5, posSignature: 'AAAA-BBBB', billing: { firstName: 'Ana', lastName: 'Maria Pop', city: 'Brașov' } },
    });
  }, 30_000);

  it('is believed only with its own signature, for this point of sale and this body', async () => {
    const s = await start();
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    const [body] = netopiaNotice('ORD-7-1', 3);
    for (const [b, headers] of [
      netopiaNotice('ORD-7-1', 3, {}, other),
      netopiaNotice('ORD-7-1', 3, { aud: ['CCCC'] }),
      netopiaNotice('ORD-7-1', 3, { exp: 1 }),
      [body, netopiaNotice('ORD-7-1', 12)[1]] as const,
      [body, {}] as const,
    ]) {
      expect((await s.hear('netopiaWebhook', b, headers)).status).toBe(400);
    }
    expect(s.queued).toEqual([]);
    const res = await s.hear('netopiaWebhook', ...netopiaNotice('ORD-7-1', 3));
    expect(await res.json()).toMatchObject({ errorType: 0 });
    await s.drain();
    expect(s.payment(s.id).state).toBe('paid');
    expect(s.order_().payment_status).toBe('paid');
  }, 30_000);

  it('a refused card may still be followed by one that is taken', async () => {
    const s = await start();
    for (const [status, state] of [[12, 'failed'], [3, 'paid'], [8, 'refunded']] as const) {
      await s.hear('netopiaWebhook', ...netopiaNotice('ORD-7-1', status));
      await s.drain();
      expect(s.payment(s.id).state).toBe(state);
    }
    expect(s.order_().status).toBe('refunded');
  }, 30_000);

  it('gives money back only in its own account', async () => {
    const s = shop();
    const p = s.put('ec_payments', { provider: 'netopia', state: 'paid' });
    expect(await refusal(s.act('returnPayment', { id: p.id }))).toBe('refund_at_provider');
  });

  it('an order refunded here says on its payment that the money is still to be given back, until the notice comes', async () => {
    const s = await start();
    const told = async (status: number) => {
      await s.hear('netopiaWebhook', ...netopiaNotice('ORD-7-1', status));
      await s.drain();
    };
    await told(3);
    await s.act('refundOrder', { id: s.order.id });
    expect(s.payment(s.id)).toMatchObject({ state: 'paid', error: expect.stringContaining('NETOPIA account') });
    await told(8);
    expect(s.payment(s.id)).toMatchObject({ state: 'refunded', error: null });
  }, 30_000);
});

describe('what is sent', () => {
  it('counts money in the unit the provider does', () => {
    expect(stripeAmount(19.99, 'RON')).toBe(1999);
    expect(stripeAmount(1500, 'jpy')).toBe(1500);
    expect(form({ a: { b: ['x', 'é'] }, c: null })).toEqual(['a%5Bb%5D%5B0%5D=x', 'a%5Bb%5D%5B1%5D=%C3%A9']);
    expect(names('Ana')).toEqual({ firstName: 'Ana', lastName: 'Ana' });
    expect(netopiaOutcome(15)).toBeNull();
  });
});
