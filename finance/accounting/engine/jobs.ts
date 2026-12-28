import type { ExtensionJob } from '@zveltio/sdk/extension';
import { runDue } from './actions.js';
import { bnrRates } from './bnr.js';
import { postDocumentsJob } from './documents.js';

// What the engine's job runner runs (ADR 0022): `zveltio extension pack` builds engine/jobs.js from it.
const recurring: ExtensionJob = async (_input, host) => {
  await runDue(host);
};

export default { recurring, postDocuments: postDocumentsJob, bnrRates };
