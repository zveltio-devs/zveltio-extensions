import type { RouteHandler } from '@zveltio/sdk/extension';
import { parseWebhook } from './lib/stripe-client.js';

// Stripe's webhook, whose URL, method and signed body Stripe dictates (ADR 0039).
// Declared in the manifest `routes` as public; the engine mounts it, resolves the
// tenant from the request (its subdomain, `X-Tenant-Slug`, else the default one)
// and admits it without a session.

type Row = Record<string, any>;

const SETTINGS = 'billing_settings';
const EVENTS = 'billing_webhook_events';

const answer = (body: unknown, status: number) => Response.json(body, { status });

/**
 * POST /webhook/stripe — verified by the Stripe-Signature HMAC under the
 * tenant's secret (`billing_settings.stripe_webhook_secret`, a `secret` field),
 * read with `host.own` (the extension as itself, read only, audited; ADR 0062
 * no-caller ingress). A secret the instance's key cannot open reads as unset:
 * 503, as for one never configured. There is no environment fallback. The route
 * writes nothing: an event id already claimed is answered as a duplicate, any
 * other is queued, and the `applyEvent` job claims it once it has applied it.
 */
export const stripeWebhook: RouteHandler = async (request, { host }) => {
  const signature = request.headers.get('stripe-signature') ?? '';
  if (!signature) return answer({ error: 'Missing stripe-signature header' }, 400);
  const raw = await request.text();
  const { enqueue, own } = host;
  if (!own || !enqueue) throw new Error('billing: the Stripe webhook needs data:system');

  const { records } = await own.list(SETTINGS, { limit: 1, count: 'none' });
  const secret = (records as Row[])[0]?.stripe_webhook_secret;
  // 503, not 500: Stripe retries either, but 500 tells uptime checks the
  // server is faulting when billing is merely not configured yet.
  if (!secret) return answer({ error: 'Webhook secret not configured' }, 503);
  const { event, error } = await parseWebhook(raw, signature, String(secret));
  if (!event) return answer({ error }, 400);
  // Early out for Stripe's retry of an event already applied; the job checks again.
  const seen = await own.list(EVENTS, { filter: { event_id: event.id }, limit: 1, count: 'none' });
  if ((seen.records as Row[]).length > 0) return answer({ received: true, duplicate: true }, 200);
  await enqueue('applyEvent', event);
  return answer({ received: true }, 200);
};
