import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { stripeWebhook } from './routes.js';

// Plans, subscriptions, usage events, webhook events and the tenant's settings
// are collections this extension declares in `schema/collections/` (manifest
// `collections`); the engine creates them, owns their rules and serves them
// through the data API. Stripe's webhook is the one route, declared in the
// manifest `routes` and answered by a plain function (ADR 0039): it verifies the
// signature with the tenant's secret and enqueues the `applyEvent` job, which
// claims the event id and writes the subscriptions (ADR 0018, ADR 0062).
const extension: ZveltioExtension = {
  name: 'billing',
  category: 'billing',
  mountStrategy: 'subapp',

  routes: { stripeWebhook },

  async register() {},
};

export default extension;
