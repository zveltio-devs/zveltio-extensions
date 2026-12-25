import type { ExtensionJob } from '@zveltio/sdk/extension';
import { passDue } from './actions.js';

// What the engine's job runner runs (ADR 0022): `zveltio extension pack` builds engine/jobs.js from it.
const overdue: ExtensionJob = async (_input, host) => {
  await passDue(host);
};

export default { overdue };
