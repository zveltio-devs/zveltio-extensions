// Card payments, as Stripe Checkout and NETOPIA Payments (API v2) take them: what
// is sent and what is read in their answers. Nothing here touches data or the
// network: `jobs.ts` calls the providers, `routes.ts` hears them (`signed.ts`).
//
// Adapted from uhlaka-extensions `stripe/index.ts` and `netopia/index.ts` (MIT, see NOTICE.md).

type Row = Record<string, unknown>;

export const PAYMENTS = 'ec_payments';
export const PAYMENT_SETTINGS = 'ec_payment_settings';

/** How long a payment waits to be opened at the provider before another may be asked. */
export const STARTING_MINUTES = 5;
/** How long the buyer has on the provider's page, from the ask. Stripe takes no less than 30 minutes after it hears of it. */
export const OPEN_MINUTES = 40;

/**
 * When the page of a payment closes: counted from the moment it was asked, not
 * from now, so that a run repeated asks Stripe for the very same session.
 */
export const openUntil = (payment: Row): string =>
  new Date(Date.parse(String(payment.expires_at)) + (OPEN_MINUTES - STARTING_MINUTES) * 60_000).toISOString();

/** What a provider said happened to a payment. */
export type Outcome = { payment_id: string; state: 'paid' | 'failed' | 'expired' | 'refunded'; intent_id?: string };

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Currencies Stripe counts in whole units. */
const WHOLE = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);

/** An amount as Stripe takes it: in the smallest unit of its currency. */
export const stripeAmount = (amount: number, currency: string): number => Math.round(WHOLE.has(currency.toUpperCase()) ? amount : amount * 100);

/** Stripe's API takes forms, with nested names: `line_items[0][price_data][currency]`. */
export function form(values: Record<string, unknown>, prefix = ''): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === 'object') out.push(...form(value as Record<string, unknown>, name));
    else out.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
  }
  return out;
}

/** The Checkout Session that takes an order's total by card, on Stripe's page. */
export function stripeSession(payment: Row, order: Row, back: string): Record<string, unknown> {
  const currency = String(payment.currency);
  const metadata = { payment: payment.id, order: order.order_number };
  return {
    mode: 'payment',
    // Cards alone (and the phone wallets that hold them): a bank debit is settled days after the buyer leaves.
    payment_method_types: ['card'],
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
          product_data: { name: String(order.order_number) },
        },
      },
    ],
  };
}

/** What a Checkout Session says of its payment; `null` while the buyer is still at it. */
export function sessionOutcome(session: Row): Pick<Outcome, 'state' | 'intent_id'> | null {
  const intent = typeof session.payment_intent === 'string' ? { intent_id: session.payment_intent } : {};
  if (session.payment_status === 'paid') return { state: 'paid', ...intent };
  return session.status === 'expired' ? { state: 'expired' } : null;
}

const ROMANIA = 642;

/** A name in two, as NETOPIA asks: the first word, and the rest (or the first again). */
export function names(full: string): { firstName: string; lastName: string } {
  const words = full.trim().split(/\s+/).filter(Boolean);
  return { firstName: words[0] ?? '-', lastName: words.slice(1).join(' ') || words[0] || '-' };
}

/** The request that starts a payment on NETOPIA's page (`/payment/card/start`), with no card in it. */
export function netopiaStart(s: Row, payment: Row, order: Row, back: string, now: number): Record<string, unknown> {
  const bill = (order.billing_address ?? {}) as Row;
  const at = (bill.city || bill.street ? bill : (order.shipping_address ?? {})) as Row;
  const text = (v: unknown) => String(v ?? '').trim() || '-';
  const address = {
    email: order.customer_email,
    phone: text(at.phone),
    ...names(String(order.customer_name ?? '')),
    city: text(at.city),
    country: ROMANIA,
    countryName: 'Romania',
    state: text(at.region),
    postalCode: text(at.postal_code),
    details: text(at.street),
  };
  const amount = round2(Number(payment.amount));
  return {
    config: {
      emailTemplate: '',
      notifyUrl: `${String(s.site_url).replace(/\/+$/, '')}/ext/ecommerce/store/webhook/netopia`,
      redirectUrl: back,
      cancelUrl: back,
      language: 'ro',
    },
    payment: { options: { installments: 0, bonus: 0 }, instrument: null, data: {} },
    order: {
      ntpID: '',
      posSignature: s.netopia_signature,
      dateTime: new Date(now).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      description: String(order.order_number),
      orderID: payment.reference,
      amount,
      currency: payment.currency,
      billing: address,
      shipping: address,
      // One line for the whole order: a coupon or a delivery cost is no product, and the sum has to be the total.
      products: [{ name: String(order.order_number), code: '-', category: '-', price: amount, vat: 0 }],
      installments: { selected: 0, available: [0] },
      data: {},
    },
  };
}

/**
 * NETOPIA's payment statuses that settle one: 3 paid, 5 confirmed, 8 returned,
 * 17 reversed; 4 cancelled, 11 error, 12 declined, 13 fraud, 23 expired.
 */
export function netopiaOutcome(status: unknown): Outcome['state'] | null {
  switch (Number(status)) {
    case 3:
    case 5:
      return 'paid';
    case 8:
    case 17:
      return 'refunded';
    case 4:
    case 11:
    case 12:
    case 13:
      return 'failed';
    case 23:
      return 'expired';
    default:
      return null;
  }
}
