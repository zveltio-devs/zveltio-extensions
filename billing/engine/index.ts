import type { ZveltioExtension } from '@zveltio/sdk/extension';
import runnerJobs from './jobs.js';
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

  // A worker runs `applyEvent` in the Deno runner from `jobs.js`; the module export is
  // what an in-process load (the test harness's `onEngine`) runs: same code.
  jobs: { applyEvent: runnerJobs.applyEvent },
  routes: { stripeWebhook },

  async register() {},
};

export default extension;
