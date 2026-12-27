// What the payment providers call (ADR 0039): they choose the method and the
// body, and hold no account here. Each notice is known by its signature, looked
// up among this shop's payments, and handed to `settlePayment`; the route itself
// writes nothing. The tenant is the request's: its subdomain, else the default.
import type { RouteHandler } from '@zveltio/sdk/extension';
import { type Outcome, PAYMENTS, PAYMENT_SETTINGS, netopiaOutcome, sessionOutcome } from './payments.js';
import { netopiaSigned, stripeSigned } from './signed.js';

type Row = Record<string, unknown>;
type Host = Parameters<RouteHandler>[1]['host'];

const say = (status: number, message: string) => Response.json({ message }, { status });

async function own(host: Host, collection: string, filter: Row): Promise<Row | undefined> {
  if (!host.own) throw new Error('ecommerce/store: a payment notice needs data:system');
  const { records } = await host.own.list(collection, { filter, limit: 1, count: 'none' });
  return (records as Row[])[0];
}

/** Queue what a notice said of the payment that matches; one of another shop on the same account is heard, and left. */
async function hand(host: Host, filter: Row, outcome: Omit<Outcome, 'payment_id'> | null): Promise<void> {
  if (!outcome) return;
  const payment = await own(host, PAYMENTS, filter);
  if (payment) await host.enqueue!('settlePayment', { payment_id: payment.id, ...outcome });
}

export const stripeWebhook: RouteHandler = async (request, { host }) => {
  const body = await request.text();
  const s = await own(host, PAYMENT_SETTINGS, {});
  if (!s?.stripe_webhook_secret) return say(503, 'The signing secret of the webhook is not saved.');
  if (!stripeSigned(request.headers.get('stripe-signature') ?? '', body, String(s.stripe_webhook_secret))) return say(400, 'Not signed by Stripe.');
  const event = JSON.parse(body) as { type?: string; data?: { object?: Row } };
  const object = event.data?.object ?? {};
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.expired') {
    await hand(host, { external_id: String(object.id), provider: 'stripe' }, sessionOutcome(object));
  } else if (event.type === 'charge.refunded' && object.refunded === true && object.payment_intent) {
    await hand(host, { intent_id: String(object.payment_intent), provider: 'stripe' }, { state: 'refunded' });
  }
  return say(200, 'ok');
};

export const netopiaWebhook: RouteHandler = async (request, { host }) => {
  const body = await request.text();
  const s = await own(host, PAYMENT_SETTINGS, {});
  if (!s?.netopia_public_key) return say(503, 'The public key of NETOPIA is not saved.');
  if (!netopiaSigned(request.headers.get('verification-token') ?? '', body, s)) return say(400, 'Not signed by NETOPIA.');
  const notice = JSON.parse(body) as { order?: { orderID?: string }; payment?: { status?: number } };
  const state = netopiaOutcome(notice.payment?.status);
  await hand(host, { reference: String(notice.order?.orderID), provider: 'netopia' }, state && { state });
  // The answer NETOPIA waits for: no error, nothing to send again.
  return Response.json({ errorType: 0, errorCode: null, errorMessage: '' });
};
