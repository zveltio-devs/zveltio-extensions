import type { ZveltioExtension } from '@zveltio/sdk/extension';
import { smsActions } from './actions.js';
import runnerJobs from './jobs.js';
import { twilioStatus } from './routes.js';

// The messages, the templates and the provider settings are collections this
// extension declares in `schema/collections/` (manifest `collections`); the
// engine creates them, owns their rules and serves them through the data API.
// Sending is the `send` action; the provider call is a job in the engine's Deno
// runner (`jobs.ts`, ADR 0022). Twilio's status callback is the one route, declared
// in the manifest `routes` and answered by a plain function (ADR 0039).
const extension: ZveltioExtension = {
  name: 'sms',
  category: 'sms',
  mountStrategy: 'subapp',

  actions: smsActions,
  // Both jobs run in the engine's Deno runner (`jobs.ts`, ADR 0022): `deliver`
  // calls the providers, `deliveryStatus` records the report the public route queued.
  routes: { twilioStatus },

  // A worker runs `deliveryStatus` in the Deno runner from `jobs.js`; the module export is
  // what an in-process load (the test harness's `onEngine`) runs: same code.
  jobs: { deliveryStatus: runnerJobs.deliveryStatus },
  async register() {},
};

export default extension;
