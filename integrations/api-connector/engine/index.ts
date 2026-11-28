import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { connectorActions } from './actions.js';
import runnerJobs from './jobs.js';
import { receiveWebhook } from './routes.js';

// Connections, endpoints, the call log, incoming webhooks and their events are
// collections this extension declares in `schema/collections/` (manifest
// `collections`); the engine creates them, owns their rules and serves them
// through the data API. A call is the `execute` action; the HTTP request is a
// job in the engine's Deno runner (`jobs.ts`, ADR 0022), toward the hosts the
// operator bound to the `api` egress slot (ADR 0026). `receive`, which the
// public webhook route queues, is a job in the same runner.
const extension: ZveltioExtension = {
  name: 'integrations/api-connector',
  category: 'integrations',
  mountStrategy: 'subapp',

  actions: connectorActions,
  routes: { receiveWebhook },

  // A worker runs `receive` in the Deno runner from `jobs.js`; the module export is
  // what an in-process load (the test harness's `onEngine`) runs: same code.
  jobs: { receive: runnerJobs.receive },
  async register() {},
};

export default extension;
