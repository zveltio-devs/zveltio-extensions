import type { ExtensionJob } from '@zveltio/sdk/extension';
import { maintenanceDue } from './actions.js';

// What the engine's job runner runs (ADR 0022): `zveltio extension pack` builds engine/jobs.js from it.
const maintenance: ExtensionJob = async (_input, host) => {
  await maintenanceDue(host);
};

export default { maintenance };
